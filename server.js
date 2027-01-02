// Within Senses — 前台預約示範 + /admin 後台（員工登入）。
// 第 2 階段之前所有資料都是示範資料，未接資料庫。
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const db = require('./db');
const { createApi, upsertGoogleCustomer } = require('./api');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const ADMIN_DIR = path.join(__dirname, 'admin');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_DAYS = 14;          // 員工
const USER_SESSION_DAYS = 90;     // 客人（規格第 4 節）
const GOOGLE = {
  id: process.env.GOOGLE_CLIENT_ID || '', secret: process.env.GOOGLE_CLIENT_SECRET || '',
  auth: process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth',
  token: process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token',
  userinfo: process.env.GOOGLE_USERINFO_URL || 'https://openidconnect.googleapis.com/v1/userinfo',
};
const googleReady = () => !!(GOOGLE.id && GOOGLE.secret);
const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

// 員工帳戶：資料庫 staff 表（/admin/staff 管理）；Railway 變數 ADMIN_USERS（"名字:密碼,名字2:密碼2"）作後備，視為老闆
const staffAuth = require('./staff');
const staffUsers = staffAuth.envUsers;
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const sign = s => crypto.createHmac('sha256', SESSION_SECRET).update(s).digest('base64url');
function seal(data, days) { const body = Buffer.from(JSON.stringify({ d: data, e: Date.now() + days * 864e5 })).toString('base64url'); return body + '.' + sign(body); }
function unseal(token) {
  if (!token) return null;
  const [body, sig] = token.split('.'); if (!body || !sig || !safeEq(sign(body), sig)) return null;
  try { const s = JSON.parse(Buffer.from(body, 'base64url').toString()); return s.e > Date.now() ? s.d : null; } catch { return null; }
}
function cookie(req, name) { const m = new RegExp('(?:^|;\\s*)' + name + '=([^;]+)').exec(req.headers.cookie || ''); return m ? decodeURIComponent(m[1]) : null; }
const isHttps = req => (req.headers['x-forwarded-proto'] || '').includes('https');
function setCookie(req, name, value, { path = '/', maxAge } = {}) {
  return `${name}=${value}; Path=${path}; HttpOnly; SameSite=Lax${maxAge != null ? '; Max-Age=' + maxAge : ''}${isHttps(req) ? '; Secure' : ''}`;
}
const makeSession = user => seal(user, SESSION_DAYS);
const readSession = req => unseal(cookie(req, 'ws_admin'));
const readUser = req => unseal(cookie(req, 'ws_user'));
const origin = req => (isHttps(req) ? 'https' : 'http') + '://' + (req.headers['x-forwarded-host'] || req.headers.host);
const b64url = buf => Buffer.from(buf).toString('base64url');
const attempts = new Map(); // 簡單登入限速：每個 IP 15 分鐘內最多 10 次
function tooMany(ip) { const now = Date.now(); const a = (attempts.get(ip) || []).filter(t => now - t < 9e5); attempts.set(ip, a); return a.length >= 10; }
function noteAttempt(ip) { attempts.set(ip, [...(attempts.get(ip) || []), Date.now()]); }
const clientIp = req => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';

function send(res, code, body, type = 'text/html; charset=utf-8', extra = {}) {
  res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', ...extra });
  res.end(body);
}
const redirect = (res, to, extra = {}) => { res.writeHead(302, { Location: to, ...extra }); res.end(); };
function serveFile(res, file, extra = {}) {
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
    send(res, 200, data, TYPES[path.extname(file)] || 'application/octet-stream', extra);
  });
}
function inside(dir, rel) { const f = path.join(dir, path.normalize(rel)); return f.startsWith(dir + path.sep) ? f : null; }
function readBody(req) { return new Promise(r => { let b = ''; req.on('data', c => { b += c; if (b.length > 1e4) req.destroy(); }); req.on('end', () => r(b)); }); }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function loginPage(msg = '', configured = true) {
  const tpl = fs.readFileSync(path.join(ADMIN_DIR, 'login.html'), 'utf8');
  const note = !configured ? '<p class="err">尚未設定員工帳戶。請在 Railway 的 Variables 加入 ADMIN_USERS，例如 <code>amy:密碼,ken:密碼</code>，再重新部署。</p>' : msg ? `<p class="err">${esc(msg)}</p>` : '';
  return tpl.replace('<!--MSG-->', note);
}
function adminPage(file, me) {
  const tpl = fs.readFileSync(path.join(ADMIN_DIR, file), 'utf8');
  const who = { u: me.u, name: me.name, role: me.role, roleLabel: staffAuth.ROLES[me.role], perms: staffAuth.PERMS[me.role], env: !!me.env };
  return tpl.replace(/\{\{user\}\}/g, esc(me.name || me.u)).replace('</head>', `<script>window.WS_ME=${JSON.stringify(who).replace(/</g, '\\u003c')}</script></head>`);
}
// 後台頁面所需權限
const PAGE_PERM = { '/admin': 'calendar', '/admin/clients': 'clients', '/admin/therapists': 'therapists', '/admin/payments': 'payments', '/admin/packs': 'packs', '/admin/pricing': 'pricing', '/admin/reports': 'reports', '/admin/notifications': 'notifications', '/admin/staff': 'staff', '/admin/mindbody': 'staff' };
const PAGE_FILE = { '/admin': 'calendar.html', '/admin/clients': 'clients.html', '/admin/therapists': 'therapists.html', '/admin/payments': 'payments.html', '/admin/packs': 'packs.html', '/admin/pricing': 'pricing.html', '/admin/reports': 'reports.html', '/admin/notifications': 'notifications.html', '/admin/staff': 'staff.html', '/admin/mindbody': 'mindbody.html' };
const NO_STORE = { 'Cache-Control': 'no-store' };

