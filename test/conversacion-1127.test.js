'use strict';
/**
 * Cambios del 27/11/2026 (Tomás, tras revisar los chats del 18 al 27/11):
 *   1. El aviso fijo del escalado es más cálido (con emoji) y, para un envío fuera de zona, dice que lo consultamos con
 *      algún transporte.
 *   2. Un escalado de Sonnet con "cierre de la charla" no avisa ni le escribe al cliente, aunque esCierre no conozca la
 *      frase ("Ok gracias por su atención", "Sisi no hay drmaa").
 *   3. esCierre conoce más formas de cerrar.
 *   4. La guardia frena "preguntá por Erasmo" (en el local se pregunta por Franco o Jesús).
 *   5. Un timeout de Sonnet se reintenta una vez.
 *   6. La reactivación no le escribe a un chat en plena compra (alias o transferencia).
 *   7. Las reglas: Franco o Jesús, tela antimaleza, envíos, precio de la granza.
 *
 *   node test/conversacion-1127.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const p = require('./piedra-ayuda')({ CEREBRO_MODO: 'todos' });
const { bot, sonnet, aClientes, alGrupo, mensaje, state, jid, eventos, check, cerebro } = p;
const { esCierre } = require('../src/cierre');
const reactivacion = require('../src/reactivacion');

let n = 900;
const nuevo = () => `54900000${String(++n).padStart(5, '0')}`;
const reglas = fs.readFileSync(path.join(__dirname, '..', 'src', 'cerebro-reglas.md'), 'utf8');

(async () => {
  console.log('\nAviso fijo del escalado\n');
  const cfg = { sinAvisoDesde: 1, sinAvisoHasta: 9, nocheDesde: 20 };
  const deDia = Date.UTC(2026, 10, 27, 18); // 15 h en Argentina
  const deNoche = Date.UTC(2026, 10, 27, 23, 30); // 20:30
  await check('de día y de noche, con emoji; de madrugada, nada', async () => {
    assert.strictEqual(bot.textoDelAvisoDeEscalado(deDia, cfg, 'pide fotos'), 'Ya lo vemos! 😊 Enseguida te respondemos.');
    assert.strictEqual(bot.textoDelAvisoDeEscalado(deNoche, cfg, 'pide fotos'), 'Ya lo vemos! 😊 Te respondemos a primera hora.');
    assert.strictEqual(bot.textoDelAvisoDeEscalado(Date.UTC(2026, 10, 27, 7), cfg, 'pide fotos'), null);
  });
  await check('envío fuera de zona: lo consultamos con algún transporte', async () => {
    assert.strictEqual(bot.textoDelAvisoDeEscalado(deDia, cfg, 'envío fuera de zona: Cutral Có, granza 15 bolsas'), bot.AVISO_FUERA_DE_ZONA);
    assert.strictEqual(bot.textoDelAvisoDeEscalado(deNoche, cfg, 'Envio fuera de zona: Añelo'), bot.AVISO_FUERA_DE_ZONA_NOCHE);
    assert.match(bot.AVISO_FUERA_DE_ZONA, /consultamos con algún transporte/);
    // General Roca no es "fuera de zona": el aviso normal.
    assert.strictEqual(bot.textoDelAvisoDeEscalado(deDia, cfg, 'pide envío a General Roca: el envío depende de la cantidad'), bot.AVISO_ESCALADO);
  });
  await check('en vivo: un escalado fuera de zona le manda al cliente el texto del transporte', async () => {
    const num = nuevo();
    sonnet.guion(sonnet.escala('envío fuera de zona: Cutral Có, granza 15 bolsas'));
    await bot.procesar(mensaje(num, 'llegan a cutral co?'));
    assert.deepStrictEqual(aClientes.map((m) => m.texto), [bot.AVISO_FUERA_DE_ZONA]);
    assert.strictEqual(alGrupo.length, 1);
  });

  console.log('\nCierres después de la despedida\n');
  for (const frase of ['Ok gracias por su atencion.', 'Sisi no hay drmaa', 'Dela muchas gracias']) {
    await check(`"${frase}" + Sonnet escala con "cierre de la charla": ni aviso al grupo ni al cliente`, async () => {
      p.limpiar();
      const num = nuevo();
      sonnet.guion(sonnet.escala('cierre de la charla'));
      await bot.procesar(mensaje(num, frase));
      assert.deepStrictEqual(alGrupo, []);
      assert.deepStrictEqual(aClientes, []);
      const s = state.todos()[jid(num)];
      assert.ok(!s.escalado && !s.escaladoCalla);
      assert.ok(eventos(num, 'silencio').some((e) => e.motivo === 'cierre'));
    });
  }
  await check('una pregunta de verdad con otro motivo sigue escalando', async () => {
    p.limpiar();
    const num = nuevo();
    sonnet.guion(sonnet.escala('pide fotos de la riojana'));
    await bot.procesar(mensaje(num, 'gracias, me pasás fotos de la riojana?'));
    assert.strictEqual(alGrupo.length, 1);
    assert.deepStrictEqual(aClientes.map((m) => m.texto), [bot.AVISO_ESCALADO]);
  });
  await check('esCierre conoce más formas de cerrar, y una pregunta no es un cierre', async () => {
    for (const t of ['Ok gracias por su atencion.', 'Sisi no hay drama', 'Dela muchas gracias', 'Dale dale lo tengo en cuenta', 'Gracias muy amable', 'Dale, no hay problema']) assert.strictEqual(esCierre(t), true, t);
    for (const t of ['hay?', 'no hay stock?', 'no', 'hay roja', 'tenés gris?']) assert.strictEqual(esCierre(t), false, t);
  });

  console.log('\nLa guardia: Franco o Jesús, nunca Erasmo\n');
  await check('frena "preguntá por Erasmo" y deja pasar "Franco o Jesús"', async () => {
    assert.match(cerebro.revisarSalida(['Cuando vengas, preguntá por Erasmo en Belgrano 3090.'], []).guardia, /Franco o Jesús/);
    assert.match(cerebro.revisarSalida(['Consultá por Erasmo en el local.'], []).guardia, /Erasmo/);
    assert.strictEqual(cerebro.revisarSalida(['Cuando vengas, preguntá por Franco o Jesús.'], []).guardia, null);
  });
  await check('si Sonnet lo escribe dos veces, no sale nada al cliente con "Erasmo"', async () => {
    p.limpiar();
    const num = nuevo();
    sonnet.guion(sonnet.responde(['Te esperamos! Preguntá por Erasmo.']), sonnet.responde(['Te esperamos! Preguntá por Franco o Jesús.']));
    await bot.procesar(mensaje(num, 'mañana paso por el local'));
    assert.deepStrictEqual(aClientes.map((m) => m.texto), ['Te esperamos! Preguntá por Franco o Jesús.']);
  });

  console.log('\nTimeout de Sonnet\n');
  await check('un timeout se reintenta una vez y el cliente recibe la respuesta', async () => {
    p.limpiar();
    const num = nuevo();
    sonnet.guion(sonnet.timeout(), sonnet.responde(['Hola! Contame qué estás armando.']));
    await bot.procesar(mensaje(num, 'hola, info?'));
    assert.deepStrictEqual(aClientes.map((m) => m.texto), ['Hola! Contame qué estás armando.']);
  });

  console.log('\nReactivación: en plena compra no\n');
  await check('alias o CBU de la cuenta, o "transferí" del cliente: en plena compra', async () => {
    const f = (quien, texto) => reactivacion.enPlenaCompra([{ quien, texto }]);
    assert.strictEqual(f('cuenta', 'te paso alias'), true);
    assert.strictEqual(f('cuenta', 'Jesuss.galicia'), true);
    assert.strictEqual(f('cliente', 'Ya te transferí'), true);
    assert.strictEqual(f('cliente', 'te mando el comprobante'), true);
    assert.strictEqual(f('cliente', 'puedo transferir?'), false);
    assert.strictEqual(f('cliente', 'hay que dejar seña?'), false);
    assert.strictEqual(f('cuenta', 'No se piden señas'), false);
  });

  console.log('\nLas reglas\n');
  await check('dicen Franco o Jesús, la tela antimaleza, los envíos y el precio de la granza', async () => {
    assert.match(reglas, /pregunte por Franco o Jesús/);
    assert.match(reglas, /Nunca le digas que pregunte por Erasmo/);
    assert.match(reglas, /`cotizar_tela_antimaleza`/);
    assert.match(reglas, /envío fuera de zona/);
    assert.match(reglas, /General Roca/);
    assert.match(reglas, /Nunca digas "te paso el precio" sin pasarlo/);
    assert.match(reglas, /linea_cantidad/);
    assert.ok(!/todavía no tiene precio cargado/.test(reglas), 'quedó la regla vieja de la tela sin precio');
  });

  p.fin();
})();
