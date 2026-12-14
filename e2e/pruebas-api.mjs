// Pruebas funcionales por API contra la instancia aislada "arqa" (modo filesystem, puerto 8180).
// Uso: node pruebas-api.mjs   (con la base de datos de arqa recién creada)
// Deja el estado final preparado para las comprobaciones nocturnas (ver nocturnas.mjs).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { client, waitFor } from './api.mjs';

const B = 'http://localhost:8180';
const CAT = path.resolve('../samples/e2e-catalogues');
const TODAY = '2026-12-14';
const TOMORROW = '2026-12-15';
const hash = (uid) => crypto.createHash('sha256').update(uid.toUpperCase()).digest('hex');

const results = [];
let section = '';
function check(id, desc, ok, detail = '') {
  results.push({ section, id, desc, ok: !!ok, detail: ok ? '' : detail });
  console.log(`${ok ? '  OK ' : '  FALLO'} ${id} ${desc}${ok ? '' : '  →  ' + detail}`);
}
const j = (x) => JSON.stringify(x).slice(0, 300);
const codes = (r) => (r.data?.problems ?? []).map((p) => p.code);

await waitFor(B);
const api = client(B);

// ---------------------------------------------------------------- acceso
section = 'Acceso y seguridad';
console.log('\n# ' + section);
{
  const anon = client(B);
  const r = await anon.call('GET', '/api/persons');
  check('SEG-01', 'Sin sesión, la API responde 401', r.status === 401, r.status);
  const bad = await anon.login('admin@arktic.local', 'mala');
  check('ACC-02', 'Contraseña incorrecta: 401', bad.status === 401, bad.status);
  const ok = await api.login('admin@arktic.local', 'admin1234');
  check('ACC-01', 'Login del gestor', ok.status === 200 && ok.data.role === 'MANAGER', j(ok.data));
  // POST sin cabecera CSRF
  const raw = await fetch(B + '/api/catalogs/sync', { method: 'POST', headers: { Cookie: '' } });
  check('SEG-02', 'POST sin sesión ni CSRF rechazado', raw.status === 401 || raw.status === 403, raw.status);
}

// ---------------------------------------------------------------- catálogos
section = 'Catálogos';
console.log('\n# ' + section);
{
  const s = await api.call('POST', '/api/catalogs/sync');
  const allOk = Array.isArray(s.data) && s.data.length === 8 && s.data.every((c) => c.success);
  check('CAT-01', 'Sincronizar: los 8 catálogos OK', allOk, j(s.data));
  const tt = (await api.call('GET', '/api/catalogs/task-types')).data;
  check('CAT-03', 'El árbol trae 13 nodos y marca los imputables', tt.length === 13 && tt.find((t) => t.code === '01.01').canBeSelected === false && tt.find((t) => t.code === '01.01.01').canBeSelected === true, j(tt.length));
  const sda = (await api.call('GET', '/api/catalogs/sda-projects?q=pagos')).data;
  check('CAT-04', 'Búsqueda de SDA por texto', sda.length === 1 && sda[0].sdaProjectId === 'SDATOOL-37040', j(sda));
  const jira = (await api.call('GET', '/api/catalogs/jira-issues?sdaProjectId=SDATOOL-37040')).data;
  check('CAT-05', 'Issues filtradas por SDA', jira.length > 0 && jira.every((x) => x.sdaProjectId === 'SDATOOL-37040'), j(jira));
  // Catálogo roto: conserva la versión anterior y no bloquea al resto
  const before = (await api.call('GET', '/api/catalogs')).data.find((c) => c.catalog.toUpperCase() === 'COUNTRIES');
  fs.renameSync(path.join(CAT, 'countries.csv'), path.join(CAT, 'countries.csv.bak'));
  try {
    const s2 = (await api.call('POST', '/api/catalogs/sync')).data;
    const c = s2.find((x) => x.catalog.toUpperCase() === 'COUNTRIES');
    const others = s2.filter((x) => x.catalog !== 'COUNTRIES').every((x) => x.success);
    const after = (await api.call('GET', '/api/catalogs')).data.find((x) => x.catalog.toUpperCase() === 'COUNTRIES');
    check('CAT-02', 'Catálogo que falla: error visible, conserva filas y el resto sigue', !c.success && others && after.rowCount === before.rowCount && !!after.lastError, j({ c, after }));
  } finally {
    fs.renameSync(path.join(CAT, 'countries.csv.bak'), path.join(CAT, 'countries.csv'));
  }
  const s3 = (await api.call('POST', '/api/catalogs/sync')).data;
  check('CAT-06', 'Restaurado el fichero, vuelve a sincronizar sin error', s3.every((c) => c.success), j(s3));
}

