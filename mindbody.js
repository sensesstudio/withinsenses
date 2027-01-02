// Mindbody Public API v6 匯入：客人、套票餘額、預約紀錄、治療師。
// 設定（Railway Variables）：MINDBODY_API_KEY、MINDBODY_SITE_ID、MINDBODY_STAFF_USER、MINDBODY_STAFF_PASS。
// 可重複執行：以 Mindbody 編號對應，已匯入的只會更新，不會重複建立。
const db = require('./db');

const API = () => process.env.MINDBODY_API_URL || 'https://api.mindbodyonline.com/public/v6';
const cfg = () => ({ key: process.env.MINDBODY_API_KEY || '', site: process.env.MINDBODY_SITE_ID || '', user: process.env.MINDBODY_STAFF_USER || '', pass: process.env.MINDBODY_STAFF_PASS || '' });
const isConfigured = () => { const c = cfg(); return !!(c.key && c.site && c.user && c.pass); };

const HK = '+08:00';
const fmtDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit' });
const hkDate = d => fmtDate.format(d);
/** Mindbody 的時間沒有時區，代表分店當地時間（香港）。*/
const mbTime = s => { if (!s) return null; const t = String(s).replace(/Z$|[+-]\d\d:\d\d$/, ''); const d = new Date(t + HK); return isNaN(d) ? null : d; };
const digits = s => String(s || '').replace(/\D/g, '');

class MindbodyClient {
  constructor() { this.token = null; this.calls = 0; }
  async request(method, path, { query, body, auth = true } = {}) {
    const c = cfg(); const url = new URL(API() + path); if (query) for (const [k, v] of Object.entries(query)) if (v != null && v !== '') url.searchParams.set(k, v);
    const headers = { 'Api-Key': c.key, SiteId: c.site, 'Content-Type': 'application/json', Accept: 'application/json' };
    if (auth && this.token) headers.Authorization = this.token;
    this.calls++;
    const r = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let j = {}; try { j = text ? JSON.parse(text) : {}; } catch { j = { raw: text.slice(0, 200) }; }
    if (!r.ok) { const msg = (j.Error && j.Error.Message) || j.Message || j.raw || r.status; throw Object.assign(new Error(`Mindbody ${method} ${path}: ${r.status} ${msg}`), { status: r.status, body: j }); }
    return j;
  }
  async login() { const c = cfg(); const j = await this.request('POST', '/usertoken/issue', { body: { Username: c.user, Password: c.pass }, auth: false }); this.token = j.AccessToken; if (!this.token) throw new Error('Mindbody 未回傳 AccessToken'); return j.User; }
  /** 分頁讀取所有結果 */
  async *paged(path, listKey, query = {}, limit = 200) {
    let offset = 0;
    for (;;) {
      const j = await this.request('GET', path, { query: { ...query, limit, offset } });
      const items = j[listKey] || []; for (const it of items) yield it;
      const p = j.PaginationResponse || {}; offset += items.length;
      if (!items.length || offset >= (p.TotalResults || 0)) break;
    }
  }
}

/** 由名稱猜療程分鐘數（例如 "60 min Recovery Massage"、"90分鐘全身"）。*/
function minutesFromName(name) { const m = /(\d{2,3})\s*(?:min|mins|minute|minutes|分鐘)/i.exec(String(name || '')); return m ? Number(m[1]) : null; }
const nearestMinutes = (mins, services) => { if (!mins || !services.length) return null; return services.reduce((p, c) => Math.abs(c.minutes - mins) < Math.abs(p.minutes - mins) ? c : p); };

/**
 * 執行匯入。opts: { dryRun, since (YYYY-MM-DD，預約紀錄由此日起), log(fn) }
 * 回傳摘要 { customers:{created,updated}, packs:{...}, bookings:{...}, therapists:{...}, skipped:[...] }
 */
