// 員工帳戶：資料庫內的 staff 表，另外保留 Railway 變數 ADMIN_USERS 作後備（視為老闆）。
const crypto = require('node:crypto');
const db = require('./db');

const ROLES = { owner: '老闆', manager: '店長', front: '前台' };
// 每個角色可用的功能
const PERMS = {
  front: ['calendar', 'clients', 'packs', 'notifications'],
  manager: ['calendar', 'clients', 'packs', 'notifications', 'payments', 'therapists', 'pricing', 'reports'],
  owner: ['calendar', 'clients', 'packs', 'notifications', 'payments', 'therapists', 'pricing', 'reports', 'staff'],
};
const can = (me, perm) => !!me && (PERMS[me.role] || []).includes(perm);

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pw), salt, 32, { N: 16384, r: 8, p: 1 });
  return ['scrypt', salt.toString('base64url'), key.toString('base64url')].join(':');
}
function verifyPassword(pw, hash) {
  const [kind, salt, key] = String(hash || '').split(':'); if (kind !== 'scrypt' || !salt || !key) return false;
  const k = crypto.scryptSync(String(pw), Buffer.from(salt, 'base64url'), 32, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(key, 'base64url');
  return k.length === want.length && crypto.timingSafeEqual(k, want);
}
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function envUsers() {
  return (process.env.ADMIN_USERS || '').split(',').map(s => s.trim()).filter(Boolean).map(s => {
    const i = s.indexOf(':'); return i < 0 ? null : { user: s.slice(0, i).trim(), pass: s.slice(i + 1) };
  }).filter(Boolean);
}
async function anyConfigured() {
  if (envUsers().length) return true;
  if (!db.isReady()) return false;
  return (await db.q('select 1 from staff where active limit 1')).rowCount > 0;
}
/** 登入：先查資料庫，再查變數。回傳 session 資料或 null。*/
async function authenticate(username, password) {
  const u = String(username || '').trim();
  if (db.isReady()) {
    const row = (await db.q('select * from staff where lower(username)=lower($1)', [u])).rows[0];
    if (row && row.active && verifyPassword(password, row.password_hash)) {
      await db.q('update staff set last_login_at=now() where id=$1', [row.id]);
      return { id: row.id, u: row.username, name: row.name || row.username, role: row.role };
    }
    if (row) return null; // 資料庫有此帳戶但密碼錯或已停用：不再試變數
  }
  const hit = envUsers().find(x => safeEq(x.user, u) && safeEq(x.pass, password));
  return hit ? { id: null, u: hit.user, name: hit.user, role: 'owner', env: true } : null;
}
/** 由 cookie 內容還原目前員工；資料庫帳戶每次檢查仍然有效。舊版 cookie 只有名字，視為變數帳戶。*/
async function resolve(sess) {
  if (!sess) return null;
  if (typeof sess === 'string') return envUsers().some(x => x.user === sess) ? { id: null, u: sess, name: sess, role: 'owner', env: true } : null;
  if (sess.env || sess.id == null) return envUsers().some(x => x.user === sess.u) ? { id: null, u: sess.u, name: sess.u, role: 'owner', env: true } : null;
  if (!db.isReady()) return null;
  const row = (await db.q('select id, username, name, role, active from staff where id=$1', [sess.id])).rows[0];
  return row && row.active ? { id: row.id, u: row.username, name: row.name || row.username, role: row.role } : null;
}
module.exports = { ROLES, PERMS, can, hashPassword, verifyPassword, envUsers, anyConfigured, authenticate, resolve };