// ---------------------------------------------------------------- personas
section = 'Personas';
console.log('\n# ' + section);
const base = { gpsCode: '0000417143', geography: 'ES', startDate: '2026-12-01', active: true, registrationStatus: 'NOT_REQUIRED' };
const ids = {};
{
  const mk = async (uid, displayName, extra = {}) => {
    const r = await api.call('POST', '/api/persons', { ...base, uid, displayName, email: `${uid.toLowerCase()}@arktic.local`, ...extra });
    ids[uid] = r.data?.id;
    return r;
  };
  const a = await mk('XE200001', 'Ana Pruebas');
  check('PER-01', 'Alta de persona', a.status === 201 && a.data.personId === hash('XE200001'), j(a.data));
  await mk('XE200002', 'Bruno Pruebas');
  await mk('XE200003', 'Carla Pruebas', { registrationStatus: 'PENDING' });
  await mk('XE200004', 'Dani Pruebas', { registrationStatus: 'PENDING' });
  await mk('XE200009', 'Persona para cancelar', { registrationStatus: 'PENDING' });
  const dup = await api.call('POST', '/api/persons', { ...base, uid: 'xe200001', displayName: 'Duplicada', email: 'd@arktic.local' });
  check('PER-02', 'UID repetido (aunque en minúsculas) rechazado', dup.status === 409, `${dup.status} ${j(dup.data)}`);
  const noMail = await api.call('POST', '/api/persons', { ...base, uid: 'XE200099', displayName: 'Sin email' });
  check('PER-03', 'Persona sin email rechazada', noMail.status === 400, `${noMail.status} ${j(noMail.data)}`);
  const p = (await api.call('GET', `/api/persons/${ids.XE200002}`)).data;
  const upd = await api.call('PUT', `/api/persons/${ids.XE200002}`, { ...p, email: 'bruno.nuevo@arktic.local' });
  check('PER-04', 'Editar email', upd.status === 200 && upd.data.email === 'bruno.nuevo@arktic.local', j(upd.data));
  const tmp = await mk('XE200098', 'Para dar de baja');
  const del = await api.call('DELETE', `/api/persons/${tmp.data.id}`);
  const actives = (await api.call('GET', '/api/persons?active=true')).data;
  check('PER-05', 'Baja lógica: sale de las activas', del.status === 200 && del.data.active === false && !actives.some((x) => x.uid === 'XE200098'), j(del.data));
}

// ---------------------------------------------------------------- plantillas
section = 'Plantillas';
console.log('\n# ' + section);
{
  const t = (lines, validFrom = '2026-12-01', validTo = null) => ({ validFrom, validTo, lines });
  const r1 = await api.call('POST', `/api/persons/${ids.XE200001}/templates`, t([{ taskTypeCode: '01.01.01', sdaProjectId: 'SDATOOL-37040', minutes: 480 }]));
  check('PER-07', 'Plantilla válida (SDA, 480 min)', r1.status === 201, `${r1.status} ${j(r1.data)}`);
  const r2 = await api.call('POST', `/api/persons/${ids.XE200002}/templates`, t([
    { taskTypeCode: '02.01', nonSdaProject: 'Soporte interno', minutes: 240 }, { taskTypeCode: '03.02', minutes: 240 }]));
  check('PER-07b', 'Plantilla con proyecto no SDA y reuniones', r2.status === 201, `${r2.status} ${j(r2.data)}`);
  const e1 = await api.call('POST', `/api/persons/${ids.XE200004}/templates`, t([{ taskTypeCode: '01.01.01', minutes: 480 }]));
  check('PER-08', 'Plantilla sin SDA obligatorio: SDA_REQUIRED', e1.status === 400 && codes(e1).includes('SDA_REQUIRED'), j(e1.data));
  const e2 = await api.call('POST', `/api/persons/${ids.XE200004}/templates`, t([{ taskTypeCode: '03.02', minutes: 600 }, { taskTypeCode: '03.01', minutes: 900 }]));
  check('PER-09', 'Plantilla de más de 1440 min: TIME_DAY_EXCEEDED', e2.status === 400 && codes(e2).includes('TIME_DAY_EXCEEDED'), j(e2.data));
  const e3 = await api.call('POST', `/api/persons/${ids.XE200004}/templates`, t([{ taskTypeCode: '01.01', sdaProjectId: 'SDATOOL-37040', minutes: 480 }]));
  check('PER-12', 'Plantilla con nodo intermedio: TREE_NODE_NOT_SELECTABLE', e3.status === 400 && codes(e3).includes('TREE_NODE_NOT_SELECTABLE'), j(e3.data));
  // Segunda plantilla de Ana desde el 21/12: la primera se cierra el 20/12
  const r3 = await api.call('POST', `/api/persons/${ids.XE200001}/templates`, t([{ taskTypeCode: '03.01', minutes: 480 }], '2026-12-21'));
  const list = (await api.call('GET', `/api/persons/${ids.XE200001}/templates`)).data;
  const first = list.find((x) => x.validFrom === '2026-12-01');
  check('PER-10', 'Nueva plantilla cierra la anterior el día antes', r3.status === 201 && first?.validTo === '2026-12-20', j(list));
  const d = await api.call('DELETE', `/api/persons/${ids.XE200001}/templates/${r3.data.id}`);
  const list2 = (await api.call('GET', `/api/persons/${ids.XE200001}/templates`)).data;
  check('PER-11', 'Eliminar plantilla', d.status === 204 && list2.length === 1, j(list2));
  check('PER-11b', 'Al borrar la plantilla nueva, la anterior vuelve a quedar sin fin', list2[0]?.validTo == null,
    `la anterior sigue cerrada el ${list2[0]?.validTo}: desde el día siguiente la persona no tiene plantilla`);
}

