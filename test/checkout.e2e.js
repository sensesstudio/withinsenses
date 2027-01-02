// 端到端測試：真 Postgres + 假 Stripe 伺服器。執行：DATABASE_URL=postgres://... node test/checkout.e2e.js
// 會清空該資料庫的 public schema，切勿指向正式資料庫。
const http = require('node:http');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { Client } = require('pg');

const DB = process.env.DATABASE_URL;
if (!DB || !/localhost|127\.0\.0\.1|host=\/|%2F/.test(DB)) { console.error('refusing: DATABASE_URL must be a local test database'); process.exit(2); }
const SECRET = 'test-session-secret', WH = 'whsec_test', APP = 4020, FAKE = 4010;
const calls = [];
let n = 0;
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const params = Object.fromEntries(new URLSearchParams(b));
    calls.push({ path: req.url, params, auth: req.headers.authorization });
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/v1/checkout/sessions') { n++; return res.end(JSON.stringify({ id: 'cs_test_' + n, url: 'https://stripe.test/pay/cs_test_' + n })); }
    res.end(JSON.stringify({ id: 'ok' }));
  });
});
const sign = s => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
const cookieFor = cid => { const body = Buffer.from(JSON.stringify({ d: { cid, provider: 'google', id: 'g:' + cid }, e: Date.now() + 864e5 })).toString('base64url'); return 'ws_user=' + body + '.' + sign(body); };
async function call(path, { method = 'GET', body, cid } = {}) {
  const r = await fetch(`http://127.0.0.1:${APP}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(cid ? { Cookie: cookieFor(cid) } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}
async function webhook(type, object, { secret = WH } = {}) {
  const raw = JSON.stringify({ id: 'evt_' + Math.random(), type, data: { object } }), t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex');
  const r = await fetch(`http://127.0.0.1:${APP}/api/stripe/webhook`, { method: 'POST', headers: { 'Stripe-Signature': `t=${t},v1=${sig}` }, body: raw });
  return r.status;
}
const paid = (session, pi) => webhook('checkout.session.completed', { id: session, payment_status: 'paid', payment_intent: pi });
const hkDay = off => new Date(Date.now() + 8 * 36e5 + off * 864e5).toISOString().slice(0, 10);

(async () => {
  const pg = new Client({ connectionString: DB }); await pg.connect();
  await pg.query('drop schema public cascade; create schema public');
  await new Promise(r => fake.listen(FAKE, r));
  const app = spawn('node', ['server.js'], { env: { ...process.env, PORT: APP, DATABASE_URL: DB, SESSION_SECRET: SECRET, BOOKING_OPEN: 'true', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: WH, STRIPE_API_URL: `http://127.0.0.1:${FAKE}` }, stdio: ['ignore', 'inherit', 'inherit'] });
  let failed = 0;
  try {
    for (let i = 0; i < 50; i++) { try { if ((await call('/api/config')).status === 200) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
    // 這套測試以「只有一個資源」為前提：其餘房間停用
    await pg.query('update rooms set active=false where sort > 1');
    const mk = async name => (await pg.query(`insert into customers (name, phone, email) values ($1,'91234567',$2) returning id`, [name, name + '@example.com'])).rows[0].id;
    const A = await mk('a'), B = await mk('b');
    const day = hkDay(3), slotOf = async t => (await call('/api/availability?date=' + day)).json.slots.find(s => s.time === t);
    const tests = [];
    const t = (name, fn) => tests.push([name, fn]);

    t('config reports payments open in test mode', async () => { const c = (await call('/api/config')).json; assert.equal(c.payments, true); assert.equal(c.paymentsTest, true); });
    t('webhook with wrong signature is rejected', async () => { assert.equal(await webhook('checkout.session.completed', { id: 'x', payment_status: 'paid' }, { secret: 'wrong' }), 400); });
    t('checkout needs login and accepted terms', async () => {
      assert.equal((await call('/api/checkout', { method: 'POST', body: { kind: 'booking', date: day, time: '12:00', minutes: 30, termsAccepted: true } })).status, 401);
      assert.equal((await call('/api/checkout', { method: 'POST', cid: A, body: { kind: 'booking', date: day, time: '12:00', minutes: 30 } })).json.error, 'terms_required');
    });
    let first;
    t('booking checkout holds the slot, charges first-time price, creates no booking yet', async () => {
      assert.ok((await slotOf('12:00')).max >= 30);
      first = await call('/api/checkout', { method: 'POST', cid: A, body: { kind: 'booking', date: day, time: '12:00', minutes: 30, termsAccepted: true } });
      assert.equal(first.status, 201); assert.equal(first.json.amount, 250); assert.match(first.json.url, /^https:\/\/stripe\.test/);
      const sent = calls.at(-1); assert.equal(sent.auth, 'Bearer sk_test_x'); assert.equal(sent.params['line_items[0][price_data][unit_amount]'], '25000'); assert.equal(sent.params['line_items[0][price_data][currency]'], 'hkd');
      assert.ok(!((await slotOf('12:00')).max >= 30), 'slot should be held');
      assert.equal((await pg.query('select count(*)::int n from bookings')).rows[0].n, 0);
    });
    t('another customer cannot take a held slot', async () => {
      const r = await call('/api/checkout', { method: 'POST', cid: B, body: { kind: 'booking', date: day, time: '12:00', minutes: 30, termsAccepted: true } });
      assert.equal(r.status, 409); assert.equal(r.json.error, 'slot_taken');
    });
    t('payment success confirms the booking; a repeated notification does not duplicate it', async () => {
      assert.equal(await paid('cs_test_1', 'pi_1'), 200); assert.equal(await paid('cs_test_1', 'pi_1'), 200);
      const b = (await pg.query('select * from bookings')).rows; assert.equal(b.length, 1); assert.equal(b[0].status, 'confirmed'); assert.equal(b[0].payment, 'online'); assert.equal(b[0].amount, 250);
      const st = await call('/api/checkout/' + first.json.id, { cid: A }); assert.equal(st.json.checkout.status, 'paid'); assert.match(st.json.checkout.bookingRef, /^SS-/);
      assert.equal((await call('/api/checkout/' + first.json.id, { cid: B })).status, 404);
    });
    t('second visit is charged the single price', async () => {
      const r = await call('/api/checkout', { method: 'POST', cid: A, body: { kind: 'booking', date: day, time: '14:00', minutes: 30, termsAccepted: true } });
      assert.equal(r.json.amount, 280);
      const c = await call(`/api/checkout/${r.json.id}/cancel`, { method: 'POST', cid: A });
      assert.equal(c.json.checkout.status, 'expired'); assert.match(calls.at(-1).path, /\/expire$/);
      assert.ok((await slotOf('14:00')).max >= 30, 'slot released after cancel');
    });
    t('paying after the hold lapsed and someone else took the slot refunds automatically', async () => {
      const a = await call('/api/checkout', { method: 'POST', cid: A, body: { kind: 'booking', date: day, time: '16:00', minutes: 60, termsAccepted: true } });
      const sa = 'cs_test_' + n;
      await pg.query(`update checkouts set hold_expires_at = now() - interval '1 minute' where id=$1`, [a.json.id]);
      const b = await call('/api/checkout', { method: 'POST', cid: B, body: { kind: 'booking', date: day, time: '16:00', minutes: 60, termsAccepted: true } });
      assert.equal(b.status, 201); const sb = 'cs_test_' + n;
      assert.equal(await paid(sb, 'pi_b'), 200); assert.equal(await paid(sa, 'pi_a'), 200);
      assert.equal((await call('/api/checkout/' + a.json.id, { cid: A })).json.checkout.status, 'refunded');
      const refund = calls.find(c => c.path === '/v1/refunds'); assert.equal(refund.params.payment_intent, 'pi_a');
      assert.equal((await pg.query(`select count(*)::int n from bookings where status='confirmed' and to_char(starts_at at time zone 'Asia/Hong_Kong','HH24:MI')='16:00'`)).rows[0].n, 1);
    });
    t('failed or expired payment releases the slot', async () => {
      const a = await call('/api/checkout', { method: 'POST', cid: A, body: { kind: 'booking', date: day, time: '18:00', minutes: 30, termsAccepted: true } });
      assert.equal(await webhook('checkout.session.expired', { id: 'cs_test_' + n }), 200);
      assert.equal((await call('/api/checkout/' + a.json.id, { cid: A })).json.checkout.status, 'expired');
      assert.ok((await slotOf('18:00')).max >= 30);
    });
    t('pack purchase: created only after payment, bound to length, expiry by size', async () => {
      for (const [total, price, months] of [[5, 2825, 3], [10, 5000, 6]]) {
        const r = await call('/api/checkout', { method: 'POST', cid: B, body: { kind: 'pack', minutes: 60, total } });
        assert.equal(r.json.amount, price);
        assert.equal((await pg.query('select count(*)::int n from packs where total=$1', [total])).rows[0].n, 0);
        assert.equal(await paid('cs_test_' + n, 'pi_p' + total), 200);
        const p = (await pg.query(`select *, (expires_at at time zone 'Asia/Hong_Kong') as exp, ((now() at time zone 'Asia/Hong_Kong')::date + make_interval(months => $2) + interval '1 day') as want from packs where total=$1`, [total, months])).rows;
        assert.equal(p.length, 1); assert.equal(p[0].remaining, total); assert.equal(p[0].price, price); assert.equal(+p[0].exp, +p[0].want);
      }
      assert.equal((await call('/api/checkout', { method: 'POST', cid: B, body: { kind: 'pack', minutes: 60, total: 7 } })).json.error, 'bad_pack');
      const bk = await call('/api/bookings', { method: 'POST', cid: B, body: { date: day, time: '11:00', minutes: 60, payment: 'pack' } });
      assert.ok(bk.status < 300, JSON.stringify(bk.json));
      assert.equal((await call('/api/bookings', { method: 'POST', cid: B, body: { date: day, time: '13:00', minutes: 30, payment: 'pack' } })).json.error, 'no_pack_credit');
    });
    t('Stripe being unreachable frees the slot and charges nothing', async () => {
      await new Promise(r => fake.close(r)); fake.closeAllConnections && fake.closeAllConnections();
      const r = await call('/api/checkout', { method: 'POST', cid: A, body: { kind: 'booking', date: day, time: '19:00', minutes: 30, termsAccepted: true } });
      assert.equal(r.status, 502); assert.equal(r.json.error, 'payment_unavailable');
      assert.ok((await slotOf('19:00')).max >= 30);
    });
    for (const [name, fn] of tests) { try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n')[0]); } }
  } finally { app.kill(); await pg.end(); fake.close(); }
  console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
})();
