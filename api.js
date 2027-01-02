// 客人 API（/api/*）及後台 API（/admin/api/*）。所有時間按香港時區計算。
const db = require('./db');
const stripe = require('./stripe');
const mail = require('./mail');
const mindbody = require('./mindbody');

const HK = '+08:00';
const fmtDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Hong_Kong', hour: '2-digit', minute: '2-digit', hour12: false });
const hkDate = d => fmtDate.format(d);                       // 'YYYY-MM-DD'
const hkTime = d => fmtTime.format(d).replace(/^24/, '00');  // 'HH:MM'
const at = (date, time) => new Date(`${date}T${time}:00${HK}`);
const tToM = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const mToT = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(at(s, '00:00'));
const isTime = s => /^\d{2}:\d{2}$/.test(s);
const digits = s => String(s || '').replace(/\D/g, '');
const emailOk = s => /^\S+@\S+\.\S+$/.test(String(s || '').trim());
const addDays = (date, n) => hkDate(new Date(at(date, '12:00').getTime() + n * 864e5));

class ApiError extends Error { constructor(status, code, detail) { super(code); this.status = status; this.code = code; this.detail = detail; } }
const bad = (code, detail) => new ApiError(400, code, detail);

async function setting(key) { return (await db.q('select value from settings where key=$1', [key])).rows[0]?.value; }
async function services() { return (await db.q('select * from services where active order by sort, minutes')).rows; }
async function therapists() { return (await db.q('select id, name from therapists where active order by sort, id')).rows; }
const svcOut = s => ({ id: s.minutes, minutes: s.minutes, area: s.area, first: s.price_first, single: s.price_single, pack5: s.price_pack5, pack10: s.price_pack10, label: s.minutes + ' 分鐘' });

async function isNewClient(customerId) {
  return (await db.q(`select 1 from bookings where customer_id=$1 and status in ('confirmed','completed') limit 1`, [customerId])).rowCount === 0;
}
async function packsOf(customerId) {
  return (await db.q(`select p.id, p.ref, p.total, p.remaining, p.price, p.purchased_at, p.expires_at, s.minutes, s.area from packs p join services s on s.id=p.service_id where p.customer_id=$1 order by p.purchased_at desc`, [customerId])).rows
    .map(p => ({ id: p.id, ref: p.ref, total: p.total, remaining: p.remaining, price: p.price, minutes: p.minutes, area: p.area, purchasedAt: p.purchased_at, expiresAt: p.expires_at }));
}
const bookingOut = b => ({ id: b.id, ref: b.ref, date: hkDate(b.starts_at), time: hkTime(b.starts_at), end: hkTime(b.ends_at), minutes: b.minutes, area: b.area, status: b.status, payment: b.payment, amount: b.amount, therapistId: b.therapist_id, therapist: b.therapist || null, customerId: b.customer_id, customer: b.customer_name, phone: b.customer_phone, healthNotes: b.health_notes, roomId: b.room_id, room: b.room || null, source: b.source, createdBy: b.created_by || null, email: b.customer_email || '', emailConfirmedAt: b.email_confirmed_at || null, whatsappConfirmedAt: b.whatsapp_confirmed_at || null, createdAt: b.created_at });
const BOOKING_SQL = `select b.*, s.minutes, s.area, t.name as therapist, c.name as customer_name, c.phone as customer_phone, c.email as customer_email,
  (select coalesce(st.name, replace(ev.actor, 'staff:', '')) from booking_events ev left join staff st on st.username = replace(ev.actor, 'staff:', '') where ev.booking_id=b.id and ev.kind='created' and ev.actor like 'staff:%' limit 1) as created_by,
  (select max(em.sent_at) from emails em where em.booking_id=b.id and em.kind='confirmed' and em.status='sent') as email_confirmed_at,
  (select max(ev.created_at) from booking_events ev where ev.booking_id=b.id and ev.kind='whatsapp_confirmation') as whatsapp_confirmed_at
  , rm.name as room
  from bookings b join services s on s.id=b.service_id left join therapists t on t.id=b.therapist_id join customers c on c.id=b.customer_id left join rooms rm on rm.id=b.room_id`;

/** 某日每位當值治療師的可用區間（以當日 00:00 起計的分鐘）。*/
async function therapistWindows(date) {
  const dayStart = at(date, '00:00'), dayEnd = at(addDays(date, 1), '00:00');
  const hkDow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Hong_Kong', weekday: 'short' }).format(at(date, '12:00')));
  // 逐日更表優先於每週預設
  const weekly = (await db.q(`select h.therapist_id, h.start_time, h.end_time from therapist_hours h join therapists t on t.id=h.therapist_id where t.active and h.dow=$1`, [hkDow])).rows;
  const daily = (await db.q(`select d.therapist_id, d.start_time, d.end_time from therapist_days d join therapists t on t.id=d.therapist_id where t.active and d.day=$1`, [date])).rows;
  const hrs = [...daily.filter(d => d.start_time), ...weekly.filter(w => !daily.some(d => d.therapist_id === w.therapist_id))];
  const offs = (await db.q(`select therapist_id, starts_at, ends_at from therapist_time_off where starts_at < $2 and ends_at > $1`, [dayStart, dayEnd])).rows;
  return hrs.map(h => {
    const s = tToM(String(h.start_time).slice(0, 5)), e = tToM(String(h.end_time).slice(0, 5));
    let windows = [[s, e]];
    for (const o of offs.filter(o => o.therapist_id === h.therapist_id)) {
      const os = Math.max(0, (o.starts_at - dayStart) / 6e4), oe = Math.min(1440, (o.ends_at - dayStart) / 6e4);
      windows = windows.flatMap(([a, b]) => os >= b || oe <= a ? [[a, b]] : [[a, Math.min(b, os)], [Math.max(a, oe), b]].filter(([x, y]) => y > x));
    }
    return { id: h.therapist_id, windows };
  });
}
const availUntil = (w, m) => { const win = w.windows.find(([a, b]) => a <= m && b > m); return win ? win[1] - m : 0; };

/* ---------- 房間及資源 ---------- */
async function rooms() { return (await db.q('select id, name, active, sort from rooms where active order by sort, id')).rows; }
/** 某段時間有空的房間（已確認預約及付款中的保留都算佔用）。*/
async function freeRooms(start, end, { ignoreBookingId = null, ignoreCheckoutId = null } = {}) {
  return (await db.q(`select r.id, r.name from rooms r where r.active
      and not exists (select 1 from bookings b where b.room_id=r.id and b.status='confirmed' and b.starts_at < $2 and b.ends_at > $1 and ($3::bigint is null or b.id <> $3))
      and not exists (select 1 from checkouts co where co.room_id=r.id and co.kind='booking' and co.status='pending' and co.hold_expires_at > now() and co.starts_at < $2 and co.ends_at > $1 and ($4::bigint is null or co.id <> $4))
      order by r.sort, r.id`, [start, end, ignoreBookingId, ignoreCheckoutId])).rows;
}
const IMPORT = { running: null };
const pickRoomFree = (start, end) => pickRoom(start, end);
/** 揀房：指定了就檢查該房有空，否則按次序揀第一間有空的。沒有就回傳 null。*/
async function pickRoom(start, end, { preferred = null, ignoreBookingId = null, ignoreCheckoutId = null } = {}) {
  const free = await freeRooms(start, end, { ignoreBookingId, ignoreCheckoutId });
  if (preferred) return free.find(r => r.id === Number(preferred)) || null;
  return free[0] || null;
}

/** 某日各時段最多可預約的分鐘數（0 = 不可選）：房間有空且至少一位治療師當值。*/
async function availability(date, { ignoreBookingId = null } = {}) {
  const hours = await setting('hours');
  const open = tToM(hours.open), close = tToM(hours.close), step = hours.step;
  const dayStart = at(date, '00:00'), dayEnd = at(addDays(date, 1), '00:00');
  const roomList = await rooms();
  const rows = (await db.q(`select room_id, starts_at, ends_at from bookings where status='confirmed' and starts_at < $2 and ends_at > $1 and ($3::bigint is null or id <> $3)
      union all select room_id, starts_at, ends_at from checkouts where kind='booking' and status='pending' and hold_expires_at > now() and starts_at < $2 and ends_at > $1`, [dayStart, dayEnd, ignoreBookingId])).rows
    .map(r => ({ room: r.room_id, s: (r.starts_at - dayStart) / 6e4, e: (r.ends_at - dayStart) / 6e4 })).sort((a, b) => a.s - b.s);
  const staff = await therapistWindows(date);
  const now = new Date(), todayHK = hkDate(now), nowM = tToM(hkTime(now));
  const slots = [];
  for (let m = open; m < close; m += step) {
    // 每間房在此時段起有幾多分鐘空檔，取最大
    let roomMax = 0, freeRooms = 0;
    for (const room of roomList) {
      let mx = close - m;
      for (const r of rows.filter(x => x.room === room.id)) { if (r.s <= m && r.e > m) { mx = 0; break; } if (r.s > m) { mx = Math.min(mx, r.s - m); break; } }
      if (mx > 0) freeRooms++; roomMax = Math.max(roomMax, mx);
    }
    const booked = roomList.length > 0 && freeRooms === 0;
    const staffMax = staff.reduce((best, w) => Math.max(best, availUntil(w, m)), 0);
    const noStaff = !booked && staffMax === 0;
    const max = Math.min(roomMax, staffMax);
    const past = date < todayHK || (date === todayHK && m <= nowM);
    slots.push({ time: mToT(m), max: past ? 0 : max, booked, past, noStaff, freeRooms });
  }
  return { date, slots, hours, rooms: roomList.length };
}
/** 某時段可編配的治療師 id。*/
async function availableTherapists(date, time, minutes) {
  const m = tToM(time);
  return (await therapistWindows(date)).filter(w => availUntil(w, m) >= minutes).map(w => w.id);
}

async function withinWindow(date, time, minutes) {
  const hours = await setting('hours');
  const start = at(date, time), m = tToM(time);
  if (m < tToM(hours.open) || m % hours.step !== 0 || m + minutes > tToM(hours.close)) throw bad('outside_hours');
  if (start <= new Date()) throw bad('in_past');
  if (date > addDays(hkDate(new Date()), hours.advanceDays)) throw bad('too_far_ahead');
  return start;
}

async function upsertGoogleCustomer(info) {
  const r = await db.q(`insert into customers (google_sub, name, email) values ($1,$2,$3)
    on conflict (google_sub) do update set email = excluded.email, name = case when customers.name = '' then excluded.name else customers.name end
    returning *`, [info.sub, info.name || '', info.email]);
  return r.rows[0];
}
async function customerForCookie(user) {
  if (!user) return null;
  if (user.cid) { const r = await db.q('select * from customers where id=$1', [user.cid]); if (r.rows[0]) return r.rows[0]; }
  if (user.provider === 'google' && user.id) return upsertGoogleCustomer({ sub: user.id.replace(/^g:/, ''), name: user.name, email: user.email });
  return null;
}
async function meOut(c) {
  if (!c) return null;
  return { id: c.id, provider: 'google', name: c.name, phone: c.phone, email: c.email, healthNotes: c.health_notes, newClient: await isNewClient(c.id), packs: await packsOf(c.id) };
}

function readRaw(req) {
  return new Promise(resolve => { const chunks = []; let n = 0; req.on('data', c => { n += c.length; if (n > 1e6) req.destroy(); else chunks.push(c); }); req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))); });
}
async function readJson(req) {
  return new Promise((resolve, reject) => { let b = ''; req.on('data', c => { b += c; if (b.length > 2e5) req.destroy(); }); req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch { reject(bad('bad_json')); } }); });
}