// ---------------------------------------------------------------- festivos
section = 'Festivos';
console.log('\n# ' + section);
let localHolidayId;
{
  const h = await api.call('POST', '/api/holidays', { geography: 'ES', date: '2026-12-03', description: 'Festivo local e2e', scope: 'LOCAL' });
  localHolidayId = h.data?.id;
  check('FES-01a', 'Alta de festivo local', h.status === 201 || h.status === 200, `${h.status} ${j(h.data)}`);
  const tmp = await api.call('POST', '/api/holidays', { geography: 'ES', date: '2026-12-02', description: 'Temporal', scope: 'NATIONAL' });
  const m1 = (await api.call('GET', `/api/persons/${ids.XE200001}/month?year=2026&month=12`)).data;
  check('FES-02', 'Festivo nacional se ve en el mes', m1.days.find((x) => x.date === '2026-12-02')?.classification === 'NATIONAL_HOLIDAY', j(m1.days.find((x) => x.date === '2026-12-02')));
  const del = await api.call('DELETE', `/api/holidays/${tmp.data.id}`);
  const m2 = (await api.call('GET', `/api/persons/${ids.XE200001}/month?year=2026&month=12`)).data;
  check('FES-03', 'Eliminar festivo: el día vuelve a plantilla', (del.status === 204 || del.status === 200) && m2.days.find((x) => x.date === '2026-12-02')?.source === 'TEMPLATE', j(m2.days.find((x) => x.date === '2026-12-02')));
}

// ---------------------------------------------------------------- días
section = 'Imputación de días';
console.log('\n# ' + section);
{
  const put = (uid, date, body) => api.call('PUT', `/api/persons/${ids[uid]}/days/${date}`, body);
  const w = (lines, note) => ({ kind: 'WORKED', note, lines });
  const r1 = await put('XE200001', '2026-12-09', { kind: 'NON_WORKING', note: 'Vacaciones', lines: [] });
  check('MES-02', 'Día no imputable', r1.status === 200 && r1.data.kind === 'NON_WORKING', j(r1.data));
  const r2 = await put('XE200001', '2026-12-10', w([
    { taskTypeCode: '01.01.02', sdaProjectId: 'SDATOOL-37040', jiraIssueId: 'ETR-01', minutes: 300 },
    { taskTypeCode: '03.01', minutes: 180 }], 'Día repartido'));
  check('MES-03', 'Día repartido con feature de Jira', r2.status === 200 && r2.data.totalMinutes === 480, `${r2.status} ${j(r2.data)}`);

  const expectErr = async (id, desc, lines, code, uid = 'XE200002', date = '2026-12-11') => {
    const r = await put(uid, date, w(lines));
    check(id, `${desc}: ${code}`, r.status === 400 && codes(r).includes(code), `${r.status} ${j(r.data)}`);
  };
  await expectErr('MES-04', 'Feature sin issue', [{ taskTypeCode: '01.01.02', sdaProjectId: 'SDATOOL-37040', minutes: 480 }], 'JIRA_REQUIRED');
  await expectErr('MES-05', 'Issue de otro SDA', [{ taskTypeCode: '01.01.02', sdaProjectId: 'SDATOOL-37040', jiraIssueId: 'ETR-04', minutes: 480 }], 'JIRA_WRONG_SDA');
  await expectErr('MES-06a', 'SDA dado de baja', [{ taskTypeCode: '01.01.01', sdaProjectId: 'SDATOOL-40123', minutes: 480 }], 'SDA_DISABLED');
  await expectErr('MES-06b', 'Actividad dada de baja', [{ taskTypeCode: '03.03', minutes: 480 }], 'TREE_NODE_DISABLED');
  await expectErr('MES-06c', 'SDA cerrado fuera de margen', [{ taskTypeCode: '01.01.01', sdaProjectId: 'SDATOOL-20500', minutes: 480 }], 'SDA_ENDED');
  await expectErr('MES-06d', 'SDA inexistente', [{ taskTypeCode: '01.01.01', sdaProjectId: 'SDATOOL-99999', minutes: 480 }], 'SDA_UNKNOWN');
  await expectErr('MES-06e', 'Issue desplegada hace más de 30 días', [{ taskTypeCode: '01.01.02', sdaProjectId: 'SDATOOL-37040', jiraIssueId: 'ETR-05', minutes: 480 }], 'JIRA_STATUS');
  await expectErr('MES-06f', 'Evolutivo con SDA no evolutivo', [{ taskTypeCode: '01.02.01', sdaProjectId: 'SDATOOL-37040', jiraIssueId: 'ETR-01', minutes: 480 }], 'SDA_EVOLUTIONARY_MISMATCH');
  await expectErr('MES-06g', 'Proyecto no SDA retirado', [{ taskTypeCode: '02.01', nonSdaProject: 'Proyecto retirado', minutes: 480 }], 'NON_SDA_DISABLED');
  await expectErr('MES-06h', 'Proyecto no SDA inexistente', [{ taskTypeCode: '02.01', nonSdaProject: 'No existe', minutes: 480 }], 'NON_SDA_UNKNOWN');
  await expectErr('MES-06i', 'SDA en actividad no SDA', [{ taskTypeCode: '02.01', nonSdaProject: 'Soporte interno', sdaProjectId: 'SDATOOL-37040', minutes: 480 }], 'SDA_NOT_ALLOWED');
  await expectErr('MES-06j', 'Actividad vetada a la persona ese día', [{ taskTypeCode: '03.01', minutes: 480 }], 'TASK_TYPE_HIDDEN');
  {
    const r = await put('XE200002', '2026-12-11', w([{ taskTypeCode: '03.02', minutes: 0 }]));
    check('MES-07a', 'Línea de 0 minutos rechazada', r.status === 400 && j(r.data).includes('minutes'), `${r.status} ${j(r.data)}`);
  }
  await expectErr('MES-07b', 'Día de 1500 minutos', [{ taskTypeCode: '03.02', minutes: 1000 }, { taskTypeCode: '03.01', minutes: 500 }], 'TIME_DAY_EXCEEDED', 'XE200002', '2026-12-10');
  await expectErr('MES-07c', 'Dos líneas idénticas', [{ taskTypeCode: '03.02', minutes: 200 }, { taskTypeCode: '03.02', minutes: 200 }], 'DUPLICATE_LINE');
  await expectErr('MES-07d', 'Día trabajado sin líneas', [], 'EMPTY_WORKED_DAY');
  const m = (await api.call('GET', `/api/persons/${ids.XE200002}/month?year=2026&month=12`)).data;
  check('MES-07e', 'Tras los errores, el 11/12 de Bruno sigue con su plantilla', m.days.find((x) => x.date === '2026-12-11')?.source === 'TEMPLATE', j(m.days.find((x) => x.date === '2026-12-11')));

  const closed = await put('XE200002', '2026-11-30', { kind: 'NON_WORKING', lines: [] });
  check('MES-09', 'Día de quincena cerrada: 400', closed.status === 400, `${closed.status} ${j(closed.data)}`);
  const fut = await put('XE200002', '2026-12-17', { kind: 'NON_WORKING', note: 'Vacaciones futuras', lines: [] });
  check('MES-10', 'Día futuro se puede guardar', fut.status === 200, `${fut.status} ${j(fut.data)}`);
  const tmpDay = await put('XE200002', '2026-12-07', { kind: 'NON_WORKING', note: 'temporal', lines: [] });
  const back = await api.call('DELETE', `/api/persons/${ids.XE200002}/days/2026-12-07`);
  const m2 = (await api.call('GET', `/api/persons/${ids.XE200002}/month?year=2026&month=12`)).data;
  check('MES-08', 'Volver a plantilla', tmpDay.status === 200 && back.status === 204 && m2.days.find((x) => x.date === '2026-12-07')?.source === 'TEMPLATE', j(m2.days.find((x) => x.date === '2026-12-07')));
}

