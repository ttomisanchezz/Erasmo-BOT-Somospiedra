'use strict';
/**
 * Barrido de pendientes de Erasmo (27/11/2026, copiado de Chiara): contesta lo que no entró por el webhook (el 27/11,
 * de 07:15 a 08:30 no le llegó ningún mensaje al bot y 9 clientes quedaron sin respuesta).
 *
 *   node test/barrido-pendientes.test.js
 *
 * Números inventados (5490000…). Sin red: lo fija test/piedra-ayuda.js.
 */
const assert = require('assert');
const path = require('path');

const p = require('./piedra-ayuda')({ CEREBRO_MODO: 'todos' });
const { bot, state, config, aClientes, alGrupo, TMP, sonnet } = p;
// Sonnet de mentira: a todo contesta lo mismo.
Object.defineProperty(sonnet, 'porDefecto', { configurable: true, get: () => sonnet.responde(['Hola! La granza la tenemos en gris, blanca y roja. Para cuántos m² es?']) });
const barrido = require('../src/barrido-pendientes');

const MIN = 60 * 1000;
// Un viernes a las 15:00 de Argentina (18:00 UTC): dentro del horario.
const AHORA = Date.UTC(2026, 10, 27, 18, 0, 0);
const seg = (ms) => Math.floor(ms / 1000);
let n = 0;
const nuevoChat = () => '54900003' + String(n++).padStart(5, '0') + '@s.whatsapp.net';
const reg = (chatId, texto, ms, { fromMe = false, id } = {}) => ({
  key: { remoteJid: chatId, fromMe, id: id || 'B' + Math.random().toString(36).slice(2) },
  pushName: 'Ana',
  message: { conversation: texto },
  messageTimestamp: seg(ms),
});
const buscarCon = (registros) => async () => ({ total: registros.length, paginas: 1, registros });
let k = 0;
const archivoTemp = () => path.join(TMP, `barrido-${k++}.json`);
const a = (chat) => aClientes.filter((m) => m.numero === chat || m.numero.startsWith(chat.split('@')[0]));
// Todo el día, para que corra a cualquier hora en que se pruebe.
const correr = (registros, extra = {}) =>
  bot.correrBarrido({ archivo: extra.archivo || archivoTemp(), buscar: buscarCon(registros), completo: true, horaDesde: 0, horaHasta: 24, ...extra });

