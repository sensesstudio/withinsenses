// 資料庫連線與遷移。沒有 DATABASE_URL 時 ready() 為 false，API 回 503，靜態頁照常。
const fs = require('node:fs');
const path = require('node:path');
let Pool = null;
try { ({ Pool } = require('pg')); } catch { /* 未安裝 pg 時只能跑靜態頁 */ }

const url = process.env.DATABASE_URL || '';
const pool = url && Pool ? new Pool({ connectionString: url, ssl: /railway|render|neon|supabase/.test(url) && !/sslmode=disable/.test(url) ? { rejectUnauthorized: false } : undefined, max: 5 }) : null;
let ready = false, lastError = '';

async function migrate() {
  if (!pool) { lastError = url ? 'pg 套件未安裝' : '未設定 DATABASE_URL'; return false; }
  const c = await pool.connect();
  try {
    await c.query('create table if not exists schema_migrations (version int primary key, applied_at timestamptz not null default now())');
    const done = new Set((await c.query('select version from schema_migrations')).rows.map(r => r.version));
    const files = fs.readdirSync(path.join(__dirname, 'sql')).filter(f => /^\d+_.*\.sql$/.test(f)).sort();
    for (const f of files) {
      const v = Number(f.split('_')[0]);
      if (done.has(v)) continue;
      await c.query('begin');
      try { await c.query(fs.readFileSync(path.join(__dirname, 'sql', f), 'utf8')); await c.query('insert into schema_migrations (version) values ($1)', [v]); await c.query('commit'); console.log('migrated', f); }
      catch (e) { await c.query('rollback'); throw e; }
    }
    ready = true; lastError = '';
    return true;
  } catch (e) { lastError = e.message; console.error('migration failed:', e.message); return false; }
  finally { c.release(); }
}

const q = (text, params) => pool.query(text, params);
async function tx(fn) {
  const c = await pool.connect();
  try { await c.query('begin'); const r = await fn(c); await c.query('commit'); return r; }
  catch (e) { await c.query('rollback'); throw e; }
  finally { c.release(); }
}
module.exports = { migrate, q, tx, isReady: () => ready, lastError: () => lastError, pool: () => pool };