// ---------------------------------------------------------------- vista de mes
section = 'Vista de mes';
console.log('\n# ' + section);
{
  const ana = (await api.call('GET', `/api/persons/${ids.XE200001}/month?year=2026&month=12`)).data.days;
  const d = (x) => ana.find((y) => y.date === x) ?? {};
  check('MES-01a', '01/12 laborable con plantilla', d('2026-12-01').source === 'TEMPLATE' && d('2026-12-01').totalMinutes === 480, j(d('2026-12-01')));
  check('MES-01b', '05/12 fin de semana', d('2026-12-05').classification === 'WEEKEND', j(d('2026-12-05')));
  check('MES-01c', '08/12 festivo nacional', d('2026-12-08').classification === 'NATIONAL_HOLIDAY', j(d('2026-12-08')));
  check('MES-01d', '03/12 festivo local', d('2026-12-03').classification === 'LOCAL_HOLIDAY', j(d('2026-12-03')));
  check('MES-01e', '09/12 excepción no imputable', d('2026-12-09').source === 'EXPLICIT' && d('2026-12-09').kind === 'NON_WORKING', j(d('2026-12-09')));
  check('MES-01f', '15/12 futuro con fecha límite 19/12', d('2026-12-15').future === true && d('2026-12-15').lastSubmissionDate === '2026-12-19', j(d('2026-12-15')));
  check('MES-01g', '16/12 con fecha límite 04/01/2027', d('2026-12-16').lastSubmissionDate === '2027-01-04', j(d('2026-12-16')));
  const nov = (await api.call('GET', `/api/persons/${ids.XE200001}/month?year=2026&month=11`)).data.days;
  check('MES-01h', 'Noviembre entero bloqueado', nov.every((x) => x.locked), j(nov.filter((x) => !x.locked).map((x) => x.date)));
  const carla = (await api.call('GET', `/api/persons/${ids.XE200003}/month?year=2026&month=12`)).data.days;
  const gaps = carla.filter((x) => x.gap).map((x) => x.date);
  check('MES-01i', 'Carla (sin plantilla): huecos en los laborables pasados', gaps.includes('2026-12-01') && gaps.includes('2026-12-11') && !gaps.includes('2026-12-05') && !gaps.includes('2026-12-08') && !gaps.includes('2026-12-15'), j(gaps));
}

