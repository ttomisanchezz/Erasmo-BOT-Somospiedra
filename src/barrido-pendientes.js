'use strict';
/**
 * Barrido de pendientes de Erasmo (27/11/2026, copiado del de Chiara, src/barrido-pendientes.js de bot-whatsapp). El
 * 27/11 entre las 07:15 y las 08:30 no le entró ni un mensaje al bot: WhatsApp / Evolution no le pasaron por el webhook
 * los de 9 clientes nuevos y después no los reenviaron. Ningún módulo los retomaba (el guardián no mira a esa hora y
 * las tandas solo ven chats que ya están en el estado).
 *
 * Esto no depende de detectar la caída. Cada BARRIDO_MIN minutos le pide a Evolution (solo lectura) los
 * mensajes de las últimas BARRIDO_VENTANA_HORAS y retoma todo chat donde:
 *  - el último mensaje es del cliente (si después escribió alguien de la cuenta, ya lo atendió una persona);
 *  - el bot nunca vio ese último mensaje: su id no está en el historial, ni en los vistos del webhook
 *    (`state.yaVisto`), ni en los vistos de este barrido (BARRIDO_ARCHIVO, 72 h);
 *  - tiene más de MARGEN_MS (lo que llega en vivo se atiende antes) y menos de `maxHoras` (72).
 * Pasa por `procesar` las líneas del cliente después de lo último de la cuenta, en orden y con `recuperado`
 * (solo se saltea `esViejo`): cuentan los personales, excluidos, pausados, escalados, #apagar, el tope por tanda,
 * borrador y escucha, como en vivo.
 *
 * Barrido completo (72 h): al arrancar el bot y el primero del día dentro del horario. Los demás miran
 * BARRIDO_VENTANA_HORAS (12).
 *
 * Horario (Tomás, 27/11): de BARRIDO_HORA_DESDE a BARRIDO_HORA_HASTA (8 a 24, hora de Argentina); el primero de las 8
 * es completo y contesta lo que no entró de noche.
 *
 * Nunca tira: un error queda en el log y, al tercero seguido, en el grupo.
 */
const fs = require('fs');
const path = require('path');

const MIN = 60 * 1000;
const HORA = 60 * MIN;
const MARGEN_MS = 3 * MIN;
const DISCULPA_MIN = 60;
const VISTOS_MS = 72 * HORA;

function archivoPorDefecto() {
  const config = require('./config');
  return (
    process.env.BARRIDO_ARCHIVO ||
    path.join(path.dirname(config.estadoPath || path.join(__dirname, '..', 'data', 'estado.json')), 'barrido-pendientes.json')
  );
}

function leer(archivo) {
  try {
    const d = JSON.parse(fs.readFileSync(archivo, 'utf8'));
    if (d && typeof d === 'object') return { vistos: {}, ...d, vistos: d.vistos && typeof d.vistos === 'object' ? d.vistos : {} };
  } catch {}
  return { vistos: {} };
}

function guardar(d, archivo) {
  try {
    fs.writeFileSync(archivo, JSON.stringify(d));
  } catch (e) {
    console.error('[barrido] no pude guardar:', e.message);
  }
}

function segundos(x) {
  const v = x && x.messageTimestamp;
  const n = Number(v && typeof v === 'object' ? v.low : v);
  return Number.isFinite(n) ? n : 0;
}

/** La hora de Argentina (0-23) de un momento. */
function horaArgentina(ms) {
  const h = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', hourCycle: 'h23' }).format(ms);
  return Number(h) % 24;
}

/** Las 0 h de hoy en Argentina + `hora`, en ms. */
function hoyALas(ahora, hora) {
  const ar = new Date(ahora - 3 * HORA); // Argentina: UTC-3 todo el año
  return Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), ar.getUTCDate(), hora + 3, 0, 0, 0);
}

function enHorario(ahora, desde, hasta) {
  const h = horaArgentina(ahora);
  return h >= desde && h < hasta;
}

/** El registro con el número en `remoteJid` (traduce un `@lid`), o null. Igual que recuperar-caida.js. */
function conNumero(x, traducirLid = () => null) {
  const k = (x && x.key) || {};
  const jid = String(k.remoteJid || '');
  if (jid.endsWith('@s.whatsapp.net')) return x;
  if (jid.endsWith('@lid')) {
    const alt = String(k.remoteJidAlt || '');
    if (alt.endsWith('@s.whatsapp.net')) return { ...x, key: { ...k, remoteJid: alt } };
    const numero = String(traducirLid(jid) || '').replace(/\D/g, '');
    if (numero) return { ...x, key: { ...k, remoteJid: `${numero}@s.whatsapp.net` } };
  }
  return null;
}