const api = createApi({ send, readUser, readSession, setCookie, seal, USER_SESSION_DAYS, origin, staffAuth });
const { reconcilePending, setPublicOrigin } = require('./api');

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  if (p === '/health') return send(res, 200, JSON.stringify({ ok: true, adminConfigured: await staffAuth.anyConfigured(), googleConfigured: googleReady(), dbConfigured: db.isReady(), dbError: db.lastError() || undefined, payments: { open: process.env.BOOKING_OPEN === 'true' && !!process.env.STRIPE_SECRET_KEY && !!process.env.STRIPE_WEBHOOK_SECRET, bookingOpen: process.env.BOOKING_OPEN === 'true', secretKey: !process.env.STRIPE_SECRET_KEY ? 'missing' : /^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY) ? 'live' : /^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY) ? 'test' : 'unrecognised', webhookSecret: !!process.env.STRIPE_WEBHOOK_SECRET }, email: { configured: require('./mail').isConfigured(), from: process.env.MAIL_FROM || '' }, mindbody: { configured: require('./mindbody').isConfigured(), siteId: process.env.MINDBODY_SITE_ID || '' } }), 'application/json');

  if (p.startsWith('/admin/api/') && await api(req, res, url)) return;

  // ---------- 後台 ----------
  if (p === '/admin' || p.startsWith('/admin/')) {
    const me = await staffAuth.resolve(readSession(req));
    const configured = await staffAuth.anyConfigured();
    if (p === '/admin/login') {
      if (me) return redirect(res, '/admin');
      if (req.method === 'POST') {
        const ip = clientIp(req);
        if (tooMany(ip)) return send(res, 429, loginPage('嘗試次數太多，請 15 分鐘後再試。'), undefined, NO_STORE);
        const form = new URLSearchParams(await readBody(req));
        const hit = await staffAuth.authenticate(form.get('user'), form.get('pass') || '');
        if (!hit) { noteAttempt(ip); return send(res, 401, loginPage('名字或密碼不正確。', configured), undefined, NO_STORE); }
        return redirect(res, '/admin', { 'Set-Cookie': setCookie(req, 'ws_admin', makeSession({ id: hit.id, u: hit.u, env: !!hit.env }), { path: '/admin', maxAge: SESSION_DAYS * 86400 }) });
      }
      return send(res, 200, loginPage('', configured), undefined, NO_STORE);
    }
    if (p === '/admin/logout') return redirect(res, '/admin/login', { 'Set-Cookie': setCookie(req, 'ws_admin', '', { path: '/admin', maxAge: 0 }) });
    if (p === '/admin/admin.css') return serveFile(res, path.join(ADMIN_DIR, 'admin.css')); // 登入頁也需要
    if (!me) return redirect(res, '/admin/login', readSession(req) ? { 'Set-Cookie': setCookie(req, 'ws_admin', '', { path: '/admin', maxAge: 0 }) } : {});
    const page = p.replace(/\/$/, '') || '/admin';
    const want = PAGE_PERM[page] || (/^\/admin\/clients\/[\w-]+$/.test(page) ? 'clients' : null);
    if (want) {
      if (!staffAuth.can(me, want)) return send(res, 403, adminPage('403.html', me), undefined, NO_STORE);
      return send(res, 200, adminPage(PAGE_FILE[page] || 'client.html', me), undefined, NO_STORE);
    }
    const f = inside(ADMIN_DIR, p.slice('/admin/'.length));
    if (f && /\.(css|js|png|svg)$/.test(f)) return serveFile(res, f, NO_STORE);
    return send(res, 404, adminPage('404.html', me), undefined, NO_STORE);
  }

  // ---------- 客人登入（Google OAuth 2.0 + PKCE） ----------
  if (p === '/auth/google') {
    if (!googleReady()) return send(res, 503, '<!doctype html><meta charset="utf-8"><p style="font-family:sans-serif;padding:40px">Google 登入尚未設定：請在 Railway Variables 加入 GOOGLE_CLIENT_ID 及 GOOGLE_CLIENT_SECRET。</p>');
    const state = b64url(crypto.randomBytes(16)), verifier = b64url(crypto.randomBytes(32));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const q = new URLSearchParams({ client_id: GOOGLE.id, redirect_uri: origin(req) + '/auth/google/callback', response_type: 'code', scope: 'openid email profile', state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account' });
    return redirect(res, GOOGLE.auth + '?' + q, { 'Set-Cookie': setCookie(req, 'ws_oauth', seal({ state, verifier }, 1 / 144), { path: '/auth', maxAge: 600 }) });
  }
  if (p === '/auth/google/callback') {
    const saved = unseal(cookie(req, 'ws_oauth'));
    const clear = setCookie(req, 'ws_oauth', '', { path: '/auth', maxAge: 0 });
    const fail = why => { console.warn('google login failed:', why); return redirect(res, '/?auth_error=1', { 'Set-Cookie': clear }); };
    if (url.searchParams.get('error')) return fail(url.searchParams.get('error'));
    const code = url.searchParams.get('code');
    if (!saved || !code || !safeEq(saved.state, url.searchParams.get('state') || '')) return fail('state mismatch');
    try {
      const tr = await fetch(GOOGLE.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: GOOGLE.id, client_secret: GOOGLE.secret, redirect_uri: origin(req) + '/auth/google/callback', grant_type: 'authorization_code', code_verifier: saved.verifier }) });
      const tok = await tr.json();
      if (!tr.ok || !tok.access_token) return fail('token: ' + JSON.stringify(tok).slice(0, 200));
      const ur = await fetch(GOOGLE.userinfo, { headers: { Authorization: 'Bearer ' + tok.access_token } });
      const info = await ur.json();
      if (!ur.ok || !info.sub || !info.email) return fail('userinfo: ' + JSON.stringify(info).slice(0, 200));
      if (info.email_verified === false) return fail('email not verified');
      let user = { id: 'g:' + info.sub, provider: 'google', name: info.name || '', email: info.email };
      if (db.isReady()) { const c = await upsertGoogleCustomer(info); user = { cid: c.id, provider: 'google', email: c.email, id: 'g:' + info.sub }; }
      return redirect(res, '/?signed_in=1', { 'Set-Cookie': [setCookie(req, 'ws_user', seal(user, USER_SESSION_DAYS), { maxAge: USER_SESSION_DAYS * 86400 }), clear] });
    } catch (e) { return fail(e.message); }
  }
  if (p === '/api/logout' && req.method === 'POST') return send(res, 200, '{"ok":true}', 'application/json', { 'Set-Cookie': setCookie(req, 'ws_user', '', { maxAge: 0 }) });
  if (p === '/api/status') return send(res, 200, JSON.stringify({ google: googleReady(), db: db.isReady(), dbError: db.lastError() }), 'application/json', { 'Cache-Control': 'no-store' });
  if (p === '/api/me' && !db.isReady()) { // 未接資料庫時的過渡做法：只靠 cookie
    const user = readUser(req);
    const extra = user ? { 'Set-Cookie': setCookie(req, 'ws_user', seal(user, USER_SESSION_DAYS), { maxAge: USER_SESSION_DAYS * 86400 }) } : {};
    return send(res, 200, JSON.stringify({ user: user ? { ...user, provider: 'google', phone: '' } : null, db: false }), 'application/json', { 'Cache-Control': 'no-store', ...extra });
  }
  if (await api(req, res, url)) return;

  // ---------- 前台 ----------
  const rel = p === '/' ? 'index.html' : p.slice(1);
  const file = inside(PUBLIC_DIR, rel);
  if (!file) return send(res, 403, 'Forbidden', 'text/plain; charset=utf-8');
  serveFile(res, file, /\.png$/.test(file) ? { 'Cache-Control': 'public, max-age=3600' } : { 'Cache-Control': 'no-cache' });
});

db.migrate().then(ok => {
  console.log(ok ? 'database ready' : 'running without database: ' + db.lastError());
  if (ok) {
    // 每 5 分鐘主動向 Stripe 核對未完成的付款，webhook 漏了也會補回
    const tick = () => reconcilePending().then(n => { if (n) console.log('reconciled', n, 'checkout(s)'); }).catch(e => console.warn('reconcile job failed', e.message));
    setTimeout(tick, 15e3); setInterval(tick, 5 * 60e3).unref();
  }
});
server.listen(PORT, '0.0.0.0', () => console.log(`withinsenses listening on ${PORT}; env admin users: ${staffUsers().length}`));
