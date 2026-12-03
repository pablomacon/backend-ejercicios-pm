import test from 'node:test';
import assert from 'node:assert/strict';
import { validarRespuestas, resumen, nota } from '../lib/evaluacion-ape.js';
import { crearHandlerEvaluacion } from '../lib/evaluacion-ape-handler.js';
import { crearHandlerDocente } from '../lib/evaluacion-ape-docente-handler.js';
import ape from '../api/ape.js';

const respuesta = () => ({ setHeader() {}, status(n) { this.statusCode = n; return this; }, json(x) { this.body = x; return this; }, end() { return this; } });
const req = body => ({ method: 'POST', headers: {}, body });
const pruebas = () => Array.from({ length: 3 }, () => ({ entrada: '1\n2', salida: '3', caso: 'borde' }));
test('la ruta compartida rechaza sesiones ausentes para estudiante y docente', async () => {
  for (const tipoEvaluacion of ['estudiante', 'docente']) { const res = respuesta(); await ape(req({ tipoEvaluacion, accion: 'iniciar' }), res); assert.equal(res.statusCode, 401); }
});
test('valida datos y conserva exactamente los saltos de línea', () => {
  const x = { E01: 0, E06: { codigo: '\nclass X {\n}\n', pruebas: pruebas() } };
  assert.deepEqual(validarRespuestas(x), x);
  for (const bad of [{ E01: 4 }, { E01: '1' }, { E99: 1 }, { E06: { codigo: '', explicacion: '', extra: 1 } }, []]) assert.equal(validarRespuestas(bad), null);
});
test('total pendiente hasta corregir ambos programas y aprobación desde 5', () => {
  const banco = Array.from({ length: 5 }, (_, i) => ({ identificador: `E0${i + 1}`, datos: { clave: 0 } }));
  const i = { respuestas: { ...Object.fromEntries(banco.map(x => [x.identificador, 0])), E06: { codigo: 'class Main {}' } }, nota_e06: 2, e06_codigo: 2, nota_e07: null };
  assert.deepEqual(resumen(i, banco), { puntajeObjetivo: 3, total: null, aprobado: null });
  assert.deepEqual(resumen({ ...i, nota_e07: 0 }, banco), { puntajeObjetivo: 3, total: 5, aprobado: true });
  assert.equal(resumen({ ...i, respuestas: { ...i.respuestas, E06: { codigo: ' ' } }, nota_e07: 0 }, banco).aprobado, false);
  assert.equal(resumen({ ...i, respuestas: { ...i.respuestas, E06: { codigo: '' }, E07: { codigo: 'class Main {}' } }, e06_codigo: 0, e07_codigo: 2, nota_e06: 0, nota_e07: 2 }, banco).aprobado, true);
  assert.equal(nota(0), 0); assert.equal(nota(3), 3); assert.equal(nota(3.1), null); assert.equal(nota('1'), null);
});
test('contenido no revela claves y estudiantes ajenos son rechazados', async () => {
  let permitido = true;
  const banco = Array.from({ length: 7 }, (_, i) => ({ identificador: `E0${i + 1}`, formato: i < 5 ? 'opcion' : 'codigo', datos: { consigna: 'x', opciones: ['a','b','c','d'], clave: 2, justificacion: 'secreto', java: 'secreto' } }));
  const sql = async strings => { const q = strings.join('?'); if (q.includes('FROM estudiantes e')) { assert.match(q, /JOIN evaluacion_ape_autorizados/); return permitido ? [{ id: 1001, grupo: '1MG', actividad_id: 100 }] : []; } if (q.includes('evaluacion_ape_iniciar')) return [{ respuestas: {}, revision: 0, finalizado: null }]; if (q.includes('FROM ape_ejercicios')) return banco; throw Error(q); };
  const handler = crearHandlerEvaluacion(() => sql, () => ({ email: 'test@example.invalid' }));
  let res = respuesta(); await handler(req({ accion: 'iniciar', sessionToken: 'x' }), res);
  assert.equal(res.statusCode, 200); assert.equal(res.body.ejercicios.length, 7); assert.doesNotMatch(JSON.stringify(res.body), /clave|justificacion|secreto/);
  permitido = false; res = respuesta(); await handler(req({ accion: 'iniciar', sessionToken: 'x' }), res); assert.equal(res.statusCode, 403);
});
test('la API de corrección deniega cuentas fuera del grupo docente', async () => {
  const sql = async () => [];
  const handler = crearHandlerDocente(() => sql, async () => 'x@example.invalid');
  const res = respuesta(); await handler(req({ idToken: 'x', accion: 'listar' }), res); assert.equal(res.statusCode, 403);
});
test('sesiones inválidas no acceden a la evaluación', async () => {
  const handler = crearHandlerEvaluacion(() => { throw Error('no debe consultar'); }, () => null);
  const res = respuesta(); await handler(req({ accion: 'iniciar' }), res); assert.equal(res.statusCode, 401);
});
test('la devolución no se entrega antes de que se publique', async () => {
  const sql = async strings => { const q = strings.join('?'); if (q.includes('FROM estudiantes e')) return [{ id: 1001, grupo: '1MG', actividad_id: 1 }]; if (q.includes('FROM evaluacion_ape_intentos')) return []; throw Error(q); };
  const handler = crearHandlerEvaluacion(() => sql, () => ({ email: 'test@example.invalid' }));
  const res = respuesta(); await handler(req({ accion: 'resultado' }), res); assert.equal(res.statusCode, 404); assert.equal(Object.hasOwn(res.body, 'total'), false);
});

