// Pruebas de interfaz contra la instancia aislada (http://localhost:4300) con el Edge del sistema.
// Requiere haber pasado antes pruebas-api.mjs (datos de prueba). No cambia lo que se envía hoy.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const B = 'http://localhost:4300';
const OUT = 'resultados/ui';
fs.mkdirSync(OUT, { recursive: true });
const ids = JSON.parse(fs.readFileSync('resultados/estado-noche.json', 'utf8')).ids;

const results = [];
function check(id, desc, ok, detail = '') {
  results.push({ id, desc, ok: !!ok, detail: ok ? '' : detail });
  console.log(`${ok ? '  OK ' : '  FALLO'} ${id} ${desc}${ok ? '' : '  →  ' + detail}`);
}

const browser = await chromium.launch({ channel: 'msedge' });

async function session(viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, locale: 'es-ES' });
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push('consola: ' + m.text().slice(0, 200)); });
  page.on('pageerror', (e) => problems.push('js: ' + e.message.slice(0, 200)));
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) problems.push(`${r.status()} ${r.url()}`); });
  return { ctx, page, problems };
}
const settle = async (page) => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(400); };
async function login(page, email, password, start = '/login') {
  await page.goto(B + start);
  await page.waitForURL(/login/);
  await settle(page);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.waitForURL((u) => !u.pathname.includes('login'), { waitUntil: 'commit', timeout: 10000 }).catch(() => {});
  await settle(page);
}

// ---------------------------------------------------------------- login
console.log('\n# Login');
{
  const { ctx, page } = await session();
  await login(page, 'admin@arktic.local', 'admin1234', '/login');
  check('UI-01', 'Entrar directamente por /login con navegador limpio', page.url().endsWith('/situacion'), page.url());
  await page.getByRole('button', { name: /logout|Cerrar sesión|Salir/i }).first().click().catch(async () => {
    await page.locator('button:has(mat-icon:text("logout"))').click();
  });
  await page.waitForURL(/login/, { timeout: 5000 }).catch(() => {});
  check('UI-02', 'Cerrar sesión vuelve al login', page.url().includes('/login'), page.url());
  await page.goto(B + '/personas');
  await page.waitForURL(/login/, { timeout: 5000 }).catch(() => {});
  check('UI-03', 'Tras cerrar sesión, una ruta interna lleva al login', page.url().includes('/login'), page.url());
  await page.getByLabel('Email').fill('admin@arktic.local');
  await page.getByLabel('Contraseña').fill('incorrecta');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.waitForTimeout(1500);
  const txt = await page.locator('body').innerText();
  check('UI-04', 'Contraseña incorrecta muestra un error y no entra', page.url().includes('/login') && /incorrect|inválid|error|no coinciden/i.test(txt), txt.slice(0, 200));
  await page.screenshot({ path: `${OUT}/login-error.png` });
  await ctx.close();
}

// ---------------------------------------------------------------- pantallas del gestor
console.log('\n# Pantallas del gestor');
const { ctx, page, problems } = await session();
await login(page, 'admin@arktic.local', 'admin1234', '/');
const routes = [
  ['situacion', 'Situación del periodo'], ['personas', 'Personas'], [`personas/${ids.XE200001}`, 'Ana Pruebas'],
  [`personas/${ids.XE200001}/mes`, 'Mes de Ana Pruebas'], ['envios', 'Envíos a Activity Report'], ['altas', 'Altas en Activity Report'],
  ['rechazos', 'Rechazos y feedback'], ['importar', 'Importar desde CSV'], ['catalogos', 'Catálogos de Activity Report'],
  ['festivos', 'Festivos'], ['usuarios', 'Usuarios del panel'],
];
for (const [r, title] of routes) {
  problems.length = 0;
  await page.goto(`${B}/${r}`);
  await settle(page);
  const body = await page.locator('body').innerText();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
  check(`UI-P-${r.split('/')[0]}${r.includes('mes') ? '-mes' : r.includes('/') ? '-ficha' : ''}`, `/${r} carga ("${title}") sin errores`, body.includes(title) && problems.length === 0 && !overflow,
    `${body.includes(title) ? '' : 'sin título; '}${overflow ? 'scroll horizontal; ' : ''}${problems.join(' | ')}`);
  await page.screenshot({ path: `${OUT}/${r.replace(/\//g, '_')}.png`, fullPage: true });
}

