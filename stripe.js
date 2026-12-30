// Stripe Checkout：建立付款頁、驗證 webhook、退款。直接呼叫 Stripe 的 HTTP API，不需要額外套件。
const crypto = require('node:crypto');

const API = () => process.env.STRIPE_API_URL || 'https://api.stripe.com';
const key = () => process.env.STRIPE_SECRET_KEY || '';
const webhookSecret = () => process.env.STRIPE_WEBHOOK_SECRET || '';

/** 三樣齊備才開放網上付款：開關、Secret key、webhook secret（沒有 webhook 就無法確認預約）。*/
const isOpen = () => process.env.BOOKING_OPEN === 'true' && !!key() && !!webhookSecret();
/** 是否使用測試密鑰。*/
const isTestMode = () => /^(sk|rk)_test_/.test(key());

/** { a: { b: 1 }, c: [ { d: 2 } ] } → a[b]=1&c[0][d]=2 */
function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const name = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, name, out); else out.append(name, String(v));
  }
  return out;
}

async function call(method, path, params) {
  const r = await fetch(API() + path, {
    method,
    headers: { Authorization: 'Bearer ' + key(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params ? form(params) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('stripe: ' + (j.error && j.error.message || r.status)), { stripe: j.error, status: r.status });
  return j;
}

/** 建立 Stripe 付款頁。金額以港元整數傳入，Stripe 以「仙」計算。*/
function createCheckoutSession({ amountHkd, name, email, reference, successUrl, cancelUrl, expiresAt, metadata }) {
  return call('POST', '/v1/checkout/sessions', {
    mode: 'payment',
    line_items: [{ quantity: 1, price_data: { currency: 'hkd', unit_amount: amountHkd * 100, product_data: { name } } }],
    success_url: successUrl,
    cancel_url: cancelUrl,
    customer_email: email || undefined,
    client_reference_id: reference,
    expires_at: Math.floor(expiresAt.getTime() / 1000),
    metadata,
    payment_intent_data: { metadata },
  });
}
const expireCheckoutSession = id => call('POST', `/v1/checkout/sessions/${encodeURIComponent(id)}/expire`);
/** 讀取付款頁狀態：{ status: open|complete|expired, payment_status: paid|unpaid|no_payment_required, payment_intent } */
const retrieveCheckoutSession = id => call('GET', `/v1/checkout/sessions/${encodeURIComponent(id)}`);
const refund = paymentIntent => call('POST', '/v1/refunds', { payment_intent: paymentIntent });

/**
 * 驗證 webhook 確實來自 Stripe。Stripe-Signature 標頭格式為 t=時間,v1=簽名；
 * 簽名是以 webhook secret 對「時間.原始內容」計算的 HMAC-SHA256。
 * 驗證通過回傳事件物件，否則回傳 null。
 */
function verifyWebhook(rawBody, header, { secret = webhookSecret(), toleranceSec = 300, now = Date.now() } = {}) {
  if (!secret || !header) return null;
  const parts = String(header).split(',').map(s => s.trim().split('='));
  const t = (parts.find(p => p[0] === 't') || [])[1];
  const sigs = parts.filter(p => p[0] === 'v1').map(p => p[1]);
  if (!t || !sigs.length || !/^\d+$/.test(t)) return null;
  if (Math.abs(now / 1000 - Number(t)) > toleranceSec) return null;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  const ok = sigs.some(s => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
  if (!ok) return null;
  try { return JSON.parse(rawBody); } catch { return null; }
}

module.exports = { isOpen, isTestMode, createCheckoutSession, expireCheckoutSession, retrieveCheckoutSession, refund, verifyWebhook, form };
