// Comprobación puntual del borrado de plantillas (PER-11b) sin tocar lo ya enviado:
// usa a Elena (XE200005) y fechas de 2027, que no entran en ningún envío.
import fs from 'node:fs';
import { client, waitFor } from './api.mjs';
const B = 'http://localhost:8180';
await waitFor(B);
const api = client(B);
await api.login('admin@arktic.local', 'admin1234');
const before = JSON.parse(fs.readFileSync('resultados/estado-noche.json', 'utf8'));
const pv0 = (await api.call('GET', '/api/uploads/preview')).data.csv;
const elena = (await api.call('GET', '/api/persons')).data.find((p) => p.uid === 'XE200005');
const list = async () => (await api.call('GET', `/api/persons/${elena.id}/templates`)).data;
const t0 = await list();
console.log('antes:', t0.map((t) => `${t.validFrom}→${t.validTo ?? '∞'}`).join(', '));
const created = (await api.call('POST', `/api/persons/${elena.id}/templates`, { validFrom: '2027-01-04', validTo: null, lines: [{ taskTypeCode: '03.02', minutes: 240 }, { taskTypeCode: '03.01', minutes: 240 }] })).data;
const t1 = await list();
console.log('con la nueva:', t1.map((t) => `${t.validFrom}→${t.validTo ?? '∞'}`).join(', '));
await api.call('DELETE', `/api/persons/${elena.id}/templates/${created.id}`);
const t2 = await list();
console.log('tras borrarla:', t2.map((t) => `${t.validFrom}→${t.validTo ?? '∞'}`).join(', '));
const ok1 = t1.some((t) => t.validTo === '2027-01-03');
const ok2 = t2.length === t0.length && t2.every((t, i) => t.validTo === t0[i].validTo);
const pv1 = (await api.call('GET', '/api/uploads/preview')).data.csv;
console.log(`${ok1 ? 'OK ' : 'FALLO'} la nueva cierra la anterior el día antes`);
console.log(`${ok2 ? 'OK ' : 'FALLO'} PER-11b al borrar la nueva, la anterior vuelve a quedar sin fin`);
console.log(`${pv0 === pv1 ? 'OK ' : 'FALLO'} el fichero a enviar no ha cambiado`);