test('flujo de guardado, recarga, finalización y corrección mantiene privacidad', async () => {
  const banco = Array.from({ length: 7 }, (_, i) => ({ identificador: `E0${i + 1}`, formato: i < 5 ? 'opcion' : 'codigo', datos: { consigna: 'Ejercicio', opciones: ['a','b','c','d'], clave: 0 } }));
  let intento = null;
  const sql = async (strings, ...values) => {
    const q = strings.join('?');
    if (q.includes('FROM estudiantes e')) return [{ id: 1001, grupo: '1MG', actividad_id: 1 }];
    if (q.includes('FROM estudiantes WHERE')) return [{ id: 1002 }];
    if (q.includes('evaluacion_ape_iniciar')) { intento ||= { id: 3, estudiante_id: 1001, nombre: 'Prueba', apellido: 'Aislada', respuestas: {}, revision: 0, finalizado: null, nota_e06: null, nota_e07: null }; return [intento]; }
    if (q.includes('evaluacion_ape_guardar')) { const [a, e, json, finalizar, revision] = values; if (!intento || intento.finalizado || intento.revision !== revision) return []; intento = { ...intento, respuestas: JSON.parse(json), revision: revision + 1, finalizado: finalizar ? 'ahora' : null }; return [intento]; }
    if (q.includes('UPDATE evaluacion_ape_intentos')) { if (!intento.finalizado) return []; intento = { ...intento, nota_e06: values[0], nota_e07: values[1], e06_codigo: values[2], e07_codigo: values[4], observaciones: values[6] }; return [{ id: 3 }]; }
    if (q.includes('FROM ape_ejercicios')) return banco;
    if (q.includes('FROM evaluacion_ape_intentos')) return [intento];
    throw Error(q);
  };
  const estudiante = crearHandlerEvaluacion(() => sql, () => ({ email: 'prueba@example.invalid' }));
  const docente = crearHandlerDocente(() => sql, async () => 'docente@example.invalid');
  let res = respuesta(); await estudiante(req({ accion: 'iniciar' }), res); assert.equal(res.statusCode, 200); assert.doesNotMatch(JSON.stringify(res.body), /clave/);
  const datos = { E01: 0, E02: 0, E03: 0, E04: 0, E05: 0, E06: { codigo: 'uno\ndos', pruebas: pruebas() }, E07: { codigo: 'tres', pruebas: pruebas() } };
  res = respuesta(); await estudiante(req({ accion: 'guardar', revision: 0, respuestas: datos }), res); assert.equal(res.body.revision, 1);
  res = respuesta(); await estudiante(req({ accion: 'iniciar' }), res); assert.deepEqual(res.body.respuestas, datos);
  res = respuesta(); await docente(req({ accion: 'listar', idToken: 'docente' }), res); assert.equal(res.body.intentos[0].total, null);
  res = respuesta(); await estudiante(req({ accion: 'finalizar', revision: 1, respuestas: datos }), res); assert.equal(res.body.finalizado, true);
  res = respuesta(); await estudiante(req({ accion: 'guardar', revision: 2, respuestas: datos }), res); assert.equal(res.statusCode, 409);
  res = respuesta(); await docente(req({ accion: 'corregir', idToken: 'docente', intentoId: 3, e06Codigo: 1, e06Pruebas: 0, e07Codigo: 2, e07Pruebas: 0, observaciones: 'Revisado' }), res);
  assert.equal(res.statusCode, 200); assert.equal(res.body.intentos[0].total, 6); assert.equal(res.body.intentos[0].aprobado, true);
});