/**
 * Los chats a retomar: [{ chatId, mensajes, espera }] (`espera`: ms desde la primera línea pendiente), y lo
 * que se salteó. `yaVisto(chatId, id)`: si el bot ya vio ese mensaje (historial, webhook o barrido).
 */
function pendientes(registros, { ahora, maxHoras, yaVisto, esPersonal, traducirLid, margenMs = MARGEN_MS }) {
  const salteos = { lidSinNumero: 0, personales: 0, atendidos: 0, yaVistos: 0, recientes: 0 };
  const porChat = new Map();
  const unicos = new Set();
  for (const x of registros) {
    const jid = String((x && x.key && x.key.remoteJid) || '');
    if (!jid || jid.endsWith('@g.us') || jid.includes('broadcast') || jid.includes('status')) continue;
    const r = conNumero(x, traducirLid);
    if (!r) {
      if (jid.endsWith('@lid') && !(x.key && x.key.fromMe)) salteos.lidSinNumero++;
      continue;
    }
    const ts = segundos(r);
    if (!ts || ahora - ts * 1000 > maxHoras * HORA) continue;
    const clave = `${r.key.remoteJid}|${r.key.id || Math.random()}`;
    if (unicos.has(clave)) continue;
    unicos.add(clave);
    if (!porChat.has(r.key.remoteJid)) porChat.set(r.key.remoteJid, []);
    porChat.get(r.key.remoteJid).push(r);
  }
  const chats = [];
  for (const [chatId, todos] of porChat) {
    todos.sort((a, b) => segundos(a) - segundos(b));
    const ultimo = todos[todos.length - 1];
    if (ultimo.key.fromMe) continue; // lo último es de la cuenta: nada pendiente
    if (esPersonal(chatId)) {
      salteos.personales++;
      continue;
    }
    if (ahora - segundos(ultimo) * 1000 < margenMs) {
      salteos.recientes++;
      continue;
    }
    if (yaVisto(chatId, ultimo.key.id)) {
      salteos.atendidos++;
      continue;
    }
    let i = todos.length - 1;
    while (i > 0 && !todos[i - 1].key.fromMe) i--;
    const mensajes = todos.slice(i).filter((m) => {
      if (m.key.id && yaVisto(chatId, m.key.id)) {
        salteos.yaVistos++;
        return false;
      }
      return true;
    });
    if (!mensajes.length) continue;
    chats.push({ chatId, mensajes, espera: ahora - segundos(mensajes[0]) * 1000 });
  }
  chats.sort((a, b) => segundos(a.mensajes[0]) - segundos(b.mensajes[0]));
  return { chats, salteos };
}

async function traer(buscar, desde, hasta, porPagina) {
  const todos = [];
  let pagina = 1;
  let paginas = 1;
  do {
    const r = await buscar({ desde, hasta, pagina, porPagina });
    if (!r || !Array.isArray(r.registros)) throw new Error('Evolution contestó sin mensajes');
    paginas = Number(r.paginas) || 0;
    todos.push(...r.registros);
    pagina++;
  } while (pagina <= paginas);
  return todos;
}

async function retomarChat({ chatId, mensajes }, procesar) {
  const tandas = [];
  for (const m of mensajes) {
    tandas.push(
      Promise.resolve()
        .then(() => procesar(m, { recuperado: true }))
        .catch((e) => console.error(`[barrido] ${chatId}:`, e.message))
    );
    await new Promise((r) => setImmediate(r));
  }
  await Promise.all(tandas);
}

let enCurso = false;
let ultimo = null; // para /salud

/**
 * Un barrido. `o`: buscar, procesar, historial(chatId), vistoPorWebhook(clave), esPersonal, traducirLid,
 * avisar, marcarDisculpa, ahora, completo, ventanaHoras, maxHoras, porTanda, horaDesde, horaHasta, archivo.
 * Devuelve el resumen, o null si no corrió (fuera de horario, otro en curso, error).
 */
