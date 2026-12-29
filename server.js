// Within Senses — 前台預約示範 + /admin 後台（員工登入）。
// 第 2 階段之前所有資料都是示範資料，未接資料庫。
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const ADMIN_DIR = path.join(__dirname, 'admin');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_DAYS = 14;
const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

// 員工帳戶：Railway Variables 內設定 ADMIN_USERS，格式 "名字:密碼,名字2:密碼2"
function staffUsers() {
  return (process.env.ADMIN_USERS || '').split(',').map(s => s.trim()).filter(Boolean).map(s => {
    const i = s.indexOf(':'); return i < 0 ? null : { user: s.slice(0, i).trim(), pass: s.slice(i + 1) };
  }).filter(Boolean);
}
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const sign = s => crypto.createHmac('sha256', SESSION_SECRET).update(s).digest('base64url');
function makeSession(user) { const body = Buffer.from(JSON.stringify({ u: user, e: Date.now() + SESSION_DAYS * 864e5 })).toString('base64url'); return body + '.' + sign(body); }
function readSession(req) {
  const m = /(?:^|;\s*)ws_admin=([^;]+)/.exec(req.headers.cookie || ''); if (!m) return null;
  const [body, sig] = m[1].split('.'); if (!body || !sig || !safeEq(sign(body), sig)) return null;
  try { const s = JSON.parse(Buffer.from(body, 'base64url').toString()); return s.e > Date.now() ? s.u : null; } catch { return null; }
}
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
function adminPage(file, user) {
  const tpl = fs.readFileSync(path.join(ADMIN_DIR, file), 'utf8');
  return tpl.replace(/\{\{user\}\}/g, esc(user));
}
const NO_STORE = { 'Cache-Control': 'no-store' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  if (p === '/health') return send(res, 200, JSON.stringify({ ok: true, adminConfigured: staffUsers().length > 0 }), 'application/json');

  // ---------- 後台 ----------
  if (p === '/admin' || p.startsWith('/admin/')) {
    const user = readSession(req);
    const users = staffUsers();
    if (p === '/admin/login') {
      if (user) return redirect(res, '/admin');
      if (req.method === 'POST') {
        const ip = clientIp(req);
        if (tooMany(ip)) return send(res, 429, loginPage('嘗試次數太多，請 15 分鐘後再試。'), undefined, NO_STORE);
        const form = new URLSearchParams(await readBody(req));
        const u = (form.get('user') || '').trim(), pw = form.get('pass') || '';
        const hit = users.find(x => safeEq(x.user, u) && safeEq(x.pass, pw));
        if (!hit) { noteAttempt(ip); return send(res, 401, loginPage('名字或密碼不正確。', users.length > 0), undefined, NO_STORE); }
        const secure = (req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
        return redirect(res, '/admin', { 'Set-Cookie': `ws_admin=${makeSession(hit.user)}; Path=/admin; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}` });
      }
      return send(res, 200, loginPage('', users.length > 0), undefined, NO_STORE);
    }
    if (p === '/admin/logout') return redirect(res, '/admin/login', { 'Set-Cookie': 'ws_admin=; Path=/admin; HttpOnly; Max-Age=0' });
    if (p === '/admin/admin.css') return serveFile(res, path.join(ADMIN_DIR, 'admin.css')); // 登入頁也需要
    if (!user) return redirect(res, '/admin/login');
    if (p === '/admin' || p === '/admin/') return send(res, 200, adminPage('calendar.html', user), undefined, NO_STORE);
    if (p === '/admin/clients' || p === '/admin/clients/') return send(res, 200, adminPage('clients.html', user), undefined, NO_STORE);
    if (/^\/admin\/clients\/[\w-]+$/.test(p)) return send(res, 200, adminPage('client.html', user), undefined, NO_STORE);
    const f = inside(ADMIN_DIR, p.slice('/admin/'.length));
    if (f && /\.(css|js|png|svg)$/.test(f)) return serveFile(res, f, NO_STORE);
    return send(res, 404, adminPage('404.html', user), undefined, NO_STORE);
  }

  // ---------- 前台 ----------
  const rel = p === '/' ? 'index.html' : p.slice(1);
  const file = inside(PUBLIC_DIR, rel);
  if (!file) return send(res, 403, 'Forbidden', 'text/plain; charset=utf-8');
  serveFile(res, file, /\.(png|css|js)$/.test(file) ? { 'Cache-Control': 'public, max-age=3600' } : {});
});

server.listen(PORT, '0.0.0.0', () => console.log(`withinsenses listening on ${PORT}; admin users: ${staffUsers().length}`));