(async () => {
  console.log('\nBarrido de pendientes: retoma\n');

  await p.check('un mensaje de un cliente nuevo que no entró hace 1 h: Erasmo lo contesta y avisa al grupo', async () => {
    const chat = nuevoChat();
    const r = await correr([reg(chat, 'Hola! Cuánto cuesta una bolsa de granza?', Date.now() - 60 * MIN)]);
    await p.esperar(() => a(chat).length >= 1);
    assert.ok(r && r.chats === 1, JSON.stringify(r));
    assert.ok(a(chat).length >= 1, 'no le contestó: ' + JSON.stringify(aClientes));
    assert.ok(alGrupo.some((t) => /PENDIENTES · Erasmo retomó 1 chat/.test(t)), alGrupo.join(' | '));
    assert.ok((state.todos()[chat].historial || []).some((l) => l.quien === 'cliente'));
  });

  await p.check('el mismo barrido dos veces no le contesta dos veces', async () => {
    const chat = nuevoChat();
    const archivo = archivoTemp();
    const regs = [reg(chat, 'Hola! Quiero más información', Date.now() - 30 * MIN)];
    await correr(regs, { archivo });
    await p.esperar(() => a(chat).length >= 1);
    const antes = a(chat).length;
    assert.ok(antes >= 1);
    const r2 = await correr(regs, { archivo });
    await p.dormir(300);
    assert.strictEqual(r2.chats, 0, JSON.stringify(r2));
    assert.strictEqual(a(chat).length, antes);
  });

  await p.check('lo que ya está en el historial (entró por el webhook) no se retoma', async () => {
    const chat = nuevoChat();
    state.actualizar(chat, {});
    state.obtener(chat).historial = [{ quien: 'cliente', texto: 'hola', ts: Date.now() - 40 * MIN, id: 'YA1' }];
    state.actualizar(chat, {});
    const r = await correr([reg(chat, 'hola', Date.now() - 40 * MIN, { id: 'YA1' })]);
    assert.strictEqual(r.chats, 0, JSON.stringify(r));
    assert.strictEqual(a(chat).length, 0);
  });

  await p.check('los candados de siempre valen: un chat escalado y callado no recibe nada', async () => {
    const chat = nuevoChat();
    state.actualizar(chat, { escalado: true, escaladoCalla: true, escaladoEn: Date.now() - 10 * MIN });
    await correr([reg(chat, 'y? me contestan?', Date.now() - 20 * MIN)]);
    await p.dormir(300);
    assert.strictEqual(a(chat).length, 0, JSON.stringify(a(chat)));
  });

  await p.check('un contacto personal no se retoma', async () => {
    const chat = nuevoChat();
    const antes = config.contactosPersonales;
    config.contactosPersonales = [chat.split('@')[0]];
    try {
      const r = await correr([reg(chat, 'hola', Date.now() - 20 * MIN)]);
      assert.strictEqual(r.chats, 0);
      assert.strictEqual(r.salteos.personales, 1);
    } finally {
      config.contactosPersonales = antes;
    }
  });

  console.log('\nQué NO retoma (sin bot)\n');

  const base = { ahora: AHORA, maxHoras: 72, yaVisto: () => false, esPersonal: () => false };

  await p.check('si lo último es de la cuenta (una persona ya contestó), no', async () => {
    const chat = nuevoChat();
    const { chats } = barrido.pendientes([reg(chat, 'hola', AHORA - 60 * MIN), reg(chat, 'hola! si', AHORA - 50 * MIN, { fromMe: true })], base);
    assert.strictEqual(chats.length, 0);
  });

  await p.check('solo pasa lo del cliente después de lo último de la cuenta, en orden', async () => {
    const chat = nuevoChat();
    const { chats } = barrido.pendientes(
      [
        reg(chat, 'viejo', AHORA - 300 * MIN),
        reg(chat, 'respuesta', AHORA - 290 * MIN, { fromMe: true }),
        reg(chat, 'segundo', AHORA - 100 * MIN + 1000),
        reg(chat, 'primero', AHORA - 100 * MIN),
      ],
      base
    );
    assert.strictEqual(chats.length, 1);
    assert.deepStrictEqual(chats[0].mensajes.map((m) => m.message.conversation), ['primero', 'segundo']);
  });

  await p.check('saltea grupos, @lid sin número, lo de menos de 3 min y lo de más de 72 h', async () => {
    const { chats, salteos } = barrido.pendientes(
      [
        reg('120363000000000099@g.us', 'grupo', AHORA - 60 * MIN),
        reg('123456789@lid', 'sin numero', AHORA - 60 * MIN),
        reg(nuevoChat(), 'recien', AHORA - 1 * MIN),
        reg(nuevoChat(), 'viejisimo', AHORA - 73 * 60 * MIN),
      ],
      base
    );
    assert.strictEqual(chats.length, 0, JSON.stringify(chats));
    assert.strictEqual(salteos.lidSinNumero, 1);
    assert.strictEqual(salteos.recientes, 1);
  });

  console.log('\nHorario (8 a 24), ventana y errores\n');

  await p.check('a las 07:30 de Argentina no barre ni consulta a Evolution; a las 08:05 sí, y es completo', async () => {
    let consulto = false;
    const buscar = async () => ((consulto = true), { paginas: 1, registros: [] });
    const archivo = archivoTemp();
    const r1 = await barrido.barrer({ ahora: Date.UTC(2026, 10, 27, 10, 30, 0), archivo, buscar, procesar: async () => {} });
    assert.strictEqual(r1, null);
    assert.strictEqual(consulto, false);
    const r2 = await barrido.barrer({ ahora: Date.UTC(2026, 10, 27, 11, 5, 0), archivo, buscar, procesar: async () => {} });
    assert.ok(r2 && r2.completo, JSON.stringify(r2));
  });

  await p.check('el primero del día es completo (72 h); el siguiente mira 12 h', async () => {
    const archivo = archivoTemp();
    const pedidos = [];
    const buscar = async (q) => (pedidos.push(q), { paginas: 1, registros: [] });
    const r1 = await barrido.barrer({ ahora: AHORA, archivo, buscar, procesar: async () => {}, maxHoras: 72, ventanaHoras: 12 });
    const r2 = await barrido.barrer({ ahora: AHORA + 10 * MIN, archivo, buscar, procesar: async () => {}, maxHoras: 72, ventanaHoras: 12 });
    assert.ok(r1.completo && !r2.completo, JSON.stringify([r1, r2]));
    assert.strictEqual(AHORA - pedidos[0].desde, 72 * 60 * MIN);
    assert.strictEqual(AHORA + 10 * MIN - pedidos[1].desde, 12 * 60 * MIN);
  });

  await p.check('Evolution falla: no tira, y avisa al grupo recién al tercer error seguido', async () => {
    const archivo = archivoTemp();
    const avisos = [];
    const buscar = async () => {
      throw new Error('Evolution 500');
    };
    for (let i = 0; i < 4; i++) {
      const r = await barrido.barrer({ ahora: AHORA + i * MIN, archivo, buscar, procesar: async () => {}, avisar: (t) => avisos.push(t) });
      assert.strictEqual(r, null);
    }
    assert.strictEqual(avisos.length, 1, avisos.join(' | '));
    assert.ok(/3 veces seguidas/.test(avisos[0]));
  });

  await p.check('/salud muestra el barrido', async () => {
    const d = await bot.datosDeSalud();
    assert.ok('barridoPendientes' in d, Object.keys(d).join(','));
  });

  p.fin();
})();
