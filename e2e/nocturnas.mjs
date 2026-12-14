// Comprobaciones del día siguiente a pruebas-api.mjs: lo que han hecho solos los procesos programados.
// Uso: node nocturnas.mjs   (mañana, con la instancia arqa y la real en marcha)
import fs from 'node:fs';
import { client, waitFor } from './api.mjs';

const st = JSON.parse(fs.readFileSync('resultados/estado-noche.json', 'utf8'));
const { ids, submissionDate, feedbackDate } = st;
const B = 'http://localhost:8180';
const results = [];
function check(id, desc, ok, detail = '') {
  results.push({ id, desc, ok: !!ok, detail: ok ? '' : detail });
  console.log(`${ok ? '  OK ' : '  FALLO'} ${id} ${desc}${ok ? '' : '  →  ' + detail}`);
}
const j = (x) => JSON.stringify(x).slice(0, 400);
const madrid = (iso) => iso && new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' });

await waitFor(B);
const api = client(B);
await api.login('admin@arktic.local', 'admin1234');
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
console.log(`Hoy ${today}; envío de referencia ${submissionDate}; feedback publicado con fecha ${feedbackDate}\n`);

console.log('# Procesos programados (instancia de pruebas)');
const jobs = (await api.call('GET', '/api/jobs')).data;
for (const x of jobs) console.log(`  ${x.name.padEnd(16)} última ${madrid(x.lastRunAt)} (${x.lastTrigger}) · prevista ${madrid(x.lastScheduledFor)} · próxima ${madrid(x.nextRunAt)}${x.pending ? ' · PENDIENTE' : ''}`);
const job = (n) => jobs.find((x) => x.name === n) ?? {};
const ranToday = (n) => (job(n).lastRunAt ?? '').slice(0, 10) >= today.slice(0, 10) || madrid(job(n).lastRunAt)?.startsWith(new Date().toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' }));
check('NOC-01', 'Catálogos sincronizados hoy (4:00 o recuperado al encender)', ranToday('catalog-sync'), j(job('catalog-sync')));
check('NOC-02', 'Feedback descargado hoy (4:30 o recuperado)', ranToday('feedback-sync'), j(job('feedback-sync')));
check('NOC-03', 'Avisos ejecutados hoy (9:00 o recuperado)', ranToday('notifications'), j(job('notifications')));
check('NOC-04', 'Ningún proceso pendiente', jobs.every((x) => !x.pending), j(jobs.filter((x) => x.pending)));

console.log('\n# Feedback de imputaciones (publicado con fecha del día siguiente, como BBVA)');
const files = (await api.call('GET', '/api/feedback')).data;
const f = files.find((x) => x.submissionDate === submissionDate);
check('NOC-05', `Feedback del envío del ${submissionDate} descargado y casado`, f && f.rejectedCount === 1 && f.matchedCount === f.rowCount, j(files));
const ana = (await api.call('GET', `/api/persons/${ids.XE200001}/month?year=2026&month=12`)).data.days.find((d) => d.date === '2026-12-10');
check('NOC-06', 'El 10/12 de Ana queda marcado con APV_03 en la línea de formación', ana?.hasRejections && ana.lines.some((l) => l.taskTypeCode === '03.01' && l.rejectReason === 'APV_03'), j(ana));
const dash = (await api.call('GET', '/api/dashboard')).data;
check('NOC-07', 'Situación: 1 persona con rechazos y ningún feedback pendiente', dash.totals.personsWithRejections === 1 && dash.pendingFeedbackDates.length === 0, j({ totals: dash.totals, pend: dash.pendingFeedbackDates }));

console.log('\n# Feedback de altas');
const persons = (await api.call('GET', '/api/persons')).data;
const p = (uid) => persons.find((x) => x.uid === uid) ?? {};
check('NOC-08', 'Carla y Fernando registrados, con alta desde el día siguiente al envío', ['XE200003', 'XE200006'].every((u) => p(u).registrationStatus === 'REGISTERED' && p(u).startDate === feedbackDate), j(['XE200003', 'XE200006'].map(p)));
check('NOC-09', 'Dani rechazado con APV_UR_01', p('XE200004').registrationStatus === 'REJECTED' && p('XE200004').registrationReason === 'APV_UR_01', j(p('XE200004')));

console.log('\n# Envíos programados');
const calls = (await api.call('GET', '/api/uploads')).data;
const onRef = calls.filter((c) => c.submissionDate === submissionDate);
check('NOC-10', `El ${submissionDate} no hubo envíos extra a las 18:00/21:00 (sin cambios y cuota agotada)`, onRef.length === 3 && onRef.every((c) => c.ok), j(onRef));
const hour = Number(new Date().toLocaleString('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hour12: false }));
if (hour >= 13) {
  const onToday = calls.filter((c) => c.submissionDate === today);
  check('NOC-11', 'Hoy el envío de las 13:00 ha salido solo', onToday.some((c) => c.ok), j(onToday));
} else console.log('  (antes de las 13:00: el envío programado de hoy todavía no toca)');

console.log('\n# Avisos');
const notes = (await api.call('GET', '/api/notifications?limit=50')).data;
const todays = notes.filter((n) => (madrid(n.sentAt) ?? '').startsWith(new Date().toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' })));
for (const n of todays) console.log(`  ${n.kind} → ${n.recipientEmail}: ${n.subject}`);
check('NOC-12', 'Aviso de rechazos a Ana y resumen al gestor', todays.some((n) => n.kind === 'REJECTIONS' && n.personId === ids.XE200001) && todays.some((n) => n.kind === 'MANAGER_SUMMARY'), j(todays));

console.log('\n# Instancia real (DEV, solo lectura)');
try {
  const real = client('http://localhost:8080');
  await real.login('admin@arktic.local', 'admin1234');
  const cats = (await real.call('GET', '/api/catalogs')).data;
  const okToday = cats.every((c) => (madrid(c.lastSuccessAt) ?? '').startsWith(new Date().toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' })));
  for (const c of cats) console.log(`  ${c.catalog.padEnd(36)} último OK ${madrid(c.lastSuccessAt)} · ${c.rowCount} filas ${c.lastError ?? ''}`);
  check('NOC-13', 'DEV: los 8 catálogos descargados hoy', okToday && cats.length === 8, '');
  const up = (await real.call('GET', '/api/uploads')).data;
  check('NOC-14', 'DEV: ningún envío (solo lectura)', up.length === 0, j(up));
} catch (e) { check('NOC-13', 'DEV accesible', false, e.message); }

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} OK`);
fs.writeFileSync('resultados/nocturnas.md', [`# Comprobaciones nocturnas — ${new Date().toISOString()}`, '', `${results.length - failed.length} de ${results.length} correctas.`, '', '| Caso | Prueba | Resultado |', '|---|---|---|',
  ...results.map((r) => `| ${r.id} | ${r.desc} | ${r.ok ? 'OK' : 'FALLO: ' + String(r.detail).replace(/\|/g, '\\|').slice(0, 300)} |`)].join('\n') + '\n');