/** 於交易內扣套票一次；回傳 pack id。*/
async function usePack(c, customerId, serviceId, bookingId, actor) {
  const p = (await c.query(`select id from packs where customer_id=$1 and service_id=$2 and remaining > 0 and (expires_at is null or expires_at > now()) order by purchased_at for update limit 1`, [customerId, serviceId])).rows[0];
  if (!p) throw bad('no_pack_credit');
  await c.query('update packs set remaining = remaining - 1 where id=$1', [p.id]);
  await c.query('insert into pack_ledger (pack_id, booking_id, delta, note, actor) values ($1,$2,-1,$3,$4)', [p.id, bookingId, '預約扣減', actor]);
  return p.id;
}
async function refundPack(c, booking, actor) {
  if (!booking.pack_id) return;
  await c.query('update packs set remaining = remaining + 1 where id=$1', [booking.pack_id]);
  await c.query('insert into pack_ledger (pack_id, booking_id, delta, note, actor) values ($1,$2,1,$3,$4)', [booking.pack_id, booking.id, '取消退回', actor]);
}
const isOverlap = e => e.code === '23P01' && /one_room/.test(e.constraint || e.message);
const isHoldOverlap = e => e.code === '23P01' && /checkout_hold/.test(e.constraint || e.message);
/** 套票有效期：5 次 3 個月、10 次 6 個月，由購買當日（香港時間）起計，到期日當天仍可使用。*/
const PACK_MONTHS = { 5: 3, 10: 6 };
const PACK_EXPIRY_SQL = `(((now() at time zone 'Asia/Hong_Kong')::date + make_interval(months => $M) + interval '1 day')::timestamp at time zone 'Asia/Hong_Kong')`;
const packExpirySql = param => PACK_EXPIRY_SQL.replace('$M', param);

/* ===================== 網上付款（Stripe Checkout） ===================== */
const HOLD_MINUTES = 31; // Stripe 付款頁最短有效期為 30 分鐘，時段保留比它長一點
const checkoutOut = c => ({ id: c.id, kind: c.kind, status: c.status, amount: c.amount, bookingRef: c.booking_ref || null, packRef: c.pack_ref || null });
const expireStaleHolds = () => db.q(`update checkouts set status='expired' where status='pending' and hold_expires_at < now()`);

/** 開始一筆網上付款：預約類先保留時段，然後建立 Stripe 付款頁。回傳付款頁網址。*/
async function startCheckout(c, body, origin) {
  if (!stripe.isOpen()) throw new ApiError(503, 'payments_closed');
  if (!(c.name && digits(c.phone).length >= 8 && emailOk(c.email))) throw bad('profile_incomplete');
  const svc = (await db.q('select * from services where minutes=$1 and active', [Number(body.minutes)])).rows[0];
  if (!svc) throw bad('bad_service');
  await expireStaleHolds();
  let row;
  if (body.kind === 'pack') {
    const total = Number(body.total);
    const amount = total === 5 ? svc.price_pack5 : total === 10 ? svc.price_pack10 : null;
    if (!amount) throw bad('bad_pack');
    row = (await db.q(`insert into checkouts (customer_id, kind, service_id, pack_total, amount, price_kind, hold_expires_at) values ($1,'pack',$2,$3,$4,'pack',now() + make_interval(mins => $5)) returning *`,
      [c.id, svc.id, total, amount, HOLD_MINUTES])).rows[0];
  } else {
    if (body.termsAccepted !== true) throw bad('terms_required');
    if (!isDate(body.date) || !isTime(body.time)) throw bad('bad_slot');
    const start = await withinWindow(body.date, body.time, svc.minutes);
    const end = new Date(start.getTime() + svc.minutes * 6e4);
    const slot = (await availability(body.date)).slots.find(x => x.time === body.time);
    if (!slot || slot.max < svc.minutes) throw new ApiError(409, slot && slot.noStaff ? 'no_staff' : 'slot_taken');
    const first = await isNewClient(c.id) && svc.price_first != null;
    const amount = first ? svc.price_first : svc.price_single;
    const notes = String(body.healthNotes || '').slice(0, 2000);
    const room = await pickRoom(start, end); if (!room) throw new ApiError(409, 'slot_taken');
    try {
      row = (await db.q(`insert into checkouts (customer_id, kind, service_id, starts_at, ends_at, amount, price_kind, health_notes, hold_expires_at, room_id) values ($1,'booking',$2,$3,$4,$5,$6,$7,now() + make_interval(mins => $8),$9) returning *`,
        [c.id, svc.id, start, end, amount, first ? 'first' : 'single', notes, HOLD_MINUTES, room.id])).rows[0];
    } catch (e) { if (isHoldOverlap(e)) throw new ApiError(409, 'slot_taken'); throw e; }
    if (body.healthNotes != null) await db.q('update customers set health_notes=$1 where id=$2', [notes, c.id]);
  }
  try {
    const name = row.kind === 'pack'
      ? `Within Senses - Recovery Massage ${svc.minutes} 分鐘 ${row.pack_total} 次套票`
      : `Within Senses - Recovery Massage ${svc.minutes} 分鐘 · ${hkDate(row.starts_at)} ${hkTime(row.starts_at)}`;
    const session = await stripe.createCheckoutSession({
      amountHkd: row.amount, name, email: c.email, reference: 'CO-' + row.id,
      successUrl: `${origin}/?paid=1&co=${row.id}`, cancelUrl: `${origin}/?pay_cancelled=1&co=${row.id}`,
      expiresAt: new Date(Date.now() + 30 * 6e4 + 15e3), metadata: { checkout_id: String(row.id), kind: row.kind },
    });
    if (!session.url || !session.id) throw new Error('stripe returned no checkout url');
    await db.q('update checkouts set stripe_session_id=$1 where id=$2', [session.id, row.id]);
    return { id: row.id, url: session.url, amount: row.amount };
  } catch (e) {
    // 付款頁開不到：立即放回時段
    await db.q(`update checkouts set status='failed' where id=$1`, [row.id]);
    console.error('checkout start failed', e.message);
    throw new ApiError(502, 'payment_unavailable');
  }
}

/** Stripe 通知付款成功：建立預約或套票。同一筆付款重複通知不會重複建立。*/
async function fulfilCheckout(sessionId, paymentIntent) {
  const outcome = await db.tx(async c => {
    const co = (await c.query('select * from checkouts where stripe_session_id=$1 for update', [sessionId])).rows[0];
    if (!co) return { result: 'unknown' };
    if (co.status === 'paid' || co.status === 'refunded') return { result: 'already_handled' };
    const actor = 'customer:' + co.customer_id;
    if (co.kind === 'pack') {
      const p = (await c.query(`insert into packs (customer_id, service_id, total, remaining, price, payment, expires_at) values ($1,$2,$3,$3,$4,'online',${packExpirySql('$5::int')}) returning id`,
        [co.customer_id, co.service_id, co.pack_total, co.amount, PACK_MONTHS[co.pack_total]])).rows[0];
      await c.query('insert into pack_ledger (pack_id, delta, note, actor) values ($1,$2,$3,$4)', [p.id, co.pack_total, '網上購買套票', actor]);
      await c.query(`update checkouts set status='paid', paid_at=now(), pack_id=$1, stripe_payment_intent=$2 where id=$3`, [p.id, paymentIntent, co.id]);
      return { result: 'pack_created' };
    }
    // 預約：時段可能已被其他人取得（保留過期後才付款，或員工在付款期間落單）。用 savepoint 嘗試建立。
    await c.query('savepoint make_booking');
    try {
      const room = await pickRoom(co.starts_at, co.ends_at, { preferred: co.room_id, ignoreCheckoutId: co.id }) || await pickRoom(co.starts_at, co.ends_at, { ignoreCheckoutId: co.id });
      if (!room) throw Object.assign(new Error('no room'), { code: '23P01', constraint: 'one_room' });
      const b = (await c.query(`insert into bookings (customer_id, service_id, starts_at, ends_at, payment, amount, health_notes, source, room_id) values ($1,$2,$3,$4,'online',$5,$6,'online',$7) returning id`,
        [co.customer_id, co.service_id, co.starts_at, co.ends_at, co.amount, co.health_notes, room.id])).rows[0];
      await c.query('insert into booking_events (booking_id, kind, actor, detail) values ($1,$2,$3,$4)', [b.id, 'created', actor, { payment: 'online', amount: co.amount, source: 'online', checkout: co.id }]);
      await c.query(`update checkouts set status='paid', paid_at=now(), booking_id=$1, stripe_payment_intent=$2 where id=$3`, [b.id, paymentIntent, co.id]);
      return { result: 'booking_confirmed' };
    } catch (e) {
      if (!isOverlap(e)) throw e;
      await c.query('rollback to savepoint make_booking');
      await c.query(`update checkouts set status='refunded', paid_at=now(), stripe_payment_intent=$1 where id=$2`, [paymentIntent, co.id]);
      return { result: 'refund_needed', paymentIntent };
    }
  });
  if (outcome.result === 'refund_needed') {
    try { await stripe.refund(outcome.paymentIntent); }
    catch (e) { console.error('REFUND FAILED — refund manually in Stripe:', outcome.paymentIntent, e.message); }
  }
  if (outcome.result === 'booking_confirmed' || outcome.result === 'pack_created') {
    const co = (await db.q('select * from checkouts where stripe_session_id=$1', [sessionId])).rows[0];
    const customer = await customerById(co.customer_id);
    if (outcome.result === 'booking_confirmed') notify('confirmed', { customer, booking: await getBooking(co.booking_id), checkout: co });
    else { const pack = (await db.q('select p.*, s.minutes, s.area from packs p join services s on s.id=p.service_id where p.id=$1', [co.pack_id])).rows[0]; notify('receipt_pack', { customer, pack, checkout: co }); }
  }
  return outcome.result;
}
const releaseCheckout = (sessionId, status) => db.q(`update checkouts set status=$2 where stripe_session_id=$1 and status='pending'`, [sessionId, status]);

/**
 * 主動向 Stripe 核對一筆 checkout（不依賴 webhook）。Stripe 說已付款就建立預約／套票，
 * 說已過期就放回時段。回傳最新狀態；Stripe 連不上就回傳現狀。
 */
async function reconcileCheckout(co) {
  if (!co.stripe_session_id || !['pending', 'expired', 'failed'].includes(co.status)) return co.status;
  let s;
  try { s = await stripe.retrieveCheckoutSession(co.stripe_session_id); }
  catch (e) { console.warn('reconcile: stripe unreachable', co.id, e.message); return co.status; }
  if (s.payment_status === 'paid') {
    const r = await fulfilCheckout(s.id, typeof s.payment_intent === 'string' ? s.payment_intent : (s.payment_intent && s.payment_intent.id) || null);
    console.log('reconcile: checkout', co.id, r);
  } else if (s.status === 'expired' && co.status === 'pending') await releaseCheckout(s.id, 'expired');
  return (await db.q('select status from checkouts where id=$1', [co.id])).rows[0].status;
}
/** 核對某客人（或全部）最近 14 日未完成的 checkout。*/
async function reconcilePending(customerId = null) {
  if (!stripe.isOpen()) return 0;
  const rows = (await db.q(`select * from checkouts where stripe_session_id is not null and status in ('pending','expired','failed') and created_at > now() - interval '14 days' and ($1::bigint is null or customer_id=$1) order by id`, [customerId])).rows;
  for (const co of rows) await reconcileCheckout(co);
  return rows.length;
}
const checkoutRowOut = c => ({ id: c.id, kind: c.kind, status: c.status, amount: c.amount, priceKind: c.price_kind, minutes: c.minutes, packTotal: c.pack_total, date: c.starts_at ? hkDate(c.starts_at) : null, time: c.starts_at ? hkTime(c.starts_at) : null,
  customerId: c.customer_id, customer: c.customer_name, phone: c.customer_phone, email: c.customer_email, bookingRef: c.booking_ref || null, packRef: c.pack_ref || null, stripeSession: c.stripe_session_id, paymentIntent: c.stripe_payment_intent, createdAt: c.created_at, paidAt: c.paid_at });
