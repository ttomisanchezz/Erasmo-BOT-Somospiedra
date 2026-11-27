'use strict';
/**
 * La tanda de la mañana (27/11/2026, Tomás): de lunes a sábado, desde las 8:20 y hasta las 10, Erasmo arma UNA tanda con
 * los chats donde lo último es del cliente (últimas 72 h) y los escalados que nadie tomó en 12 h, y la MANDA sin
 * #tanda-ok, con los mismos candados que #tanda-ok.
 *
 *   node test/tanda-manana.test.js
 *
 * Números inventados (5490000…). Sin red: lo fija test/piedra-ayuda.js.
 */
const assert = require('assert');

const p = require('./piedra-ayuda')({ CEREBRO_MODO: 'todos' });
const { bot, state, config, sonnet, aClientes, alGrupo, jid } = p;
const tandas = require('../src/tandas');

const HORA = 60 * 60 * 1000;
const numero = (n) => `54900002${String(n).padStart(5, '0')}`;
const grupoCon = (re) => alGrupo.filter((t) => re.test(t));

/** El próximo sábado (o el de esta semana) a las `hh:mm` de Argentina (UTC-3). */
function sabadoALas(hh, mm, masDias = 0) {
  const d = new Date();
  const dias = (6 - d.getUTCDay() + 7) % 7;
  const base = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + dias + masDias, hh + 3, mm);
  return base;
}
const SABADO = sabadoALas(8, 30);
// Al mandar, los candados miran el reloj de verdad: un escalado "de hace 13 h" se fija contra Date.now().

/** Un chat cuyo último mensaje es del cliente, escrito en `ts`. */
function sembrar(n, ts, { extra = {}, texto = 'hola, quiero granza' } = {}) {
  const chatId = jid(numero(n));
  state.actualizar(chatId, { nombre: 'Ana', ...extra });
  state.obtener(chatId).historial = [{ quien: 'cliente', texto, ts, id: `M${n}` }];
  state.actualizar(chatId, {});
  return chatId;
}

/** Un Sonnet que decide según lo que dice el pedido: [fragmento, paso]; si ninguno aparece, responde algo. */
function sonnetPorTexto(reglas) {
  Object.defineProperty(sonnet, 'porDefecto', {
    configurable: true,
    get() {
      const body = this.pedidos[this.pedidos.length - 1].body;
      const t = body.messages[0].content.map((b) => b.text || '').join('\n');
      for (const [fragmento, paso] of reglas) if (t.includes(fragmento)) return paso;
      return sonnet.responde(['Hola! La granza la tenemos en gris, blanca y roja. Para cuántos m² es?']);
    },
  });
}

async function caso(nombre, fn) {
  await p.check(nombre, async () => {
    for (const k of Object.keys(state.todos())) state.reiniciar(k);
    const t = state.datosDeTandas();
    t.actual = null;
    t.chats = {};
    delete t.manana;
    state.guardarInternoYa();
    tandas.reiniciarParaPruebas();
    const guardado = { manana: { ...config.tandas.manana }, borrador: config.modoBorrador, modo: config.cerebro.modo };
    sonnetPorTexto([]);
    aClientes.length = 0;
    alGrupo.length = 0;
    try {
      await fn();
    } finally {
      Object.assign(config.tandas.manana, guardado.manana);
      config.modoBorrador = guardado.borrador;
      config.cerebro.modo = guardado.modo;
      await bot.esperarSegundoPlano();
    }
  });
}