// Situación: datos esperados
await page.goto(B + '/situacion'); await settle(page);
{
  const body = await page.locator('body').innerText();
  check('UI-S-01', 'Situación muestra Carla con huecos y la fecha límite 19/12', body.includes('Carla Pruebas') && body.includes('19/12'), body.slice(0, 300));
  check('UI-S-02', 'Cuota 3 / 3 tras los envíos de la batería', /3\s*\/\s*3/.test(body), '');
}

// Editar un día futuro desde el mes (no entra en el envío de hoy) y deshacerlo
console.log('\n# Editar día');
{
  await page.goto(`${B}/personas/${ids.XE200001}/mes`); await settle(page);
  const row = page.locator('tr', { hasText: '16/12' }).first();
  await row.scrollIntoViewIfNeeded();
  await row.getByText('Editar').click();
  await page.waitForTimeout(500);
  await page.getByRole('radio', { name: 'No imputable' }).click();
  await page.getByLabel('Nota').fill('Prueba UI');
  await page.screenshot({ path: `${OUT}/editar-dia.png` });
  await page.getByRole('button', { name: 'Guardar' }).click();
  await page.waitForTimeout(1200); await settle(page);
  const rowTxt = await page.locator('tr', { hasText: '16/12' }).first().innerText();
  check('UI-D-01', 'Guardar día como no imputable desde el diálogo', /No imputable/i.test(rowTxt), rowTxt);
  await page.locator('tr', { hasText: '16/12' }).first().getByText('Volver a plantilla').click();
  await page.waitForTimeout(400);
  const confirm = page.getByRole('button', { name: 'Eliminar excepción' });
  if (await page.locator('mat-dialog-container').count()) await confirm.click();
  await page.waitForTimeout(1200); await settle(page);
  const rowTxt2 = await page.locator('tr', { hasText: '16/12' }).first().innerText();
  check('UI-D-02', 'Volver a plantilla desde el mes', /Plantilla/.test(rowTxt2) && !/Prueba UI/.test(rowTxt2), rowTxt2);
  // Un día cerrado no se puede editar
  await page.getByRole('button', { name: /chevron_left|anterior/i }).first().click().catch(() => {});
  await settle(page);
  const novRow = page.locator('tr', { hasText: '20/11' }).first();
  const disabled = await novRow.count() ? await novRow.getByText('Editar').evaluate((el) => (el.closest('button,a')?.disabled ?? false) || el.closest('button,a')?.getAttribute('aria-disabled') === 'true' || getComputedStyle(el).pointerEvents === 'none' || !!el.closest('[disabled]')) : null;
  check('UI-D-03', 'En noviembre (cerrado) el botón Editar está desactivado', disabled === true, String(disabled));
}

// Diálogo de nueva persona: GPS propuesto y validación
console.log('\n# Diálogos');
{
  await page.goto(B + '/personas'); await settle(page);
  await page.getByRole('button', { name: /Nueva persona/ }).click();
  await page.waitForTimeout(500);
  const gps = await page.getByLabel(/Código GPS/).inputValue();
  const saveDisabled = await page.getByRole('button', { name: 'Guardar' }).isDisabled();
  check('UI-N-01', 'Nueva persona: GPS propuesto y Guardar desactivado vacío', gps === '0000417143' && saveDisabled, `${gps} ${saveDisabled}`);
  const overlap = await page.evaluate(() => {
    // ¿Algún texto de ayuda se monta sobre el campo siguiente?
    const hints = [...document.querySelectorAll('mat-dialog-container mat-hint, mat-dialog-container .mat-mdc-form-field-hint')];
    const fields = [...document.querySelectorAll('mat-dialog-container .mat-mdc-text-field-wrapper')];
    const bad = [];
    for (const h of hints) {
      const hr = h.getBoundingClientRect();
      for (const f of fields) {
        const fr = f.getBoundingClientRect();
        if (hr.bottom > fr.top + 1 && hr.top < fr.bottom - 1 && hr.right > fr.left && hr.left < fr.right) bad.push(h.textContent.trim().slice(0, 40));
      }
    }
    return bad;
  });
  check('UI-N-02', 'Nueva persona: los textos de ayuda no se solapan con otros campos', overlap.length === 0, overlap.join(' | '));
  await page.screenshot({ path: `${OUT}/nueva-persona.png` });
  await page.keyboard.press('Escape');
  await page.goto(B + '/usuarios'); await settle(page);
  await page.getByRole('button', { name: /Nuevo usuario/ }).click();
  await page.waitForTimeout(500);
  const cut = await page.evaluate(() => [...document.querySelectorAll('mat-dialog-container mat-hint, mat-dialog-container .mat-mdc-form-field-hint')]
    .filter((h) => h.scrollWidth > h.clientWidth + 1).map((h) => h.textContent.trim()));
  check('UI-N-03', 'Nuevo usuario: textos de ayuda completos', cut.length === 0, cut.join(' | '));
  await page.screenshot({ path: `${OUT}/nuevo-usuario.png` });
  await page.keyboard.press('Escape');
}

