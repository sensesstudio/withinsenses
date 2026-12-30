/* Within Senses 網上預約 — 前端示範版。
   所有資料（時段、登入、付款、紀錄）都在瀏覽器內模擬，未接任何後台。 */
(() => {
'use strict';

let DUR = [
  { id: 30, mins: 30, label: '30 分鐘', area: '肩頸', first: 250, single: 280, pack5: 1225, pack10: 2150 },
  { id: 45, mins: 45, label: '45 分鐘', area: '肩頸', first: 350, single: 380, pack5: 1650, pack10: 2900 },
  { id: 60, mins: 60, label: '60 分鐘', area: '全身', first: 600, single: 650, pack5: 2825, pack10: 5000 },
  { id: 90, mins: 90, label: '90 分鐘', area: '全身', first: 800, single: 850, pack5: 3700, pack10: 6550 },
];
let OPEN = 660, CLOSE = 1200, STEP = 30, ADVANCE = 14, CANCEL_HOURS = 12;
let LIVE = false;            // true = 已接資料庫，時段／預約／套票來自伺服器
const SLOTS = {};            // date -> {slots:[{time,max,booked,past}]}
async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || r.status), { code: j.error, status: r.status });
  return j;
}
const ERR = { slot_taken: '此時段剛被預約，請選其他時間', within_cancel_window: '預約時間 12 小時內不能取消，只可改期', same_day_only: '預約時間 12 小時內只可改至當日其他時段', no_pack_credit: '套票餘額不足', profile_incomplete: '請先填寫姓名、電話及電郵', payment_not_ready: '網上付款即將開通，暫時只接受套票扣減', payments_closed: '網上付款暫未開通，請 WhatsApp 9881 0801 預約', payment_unavailable: '暫時未能連接付款系統，請稍後再試，你未被收費', terms_required: '請先同意預約條款', no_staff: '此時段暫時未有治療師，請選其他時間', bad_pack: '此套票暫不提供', in_past: '此時段已過', outside_hours: '此時段不在營業時間內', login_required: '請先登入' };
const errMsg = e => ERR[e.code] || '暫時未能完成，請再試一次';
const dKeyIdx = i => dKey(addDays(TODAY, i));
function loadSlots(dateIdx, ignoreId) {
  const key = dKeyIdx(dateIdx) + (ignoreId ? ':' + ignoreId : '');
  if (SLOTS[key]) return Promise.resolve(SLOTS[key]);
  return api('/api/availability?date=' + dKeyIdx(dateIdx) + (ignoreId ? '&ignore=' + ignoreId : '')).then(r => { SLOTS[key] = r; render(); return r; }).catch(() => { SLOTS[key] = { slots: [], error: true }; render(); flash('未能載入時段，請稍後再試'); return null; });
}
const slotsFor = (dateIdx, ignoreId) => SLOTS[dKeyIdx(dateIdx) + (ignoreId ? ':' + ignoreId : '')];
const clearSlots = () => { for (const k in SLOTS) delete SLOTS[k]; };
const WD = ['日', '一', '二', '三', '四', '五', '六'];
const pad = n => String(n).padStart(2, '0');
const mToT = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
const tToM = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const dKey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); x.setHours(0, 0, 0, 0); return x; };
const dLabel = d => (d.getMonth() + 1) + '月' + d.getDate() + '日（' + WD[d.getDay()] + '）';
const ymd = d => d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
const money = n => '$' + n.toLocaleString('en-US');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TODAY = addDays(new Date(), 0);
const NOW_MIN = new Date().getHours() * 60 + new Date().getMinutes();
const GOOGLE_USER = { provider: 'google', name: '陳嘉欣', email: 'kayan.chan@gmail.com', phone: '' };

// 示範開關：?returning=1（非首次客）、?pack=1（有套票）、?saved=1（有儲存卡）
const Q = new URLSearchParams(location.search);
const P = { newClient: Q.get('returning') !== '1', hasPack: Q.get('pack') === '1', hasSavedCard: Q.get('saved') === '1' };
const CFG = { google: false, payments: false, paymentsTest: false }; // 由 /api/me 回傳：Google 登入是否已設定
// 未有資料庫之前，Google 客人補填的電話／姓名暫存在此裝置
const profileKey = u => 'ws_profile:' + u.id;
const loadProfile = u => { try { return JSON.parse(localStorage.getItem(profileKey(u))) || {}; } catch { return {}; } };
const persistProfile = () => { if (S.user && S.user.id) try { localStorage.setItem(profileKey(S.user), JSON.stringify({ name: S.name, phone: S.phone, email: S.email })); } catch {} };

const S = {
  screen: 'book', dateIdx: NOW_MIN < 1020 ? 0 : 1,
  slot: null, dur: null, name: '', phone: '', email: '', notes: '', pay: null,
  rescheduleId: null, cancelId: null, toast: '', doneRef: '', donePay: '', doneTotal: '', creditsUsed: 0,
  user: null, afterLogin: 'details', profileForced: false, calOpen: false, loginPhone: '', otp: '', googleSheet: false,
  rememberCard: true, savedCard: null, promo: '', promoApplied: '', termsOk: false, buyPack: null, ownedPacks: [], payFrom: 'packs', packsFrom: 'book',
  live: { upcoming: [], past: [] }, busy: false,
  bookings: [
    { id: 'SS-2391', date: addDays(TODAY, 5), time: '14:30', dur: 60, status: 'upcoming', bought: addDays(TODAY, -2) },
    { id: 'SS-2210', date: addDays(TODAY, -19), time: '11:00', dur: 30, status: 'past', bought: addDays(TODAY, -21) },
    { id: 'SS-2144', date: addDays(TODAY, -47), time: '18:30', dur: 60, status: 'past', bought: addDays(TODAY, -50), firstVisit: true },
  ],
};

let toastTimer;
function flash(msg) { clearTimeout(toastTimer); S.toast = msg; render(); toastTimer = setTimeout(() => { S.toast = ''; render(); }, 2800); }
function set(patch) { Object.assign(S, patch); render(); }

/* ---------- 衍生資料 ---------- */
function liveCredits(mins) { return (S.user && S.user.packs || []).filter(p => (!mins || p.minutes === mins) && p.remaining > 0).reduce((n, p) => n + p.remaining, 0); }
function derive() {
  if (LIVE) { P.newClient = S.user ? !!S.user.newClient : true; }
  const credits = LIVE ? liveCredits(S.dur) : Math.max(0, 3 - S.creditsUsed);
  const hasPack = LIVE ? (S.dur ? credits > 0 : liveCredits() > 0) : P.hasPack;
  const selDate = addDays(TODAY, S.dateIdx), selKey = dKey(selDate);
  const resBooking = S.rescheduleId ? (LIVE ? S.live.upcoming.find(b => b.id === S.rescheduleId) : S.bookings.find(b => b.id === S.rescheduleId)) : null;
  const resDur = resBooking ? DUR.find(o => o.id === (LIVE ? resBooking.minutes : resBooking.dur)) : null;
  const needMins = resDur ? resDur.mins : 30;
  const slotM = S.slot ? tToM(S.slot) : null;
  const dur = DUR.find(o => o.id === S.dur);
  const price = dur ? (P.newClient ? dur.first : dur.single) : 0;
  const endTime = dur && slotM !== null ? mToT(slotM + dur.mins) : '';
  const saved = S.savedCard || (P.hasSavedCard ? { brand: 'Visa', last4: '4242' } : null);
  const bp = S.buyPack, bpDur = bp ? DUR.find(o => o.id === bp.dur) : null;
  const bpTotal = bp ? (bp.n === 5 ? bpDur.pack5 : bpDur.pack10) : 0;
  const pay = LIVE ? (!bp && hasPack && credits > 0 && S.pay !== 'card' ? 'pack' : 'card') : S.pay || (!bp && hasPack && credits > 0 ? 'pack' : saved ? 'saved' : 'card');
  const usePack = !bp && hasPack && pay === 'pack' && credits > 0;
  const promoOn = !LIVE && !bp && !!S.promoApplied && !usePack && price > 0;
  const total = bp ? bpTotal : usePack ? 0 : price - (promoOn ? 50 : 0);
  const methods = LIVE ? [
    ...(hasPack && !bp ? [{ id: 'pack', label: '套票扣減', meta: '餘 ' + credits + ' 次' }] : []),
    { id: 'card', label: '網上付款', meta: '信用卡 · 經 Stripe' },
  ] : [
    ...(hasPack && !bp ? [{ id: 'pack', label: '套票扣減', meta: '餘 ' + credits + ' 次' }] : []),
    ...(saved ? [{ id: 'saved', label: saved.brand + ' •••• ' + saved.last4, meta: '已儲存' }] : []),
    { id: 'card', label: saved ? '使用其他卡' : '信用卡', meta: 'Visa · Mastercard' },
    { id: 'apple', label: 'Apple Pay', meta: '' },
    { id: 'alipay', label: 'Alipay HK', meta: '' },
  ];
  const payLabel = pay === 'card' ? 'Visa •••• 4242' : methods.find(m => m.id === pay).label;
  const payCta = usePack ? '確認預約' : LIVE ? '前往付款 ' + money(total) : pay === 'saved' ? '一按付款 ' + money(total) : pay === 'apple' ? 'Apple Pay 付款 ' + money(total) : '確認付款 ' + money(total);
  const emailOk = /^\S+@\S+\.\S+$/.test(S.email.trim());
  const profileOk = S.phone.replace(/\D/g, '').length >= 8 && emailOk;
  return { credits, hasPack, selDate, selKey, resBooking, resDur, needMins, slotM, dur, price, endTime, saved, bp, bpDur, bpTotal, pay, usePack, promoOn, total, methods, payLabel, payCta, emailOk, profileOk };
}