// ---------------------------------------------------------------- usuarios y consultor
section = 'Usuarios y consultor';
console.log('\n# ' + section);
{
  const u = await api.call('POST', '/api/users', { email: 'ana.pruebas@arktic.local', password: 'ana12345', displayName: 'Ana Pruebas', role: 'CONSULTANT', personId: ids.XE200001 });
  check('USR-01', 'Alta de usuario consultor', u.status === 201, `${u.status} ${j(u.data)}`);
  const c = client(B);
  const l = await c.login('ana.pruebas@arktic.local', 'ana12345');
  check('ACC-03', 'Login del consultor con su persona', l.status === 200 && l.data.personId === ids.XE200001, j(l.data));
  check('ACC-04a', 'Consultor ve su persona', (await c.call('GET', `/api/persons/${ids.XE200001}`)).status === 200);
  check('ACC-04b', 'Consultor NO ve otra persona', (await c.call('GET', `/api/persons/${ids.XE200002}`)).status === 403);
  check('ACC-04c', 'Consultor NO ve envíos', (await c.call('GET', '/api/uploads')).status === 403);
  check('ACC-04d', 'Consultor NO puede lanzar un envío', (await c.call('POST', '/api/uploads/run')).status === 403);
  check('ACC-04e', 'Consultor NO puede editar días de otro', (await c.call('PUT', `/api/persons/${ids.XE200002}/days/2026-12-14`, { kind: 'NON_WORKING', lines: [] })).status === 403);
  const own = await c.call('PUT', `/api/persons/${ids.XE200001}/days/2026-12-07`, { kind: 'NON_WORKING', note: 'prueba consultor', lines: [] });
  const ownBack = await c.call('DELETE', `/api/persons/${ids.XE200001}/days/2026-12-07`);
  check('MES-12', 'Consultor edita y restaura un día propio', own.status === 200 && ownBack.status === 204, `${own.status}/${ownBack.status}`);
  const u2 = await api.call('POST', '/api/users', { email: 'inactivo@arktic.local', password: 'clave1234', displayName: 'Inactivo', role: 'MANAGER' });
  await api.call('PUT', `/api/users/${u2.data.id}`, { email: 'inactivo@arktic.local', displayName: 'Inactivo', role: 'MANAGER', active: false });
  const l2 = await client(B).login('inactivo@arktic.local', 'clave1234');
  check('ACC-05', 'Usuario desactivado no puede entrar', l2.status === 401 || l2.status === 403, l2.status);
  const dupU = await api.call('POST', '/api/users', { email: 'ana.pruebas@arktic.local', password: 'x1234567', displayName: 'Dup', role: 'MANAGER' });
  check('USR-02', 'Email de usuario repetido rechazado', dupU.status >= 400 && dupU.status < 500, dupU.status);
}