// Importar personas: Comprobar (no guarda)
{
  await page.goto(B + '/importar?tab=personas'); await settle(page);
  await page.locator('input[type=file]').first().setInputFiles('../docs/qa/ficheros/personas-ejemplo.csv');
  await page.getByRole('button', { name: /Comprobar/ }).click();
  await page.waitForTimeout(1500);
  const body = await page.locator('body').innerText();
  check('UI-I-01', 'Importar personas → Comprobar muestra el resumen sin guardar', /todavía no se ha guardado nada/i.test(body), body.slice(0, 200));
}

// Envíos: previsualizar
{
  await page.goto(B + '/envios'); await settle(page);
  await page.getByRole('button', { name: /Previsualizar/ }).click();
  await page.waitForTimeout(1500);
  const body = await page.locator('body').innerText();
  check('UI-E-01', 'Envíos → Previsualizar muestra días, filas y CSV', /Previsualización/.test(body) && /CSV generado/.test(body), body.slice(0, 200));
}
await ctx.close();

// ---------------------------------------------------------------- consultor
console.log('\n# Consultor');
{
  const { ctx: c2, page: p2, problems: pr2 } = await session();
  await login(p2, 'ana.pruebas@arktic.local', 'ana12345', '/');
  const menu = await p2.locator('mat-nav-list, nav').first().innerText().catch(() => '');
  check('UI-C-01', 'El consultor entra en Mi mes y solo ve esa opción', p2.url().endsWith('/mi-mes') && /Mi mes/.test(menu) && !/Personas|Envíos/.test(menu), `${p2.url()} ${menu}`);
  await p2.goto(B + '/envios'); await settle(p2);
  check('UI-C-02', 'El consultor no puede abrir Envíos', !p2.url().endsWith('/envios'), p2.url());
  await p2.goto(`${B}/personas/${ids.XE200002}/mes`); await settle(p2);
  const body = await p2.locator('body').innerText();
  check('UI-C-03', 'El consultor no ve el mes de otra persona', !body.includes('Bruno Pruebas'), p2.url());
  check('UI-C-04', 'Sin errores de consola en la sesión del consultor', pr2.filter((x) => !/status of 40[13]/.test(x)).length === 0, pr2.join(' | '));
  await c2.close();
}

// ---------------------------------------------------------------- pantalla pequeña
console.log('\n# Pantalla pequeña (1280x720 y 1024x768)');
for (const vp of [{ width: 1280, height: 720 }, { width: 1024, height: 768 }]) {
  const { ctx: c3, page: p3 } = await session(vp);
  await login(p3, 'admin@arktic.local', 'admin1234', '/');
  const bad = [];
  for (const r of ['situacion', 'personas', `personas/${ids.XE200001}/mes`, 'envios', 'importar']) {
    await p3.goto(`${B}/${r}`); await settle(p3);
    if (await p3.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2)) bad.push(r);
  }
  await p3.goto(`${B}/personas/${ids.XE200001}/mes`); await settle(p3);
  await p3.screenshot({ path: `${OUT}/mes-${vp.width}.png` });
  check(`UI-R-${vp.width}`, `Sin scroll horizontal a ${vp.width}x${vp.height}`, bad.length === 0, bad.join(', '));
  await c3.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} OK`);
const md = [`# Pruebas de interfaz — ${new Date().toISOString()}`, '', `${results.length - failed.length} de ${results.length} correctas. Capturas en resultados/ui/.`, '', '| Caso | Prueba | Resultado |', '|---|---|---|',
  ...results.map((r) => `| ${r.id} | ${r.desc} | ${r.ok ? 'OK' : 'FALLO: ' + String(r.detail).replace(/\|/g, '\\|').slice(0, 250)} |`)];
fs.writeFileSync('resultados/ui.md', md.join('\n') + '\n');
