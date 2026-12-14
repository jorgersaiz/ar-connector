// Solo lectura contra la instancia real (DEV, puerto 8080): catálogos, configuración, procesos y envíos.
// No sube nada: la instancia real tiene AR_UPLOADS_ENABLED=false.
import { client, waitFor } from './api.mjs';

const B = 'http://localhost:8080';
await waitFor(B);
const api = client(B);
await api.login('admin@arktic.local', 'admin1234');
const cfg = (await api.call('GET', '/api/config')).data;
console.log('entorno', cfg.environment, '· envíos activados:', cfg.uploadsEnabled);
if (process.argv.includes('--sync')) {
  const sync = (await api.call('POST', '/api/catalogs/sync')).data;
  for (const c of sync) console.log(' ', c.catalog.padEnd(36), c.success ? 'OK   ' : 'FALLO', String(c.rowCount).padStart(6), c.error ?? '');
} else {
  const st = (await api.call('GET', '/api/catalogs')).data;
  for (const c of st) console.log(' ', c.catalog.padEnd(36), 'último OK', c.lastSuccessAt, 'filas', c.rowCount, c.lastError ?? '');
}
const jobs = (await api.call('GET', '/api/jobs')).data;
for (const j of jobs) console.log(' ', j.name.padEnd(24), 'última', j.lastRunAt, j.lastTrigger ?? '', '· próxima', j.nextRunAt, j.pending ? 'PENDIENTE' : '');
const up = (await api.call('GET', '/api/uploads')).data;
console.log('llamadas de envío registradas:', up.length);