const CHECKOUT_SQL = `select co.*, s.minutes, c.name as customer_name, c.phone as customer_phone, c.email as customer_email, b.ref as booking_ref, p.ref as pack_ref from checkouts co join services s on s.id=co.service_id join customers c on c.id=co.customer_id left join bookings b on b.id=co.booking_id left join packs p on p.id=co.pack_id`;

/** 處理 Stripe webhook。回傳 HTTP 狀態碼。*/
async function handleStripeEvent(event) {
  const s = event && event.data && event.data.object;
  if (!s || !s.id) return 200;
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    if (s.payment_status === 'paid') await fulfilCheckout(s.id, typeof s.payment_intent === 'string' ? s.payment_intent : (s.payment_intent && s.payment_intent.id) || null);
  } else if (event.type === 'checkout.session.expired') await releaseCheckout(s.id, 'expired');
  else if (event.type === 'checkout.session.async_payment_failed') await releaseCheckout(s.id, 'failed');
  return 200;
}

/* ===================== 電郵通知 ===================== */
let PUBLIC_ORIGIN = process.env.PUBLIC_URL || 'https://withinsenses.com';
const setPublicOrigin = o => { if (o) PUBLIC_ORIGIN = o; };
const WD = ['日', '一', '二', '三', '四', '五', '六'];
const mdw = d => { const [y, m, dd] = d.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1, dd, 12)); return `${m}月${dd}日（${WD[dt.getUTCDay()]}）`; };
const ymdHK = d => { const [y, m, dd] = d.split('-').map(Number); return `${y} 年 ${m} 月 ${dd} 日`; };
const money = n => '$' + Number(n || 0).toLocaleString('en-US');
const PAY_LABEL = { online: '網上付款（Stripe）', pack: '套票扣減 1 次', cash: '現金', card_in_store: '店內刷卡', payme: 'PayMe', fps: 'FPS', unpaid: '到店付款', complimentary: 'Complimentary · 免費' };
const paidLabel = b => b.payment === 'pack' ? '套票扣減 1 次' : b.payment === 'complimentary' ? 'Complimentary · 免費' : b.payment === 'unpaid' ? '到店付款 · ' + money(b.amount) : money(b.amount) + (PAY_LABEL[b.payment] ? ' · ' + PAY_LABEL[b.payment] : '');
const gcal = (b, title) => { const f = t => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, ''); return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${f(b.starts_at)}/${f(b.ends_at)}&location=${encodeURIComponent("Senses Studio, 18/F, One Humphrey's, 1-2A Humphrey's Avenue, Tsim Sha Tsui")}`; };

/** 組成並寄出一封通知；先記錄在 emails 表，寄出後更新狀態。永不拋錯（通知失敗不應令預約失敗）。*/
async function notify(kind, { customer, booking = null, checkout = null, pack = null, extra = {} }) {
  try {
    if (!customer || !emailOk(customer.email)) return null;
    const [location, policy] = await Promise.all([setting('location'), setting('policy')]);
    const common = { origin: PUBLIC_ORIGIN, logoUrl: PUBLIC_ORIGIN + '/logo.png', location };
    const name = mail.esc(customer.name || '');
    const svc = booking ? `${booking.minutes} 分鐘 · ${booking.area}` : '';
    const addr = location ? mail.esc(location.address) + (/Tsim Sha Tsui/.test(location.address) ? ' (TST MTR Exit A2)' : '') : '';
    let subject, html;
    if (kind === 'confirmed') {
      const d = hkDate(booking.starts_at), t = hkTime(booking.starts_at), e = hkTime(booking.ends_at);
      subject = `預約已確認 · ${mdw(d)} ${t}`;
      html = mail.layout({ ...common, glyph: 'check', title: '預約已確認', intro: `多謝你，${name}。以下是你的預約詳情。`,
        rows: [['預約編號', booking.ref], ['療程', svc], ['日期', mdw(d)], ['時間', `${t} – ${e}`], ['地點', addr], ['已付', mail.esc(paidLabel(booking))]],
        note: `我們會在預約前一天經 WhatsApp 提醒你。預約時間 ${policy.cancelHours} 小時前可免費改期或取消。`,
        buttons: [['加入日曆', gcal(booking, 'Within Senses - Recovery Massage ' + svc), true], ['查看我的預約', PUBLIC_ORIGIN + '/?mine=1', false]] });
    } else if (kind === 'rescheduled') {
      const d = hkDate(booking.starts_at), t = hkTime(booking.starts_at), e = hkTime(booking.ends_at);
      subject = `預約已改期 · 新時間 ${mdw(d)} ${t}`;
      html = mail.layout({ ...common, glyph: 'calendar', title: '預約已改期', intro: `${name}，你的預約已改到新時間，毋須另外付款。`,
        rows: [['預約編號', booking.ref], ['療程', svc], ['新日期', mdw(d)], ['新時間', `${t} – ${e}`], ['原定', mail.esc(extra.from || '')], ['地點', addr]],
        note: `我們會在新預約前一天經 WhatsApp 提醒你。預約時間 ${policy.cancelHours} 小時前可再次免費改期或取消。`,
        buttons: [['加入日曆', gcal(booking, 'Within Senses - Recovery Massage ' + svc), true], ['查看我的預約', PUBLIC_ORIGIN + '/?mine=1', false]] });
    } else if (kind === 'cancelled') {
      const d = hkDate(booking.starts_at), t = hkTime(booking.starts_at), e = hkTime(booking.ends_at);
      subject = `預約已取消 · ${booking.ref}`;
      const refundRow = extra.refund === 'done' ? ['退款', mail.esc(money(booking.amount) + ' · 退回原付款方式')] : extra.refund === 'pack' ? ['套票', '已退回 1 次'] : extra.refund === 'manual' ? ['退款', '我們會儘快安排'] : null;
      html = mail.layout({ ...common, glyph: 'x', title: '預約已取消', intro: extra.byStaff ? `${name}，你的預約已取消。如有疑問請聯絡我們。` : `${name}，你的預約已按你的要求取消。`,
        rows: [['預約編號', booking.ref], ['療程', svc], ['原定日期', mdw(d)], ['原定時間', `${t} – ${e}`], ...(refundRow ? [refundRow] : [])],
        note: extra.refund === 'done' ? '款項會全數退回原付款方式，一般 5 至 10 個工作天內到帳，視乎發卡銀行。' : extra.refund === 'manual' ? '退款會由我們人手處理，如有疑問請 WhatsApp 聯絡我們。' : '',
        buttons: [['重新預約', PUBLIC_ORIGIN + '/', true]] });
    } else if (kind === 'receipt_pack') {
      subject = `套票購買收據 · ${pack.ref}`;
      html = mail.layout({ ...common, glyph: 'pack', title: '多謝購買套票', intro: `${name}，你的套票已經生效，預約時選「套票扣減」即可使用。`,
        rows: [['套票編號', pack.ref], ['套票', `${pack.minutes} 分鐘 · ${pack.area} · ${pack.total} 次`], ['購買日期', ymdHK(hkDate(pack.purchased_at))], ['有效期至', pack.expires_at ? ymdHK(hkDate(pack.expires_at)) : '—'], ['已付', mail.esc(money(pack.price) + ' · 網上付款（Stripe）')]],
        note: '套票綁定療程長度，不可轉讓。到期日當天仍可使用。',
        buttons: [['立即預約', PUBLIC_ORIGIN + '/', true], ['查看套票及紀錄', PUBLIC_ORIGIN + '/?history=1', false]] });
    } else return null;
    const r = await db.q('insert into emails (customer_id, booking_id, checkout_id, kind, to_email, subject, html) values ($1,$2,$3,$4,$5,$6,$7) returning id', [customer.id, booking ? booking.id : null, checkout ? checkout.id : null, kind, customer.email, subject, html]);
    await deliverEmail(r.rows[0].id);
    return r.rows[0].id;
  } catch (e) { console.error('notify failed', kind, e.message); return null; }
}
/** 寄出 emails 表內的一封。*/
async function deliverEmail(id) {
  const m = (await db.q('select * from emails where id=$1', [id])).rows[0]; if (!m) throw new ApiError(404, 'not_found');
  if (!mail.isConfigured()) { await db.q(`update emails set status='skipped', error='SMTP 未設定' where id=$1`, [id]); return 'skipped'; }
  try {
    const r = await mail.send({ to: m.to_email, subject: m.subject, html: m.html, text: mail.textOf(m.html) });
    await db.q(`update emails set status='sent', sent_at=now(), provider_id=$2, error='' where id=$1`, [id, r.id || '']);
    return 'sent';
  } catch (e) {
    await db.q(`update emails set status='failed', error=$2 where id=$1`, [id, String(e.message || e).slice(0, 500)]);
    console.error('email send failed', id, e.message);
    return 'failed';
  }
}
const customerById = async id => (await db.q('select * from customers where id=$1', [id])).rows[0];

async function createBooking({ customerId, minutes, date, time, payment, amount, therapistId = null, roomId = null, healthNotes = '', source, actor }) {
  const svc = (await db.q('select * from services where minutes=$1 and active', [minutes])).rows[0];
  if (!svc) throw bad('bad_service');
  const start = await withinWindow(date, time, svc.minutes);
  const end = new Date(start.getTime() + svc.minutes * 6e4);
  const okTh = await availableTherapists(date, time, svc.minutes);
  if (!okTh.length) throw new ApiError(409, 'no_staff');
  if (therapistId && !okTh.includes(Number(therapistId))) throw bad('therapist_unavailable');
  const room = await pickRoom(start, end, { preferred: roomId }); if (!room) throw new ApiError(409, roomId ? 'room_taken' : 'slot_taken');
  try {
    return await db.tx(async c => {
      const b = (await c.query(`insert into bookings (customer_id, service_id, starts_at, ends_at, therapist_id, payment, amount, health_notes, source, room_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
        [customerId, svc.id, start, end, therapistId, payment, amount, healthNotes, source, room.id])).rows[0];
      if (payment === 'pack') { const pid = await usePack(c, customerId, svc.id, b.id, actor); await c.query('update bookings set pack_id=$1 where id=$2', [pid, b.id]); }
      await c.query('insert into booking_events (booking_id, kind, actor, detail) values ($1,$2,$3,$4)', [b.id, 'created', actor, { payment, amount, source }]);
      return b.id;
    }).then(async id => { notify('confirmed', { customer: await customerById(customerId), booking: await getBooking(id) }); return id; });
  } catch (e) { if (isOverlap(e)) throw new ApiError(409, 'slot_taken'); throw e; }
}
async function rescheduleBooking(b, date, time, actor, opts = {}) { return moveBooking(b, { date, time }, actor, opts); }
/** 改期及／或改療程長度。*/
async function moveBooking(b, { date, time, minutes, roomId }, actor, { staff = false } = {}) {
  if (b.status !== 'confirmed') throw bad('not_confirmed');
  date = date || hkDate(b.starts_at); time = time || hkTime(b.starts_at);
  let svcId = b.service_id, mins = b.minutes;
  if (minutes && Number(minutes) !== b.minutes) {
    if (b.payment === 'pack') throw bad('pack_locked'); // 套票綁定療程長度
    const svc = (await db.q('select * from services where minutes=$1 and active', [Number(minutes)])).rows[0]; if (!svc) throw bad('bad_service');
    svcId = svc.id; mins = svc.minutes;
  }
  const policy = await setting('policy');
  const start = await withinWindow(date, time, mins);
  if (!staff && b.starts_at - Date.now() < policy.cancelHours * 36e5 && hkDate(b.starts_at) !== date) throw new ApiError(403, 'same_day_only');
  // 要有治療師當值；已編配的治療師不當值就改為未編配
  const okTh = await availableTherapists(date, time, mins);
  if (!okTh.length) throw new ApiError(409, 'no_staff');
  const keepTh = b.therapist_id && okTh.includes(b.therapist_id) ? b.therapist_id : null;
  const end = new Date(start.getTime() + mins * 6e4);
  const room = await pickRoom(start, end, { preferred: roomId || b.room_id, ignoreBookingId: b.id }) || (roomId ? null : await pickRoom(start, end, { ignoreBookingId: b.id }));
  if (!room) throw new ApiError(409, roomId ? 'room_taken' : 'slot_taken');
  try {
    await db.tx(async c => {
      await c.query('update bookings set starts_at=$1, ends_at=$2, service_id=$3, therapist_id=$4, room_id=$5 where id=$6', [start, end, svcId, keepTh, room.id, b.id]);
      await c.query('insert into booking_events (booking_id, kind, actor, detail) values ($1,$2,$3,$4)', [b.id, 'rescheduled', actor, { from: b.starts_at, to: start, fromMinutes: b.minutes, toMinutes: mins }]);
    });
  } catch (e) { if (isOverlap(e)) throw new ApiError(409, 'slot_taken'); throw e; }
  notify('rescheduled', { customer: await customerById(b.customer_id), booking: await getBooking(b.id), extra: { from: `${mdw(hkDate(b.starts_at))} ${hkTime(b.starts_at)} – ${hkTime(b.ends_at)}` } });
  return { therapistDropped: !!b.therapist_id && !keepTh };
}
async function cancelBooking(b, actor, { staff = false } = {}) {
  if (b.status !== 'confirmed') throw bad('not_confirmed');
  const policy = await setting('policy');
  if (!staff && b.starts_at - Date.now() < policy.cancelHours * 36e5) throw new ApiError(403, 'within_cancel_window');
  await db.tx(async c => {
    await c.query(`update bookings set status='cancelled', cancelled_at=now() where id=$1`, [b.id]);
    await refundPack(c, b, actor);
    await c.query('insert into booking_events (booking_id, kind, actor) values ($1,$2,$3)', [b.id, 'cancelled', actor]);
  });
  // 網上付款：自動經 Stripe 全數退款
  let refund = b.payment === 'pack' ? 'pack' : null;
  if (b.payment === 'online') {
    const co = (await db.q(`select * from checkouts where booking_id=$1 and status='paid' and stripe_payment_intent is not null`, [b.id])).rows[0];
    if (co) {
      try { await stripe.refund(co.stripe_payment_intent); await db.q(`update checkouts set status='refunded' where id=$1`, [co.id]); await db.q('insert into booking_events (booking_id, kind, actor, detail) values ($1,$2,$3,$4)', [b.id, 'refunded', actor, { paymentIntent: co.stripe_payment_intent, amount: co.amount }]); refund = 'done'; }
      catch (e) { console.error('REFUND FAILED — refund manually in Stripe:', co.stripe_payment_intent, e.message); await db.q('insert into booking_events (booking_id, kind, actor, detail) values ($1,$2,$3,$4)', [b.id, 'refund_failed', actor, { paymentIntent: co.stripe_payment_intent, error: e.message }]); refund = 'manual'; }
    } else refund = 'manual';
  }
  notify('cancelled', { customer: await customerById(b.customer_id), booking: await getBooking(b.id), extra: { refund, byStaff: staff } });
}
async function getBooking(id, customerId = null) {
  const r = await db.q(`${BOOKING_SQL} where b.id=$1 and ($2::bigint is null or b.customer_id=$2)`, [id, customerId]);
  if (!r.rows[0]) throw new ApiError(404, 'not_found');
  return r.rows[0];
}