/* ---------- 伺服器資料 ---------- */
const liveToView = b => ({ id: b.id, ref: b.ref, dur: b.minutes, minutes: b.minutes, time: b.time, end: b.end, status: b.status, payment: b.payment, amount: b.amount, date: new Date(b.date + 'T12:00:00'), dateStr: b.date });
function loadMine() { return api('/api/bookings').then(r => { S.live = { upcoming: r.upcoming.map(liveToView), past: r.past.map(liveToView) }; render(); }).catch(() => {}); }
function refreshMe() { return api('/api/me').then(r => { if (r.user) { S.user = { ...S.user, ...r.user }; render(); } }).catch(() => {}); }

/* ---------- 動作 ---------- */
function login(user) {
  const phone = user.phone || S.phone, email = user.email || S.email;
  const ok = phone.replace(/\D/g, '').length >= 8 && /^\S+@\S+\.\S+$/.test(email.trim());
  const forced = S.afterLogin === 'mine' && !ok;
  set({ user, name: user.name || S.name, phone, email, googleSheet: false, otp: '', screen: forced ? 'profile' : S.afterLogin, profileForced: forced });
  persistProfile();
}
function fromServer(u) { const saved = loadProfile(u); return { ...u, name: saved.name || u.name || '', phone: saved.phone || '', email: saved.email || u.email }; }
const A = {
  pickDay: i => { set({ dateIdx: +i, slot: null }); if (LIVE) loadSlots(+i, S.rescheduleId); },
  pickSlot: t => set({ slot: t }),
  goPacks: () => set({ screen: 'packs', packsFrom: S.screen }),
  packsBack: () => set({ screen: S.packsFrom || 'book' }),
  goBook: () => set({ screen: 'book' }),
  goBookFresh: () => set({ screen: 'book', rescheduleId: null, cancelId: null }),
  bookAgain: () => set({ screen: 'book', rescheduleId: null, cancelId: null, slot: null }),
  goDuration: () => set({ screen: 'duration' }),
  pickDur: id => set({ dur: +id }),
  goDetails: () => set(S.user ? { screen: 'details' } : { screen: 'login', afterLogin: 'details' }),
  goPay: () => {
    if (LIVE && S.user && S.user.id) { set({ busy: true }); api('/api/me', { method: 'PUT', body: { name: S.name, phone: S.phone, email: S.email, healthNotes: S.notes } }).then(r => set({ busy: false, user: { ...S.user, ...r.user }, screen: 'pay', buyPack: null })).catch(e => { set({ busy: false }); flash(errMsg(e)); }); return; }
    persistProfile(); set({ screen: 'pay', buyPack: null });
  },
  goMine: () => {
    const d = derive();
    if (!S.user) set({ screen: 'login', afterLogin: 'mine' });
    else if (!d.profileOk) { set({ screen: 'profile', profileForced: true, cancelId: null }); flash('請先填寫電話及電郵'); }
    else { set({ screen: 'mine', cancelId: null }); if (LIVE) loadMine(); }
  },
  goProfile: () => set({ screen: 'profile', cancelId: null }),
  goHistory: () => { if (!derive().profileOk) flash('請先填寫電話及電郵'); else set({ screen: 'history', cancelId: null }); },
  profileBack: () => { if (derive().profileOk) set({ screen: 'book', rescheduleId: null, cancelId: null }); else flash('請先填寫電話及電郵'); },
  saveProfile: () => {
    if (!derive().profileOk) return;
    const after = () => { set({ user: { ...S.user, name: S.name, phone: S.phone, email: S.email }, screen: S.profileForced ? 'mine' : 'profile', profileForced: false }); flash('已儲存'); };
    if (LIVE && S.user && S.user.id) api('/api/me', { method: 'PUT', body: { name: S.name, phone: S.phone, email: S.email } }).then(r => { S.user = { ...S.user, ...r.user }; after(); if (S.screen === 'mine') loadMine(); }).catch(e => flash(errMsg(e)));
    else { persistProfile(); after(); }
  },
  nextFromBook: () => {
    if (!S.slot || S.busy) return;
    const d = derive();
    if (d.resBooking && LIVE) {
      const when = dLabel(d.selDate) + ' ' + S.slot;
      set({ busy: true });
      api('/api/bookings/' + d.resBooking.id + '/reschedule', { method: 'POST', body: { date: dKey(d.selDate), time: S.slot } })
        .then(() => { clearSlots(); return loadMine(); })
        .then(() => { set({ busy: false, rescheduleId: null, slot: null, screen: 'mine' }); flash('已改期至 ' + when); })
        .catch(e => { set({ busy: false }); clearSlots(); loadSlots(S.dateIdx, S.rescheduleId); flash(errMsg(e)); });
      return;
    }
    if (d.resBooking) {
      const bookings = S.bookings.map(b => b.id === d.resBooking.id ? { ...b, date: d.selDate, time: S.slot } : b);
      set({ bookings, rescheduleId: null, slot: null, screen: 'mine' });
      flash('已改期至 ' + dLabel(d.selDate) + ' ' + S.slot);
    } else set({ screen: 'duration' });
  },
  abandonReschedule: () => set({ rescheduleId: null, slot: null, screen: 'mine' }),
  goLogin: () => set({ screen: 'login', otp: '' }),
  loginBack: () => set({ screen: S.afterLogin === 'mine' ? 'book' : 'duration', googleSheet: false }),
  googleStart: () => {
    if (!CFG.google) return set({ googleSheet: true }); // 未設定 Google 時用示範帳戶
    try { sessionStorage.setItem('ws_resume', JSON.stringify({ slot: S.slot, dateIdx: S.dateIdx, dur: S.dur, afterLogin: S.afterLogin, buyPack: S.buyPack, payFrom: S.payFrom, rescheduleId: S.rescheduleId })); } catch {}
    location.href = '/auth/google';
  },
  closeGoogle: () => set({ googleSheet: false }),
  pickGoogle: () => login({ ...GOOGLE_USER }),
  sendOtp: () => set({ screen: 'otp', otp: '' }),
  resendOtp: () => flash('已重新發送驗證碼（示範）'),
  verifyOtp: () => login({ provider: 'phone', name: '', email: '', phone: S.loginPhone }),
  signOut: () => { fetch('/api/logout', { method: 'POST' }).catch(() => {}); set({ user: null, name: '', phone: '', email: '', savedCard: null, pay: null, screen: 'book', rescheduleId: null, cancelId: null }); },
  openCal: () => set({ calOpen: true }),
  closeCal: () => set({ calOpen: false }),
  pickCal: i => {
    i = +i; const d = addDays(TODAY, i);
    if (LIVE) {
      set({ dateIdx: i, calOpen: false });
      loadSlots(i).then(r => { const sl = r && r.slots.find(x => x.time === S.slot); const dur = DUR.find(o => o.id === S.dur);
        if (!sl || sl.max < (dur ? dur.mins : 30)) { set({ slot: null, screen: 'book' }); flash('該時段當日已滿，請重新選擇時間'); } });
      return;
    }
    const free = S.slot && hash(dKey(d) + S.slot) % 4 !== 0 && !(i === 0 && tToM(S.slot) <= NOW_MIN);
    if (free) set({ dateIdx: i, calOpen: false });
    else { set({ dateIdx: i, slot: null, calOpen: false, screen: 'book' }); flash('該時段當日已滿，請重新選擇時間'); }
  },
  buyPack: arg => {
    const [dur, n] = arg.split(':').map(Number), o = DUR.find(x => x.id === dur);
    if (!(n === 5 ? o.pack5 : o.pack10)) return;
    const next = { buyPack: { dur, n }, pay: null, payFrom: S.screen };
    set(S.user ? { ...next, screen: 'pay' } : { ...next, screen: 'login', afterLogin: 'pay' });
  },
  pickPay: id => set({ pay: id }),
  applyPromo: () => { const c = S.promo.trim().toUpperCase(); if (c) set({ promoApplied: c, promo: '' }); },
  removePromo: () => set({ promoApplied: '' }),
  toggleTerms: () => set({ termsOk: !S.termsOk }),
  toggleRemember: () => set({ rememberCard: !S.rememberCard }),
  payBack: () => set(S.buyPack ? { screen: S.payFrom || 'packs', buyPack: null } : { screen: 'details' }),
  confirmPay: () => {
    const d = derive();
    if (LIVE && !d.usePack) {
      // 正式付款：伺服器保留時段並開出 Stripe 付款頁，付款成功後才確認
      if (!CFG.payments || S.busy || (!d.bp && !S.termsOk)) return;
      set({ busy: true });
      const body = d.bp ? { kind: 'pack', minutes: d.bp.dur, total: d.bp.n }
        : { kind: 'booking', date: dKey(d.selDate), time: S.slot, minutes: S.dur, healthNotes: S.notes, termsAccepted: true };
      api('/api/checkout', { method: 'POST', body })
        .then(r => { try { sessionStorage.setItem('ws_pay', JSON.stringify({ co: r.id, date: body.date || null, slot: S.slot, dur: d.bp ? null : S.dur })); } catch {} location.href = r.url; })
        .catch(e => { set({ busy: false }); flash(errMsg(e)); if (e.code === 'slot_taken' || e.code === 'no_staff') { clearSlots(); set({ screen: 'book', slot: null }); loadSlots(S.dateIdx); } });
      return;
    }
    if (d.bp) {
      const pid = 'PK-' + (401 + S.ownedPacks.length);
      set({ ownedPacks: [...S.ownedPacks, { id: pid, dur: d.bp.dur, n: d.bp.n, total: d.bpTotal, bought: new Date(), method: d.payLabel }], buyPack: null, pay: null,
        savedCard: d.pay === 'card' && S.rememberCard ? { brand: 'Visa', last4: '4242' } : S.savedCard, screen: 'history' });
      flash('已購買 ' + d.bp.n + ' 次套票（示範）');
      return;
    }
    if (!S.termsOk || S.busy) return;
    if (LIVE && d.usePack) {
      set({ busy: true });
      api('/api/bookings', { method: 'POST', body: { date: dKey(d.selDate), time: S.slot, minutes: S.dur, payment: 'pack', healthNotes: S.notes } })
        .then(r => { clearSlots(); set({ busy: false, user: { ...S.user, ...r.user }, pay: null, termsOk: false, doneRef: r.booking.ref, donePay: '套票扣減 1 次', doneTotal: '$0', screen: 'done' }); })
        .catch(e => { set({ busy: false }); flash(errMsg(e)); if (e.code === 'slot_taken') { clearSlots(); set({ screen: 'book', slot: null }); loadSlots(S.dateIdx); } });
      return;
    }
    const id = 'SS-' + (2400 + S.bookings.length);
    set({ user: S.user ? { ...S.user, name: S.name, phone: S.phone, email: S.email } : S.user,
      savedCard: d.pay === 'card' && S.rememberCard ? { brand: 'Visa', last4: '4242' } : S.savedCard, pay: null,
      bookings: [...S.bookings, { id, date: d.selDate, time: S.slot, dur: S.dur, status: 'upcoming', bought: TODAY, paid: d.usePack ? '套票扣減 1 次' : money(d.total), method: d.usePack ? '套票' : d.payLabel }],
      doneRef: id, donePay: d.payLabel, doneTotal: money(d.total), creditsUsed: S.creditsUsed + (d.usePack ? 1 : 0), termsOk: false, screen: 'done' });
  },
  addCalendar: () => flash('已加入日曆（即將推出）'),
  abandonLive: () => set({ rescheduleId: null, slot: null, screen: 'mine' }),
  reschedule: id => {
    const b = LIVE ? S.live.upcoming.find(x => x.id === id) : S.bookings.find(x => x.id === id);
    const idx = Math.min(ADVANCE - 1, Math.max(0, Math.round((addDays(b.date, 0) - TODAY) / 864e5)));
    set({ rescheduleId: id, screen: 'book', slot: null, dateIdx: idx }); if (LIVE) loadSlots(idx, id);
  },
  rebook: id => { const b = LIVE ? S.live.past.find(x => x.id === id) : S.bookings.find(x => x.id === id); set({ screen: 'book', rescheduleId: null, slot: null, dur: LIVE ? b.minutes : b.dur }); },
  askCancel: id => set({ cancelId: id }),
  closeCancel: () => set({ cancelId: null }),
  confirmCancel: () => {
    if (LIVE) { const id = S.cancelId; set({ cancelId: null, busy: true }); api('/api/bookings/' + id + '/cancel', { method: 'POST' }).then(() => { clearSlots(); return loadMine(); }).then(() => { set({ busy: false }); flash('已取消預約'); refreshMe(); }).catch(e => { set({ busy: false }); flash(errMsg(e)); }); return; }
    set({ bookings: S.bookings.filter(b => b.id !== S.cancelId), cancelId: null }); flash('已取消預約');
  },
  noop: () => {},
};