// ---------------------------------------------------------------- importación
section = 'Importación CSV';
console.log('\n# ' + section);
{
  const send = (endpoint, name, content, encoding = 'utf8') => {
    const fd = new FormData();
    fd.append('file', new Blob([Buffer.from(content, encoding)], { type: 'text/csv' }), name);
    return api.call('POST', endpoint, fd, { form: true });
  };
  const H = 'uid;date;kind;task_type_code;sda_project_id;jira_issue_id;non_sda_project;minutes;note\n';
  const ok = await send('/api/imports/days', 'dias.csv', H +
    'XE200002;2026-12-04;NON_WORKING;;;;;;Asuntos propios\n' +
    'XE200002;2026-12-14;;01.01.01;SDATOOL-37040;;;300;\n' +
    'XE200002;2026-12-14;;02.01;;;Oficina de proyectos;180;Formación interna\n');
  check('IMP-01', 'Importar días válidos', ok.status === 200 && ok.data.daysCreated + ok.data.daysReplaced === 2, `${ok.status} ${j(ok.data)}`);
  const before = (await api.call('GET', `/api/persons/${ids.XE200002}/days?from=2026-12-10&to=2026-12-10`)).data;
  const bad = await send('/api/imports/days', 'errores.csv', H +
    'XE200002;2026-12-10;;03.02;;;;480;fila correcta\n' +
    'XE200002;2026-12-11;;01.01;SDATOOL-37040;;;480;\n' +
    'XE200002;2026-12-11;;03.02;;;;1500;\n');
  const after = (await api.call('GET', `/api/persons/${ids.XE200002}/days?from=2026-12-10&to=2026-12-10`)).data;
  check('IMP-02', 'Fichero con errores: 400, lista de errores y no guarda nada', bad.status === 400 && (bad.data.problems?.length ?? 0) >= 2 && j(before) === j(after), `${bad.status} ${j(bad.data)}`);
  const unk = await send('/api/imports/days', 'uid.csv', H + 'XE999999;2026-12-10;;03.02;;;;480;\n');
  check('IMP-03', 'uid desconocido rechazado', unk.status === 400 && j(unk.data).includes('XE999999'), j(unk.data));
  const win = await send('/api/imports/days', 'excel.csv', H.replace(/\n/g, '\r\n') + 'xe200001;11/12/2026;;03.02;;;;480;Reunión de planificación\r\n', 'latin1');
  const d11 = (await api.call('GET', `/api/persons/${ids.XE200001}/days?from=2026-12-11&to=2026-12-11`)).data[0];
  check('IMP-04', 'CSV de Excel (Windows-1252, dd/mm/aaaa, uid en minúsculas)', win.status === 200 && d11?.note === 'Reunión de planificación' && d11?.origin === 'CSV_IMPORT', `${win.status} ${j(win.data)} ${j(d11)}`);

  const P = 'uid;display_name;email;start_date;end_date;geography;gps_code;needs_registration\n';
  const pf = P + 'XE200005;Elena Pruebas;xe200005@arktic.local;2026-12-01;;ES;0000417143;false\n' +
    'XE200006;Fernando Pruebas;xe200006@arktic.local;01/12/2026;;;;true\n' +
    'XE200002;Bruno Pruebas;bruno.nuevo@arktic.local;2026-12-01;2027-06-30;ES;0000417143;false\n';
  const dry = await send('/api/imports/persons?dryRun=true', 'personas.csv', pf);
  const count = (await api.call('GET', '/api/persons')).data.length;
  check('IMP-05', 'Comprobar personas: 2 nuevas, 1 actualizada, 1 alta; no guarda', dry.status === 200 && dry.data.created === 2 && dry.data.updated === 1 && dry.data.registrationsRequested === 1 && !(await api.call('GET', '/api/persons')).data.some((x) => x.uid === 'XE200005'), j(dry.data));
  const real = await send('/api/imports/persons', 'personas.csv', pf);
  const persons = (await api.call('GET', '/api/persons')).data;
  ids.XE200005 = persons.find((x) => x.uid === 'XE200005')?.id;
  ids.XE200006 = persons.find((x) => x.uid === 'XE200006')?.id;
  check('IMP-06', 'Importar personas', real.status === 200 && persons.length === count + 2 && persons.find((x) => x.uid === 'XE200006')?.registrationStatus === 'PENDING' && persons.find((x) => x.uid === 'XE200002')?.endDate === '2027-06-30', j(real.data));
  const again = await send('/api/imports/persons?dryRun=true', 'personas.csv', pf);
  check('IMP-07', 'Reimportar el mismo fichero: sin cambios', again.data.unchanged === 3 && again.data.created === 0 && again.data.updated === 0, j(again.data));
  const badP = await send('/api/imports/persons', 'p.csv', P + 'XE200007;Sin fecha;x@arktic.local;;;ES;0000417143;false\n');
  check('IMP-08', 'Persona sin fecha de alta: error con número de línea', badP.status === 400 && j(badP.data).match(/l[ií]nea|line|2/i), j(badP.data));
  // Elena (XE200005) con plantilla para que no sume huecos
  await api.call('POST', `/api/persons/${ids.XE200005}/templates`, { validFrom: '2026-12-01', lines: [{ taskTypeCode: '03.02', minutes: 480 }] });
}

// ---------------------------------------------------------------- altas en AR
section = 'Altas en AR';
console.log('\n# ' + section);
{
  const c = await api.call('POST', `/api/registrations/persons/${ids.XE200009}/cancel`);
  check('ALT-04', 'Cancelar alta pendiente', c.status === 200 && c.data.registrationStatus === 'NOT_REQUIRED', j(c.data));
  const ov = (await api.call('GET', '/api/registrations')).data;
  check('ALT-01', 'Pendientes: Carla, Dani y Fernando', ['XE200003', 'XE200004', 'XE200006'].every((u) => ov.persons.some((p) => p.uid === u && p.registrationStatus === 'PENDING')), j(ov.persons.map((p) => p.uid + ':' + p.registrationStatus)));
  const r = await api.call('POST', '/api/registrations/run');
  const out = fs.readdirSync(path.join(CAT, 'outbox')).filter((f) => f.includes(`users_${TODAY}`)).sort().pop();
  const content = out ? fs.readFileSync(path.join(CAT, 'outbox', out), 'utf8') : '';
  check('ALT-02', 'Enviar altas: SENT, fichero uids con los 3', r.data.status === 'SENT' && r.data.count === 3 && /^uids\r?\n/.test(content) && ['XE200003', 'XE200004', 'XE200006'].every((u) => content.includes(u)), `${j(r.data)} ${j(content)}`);
  const c2 = await api.call('POST', `/api/registrations/persons/${ids.XE200003}/cancel`);
  check('ALT-05', 'No se puede cancelar un alta enviada', c2.status === 400, `${c2.status} ${j(c2.data)}`);
  const r2 = await api.call('POST', '/api/registrations/run');
  check('ALT-06', 'Sin pendientes: NOTHING_TO_SEND', r2.data.status === 'NOTHING_TO_SEND', j(r2.data));
  const fb = await api.call('POST', '/api/registrations/feedback/sync');
  check('ALT-07', 'Feedback de altas de hoy: todavía no se busca', fb.status === 200 && fb.data.length === 0, j(fb.data));
}