/* ===================== 路由 ===================== */
function createApi({ send, readUser, readSession, setCookie, seal, USER_SESSION_DAYS, origin, staffAuth }) {
  const json = (res, code, obj, extra) => send(res, code, JSON.stringify(obj), 'application/json', { 'Cache-Control': 'no-store', ...extra });

  async function customerRoutes(req, res, url, p) {
    const user = readUser(req);
    const me = async () => { const c = await customerForCookie(user); if (!c) throw new ApiError(401, 'login_required'); return c; };

    if (p === '/api/config') {
      const [svc, hours, policy, location] = await Promise.all([services(), setting('hours'), setting('policy'), setting('location')]);
      return json(res, 200, { services: svc.map(svcOut), hours, policy, location, payments: stripe.isOpen(), paymentsTest: stripe.isOpen() && stripe.isTestMode() });
    }
    if (p === '/api/me') {
      const c = await customerForCookie(user);
      if (req.method === 'PUT') {
        if (!c) throw new ApiError(401, 'login_required');
        const b = await readJson(req);
        const name = String(b.name ?? c.name).trim().slice(0, 80), phone = String(b.phone ?? c.phone).trim().slice(0, 30), email = String(b.email ?? c.email).trim().slice(0, 120), health = String(b.healthNotes ?? c.health_notes).slice(0, 2000);
        if (digits(phone).length < 8) throw bad('bad_phone');
        if (!emailOk(email)) throw bad('bad_email');
        const r = await db.q('update customers set name=$1, phone=$2, email=$3, health_notes=$4 where id=$5 returning *', [name, phone, email, health, c.id]);
        return json(res, 200, { user: await meOut(r.rows[0]) });
      }
      const extra = c ? { 'Set-Cookie': setCookie(req, 'ws_user', seal({ cid: c.id, provider: 'google', email: c.email }, USER_SESSION_DAYS), { maxAge: USER_SESSION_DAYS * 86400 }) } : {};
      return json(res, 200, { user: await meOut(c), db: true }, extra);
    }
    if (p === '/api/availability') {
      const date = url.searchParams.get('date'); if (!isDate(date)) throw bad('bad_date');
      const ignore = url.searchParams.get('ignore'); // 改期時忽略自己的預約
      return json(res, 200, await availability(date, { ignoreBookingId: ignore && /^\d+$/.test(ignore) ? ignore : null }));
    }
    if (p === '/api/bookings' && req.method === 'GET') {
      const c = await me(); await reconcilePending(c.id).catch(e => console.warn('reconcile failed', e.message));
      const rows = (await db.q(`${BOOKING_SQL} where b.customer_id=$1 and b.status <> 'cancelled' order by b.starts_at`, [c.id])).rows.map(bookingOut);
      const now = new Date();
      return json(res, 200, { upcoming: rows.filter(b => at(b.date, b.end) > now && b.status === 'confirmed'), past: rows.filter(b => !(at(b.date, b.end) > now && b.status === 'confirmed')).reverse() });
    }
    if (p === '/api/bookings' && req.method === 'POST') {
      const c = await me(); const b = await readJson(req);
      if (!(c.name && digits(c.phone).length >= 8 && emailOk(c.email))) throw bad('profile_incomplete');
      if (!isDate(b.date) || !isTime(b.time)) throw bad('bad_slot');
      if (b.payment !== 'pack') throw new ApiError(501, 'payment_not_ready'); // Stripe 在第 3 階段
      if (b.healthNotes != null) await db.q('update customers set health_notes=$1 where id=$2', [String(b.healthNotes).slice(0, 2000), c.id]);
      const id = await createBooking({ customerId: c.id, minutes: Number(b.minutes), date: b.date, time: b.time, payment: 'pack', amount: 0, healthNotes: String(b.healthNotes || '').slice(0, 2000), source: 'online', actor: 'customer:' + c.id });
      return json(res, 201, { booking: bookingOut(await getBooking(id)), user: await meOut(c) });
    }
    let m;
    if (p === '/api/checkout' && req.method === 'POST') {
      const c = await me();
      return json(res, 201, await startCheckout(c, await readJson(req), origin(req)));
    }
    if ((m = /^\/api\/checkout\/(\d+)(\/cancel)?$/.exec(p))) {
      const c = await me();
      const find = async () => (await db.q(`select co.*, b.ref as booking_ref, p.ref as pack_ref from checkouts co left join bookings b on b.id=co.booking_id left join packs p on p.id=co.pack_id where co.id=$1 and co.customer_id=$2`, [m[1], c.id])).rows[0];
      let co = await find(); if (!co) throw new ApiError(404, 'not_found');
      if (!m[2] && ['pending', 'expired', 'failed'].includes(co.status)) { await reconcileCheckout(co).catch(e => console.warn('reconcile failed', e.message)); co = await find(); }
      if (m[2] && req.method === 'POST' && co.status === 'pending') {
        // 客人在付款頁按返回：放回時段，並令 Stripe 付款頁失效
        await db.q(`update checkouts set status='expired' where id=$1 and status='pending'`, [co.id]);
        if (co.stripe_session_id) await stripe.expireCheckoutSession(co.stripe_session_id).catch(e => console.warn('expire session failed', e.message));
        co = await find();
      }
      return json(res, 200, { checkout: checkoutOut(co), user: await meOut(c) });
    }
    if ((m = /^\/api\/bookings\/(\d+)\/(cancel|reschedule)$/.exec(p)) && req.method === 'POST') {
      const c = await me(); const b = await getBooking(m[1], c.id);
      if (m[2] === 'cancel') await cancelBooking(b, 'customer:' + c.id);
      else { const body = await readJson(req); if (!isDate(body.date) || !isTime(body.time)) throw bad('bad_slot'); await rescheduleBooking(b, body.date, body.time, 'customer:' + c.id); }
      return json(res, 200, { booking: bookingOut(await getBooking(b.id)) });
    }
    return false;
  }

  async function adminRoutes(req, res, url, p) {
    const me = await staffAuth.resolve(readSession(req)); if (!me) throw new ApiError(401, 'login_required');
    const actor = 'staff:' + me.u;
    const need = perm => { if (!staffAuth.can(me, perm)) throw new ApiError(403, 'forbidden'); };
    // 依功能分組的權限檢查
    if (/^\/admin\/api\/(settings|services)/.test(p) || (/^\/admin\/api\/rooms(\/\d+)?$/.test(p) && req.method !== 'GET')) need('pricing');
    else if (/^\/admin\/api\/(purchases|checkouts)/.test(p)) need('payments');
    else if (/^\/admin\/api\/reports/.test(p)) need('reports');
    else if (/^\/admin\/api\/staff(\/|$)/.test(p) && !/^\/admin\/api\/staff\/me/.test(p)) need('staff');
    else if (/^\/admin\/api\/mindbody/.test(p)) need('staff');
    else if (/^\/admin\/api\/therapists(\/\d+|$)/.test(p) && req.method !== 'GET') need('therapists');
    else if (/^\/admin\/api\/emails/.test(p)) need('notifications');
    let m;
    /* ---- Mindbody 匯入 ---- */
    if (p === '/admin/api/mindbody/status') {
      const runs = (await db.q(`select id, started_at, finished_at, dry_run, actor, status, summary, log from import_runs where source='mindbody' order by id desc limit 10`)).rows;
      return json(res, 200, { configured: mindbody.isConfigured(), siteId: process.env.MINDBODY_SITE_ID || '', running: IMPORT.running, runs: runs.map(r => ({ id: r.id, startedAt: r.started_at, finishedAt: r.finished_at, dryRun: r.dry_run, actor: r.actor, status: r.status, summary: r.summary, log: r.log })) });
    }
    if (p === '/admin/api/mindbody/test' && req.method === 'POST') {
      if (!mindbody.isConfigured()) throw bad('mindbody_not_configured');
      const mb = new mindbody.MindbodyClient(); const t0 = Date.now();
      try {
        const user = await mb.login();
        const cl = await mb.request('GET', '/client/clients', { query: { limit: 1, offset: 0 } });
        const total = cl.PaginationResponse ? cl.PaginationResponse.TotalResults : null;
        return json(res, 200, { ok: true, user: `${user && user.FirstName || ''} ${user && user.LastName || ''}`.trim(), clients: total, ms: Date.now() - t0 });
      } catch (e) { return json(res, 200, { ok: false, error: e.message, status: e.status || null }); }
    }
    if (p === '/admin/api/mindbody/import' && req.method === 'POST') {
      if (!mindbody.isConfigured()) throw bad('mindbody_not_configured');
      if (IMPORT.running) throw bad('import_running');
      const b = await readJson(req); const dryRun = !!b.dryRun, since = isDate(b.since) ? b.since : null;
      const run = (await db.q('insert into import_runs (source, dry_run, actor) values ($1,$2,$3) returning id', ['mindbody', dryRun, actor])).rows[0];
      IMPORT.running = run.id; let logText = '';
      const log = line => { logText += `[${hkTime(new Date())}] ${line}\n`; db.q('update import_runs set log=$1 where id=$2', [logText, run.id]).catch(() => {}); };
      const pickRoom = (s0, e0) => pickRoomFree(s0, e0);
      mindbody.runImport({ dryRun, since, log, pickRoom })
        .then(summary => db.q(`update import_runs set status='done', finished_at=now(), summary=$1 where id=$2`, [JSON.stringify(summary), run.id]))
        .catch(e => { log('失敗：' + e.message); return db.q(`update import_runs set status='failed', finished_at=now(), summary=$1 where id=$2`, [JSON.stringify({ error: e.message }), run.id]); })
        .finally(() => { IMPORT.running = null; });
      return json(res, 202, { id: run.id });
    }
    /* ---- 員工帳戶 ---- */
    if (p === '/admin/api/staff/me') {
      if (req.method === 'POST') { // 改自己密碼
        const b = await readJson(req); if (me.env) throw bad('env_account');
        const row = (await db.q('select password_hash from staff where id=$1', [me.id])).rows[0];
        if (!staffAuth.verifyPassword(b.current || '', row.password_hash)) throw bad('wrong_password');
        if (String(b.password || '').length < 8) throw bad('weak_password');
        await db.q('update staff set password_hash=$1 where id=$2', [staffAuth.hashPassword(b.password), me.id]); return json(res, 200, { ok: true });
      }
      return json(res, 200, { me: { id: me.id, u: me.u, name: me.name, role: me.role, env: !!me.env }, roles: staffAuth.ROLES, perms: staffAuth.PERMS });
    }
    if (p === '/admin/api/staff' && req.method === 'GET') {
      const rows = (await db.q('select id, username, name, role, active, created_at, last_login_at from staff order by active desc, id')).rows;
      return json(res, 200, { staff: rows.map(r => ({ id: r.id, username: r.username, name: r.name, role: r.role, active: r.active, createdAt: r.created_at, lastLoginAt: r.last_login_at })), envUsers: staffAuth.envUsers().map(x => x.user), roles: staffAuth.ROLES, perms: staffAuth.PERMS });
    }
    if (p === '/admin/api/staff' && req.method === 'POST') {
      const b = await readJson(req); const username = String(b.username || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{2,30}$/.test(username)) throw bad('bad_username');
      if (!staffAuth.ROLES[b.role]) throw bad('bad_role'); if (String(b.password || '').length < 8) throw bad('weak_password');
      if ((await db.q('select 1 from staff where username=$1', [username])).rowCount) throw bad('username_taken');
      const r = await db.q('insert into staff (username, name, role, password_hash) values ($1,$2,$3,$4) returning id', [username, String(b.name || '').trim().slice(0, 60), b.role, staffAuth.hashPassword(b.password)]);
      return json(res, 201, { id: r.rows[0].id });
    }
    if ((m = /^\/admin\/api\/staff\/(\d+)$/.exec(p)) && req.method === 'PATCH') {
      const b = await readJson(req), id = Number(m[1]);
      const row = (await db.q('select * from staff where id=$1', [id])).rows[0]; if (!row) throw new ApiError(404, 'not_found');
      if (b.role != null) { if (!staffAuth.ROLES[b.role]) throw bad('bad_role'); if (id === me.id && b.role !== 'owner') throw bad('self_demote'); }
      if (b.active === false) { if (id === me.id) throw bad('self_disable'); if (row.role === 'owner' && (await db.q(`select 1 from staff where role='owner' and active and id<>$1 limit 1`, [id])).rowCount === 0 && !staffAuth.envUsers().length) throw bad('last_owner'); }
      if (b.password != null && String(b.password).length < 8) throw bad('weak_password');
      await db.q('update staff set name=coalesce($1,name), role=coalesce($2,role), active=coalesce($3,active), password_hash=coalesce($4,password_hash) where id=$5', [b.name != null ? String(b.name).trim().slice(0, 60) : null, b.role ?? null, b.active ?? null, b.password != null ? staffAuth.hashPassword(b.password) : null, id]);
      return json(res, 200, { ok: true });
    }
    /* ---- 報表 ---- */
    if (p === '/admin/api/reports' && req.method === 'GET') {
      const from = url.searchParams.get('from'), to = url.searchParams.get('to'); if (!isDate(from) || !isDate(to) || to < from) throw bad('bad_date');
      const a = at(from, '00:00'), b2 = at(addDays(to, 1), '00:00');
      const q = (sql, params = []) => db.q(sql, [a, b2, ...params]);
      const [byDay, byMethod, byStatus, byService, byHour, byTherapist, customers, packs, liability] = await Promise.all([
        q(`with x as (select at, amount, channel from (
              select co.paid_at as at, co.amount, 'online' as channel from checkouts co where co.status in ('paid','refunded') and co.paid_at is not null
              union all select b.created_at, b.amount, 'store' from bookings b where b.payment not in ('online','pack','unpaid','') and b.status<>'cancelled'
              union all select p.purchased_at, p.price, 'store' from packs p where p.payment<>'online') y)
            select to_char((at at time zone 'Asia/Hong_Kong')::date, 'YYYY-MM-DD') as day, sum(amount)::int as total, sum(amount) filter (where channel='online')::int as online, count(*)::int as n from x where at >= $1 and at < $2 group by 1 order by 1`),
        q(`select method, sum(amount)::int as total, count(*)::int as n from (
              select 'online' as method, co.amount, co.paid_at as at from checkouts co where co.status='paid'
              union all select b.payment, b.amount, b.created_at from bookings b where b.payment not in ('online','pack','unpaid','') and b.status<>'cancelled'
              union all select p.payment, p.price, p.purchased_at from packs p where p.payment<>'online') x where at >= $1 and at < $2 group by 1 order by 2 desc`),
        q(`select status, count(*)::int as n from bookings where starts_at >= $1 and starts_at < $2 group by 1`),
        q(`select s.minutes, s.area, count(*)::int as n, count(*) filter (where b.status='completed')::int as done from bookings b join services s on s.id=b.service_id where b.starts_at >= $1 and b.starts_at < $2 and b.status<>'cancelled' group by 1,2 order by 1`),
        q(`select extract(hour from starts_at at time zone 'Asia/Hong_Kong')::int as hour, count(*)::int as n from bookings where starts_at >= $1 and starts_at < $2 and status<>'cancelled' group by 1 order by 1`),
        q(`select coalesce(t.name,'未編配') as therapist, count(*)::int as n, coalesce(sum(s.minutes),0)::int as minutes, count(*) filter (where b.status='completed')::int as done from bookings b join services s on s.id=b.service_id left join therapists t on t.id=b.therapist_id where b.starts_at >= $1 and b.starts_at < $2 and b.status<>'cancelled' group by 1 order by 2 desc`),
        q(`select count(*) filter (where created_at >= $1 and created_at < $2)::int as new_customers,
              (select count(distinct customer_id) from bookings where starts_at >= $1 and starts_at < $2 and status<>'cancelled')::int as active_customers,
              (select count(distinct b.customer_id) from bookings b where b.starts_at >= $1 and b.starts_at < $2 and b.status<>'cancelled' and exists (select 1 from bookings o where o.customer_id=b.customer_id and o.status='completed' and o.starts_at < $1))::int as returning_customers
            from customers`),
        q(`select count(*)::int as sold, coalesce(sum(price),0)::int as revenue, coalesce(sum(total),0)::int as credits from packs where purchased_at >= $1 and purchased_at < $2`),
        db.q(`select coalesce(sum(remaining),0)::int as credits, coalesce(sum(round(price::numeric * remaining / total)),0)::int as value from packs where remaining > 0 and (expires_at is null or expires_at > now())`),
      ]);
      return json(res, 200, { from, to, byDay: byDay.rows.map(r => ({ day: r.day, total: r.total, online: r.online || 0, n: r.n })), byMethod: byMethod.rows, byStatus: Object.fromEntries(byStatus.rows.map(r => [r.status, r.n])), byService: byService.rows, byHour: byHour.rows, byTherapist: byTherapist.rows, customers: customers.rows[0], packs: packs.rows[0], liability: liability.rows[0] });
    }
    if (p === '/admin/api/meta') return json(res, 200, { therapists: await therapists(), rooms: await rooms(), services: (await services()).map(svcOut), hours: await setting('hours'), policy: await setting('policy') });
    if (p === '/admin/api/rooms/free') {
      const date = url.searchParams.get('date'), time = url.searchParams.get('time'), minutes = Number(url.searchParams.get('minutes') || 30), ignore = url.searchParams.get('ignore') || null;
      if (!isDate(date) || !isTime(time)) throw bad('bad_slot');
      const start = at(date, time), end = new Date(start.getTime() + minutes * 6e4);
      return json(res, 200, { rooms: await freeRooms(start, end, { ignoreBookingId: ignore }) });
    }
    if (p === '/admin/api/rooms' && req.method === 'GET') return json(res, 200, { rooms: (await db.q('select id, name, active, sort from rooms order by sort, id')).rows });
    if (p === '/admin/api/rooms' && req.method === 'POST') {
      const b = await readJson(req); const name = String(b.name || '').trim().slice(0, 40); if (!name) throw bad('name_required');
      const r = await db.q('insert into rooms (name, sort) values ($1, (select coalesce(max(sort),0)+1 from rooms)) returning id', [name]); return json(res, 201, { id: r.rows[0].id });
    }
    if ((m = /^\/admin\/api\/rooms\/(\d+)$/.exec(p)) && req.method === 'PATCH') {
      const b = await readJson(req);
      if (b.name != null) await db.q('update rooms set name=$1 where id=$2', [String(b.name).trim().slice(0, 40), m[1]]);
      if (b.active != null) { if (!b.active && (await db.q('select 1 from rooms where active and id<>$1 limit 1', [m[1]])).rowCount === 0) throw bad('last_room'); await db.q('update rooms set active=$1 where id=$2', [!!b.active, m[1]]); }
      return json(res, 200, { ok: true });
    }
    if (p === '/admin/api/calendar') {
      const from = url.searchParams.get('from'); if (!isDate(from)) throw bad('bad_date');
      const days = Math.min(31, Math.max(1, Number(url.searchParams.get('days') || 7)));
      const rows = (await db.q(`${BOOKING_SQL} where b.starts_at >= $1 and b.starts_at < $2 and b.status <> 'cancelled' order by b.starts_at`, [at(from, '00:00'), at(addDays(from, days), '00:00')])).rows.map(bookingOut);
      return json(res, 200, { from, days, bookings: rows, today: hkDate(new Date()) });
    }
    if (p === '/admin/api/emails' && req.method === 'GET') {
      const cid = url.searchParams.get('customer'), kind = url.searchParams.get('kind') || '', status = url.searchParams.get('status') || '', q = String(url.searchParams.get('q') || '').trim();
      const rows = (await db.q(`select e.id, e.kind, e.to_email, e.subject, e.status, e.error, e.created_at, e.sent_at, b.ref as booking_ref, c.name as customer_name, c.id as customer_id from emails e left join bookings b on b.id=e.booking_id left join customers c on c.id=e.customer_id
          where ($1::bigint is null or e.customer_id=$1) and ($2 = '' or e.kind=$2) and ($3 = '' or e.status=$3) and ($4 = '' or c.name ilike '%'||$4||'%' or e.to_email ilike '%'||$4||'%' or e.subject ilike '%'||$4||'%') order by e.id desc limit 200`, [cid || null, kind, status, q])).rows;
      const sums = (await db.q(`select status, count(*)::int as n from emails where created_at > now() - interval '30 days' group by 1`)).rows;
      return json(res, 200, { emails: rows.map(e => ({ id: e.id, kind: e.kind, to: e.to_email, subject: e.subject, status: e.status, error: e.error, createdAt: e.created_at, sentAt: e.sent_at, bookingRef: e.booking_ref, customer: e.customer_name, customerId: e.customer_id })), configured: mail.isConfigured(), sums: Object.fromEntries(sums.map(r => [r.status, r.n])) });
    }
    if (p === '/admin/api/emails/test' && req.method === 'POST') {
      const b = await readJson(req); const to = String(b.to || '').trim(); if (!emailOk(to)) throw bad('bad_email');
      const location = await setting('location');
      const html = mail.layout({ origin: PUBLIC_ORIGIN, logoUrl: PUBLIC_ORIGIN + '/logo.png', location, glyph: 'check', title: '測試電郵', intro: '這是由 Within Senses 後台寄出的測試電郵。收到代表電郵設定正確。',
        rows: [['寄件者', mail.esc(process.env.MAIL_FROM || '')], ['寄出時間', mail.esc(hkDate(new Date()) + ' ' + hkTime(new Date()))], ['寄出者', mail.esc(me.name || me.u)]], note: '客人的確認、改期、取消及套票收據電郵都會以同一設定寄出。', buttons: [] });
      const r = await db.q('insert into emails (kind, to_email, subject, html) values ($1,$2,$3,$4) returning id', ['test', to, '測試電郵 · Within Senses', html]);
      const status = await deliverEmail(r.rows[0].id); const row = (await db.q('select error from emails where id=$1', [r.rows[0].id])).rows[0];
      return json(res, 200, { status, error: row.error, from: process.env.MAIL_FROM || '' });
    }
    if ((m = /^\/admin\/api\/emails\/(\d+)\/resend$/.exec(p)) && req.method === 'POST') {
      return json(res, 200, { status: await deliverEmail(m[1]) });
    }
    if ((m = /^\/admin\/api\/emails\/(\d+)\/preview$/.exec(p)) && req.method === 'GET') {
      const e = (await db.q('select html from emails where id=$1', [m[1]])).rows[0]; if (!e) throw new ApiError(404, 'not_found');
      return send(res, 200, e.html, 'text/html; charset=utf-8', { 'Cache-Control': 'no-store' });
    }
    if ((p === '/admin/api/purchases' || p === '/admin/api/purchases.csv') && req.method === 'GET') {
      const q = String(url.searchParams.get('q') || '').trim(), from = url.searchParams.get('from'), to = url.searchParams.get('to');
      if ((from && !isDate(from)) || (to && !isDate(to))) throw bad('bad_date');
      const fromTs = from ? at(from, '00:00') : null, toTs = to ? at(addDays(to, 1), '00:00') : null;
      const rows = (await db.q(`
        with x as (
          select co.created_at as at, 'online' as channel, co.kind, co.status, co.amount, co.price_kind, s.minutes, s.area, co.pack_total, co.starts_at, co.customer_id, co.id as checkout_id,
                 coalesce(b.ref, p.ref) as ref, 'online' as method, co.stripe_payment_intent as stripe
            from checkouts co join services s on s.id=co.service_id left join bookings b on b.id=co.booking_id left join packs p on p.id=co.pack_id
          union all
          select b.created_at, 'store', 'booking', case when b.status='cancelled' then 'cancelled' else 'paid' end, b.amount, '', s.minutes, s.area, null, b.starts_at, b.customer_id, null, b.ref, b.payment, null
            from bookings b join services s on s.id=b.service_id where b.payment not in ('online','pack','') 
          union all
          select p.purchased_at, 'store', 'pack', 'paid', p.price, 'pack', s.minutes, s.area, p.total, null, p.customer_id, null, p.ref, p.payment, null
            from packs p join services s on s.id=p.service_id where p.payment <> 'online'
        )
        select x.*, c.name as customer_name, c.phone as customer_phone, c.email as customer_email from x join customers c on c.id=x.customer_id
        where ($1::timestamptz is null or x.at >= $1) and ($2::timestamptz is null or x.at < $2)
          and ($3 = '' or c.name ilike '%'||$3||'%' or c.phone like '%'||$4||'%' or c.email ilike '%'||$3||'%' or x.ref = $3 or x.stripe = $3)
        order by x.at desc limit 2000`, [fromTs, toTs, q, digits(q) || q])).rows;
      const out = rows.map(r => ({ at: r.at, channel: r.channel, kind: r.kind, status: r.status, amount: r.amount, priceKind: r.price_kind, minutes: r.minutes, area: r.area, packTotal: r.pack_total, date: r.starts_at ? hkDate(r.starts_at) : null, time: r.starts_at ? hkTime(r.starts_at) : null,
        customerId: r.customer_id, customer: r.customer_name, phone: r.customer_phone, email: r.customer_email, ref: r.ref, method: r.method, stripe: r.stripe, checkoutId: r.checkout_id }));
      if (p.endsWith('.csv')) {
        const ST = { pending: '付款中', paid: '已付款', expired: '已過期', failed: '失敗', refunded: '已退款', cancelled: '已取消' }, ME = { online: '網上付款 (Stripe)', pack: '套票扣減', cash: '現金', card_in_store: '店內刷卡', payme: 'PayMe', fps: 'FPS', unpaid: '未付款', complimentary: 'Complimentary' };
        const cell = v => { const t = String(v ?? ''); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
        const head = ['日期', '時間', '客人', '電話', '電郵', '項目', '療程分鐘', '預約日期', '預約時間', '金額 (HKD)', '付款方式', '狀態', '編號', 'Stripe 付款編號'];
        const lines = out.map(r => [hkDate(r.at), hkTime(r.at), r.customer, r.phone, r.email, r.kind === 'pack' ? `${r.minutes} 分鐘 ${r.packTotal} 次套票` : `${r.minutes} 分鐘 ${r.area}` + (r.priceKind === 'first' ? '（首次體驗價）' : ''), r.minutes, r.date || '', r.time || '', r.amount, ME[r.method] || r.method, ST[r.status] || r.status, r.ref || '', r.stripe || ''].map(cell).join(','));
        const csv = '\ufeff' + [head.join(','), ...lines].join('\r\n');
        return send(res, 200, csv, 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename="senses-purchases-${from || 'all'}-${to || 'all'}.csv"`, 'Cache-Control': 'no-store' });
      }
      return json(res, 200, { purchases: out, paymentsOpen: stripe.isOpen(), testMode: stripe.isTestMode() });
    }
    /* ---- 價目及服務、營業設定 ---- */
    if (p === '/admin/api/settings' && req.method === 'GET') {
      const svc = (await db.q('select * from services order by sort, minutes')).rows;
      return json(res, 200, { services: svc.map(x => ({ id: x.id, minutes: x.minutes, area: x.area, first: x.price_first, single: x.price_single, pack5: x.price_pack5, pack10: x.price_pack10, active: x.active })), hours: await setting('hours'), policy: await setting('policy'), location: await setting('location') });
    }
    if (p === '/admin/api/settings' && req.method === 'PATCH') {
      const b = await readJson(req);
      if (b.hours) {
        const h = { ...(await setting('hours')), ...b.hours };
        if (!isTime(h.open) || !isTime(h.close) || tToM(h.close) <= tToM(h.open)) throw bad('bad_hours');
        h.step = Number(h.step); h.advanceDays = Number(h.advanceDays);
        if (![15, 30, 60].includes(h.step) || !(h.advanceDays >= 1 && h.advanceDays <= 90)) throw bad('bad_hours');
        await db.q(`insert into settings (key, value) values ('hours', $1) on conflict (key) do update set value=$1`, [JSON.stringify(h)]);
      }
      if (b.policy) {
        const pol = { ...(await setting('policy')), ...b.policy }; pol.cancelHours = Number(pol.cancelHours);
        if (!(pol.cancelHours >= 0 && pol.cancelHours <= 168)) throw bad('bad_policy');
        await db.q(`insert into settings (key, value) values ('policy', $1) on conflict (key) do update set value=$1`, [JSON.stringify(pol)]);
      }
      if (b.location) {
        const loc = { ...(await setting('location')) }; for (const k of ['name', 'address', 'whatsapp']) if (b.location[k] != null) loc[k] = String(b.location[k]).trim().slice(0, 200);
        await db.q(`insert into settings (key, value) values ('location', $1) on conflict (key) do update set value=$1`, [JSON.stringify(loc)]);
      }
      return json(res, 200, { hours: await setting('hours'), policy: await setting('policy'), location: await setting('location') });
    }
    if ((m = /^\/admin\/api\/services\/(\d+)$/.exec(p)) && req.method === 'PATCH') {
      const b = await readJson(req), cur = (await db.q('select * from services where id=$1', [m[1]])).rows[0]; if (!cur) throw new ApiError(404, 'not_found');
      const num = (v, old) => v === undefined ? old : v === null || v === '' ? null : Number(v);
      const next = { area: b.area != null ? String(b.area).trim().slice(0, 40) : cur.area, price_first: num(b.first, cur.price_first), price_single: num(b.single, cur.price_single), price_pack5: num(b.pack5, cur.price_pack5), price_pack10: num(b.pack10, cur.price_pack10), active: b.active != null ? !!b.active : cur.active };
      for (const k of ['price_first', 'price_single', 'price_pack5', 'price_pack10']) if (next[k] != null && !(Number.isInteger(next[k]) && next[k] >= 0 && next[k] <= 100000)) throw bad('bad_price');
      if (next.price_single == null) throw bad('bad_price');
      // 規格：5 次套票折扣不可多於單次價 15%，10 次不可多於 25%
      if (next.price_pack5 != null && next.price_pack5 < next.price_single * 5 * 0.85 - 0.5) throw new ApiError(400, 'pack5_discount', { max: Math.round(next.price_single * 5 * 0.15) });
      if (next.price_pack10 != null && next.price_pack10 < next.price_single * 10 * 0.75 - 0.5) throw new ApiError(400, 'pack10_discount', { max: Math.round(next.price_single * 10 * 0.25) });
      if (!next.active && cur.active && (await db.q('select 1 from services where active and id<>$1 limit 1', [cur.id])).rowCount === 0) throw bad('last_service');
      await db.q('update services set area=$1, price_first=$2, price_single=$3, price_pack5=$4, price_pack10=$5, active=$6 where id=$7', [next.area, next.price_first, next.price_single, next.price_pack5, next.price_pack10, next.active, cur.id]);
      return json(res, 200, { ok: true });
    }
    /* ---- 套票總覽 ---- */
    if (p === '/admin/api/packs' && req.method === 'GET') {
      const q = String(url.searchParams.get('q') || '').trim(), f = url.searchParams.get('filter') || 'active';
      const rows = (await db.q(`select p.*, s.minutes, s.area, c.name as customer_name, c.phone as customer_phone,
          (select max(b.starts_at) from bookings b where b.pack_id=p.id and b.status<>'cancelled') as last_used
        from packs p join services s on s.id=p.service_id join customers c on c.id=p.customer_id
        where ($1 = '' or c.name ilike '%'||$1||'%' or c.phone like '%'||$2||'%' or p.ref = $1)
          and case $3 when 'active' then p.remaining > 0 and (p.expires_at is null or p.expires_at > now())
                      when 'expiring' then p.remaining > 0 and p.expires_at is not null and p.expires_at > now() and p.expires_at < now() + interval '30 days'
                      when 'expired' then p.remaining > 0 and p.expires_at is not null and p.expires_at <= now()
                      when 'used' then p.remaining = 0 else true end
        order by case $3 when 'expiring' then p.expires_at end asc, p.purchased_at desc limit 500`, [q, digits(q) || q, f])).rows;
      const sums = (await db.q(`select count(*) filter (where remaining > 0 and (expires_at is null or expires_at > now()))::int as active, count(*) filter (where remaining > 0 and expires_at is not null and expires_at > now() and expires_at < now() + interval '30 days')::int as expiring, count(*) filter (where remaining > 0 and expires_at is not null and expires_at <= now())::int as expired, coalesce(sum(remaining) filter (where expires_at is null or expires_at > now()),0)::int as credits from packs`)).rows[0];
      return json(res, 200, { packs: rows.map(x => ({ id: x.id, ref: x.ref, customerId: x.customer_id, customer: x.customer_name, phone: x.customer_phone, minutes: x.minutes, area: x.area, total: x.total, remaining: x.remaining, price: x.price, payment: x.payment, purchasedAt: x.purchased_at, expiresAt: x.expires_at, lastUsed: x.last_used, note: x.note })), sums });
    }
    if ((m = /^\/admin\/api\/packs\/(\d+)$/.exec(p)) && req.method === 'PATCH') {
      const b = await readJson(req);
      if (b.expiresAt !== undefined) { if (b.expiresAt && !isDate(b.expiresAt)) throw bad('bad_date'); await db.q('update packs set expires_at=$1 where id=$2', [b.expiresAt ? at(addDays(b.expiresAt, 1), '00:00') : null, m[1]]); }
      if (b.note !== undefined) await db.q('update packs set note=$1 where id=$2', [String(b.note).slice(0, 500), m[1]]);
      return json(res, 200, { ok: true });
    }
    if (p === '/admin/api/checkouts' && req.method === 'GET') {
      const q = String(url.searchParams.get('q') || '').trim();
      const rows = (await db.q(`${CHECKOUT_SQL} where ($1 = '' or c.name ilike '%'||$1||'%' or c.phone like '%'||$2||'%' or c.email ilike '%'||$1||'%' or co.stripe_session_id = $1 or co.stripe_payment_intent = $1) order by co.id desc limit 200`, [q, digits(q) || q])).rows;
      return json(res, 200, { checkouts: rows.map(checkoutRowOut), paymentsOpen: stripe.isOpen(), testMode: stripe.isTestMode() });
    }
    if ((m = /^\/admin\/api\/checkouts\/(\d+)\/reconcile$/.exec(p)) && req.method === 'POST') {
      const co = (await db.q('select * from checkouts where id=$1', [m[1]])).rows[0]; if (!co) throw new ApiError(404, 'not_found');
      const status = await reconcileCheckout(co);
      const row = (await db.q(`${CHECKOUT_SQL} where co.id=$1`, [m[1]])).rows[0];
      return json(res, 200, { status, checkout: checkoutRowOut(row) });
    }
    if (p === '/admin/api/checkouts/reconcile' && req.method === 'POST') {
      return json(res, 200, { checked: await reconcilePending() });
    }
    if (p === '/admin/api/therapists/available') {
      const date = url.searchParams.get('date'), time = url.searchParams.get('time'), minutes = Number(url.searchParams.get('minutes') || 30);
      if (!isDate(date) || !isTime(time)) throw bad('bad_slot');
      return json(res, 200, { ids: await availableTherapists(date, time, minutes) });
    }
    if (p === '/admin/api/therapists' && req.method === 'GET') {
      const ts = (await db.q('select id, name, active, sort from therapists order by sort, id')).rows;
      const hrs = (await db.q('select * from therapist_hours')).rows;
      const offs = (await db.q('select * from therapist_time_off where ends_at > now() - interval \'1 day\' order by starts_at')).rows;
      return json(res, 200, { therapists: ts.map(t => ({ id: t.id, name: t.name, active: t.active,
        hours: Array.from({ length: 7 }, (_, d) => { const h = hrs.find(x => x.therapist_id === t.id && x.dow === d); return h ? { start: String(h.start_time).slice(0, 5), end: String(h.end_time).slice(0, 5) } : null; }),
        timeOff: offs.filter(o => o.therapist_id === t.id).map(o => ({ id: o.id, start: hkDate(o.starts_at), startTime: hkTime(o.starts_at), end: hkDate(new Date(o.ends_at - 1)), endTime: hkTime(o.ends_at), wholeDays: hkTime(o.starts_at) === '00:00' && hkTime(o.ends_at) === '00:00', note: o.note })) })) });
    }
    if (p === '/admin/api/therapists' && req.method === 'POST') {
      const b = await readJson(req); const name = String(b.name || '').trim().slice(0, 60); if (!name) throw bad('name_required');
      const hours = await setting('hours');
      const r = await db.q('insert into therapists (name, sort) values ($1, (select coalesce(max(sort),0)+1 from therapists)) returning id', [name]);
      for (let d = 0; d < 7; d++) await db.q('insert into therapist_hours (therapist_id, dow, start_time, end_time) values ($1,$2,$3,$4)', [r.rows[0].id, d, hours.open, hours.close]);
      return json(res, 201, { id: r.rows[0].id });
    }
    if ((m = /^\/admin\/api\/therapists\/(\d+)$/.exec(p)) && req.method === 'PATCH') {
      const b = await readJson(req);
      if (b.name != null) await db.q('update therapists set name=$1 where id=$2', [String(b.name).trim().slice(0, 60), m[1]]);
      if (b.active != null) await db.q('update therapists set active=$1 where id=$2', [!!b.active, m[1]]);
      if (Array.isArray(b.hours)) {
        await db.tx(async c => {
          await c.query('delete from therapist_hours where therapist_id=$1', [m[1]]);
          for (let d = 0; d < 7; d++) { const h = b.hours[d]; if (!h || !isTime(h.start) || !isTime(h.end) || tToM(h.end) <= tToM(h.start)) continue; await c.query('insert into therapist_hours (therapist_id, dow, start_time, end_time) values ($1,$2,$3,$4)', [m[1], d, h.start, h.end]); }
        });
      }
      return json(res, 200, { ok: true });
    }
    if ((m = /^\/admin\/api\/therapists\/(\d+)\/days$/.exec(p)) && req.method === 'GET') {
      const from = url.searchParams.get('from'), to = url.searchParams.get('to'); if (!isDate(from) || !isDate(to) || to < from) throw bad('bad_date');
      const weekly = (await db.q('select dow, start_time, end_time from therapist_hours where therapist_id=$1', [m[1]])).rows;
      const daily = (await db.q('select day::text as day, start_time, end_time from therapist_days where therapist_id=$1 and day between $2 and $3', [m[1], from, to])).rows;
      const offs = (await db.q('select starts_at, ends_at from therapist_time_off where therapist_id=$1 and starts_at < $3 and ends_at > $2', [m[1], at(from, '00:00'), at(addDays(to, 1), '00:00')])).rows;
      const days = []; const t5 = v => v ? String(v).slice(0, 5) : null;
      for (let d = from; d <= to; d = addDays(d, 1)) {
        const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Hong_Kong', weekday: 'short' }).format(at(d, '12:00')));
        const o = daily.find(x => x.day === d), w = weekly.find(x => x.dow === dow);
        const s0 = at(d, '00:00'), e0 = at(addDays(d, 1), '00:00');
        const wholeOff = offs.some(x => x.starts_at <= s0 && x.ends_at >= e0);
        days.push({ day: d, start: o ? t5(o.start_time) : w ? t5(w.start_time) : null, end: o ? t5(o.end_time) : w ? t5(w.end_time) : null, override: !!o, timeOff: wholeOff });
      }
      return json(res, 200, { days });
    }
    if ((m = /^\/admin\/api\/therapists\/(\d+)\/days$/.exec(p)) && req.method === 'PUT') {
      const b = await readJson(req); const days = Array.isArray(b.days) ? b.days.filter(isDate) : []; if (!days.length || days.length > 62) throw bad('bad_date');
      await db.tx(async c => {
        for (const d of days) {
          if (b.reset) await c.query('delete from therapist_days where therapist_id=$1 and day=$2', [m[1], d]);
          else if (b.off) await c.query('insert into therapist_days (therapist_id, day, start_time, end_time) values ($1,$2,null,null) on conflict (therapist_id, day) do update set start_time=null, end_time=null', [m[1], d]);
          else { if (!isTime(b.start) || !isTime(b.end) || tToM(b.end) <= tToM(b.start)) throw bad('bad_hours'); await c.query('insert into therapist_days (therapist_id, day, start_time, end_time) values ($1,$2,$3,$4) on conflict (therapist_id, day) do update set start_time=$3, end_time=$4', [m[1], d, b.start, b.end]); }
        }
      });
      return json(res, 200, { ok: true, count: days.length });
    }
    if ((m = /^\/admin\/api\/therapists\/(\d+)\/time-off$/.exec(p)) && req.method === 'POST') {
      const b = await readJson(req);
      if (!isDate(b.start) || !isDate(b.end) || b.end < b.start) throw bad('bad_date');
      const s0 = at(b.start, isTime(b.startTime) ? b.startTime : '00:00'), e0 = isTime(b.endTime) ? at(b.end, b.endTime) : at(addDays(b.end, 1), '00:00');
      if (e0 <= s0) throw bad('bad_date');
      await db.q('insert into therapist_time_off (therapist_id, starts_at, ends_at, note) values ($1,$2,$3,$4)', [m[1], s0, e0, String(b.note || '').slice(0, 200)]);
      return json(res, 201, { ok: true });
    }
    if ((m = /^\/admin\/api\/therapists\/(\d+)\/time-off\/(\d+)$/.exec(p)) && req.method === 'DELETE') {
      await db.q('delete from therapist_time_off where id=$1 and therapist_id=$2', [m[2], m[1]]); return json(res, 200, { ok: true });
    }
    if (p === '/admin/api/availability') { const date = url.searchParams.get('date'); if (!isDate(date)) throw bad('bad_date'); return json(res, 200, await availability(date, { ignoreBookingId: url.searchParams.get('ignore') || null })); }
    if (p === '/admin/api/bookings' && req.method === 'POST') {
      const b = await readJson(req);
      let customerId = b.customerId ? Number(b.customerId) : null;
      if (!customerId) {
        const nc = b.customer || {}; const name = String(nc.name || '').trim().slice(0, 80), phone = String(nc.phone || '').trim().slice(0, 30), email = String(nc.email || '').trim().slice(0, 120);
        if (!name || digits(phone).length < 8) throw bad('customer_required');
        const existing = (await db.q(`select id from customers where right(regexp_replace(phone,'\\D','','g'), 8) = right($1, 8) limit 1`, [digits(phone)])).rows[0];
        customerId = existing ? existing.id : (await db.q('insert into customers (name, phone, email) values ($1,$2,$3) returning id', [name, phone, email])).rows[0].id;
      }
      if (!isDate(b.date) || !isTime(b.time)) throw bad('bad_slot');
      const payment = String(b.payment || 'unpaid'), amount = payment === 'pack' || payment === 'complimentary' ? 0 : Math.max(0, Number(b.amount) || 0);
      const id = await createBooking({ customerId, minutes: Number(b.minutes), date: b.date, time: b.time, payment, amount, therapistId: b.therapistId ? Number(b.therapistId) : null, roomId: b.roomId ? Number(b.roomId) : null, healthNotes: String(b.healthNotes || '').slice(0, 2000), source: 'staff', actor });
      return json(res, 201, { booking: bookingOut(await getBooking(id)) });
    }
    if ((m = /^\/admin\/api\/bookings\/(\d+)\/confirmation$/.exec(p)) && req.method === 'POST') {
      const b = await getBooking(m[1]), body = await readJson(req);
      if (body.channel === 'email') {
        const customer = await customerById(b.customer_id); if (!emailOk(customer.email)) throw bad('no_email');
        const id = await notify('confirmed', { customer, booking: b }); if (!id) throw new ApiError(500, 'email_failed');
        const st = (await db.q('select status, error from emails where id=$1', [id])).rows[0];
        await db.q('insert into booking_events (booking_id, kind, actor, detail) values ($1,$2,$3,$4)', [b.id, 'email_confirmation', actor, { emailId: id, status: st.status }]);
        return json(res, 200, { status: st.status, error: st.error, booking: bookingOut(await getBooking(b.id)) });
      }
      if (body.channel === 'whatsapp') {
        await db.q('insert into booking_events (booking_id, kind, actor) values ($1,$2,$3)', [b.id, 'whatsapp_confirmation', actor]);
        return json(res, 200, { ok: true, booking: bookingOut(await getBooking(b.id)) });
      }
      throw bad('bad_channel');
    }
    if ((m = /^\/admin\/api\/bookings\/(\d+)$/.exec(p)) && req.method === 'PATCH') {
      const b = await getBooking(m[1]); const body = await readJson(req);
      if ('therapistId' in body) {
        if (body.therapistId && !body.force) { const ok = await availableTherapists(hkDate(b.starts_at), hkTime(b.starts_at), b.minutes); if (!ok.includes(Number(body.therapistId))) throw bad('therapist_unavailable'); }
        await db.q('update bookings set therapist_id=$1 where id=$2', [body.therapistId ? Number(body.therapistId) : null, b.id]); await db.q('insert into booking_events (booking_id, kind, actor, detail) values ($1,$2,$3,$4)', [b.id, 'assigned', actor, { therapistId: body.therapistId || null }]); }
      let moved = null;
      if ((body.date && body.time) || body.minutes || body.roomId) moved = await moveBooking(b, { date: body.date, time: body.time, minutes: body.minutes, roomId: body.roomId }, actor, { staff: true });
      if (body.status === 'cancelled') await cancelBooking(b, actor, { staff: true });
      else if (body.status === 'completed' || body.status === 'no_show') { if (b.status !== 'confirmed') throw bad('not_confirmed'); await db.q('update bookings set status=$1 where id=$2', [body.status, b.id]); await db.q('insert into booking_events (booking_id, kind, actor) values ($1,$2,$3)', [b.id, body.status, actor]); }
      if ('payment' in body || 'amount' in body) {
        const pm = body.payment ?? null; if (pm != null && !['cash', 'card_in_store', 'payme', 'fps', 'online', 'complimentary', 'unpaid', 'pack'].includes(pm)) throw bad('bad_payment');
        if (pm === 'pack' && b.payment !== 'pack') throw bad('use_pack_booking');
        const amt = pm === 'complimentary' || pm === 'pack' ? 0 : body.amount != null ? Math.max(0, Number(body.amount) || 0) : null;
        await db.q('update bookings set payment=coalesce($1,payment), amount=coalesce($2,amount) where id=$3', [pm, amt, b.id]);
        await db.q('insert into booking_events (booking_id, kind, actor, detail) values ($1,$2,$3,$4)', [b.id, 'payment_changed', actor, { from: { payment: b.payment, amount: b.amount }, to: { payment: pm || b.payment, amount: amt ?? b.amount } }]);
      }
      return json(res, 200, { booking: bookingOut(await getBooking(b.id)), therapistDropped: !!(moved && moved.therapistDropped) });
    }
    if (p === '/admin/api/customers' && req.method === 'POST') {
      const b = await readJson(req);
      const name = String(b.name || '').trim().slice(0, 80), phone = String(b.phone || '').trim().slice(0, 30), email = String(b.email || '').trim().slice(0, 120);
      if (!name || digits(phone).length < 8) throw bad('customer_required');
      if (email && !emailOk(email)) throw bad('bad_email');
      const dup = (await db.q(`select id, name, phone from customers where right(regexp_replace(phone,'\\D','','g'), 8) = right($1, 8) limit 1`, [digits(phone)])).rows[0];
      if (dup && !b.force) throw new ApiError(409, 'customer_exists', { id: dup.id, name: dup.name, phone: dup.phone });
      const r = await db.q('insert into customers (name, phone, email, health_notes, internal_notes) values ($1,$2,$3,$4,$5) returning id', [name, phone, email, String(b.healthNotes || '').slice(0, 2000), String(b.internalNotes || '').slice(0, 2000)]);
      return json(res, 201, { id: r.rows[0].id });
    }
    if (p === '/admin/api/customers' && req.method === 'GET') {
      const qs = String(url.searchParams.get('q') || '').trim();
      const rows = (await db.q(`select c.id, c.name, c.phone, c.email, c.created_at,
          (select count(*) from bookings b where b.customer_id=c.id and b.status='completed') as visits,
          (select count(*) from bookings b where b.customer_id=c.id and b.status='confirmed' and b.starts_at > now()) as upcoming,
          (select coalesce(sum(remaining),0) from packs p where p.customer_id=c.id) as credits,
          (select array_agg(distinct m) from (select b.payment as m from bookings b where b.customer_id=c.id and b.status<>'cancelled' and b.payment<>'' union select p.payment from packs p where p.customer_id=c.id) x where m is not null) as methods,
          (select max(starts_at) from bookings b where b.customer_id=c.id and b.status<>'cancelled') as last_at,
          (select min(starts_at) from bookings b where b.customer_id=c.id and b.status='confirmed' and b.starts_at > now()) as next_at
        from customers c where $1 = '' or c.name ilike '%'||$1||'%' or regexp_replace(c.phone,'\\D','','g') like '%'||regexp_replace($1,'\\D','','g')||'%' or c.email ilike '%'||$1||'%'
        order by greatest(coalesce((select max(starts_at) from bookings b where b.customer_id=c.id), c.created_at), c.created_at) desc limit 200`, [qs])).rows;
      return json(res, 200, { customers: rows.map(r => ({ id: r.id, name: r.name, phone: r.phone, email: r.email, visits: Number(r.visits), upcoming: Number(r.upcoming), credits: Number(r.credits), methods: r.methods || [], lastAt: r.last_at, nextAt: r.next_at, createdAt: r.created_at })) });
    }
    if ((m = /^\/admin\/api\/customers\/(\d+)$/.exec(p))) {
      const c = (await db.q('select * from customers where id=$1', [m[1]])).rows[0]; if (!c) throw new ApiError(404, 'not_found');
      if (req.method === 'PATCH') {
        const b = await readJson(req);
        const r = await db.q('update customers set name=coalesce($1,name), phone=coalesce($2,phone), email=coalesce($3,email), internal_notes=coalesce($4,internal_notes), health_notes=coalesce($5,health_notes) where id=$6 returning *',
          [b.name != null ? String(b.name).trim().slice(0, 80) : null, b.phone != null ? String(b.phone).trim().slice(0, 30) : null, b.email != null ? String(b.email).trim().slice(0, 120) : null, b.internalNotes != null ? String(b.internalNotes).slice(0, 5000) : null, b.healthNotes != null ? String(b.healthNotes).slice(0, 2000) : null, c.id]);
        Object.assign(c, r.rows[0]);
      }
      const bookings = (await db.q(`${BOOKING_SQL} where b.customer_id=$1 order by b.starts_at desc`, [c.id])).rows.map(bookingOut);
      const packs = await packsOf(c.id);
      const ledger = (await db.q(`select l.*, p.ref as pack_ref, b.ref as booking_ref from pack_ledger l join packs p on p.id=l.pack_id left join bookings b on b.id=l.booking_id where p.customer_id=$1 order by l.created_at desc`, [c.id])).rows;
      return json(res, 200, { customer: { id: c.id, name: c.name, phone: c.phone, email: c.email, healthNotes: c.health_notes, internalNotes: c.internal_notes, google: !!c.google_sub, createdAt: c.created_at }, bookings, packs, ledger });
    }
    if ((m = /^\/admin\/api\/customers\/(\d+)\/packs$/.exec(p)) && req.method === 'POST') {
      const b = await readJson(req); const total = Number(b.total);
      const svc = (await db.q('select * from services where minutes=$1', [Number(b.minutes)])).rows[0];
      if (!svc || ![5, 10].includes(total)) throw bad('bad_pack');
      const price = String(b.payment) === 'complimentary' ? 0 : b.price != null ? Number(b.price) : (total === 5 ? svc.price_pack5 : svc.price_pack10);
      const r = await db.q(`insert into packs (customer_id, service_id, total, remaining, price, payment, note, expires_at) values ($1,$2,$3,$3,$4,$5,$6,${packExpirySql('$7::int')}) returning id`, [m[1], svc.id, total, price || 0, String(b.payment || ''), String(b.note || '').slice(0, 500), PACK_MONTHS[total]]);
      await db.q('insert into pack_ledger (pack_id, delta, note, actor) values ($1,$2,$3,$4)', [r.rows[0].id, total, '購買套票', actor]);
      return json(res, 201, { packs: await packsOf(m[1]) });
    }
    if ((m = /^\/admin\/api\/packs\/(\d+)\/adjust$/.exec(p)) && req.method === 'POST') {
      const b = await readJson(req); const delta = Math.trunc(Number(b.delta));
      if (!delta || Math.abs(delta) > 20) throw bad('bad_delta');
      const r = await db.q('update packs set remaining = greatest(0, remaining + $1) where id=$2 returning customer_id', [delta, m[1]]);
      if (!r.rows[0]) throw new ApiError(404, 'not_found');
      await db.q('insert into pack_ledger (pack_id, delta, note, actor) values ($1,$2,$3,$4)', [m[1], delta, String(b.note || '手動調整').slice(0, 300), actor]);
      return json(res, 200, { packs: await packsOf(r.rows[0].customer_id) });
    }
    return false;
  }

  return async function handle(req, res, url) {
    const p = url.pathname;
    const isCustomer = p === '/api' || p.startsWith('/api/'), isAdmin = p.startsWith('/admin/api/');
    if (!isCustomer && !isAdmin) return false;
    if (!db.isReady()) { json(res, 503, { error: 'db_not_ready', detail: db.lastError() }); return true; }
    if (p === '/api/stripe/webhook') {
      if (req.method !== 'POST') { json(res, 405, { error: 'method_not_allowed' }); return true; }
      const raw = await readRaw(req);
      const event = stripe.verifyWebhook(raw, req.headers['stripe-signature']);
      if (!event) { json(res, 400, { error: 'bad_signature' }); return true; }
      // 處理失敗回 500，Stripe 會自動重試
      try { json(res, await handleStripeEvent(event), { received: true }); }
      catch (e) { console.error('stripe webhook error', event.type, e); json(res, 500, { error: 'server_error' }); }
      return true;
    }
    try {
      const handled = isAdmin ? await adminRoutes(req, res, url, p) : await customerRoutes(req, res, url, p);
      if (handled === false) json(res, 404, { error: 'not_found' });
    } catch (e) {
      if (e instanceof ApiError) json(res, e.status, { error: e.code, detail: e.detail });
      else { console.error('api error', p, e); json(res, 500, { error: 'server_error' }); }
    }
    return true;
  };
}

module.exports = { createApi, upsertGoogleCustomer, reconcilePending, setPublicOrigin, hkDate, hkTime };
