// Cliente mínimo de la API del panel (sesión con cookie + XSRF) para las pruebas.
export function client(base) {
  const jar = new Map();
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  async function call(method, path, body, { form = false, quiet = false } = {}) {
    const headers = { Cookie: cookieHeader() };
    if (jar.has('XSRF-TOKEN')) headers['X-XSRF-TOKEN'] = jar.get('XSRF-TOKEN');
    let payload;
    if (body !== undefined) {
      if (form) payload = body;
      else { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    }
    const r = await fetch(base + path, { method, headers, body: payload });
    for (const c of r.headers.getSetCookie()) {
      const [kv] = c.split(';');
      const i = kv.indexOf('=');
      jar.set(kv.slice(0, i), kv.slice(i + 1));
    }
    const text = await r.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    if (!quiet && r.status >= 500) console.error('  !!', method, path, r.status, text.slice(0, 300));
    return { status: r.status, data, headers: r.headers };
  }
  return {
    call,
    async login(email, password) {
      await call('GET', '/api/auth/me', undefined, { quiet: true });
      return call('POST', '/api/auth/login', { email, password });
    },
  };
}

export async function waitFor(base, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(base + '/api/auth/me'); if (r.status) return; } catch { /* todavía no */ }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error('no responde ' + base);
}