// ---------------------------------------------------------------- avisos
section = 'Situación y avisos';
console.log('\n# ' + section);
{
  const d = (await api.call('GET', '/api/dashboard')).data;
  check('SIT-01', 'Quincena abierta 1–15/12 con límite 19/12', d.periods?.[0]?.from === '2026-12-01' && d.periods?.[0]?.lastSubmissionDate === '2026-12-19', j(d.periods));
  const carla = d.persons.find((p) => p.uid === 'XE200003');
  check('SIT-02', 'Carla aparece con huecos y sin plantilla', carla && carla.gapDates.length > 0 && carla.hasTemplate === false, j(carla));
  const n1 = (await api.call('POST', '/api/notifications/run')).data;
  const n2 = (await api.call('POST', '/api/notifications/run')).data;
  // Hoy el corte más cercano (19/12) está a más de 2 días y no hay rechazos: no toca avisar.
  check('SIT-03', 'Avisos: sin corte cercano ni rechazos no se avisa', n1.sent === 0 && n2.sent === 0, `${j(n1)} / ${j(n2)}`);
  const jobs = (await api.call('GET', '/api/jobs')).data;
  check('SIT-05', 'Los 4 procesos programados con próxima ejecución', jobs.length === 4 && jobs.every((x) => x.nextRunAt), j(jobs));
}

// ---------------------------------------------------------------- envíos
section = 'Envíos';
console.log('\n# ' + section);
let finalFile;
{
  const quota = async () => (await api.call('GET', '/api/uploads/quota')).data;
  const q0 = await quota();
  const pv = (await api.call('GET', '/api/uploads/preview')).data;
  const q1 = await quota();
  check('ENV-01', 'Previsualizar no gasta cuota', q0.callsToday === q1.callsToday && pv.rowCount > 0, `${j(q0)} ${j(q1)}`);
  const lines = pv.csv.split(/\r?\n/).filter(Boolean);
  check('ENV-02a', 'Cabecera exacta', lines[0] === 'date;person_id;task_level_1_code;task_level_2_code;task_level_3_code;task_level_4_code;task_level_5_code;sda_project_id;jira_issue_id;non_sda_project;technology_detail;time', lines[0]);
  check('ENV-02b', 'Nunca sale el uid en claro y person_id es hash', !/XE2000/i.test(pv.csv) && lines.slice(1).every((l) => /^[0-9a-f]{64}$/.test(l.split(';')[1])), lines[1]);
  const dates = new Set(lines.slice(1).map((l) => l.split(';')[0]));
  check('ENV-02c', 'Sin fines de semana, ni festivo nacional, ni futuro', !dates.has('2026-12-05') && !dates.has('2026-12-06') && !dates.has('2026-12-08') && !dates.has('2026-12-15') && !dates.has('2026-12-17'), j([...dates]));
  const anaH = hash('XE200001');
  const anaLocal = lines.filter((l) => l.startsWith('2026-12-03;' + anaH));
  check('ENV-02d', 'Festivo local enviado como día no imputable', anaLocal.length === 1 && anaLocal[0].split(';').slice(2).every((x) => x === ''), j(anaLocal));
  const split = lines.filter((l) => l.startsWith('2026-12-10;' + anaH));
  check('ENV-02e', 'Día repartido: dos filas con niveles repetidos hasta 5', split.length === 2 && split.some((l) => l.includes(';01;01.01;01.01.02;01.01.02;01.01.02;SDATOOL-37040;ETR-01;;;300')), j(split));
  check('ENV-02f', 'Huecos de Carla en la previsualización', pv.gaps.some((g) => g.uid === 'XE200003'), j(pv.gaps.slice(0, 3)));
  check('ENV-02g', 'technology_detail siempre vacío', lines.slice(1).every((l) => l.split(';')[10] === ''), '');

  const s1 = (await api.call('POST', '/api/uploads/run')).data;
  const out1 = fs.readdirSync(path.join(CAT, 'outbox')).filter((f) => f.includes(`activities_${TODAY}`)).sort().pop();
  const sent1 = fs.readFileSync(path.join(CAT, 'outbox', out1), 'utf8');
  check('ENV-03', 'Enviar: SENT, fichero en outbox igual a la previsualización, cuota 1', s1.status === 'SENT' && sent1.replace(/\r/g, '') === pv.csv.replace(/\r/g, '') && (await quota()).callsToday === q0.callsToday + 1, j(s1));
  const s2 = (await api.call('POST', '/api/uploads/run')).data;
  check('ENV-04', 'Reenviar sin cambios: UNCHANGED, no gasta cuota', s2.status === 'UNCHANGED' && (await quota()).callsToday === q0.callsToday + 1, j(s2));
  const put = (date, minutes) => api.call('PUT', `/api/persons/${ids.XE200005}/days/${date}`, { kind: 'WORKED', lines: [{ taskTypeCode: '03.02', minutes }] });
  await put('2026-12-14', 420);
  const s3 = (await api.call('POST', '/api/uploads/run')).data;
  await put('2026-12-14', 360);
  const s4 = (await api.call('POST', '/api/uploads/run')).data;
  check('ENV-05', 'Con cambios se reenvía (2º y 3º envío)', s3.status === 'SENT' && s4.status === 'SENT' && (await quota()).callsToday === q0.callsToday + 3, `${j(s3)} ${j(s4)}`);
  await put('2026-12-14', 300);
  const s5 = (await api.call('POST', '/api/uploads/run')).data;
  check('ENV-06', '4º envío con cambios: SKIPPED_QUOTA', s5.status === 'SKIPPED_QUOTA', j(s5));
  await put('2026-12-14', 360); // estado final = último fichero enviado (s4)
  const pvEnd = (await api.call('GET', '/api/uploads/preview')).data;
  finalFile = fs.readdirSync(path.join(CAT, 'outbox')).filter((f) => f.includes(`activities_${TODAY}`)).sort().pop();
  const finalSent = fs.readFileSync(path.join(CAT, 'outbox', finalFile), 'utf8');
  check('ENV-07', 'El estado final coincide con el último fichero enviado', pvEnd.csv.replace(/\r/g, '') === finalSent.replace(/\r/g, ''), finalFile);
  const hist = (await api.call('GET', '/api/uploads')).data;
  const fileApi = await api.call('GET', `/api/uploads/${hist[0].id}/file`);
  check('ENV-08', 'Histórico: 3 llamadas OK y el fichero descargable', hist.filter((h) => h.ok).length === 3 && String(fileApi.data).replace(/\r/g, '') === finalSent.replace(/\r/g, ''), j(hist.map((h) => h.ok)));
  const m = (await api.call('GET', `/api/persons/${ids.XE200001}/month?year=2026&month=12`)).data.days;
  check('ENV-09', 'Días marcados como enviados hoy', m.find((x) => x.date === '2026-12-01')?.lastSentDate === TODAY, j(m.find((x) => x.date === '2026-12-01')));
  const fb = (await api.call('POST', `/api/feedback/${TODAY}/sync`)).data;
  check('FB-01', 'Feedback de hoy sin fichero: NOT_AVAILABLE_YET', fb.status === 'NOT_AVAILABLE_YET', j(fb));
  const pend = (await api.call('GET', '/api/feedback/pending')).data;
  check('FB-01b', 'El de hoy aún no figura como pendiente (se busca desde mañana)', !pend.includes(TODAY), j(pend));
}