/* ---------- 版面零件 ---------- */
const ICON = {
  back: '<svg class="i" width="22" height="22" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>',
  user: '<svg class="i" width="22" height="22" viewBox="0 0 24 24"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  cal: '<svg class="i" width="15" height="15" viewBox="0 0 24 24" style="stroke:var(--taupe)"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  tick: '<svg class="i" width="14" height="14" viewBox="0 0 24 24" style="stroke-width:2"><path d="M20 6 9 17l-5-5"/></svg>',
  lock: '<svg class="i" width="13" height="13" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  google: '<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>',
};
const top = (left, title, right) => `<div class="top">${left}<div class="ttl">${title}</div>${right}</div>`;
const backBtn = a => `<button class="ic" data-a="${a}" aria-label="返回">${ICON.back}</button>`;
const spacer = '<div style="width:44px"></div>';
const btn = (text, a, { v = '', size = 'lg', full = true, disabled = false, arg = '' } = {}) =>
  `<button class="btn ${v} ${size} ${full ? 'full' : ''}" data-a="${a}" ${arg !== '' ? `data-arg="${esc(arg)}"` : ''} ${disabled ? 'disabled' : ''}>${text}</button>`;
const field = ({ label, model, type = 'text', ph = '', hint = '', area = false, disabled = false, mode = '' }) =>
  `<div class="field">${label ? `<label for="f-${model}">${label}</label>` : ''}${area
    ? `<textarea id="f-${model}" data-m="${model}" placeholder="${esc(ph)}">${esc(S[model])}</textarea>`
    : `<input id="f-${model}" data-m="${model}" type="${type}" ${mode ? `inputmode="${mode}"` : ''} placeholder="${esc(ph)}" value="${esc(S[model])}" ${disabled ? 'disabled' : ''}>`}
    ${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
const kv = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
const tabs = (cur, d) => `<div class="tabs">
  <button data-a="goMine" class="${cur === 'mine' ? 'on' : ''}" style="opacity:${cur === 'profile' && !d.profileOk ? '.45' : '1'}">我的預約</button>
  <button data-a="goHistory" class="${cur === 'history' ? 'on' : ''}" style="opacity:${cur === 'profile' && !d.profileOk ? '.45' : '1'}">套票及紀錄</button>
  <button data-a="goProfile" class="${cur === 'profile' ? 'on' : ''}">我的資料</button></div>`;
const userBox = (u, signout) => {
  const initial = u.provider === 'google' ? u.email[0].toUpperCase() : (u.name || '客')[0];
  return `<div class="userbox"><div style="display:flex;align-items:center;gap:10px;min-width:0"><div class="av">${esc(initial)}</div>
    <div style="min-width:0"><div style="font-size:12px;color:var(--espresso);font-weight:400;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${u.provider === 'google' ? '已以 Google 登入' : '已以電話登入'}</div>
    <div style="font-size:11px;color:var(--fg3);margin-top:1px">${esc(u.provider === 'google' ? u.email : u.phone)}</div></div></div>
    ${signout ? '<button class="ul" data-a="signOut" style="font-size:11px;letter-spacing:.12em">登出</button>' : ''}</div>`;
};
const packCard = (title, n, total, foot) => `<div class="pack"><img src="/submark.png" alt=""><div class="ey">${title}</div>
  <div style="display:flex;align-items:baseline;gap:8px;margin-top:10px"><div class="serif" style="font-size:38px;line-height:1">${n}</div><div style="font-size:12px;opacity:.85">次餘額${total ? ' · 共 ' + total + ' 次' : ''}</div></div>
  ${total ? `<div class="dots">${Array.from({ length: total }, (_, i) => `<i style="opacity:${i < n ? 1 : .25}"></i>`).join('')}</div>` : ''}
  <div style="font-size:12px;opacity:.75;margin-top:12px;line-height:1.6">${foot}</div></div>`;
const packRows = () => DUR.map(o => ({ o, e5: o.pack5 ? '$' + Math.round(o.pack5 / 5) : '[待定]', e10: o.pack10 ? '$' + Math.round(o.pack10 / 10) : '[待定]', p5: o.pack5 ? money(o.pack5) : '[待定]', p10: o.pack10 ? money(o.pack10) : '[待定]' }));

/* ---------- 畫面 ---------- */
const V = {};

V.book = d => {
  const days = Array.from({ length: 14 }, (_, i) => { const x = addDays(TODAY, i); return `<button class="day ${i === S.dateIdx ? 'on' : ''}" data-a="pickDay" data-arg="${i}"><div class="wd">${i === 0 ? '今日' : '週' + WD[x.getDay()]}</div><div class="d">${x.getDate()}</div></button>`; }).join('');
  const live = LIVE ? slotsFor(S.dateIdx, S.rescheduleId) : null;
  if (LIVE && !live) loadSlots(S.dateIdx, S.rescheduleId);
  const periods = [['上午', OPEN, 720], ['下午', 720, 1080], ['晚上', 1080, CLOSE]].map(([name, a, b]) => {
    let slots = '';
    for (let m = a; m < b; m += STEP) {
      const t = mToT(m);
      let booked, past, off;
      if (LIVE) { const sl = live && live.slots.find(x => x.time === t); booked = !!(sl && sl.booked); past = !!(sl && sl.past); off = !live || !sl || sl.max < d.needMins; }
      else { booked = hash(d.selKey + t) % 4 === 0; past = S.dateIdx === 0 && m <= NOW_MIN; off = booked || past || m + d.needMins > CLOSE; }
      const on = S.slot === t;
      slots += `<button class="slot ${on ? 'on' : ''} ${off ? 'off' : ''} ${booked ? 'booked' : ''}" ${off ? 'disabled' : `data-a="pickSlot" data-arg="${t}"`}>${t}</button>`;
    }
    return slots ? `<div><div class="label" style="margin-bottom:10px">${name}</div><div class="slots">${slots}</div></div>` : '';
  }).join('');
  return `<div class="screen">
    ${top('<div style="width:44px"></div><img src="/logo.png" alt="Senses Studio" style="height:30px;opacity:.9">', '', `<button class="ic" data-a="goMine" aria-label="我的帳戶">${ICON.user}</button>`)}
    ${d.resBooking ? `<div style="margin:18px 22px 0;background:var(--blush);border-radius:16px;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px"><div style="font-size:12px;color:var(--espresso);line-height:1.5">改期中 · 原定 ${dLabel(d.resBooking.date)} ${d.resBooking.time} · ${d.resDur.label}</div><button class="ul" data-a="abandonReschedule" style="font-size:11px;letter-spacing:.12em;white-space:nowrap">放棄</button></div>` : ''}
    ${LIVE && !live ? '' : ''}
    <div class="pad" style="padding-top:28px"><div class="eyebrow">Recovery massage</div><h1>選擇時間</h1><p class="sub">先揀日期及時段，下一步再選擇療程長度。</p>
      <div style="margin-top:12px"><button class="ul" data-a="goPacks">查看價目表</button></div></div>
    <div class="pad" style="padding-top:26px;display:flex;align-items:baseline;justify-content:space-between"><div class="serif" style="font-size:20px;color:var(--espresso)">${d.selDate.getFullYear()} 年 ${d.selDate.getMonth() + 1} 月</div><div style="font-size:11px;color:var(--fg3)">未來 ${ADVANCE} 日</div></div>
    <div class="days">${days}</div>
    <div class="pad" style="padding-top:16px;display:flex;flex-direction:column;gap:22px">${LIVE && !live ? '<p class="sub" style="text-align:center;color:var(--fg3)">載入時段中…</p>' : periods || '<p class="sub" style="text-align:center;color:var(--fg3)">當日已滿或已過營業時間</p>'}</div>
    <div class="pad" style="padding-top:34px"><div class="label">價目表</div>
      <div class="pricebox"><table><thead><tr><th scope="col" style="text-align:left">療程</th><th scope="col" class="first">首次</th><th scope="col">單次</th><th scope="col">5 次</th><th scope="col">10 次</th></tr></thead><tbody>
      ${packRows().map(r => `<tr><th scope="row">${r.o.label}<span>${r.o.area}</span></th><td class="first">$${r.o.first}</td><td>$${r.o.single}</td><td><span class="buy" data-a="buyPack" data-arg="${r.o.id}:5">${r.e5}</span></td><td style="font-weight:400"><span class="buy" data-a="buyPack" data-arg="${r.o.id}:10">${r.e10}</span></td></tr>`).join('')}
      </tbody></table></div>
      <p style="margin:10px 2px 0;font-size:11px;line-height:1.7;color:var(--taupe)">5 次及 10 次為套票的每次價，點價錢可購買套票。<button class="ul" data-a="goPacks" style="font-size:11px">查看套票總價</button></p></div>
    <div style="flex:1;min-height:24px"></div>
    <div class="cta">${S.slot ? `<div class="sum">${dLabel(d.selDate)} · ${S.slot}</div>` : ''}${btn(d.resBooking ? '確認新時間' : '下一步', 'nextFromBook', { disabled: !S.slot || S.busy })}</div>
  </div>`;
};

V.login = d => {
  const when = S.afterLogin !== 'mine' ? `<span style="display:block"><span style="font-weight:500;color:var(--espresso)">${dLabel(d.selDate)} ${S.slot || ''}</span>${d.dur ? ' · ' + d.dur.label + ' · $' + d.price : ''}</span>` : '';
  const bad = S.loginPhone.replace(/\D/g, '').length < 8;
  return `<div class="screen">${top(backBtn('loginBack'), '登入', spacer)}
    <div style="padding:36px 30px 0;text-align:center"><img src="/logo.png" alt="Senses Studio" style="height:34px;opacity:.9"><h1 style="margin:28px 0 10px">登入以繼續</h1><p class="sub">${when}${S.afterLogin === 'mine' ? '登入後可查看及管理你的預約。' : '登入後即可填寫資料及付款。'}</p></div>
    <div class="pad" style="padding-top:34px;display:flex;flex-direction:column;gap:14px">
      <button class="gbtn" data-a="googleStart">${ICON.google}以 Google 繼續</button>
      <div class="or"><i></i><span>或</span><i></i></div>
      ${field({ label: '電話', model: 'loginPhone', type: 'tel', ph: '+852', hint: '我們會發送一次性驗證碼' })}
      ${btn('發送驗證碼', 'sendOtp', { v: 'sec', disabled: bad })}
    </div>
    <p style="margin:22px 30px 0;font-size:11px;line-height:1.7;color:var(--fg3);text-align:center">繼續即代表你同意我們的服務條款及私隱政策。登入後此裝置會保持登入 90 日。</p>
    <div style="flex:1;min-height:60px"></div>
    ${S.googleSheet ? `<button class="scrim" data-a="closeGoogle" aria-label="關閉"></button><div class="sheet"><div class="label">選擇帳戶</div><div class="serif" style="font-size:22px;color:var(--espresso);margin-top:8px">以 Google 繼續使用 Senses Studio</div>
      <div style="margin-top:18px"><div class="row" data-a="pickGoogle"><div class="av">K</div><div style="flex:1;min-width:0"><div style="font-size:14px;color:var(--espresso);font-weight:400">陳嘉欣</div><div style="font-size:12px;color:var(--fg3);margin-top:2px">kayan.chan@gmail.com（示範帳戶，Google 登入未設定）</div></div></div>
      <div class="row" data-a="pickGoogle"><div class="av o">${ICON.user.replace('width="22" height="22"', 'width="18" height="18"')}</div><div style="font-size:14px;color:var(--espresso);font-weight:400">使用其他帳戶</div></div></div></div>` : ''}
  </div>`;
};

V.otp = () => `<div class="screen">${top(backBtn('goLogin'), '驗證碼', spacer)}
  <div class="pad" style="padding-top:36px"><h1 style="margin:0 0 10px">輸入驗證碼</h1><p class="sub">已發送 6 位數字驗證碼至 ${esc(S.loginPhone)}。示範版本：輸入任何 6 位數字即可。</p>
    <div class="otp">${Array.from({ length: 6 }, (_, i) => `<div class="b ${i === S.otp.length ? 'cur' : S.otp[i] ? 'has' : ''}">${S.otp[i] || ''}</div>`).join('')}<input id="f-otp" data-m="otp" type="tel" inputmode="numeric" maxlength="6" value="${esc(S.otp)}" aria-label="驗證碼"></div>
    <div style="margin-top:18px;font-size:12px;color:var(--fg3)">未收到？ <button class="ul" data-a="resendOtp">重新發送</button></div></div>
  <div style="flex:1;min-height:24px"></div>
  <div class="cta">${btn('驗證並繼續', 'verifyOtp', { disabled: S.otp.length < 6 })}</div></div>`;

V.duration = d => {
  const liveSl = LIVE && S.slot ? (slotsFor(S.dateIdx) || { slots: [] }).slots.find(x => x.time === S.slot) : null;
  const cards = DUR.map(o => {
    const fit = LIVE ? (!S.slot || (liveSl ? o.mins <= liveSl.max : d.slotM + o.mins <= CLOSE)) : (d.slotM === null || d.slotM + o.mins <= CLOSE), on = S.dur === o.id;
    return `<div class="card pick ${on ? 'sel' : ''} ${fit ? '' : 'off'}" ${fit ? `data-a="pickDur" data-arg="${o.id}"` : ''}>
      <div><div class="serif" style="font-size:26px;color:var(--espresso);line-height:1.1">${o.label}</div><div style="font-size:12px;color:var(--fg3);margin-top:6px">${o.area}${fit ? '' : ' · 此時段時間不足'}</div></div>
      <div style="text-align:right;flex:none"><div class="serif" style="font-size:26px;color:var(--espresso);line-height:1.1">$${P.newClient ? o.first : o.single}</div><div style="font-size:11px;color:var(--fg3);margin-top:6px">${P.newClient ? '首次體驗價 · 原價 <span style="text-decoration:line-through">$' + o.single + '</span>' : '單次'}</div></div></div>`;
  }).join('');
  const cal = S.calOpen ? (() => {
    const cells = Array.from({ length: Math.ceil((TODAY.getDay() + 14) / 7) * 7 }, (_, k) => {
      const i = k - TODAY.getDay(), x = addDays(TODAY, i), inRange = i >= 0 && i < 14;
      return `<button class="${i === S.dateIdx ? 'on' : ''} ${inRange ? '' : 'out'}" ${inRange ? `data-a="pickCal" data-arg="${i}"` : 'disabled'}>${x.getDate()}</button>`;
    }).join('');
    const end = addDays(TODAY, 13);
    return `<button class="scrim" data-a="closeCal" aria-label="關閉日曆"></button><div class="sheet" style="position:absolute;left:0;right:0;bottom:0"><div class="label" style="color:var(--taupe)">更改日期</div><div class="serif" style="font-size:22px;color:var(--espresso);margin-top:8px">${TODAY.getMonth() + 1}月${TODAY.getDate()}日 – ${end.getMonth() + 1}月${end.getDate()}日</div>
      <div class="cal">${WD.map(w => `<div class="h">${w}</div>`).join('')}${cells}</div>
      <p class="sub" style="margin-top:16px;font-size:12px">可預約未來 14 日。如 ${S.slot} 在新日期已滿，會返回選擇時間。</p></div>`;
  })() : '';
  return `<div class="screen">${top(backBtn('goBook'), '療程長度', '<div class="step">2 / 4</div>')}
    <div class="pad" style="padding-top:24px"><button class="pill" data-a="openCal" aria-label="更改日期">${ICON.cal} ${dLabel(d.selDate)} · ${S.slot}</button>
      <p class="sub" style="margin-top:18px">治療師由我們為你安排。${P.newClient ? '首次光臨可享體驗價。' : ''}揀好療程長度後登入即可付款。</p></div>
    <div class="pad" style="padding-top:22px;display:flex;flex-direction:column;gap:12px">${cards}</div>
    <div class="pad" style="padding-top:16px;text-align:center"><button class="ul" data-a="goPacks">查看價目表（單次／5 次／10 次套票）</button></div>
    <div style="flex:1;min-height:24px"></div>
    <div class="cta" style="position:sticky">${cal}${d.dur ? `<div class="sum">${S.slot} – ${d.endTime} · ${d.dur.label}</div>` : ''}${btn('下一步', 'goDetails', { disabled: !d.dur })}</div></div>`;
};

V.packs = () => `<div class="screen">${top(backBtn('packsBack'), '價目表', spacer)}
  <div class="pad" style="padding-top:24px"><div class="eyebrow">Recovery massage</div><p class="sub" style="margin-top:10px">每個療程長度的首次體驗價、單次、5 次及 10 次套票價錢。點套票價錢可直接購買。</p></div>
  <div class="pad" style="padding-top:20px;display:flex;flex-direction:column;gap:12px">${packRows().map(r => `<div class="card"><div class="serif" style="font-size:22px;color:var(--espresso);line-height:1.1">${r.o.label} · ${r.o.area}</div>
    <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:10px">
      <div class="kv"><span style="color:var(--espresso)">首次體驗價</span><span class="serif" style="font-size:20px">$${r.o.first}</span></div>
      <div class="kv"><span style="color:var(--espresso)">單次</span><span class="serif" style="font-size:20px">$${r.o.single}</span></div>
      <div class="kv"><span style="color:var(--espresso)">5 次套票</span><span><span class="serif buy" style="font-size:20px" data-a="buyPack" data-arg="${r.o.id}:5">${r.p5}</span><span style="font-size:11px;color:var(--fg3);margin-left:8px">每次 ${r.e5}</span></span></div>
      <div class="kv"><span style="color:var(--espresso)">10 次套票</span><span><span class="serif buy" style="font-size:20px" data-a="buyPack" data-arg="${r.o.id}:10">${r.p10}</span><span style="font-size:11px;color:var(--fg3);margin-left:8px">每次 ${r.e10}</span></span></div>
    </div></div>`).join('')}</div>
  <div style="flex:1;min-height:44px"></div></div>`;

V.details = d => {
  const u = S.user;
  const sub = !u ? '' : u.provider === 'google' && !u.phone ? '首次登入請補填電話，確認訊息及提醒會經 WhatsApp 發送。' : u.provider === 'phone' && (!u.name || !d.emailOk) ? '請留下你的稱呼及電郵，方便我們聯絡你。' : '請確認以下資料。';
  return `<div class="screen">${top(backBtn('goDuration'), '你的資料', '<div class="step">3 / 4</div>')}
    <div class="pad" style="padding-top:26px">${u ? userBox(u, true) : ''}<p class="sub" style="margin-bottom:22px">${sub}</p>
      <div style="display:flex;flex-direction:column;gap:18px">
        ${field({ label: '姓名', model: 'name', ph: '你的稱呼' })}
        ${field({ label: '電話（必填）', model: 'phone', type: 'tel', ph: '+852', hint: '確認訊息及預約提醒會經 WhatsApp 發送' })}
        ${field({ label: '電郵（必填）', model: 'email', type: 'email', ph: 'name@example.com' })}
        ${field({ label: '健康及注意事項（選填）', model: 'notes', area: true, ph: '例如懷孕、舊患、皮膚敏感，或想特別加強的位置' })}
      </div></div>
    <div style="flex:1;min-height:24px"></div>
    <div class="cta">${btn('前往付款', 'goPay', { disabled: !(S.name.trim() && d.profileOk) || S.busy })}</div></div>`;
};

V.pay = d => {
  const bp = d.bp;
  const summary = bp
    ? kv('套票', bp.n + ' 次套票') + kv('每次', money(Math.round(d.bpTotal / bp.n)))
    : kv('日期', dLabel(d.selDate)) + kv('時間', S.slot + ' – ' + d.endTime);
  const methods = d.methods.map(m => `<div class="method ${d.pay === m.id ? 'on' : ''}" data-a="pickPay" data-arg="${m.id}"><div class="radio"><i></i></div><div style="flex:1;font-size:14px;color:var(--espresso);font-weight:400">${m.label}</div><div style="font-size:11px;color:var(--fg3)">${m.meta}</div></div>`).join('');
  return `<div class="screen">${top(backBtn('payBack'), '確認及付款', `<div class="step">${bp ? '' : '4 / 4'}</div>`)}
    <div class="pad" style="padding-top:22px">
      <div class="card" style="border-radius:24px;padding:22px 22px 18px;box-shadow:var(--shadow-md)"><div class="eyebrow">Recovery massage</div>
        <div class="serif" style="font-size:26px;color:var(--espresso);margin-top:8px;line-height:1.15">${bp ? d.bpDur.label + ' · ' + d.bpDur.area : d.dur ? d.dur.label + ' · ' + d.dur.area : ''}</div>
        <div style="margin-top:16px;display:flex;flex-direction:column;gap:10px">${summary}${kv('聯絡', esc(S.name) + ' · ' + esc(S.phone))}</div>
        ${d.promoOn ? `<div class="kv" style="margin-top:10px"><span>Promo Code ${esc(S.promoApplied)}</span><span style="color:var(--sage-fg)">−$50</span></div>` : ''}
        <div style="border-top:1px solid var(--border);margin-top:16px;padding-top:14px;display:flex;justify-content:space-between;align-items:baseline"><div style="font-size:12px;color:var(--fg2)">${bp ? bp.n + ' 次套票總額' : d.usePack ? '套票扣減 1 次' : P.newClient ? '首次體驗價' : '單次'}</div><div class="serif" style="font-size:26px;color:var(--espresso)">${money(d.total)}</div></div></div>
      ${bp || LIVE ? '' : `<div class="label" style="margin-top:28px">PROMO CODE</div>
        <div style="margin-top:12px;display:flex;gap:8px;align-items:stretch"><div style="flex:1;min-width:0">${field({ model: 'promo', ph: '輸入 Promo Code' })}</div>${btn('套用', 'applyPromo', { v: 'sec', size: '', full: false })}</div>
        ${d.promoOn ? `<div style="margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:12px;color:var(--sage-fg)"><span>已套用 ${esc(S.promoApplied)} · 減 $50（示範）</span><button class="ul" data-a="removePromo" style="font-size:11px">移除</button></div>` : ''}`}
      <div class="label" style="margin-top:28px">付款方式</div>
      <div style="margin-top:12px;background:var(--ivory);border-radius:20px;overflow:hidden;border:1px solid var(--border)">${methods}</div>
      ${d.pay === 'card' && !LIVE ? `<div style="margin-top:14px;display:flex;flex-direction:column;gap:12px">
        <div class="field"><input type="text" placeholder="卡號（示範版本未開放輸入）" disabled></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px"><div class="field"><input type="text" placeholder="MM / YY" disabled></div><div class="field"><input type="text" placeholder="CVC" disabled></div></div>
        <div data-a="toggleRemember" style="display:flex;align-items:center;gap:12px;cursor:pointer;padding:4px 2px"><div class="check ${S.rememberCard ? 'on' : ''}">${ICON.tick}</div><div style="font-size:13px;color:var(--espresso)">記住此卡，下次一按付款</div></div></div>` : ''}
      <div style="margin-top:16px;display:flex;align-items:center;gap:8px;font-size:11px;color:var(--fg3)">${ICON.lock}<span>${LIVE ? '付款由 Stripe 安全處理，我們不會儲存你的卡號。按「前往付款」後會轉到 Stripe 付款頁，時段為你保留 30 分鐘。' : '正式版由 Stripe 安全處理，我們不會儲存你的卡號。示範版本不會收款。'}</span></div>
      ${bp ? '' : `<div class="label" style="margin-top:28px">預約條款</div>
        <div style="margin-top:12px;background:var(--ivory);border-radius:20px;border:1px solid var(--border);padding:16px 18px">
          <div style="display:flex;flex-direction:column;gap:10px;font-size:13px;line-height:1.7;color:var(--espresso)">
            <div style="display:flex;gap:10px"><span style="flex:none;color:var(--fg3)">1.</span><span>預約時間 12 小時內不能取消，只可更改至當日其他療程時段，或同址的瑜伽／普拉提課。</span></div>
            <div style="display:flex;gap:10px"><span style="flex:none;color:var(--fg3)">2.</span><span>請盡量提早 10 分鐘到達。</span></div>
            <div style="display:flex;gap:10px"><span style="flex:none;color:var(--fg3)">3.</span><span>治療師由我們安排。</span></div></div>
          <div data-a="toggleTerms" style="display:flex;align-items:center;gap:12px;cursor:pointer;margin-top:14px;padding-top:14px;border-top:1px solid var(--border)"><div class="check ${S.termsOk ? 'on' : ''}">${ICON.tick}</div><div style="font-size:13px;color:var(--espresso);font-weight:400">我已閱讀並同意以上預約條款</div></div></div>`}
    </div>
    <div style="flex:1;min-height:24px"></div>
    ${LIVE && !d.usePack && !CFG.payments ? '<p class="sub" style="margin:16px 22px 0;font-size:12px;color:var(--rust)">網上信用卡付款即將開通。暫時只有套票客人可以在網上完成預約，其他客人請 WhatsApp 9881 0801 預約。</p>' : ''}
    <div class="cta">${btn(d.payCta, 'confirmPay', { disabled: (!bp && !S.termsOk) || S.busy || (LIVE && !d.usePack && !CFG.payments) })}</div></div>`;
};

V.done = d => `<div class="screen">
  <div style="padding:80px 30px 0;text-align:center;position:relative"><img src="/submark.png" alt="" style="position:absolute;left:50%;top:10px;height:220px;transform:translateX(-50%);opacity:.07;pointer-events:none">
    <div style="width:56px;height:56px;border-radius:50%;background:var(--taupe);color:var(--ivory);display:flex;align-items:center;justify-content:center;margin:0 auto;position:relative">${ICON.tick.replace('width="14" height="14"', 'width="24" height="24"').replace('stroke-width:2', 'stroke-width:1.5')}</div>
    <h1 style="margin:24px 0 10px;position:relative">預約已確認</h1><p class="sub" style="position:relative">多謝你，${esc(S.name)}。我們會在預約前一天經 WhatsApp 提醒你。</p>
    ${LIVE ? '' : '<p class="sub" style="position:relative;margin-top:10px;font-size:12px;color:var(--rust)">示範版本：這不是真正的預約，沒有收款，亦不會通知店舖。</p>'}</div>
  <div class="card" style="margin:30px 22px 0;border-radius:24px;padding:20px 22px;border:1px solid var(--border);box-shadow:none;display:flex;flex-direction:column;gap:10px">
    ${kv('預約編號', `<span style="letter-spacing:.06em">${S.doneRef}</span>`)}${kv('療程', d.dur ? d.dur.label + ' · ' + d.dur.area : '')}${kv('日期', dLabel(d.selDate))}${kv('時間', S.slot + ' – ' + d.endTime)}${kv('已付', S.doneTotal + ' · ' + S.donePay)}</div>
  <div style="flex:1;min-height:24px"></div>
  <div style="padding:22px 22px 34px;display:flex;flex-direction:column;gap:6px">${btn('加入日曆', 'addCalendar', { v: 'sec' })}${btn('查看我的預約', 'goMine', { v: 'ghost', size: '' })}${btn('再次預約', 'bookAgain', { v: 'ghost', size: '' })}</div></div>`;

V.profile = d => `<div class="screen">${top(backBtn('profileBack'), '我的資料', '<button class="lnk" data-a="signOut">登出</button>')}${tabs('profile', d)}
  <div class="pad" style="padding-top:22px">${userBox(S.user, false)}<p class="sub" style="margin-bottom:22px">${d.profileOk ? '確認訊息及預約提醒會發送至以下電話及電郵。' : '請先填寫電話及電郵，才可繼續。兩項均為必填。'}</p>
    <div style="display:flex;flex-direction:column;gap:18px">
      ${field({ label: '姓名', model: 'name', ph: '你的稱呼' })}
      ${field({ label: '電話（必填）', model: 'phone', type: 'tel', ph: '+852', hint: '確認訊息及預約提醒會經 WhatsApp 發送' })}
      ${field({ label: '電郵（必填）', model: 'email', type: 'email', ph: 'name@example.com' })}</div></div>
  <div style="flex:1;min-height:24px"></div>
  <div class="cta">${btn('儲存', 'saveProfile', { disabled: !d.profileOk })}</div></div>`;

V.history = d => {
  if (LIVE) {
    const packs = (S.user && S.user.packs) || [];
    const purchases = [...packs.map(p => ({ t: new Date(p.purchasedAt), title: p.total + ' 次套票 · ' + p.minutes + ' 分鐘 ' + p.area, ref: p.ref, amount: p.price ? money(p.price) : '—', method: '' })),
      ...S.live.past.concat(S.live.upcoming).filter(b => b.payment).map(b => ({ t: b.date, title: b.minutes + ' 分鐘 · ' + (DUR.find(o => o.id === b.minutes) || {}).area, ref: b.ref, amount: b.payment === 'pack' ? '套票扣減 1 次' : b.amount ? money(b.amount) : '—', method: { pack: '套票', online: '網上付款', cash: '現金', card_in_store: '店內刷卡', payme: 'PayMe', fps: 'FPS', unpaid: '未付款' }[b.payment] || '' }))].sort((a, b) => b.t - a.t);
    return `<div class="screen">${top(backBtn('goBookFresh'), '套票及紀錄', '<button class="lnk" data-a="signOut">登出</button>')}${tabs('history', d)}
      <div class="pad" style="padding-top:26px"><div class="label">我的套票</div>
        ${packs.map(p => packCard(p.minutes + ' 分鐘 · ' + p.area + ' · ' + p.total + ' 次套票', p.remaining, p.total, '已用 ' + (p.total - p.remaining) + ' 次 · 購買日期 ' + ymd(new Date(p.purchasedAt)) + (p.expiresAt ? ' · 有效期至 ' + ymd(new Date(p.expiresAt)) : ''))).join('')}
        ${packs.length ? '' : '<p class="sub" style="margin-top:14px">暫時未有套票。<button class="ul" data-a="goPacks" style="font-size:13px">查看套票價目</button></p>'}
        <div class="label" style="margin-top:32px">購買紀錄</div>
        <div style="margin-top:4px">${purchases.map(r => `<div class="line"><div style="flex:1;min-width:0"><div class="serif" style="font-size:16px;color:var(--espresso);line-height:1.25">${r.title}</div><div style="font-size:12px;color:var(--fg3);margin-top:4px">${ymd(r.t)} · ${r.ref}</div></div><div style="text-align:right;flex:none"><div style="font-size:13px;color:var(--espresso);font-weight:400">${r.amount}</div><div style="font-size:11px;color:var(--fg3);margin-top:4px">${r.method}</div></div></div>`).join('') || '<p class="sub" style="margin-top:14px">暫時未有紀錄。</p>'}</div></div>
      <div style="flex:1;min-height:60px"></div></div>`;
  }
  const purchases = S.bookings.map(b => { const o = DUR.find(x => x.id === b.dur), byPack = P.hasPack && b.dur === 60;
    return { t: b.bought || b.date, title: o.label + ' · ' + o.area, ref: b.id, amount: b.paid || (byPack ? '套票扣減 1 次' : '$' + (b.firstVisit ? o.first : o.single)), method: b.method || (byPack ? '套票' : 'Visa •••• 4242') }; });
  if (P.hasPack) purchases.push({ t: addDays(TODAY, -50), title: '5 次套票 · 60 分鐘 全身', ref: 'PK-0318', amount: money(DUR[2].pack5), method: 'Visa •••• 4242' });
  S.ownedPacks.forEach(k => { const o = DUR.find(x => x.id === k.dur); purchases.push({ t: k.bought, title: k.n + ' 次套票 · ' + o.label + ' ' + o.area, ref: k.id, amount: money(k.total), method: k.method }); });
  purchases.sort((a, b) => b.t - a.t);
  const noPack = !P.hasPack && S.ownedPacks.length === 0;
  return `<div class="screen">${top(backBtn('goBookFresh'), '套票及紀錄', '<button class="lnk" data-a="signOut">登出</button>')}${tabs('history', d)}
    <div class="pad" style="padding-top:26px"><div class="label">我的套票</div>
      ${P.hasPack ? packCard('60 分鐘 · 全身 · 5 次套票', d.credits, 5, '已用 ' + (5 - d.credits) + ' 次 · 有效期至 2027 年 6 月 9 日') : ''}
      ${S.ownedPacks.map(k => { const o = DUR.find(x => x.id === k.dur); return packCard(o.label + ' · ' + o.area + ' · ' + k.n + ' 次套票', k.n, k.n, '購買日期 ' + ymd(k.bought) + ' · 有效期 [待定]'); }).join('')}
      ${noPack ? '<p class="sub" style="margin-top:14px">暫時未有套票。<button class="ul" data-a="goPacks" style="font-size:13px">查看套票價目</button></p>' : ''}
      <div class="label" style="margin-top:32px">購買紀錄</div>
      <div style="margin-top:4px">${purchases.map(r => `<div class="line"><div style="flex:1;min-width:0"><div class="serif" style="font-size:16px;color:var(--espresso);line-height:1.25">${r.title}</div><div style="font-size:12px;color:var(--fg3);margin-top:4px">${ymd(r.t)} · ${r.ref}</div></div><div style="text-align:right;flex:none"><div style="font-size:13px;color:var(--espresso);font-weight:400">${r.amount}</div><div style="font-size:11px;color:var(--fg3);margin-top:4px">${r.method}</div></div></div>`).join('')}</div></div>
    <div style="flex:1;min-height:60px"></div></div>`;
};

V.mine = d => {
  const fmt = b => { const o = DUR.find(x => x.id === b.dur) || { label: b.dur + ' 分鐘', area: '', mins: b.dur }; return { ...b, o, end: b.end || mToT(tToM(b.time) + o.mins) }; };
  const upcoming = (LIVE ? S.live.upcoming : S.bookings.filter(b => b.status === 'upcoming').sort((a, b) => a.date - b.date || a.time.localeCompare(b.time))).map(fmt);
  const past = (LIVE ? S.live.past : S.bookings.filter(b => b.status === 'past')).map(fmt);
  const cancelB = (LIVE ? S.live.upcoming : S.bookings).find(b => b.id === S.cancelId);
  const livePacks = LIVE ? ((S.user && S.user.packs) || []).filter(p => p.remaining > 0) : [];
  return `<div class="screen">${top(backBtn('goBookFresh'), '我的預約', '<button class="lnk" data-a="signOut">登出</button>')}${tabs('mine', d)}
    ${LIVE ? livePacks.map(p => `<div class="pad" style="padding-top:10px">${packCard(p.minutes + ' 分鐘 · ' + p.area + ' · ' + p.total + ' 次套票', p.remaining, 0, (p.expiresAt ? '有效期至 ' + ymd(new Date(p.expiresAt)) + ' · ' : '') + '付款時選「套票扣減」')}</div>`).join('') : P.hasPack ? `<div class="pad" style="padding-top:10px">${packCard('Recovery · 5-session pack', d.credits, 0, '有效期至 2027 年 6 月 9 日 · 付款時選「套票扣減」')}</div>` : ''}
    <div class="pad" style="padding-top:26px"><div class="label">即將到來</div>
      ${upcoming.length ? '' : '<p class="sub" style="margin-top:14px">暫時未有預約。</p>'}
      <div style="display:flex;flex-direction:column;gap:12px;margin-top:12px">${upcoming.map(b => `<div class="card"><div style="display:flex;gap:16px;align-items:center">
        <div style="width:52px;text-align:center;flex:none"><div class="serif" style="font-size:32px;color:var(--espresso);line-height:1">${b.date.getDate()}</div><div style="font-size:10px;letter-spacing:.1em;color:var(--fg3);margin-top:4px">${b.date.getMonth() + 1}月</div></div>
        <div style="flex:1;min-width:0"><div class="serif" style="font-size:20px;color:var(--espresso);line-height:1.15">${b.o.label} · ${b.o.area}</div><div style="font-size:12px;color:var(--fg3);margin-top:5px">星期${WD[b.date.getDay()]} · ${b.time} – ${b.end}</div></div>
        <span class="badge"><i></i>已確認</span></div>
        <div style="display:flex;gap:8px;margin-top:14px;padding-top:14px;border-top:1px solid var(--border)">${btn('改期', 'reschedule', { v: 'sec', size: 'sm', full: false, arg: b.id })}${btn('取消', 'askCancel', { v: 'ghost', size: 'sm', full: false, arg: b.id })}</div></div>`).join('')}</div>
      <div class="label" style="margin-top:32px">過往</div>
      <div style="margin-top:4px">${past.map(b => `<div class="line" style="align-items:center"><div style="width:52px;text-align:center;flex:none"><div class="serif" style="font-size:22px;color:var(--fg2);line-height:1">${b.date.getDate()}</div><div style="font-size:10px;letter-spacing:.1em;color:var(--fg3);margin-top:3px">${b.date.getMonth() + 1}月</div></div>
        <div style="flex:1;min-width:0"><div class="serif" style="font-size:16px;color:var(--espresso)">${b.o.label} · ${b.o.area}</div><div style="font-size:12px;color:var(--fg3);margin-top:3px">星期${WD[b.date.getDay()]} · ${b.time}</div></div>
        <button class="ul" data-a="rebook" data-arg="${b.id}" style="font-size:11px;letter-spacing:.12em;white-space:nowrap">再次預約</button></div>`).join('')}</div></div>
    <div style="flex:1;min-height:60px"></div>
    ${cancelB ? `<button class="scrim" data-a="closeCancel" aria-label="關閉"></button><div class="sheet"><div class="serif" style="font-size:22px;color:var(--espresso)">取消這個預約？</div>
      <p class="sub" style="margin-top:10px">${dLabel(cancelB.date)} ${cancelB.time} 的預約。預約時間 12 小時前可免費取消；12 小時內不能取消，只可改期。</p>
      <div style="display:flex;flex-direction:column;gap:6px;margin-top:22px">${btn('保留預約', 'closeCancel')}${btn('確認取消', 'confirmCancel', { v: 'ghost', size: '' })}</div></div>` : ''}
  </div>`;
};

/* ---------- 渲染 ---------- */
const root = document.getElementById('app');
function render() {
  const active = document.activeElement, focusId = active && active.id, selStart = active && active.selectionStart;
  const d = derive();
  root.innerHTML = (S.toast ? `<div class="toast">${esc(S.toast)}</div>` : '') + V[S.screen](d);
  if (focusId) { const el = document.getElementById(focusId); if (el) { el.focus({ preventScroll: true }); try { if (selStart != null) el.setSelectionRange(selStart, selStart); } catch (e) {} } }
}
let lastScreen = S.screen;
root.addEventListener('click', e => {
  const el = e.target.closest('[data-a]'); if (!el || el.disabled) return;
  const fn = A[el.dataset.a]; if (!fn) return;
  fn(el.dataset.arg, el);
  if (S.screen !== lastScreen) { lastScreen = S.screen; window.scrollTo({ top: 0 }); }
});
root.addEventListener('input', e => {
  const m = e.target.dataset.m; if (!m) return;
  S[m] = m === 'otp' ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value;
  render();
});
render();

// 由 Stripe 付款頁返回：付款成功要等 Stripe 通知伺服器（通常數秒）才算確認
async function afterStripe(co, paid) {
  let saved = null; try { saved = JSON.parse(sessionStorage.getItem('ws_pay')); sessionStorage.removeItem('ws_pay'); } catch {}
  const restore = () => {
    if (!saved || String(saved.co) !== String(co) || !saved.date) return false;
    for (let i = 0; i <= ADVANCE + 1; i++) if (dKeyIdx(i) === saved.date) { S.dateIdx = i; S.slot = saved.slot; S.dur = saved.dur; return true; }
    return false;
  };
  if (!paid) {
    try { await api('/api/checkout/' + co + '/cancel', { method: 'POST' }); } catch {}
    clearSlots(); if (restore()) { S.slot = null; loadSlots(S.dateIdx); }
    set({ screen: 'book' }); flash('付款未完成，你未被收費，時段已放回');
    return;
  }
  set({ busy: true }); flash('正在確認付款…');
  let r = null;
  for (let i = 0; i < 15; i++) {
    try { r = await api('/api/checkout/' + co); } catch { r = null; }
    if (r && r.checkout.status !== 'pending') break;
    await new Promise(ok => setTimeout(ok, 2000));
  }
  S.busy = false; clearSlots();
  const st = r && r.checkout.status;
  if (r && r.user) S.user = { ...S.user, ...r.user };
  if (st === 'paid' && r.checkout.kind === 'pack') { loadMine(); set({ screen: 'history' }); flash('已購買套票 ' + (r.checkout.packRef || '')); }
  else if (st === 'paid') { loadMine(); const ok = restore(); set(ok ? { doneRef: r.checkout.bookingRef, donePay: '網上付款', doneTotal: money(r.checkout.amount), termsOk: false, screen: 'done' } : { screen: 'mine' }); if (!ok) flash('預約已確認 ' + (r.checkout.bookingRef || '')); }
  else if (st === 'refunded') { set({ screen: 'book', slot: null }); flash('此時段已被預約，款項會全數退回原本的付款方式'); }
  else if (st === 'pending') { set({ screen: 'mine' }); flash('付款確認需時較長，請稍後在「我的預約」查看，或 WhatsApp 9881 0801'); }
  else { set({ screen: 'book' }); flash('付款未完成，你未被收費'); }
}

// 啟動：讀取設定（價目、營業時間）及登入狀態
(async () => {
  try { const st = await api('/api/status'); CFG.google = !!st.google; } catch {}
  try {
    const cfg = await api('/api/config');
    LIVE = true;
    DUR = cfg.services.map(s => ({ id: s.minutes, mins: s.minutes, label: s.label, area: s.area, first: s.first, single: s.single, pack5: s.pack5, pack10: s.pack10 }));
    OPEN = tToM(cfg.hours.open); CLOSE = tToM(cfg.hours.close); STEP = cfg.hours.step; ADVANCE = cfg.hours.advanceDays; CANCEL_HOURS = cfg.policy.cancelHours;
    CFG.payments = !!cfg.payments; CFG.paymentsTest = !!cfg.paymentsTest;
    const bar = document.querySelector('.demo-bar');
    // 已接資料庫就不顯示頂部提示；只有用 Stripe 測試密鑰時提醒付款不是真的
    if (bar && CFG.paymentsTest) { bar.innerHTML = '測試模式 · 付款不會真正扣數'; bar.hidden = false; } else if (bar) bar.remove();
    // 今日已沒有可選時段（例如已過營業時間）就跳去明天
    const first = await loadSlots(S.dateIdx);
    if (first && !first.slots.some(x => x.max >= 30) && S.dateIdx === 0) { S.dateIdx = 1; loadSlots(1); }
  } catch { LIVE = false; const bar = document.querySelector('.demo-bar'); if (bar) bar.hidden = false; }
  let me = null; try { me = await api('/api/me'); } catch {}
  if (Q.get('auth_error')) flash('Google 登入未完成，請再試一次');
  if (me && me.user) {
    let resume = null;
    try { resume = JSON.parse(sessionStorage.getItem('ws_resume')); sessionStorage.removeItem('ws_resume'); } catch {}
    const u = LIVE ? { ...me.user, provider: 'google' } : fromServer(me.user);
    if (resume && Q.get('signed_in')) { Object.assign(S, resume); login(u); }
    else set({ user: u, name: u.name, phone: u.phone, email: u.email, notes: u.healthNotes || '' });
    if (LIVE) loadMine();
    if (LIVE && Q.get('co')) await afterStripe(Q.get('co'), !!Q.get('paid'));
  }
  ['paid', 'pay_cancelled', 'co'].forEach(k => Q.delete(k));
  { Q.delete('signed_in'); Q.delete('auth_error'); history.replaceState(null, '', location.pathname + (Q.toString() ? '?' + Q : '')); }
  render();
})();
})();