(async () => {
  console.log('\nQué chats toma\n');

  await caso('últimas 72 h, escalados de más de 12 h sin tomar, y los que ya pasaron por una tanda solo si el cliente escribió después', () => {
    const ahora = SABADO;
    const reciente = sembrar(1, ahora - 2 * HORA);
    sembrar(2, ahora - 80 * HORA); // más de 72 h: afuera
    const escViejo = sembrar(3, ahora - 14 * HORA, { extra: { escalado: true, escaladoCalla: true, escaladoEn: ahora - 13 * HORA } });
    sembrar(4, ahora - 3 * HORA, { extra: { escalado: true, escaladoCalla: true, escaladoEn: ahora - 2 * HORA } }); // escalado hace 2 h: afuera
    const volvio = sembrar(5, ahora - 1 * HORA);
    state.datosDeTandas().chats[volvio] = { tanda: 1, ts: ahora - 5 * HORA, resultado: 'enviado' }; // escribió después: vuelve
    const yaAtendido = sembrar(6, ahora - 6 * HORA);
    state.datosDeTandas().chats[yaAtendido] = { tanda: 1, ts: ahora - 5 * HORA, resultado: 'enviado' }; // no escribió después
    const m = config.tandas.manana;
    const { elegidos, afuera } = tandas.seleccionar({ ahora, ventanaHoras: m.ventanaHoras, escaladosHoras: m.escaladosHoras, reentrar: true });
    assert.deepStrictEqual(elegidos.map((e) => e.chatId).sort(), [reciente, escViejo, volvio].sort());
    assert.strictEqual(elegidos.find((e) => e.chatId === escViejo).retomaEscalado, true);
    assert.ok(afuera['el cliente escribió hace más de 72 h'] === 1, JSON.stringify(afuera));
    assert.ok(afuera['está escalado y callado'] === 1, JSON.stringify(afuera));
    assert.ok(afuera['ya estuvo en una tanda'] === 1, JSON.stringify(afuera));
  });

  await caso('#tanda (la manual) no cambia: sin ventana, sin escalados y sin volver a los que ya estuvieron', () => {
    const ahora = SABADO;
    sembrar(1, ahora - 80 * HORA);
    sembrar(3, ahora - 14 * HORA, { extra: { escalado: true, escaladoCalla: true, escaladoEn: ahora - 13 * HORA } });
    const volvio = sembrar(5, ahora - 1 * HORA);
    state.datosDeTandas().chats[volvio] = { tanda: 1, ts: ahora - 5 * HORA, resultado: 'enviado' };
    assert.deepStrictEqual(tandas.seleccionar().elegidos.map((e) => e.chatId), [jid(numero(1))]);
  });

  console.log('\nCuándo corre\n');

  await caso('fuera de la franja no hace nada: sábado 8:10, sábado 10:05, domingo 8:30', async () => {
    sembrar(1, SABADO - HORA);
    for (const ahora of [sabadoALas(8, 10), sabadoALas(10, 5), sabadoALas(8, 30, 1)]) {
      assert.strictEqual(await bot.revisarTandaManana(ahora), null);
    }
    assert.strictEqual(sonnet.pedidos.length, 0);
    assert.strictEqual(aClientes.length, 0);
    assert.strictEqual(state.datosDeTandas().manana, undefined);
  });

  await caso('con TANDA_MANANA_ACTIVA=false no hace nada', async () => {
    config.tandas.manana.activa = false;
    sembrar(1, SABADO - HORA);
    assert.strictEqual(await bot.revisarTandaManana(SABADO), null);
    assert.strictEqual(aClientes.length, 0);
  });

  console.log('\nQué hace\n');

  await caso('a las 8:30 del sábado arma la tanda y la MANDA sin #tanda-ok; el resumen va al grupo; una sola vez por día', async () => {
    const a = sembrar(1, SABADO - 2 * HORA);
    const b = sembrar(2, SABADO - 3 * HORA, { texto: 'necesito envío a Plottier' });
    sonnetPorTexto([['Plottier', sonnet.escala('pide envío a Plottier')]]);
    const r = await bot.revisarTandaManana(SABADO);
    assert.ok(r && /Tanda de la mañana/.test(r.aviso), JSON.stringify(r));
    assert.ok(aClientes.some((m) => m.numero === a && /granza/.test(m.texto)), JSON.stringify(aClientes));
    assert.ok(aClientes.some((m) => m.numero === b && m.texto === bot.AVISO_ESCALADO), 'el escalado avisa como siempre');
    const t = tandas.leerTanda(state.datosDeTandas().siguiente - 1);
    assert.strictEqual(t.estado, 'mandada');
    assert.strictEqual(t.automatica, true);
    assert.strictEqual(state.todos()[a].atiendeSonnet, true);
    assert.ok(grupoCon(/Tanda de la mañana \(automática\)\. Tanda \d+ mandada: 1 contestados, 1 escalados/).length === 1, alGrupo.join('\n---\n'));
    const antes = { clientes: aClientes.length, pedidos: sonnet.pedidos.length };
    assert.strictEqual(await bot.revisarTandaManana(SABADO + 20 * 60 * 1000), null, 'una sola vez por día');
    assert.strictEqual(aClientes.length, antes.clientes);
    assert.strictEqual(sonnet.pedidos.length, antes.pedidos);
  });

  await caso('retoma un escalado que nadie tomó: si contesta, el escalado queda resuelto', async () => {
    const c = sembrar(1, SABADO - 14 * HORA, { extra: { escalado: true, escaladoCalla: true, escaladoEn: Date.now() - 13 * HORA } });
    await bot.revisarTandaManana(SABADO);
    assert.ok(aClientes.some((m) => m.numero === c), JSON.stringify(aClientes));
    const s = state.todos()[c];
    assert.strictEqual(s.escalado, false);
    assert.ok(/tanda/.test(s.escaladoResuelto.porque));
  });

  await caso('retoma un escalado y Sonnet vuelve a escalar: sigue escalado y el "Enseguida" no se repite', async () => {
    const c = sembrar(1, SABADO - 14 * HORA, { texto: 'envío a Plottier?', extra: { escalado: true, escaladoCalla: true, escaladoEn: Date.now() - 13 * HORA } });
    sonnetPorTexto([['Plottier', sonnet.escala('pide envío a Plottier')]]);
    await bot.revisarTandaManana(SABADO);
    assert.strictEqual(state.todos()[c].escalado, true);
    assert.ok(!aClientes.some((m) => m.numero === c), 'al cliente no le llega nada: ya estaba escalado');
  });

  await caso('con MODO_BORRADOR no arma ni manda: avisa una vez y marca el día', async () => {
    config.modoBorrador = true;
    sembrar(1, SABADO - HORA);
    const r = await bot.revisarTandaManana(SABADO);
    assert.ok(/hoy no la armé/.test(r.aviso), r.aviso);
    assert.strictEqual(aClientes.length, 0);
    assert.strictEqual(sonnet.pedidos.length, 0);
    assert.strictEqual(await bot.revisarTandaManana(SABADO + 60 * 1000), null);
  });

  await caso('con una tanda manual sin decidir, espera (no marca el día) y la reintenta en el minuto siguiente', async () => {
    sembrar(1, SABADO - HORA);
    const d = state.datosDeTandas();
    d.actual = { id: 99, estado: 'propuesta', creada: SABADO - HORA, vence: SABADO + 5 * HORA };
    state.guardarInternoYa();
    assert.strictEqual(await bot.revisarTandaManana(SABADO), null);
    assert.strictEqual(state.datosDeTandas().manana, undefined);
    assert.strictEqual(aClientes.length, 0);
  });

  await caso('sin chats pendientes avisa que no hay nada y no gasta', async () => {
    const r = await bot.revisarTandaManana(SABADO);
    assert.ok(/No hay chats sin contestar/.test(r.aviso), r.aviso);
    assert.strictEqual(sonnet.pedidos.length, 0);
  });

  p.fin();
})();
