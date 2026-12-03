const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

test('pantalla permite guardar, recuperar y finalizar un intento sin exponer claves', async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage(); let respuestas = {}, revision = 0, finalizado = false;
    const items = Array.from({ length: 7 }, (_, i) => ({ id: `E0${i + 1}`, titulo: 'Prueba', consigna: 'Consigna', formato: i < 5 ? 'opcion' : 'codigo', opciones: ['a','b','c','d'] }));
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.google={accounts:{id:{initialize(x){window.loginCallback=x.callback},renderButton(){}}}}' }));
    await page.route('**/api/**', async route => {
      const data = route.request().postDataJSON(); let body;
      if (route.request().url().endsWith('/auth/google')) body = { ok: true, sessionToken: 'sesion-test' };
      else if (data.accion === 'iniciar') body = { ok: true, ejercicios: items, respuestas, revision };
      else { assert.equal(data.revision, revision); respuestas = data.respuestas; revision++; finalizado = data.accion === 'finalizar'; body = { ok: true, revision, finalizado }; }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    const filename = path.resolve(__dirname, '../../../actividades-pm/pm-actividades-hub/2026/pi/ape/evaluacion/index.html');
    await page.goto(pathToFileURL(filename).href); await page.evaluate(() => window.loginCallback({ credential: 'test' }));
    await page.waitForSelector('#actividad:not([hidden])');
    await page.locator('[data-id=E01] input').first().check();
    await page.locator('[data-id=E06] [name=codigo]').fill('class Main {\n}\n');
    await page.locator('[data-id=E06] [name=entrada]').first().fill('0 5');
    await page.locator('#guardar').click(); await page.getByText('Avances guardados.').waitFor();
    await page.reload(); await page.waitForSelector('#actividad:not([hidden])');
    assert.equal(await page.locator('[data-id=E06] [name=codigo]').inputValue(), 'class Main {\n}\n');
    page.once('dialog', dialog => dialog.accept()); await page.locator('#finalizar').click(); await page.getByText('Evaluación finalizada y guardada para revisión docente.').waitFor();
    assert.equal(finalizado, true); assert.equal(await page.locator('[data-id=E06] [name=codigo]').isDisabled(), true);
  } finally { await browser.close(); }
});

test('panel docente corrige y publica devolución únicamente a pedido', async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage();
    const banco = Array.from({ length: 7 }, (_, i) => ({ identificador: `E0${i + 1}`, formato: i < 5 ? 'opcion' : 'codigo', datos: { clave: 0, consigna: 'Consigna', opciones: ['a', 'b', 'c', 'd'] } }));
    const intento = { id: 1, nombre: 'Prueba', apellido: 'Aislada', respuestas: { E06: { codigo: 'class Main {}', pruebas: [{ entrada: '0 5', salida: '0 0 EXACTO', caso: 'borde' }] } }, puntajeObjetivo: 3, total: null, finalizado: 'fecha', nota_e06: null, nota_e07: null, devolucion_publicada: false };
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.google={accounts:{id:{initialize(x){window.loginCallback=x.callback},renderButton(){}}}}' }));
    await page.route('**/api/**', async route => { const data = route.request().postDataJSON(); if (data.accion === 'corregir') { intento.nota_e06 = data.e06Codigo + data.e06Pruebas; intento.nota_e07 = data.e07Codigo + data.e07Pruebas; intento.total = 3 + intento.nota_e06 + intento.nota_e07; intento.aprobado = true; } if (data.accion === 'publicar-devolucion') intento.devolucion_publicada = true; await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, banco, intentos: [intento] }) }); });
    const filename = path.resolve(__dirname, '../../../actividades-pm/pm-actividades-hub/2026/pi/ape/evaluacion/docente/index.html');
    await page.goto(pathToFileURL(filename).href); await page.evaluate(() => window.loginCallback({ credential: 'test' }));
    await page.getByText('pendiente de revisión', { exact: false }).waitFor();
    await page.locator('[name=e06Codigo]').fill('1'); await page.locator('[name=e06Pruebas]').fill('0'); await page.locator('[name=e07Codigo]').fill('2'); await page.locator('[name=e07Pruebas]').fill('0'); await page.getByRole('button', { name: 'Guardar corrección' }).click();
    await page.getByText('6 / 10', { exact: false }).waitFor(); assert.equal(intento.devolucion_publicada, false);
    page.once('dialog', dialog => dialog.accept()); await page.getByRole('button', { name: 'Publicar devolución' }).click();
    await page.getByRole('button', { name: 'Devolución publicada' }).waitFor(); assert.equal(intento.devolucion_publicada, true);
  } finally { await browser.close(); }
});
