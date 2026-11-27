'use strict';
/**
 * Tres cambios del 23/11/2026 (Tomás, tras revisar cómo contestó Erasmo del 18 al 20/11):
 *
 *   1. "Ya lo vemos! 😊 Enseguida te respondemos." relee los últimos mensajes del chat en Evolution (mínimo 10) justo antes de salir y
 *      NO sale si ya escribió una persona de la cuenta, si lo último del cliente es un cierre ("gracias", "genial"),
 *      si el aviso ya está en esos mensajes o si no se puede releer el chat. El grupo recibe su aviso igual.
 *   2. Un cierre del cliente ("Gracias!") después de la despedida no escala ni calla el chat: nadie contesta y nadie
 *      recibe un aviso.
 *   3. Reactivación: si escribió una persona y el cliente quedó esperando, a los 20 minutos del mensaje del cliente
 *      (no 45 desde la persona) Sonnet contesta lo que quedó, salvo que la persona haya prometido algo ("ya te paso
 *      la cotización"): ahí se espera como antes.
 *   4. Las reglas del cerebro: el "mejor presupuesto" de Fran va solo cuando el cliente cierra sin comprar.
 *
 *   node test/piedra-relectura.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const p = require('./piedra-ayuda')({ CEREBRO_MODO: 'todos' });
const { bot, config, sonnet, aClientes, alGrupo, mensaje, propio, state, jid, eventos, check, evolution } = p;

const AVISO_ESCALADO = 'Ya lo vemos! 😊 Enseguida te respondemos.';
const MIN = 60 * 1000;
let n = 800;
const nuevo = () => `54900000${String(++n).padStart(5, '0')}`;

/** Un registro de findMessages de Evolution. */
const reg = (num, { fromMe = false, id, texto, haceMs = 60 * 1000 }) => ({
  key: { remoteJid: jid(num), fromMe, id },
  message: { conversation: texto },
  messageTimestamp: Math.floor((Date.now() - haceMs) / 1000),
});

/** Corre `fn` con lo que devuelve Evolution para el chat; después lo deja como estaba (vacío). */
async function conEvolution(registros, fn) {
  const original = evolution.buscarMensajesDeChat;
  const pedidos = [];
  evolution.buscarMensajesDeChat = async (j, cuantos) => {
    pedidos.push({ jid: j, cuantos });
    if (typeof registros === 'function') return registros(j, cuantos);
    return registros;
  };
  try {
    await fn(pedidos);
  } finally {
    evolution.buscarMensajesDeChat = original;
  }
}