async function barrer(o = {}) {
  const ahora = o.ahora || Date.now();
  const archivo = o.archivo || archivoPorDefecto();
  const horaDesde = o.horaDesde ?? 8;
  const horaHasta = o.horaHasta ?? 24;
  if (!enHorario(ahora, horaDesde, horaHasta)) return null;
  if (enCurso) return null;
  enCurso = true;
  const datos = leer(archivo);
  try {
    for (const [k, ts] of Object.entries(datos.vistos)) if (ahora - Number(ts) > VISTOS_MS) delete datos.vistos[k];
    const maxHoras = o.maxHoras || 72;
    // El primero del día dentro del horario es completo: contesta lo que entró de noche.
    const completo = Boolean(o.completo) || !(Number(datos.ultimoCompleto) >= hoyALas(ahora, horaDesde));
    const horas = completo ? maxHoras : Math.min(o.ventanaHoras || 12, maxHoras);
    const registros = await traer(o.buscar, ahora - horas * HORA, ahora, o.porPagina || 500);
    const yaVisto = (chatId, id) => {
      if (!id) return false;
      const clave = `${chatId}|${id}`;
      if (datos.vistos[clave]) return true;
      if (o.vistoPorWebhook && o.vistoPorWebhook(clave)) return true;
      return ((o.historial && o.historial(chatId)) || []).some((l) => l && String(l.id) === String(id));
    };
    const { chats, salteos } = pendientes(registros, {
      ahora,
      maxHoras,
      yaVisto,
      esPersonal: o.esPersonal || (() => false),
      traducirLid: o.traducirLid,
    });
    // Se anotan ANTES de procesar: si el proceso se cae a mitad, no se contesta dos veces.
    for (const c of chats) for (const m of c.mensajes) datos.vistos[`${c.chatId}|${m.key.id}`] = ahora;
    if (completo) datos.ultimoCompleto = ahora;
    guardar(datos, archivo);
    const porTanda = Math.max(1, o.porTanda || 3);
    let mensajes = 0;
    for (let i = 0; i < chats.length; i += porTanda) {
      const grupo = chats.slice(i, i + porTanda);
      for (const c of grupo) {
        mensajes += c.mensajes.length;
        if (o.marcarDisculpa && c.espera > DISCULPA_MIN * MIN) o.marcarDisculpa(c.chatId);
      }
      await Promise.all(grupo.map((c) => retomarChat(c, o.procesar)));
    }
    const r = { en: new Date(ahora).toISOString(), completo, horas, registros: registros.length, chats: chats.length, mensajes, salteos, numeros: chats.map((c) => c.chatId.split('@')[0]) };
    ultimo = { ...r, numeros: undefined };
    delete datos.ultimoError;
    datos.ultimo = ultimo;
    guardar(datos, archivo);
    if (chats.length) console.log(`[barrido] retomé ${chats.length} chat(s), ${mensajes} mensaje(s) que no habían entrado`, salteos);
    if (o.avisar && chats.length) {
      await Promise.resolve(o.avisar(`🔁 PENDIENTES · Erasmo retomó ${chats.length} chat(s) (${mensajes} mensaje(s)) que no habían entrado.`)).catch(() => {});
    }
    return r;
  } catch (e) {
    console.error('[barrido] falló:', e.message);
    const fallos = (Number(datos.ultimoError && datos.ultimoError.seguidos) || 0) + 1;
    datos.ultimoError = { msg: e.message, en: new Date(ahora).toISOString(), seguidos: fallos };
    guardar(datos, archivo);
    // Un error suelto no se avisa: el próximo barrido lo vuelve a intentar. Al tercero seguido, sí (una vez).
    if (o.avisar && fallos === 3) await Promise.resolve(o.avisar(`🔁 PENDIENTES · no pude leer los mensajes de Evolution 3 veces seguidas (${String(e.message).slice(0, 100)}). Revisá a mano los chats sin contestar.`)).catch(() => {});
    return null;
  } finally {
    enCurso = false;
  }
}

function estado(archivo = archivoPorDefecto()) {
  const d = leer(archivo);
  return { ultimo: d.ultimo || ultimo || null, ultimoCompleto: d.ultimoCompleto ? new Date(d.ultimoCompleto).toISOString() : null, ultimoError: d.ultimoError || null };
}

module.exports = { barrer, pendientes, estado, enHorario, horaArgentina, DISCULPA_MIN, MARGEN_MS };