// ---------------------------------------------------------------- preparar la noche
section = 'Preparación nocturna';
console.log('\n# ' + section);
{
  // Como hace BBVA de verdad: el feedback del envío del día 14 se publica con fecha 15.
  const fbDir = path.join(CAT, 'feedback');
  fs.mkdirSync(fbDir, { recursive: true });
  const sent = fs.readFileSync(path.join(CAT, 'outbox', finalFile), 'utf8').split(/\r?\n/).filter(Boolean);
  const anaH = hash('XE200001');
  let rej = 0;
  const rows = [sent[0] + ';reason', ...sent.slice(1).map((l) => {
    const r = l.startsWith('2026-12-10;' + anaH) && l.includes(';03;03.01;') ? 'APV_03' : '';
    if (r) rej++;
    return (l + ';' + r).replace(anaH, anaH.toUpperCase());
  })];
  fs.writeFileSync(path.join(fbDir, `activities_${TOMORROW}_feedback.csv`), rows.join('\r\n') + '\r\n');
  const users = ['uid;reason', `${hash('XE200003').toUpperCase()};`, `${hash('XE200004').toUpperCase()};APV_UR_01`, `${hash('XE200006').toUpperCase()};`];
  fs.writeFileSync(path.join(fbDir, `users_${TOMORROW}_feedback.csv`), users.join('\r\n') + '\r\n');
  check('NOC-00', 'Ficheros de feedback con fecha de mañana preparados', rej === 1, `rechazos=${rej}`);
  fs.writeFileSync('resultados/estado-noche.json', JSON.stringify({ ids, finalFile, submissionDate: TODAY, feedbackDate: TOMORROW }, null, 2));
}

// ---------------------------------------------------------------- informe
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} OK`);
const md = [`# Pruebas por API — ${new Date().toISOString()}`, '', `${results.length - failed.length} de ${results.length} correctas.`, ''];
let cur = '';
for (const r of results) {
  if (r.section !== cur) { cur = r.section; md.push('', `## ${cur}`, '', '| Caso | Prueba | Resultado |', '|---|---|---|'); }
  md.push(`| ${r.id} | ${r.desc} | ${r.ok ? 'OK' : 'FALLO: ' + String(r.detail).replace(/\|/g, '\\|').slice(0, 250)} |`);
}
fs.writeFileSync('resultados/api.md', md.join('\n') + '\n');