(async () => {
  console.log('\n"Ya lo vemos! 😊 Enseguida te respondemos." relee el chat antes de salir\n');

  await check('relee en Evolution al menos 10 mensajes y, sin nada raro, el aviso sale', async () => {
    const num = nuevo();
    await conEvolution([], async (pedidos) => {
      sonnet.guion(sonnet.escala('pide envío a Plottier'));
      await bot.procesar(mensaje(num, 'hacen envios a plottier?'));
      assert.deepStrictEqual(aClientes.map((m) => m.texto), [AVISO_ESCALADO]);
      // Una lectura para armar el pedido a Sonnet y otra, la del aviso, de 10 o más.
      assert.ok(pedidos.length >= 2, 'no releyó el chat antes del aviso: ' + JSON.stringify(pedidos));
      assert.ok(pedidos.every((x) => x.cuantos >= 10), 'pidió menos de 10 mensajes: ' + JSON.stringify(pedidos));
    });
  });

  await check('si en los últimos mensajes ya escribió una persona de la cuenta, el aviso no sale (el grupo sí lo recibe)', async () => {
    const num = nuevo();
    // Evolution sabe de una persona que escribió desde el celular; el estado todavía no se enteró.
    const registros = [
      reg(num, { fromMe: true, id: 'PERSONA1', texto: 'ya te paso la cotizacion de la piedra', haceMs: 6 * MIN }),
      reg(num, { id: 'CLI1', texto: 'ok, y cuanto sale el envio?', haceMs: 5 * MIN }),
    ];
    await conEvolution(registros, async () => {
      sonnet.guion(sonnet.escala('pide envío a Plottier'));
      await bot.procesar(mensaje(num, 'cuanto sale el envio a plottier?'));
    });
    assert.strictEqual(alGrupo.length, 1, 'el aviso al grupo tiene que salir igual');
    assert.deepStrictEqual(aClientes, [], 'le dijo "Enseguida" a un cliente que ya tenía a una persona atendiendo');
  });

  await check('si lo último del cliente es un cierre, el aviso no sale aunque el escalado sea por otra cosa', async () => {
    const num = nuevo();
    // El cliente pidió el envío y escaló (aviso 1). Un #sigue lo reactiva y después escribe "Genial".
    sonnet.guion(sonnet.escala('pide envío a Plottier'));
    await bot.procesar(mensaje(num, 'hacen envios a plottier?'));
    assert.deepStrictEqual(aClientes.map((m) => m.texto), [AVISO_ESCALADO]);
    const entrega = eventos(num, 'entrega')[0];
    p.limpiar();
    await bot.procesar(propio(num, '#sigue'));
    p.limpiar();
    await conEvolution(
      [
        reg(num, { id: 'CLI0', texto: 'hacen envios a plottier?', haceMs: 20 * MIN }),
        reg(num, { fromMe: true, id: entrega.id, texto: AVISO_ESCALADO, haceMs: 19 * MIN }),
        reg(num, { id: 'CLI1', texto: 'Genial', haceMs: 1 * MIN }),
      ],
      async () => {
        sonnet.guion(sonnet.escala('otra cosa distinta'));
        await bot.procesar(mensaje(num, 'Genial'));
      }
    );
    assert.deepStrictEqual(aClientes, [], 'le mandó "Enseguida" justo después de un "Genial"');
  });

  await check('si el aviso ya está en los últimos mensajes, no se lo repite', async () => {
    const num = nuevo();
    sonnet.guion(sonnet.escala('pide envío a Plottier'));
    await bot.procesar(mensaje(num, 'hacen envios a plottier?'));
    assert.deepStrictEqual(aClientes.map((m) => m.texto), [AVISO_ESCALADO]);
    const entrega = eventos(num, 'entrega')[0];
    p.limpiar();
    await bot.procesar(propio(num, '#sigue'));
    p.limpiar();
    await conEvolution(
      [
        reg(num, { id: 'CLI0', texto: 'hacen envios a plottier?', haceMs: 30 * MIN }),
        reg(num, { fromMe: true, id: entrega.id, texto: AVISO_ESCALADO, haceMs: 29 * MIN }),
        reg(num, { id: 'CLI1', texto: 'y tienen laja ocre?', haceMs: 1 * MIN }),
      ],
      async () => {
        sonnet.guion(sonnet.escala('pregunta por laja ocre, no figura'));
        await bot.procesar(mensaje(num, 'y tienen laja ocre?'));
      }
    );
    assert.strictEqual(alGrupo.length, 1);
    assert.deepStrictEqual(aClientes, [], 'repitió "Ya lo vemos! 😊 Enseguida te respondemos." con el aviso a la vista');
  });

  await check('si no se puede releer el chat, el aviso no sale (sin poder verificar, no se le escribe)', async () => {
    const num = nuevo();
    let llamadas = 0;
    await conEvolution(
      () => {
        llamadas++;
        // La primera lectura (la del pedido a Sonnet) anda; la del aviso falla.
        if (llamadas > 1) throw new Error('Evolution 500');
        return [];
      },
      async () => {
        sonnet.guion(sonnet.escala('pide envío a Plottier'));
        await bot.procesar(mensaje(num, 'hacen envios a plottier?'));
      }
    );
    assert.strictEqual(alGrupo.length, 1);
    assert.deepStrictEqual(aClientes, []);
  });

  console.log('\nUn cierre después de la despedida no escala ni calla el chat\n');

  await check('"Gracias!" y Sonnet no tiene nada para agregar: ni aviso al grupo ni "Enseguida", y el chat sigue atendido', async () => {
    const num = nuevo();
    sonnet.guion(sonnet.escala('cierre de la charla: lo que iba a contestar ya se lo dije'));
    await bot.procesar(mensaje(num, 'Gracias!'));
    assert.deepStrictEqual(alGrupo, [], 'avisó al grupo por un "gracias"');
    assert.deepStrictEqual(aClientes, []);
    const s = state.todos()[jid(num)];
    assert.ok(!s.escalado && !s.escaladoCalla, 'dejó el chat escalado y callado por un "gracias"');
    assert.ok(eventos(num, 'silencio').some((e) => e.motivo === 'cierre'), 'no quedó anotado como cierre');
    // Una consulta después se contesta como siempre.
    p.limpiar();
    sonnet.guion(sonnet.responde(['Dale, contame qué estás armando.']));
    await bot.procesar(mensaje(num, 'che una consulta mas, tienen laja?'));
    assert.deepStrictEqual(aClientes.map((m) => m.texto), ['Dale, contame qué estás armando.']);
  });

  await check('un cierre con cita ("[responde a: …] Genial") también cuenta como cierre', async () => {
    const num = nuevo();
    sonnet.guion(sonnet.escala('ya se lo dije'));
    await bot.procesar(
      mensaje(num, '', {
        message: { extendedTextMessage: { text: 'Genial', contextInfo: { quotedMessage: { conversation: 'Para cuándo lo necesitarías?' } } } },
      })
    );
    assert.deepStrictEqual(alGrupo, []);
    assert.deepStrictEqual(aClientes, []);
  });

  await check('un escalado de verdad (pregunta) sigue avisando al grupo y al cliente', async () => {
    const num = nuevo();
    sonnet.guion(sonnet.escala('pide envío a Roca'));
    await bot.procesar(mensaje(num, 'gracias, traen hasta roca?'));
    assert.strictEqual(alGrupo.length, 1);
    assert.deepStrictEqual(aClientes.map((m) => m.texto), [AVISO_ESCALADO]);
  });

  console.log('\nReactivación a los 20 minutos del mensaje del cliente\n');

  /** Una persona escribió y el cliente contestó, con las horas movidas hacia atrás. */
  async function armar(num, { personaHaceMin, clienteHaceMin, persona = 'hola! qué andás buscando?', cliente = 'laja para el patio, cuanto sale?' }) {
    await bot.procesar(propio(num, persona));
    await p.dormir(3);
    await bot.procesar(mensaje(num, cliente));
    const s = state.todos()[jid(num)];
    state.actualizar(jid(num), { ultimoHumano: Date.now() - personaHaceMin * MIN });
    s.historial[0].ts = Date.now() - personaHaceMin * MIN;
    s.historial[1].ts = Date.now() - clienteHaceMin * MIN;
    if (s.lineasPersona && s.lineasPersona[0]) s.lineasPersona[0].ts = Date.now() - personaHaceMin * MIN;
  }

  await check('a los 21 minutos del mensaje del cliente (la persona escribió hace 25), el barrido le contesta', async () => {
    const num = nuevo();
    await armar(num, { personaHaceMin: 25, clienteHaceMin: 21 });
    sonnet.porDefecto = sonnet.responde(['Dale, para cuántos m² lo necesitás?']);
    let tomados;
    try {
      tomados = await bot.revisarSilencios({ ahora: Date.now() });
    } finally {
      sonnet.porDefecto = null;
    }
    assert.ok(tomados.includes(jid(num)), 'el barrido no lo tomó: ' + JSON.stringify(tomados));
    assert.deepStrictEqual(aClientes.map((m) => m.texto), ['Dale, para cuántos m² lo necesitás?'], 'no salió la respuesta (¿la frenó el silencio de la persona?)');
    // Reactivado como un #sigue: la persona ya no cuenta como "atendiendo" y lo que escriba después se atiende normal.
    assert.ok(!state.todos()[jid(num)].ultimoHumano, 'sigue marcado como atendido por una persona');
    p.limpiar();
    sonnet.guion(sonnet.responde(['Perfecto, te paso el precio.']));
    await bot.procesar(mensaje(num, 'son 12 m2'));
    assert.deepStrictEqual(aClientes.map((m) => m.texto), ['Perfecto, te paso el precio.']);
  });

  await check('a los 15 minutos todavía no (le toca a la persona)', async () => {
    const num = nuevo();
    await armar(num, { personaHaceMin: 20, clienteHaceMin: 15 });
    sonnet.porDefecto = sonnet.responde(['no tendría que salir']);
    try {
      const tomados = await bot.revisarSilencios({ ahora: Date.now() });
      assert.ok(!tomados.includes(jid(num)), 'lo tomó antes de los 20 minutos');
    } finally {
      sonnet.porDefecto = null;
    }
    assert.deepStrictEqual(aClientes, []);
  });

  await check('si la persona prometió algo ("ya te paso la cotización") se espera como antes: 45 minutos desde su mensaje', async () => {
    const num = nuevo();
    await armar(num, {
      personaHaceMin: 30,
      clienteHaceMin: 25,
      persona: 'dame un segundito y ya te paso la cotizacion',
      cliente: 'y el envio a plottier cuanto sale?',
    });
    const s = state.todos()[jid(num)];
    sonnet.porDefecto = sonnet.responde(['El envío a Plottier sale lo que te dice la persona.']);
    try {
      let tomados = await bot.revisarSilencios({ ahora: Date.now() });
      assert.ok(!tomados.includes(jid(num)), 'le pisó el presupuesto a la persona que dijo "ya te paso"');
      // Pasan los 45 minutos desde el mensaje de la persona: ahí sí.
      state.actualizar(jid(num), { ultimoHumano: Date.now() - 46 * MIN });
      s.historial[0].ts = Date.now() - 46 * MIN;
      s.historial[1].ts = Date.now() - 45 * MIN;
      s.lineasPersona[0].ts = Date.now() - 46 * MIN;
      tomados = await bot.revisarSilencios({ ahora: Date.now() });
      assert.ok(tomados.includes(jid(num)), 'pasados los 45 minutos tampoco lo tomó');
    } finally {
      sonnet.porDefecto = null;
    }
  });

  await check('si lo que dejó el cliente es solo un acuse, la charla la cerró la persona: no se toma', async () => {
    const num = nuevo();
    await armar(num, { personaHaceMin: 40, clienteHaceMin: 30, cliente: 'Gracias!' });
    sonnet.porDefecto = sonnet.responde(['no tendría que salir']);
    try {
      const tomados = await bot.revisarSilencios({ ahora: Date.now() });
      assert.ok(!tomados.includes(jid(num)));
    } finally {
      sonnet.porDefecto = null;
    }
    assert.deepStrictEqual(aClientes, []);
  });

  console.log('\nReglas del cerebro\n');

  const reglas = fs.readFileSync(path.join(__dirname, '..', 'src', 'cerebro-reglas.md'), 'utf8');

  await check('el "mejor presupuesto" de Fran ya no va con cualquier gracias: solo al cerrar sin comprar', async () => {
    const gracias = reglas.split('\n').find((l) => /^- Si te da las gracias/.test(l));
    assert.ok(gracias, 'no está la línea de las gracias');
    assert.ok(!/Si tenés un mejor presupuesto/.test(gracias), 'la línea de las gracias todavía manda el mejor presupuesto: ' + gracias);
    assert.ok(/SOLO cuando el cliente cierra la charla sin comprar/.test(gracias), 'no dice que el mejor presupuesto es solo al cerrar sin comprar');
    // La despedida de verdad (cierre sin comprar) sigue estando, una sola vez.
    assert.ok(/otro presupuesto mejor/.test(reglas));
  });

  await check('las reglas dicen qué hacer con un acuse después de la despedida (no contestar de nuevo)', async () => {
    assert.ok(/cierre de la charla/.test(reglas), 'las reglas no mencionan el motivo "cierre de la charla"');
  });

  p.fin();
})();