async function runImport({ dryRun = false, since = null, log = () => {}, pickRoom = null } = {}) {
  if (!isConfigured()) throw new Error('not_configured');
  const mb = new MindbodyClient();
  const S = { customers: { created: 0, updated: 0 }, therapists: { created: 0, matched: 0 }, packs: { created: 0, updated: 0, unmatched: 0 }, bookings: { created: 0, updated: 0, skipped: 0, noRoom: 0 }, errors: [] };
  const services = (await db.q('select id, minutes, area from services order by minutes')).rows;
  const rooms = (await db.q('select id from rooms where active order by sort, id')).rows;
  const user = await mb.login(); log(`已登入 Mindbody（${user && (user.FirstName || '') + ' ' + (user.LastName || '')}）`);

  /* ---- 治療師 ---- */
  const staffMap = new Map(); // mindbody StaffId -> therapist id
  try {
    const st = await mb.request('GET', '/staff/staff', { query: { limit: 200 } });
    const ours = (await db.q('select id, name, mindbody_id from therapists')).rows;
    for (const s of st.StaffResults || []) {
      const name = `${s.FirstName || ''} ${s.LastName || ''}`.trim() || ('Staff ' + s.Id); const mid = String(s.Id);
      let t = ours.find(x => x.mindbody_id === mid) || ours.find(x => x.name.trim().toLowerCase() === name.toLowerCase());
      if (t) { S.therapists.matched++; if (!t.mindbody_id && !dryRun) await db.q('update therapists set mindbody_id=$1 where id=$2', [mid, t.id]); }
      else if (!dryRun) { const r = await db.q('insert into therapists (name, mindbody_id, active, sort) values ($1,$2,false,(select coalesce(max(sort),0)+1 from therapists)) returning id', [name, mid]); t = { id: r.rows[0].id }; S.therapists.created++; log(`新增治療師（停用狀態，請在更表頁啟用）：${name}`); }
      else { S.therapists.created++; t = { id: null }; }
      staffMap.set(mid, t.id);
    }
  } catch (e) { S.errors.push('治療師：' + e.message); log('讀取治療師失敗：' + e.message); }

  /* ---- 客人 ---- */
  const clientMap = new Map(); // mindbody client Id -> customer id
  const existing = (await db.q(`select id, mindbody_id, right(regexp_replace(phone,'\\D','','g'), 8) as p8, lower(email) as em from customers`)).rows;
  let n = 0;
  for await (const cl of mb.paged('/client/clients', 'Clients', { includeInactive: true })) {
    n++; const mid = String(cl.Id);
    const name = `${cl.FirstName || ''} ${cl.LastName || ''}`.trim() || ('Client ' + mid);
    const phone = (cl.MobilePhone || cl.HomePhone || cl.WorkPhone || '').trim(), email = (cl.Email || '').trim().toLowerCase();
    const notes = (cl.Notes || '').trim();
    let c = existing.find(x => x.mindbody_id === mid) || (digits(phone).length >= 8 && existing.find(x => x.p8 === digits(phone).slice(-8))) || (email && existing.find(x => x.em === email));
    if (c) {
      S.customers.updated++;
      if (!dryRun) await db.q(`update customers set mindbody_id=coalesce(mindbody_id,$1), name=case when name='' then $2 else name end, phone=case when phone='' then $3 else phone end, email=case when email='' then $4 else email end, internal_notes=case when $5<>'' and position($5 in internal_notes)=0 then trim(both E'\\n' from internal_notes || E'\\n[Mindbody] ' || $5) else internal_notes end where id=$6`, [mid, name, phone, email, notes, c.id]);
      clientMap.set(mid, c.id);
    } else {
      S.customers.created++;
      if (!dryRun) { const r = await db.q('insert into customers (name, phone, email, internal_notes, mindbody_id, created_at) values ($1,$2,$3,$4,$5,coalesce($6,now())) returning id', [name, phone, email, notes ? '[Mindbody] ' + notes : '', mid, mbTime(cl.CreationDate)]); clientMap.set(mid, r.rows[0].id); existing.push({ id: r.rows[0].id, mindbody_id: mid, p8: digits(phone).slice(-8), em: email }); }
      else { clientMap.set(mid, 0); existing.push({ id: 0, mindbody_id: mid, p8: digits(phone).slice(-8), em: email }); } // 預覽：仍計算套票及預約數量
    }
    if (n % 200 === 0) log(`客人：已處理 ${n}`);
  }
  log(`客人：共 ${n}，新增 ${S.customers.created}，已有 ${S.customers.updated}`);

  /* ---- 套票（client services / series） ---- */
  for (const [mid, cid] of clientMap) {
    let cs;
    try { cs = await mb.request('GET', '/client/clientservices', { query: { clientId: mid, showActiveOnly: false, limit: 200 } }); }
    catch (e) { S.errors.push(`套票（客人 ${mid}）：${e.message}`); continue; }
    for (const p of cs.ClientServices || []) {
      if (!p.Count || p.Count <= 1) continue; // 單次購買不是套票
      const svc = nearestMinutes(minutesFromName(p.Name), services);
      if (!svc) { S.packs.unmatched++; log(`套票名稱對不上療程，略過：${p.Name}（客人 ${mid}）`); continue; }
      const pid = String(p.ClientServiceId || p.Id);
      const row = { cid, svc: svc.id, total: p.Count, remaining: Math.max(0, p.Remaining || 0), purchased: mbTime(p.PaymentDate || p.ActiveDate) || new Date(), expires: mbTime(p.ExpirationDate), note: '[Mindbody] ' + p.Name };
      const ex = (await db.q('select id from packs where mindbody_id=$1', [pid])).rows[0];
      if (ex) { S.packs.updated++; if (!dryRun) await db.q('update packs set remaining=$1, expires_at=$2 where id=$3', [row.remaining, row.expires, ex.id]); }
      else { S.packs.created++; if (!dryRun) await db.q(`insert into packs (customer_id, service_id, total, remaining, price, payment, purchased_at, expires_at, note, mindbody_id) values ($1,$2,$3,$4,0,'mindbody',$5,$6,$7,$8)`, [cid, row.svc, row.total, row.remaining, row.purchased, row.expires, row.note, pid]); }
    }
  }
  log(`套票：新增 ${S.packs.created}，更新 ${S.packs.updated}，對不上療程 ${S.packs.unmatched}`);

  /* ---- 預約（按月分段讀取） ---- */
  const start = since ? new Date(since + 'T00:00:00' + HK) : new Date(Date.now() - 365 * 864e5);
  const end = new Date(Date.now() + 120 * 864e5);
  const STATUS = { Completed: 'completed', Arrived: 'completed', Confirmed: 'confirmed', Booked: 'confirmed', NoShow: 'no_show', Cancelled: 'cancelled', LateCancelled: 'cancelled' };
  for (let a = new Date(start); a < end; a = new Date(a.getTime() + 30 * 864e5)) {
    const b = new Date(Math.min(end, a.getTime() + 30 * 864e5));
    let appts;
    try { appts = await mb.request('GET', '/appointment/staffappointments', { query: { startDate: a.toISOString().slice(0, 10), endDate: b.toISOString().slice(0, 10), limit: 200 } }); }
    catch (e) { S.errors.push(`預約 ${a.toISOString().slice(0, 10)}：${e.message}`); continue; }
    for (const ap of appts.Appointments || []) {
      const mid = String(ap.Id), cid = clientMap.get(String(ap.ClientId)); if (!cid) { S.bookings.skipped++; continue; }
      const s0 = mbTime(ap.StartDateTime), e0 = mbTime(ap.EndDateTime); if (!s0 || !e0) { S.bookings.skipped++; continue; }
      const mins = Math.round((e0 - s0) / 6e4); const svc = nearestMinutes(mins, services); if (!svc) { S.bookings.skipped++; continue; }
      let status = STATUS[ap.Status] || 'confirmed'; if (status === 'confirmed' && e0 < new Date()) status = 'completed';
      const th = staffMap.get(String(ap.StaffId)) || null;
      const ex = (await db.q('select id, status from bookings where mindbody_id=$1', [mid])).rows[0];
      if (ex) { S.bookings.updated++; if (!dryRun) await db.q('update bookings set status=$1, therapist_id=coalesce($2,therapist_id) where id=$3', [status, th, ex.id]); continue; }
      S.bookings.created++;
      if (dryRun) continue;
      let room = null;
      if (status === 'confirmed' && pickRoom) { room = await pickRoom(s0, e0); if (!room) { S.bookings.noRoom++; log(`未來預約沒有空資源，已匯入但未分配資源：${hkDate(s0)} ${ap.ClientId}`); } }
      else if (rooms[0]) room = rooms[0];
      await db.q(`insert into bookings (customer_id, service_id, starts_at, ends_at, status, therapist_id, payment, amount, source, health_notes, mindbody_id, room_id, created_at) values ($1,$2,$3,$4,$5,$6,'mindbody',0,'mindbody',$7,$8,$9,$3)`,
        [cid, svc.id, s0, e0, status, th, ap.Notes ? '[Mindbody] ' + String(ap.Notes).slice(0, 1500) : '', mid, room ? room.id : null]);
    }
  }
  log(`預約：新增 ${S.bookings.created}，更新 ${S.bookings.updated}，略過 ${S.bookings.skipped}，未分配資源 ${S.bookings.noRoom}`);
  log(`Mindbody API 呼叫次數：${mb.calls}`);
  return S;
}

module.exports = { isConfigured, runImport, MindbodyClient, minutesFromName };
