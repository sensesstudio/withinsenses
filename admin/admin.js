/* 後台：所有資料來自 /admin/api/*（資料庫）。*/
window.WS = (() => {
'use strict';
const WD = ['日', '一', '二', '三', '四', '五', '六'];
const pad = n => String(n).padStart(2, '0');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tToM = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const mToT = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
const money = n => '$' + Number(n || 0).toLocaleString('en-US');
const D = s => new Date(s + 'T12:00:00');                       // 'YYYY-MM-DD' -> 當地中午，避免時區偏移
const key = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const addDays = (s, n) => { const x = D(s); x.setDate(x.getDate() + n); return key(x); };
const md = s => { const d = D(s); return (d.getMonth() + 1) + '月' + d.getDate() + '日'; };
const mdw = s => md(s) + '（' + WD[D(s).getDay()] + '）';
const ymd = s => { const d = new Date(s); return d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日'; };
const PAY = { pack: '套票扣減', cash: '現金', card_in_store: '店內刷卡', payme: 'PayMe', fps: 'FPS', unpaid: '未付款', complimentary: 'Complimentary（免費）', card: '信用卡（網上）', online: '網上付款（Stripe）', first: '首次體驗價' };
const payLabel = b => (PAY[b.payment] || b.payment || '—') + (b.amount ? ' · ' + money(b.amount) : '');
const STATUS = { confirmed: '已確認', completed: '已完成', cancelled: '已取消', no_show: '缺席' };
const PM_ICON = {
  online: '<svg viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20M6 15h4"/></svg>',
  card_in_store: '<svg viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20M15 15h3"/></svg>',
  cash: '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M5 9h.01M19 15h.01"/></svg>',
  payme: '<svg viewBox="0 0 24 24"><rect x="5" y="2" width="14" height="20" rx="3"/><path d="M10 18h4"/></svg>',
  fps: '<svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
  pack: '<svg viewBox="0 0 24 24"><path d="M4 7h16v12H4zM4 11h16M9 7V5a3 3 0 0 1 6 0v2"/></svg>',
  unpaid: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg>',
  complimentary: '<svg viewBox="0 0 24 24"><path d="M20 12v9H4v-9M2 7h20v5H2zM12 7v14M12 7s-1.5-5-5-3 5 3 5 3zM12 7s1.5-5 5-3-5 3-5 3z"/></svg>',
};
const PM_LABEL = { complimentary: 'Complimentary', online: '網上付款', card_in_store: '店內刷卡', cash: '現金', payme: 'PayMe', fps: 'FPS', pack: '套票', unpaid: '未付款' };
const pmChip = m => `<span class="pm" title="${PM_LABEL[m] || m}">${PM_ICON[m] || ''}${PM_LABEL[m] || m}</span>`;
const $ = id => document.getElementById(id);
async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { location.href = '/admin/login'; throw new Error('login'); }
  if (!r.ok) throw Object.assign(new Error(j.error || r.status), { code: j.error, detail: j.detail });
  return j;
}
const ERR = { mindbody_not_configured: 'Mindbody 未設定：請在 Railway 加入 MINDBODY_API_KEY、MINDBODY_SITE_ID、MINDBODY_STAFF_USER、MINDBODY_STAFF_PASS', import_running: '已有匯入在進行中', customer_required: '請填姓名及電話（至少 8 位數字）', bad_email: '電郵格式不正確', room_taken: '該房間／床位此時段已被佔用，請選另一個', last_room: '至少要保留一個房間或床位', forbidden: '你的帳戶沒有此權限', bad_username: '登入名只可用英文、數字、點、底線或連字號（2 至 30 位）', bad_role: '角色不正確', weak_password: '密碼至少 8 位', username_taken: '登入名已被使用', wrong_password: '現時密碼不正確', self_demote: '不能把自己的角色降級', self_disable: '不能停用自己的帳戶', last_owner: '至少要保留一個老闆帳戶', env_account: '此帳戶由 Railway 變數設定，請在資料庫建立帳戶後再改密碼', pack5_discount: '5 次套票折扣不可多於單次價 15%', pack10_discount: '10 次套票折扣不可多於單次價 25%', bad_price: '價錢要是整數', bad_hours: '營業時間不正確', bad_policy: '小時數不正確', last_service: '至少要保留一款療程', no_staff: '該時段沒有治療師當值', therapist_unavailable: '該治療師此時段不當值（可在更表頁修改）', pack_locked: '套票預約不能改療程長度，請先取消再重新預約', name_required: '請填名字', bad_date: '日期不正確', slot_taken: '此時段已有預約（只有一間房）', outside_hours: '不在營業時間內或超過關門時間', in_past: '時間已過', too_far_ahead: '超出可預約日數', no_pack_credit: '此客人沒有可用的套票餘額', customer_required: '請填客人姓名及電話', not_confirmed: '此預約已不是「已確認」狀態', db_not_ready: '資料庫未連接' };
const toastEl = (() => { const t = document.createElement('div'); t.className = 'toast'; t.style.display = 'none'; t.style.position = 'fixed'; document.body.appendChild(t); return t; })();
let toastT; function toast(msg) { toastEl.textContent = msg; toastEl.style.display = ''; clearTimeout(toastT); toastT = setTimeout(() => toastEl.style.display = 'none', 2800); }
const fail = e => toast(ERR[e.code] || (e.detail ? e.code + '：' + e.detail : '未能完成，請再試一次'));
let META = null; const meta = async () => META || (META = await api('/admin/api/meta'));
// 依角色隱藏沒有權限的選單項目
(() => { const me = window.WS_ME; if (!me) return; const PERM_OF = { '/admin': 'calendar', '/admin/clients': 'clients', '/admin/therapists': 'therapists', '/admin/payments': 'payments', '/admin/packs': 'packs', '/admin/pricing': 'pricing', '/admin/notifications': 'notifications', '/admin/reports': 'reports', '/admin/staff': 'staff' };
  document.querySelectorAll('.menu a').forEach(a => { const perm = PERM_OF[a.getAttribute('href')]; if (perm && !me.perms.includes(perm)) a.remove(); });
  const rb = document.getElementById('rolebadge'); if (rb) rb.textContent = '· ' + me.roleLabel; })();
const today = () => { const d = new Date(); return key(d); };
const monday = s => addDays(s, -((D(s).getDay() + 6) % 7));
const whenShort = s => { const d = new Date(s); return md(key(d)) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
/** WhatsApp 確認訊息連結：開啟 WhatsApp 並預填訊息，員工按發送即可 */
const waLink = (e, M) => { let ph = String(e.phone || '').replace(/\D/g, ''); if (ph.length === 8) ph = '852' + ph;
  const msg = `Senses Studio 預約確認\n\n${e.customer} 你好，你的預約已確認：\n\n預約編號：${e.ref}\n療程：${e.minutes} 分鐘 · ${e.area}\n日期：${mdw(e.date)}\n時間：${e.time} – ${e.end}\n地點：18/F, One Humphrey's, 1-2A Humphrey's Avenue, Tsim Sha Tsui (TST MTR Exit A2)\n\n預約時間 ${M.policy ? M.policy.cancelHours : 12} 小時前可免費改期或取消。如有任何問題，歡迎回覆此訊息。\n\nWithin Senses - Recovery Massage`;
  return 'https://wa.me/' + ph + '?text=' + encodeURIComponent(msg); };
const thClass = (b, meta) => b.therapistId ? 'T' + Math.max(0, meta.therapists.findIndex(t => String(t.id) === String(b.therapistId))) % 4 : 'none';
const thColor = i => ['--blush', '--almond', '--sand', '--sage-bg'][i % 4];

/* ---------- 時段選擇器（新增／改期共用） ---------- */
async function slotOptions(date, minutes, ignoreId) {
  const r = await api('/admin/api/availability?date=' + date + (ignoreId ? '&ignore=' + ignoreId : ''));
  return r.slots.filter(s => s.max >= minutes).map(s => s.time);
}

/* ---------- 預約日曆 ---------- */
function calendar() {
  let weekStart = monday(today()), sel = null, data = null, mode = 'view'; // mode: view | new | move | confirm
  let view = ['list', 'day'].includes(localStorage.getItem('ws_cal_view')) ? localStorage.getItem('ws_cal_view') : 'week'; // week | day | list
  let dayCursor = today();
  let pending = null; // 拖放／拉長後等待確認：{ booking, date, time, minutes }
  let dayCache = {};  // date -> availability（拖放時即時判斷）
  const avail = async (date, ignoreId) => { const k = date + ':' + ignoreId; if (!dayCache[k]) dayCache[k] = api('/admin/api/availability?date=' + date + '&ignore=' + ignoreId).catch(() => ({ slots: [] })); return dayCache[k]; };
  let preNew = new URLSearchParams(location.search).get('new'); if (preNew) { mode = 'new'; history.replaceState(null, '', '/admin'); }
  let preSlot = null; // 點空白格：{ date, time } 預先填入新增預約表格
  const draw = async () => {
    const M = await meta(); dayCache = {};
    const dayMode = view === 'day';
    data = await api(dayMode ? '/admin/api/calendar?from=' + dayCursor + '&days=1' : '/admin/api/calendar?from=' + weekStart + '&days=7');
    const evs = data.bookings;
    $('range').textContent = dayMode ? mdw(dayCursor) + (dayCursor === data.today ? ' · 今日' : '') : md(weekStart) + ' – ' + md(addDays(weekStart, 6));
    $('n-week').textContent = evs.filter(e => e.status === 'confirmed').length; $('n-week').nextElementSibling.textContent = dayMode ? '當日預約' : '本週預約';
    $('n-today').textContent = evs.filter(e => e.date === data.today && e.status === 'confirmed').length;
    $('n-un').textContent = evs.filter(e => !e.therapistId && e.status === 'confirmed').length;
    const open = tToM(M.hours.open), close = tToM(M.hours.close), H = (close - open) / 60;
    let h = '<div></div>';
    const colDefs = dayMode ? M.rooms.map(r => ({ date: dayCursor, room: r })) : Array.from({ length: 7 }, (_, i) => ({ date: addDays(weekStart, i), room: null }));
    for (const cd of colDefs) { const d = cd.date, t = d === data.today; h += cd.room ? `<div class="dh"><small>${evs.filter(e => e.roomId === cd.room.id && e.status === 'confirmed').length} 個預約</small><b style="font-size:15px">${esc(cd.room.name)}</b></div>` : `<div class="dh"><small>週${WD[D(d).getDay()]}${t ? ' · 今日' : ''}</small><b class="${t ? 'today' : ''}">${D(d).getDate()}</b></div>`; }
    h += `<div class="hours" style="height:${H * 60}px">` + Array.from({ length: H + 1 }, (_, i) => `<div style="top:${i * 60}px">${mToT(open + i * 60)}</div>`).join('') + '</div>';
    $('grid').style.gridTemplateColumns = dayMode ? `56px repeat(${Math.max(1, M.rooms.length)}, minmax(0, 1fr))` : '';
    for (const cd of colDefs) {
      const d = cd.date;
      const dayEvs = evs.filter(e => e.date === d && (!cd.room || e.roomId === cd.room.id)).sort((a, b) => a.time.localeCompare(b.time) || b.minutes - a.minutes);
      // 同一時段多個房間的預約並排顯示：把重疊的預約分組，組內分欄
      const lanes = new Map(); let cluster = [], clusterEnd = -1;
      const flush = () => { const n = Math.max(1, ...cluster.map(x => x.lane + 1)); cluster.forEach(x => lanes.set(x.e.id, { lane: x.lane, n })); cluster = []; };
      for (const e of dayEvs) { const s0 = tToM(e.time), e0 = s0 + e.minutes; if (cluster.length && s0 >= clusterEnd) flush(); const used = cluster.filter(x => x.end > s0).map(x => x.lane); let lane = 0; while (used.includes(lane)) lane++; cluster.push({ e, lane, end: e0 }); clusterEnd = Math.max(clusterEnd, e0); }
      if (cluster.length) flush();
      h += `<div class="col ${d === data.today && !cd.room ? 'today' : ''}" style="height:${H * 60}px" data-date="${d}" ${cd.room ? `data-room="${cd.room.id}"` : ''} title="點空白位置替客人新增預約">` + dayEvs.map(e => {
        const top = tToM(e.time) - open, hgt = e.minutes, done = e.status !== 'confirmed', L = lanes.get(e.id) || { lane: 0, n: 1 }, narrow = L.n > 1;
        const pos = narrow ? `left:calc(${L.lane / L.n * 100}% + 3px);width:calc(${100 / L.n}% - 5px);right:auto;` : '';
        return `<a href="#" class="ev ${thClass(e, M)} ${sel && String(sel.id) === String(e.id) ? 'sel' : ''} ${narrow ? 'narrow' : ''}" data-id="${e.id}" style="top:${top}px;height:${hgt}px;${pos}padding:${hgt <= 30 ? '5px 6px' : '7px 8px'};${done ? 'opacity:.5' : ''}" title="${esc(e.customer)} · ${e.room || ''}${done ? '' : ' · 拖動改時間；拉底邊改療程長度'}">
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><b>${e.time}</b> ${esc(e.customer)}</div>${hgt >= 45 ? `<div class="m">${narrow ? '' : e.minutes + ' 分鐘' + (cd.room ? '' : ' · ')}${cd.room ? '' : esc(e.room || '')}${done ? ' · ' + STATUS[e.status] : ''}</div>` : ''}${hgt >= 60 ? (e.therapist ? `<div class="m">${esc(e.therapist)}</div>` : '<div class="u">未編配</div>') : ''}${done ? '' : '<div class="rs"></div>'}</a>`;
      }).join('') + '</div>';
    }
    $('grid').innerHTML = h;
    drawList(evs, M);
    $('legend').innerHTML = M.therapists.map((t, i) => `<span><i style="background:var(${thColor(i)})"></i>${esc(t.name)}</span>`).join('') + '<span><i style="background:var(--ivory);border:1.5px dashed var(--rust)"></i>未編配治療師</span>' + `<span style="margin-left:auto">${M.rooms.length} 個資源（${M.rooms.map(r => esc(r.name)).join('、')}）· 拖動改時間，日視圖可拖到另一欄換房，改前會先確認</span>`;
    $('grid').querySelectorAll('.ev').forEach(a => { a.onclick = ev => { ev.preventDefault(); if (a.dataset.dragged) { delete a.dataset.dragged; return; } sel = evs.find(x => String(x.id) === a.dataset.id); mode = 'view'; pending = null; drawDetail(); }; });
    bindDrag(evs, M, open, close);
    $('grid').querySelectorAll('.col').forEach(col => col.onclick = ev => {
      if (ev.target.closest('.ev') || ev.target.classList.contains('dragghost')) return;
      const r = col.getBoundingClientRect(); let m = open + Math.floor((ev.clientY - r.top) / M.hours.step) * M.hours.step; m = Math.max(open, Math.min(close - M.hours.step, m));
      const date = col.dataset.date; if (date < data.today || (date === data.today && m <= tToM(new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Hong_Kong', hour: '2-digit', minute: '2-digit' })))) return toast('此時間已過');
      preSlot = { date, time: mToT(m), roomId: col.dataset.room ? Number(col.dataset.room) : null }; sel = null; pending = null; mode = 'new'; drawDetail();
    });
    if (sel) sel = evs.find(x => String(x.id) === String(sel.id)) || null;
    drawDetail();
  };
  /* 列表檢視：每日一個表格 */
  const drawList = (evs, M) => {
    const box = $('list'); if (!box) return;
    const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
    box.innerHTML = days.map(d => { const rows = evs.filter(e => e.date === d).sort((a, b) => a.time.localeCompare(b.time)); const t = d === data.today;
      return `<section class="lv-day"><h3 class="${t ? 'today' : ''}">${mdw(d)}${t ? '<small>今日</small>' : ''}<small>${rows.filter(e => e.status === 'confirmed').length} 個預約${rows.some(e => e.status === 'confirmed' && !e.therapistId) ? ' · <span style="color:var(--rust)">有未編配</span>' : ''}</small></h3>
        ${rows.length ? `<table class="lv"><thead><tr><th scope="col">時間</th><th scope="col">客人</th><th scope="col">電話</th><th scope="col">療程</th><th scope="col">房間／床位</th><th scope="col">治療師</th><th scope="col">付款</th><th scope="col">狀態</th><th scope="col">備註</th></tr></thead><tbody>
          ${rows.map(e => { const done = e.status !== 'confirmed', i = M.therapists.findIndex(x => String(x.id) === String(e.therapistId)); return `<tr data-id="${e.id}" class="${sel && String(sel.id) === String(e.id) ? 'sel' : ''}"><th scope="row" class="${done ? 'done' : ''}" style="font-weight:400">${e.time} – ${e.end}</th><td class="${done ? 'done' : ''}">${esc(e.customer)}</td><td class="muted ${done ? 'done' : ''}">${esc(e.phone)}</td><td class="${done ? 'done' : ''}">${e.minutes} 分鐘 · ${e.area}</td><td class="${done ? 'done' : ''}">${esc(e.room || '—')}</td>
            <td class="${done ? 'done' : ''}">${e.therapist ? `<i class="dot" style="background:var(${thColor(Math.max(0, i))})"></i>${esc(e.therapist)}` : done ? '—' : '<span class="warn">未編配</span>'}</td><td class="${done ? 'done' : ''}">${pmChip(e.payment)}</td><td class="${e.status === 'confirmed' ? 'ok' : 'muted'}">${STATUS[e.status]}</td><td class="muted" style="white-space:normal;max-width:220px;font-size:12px">${esc((e.healthNotes || '').slice(0, 60))}</td></tr>`; }).join('')}</tbody></table>` : '<div class="lv-empty">沒有預約</div>'}</section>`; }).join('');
    box.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => { sel = evs.find(x => String(x.id) === tr.dataset.id); mode = 'view'; pending = null; box.querySelectorAll('tr.sel').forEach(x => x.classList.remove('sel')); tr.classList.add('sel'); $('grid').querySelectorAll('.ev').forEach(a => a.classList.toggle('sel', a.dataset.id === tr.dataset.id)); drawDetail(); });
  };
  const applyView = () => { $('grid').hidden = view === 'list'; $('list').hidden = view !== 'list'; $('legend').hidden = view === 'list'; $('view').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === view))); localStorage.setItem('ws_cal_view', view); };
  $('view').querySelectorAll('button').forEach(b => b.onclick = () => { const was = view; view = b.dataset.v; applyView(); if ((was === 'day') !== (view === 'day')) { if (view === 'day' && (dayCursor < weekStart || dayCursor > addDays(weekStart, 6))) dayCursor = weekStart === monday(today()) ? today() : weekStart; if (view !== 'day') weekStart = monday(dayCursor); draw().catch(fail); } });
  applyView();
  /* 拖放（改日期／時間）及拉長縮短（改療程），放手後只顯示確認，按「確認」才寫入 */
  const bindDrag = (evs, M, open, close) => {
    const grid = $('grid'); const cols = [...grid.querySelectorAll('.col')]; if (!cols.length) return;
    const STEP = M.hours.step, services = M.services.map(s => s.minutes).sort((a, b) => a - b);
    let ghost = null, drag = null;
    const colAt = x => cols.find(c => { const r = c.getBoundingClientRect(); return x >= r.left && x < r.right; });
    const show = (col, top, hgt, text, bad) => { if (!ghost) { ghost = document.createElement('div'); ghost.className = 'dragghost'; } if (ghost.parentNode !== col) col.appendChild(ghost); ghost.style.top = top + 'px'; ghost.style.height = hgt + 'px'; ghost.textContent = text; ghost.classList.toggle('bad', !!bad); };
    const roomCache = {};
    const okAt = async (e, date, m, mins, room) => {
      const a = await avail(date, e.id); const sl = a.slots.find(x => x.time === mToT(m)); if (!(sl && !sl.past)) return false;
      if (!room) return sl.max >= mins;
      // 日視圖：要該資源本身有空，並且有治療師當值
      const k = [date, mToT(m), mins, e.id].join('|'); if (!roomCache[k]) roomCache[k] = api('/admin/api/rooms/free?date=' + date + '&time=' + mToT(m) + '&minutes=' + mins + '&ignore=' + e.id).then(r => r.rooms.map(x => x.id)).catch(() => []);
      const free = await roomCache[k]; return free.includes(room) && !sl.noStaff && m + mins <= close;
    };
    grid.querySelectorAll('.ev').forEach(el => {
      const e = evs.find(x => String(x.id) === el.dataset.id); if (!e || e.status !== 'confirmed') return;
      el.addEventListener('pointerdown', ev => {
        if (ev.button !== 0) return;
        const resize = ev.target.classList.contains('rs');
        drag = { e, el, resize, x0: ev.clientX, y0: ev.clientY, m0: tToM(e.time), moved: false, date: e.date, m: tToM(e.time), mins: e.minutes, room: el.parentNode.dataset.room ? Number(el.parentNode.dataset.room) : null, ok: false };
        el.setPointerCapture(ev.pointerId); ev.preventDefault();
      });
      el.addEventListener('pointermove', async ev => {
        if (!drag || drag.el !== el) return;
        const dy = ev.clientY - drag.y0, dx = ev.clientX - drag.x0;
        if (!drag.moved && Math.abs(dy) < 4 && Math.abs(dx) < 4) return;
        drag.moved = true; el.classList.add('drag'); el.dataset.dragged = '1';
        let col = drag.resize ? el.parentNode : (colAt(ev.clientX) || el.parentNode);
        if (drag.resize) {
          let mins = Math.round((drag.e.minutes + dy) / STEP) * STEP; mins = Math.max(services[0], Math.min(services[services.length - 1], mins));
          const fit = services.includes(mins) ? mins : services.reduce((p, c) => Math.abs(c - mins) < Math.abs(p - mins) ? c : p);
          drag.mins = fit; drag.date = drag.e.date; drag.m = drag.m0;
        } else {
          let m = Math.round((drag.m0 + dy) / STEP) * STEP; m = Math.max(open, Math.min(close - STEP, m));
          drag.m = m; drag.date = col.dataset.date; drag.mins = drag.e.minutes; drag.room = col.dataset.room ? Number(col.dataset.room) : null;
        }
        const same = drag.date === drag.e.date && drag.m === drag.m0 && drag.mins === drag.e.minutes && (!drag.room || drag.room === drag.e.roomId);
        drag.ok = same ? true : await okAt(drag.e, drag.date, drag.m, drag.mins, drag.room);
        if (!drag || drag.el !== el) return;
        show(col, drag.m - open, drag.mins, `${mToT(drag.m)} – ${mToT(drag.m + drag.mins)} · ${drag.mins} 分鐘${drag.ok ? '' : ' · 不可用'}`, !drag.ok);
      });
      const finish = ev => {
        if (!drag || drag.el !== el) return;
        const d = drag; drag = null; el.classList.remove('drag'); if (ghost) { ghost.remove(); ghost = null; }
        if (!d.moved) return;
        setTimeout(() => delete el.dataset.dragged, 0);
        const roomChanged = !!(d.room && d.room !== d.e.roomId);
        const same = d.date === d.e.date && d.m === d.m0 && d.mins === d.e.minutes && !roomChanged;
        if (same) return;
        if (!d.ok) { toast('該位置不可用（該資源已被佔用、沒有治療師當值或超出營業時間）'); return; }
        sel = d.e; pending = { booking: d.e, date: d.date, time: mToT(d.m), minutes: d.mins, roomId: roomChanged ? d.room : null }; mode = 'confirm'; drawDetail();
      };
      el.addEventListener('pointerup', finish); el.addEventListener('pointercancel', finish);
    });
  };
  const drawConfirm = async (box, M) => {
    const { booking: e, date, time, minutes, roomId } = pending, end = mToT(tToM(time) + minutes);
    const changes = [];
    if (roomId) changes.push(['房間／床位', esc(e.room || '—') + ' → ' + esc((M.rooms.find(r => r.id === roomId) || {}).name || '')]);
    if (date !== e.date) changes.push(['日期', mdw(e.date) + ' → ' + mdw(date)]);
    if (time !== e.time) changes.push(['時間', e.time + ' → ' + time]);
    if (minutes !== e.minutes) changes.push(['療程', e.minutes + ' 分鐘 → ' + minutes + ' 分鐘']);
    const packNote = minutes !== e.minutes && e.payment === 'pack' ? '<p class="warnp">此預約以套票扣減，套票綁定療程長度，不能改長度。</p>' : '';
    const th = e.therapistId ? await api('/admin/api/therapists/available?date=' + date + '&time=' + time + '&minutes=' + minutes).then(r => r.ids.includes(e.therapistId)).catch(() => true) : true;
    box.innerHTML = `<div class="label">確認改動 · ${e.ref}</div><h2 class="serif" style="font-weight:400;font-size:26px;color:var(--espresso);margin:10px 0 2px">${esc(e.customer)}</h2><div class="muted">${esc(e.phone)}</div>
      <div class="confirm"><div class="kvs" style="margin-top:0">${changes.map(([k, v]) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`).join('')}<div class="kv"><span>新安排</span><span>${mdw(date)} ${time} – ${end}</span></div></div>
        ${th ? '' : `<p class="warnp">${esc(e.therapist)} 新時段不當值，確認後會變成「未編配」。</p>`}${packNote}
        <div style="margin-top:16px;display:flex;gap:8px"><button class="btn sm" id="cf-ok" ${packNote ? 'disabled' : ''}>確認改動</button><button class="btn ghost sm" id="cf-x">取消</button></div></div>
      <p class="note">尚未寫入。按「確認改動」才會更改預約。</p>`;
    $('cf-x').onclick = () => { pending = null; mode = 'view'; drawDetail(); };
    $('cf-ok').onclick = () => { const body = {}; if (date !== e.date || time !== e.time) { body.date = date; body.time = time; } if (minutes !== e.minutes) body.minutes = minutes; if (roomId) body.roomId = roomId;
      api('/admin/api/bookings/' + e.id, { method: 'PATCH', body }).then(r => { pending = null; mode = 'view'; toast(r.therapistDropped ? '已更改，治療師改為未編配' : '已更改'); draw(); }).catch(fail); };
  };
  const drawDetail = async () => {
    const M = await meta(), box = $('detail');
    if (mode === 'new') return drawNew(box, M);
    if (mode === 'confirm' && pending) return drawConfirm(box, M);
    if (!sel) { box.innerHTML = `<div class="label">已選預約</div><p class="note" style="font-size:13px;margin-top:14px">點日曆上的預約查看詳情，或按「新增預約」替客人落單。</p>`; return; }
    const e = sel;
    if (mode === 'move') return drawMove(box, M, e);
    const okTh = e.status === 'confirmed' ? await api('/admin/api/therapists/available?date=' + e.date + '&time=' + e.time + '&minutes=' + e.minutes).then(r => r.ids).catch(() => M.therapists.map(t => t.id)) : [];
    const okRooms = e.status === 'confirmed' ? await api('/admin/api/rooms/free?date=' + e.date + '&time=' + e.time + '&minutes=' + e.minutes + '&ignore=' + e.id).then(r => r.rooms.map(x => x.id)).catch(() => []) : [];
    box.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px"><div class="label">已選預約</div><span class="badge" ${e.status !== 'confirmed' ? 'style="background:var(--sand);color:var(--taupe)"' : ''}><i></i>${STATUS[e.status]}</span></div>
      <h2 class="serif" style="font-weight:400;font-size:30px;line-height:1.1;color:var(--espresso);margin:12px 0 4px">${esc(e.customer)}</h2><div class="muted">${esc(e.phone)}</div>
      <div class="kvs">${[['預約編號', `<span style="letter-spacing:.06em">${e.ref}</span>`], ['療程', `${e.minutes} 分鐘 · ${e.area}`], ['房間／床位', e.status === 'confirmed' ? `<select id="rm" style="height:30px;font-size:12px;padding:0 6px;border-radius:8px;border:1px solid var(--linen);background:var(--ivory);font:inherit;color:var(--espresso)">${M.rooms.map(r => `<option value="${r.id}" ${r.id === e.roomId ? 'selected' : ''} ${okRooms.includes(r.id) || r.id === e.roomId ? '' : 'disabled'}>${esc(r.name)}${okRooms.includes(r.id) || r.id === e.roomId ? '' : '（已佔用）'}</option>`).join('')}</select>` : esc(e.room || '—')], ['日期', mdw(e.date)], ['時間', `${e.time} – ${e.end}`], ['付款', e.status === 'cancelled' ? payLabel(e) : `<span id="pay-view">${payLabel(e)} <button class="ul" id="pay-edit" style="font-size:11px;margin-left:6px">改</button></span><span id="pay-form" hidden style="display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end"><select id="pay-m" style="height:30px;font:inherit;font-size:12px;border-radius:8px;border:1px solid var(--linen);background:var(--ivory);padding:0 6px">${['cash', 'card_in_store', 'payme', 'fps', 'online', 'complimentary', 'unpaid'].map(k => `<option value="${k}" ${k === e.payment ? 'selected' : ''}>${PAY[k]}</option>`).join('')}${e.payment === 'pack' ? '<option value="pack" selected>套票扣減</option>' : ''}</select><input id="pay-a" type="number" min="0" step="1" value="${e.amount || 0}" style="width:80px;height:30px;font:inherit;font-size:12px;border-radius:8px;border:1px solid var(--linen);background:var(--ivory);padding:0 8px"><button class="btn sm" id="pay-ok" style="height:30px;padding:0 12px">儲存</button><button class="btn ghost sm" id="pay-x" style="height:30px;padding:0 8px">取消</button></span>`], ['來源', e.source === 'staff' ? '員工代訂' + (e.createdBy ? ' · ' + esc(e.createdBy) : '') : '網上預約（客人自行）']].map(([k, v]) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`).join('')}</div>
      <div class="sec"><div class="field"><label for="th">治療師</label><select id="th" ${e.status !== 'confirmed' ? 'disabled' : ''}><option value="">未編配</option>${M.therapists.map(t => `<option value="${t.id}" ${String(t.id) === String(e.therapistId) ? 'selected' : ''} ${okTh.includes(t.id) || String(t.id) === String(e.therapistId) ? '' : 'disabled'}>${esc(t.name)}${okTh.includes(t.id) ? '' : '（不當值）'}</option>`).join('')}</select></div>
        ${e.therapistId || e.status !== 'confirmed' ? '' : '<p class="warnp">此預約尚未編配治療師。</p>'}</div>
      <div class="sec"><div class="label">健康及注意事項</div><p class="note" style="font-size:13px;margin-top:8px">${e.healthNotes ? esc(e.healthNotes) : '客人未有填寫。'}</p></div>
      ${e.status === 'confirmed' ? `<div style="margin-top:24px;display:flex;flex-wrap:wrap;gap:8px"><button class="btn sec sm" id="b-move">改期</button><button class="btn sec sm" id="b-done">已完成</button><button class="btn ghost sm" id="b-noshow">缺席</button><button class="btn ghost sm" id="b-cancel">取消預約</button></div>
      <p class="note">客人自行取消限預約 12 小時前；員工在此操作不受限制。取消會退回套票次數。</p>` : ''}
      ${e.status === 'confirmed' ? `<div class="sec"><div class="label">發送確認</div>
        <div style="margin-top:10px;display:flex;flex-wrap:wrap;gap:8px"><a class="btn sec sm" id="b-wa" href="${waLink(e, M)}" target="_blank" rel="noopener" style="text-decoration:none">Send WhatsApp Confirmation</a><button class="btn sec sm" id="b-em" ${e.email ? '' : 'disabled title="客人沒有電郵"'}>Send e-mail confirmation</button></div>
        <p class="note" style="font-size:12px;margin-top:8px">${e.whatsappConfirmedAt ? 'WhatsApp 已發 ' + whenShort(e.whatsappConfirmedAt) : 'WhatsApp 未發'} · ${e.emailConfirmedAt ? '電郵已寄 ' + whenShort(e.emailConfirmedAt) : e.email ? '電郵未寄' : '客人沒有電郵'}</p></div>` : ''}
      <a href="/admin/clients/${e.customerId}" class="ul" style="display:inline-block;margin-top:16px">查看客戶檔案</a>`;
    const patch = body => api('/admin/api/bookings/' + e.id, { method: 'PATCH', body }).then(draw).catch(fail);
    if ($('b-wa')) { $('b-wa').onclick = () => { api('/admin/api/bookings/' + e.id + '/confirmation', { method: 'POST', body: { channel: 'whatsapp' } }).then(r => { sel = r.booking; drawDetail(); }).catch(() => {}); };
      $('b-em').onclick = () => { $('b-em').disabled = true; api('/admin/api/bookings/' + e.id + '/confirmation', { method: 'POST', body: { channel: 'email' } }).then(r => { toast({ sent: '確認電郵已寄出', failed: '寄送失敗：' + (r.error || ''), skipped: 'SMTP 未設定，電郵只記錄未寄出' }[r.status] || r.status); sel = r.booking; drawDetail(); }).catch(e => { $('b-em').disabled = false; fail(e); }); }; }
    $('th').onchange = ev => patch({ therapistId: ev.target.value || null });
    if ($('pay-edit')) { $('pay-edit').onclick = () => { $('pay-view').hidden = true; $('pay-form').hidden = false; }; $('pay-x').onclick = () => { $('pay-form').hidden = true; $('pay-view').hidden = false; };
      $('pay-m').onchange = () => { const v = $('pay-m').value; if (v === 'complimentary' || v === 'pack') $('pay-a').value = 0; $('pay-a').readOnly = v === 'complimentary' || v === 'pack'; };
      $('pay-ok').onclick = () => { const payment = $('pay-m').value; if (payment === 'pack' && e.payment !== 'pack') return toast('套票扣減請在取消後重新以套票預約'); if (e.payment === 'pack' && payment !== 'pack' && !confirm('此預約原本用套票扣減。改為其他付款方式不會自動退回套票次數，如需退回請在客戶檔案調整。繼續？')) return;
        api('/admin/api/bookings/' + e.id, { method: 'PATCH', body: { payment, amount: payment === 'complimentary' || payment === 'pack' ? 0 : Number($('pay-a').value) || 0 } }).then(() => { toast('已更新付款'); draw(); }).catch(fail); }; }
    if ($('rm')) $('rm').onchange = ev => patch({ roomId: Number(ev.target.value) });
    if ($('b-move')) { $('b-move').onclick = () => { mode = 'move'; drawDetail(); }; $('b-done').onclick = () => patch({ status: 'completed' }); $('b-noshow').onclick = () => confirm('標記為缺席？') && patch({ status: 'no_show' });
      $('b-cancel').onclick = () => confirm(`取消 ${e.customer} ${mdw(e.date)} ${e.time} 的預約？`) && patch({ status: 'cancelled' }); }
  };
  const drawMove = async (box, M, e) => {
    box.innerHTML = `<div class="label">改期 · ${e.ref}</div><h2 class="serif" style="font-weight:400;font-size:24px;color:var(--espresso);margin:10px 0 4px">${esc(e.customer)}</h2><div class="muted">原定 ${mdw(e.date)} ${e.time} · ${e.minutes} 分鐘</div>
      <div class="kvs"><div class="field"><label for="mv-date">新日期</label><input id="mv-date" type="date" value="${e.date}" min="${today()}"></div><div class="field"><label for="mv-time">新時間</label><select id="mv-time"></select></div></div>
      <div style="margin-top:20px;display:flex;gap:8px"><button class="btn sm" id="mv-ok">確認改期</button><button class="btn ghost sm" id="mv-x">返回</button></div>`;
    const fill = async () => { const opts = await slotOptions($('mv-date').value, e.minutes, e.id).catch(() => []); $('mv-time').innerHTML = opts.map(t => `<option ${t === e.time ? 'selected' : ''}>${t}</option>`).join('') || '<option value="">當日沒有空位</option>'; };
    $('mv-date').onchange = fill; await fill();
    $('mv-x').onclick = () => { mode = 'view'; drawDetail(); };
    $('mv-ok').onclick = () => { if (!$('mv-time').value) return; api('/admin/api/bookings/' + e.id, { method: 'PATCH', body: { date: $('mv-date').value, time: $('mv-time').value } }).then(() => { mode = 'view'; toast('已改期'); draw(); }).catch(fail); };
  };
  const drawNew = async (box, M) => {
    box.innerHTML = `<div class="label">新增預約（員工代訂）</div>
      <div class="kvs" style="margin-top:14px">
        <div class="field"><label for="n-q">客人</label><input id="n-q" placeholder="搜尋姓名或電話；找不到會新增客人" autocomplete="off"><div id="n-hits" style="margin-top:6px;display:flex;flex-direction:column;gap:4px"></div></div>
        <div id="n-newc"><div class="field"><label for="n-name">姓名</label><input id="n-name"></div><div class="field"><label for="n-phone">電話</label><input id="n-phone" placeholder="+852"></div><div class="field"><label for="n-email">電郵（選填）</label><input id="n-email"></div></div>
        <div class="field"><label for="n-svc">療程</label><select id="n-svc">${M.services.map(s => `<option value="${s.minutes}">${s.label} · ${s.area}</option>`).join('')}</select></div>
        <div class="field"><label for="n-date">日期</label><input id="n-date" type="date" value="${today()}" min="${today()}"></div>
        <div class="field"><label for="n-time">時間</label><select id="n-time"></select></div>
        <div class="field"><label for="n-room">房間／床位</label><select id="n-room"><option value="">自動分配</option>${M.rooms.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select></div>
        <div class="field"><label for="n-th">治療師</label><select id="n-th"><option value="">未編配</option>${M.therapists.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></div>
        <div class="field"><label for="n-pay">付款</label><select id="n-pay">${['cash', 'card_in_store', 'payme', 'fps', 'pack', 'complimentary', 'unpaid'].map(k => `<option value="${k}">${PAY[k]}</option>`).join('')}</select></div>
        <div class="field" id="n-amt-w"><label for="n-amt">金額（$）</label><input id="n-amt" type="number" min="0" step="1"></div>
        <div class="field"><label for="n-notes">健康及注意事項</label><textarea id="n-notes" style="height:70px"></textarea></div>
      </div>
      <div style="margin-top:20px;display:flex;gap:8px"><button class="btn sm" id="n-ok">建立預約</button><button class="btn ghost sm" id="n-x">返回</button></div>`;
    let picked = null;
    const svc = () => M.services.find(s => String(s.minutes) === $('n-svc').value);
    const fillTh = async () => { if (!$('n-time').value) return; const ids = await api('/admin/api/therapists/available?date=' + $('n-date').value + '&time=' + $('n-time').value + '&minutes=' + svc().minutes).then(r => r.ids).catch(() => []); const keep = $('n-th').value; $('n-th').innerHTML = '<option value="">未編配</option>' + M.therapists.filter(t => ids.includes(t.id)).map(t => `<option value="${t.id}" ${String(t.id) === keep ? 'selected' : ''}>${esc(t.name)}</option>`).join(''); };
    const fillTime = async () => { const keep = $('n-time').value; const opts = await slotOptions($('n-date').value, svc().minutes).catch(() => []); $('n-time').innerHTML = opts.map(t => `<option ${t === keep ? 'selected' : ''}>${t}</option>`).join('') || '<option value="">當日沒有空位</option>'; await fillTh(); await fillRooms(); };
    const fillRooms = async () => { if (!$('n-time').value) return; const free = await api('/admin/api/rooms/free?date=' + $('n-date').value + '&time=' + $('n-time').value + '&minutes=' + svc().minutes).then(r => r.rooms.map(x => x.id)).catch(() => M.rooms.map(r => r.id)); const keep = $('n-room').value; $('n-room').innerHTML = '<option value="">自動分配</option>' + M.rooms.map(r => `<option value="${r.id}" ${String(r.id) === keep ? 'selected' : ''} ${free.includes(r.id) ? '' : 'disabled'}>${esc(r.name)}${free.includes(r.id) ? '' : '（已佔用）'}</option>`).join(''); if (keep && !free.includes(Number(keep))) $('n-room').value = ''; };
    $('n-time').onchange = () => { fillTh(); fillRooms(); };
    const fillAmt = () => { const s = svc(), p = $('n-pay').value; $('n-amt-w').style.display = p === 'pack' ? 'none' : ''; $('n-amt').value = p === 'pack' || p === 'complimentary' ? 0 : s.single; $('n-amt').readOnly = p === 'complimentary'; };
    $('n-svc').onchange = () => { fillTime(); fillAmt(); }; $('n-date').onchange = fillTime; $('n-pay').onchange = fillAmt;
    if (preSlot) { $('n-date').value = preSlot.date; }
    await fillTime(); fillAmt();
    if (preSlot) { const want = preSlot.time, wantRoom = preSlot.roomId; preSlot = null; if ([...$('n-time').options].some(o => o.value === want)) $('n-time').value = want; else toast(want + ' 不可預約（已有預約或沒有治療師當值），請另選時間'); await fillTh(); await fillRooms(); if (wantRoom) { const o = $('n-room').querySelector(`option[value="${wantRoom}"]`); if (o && !o.disabled) $('n-room').value = String(wantRoom); else toast('該資源此時段已被佔用'); } }
    let t; $('n-q').oninput = () => { clearTimeout(t); picked = null; $('n-newc').style.display = ''; const q = $('n-q').value.trim(); if (q.length < 2) { $('n-hits').innerHTML = ''; return; }
      t = setTimeout(async () => { const r = await api('/admin/api/customers?q=' + encodeURIComponent(q)); $('n-hits').innerHTML = r.customers.slice(0, 6).map(c => `<button type="button" class="btn sec sm" style="justify-content:flex-start" data-id="${c.id}">${esc(c.name)} · ${esc(c.phone)}${c.credits ? ' · 套票餘 ' + c.credits : ''}</button>`).join('');
        $('n-hits').querySelectorAll('button').forEach(b => b.onclick = () => { picked = r.customers.find(c => String(c.id) === b.dataset.id); $('n-q').value = picked.name + ' · ' + picked.phone; $('n-hits').innerHTML = ''; $('n-newc').style.display = 'none'; }); }, 250); };
    if (preNew) { const cid = preNew; preNew = null; api('/admin/api/customers/' + cid).then(r => { picked = r.customer; $('n-q').value = picked.name + ' · ' + picked.phone; $('n-newc').style.display = 'none'; }).catch(() => {}); }
    $('n-x').onclick = () => { mode = 'view'; drawDetail(); };
    $('n-ok').onclick = () => {
      if (!$('n-time').value) return toast('請選時間');
      const body = { date: $('n-date').value, time: $('n-time').value, minutes: svc().minutes, therapistId: $('n-th').value || null, roomId: $('n-room').value || null, payment: $('n-pay').value, amount: Number($('n-amt').value) || 0, healthNotes: $('n-notes').value };
      if (picked) body.customerId = picked.id; else body.customer = { name: $('n-name').value, phone: $('n-phone').value, email: $('n-email').value };
      api('/admin/api/bookings', { method: 'POST', body }).then(r => { mode = 'view'; sel = r.booking; weekStart = monday(r.booking.date); toast('已建立 ' + r.booking.ref); draw(); }).catch(fail);
    };
  };
  $('prev').onclick = () => { if (view === 'day') dayCursor = addDays(dayCursor, -1); else weekStart = addDays(weekStart, -7); draw().catch(fail); };
  $('next').onclick = () => { if (view === 'day') dayCursor = addDays(dayCursor, 1); else weekStart = addDays(weekStart, 7); draw().catch(fail); };
  $('new').onclick = () => { mode = 'new'; drawDetail(); };
  draw().catch(e => { fail(e); $('detail').innerHTML = `<p class="warnp">${ERR[e.code] || '未能載入'}${e.detail ? '：' + esc(e.detail) : ''}</p>`; });
}

/* ---------- 客戶列表 ---------- */
function clients() {
  const rows = $('rows'), q = $('q'); let t;
  const openNew = () => { $('newc').hidden = false; $('newc-dup').textContent = ''; $('c-name').focus(); };
  $('new').onclick = openNew; $('newc-x').onclick = () => { $('newc').hidden = true; $('newc-form').reset(); };
  $('newc-form').onsubmit = ev => { ev.preventDefault(); const body = { name: $('c-name').value, phone: $('c-phone').value, email: $('c-email').value, healthNotes: $('c-health').value, internalNotes: $('c-memo').value, force: ev.target.dataset.force === '1' };
    api('/admin/api/customers', { method: 'POST', body }).then(r => { toast('已建立客戶'); location.href = '/admin/clients/' + r.id; }).catch(e => {
      if (e.code === 'customer_exists') { const d = e.detail || {}; $('newc-dup').innerHTML = `已有同一電話的客戶：<a href="/admin/clients/${d.id}">${esc(d.name || '')}</a>（${esc(d.phone || '')}）。<button type="button" class="ul" id="newc-force" style="margin-left:8px">仍然新增</button>`; $('newc-force').onclick = () => { ev.target.dataset.force = '1'; ev.target.requestSubmit(); }; } else fail(e); }); };
  const draw = async () => {
    const r = await api('/admin/api/customers?q=' + encodeURIComponent(q.value.trim()));
    rows.innerHTML = r.customers.map(c => `<tr><th scope="row"><a href="/admin/clients/${c.id}">${esc(c.name || '（未填姓名）')}</a></th><td>${esc(c.phone)}</td><td>${c.visits} 次</td><td>${c.credits ? c.credits + ' 次' : '<span class="muted">—</span>'}</td><td><div class="pms">${(c.methods || []).map(pmChip).join('') || '<span class="muted">—</span>'}</div></td><td>${c.nextAt ? mdw(key(new Date(c.nextAt))) : c.lastAt ? '<span class="muted">' + mdw(key(new Date(c.lastAt))) + '</span>' : '<span class="muted">—</span>'}</td><td>${c.credits ? '<span class="badge blush">套票客戶</span>' : c.visits === 0 ? '<span class="badge outline">新客</span>' : '<span class="muted">一般</span>'}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">沒有符合的客戶。</td></tr>';
  };
  q.oninput = () => { clearTimeout(t); t = setTimeout(() => draw().catch(fail), 250); };
  draw().catch(fail);
}

/* ---------- 客戶檔案 ---------- */
function client() {
  const id = location.pathname.split('/').pop(), m = $('client');
  const draw = async () => {
    const M = await meta();
    const { customer: c, bookings, packs, ledger } = await api('/admin/api/customers/' + id);
    const { emails, configured: mailOk } = await api('/admin/api/emails?customer=' + id).catch(() => ({ emails: [], configured: false }));
    const done = bookings.filter(b => b.status === 'completed'), up = bookings.filter(b => b.status === 'confirmed' && new Date(b.date + 'T' + b.end + ':00+08:00') > new Date());
    const spent = bookings.filter(b => b.status !== 'cancelled').reduce((s, b) => s + (b.amount || 0), 0) + packs.reduce((s, p) => s + (p.price || 0), 0);
    const credits = packs.reduce((s, p) => s + p.remaining, 0);
    const purchases = [...packs.map(p => ({ t: p.purchasedAt, title: p.total + ' 次套票 · ' + p.minutes + ' 分鐘 ' + p.area, ref: p.ref, amount: money(p.price), method: '' })),
      ...bookings.filter(b => b.status !== 'cancelled' && b.payment).map(b => ({ t: b.createdAt, title: b.minutes + ' 分鐘 · ' + b.area, ref: b.ref, amount: b.payment === 'pack' ? '套票扣減 1 次' : money(b.amount), method: PAY[b.payment] || b.payment }))].sort((a, b) => new Date(b.t) - new Date(a.t));
    m.innerHTML = `<div class="crumb"><a href="/admin/clients">客戶</a> / ${esc(c.name)}</div>
      <div style="margin-top:20px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:20px">
        <div style="display:flex;align-items:center;gap:20px"><div class="avatar" aria-hidden="true">${esc((c.name || '客')[0])}</div><div><h1 class="pg" style="margin:0">${esc(c.name || '（未填姓名）')}</h1>
          <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:8px">${credits ? '<span class="badge blush">套票客戶</span>' : ''}<span class="badge outline">${c.google ? 'Google 登入' : '員工建立'}</span></div></div></div>
        <div style="display:flex;flex-wrap:wrap;gap:8px"><button class="btn sec" id="c-edit">編輯資料</button><a class="btn" href="/admin?new=${c.id}" style="text-decoration:none">新增預約</a></div></div>
      <div style="margin-top:24px;display:flex;flex-wrap:wrap;gap:14px">
        <div class="tile"><div>已完成到訪</div><div>${done.length} 次</div></div><div class="tile"><div>即將到來</div><div>${up.length} 個預約</div></div>
        <div class="tile"><div>累計消費</div><div>${money(spent)}</div></div><div class="tile"><div>套票餘額</div><div>${credits ? credits + ' 次' : '—'}</div></div></div>
      <div class="grid2">
        <div style="flex:999 1 560px;min-width:0;display:flex;flex-direction:column;gap:24px">
          <section class="panel"><h2>預約紀錄</h2><div style="overflow-x:auto"><table class="t"><thead><tr><th scope="col">日期</th><th scope="col">時間</th><th scope="col">療程</th><th scope="col">治療師</th><th scope="col">狀態</th><th scope="col">付款</th></tr></thead><tbody>
            ${bookings.map(b => `<tr><th scope="row">${mdw(b.date)}</th><td>${b.time} – ${b.end}</td><td>${b.minutes} 分鐘 · ${b.area}</td><td class="${b.therapist || b.status !== 'confirmed' ? '' : 'warn'}">${b.therapist ? esc(b.therapist) : b.status === 'confirmed' ? '未編配' : '—'}</td><td class="${b.status === 'confirmed' ? 'ok' : 'muted'}">${STATUS[b.status]}</td><td>${payLabel(b)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">未有預約。</td></tr>'}
          </tbody></table></div></section>
          <section class="panel"><h2>購買紀錄</h2><div style="overflow-x:auto"><table class="t"><thead><tr><th scope="col">日期</th><th scope="col">項目</th><th scope="col">編號</th><th scope="col">金額</th><th scope="col">付款方式</th></tr></thead><tbody>
            ${purchases.map(r => `<tr><th scope="row">${md(key(new Date(r.t)))}</th><td>${r.title}</td><td style="letter-spacing:.04em">${r.ref}</td><td style="font-weight:400">${r.amount}</td><td>${r.method}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">未有購買紀錄。</td></tr>'}
          </tbody></table></div></section>
        </div>
        <div style="flex:1 1 300px;max-width:380px;display:flex;flex-direction:column;gap:24px">
          <section class="panel" id="c-contact"><div class="label">聯絡資料</div><div class="kvs" style="margin-top:14px">
            <div class="kv"><span>電話</span><span>${esc(c.phone) || '—'}</span></div><div class="kv"><span>電郵</span><span style="overflow-wrap:anywhere">${esc(c.email) || '—'}</span></div><div class="kv"><span>首次建立</span><span>${ymd(c.createdAt)}</span></div></div></section>
          ${packs.map(p => `<section class="pack" style="margin:0;border-radius:16px"><div class="ey">${p.minutes} 分鐘 · ${p.area} · ${p.total} 次套票 · ${p.ref}</div><div style="display:flex;align-items:baseline;gap:8px;margin-top:10px"><div class="serif" style="font-size:44px;line-height:1">${p.remaining}</div><div style="font-size:12px;opacity:.85">次餘額 · 共 ${p.total} 次</div></div>
            <div class="dots">${Array.from({ length: p.total }, (_, i) => `<i style="opacity:${i < p.remaining ? 1 : .25}"></i>`).join('')}</div>
            <div style="font-size:12px;opacity:.8;margin-top:12px;line-height:1.7">已用 ${p.total - p.remaining} 次 · 購買日期 ${md(key(new Date(p.purchasedAt)))}<br>有效期 ${p.expiresAt ? '至 ' + ymd(p.expiresAt) : '[待定]'}</div>
            <button class="btn sm adj" data-id="${p.id}" style="margin-top:20px;background:transparent;border-color:rgba(245,239,234,.5);color:var(--cream)">調整次數</button></section>`).join('')}
          <section class="panel"><div class="label">電郵通知</div>
            ${mailOk ? '' : '<p class="warnp" style="margin-top:10px">SMTP 未設定，電郵只會記錄不會寄出（見 README「電郵通知」）。</p>'}
            <div style="margin-top:10px;font-size:12px;line-height:1.7">${emails.map(e => `<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;border-bottom:1px solid var(--linen);padding:6px 0"><div style="min-width:0"><div style="color:var(--espresso);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(e.subject)}</div><div class="muted" style="font-size:11px">${md(key(new Date(e.createdAt)))} · ${{ sent: '已寄出', failed: '寄送失敗', skipped: '未寄出', pending: '處理中' }[e.status]}${e.error ? ' · ' + esc(e.error) : ''}</div></div><div style="display:flex;gap:4px;flex:none"><a class="btn ghost sm" href="/admin/api/emails/${e.id}/preview" target="_blank" rel="noopener">預覽</a><button class="btn ghost sm rs" data-id="${e.id}">${e.status === 'sent' ? '重寄' : '再試'}</button></div></div>`).join('') || '<span class="muted">未有電郵。</span>'}</div></section>
          <section class="panel"><div class="label">出售套票</div><div class="kvs" style="margin-top:14px"><div class="field"><label for="pk-svc">療程</label><select id="pk-svc">${M.services.map(s => `<option value="${s.minutes}">${s.label} · ${s.area}</option>`).join('')}</select></div>
            <div class="field"><label for="pk-n">次數</label><select id="pk-n"><option value="5">5 次</option><option value="10">10 次</option></select></div>
            <div class="field"><label for="pk-pay">付款方式</label><select id="pk-pay">${['cash', 'card_in_store', 'payme', 'fps', 'complimentary'].map(k => `<option value="${k}">${PAY[k]}</option>`).join('')}</select></div>
            <div class="field"><label for="pk-price">金額（$）</label><input id="pk-price" type="number" min="0"></div></div>
            <button class="btn sm" id="pk-ok" style="margin-top:16px">記錄購買</button></section>
          <section class="panel"><div class="label">健康及注意事項</div><p class="note" style="font-size:13px;margin:8px 0 20px">${c.healthNotes ? esc(c.healthNotes) : '客人未有填寫。'}</p>
            <div class="field"><label for="memo">內部備註</label><textarea id="memo" placeholder="只有員工看到，例如偏好力度、舊患位置" style="height:150px">${esc(c.internalNotes)}</textarea></div><button class="btn sec sm" id="memo-ok" style="margin-top:12px">儲存備註</button>
            ${ledger.length ? `<div class="label" style="margin-top:24px">套票異動</div><div style="margin-top:8px;font-size:12px;color:var(--taupe);line-height:1.8">${ledger.slice(0, 12).map(l => `${md(key(new Date(l.created_at)))} · ${l.pack_ref} · ${l.delta > 0 ? '+' : ''}${l.delta} · ${esc(l.note)}${l.booking_ref ? ' · ' + l.booking_ref : ''}`).join('<br>')}</div>` : ''}</section>
        </div></div>`;
    const pkPrice = () => { const s = M.services.find(x => String(x.minutes) === $('pk-svc').value); const free = $('pk-pay').value === 'complimentary'; $('pk-price').value = free ? 0 : $('pk-n').value === '5' ? s.pack5 : s.pack10; $('pk-price').readOnly = free; };
    $('pk-svc').onchange = pkPrice; $('pk-n').onchange = pkPrice; $('pk-pay').onchange = pkPrice; pkPrice();
    m.querySelectorAll('.rs').forEach(b => b.onclick = () => { b.disabled = true; api('/admin/api/emails/' + b.dataset.id + '/resend', { method: 'POST' }).then(r => { toast({ sent: '已寄出', failed: '寄送失敗', skipped: 'SMTP 未設定' }[r.status] || r.status); draw(); }).catch(e => { b.disabled = false; fail(e); }); });
    $('pk-ok').onclick = () => api('/admin/api/customers/' + id + '/packs', { method: 'POST', body: { minutes: Number($('pk-svc').value), total: Number($('pk-n').value), payment: $('pk-pay').value, price: Number($('pk-price').value) } }).then(() => { toast('已記錄套票'); draw(); }).catch(fail);
    $('memo-ok').onclick = () => api('/admin/api/customers/' + id, { method: 'PATCH', body: { internalNotes: $('memo').value } }).then(() => toast('已儲存')).catch(fail);
    m.querySelectorAll('.adj').forEach(b => b.onclick = () => { const v = prompt('調整次數（例如 -1 或 +2）'); const delta = Number(v); if (!delta) return; const note = prompt('原因（選填）') || '手動調整'; api('/admin/api/packs/' + b.dataset.id + '/adjust', { method: 'POST', body: { delta, note } }).then(() => { toast('已調整'); draw(); }).catch(fail); });
    $('c-edit').onclick = () => { const name = prompt('姓名', c.name); if (name === null) return; const phone = prompt('電話', c.phone); if (phone === null) return; const email = prompt('電郵', c.email); if (email === null) return;
      api('/admin/api/customers/' + id, { method: 'PATCH', body: { name, phone, email } }).then(() => { toast('已更新'); draw(); }).catch(fail); };
  };
  draw().catch(e => { m.innerHTML = `<h1 class="pg">未能載入客戶</h1><p class="warnp">${ERR[e.code] || e.code}${e.detail ? '：' + esc(e.detail) : ''}</p><p class="note" style="font-size:13px"><a href="/admin/clients">返回客戶列表</a></p>`; });
}
/* ---------- 治療師及更表 ---------- */
function therapists() {
  const list = $('list');
  /* ---- 逐日更表：揀人 → 點日子 → 設時段 ---- */
  let cur = null, month = today().slice(0, 7), selected = new Set(), days = [];
  const times30 = (() => { const a = []; for (let m = 6 * 60; m <= 24 * 60; m += 30) a.push(mToT(m)); return a; })();
  $('ap-start').innerHTML = times30.map(t => `<option ${t === '11:00' ? 'selected' : ''}>${t}</option>`).join(''); $('ap-end').innerHTML = times30.map(t => `<option ${t === '20:00' ? 'selected' : ''}>${t}</option>`).join('');
  const monthRange = () => { const f = month + '-01', d = D(f); d.setMonth(d.getMonth() + 1); d.setDate(0); return [f, key(d)]; };
  const drawWho = ts => { const me = ts.find(t => String(t.id) === String(cur));
    $('who').innerHTML = ts.filter(t => t.active).map(t => `<button data-id="${t.id}" aria-pressed="${String(t.id) === String(cur)}"><i aria-hidden="true">${esc((t.name || '?').trim()[0])}</i>${esc(t.name)}</button>`).join('') || '<span class="muted">先在右上角輸入名字新增治療師</span>';
    if (me) $('who').insertAdjacentHTML('beforeend', `<span class="renamer" id="renamer"><button class="btn ghost sm" id="rn-open">改名</button><span id="rn-form" hidden><input class="search" id="rn-name" value="${esc(me.name)}" style="width:180px" aria-label="治療師名字"><button class="btn sm" id="rn-save">儲存</button><button class="btn ghost sm" id="rn-x">取消</button></span></span>`);
    $('who').querySelectorAll('button[data-id]').forEach(b => b.onclick = () => { cur = b.dataset.id; selected.clear(); drawWho(ts); drawMonth().catch(fail); });
    if (me) { $('rn-open').onclick = () => { $('rn-open').hidden = true; $('rn-form').hidden = false; $('rn-name').focus(); $('rn-name').select(); }; $('rn-x').onclick = () => drawWho(ts);
      const save = () => { const name = $('rn-name').value.trim(); if (!name) return toast('請輸入名字'); if (name === me.name) return drawWho(ts); api('/admin/api/therapists/' + me.id, { method: 'PATCH', body: { name } }).then(() => { toast('已改名為 ' + name); META = null; draw(); }).catch(fail); };
      $('rn-save').onclick = save; $('rn-name').onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); save(); } if (ev.key === 'Escape') drawWho(ts); }; } };
  const drawMonth = async () => {
    const [from, to] = monthRange(); $('m-title').textContent = month.slice(0, 4) + ' 年 ' + Number(month.slice(5)) + ' 月';
    if (!cur) { $('mcal').innerHTML = '<div class="muted" style="grid-column:1/-1;padding:20px 0">請先揀治療師。</div>'; $('apply').hidden = true; return; }
    days = (await api('/admin/api/therapists/' + cur + '/days?from=' + from + '&to=' + to)).days;
    const td = today(), lead = (D(from).getDay() + 6) % 7;
    $('mcal').innerHTML = ['一', '二', '三', '四', '五', '六', '日'].map(w => `<div class="wd">週${w}</div>`).join('') + '<div class="dc blank"></div>'.repeat(lead) + days.map(d => { const on = !!d.start && !d.timeOff, past = d.day < td; return `<div class="dc ${on ? 'on' : ''} ${d.override ? 'ov' : ''} ${selected.has(d.day) ? 'sel' : ''} ${past ? 'past' : ''} ${d.day === td ? 'today' : ''}" data-d="${d.day}"><b>${Number(d.day.slice(8))}</b>${d.timeOff ? '休假' : on ? d.start + ' – ' + d.end : '休息'}</div>`; }).join('');
    $('mcal').querySelectorAll('.dc[data-d]').forEach(c => c.onclick = () => { if (c.classList.contains('past')) return; const d = c.dataset.d; selected.has(d) ? selected.delete(d) : selected.add(d); c.classList.toggle('sel', selected.has(d)); updApply(); });
    updApply();
  };
  const updApply = () => { $('apply').hidden = selected.size === 0; $('sel-n').textContent = selected.size; };
  const pick = f => { const td = today(); selected.clear(); days.forEach(d => { if (d.day >= td && f(D(d.day).getDay())) selected.add(d.day); }); $('mcal').querySelectorAll('.dc[data-d]').forEach(c => c.classList.toggle('sel', selected.has(c.dataset.d))); updApply(); };
  $('sel-all').onclick = () => pick(() => true); $('sel-wd').onclick = () => pick(w => w >= 1 && w <= 5); $('sel-we').onclick = () => pick(w => w === 0 || w === 6); $('sel-none').onclick = () => pick(() => false);
  const apply = body => api('/admin/api/therapists/' + cur + '/days', { method: 'PUT', body: { days: [...selected], ...body } }).then(r => { toast('已更新 ' + r.count + ' 日'); selected.clear(); META = null; drawMonth(); }).catch(fail);
  $('ap-on').onclick = () => { if (tToM($('ap-end').value) <= tToM($('ap-start').value)) return toast('結束時間要晚於開始時間'); apply({ start: $('ap-start').value, end: $('ap-end').value }); };
  $('ap-off').onclick = () => apply({ off: true }); $('ap-reset').onclick = () => apply({ reset: true });
  $('m-prev').onclick = () => { const d = D(month + '-01'); d.setMonth(d.getMonth() - 1); month = key(d).slice(0, 7); selected.clear(); drawMonth().catch(fail); };
  $('m-next').onclick = () => { const d = D(month + '-01'); d.setMonth(d.getMonth() + 1); month = key(d).slice(0, 7); selected.clear(); drawMonth().catch(fail); };
  const times = (() => { const a = []; for (let m = 7 * 60; m <= 23 * 60; m += 30) a.push(mToT(m)); return a; })();
  const sel = (id, v, dis) => `<select id="${id}" ${dis ? 'disabled' : ''}>${times.map(t => `<option ${t === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  const draw = async () => {
    const { therapists: ts } = await api('/admin/api/therapists');
    if (!cur && ts.some(t => t.active)) cur = ts.find(t => t.active).id;
    drawWho(ts); drawMonth().catch(fail);
    list.innerHTML = ts.map(t => `<section class="panel" data-id="${t.id}" style="${t.active ? '' : 'opacity:.6'}">
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><label class="label" for="nm-${t.id}" style="margin:0">治療師名字</label><input id="nm-${t.id}" class="search tname" value="${esc(t.name)}" style="width:200px;font-size:16px">${t.active ? '' : '<span class="badge outline">已停用</span>'}</div>
        <div style="display:flex;gap:8px"><button class="btn sec sm rename">儲存名字</button><button class="btn ghost sm toggle">${t.active ? '停用' : '啟用'}</button></div></div>
      <div class="label" style="margin-top:18px">每週當值時間</div>
      <div class="wk">${[1, 2, 3, 4, 5, 6, 0].map(d => { const h = t.hours[d]; return `<div class="d ${h ? '' : 'off'}" data-d="${d}"><b>週${WD[d]}</b><label style="font-size:12px;display:flex;gap:6px;align-items:center"><input type="checkbox" class="on" ${h ? 'checked' : ''}> 當值</label>${sel('s', h ? h.start : '11:00', !h)}${sel('e', h ? h.end : '20:00', !h)}</div>`; }).join('')}</div>
      <div style="margin-top:12px;display:flex;gap:8px;align-items:center"><button class="btn sec sm save">儲存更表</button><span class="muted" style="font-size:12px">改動即時影響客人可選的時段</span></div>
      <div class="label" style="margin-top:24px">休假及暫停時段</div>
      <div class="toff">${t.timeOff.map(o => `<span>${o.wholeDays ? (o.start === o.end ? mdw(o.start) : mdw(o.start) + ' – ' + mdw(o.end)) + ' 全日' : mdw(o.start) + ' ' + o.startTime + ' – ' + (o.end !== o.start ? mdw(o.end) + ' ' : '') + o.endTime}${o.note ? ' · ' + esc(o.note) : ''}<button class="del" data-oid="${o.id}" title="刪除">✕</button></span>`).join('') || '<span class="muted" style="font-size:12px">沒有</span>'}</div>
      <form class="addoff" style="margin-top:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:end">
        <div class="field" style="margin:0"><label>由</label><input type="date" name="start" required min="${today()}"></div><div class="field" style="margin:0"><label>至</label><input type="date" name="end" required min="${today()}"></div>
        <div class="field" style="margin:0"><label>時間（留空＝全日）</label><div style="display:flex;gap:6px"><input type="time" name="startTime" step="1800"><input type="time" name="endTime" step="1800"></div></div>
        <div class="field" style="margin:0;flex:1;min-width:160px"><label>備註</label><input name="note" placeholder="例如：年假"></div><button class="btn sm" type="submit">加入</button></form>
    </section>`).join('');
    list.querySelectorAll('section').forEach(sec => {
      const id = sec.dataset.id, t = ts.find(x => String(x.id) === id);
      sec.querySelectorAll('.d').forEach(d => { d.querySelector('.on').onchange = ev => { d.classList.toggle('off', !ev.target.checked); d.querySelectorAll('select').forEach(x => x.disabled = !ev.target.checked); }; });
      sec.querySelector('.save').onclick = () => { const hours = Array(7).fill(null); sec.querySelectorAll('.d').forEach(d => { if (d.querySelector('.on').checked) { const [s0, e0] = [...d.querySelectorAll('select')].map(x => x.value); if (tToM(e0) <= tToM(s0)) return toast('週' + WD[d.dataset.d] + ' 的結束時間要晚於開始時間'); hours[d.dataset.d] = { start: s0, end: e0 }; } });
        api('/admin/api/therapists/' + id, { method: 'PATCH', body: { hours } }).then(() => { toast('已儲存 ' + t.name + ' 的更表'); draw(); }).catch(fail); };
      sec.querySelector('.rename').onclick = () => { const name = sec.querySelector('.tname').value.trim(); if (!name) return toast('請輸入名字'); if (name === t.name) return toast('名字沒有改變'); api('/admin/api/therapists/' + id, { method: 'PATCH', body: { name } }).then(() => { toast('已儲存名字'); META = null; draw(); }).catch(fail); };
      sec.querySelector('.tname').onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); sec.querySelector('.rename').click(); } };
      sec.querySelector('.toggle').onclick = () => { if (t.active && !confirm(`停用 ${t.name}？停用後不會再出現在可編配名單，所有時段以其他治療師當值計算。`)) return; api('/admin/api/therapists/' + id, { method: 'PATCH', body: { active: !t.active } }).then(draw).catch(fail); };
      sec.querySelectorAll('.del').forEach(b => b.onclick = () => api('/admin/api/therapists/' + id + '/time-off/' + b.dataset.oid, { method: 'DELETE' }).then(draw).catch(fail));
      sec.querySelector('.addoff').onsubmit = ev => { ev.preventDefault(); const f = new FormData(ev.target); const body = Object.fromEntries(f.entries()); if (!body.end) body.end = body.start; if (!body.startTime || !body.endTime) { delete body.startTime; delete body.endTime; }
        api('/admin/api/therapists/' + id + '/time-off', { method: 'POST', body }).then(() => { toast('已加入'); draw(); }).catch(fail); };
    });
  };
  $('add').onsubmit = ev => { ev.preventDefault(); api('/admin/api/therapists', { method: 'POST', body: { name: $('add-name').value } }).then(() => { $('add-name').value = ''; META = null; draw(); }).catch(fail); };
  draw().catch(fail);
}
/* ---------- 付款紀錄：網上及店內所有購買 ---------- */
function payments() {
  const rows = $('rows'), q = $('q'), st = $('status'), fromEl = $('from'), toEl = $('to'), tiles = $('tiles'); let t;
  const CS = { pending: ['付款中', 'warn'], paid: ['已付款', 'ok'], expired: ['已過期', 'muted'], failed: ['失敗', 'muted'], refunded: ['已退款', 'warn'], cancelled: ['已取消', 'muted'] };
  const when = s => { const d = new Date(s); return md(key(d)) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const setRange = r => { const td = today(); let f = '', to = '';
    if (r === 'today') f = to = td; else if (r === 'week') { f = monday(td); to = addDays(f, 6); } else if (r === 'month') { f = td.slice(0, 8) + '01'; const d = D(f); d.setMonth(d.getMonth() + 1); d.setDate(0); to = key(d); }
    fromEl.value = f; toEl.value = to; $('range').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.r === r)); };
  const params = () => new URLSearchParams({ q: q.value.trim(), from: fromEl.value, to: toEl.value }).toString();
  const draw = async () => {
    $('export').href = '/admin/api/purchases.csv?' + params();
    const r = await api('/admin/api/purchases?' + params());
    st.textContent = (r.paymentsOpen ? (r.testMode ? 'Stripe 測試模式：付款不會真正扣數。' : '網上付款（Stripe 正式模式）已開放。') : '網上付款未開通。') + ' 這頁包括網上付款及員工記錄的店內付款。系統每 5 分鐘自動向 Stripe 核對未完成的網上付款。';
    const paid = r.purchases.filter(x => x.status === 'paid'), sum = paid.reduce((n, x) => n + (x.amount || 0), 0), online = paid.filter(x => x.channel === 'online').reduce((n, x) => n + (x.amount || 0), 0);
    tiles.innerHTML = [['已收款', money(sum)], ['網上付款', money(online)], ['店內付款', money(sum - online)], ['筆數', paid.length + ' 筆']].map(([k, v]) => `<div class="tile"><div>${k}</div><div>${v}</div></div>`).join('');
    rows.innerHTML = r.purchases.map(c => { const [lbl, cls] = CS[c.status] || [c.status, '']; return `<tr>
      <th scope="row" style="white-space:nowrap">${when(c.at)}</th>
      <td><a href="/admin/clients/${c.customerId}">${esc(c.customer || '—')}</a><div class="muted" style="font-size:11px">${esc(c.phone || '')}</div></td>
      <td>${c.kind === 'pack' ? c.minutes + ' 分鐘 · ' + c.packTotal + ' 次套票' : c.minutes + ' 分鐘 · ' + c.area + (c.date ? ' · ' + mdw(c.date) + ' ' + c.time : '')}${c.priceKind === 'first' ? '<div class="muted" style="font-size:11px">首次體驗價</div>' : ''}</td>
      <td style="font-weight:400">${money(c.amount)}</td><td>${pmChip(c.method)}</td><td class="${cls}">${lbl}</td>
      <td class="muted" style="font-size:11px;white-space:nowrap" title="${esc(c.stripe || '')}">${c.ref || (c.status === 'refunded' && !c.ref ? '時段已被佔，已退款' : '—')}</td>
      <td>${['pending', 'expired', 'failed'].includes(c.status) && c.checkoutId ? `<button class="btn ghost sm rc" data-id="${c.checkoutId}">核對</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="8" class="muted">此範圍沒有紀錄。</td></tr>';
    rows.querySelectorAll('.rc').forEach(b => b.onclick = () => { b.disabled = true; api('/admin/api/checkouts/' + b.dataset.id + '/reconcile', { method: 'POST' }).then(r => { toast('Stripe 回覆：' + (CS[r.status] || [r.status])[0]); draw(); }).catch(e => { b.disabled = false; fail(e); }); });
  };
  q.oninput = () => { clearTimeout(t); t = setTimeout(() => draw().catch(fail), 250); };
  fromEl.onchange = toEl.onchange = () => { $('range').querySelectorAll('button').forEach(b => b.classList.remove('on')); draw().catch(fail); };
  $('range').querySelectorAll('button').forEach(b => b.onclick = () => { setRange(b.dataset.r); draw().catch(fail); });
  $('recon').onclick = () => { $('recon').disabled = true; api('/admin/api/checkouts/reconcile', { method: 'POST' }).then(r => { toast('已核對 ' + r.checked + ' 筆'); draw(); }).catch(fail).finally(() => $('recon').disabled = false); };
  setRange('month'); draw().catch(fail);
}
/* ---------- 套票總覽 ---------- */
function packs() {
  const rows = $('rows'), q = $('q'), tiles = $('tiles'); let t, filter = 'active';
  const dmy = s => s ? ymd(s) : '—';
  const draw = async () => {
    const r = await api('/admin/api/packs?filter=' + filter + '&q=' + encodeURIComponent(q.value.trim()));
    tiles.innerHTML = [['有效套票', r.sums.active + ' 張'], ['30 日內到期', r.sums.expiring + ' 張'], ['已過期（仍有餘額）', r.sums.expired + ' 張'], ['未用次數合計', r.sums.credits + ' 次']].map(([k, v]) => `<div class="tile"><div>${k}</div><div>${v}</div></div>`).join('');
    const now = Date.now();
    rows.innerHTML = r.packs.map(p => { const exp = p.expiresAt ? new Date(p.expiresAt) : null, soon = exp && exp > now && exp - now < 30 * 864e5, gone = exp && exp <= now; return `<tr>
      <th scope="row"><a href="/admin/clients/${p.customerId}">${esc(p.customer)}</a><div class="muted" style="font-size:11px">${esc(p.phone)}</div></th>
      <td>${p.minutes} 分鐘 · ${p.area} · ${p.total} 次<div class="muted" style="font-size:11px">${p.ref}</div></td>
      <td class="${p.remaining ? 'ok' : 'muted'}" style="font-weight:400">${p.remaining} / ${p.total}</td>
      <td>${md(key(new Date(p.purchasedAt)))}</td>
      <td class="${gone ? 'warn' : soon ? 'warn' : ''}">${exp ? md(key(new Date(exp - 1))) : '<span class="muted">未設</span>'}${gone ? '<div style="font-size:11px">已過期</div>' : soon ? '<div style="font-size:11px">即將到期</div>' : ''}</td>
      <td>${p.lastUsed ? md(key(new Date(p.lastUsed))) : '<span class="muted">—</span>'}</td>
      <td>${pmChip(p.payment)}</td><td class="muted" style="font-size:12px;max-width:180px">${esc(p.note || '')}</td>
      <td style="white-space:nowrap"><button class="btn ghost sm exp" data-id="${p.id}" data-v="${exp ? key(new Date(exp - 1)) : ''}">改有效期</button><button class="btn ghost sm nt" data-id="${p.id}" data-v="${esc(p.note || '')}">備註</button></td></tr>`; }).join('') || '<tr><td colspan="9" class="muted">沒有符合的套票。</td></tr>';
    rows.querySelectorAll('.exp').forEach(b => b.onclick = () => { const v = prompt('有效期至（YYYY-MM-DD，留空＝無限期）', b.dataset.v); if (v === null) return; api('/admin/api/packs/' + b.dataset.id, { method: 'PATCH', body: { expiresAt: v.trim() } }).then(() => { toast('已更新'); draw(); }).catch(fail); });
    rows.querySelectorAll('.nt').forEach(b => b.onclick = () => { const v = prompt('備註', b.dataset.v); if (v === null) return; api('/admin/api/packs/' + b.dataset.id, { method: 'PATCH', body: { note: v } }).then(() => { toast('已更新'); draw(); }).catch(fail); });
  };
  q.oninput = () => { clearTimeout(t); t = setTimeout(() => draw().catch(fail), 250); };
  $('filter').querySelectorAll('button').forEach(b => b.onclick = () => { filter = b.dataset.f; $('filter').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); draw().catch(fail); });
  draw().catch(fail);
}

/* ---------- 價目及服務、營業設定 ---------- */
function pricing() {
  const times = (() => { const a = []; for (let m = 6 * 60; m <= 24 * 60; m += 30) a.push(mToT(m)); return a; })();
  const num = v => v === '' ? null : Number(v);
  const draw = async () => {
    const r = await api('/admin/api/settings');
    $('svc-rows').innerHTML = r.services.map(s => `<tr data-id="${s.id}" style="${s.active ? '' : 'opacity:.55'}">
      <th scope="row" style="white-space:nowrap">${s.minutes} 分鐘</th>
      <td><input class="f-area" value="${esc(s.area)}" style="width:90px"></td>
      <td><input class="f-first" type="number" min="0" step="1" value="${s.first ?? ''}" placeholder="無" style="width:90px"></td>
      <td><input class="f-single" type="number" min="0" step="1" value="${s.single}" style="width:90px"></td>
      <td><input class="f-pack5" type="number" min="0" step="1" value="${s.pack5 ?? ''}" style="width:100px"><div class="muted f-hint5" style="font-size:11px"></div></td>
      <td><input class="f-pack10" type="number" min="0" step="1" value="${s.pack10 ?? ''}" style="width:100px"><div class="muted f-hint10" style="font-size:11px"></div></td>
      <td>${s.active ? '<span class="badge">上架</span>' : '<span class="badge outline">已下架</span>'}</td>
      <td style="white-space:nowrap"><button class="btn sec sm save">儲存</button><button class="btn ghost sm toggle">${s.active ? '下架' : '上架'}</button></td></tr>`).join('');
    $('svc-rows').querySelectorAll('tr').forEach(tr => {
      const id = tr.dataset.id, g = c => tr.querySelector('.' + c);
      const hint = () => { const single = Number(g('f-single').value) || 0; const p5 = num(g('f-pack5').value), p10 = num(g('f-pack10').value);
        g('f-hint5').textContent = p5 != null && single ? `每次 $${Math.round(p5 / 5)} · 折 ${Math.round((1 - p5 / (single * 5)) * 100)}%（上限 15%）` : ''; g('f-hint10').textContent = p10 != null && single ? `每次 $${Math.round(p10 / 10)} · 折 ${Math.round((1 - p10 / (single * 10)) * 100)}%（上限 25%）` : ''; };
      tr.querySelectorAll('input').forEach(i => i.oninput = hint); hint();
      tr.querySelector('.save').onclick = () => api('/admin/api/services/' + id, { method: 'PATCH', body: { area: g('f-area').value, first: num(g('f-first').value), single: num(g('f-single').value), pack5: num(g('f-pack5').value), pack10: num(g('f-pack10').value) } }).then(() => { toast('已儲存'); META = null; draw(); }).catch(fail);
      tr.querySelector('.toggle').onclick = () => { const on = tr.style.opacity === ''; if (on && !confirm('下架後客人不能再預約此療程，已有預約及套票不受影響。繼續？')) return; api('/admin/api/services/' + id, { method: 'PATCH', body: { active: !on } }).then(() => { META = null; draw(); }).catch(fail); };
    });
    $('h-open').innerHTML = times.map(t => `<option ${t === r.hours.open ? 'selected' : ''}>${t}</option>`).join(''); $('h-close').innerHTML = times.map(t => `<option ${t === r.hours.close ? 'selected' : ''}>${t}</option>`).join('');
    $('h-step').value = String(r.hours.step); $('h-adv').value = r.hours.advanceDays; $('p-cancel').value = r.policy.cancelHours;
    $('l-name').value = r.location.name || ''; $('l-addr').value = r.location.address || ''; $('l-wa').value = r.location.whatsapp || '';
    const rm = await api('/admin/api/rooms');
    $('rooms').innerHTML = rm.rooms.map(x => `<tr data-id="${x.id}" style="${x.active ? '' : 'opacity:.55'}"><td><input class="r-name" value="${esc(x.name)}" style="width:200px"></td><td>${x.active ? '<span class="badge">使用中</span>' : '<span class="badge outline">已停用</span>'}</td><td style="white-space:nowrap"><button class="btn sec sm r-save">儲存</button><button class="btn ghost sm r-toggle">${x.active ? '停用' : '啟用'}</button></td></tr>`).join('');
    $('rooms').querySelectorAll('tr').forEach(tr => { const id = tr.dataset.id, on = tr.style.opacity === '';
      tr.querySelector('.r-save').onclick = () => api('/admin/api/rooms/' + id, { method: 'PATCH', body: { name: tr.querySelector('.r-name').value } }).then(() => { toast('已儲存'); META = null; draw(); }).catch(fail);
      tr.querySelector('.r-toggle').onclick = () => { if (on && !confirm('停用後不會再分配新預約到此資源，已有預約不受影響。繼續？')) return; api('/admin/api/rooms/' + id, { method: 'PATCH', body: { active: !on } }).then(() => { META = null; draw(); }).catch(fail); }; });
  };
  $('r-add').onsubmit = ev => { ev.preventDefault(); api('/admin/api/rooms', { method: 'POST', body: { name: $('r-new').value } }).then(() => { $('r-new').value = ''; META = null; draw(); }).catch(fail); };
  $('h-save').onclick = () => api('/admin/api/settings', { method: 'PATCH', body: { hours: { open: $('h-open').value, close: $('h-close').value, step: Number($('h-step').value), advanceDays: Number($('h-adv').value) }, policy: { cancelHours: Number($('p-cancel').value) } } }).then(() => { toast('已儲存，即時生效'); META = null; }).catch(fail);
  $('l-save').onclick = () => api('/admin/api/settings', { method: 'PATCH', body: { location: { name: $('l-name').value, address: $('l-addr').value, whatsapp: $('l-wa').value } } }).then(() => toast('已儲存')).catch(fail);
  draw().catch(fail);
}
/* ---------- 通知紀錄 ---------- */
function notifications() {
  const rows = $('rows'), q = $('q'), kind = $('kind'), status = $('status'), tiles = $('tiles'); let t;
  const KIND = { confirmed: '預約確認', rescheduled: '改期', cancelled: '取消', receipt_pack: '套票收據', test: '測試' }, ST = { sent: ['已寄出', 'ok'], failed: ['寄送失敗', 'warn'], skipped: ['未寄出', 'muted'], pending: ['處理中', 'muted'] };
  const when = s => { const d = new Date(s); return md(key(d)) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const draw = async () => {
    const r = await api('/admin/api/emails?kind=' + kind.value + '&status=' + status.value + '&q=' + encodeURIComponent(q.value.trim()));
    $('mailstatus').textContent = r.configured ? '電郵由 Senses 的 SMTP 寄出。失敗的可以按「再試」。' : 'SMTP 未設定：電郵只會記錄，不會寄出（見 README「電郵通知」）。';
    tiles.innerHTML = [['近 30 日已寄出', (r.sums.sent || 0) + ' 封'], ['寄送失敗', (r.sums.failed || 0) + ' 封'], ['未寄出', (r.sums.skipped || 0) + ' 封']].map(([k, v]) => `<div class="tile"><div>${k}</div><div>${v}</div></div>`).join('');
    rows.innerHTML = r.emails.map(e => { const [lbl, cls] = ST[e.status] || [e.status, '']; return `<tr><th scope="row" style="white-space:nowrap">${when(e.createdAt)}</th><td>${e.customerId ? `<a href="/admin/clients/${e.customerId}">${esc(e.customer || '—')}</a>` : '—'}</td><td>${KIND[e.kind] || e.kind}</td><td style="max-width:320px">${esc(e.subject)}</td><td class="muted" style="font-size:12px">${esc(e.to)}</td><td class="${cls}">${lbl}${e.error ? `<div class="muted" style="font-size:11px;max-width:220px">${esc(e.error)}</div>` : ''}</td>
      <td style="white-space:nowrap"><a class="btn ghost sm" href="/admin/api/emails/${e.id}/preview" target="_blank" rel="noopener">預覽</a><button class="btn ghost sm rs" data-id="${e.id}">${e.status === 'sent' ? '重寄' : '再試'}</button></td></tr>`; }).join('') || '<tr><td colspan="7" class="muted">沒有紀錄。</td></tr>';
    rows.querySelectorAll('.rs').forEach(b => b.onclick = () => { b.disabled = true; api('/admin/api/emails/' + b.dataset.id + '/resend', { method: 'POST' }).then(r => { toast({ sent: '已寄出', failed: '寄送失敗', skipped: 'SMTP 未設定' }[r.status] || r.status); draw(); }).catch(e => { b.disabled = false; fail(e); }); });
  };
  q.oninput = () => { clearTimeout(t); t = setTimeout(() => draw().catch(fail), 250); }; kind.onchange = status.onchange = () => draw().catch(fail);
  $('mailtest').onsubmit = ev => { ev.preventDefault(); const btn = ev.target.querySelector('button'); btn.disabled = true; $('mt-result').textContent = '寄出中…';
    api('/admin/api/emails/test', { method: 'POST', body: { to: $('mt-to').value } }).then(r => { $('mt-result').textContent = r.status === 'sent' ? '已寄出（寄件者 ' + r.from + '），請檢查收件箱及垃圾郵件。' : r.status === 'skipped' ? 'SMTP 未設定，未寄出。' : '寄送失敗：' + (r.error || ''); draw(); }).catch(fail).finally(() => btn.disabled = false); };
  draw().catch(fail);
}

/* ---------- 報表 ---------- */
function reports() {
  const fromEl = $('from'), toEl = $('to');
  const setRange = r => { const td = today(); let f, t;
    if (r === 'week') { f = monday(td); t = addDays(f, 6); } else if (r === 'month') { f = td.slice(0, 8) + '01'; const d = D(f); d.setMonth(d.getMonth() + 1); d.setDate(0); t = key(d); }
    else if (r === 'last') { const d = D(td.slice(0, 8) + '01'); d.setDate(0); t = key(d); f = t.slice(0, 8) + '01'; } else { f = addDays(td, -89); t = td; }
    fromEl.value = f; toEl.value = t; $('range').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.r === r)); };
  const bar = (v, max, cls) => `<div style="height:6px;border-radius:3px;background:var(--${cls || 'clay'});width:${max ? Math.max(2, Math.round(v / max * 100)) : 0}%"></div>`;
  const draw = async () => {
    const r = await api('/admin/api/reports?from=' + fromEl.value + '&to=' + toEl.value);
    $('export').href = '/admin/api/purchases.csv?from=' + fromEl.value + '&to=' + toEl.value;
    const total = r.byDay.reduce((n, d) => n + d.total, 0), online = r.byDay.reduce((n, d) => n + d.online, 0), bk = r.byStatus, nBk = Object.values(bk).reduce((a, b) => a + b, 0);
    $('tiles').innerHTML = [['收款', money(total)], ['預約（不計取消）', (nBk - (bk.cancelled || 0)) + ' 個'], ['新客', r.customers.new_customers + ' 人'], ['套票售出', r.packs.sold + ' 張 · ' + money(r.packs.revenue)], ['未用套票次數', r.liability.credits + ' 次 · 約 ' + money(r.liability.value)]].map(([k, v]) => `<div class="tile"><div>${k}</div><div>${v}</div></div>`).join('');
    const maxDay = Math.max(0, ...r.byDay.map(d => d.total));
    $('byday').innerHTML = r.byDay.map(d => `<tr><th scope="row">${mdw(d.day)}</th><td style="font-weight:400">${money(d.total)}</td><td>${money(d.online)}</td><td>${money(d.total - d.online)}</td><td>${d.n}</td><td>${bar(d.total, maxDay)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">此範圍沒有收款。</td></tr>';
    const maxM = Math.max(0, ...r.byMethod.map(x => x.total));
    $('bymethod').innerHTML = r.byMethod.map(x => `<tr><th scope="row">${pmChip(x.method)}</th><td style="font-weight:400">${money(x.total)}</td><td class="muted">${x.n} 筆</td><td style="width:35%">${bar(x.total, maxM)}</td></tr>`).join('') || '<tr><td class="muted">—</td></tr>';
    $('bystatus').innerHTML = [['confirmed', '已確認（未到）'], ['completed', '已完成'], ['cancelled', '已取消'], ['no_show', '缺席']].map(([k, l]) => `<tr><th scope="row">${l}</th><td style="font-weight:400">${bk[k] || 0}</td><td class="muted">${nBk ? Math.round((bk[k] || 0) / nBk * 100) : 0}%</td></tr>`).join('') + `<tr><th scope="row">缺席率</th><td style="font-weight:400" colspan="2">${(bk.completed || 0) + (bk.no_show || 0) ? Math.round((bk.no_show || 0) / ((bk.completed || 0) + (bk.no_show || 0)) * 100) : 0}%</td></tr>`;
    const maxS = Math.max(0, ...r.byService.map(x => x.n));
    $('byservice').innerHTML = r.byService.map(x => `<tr><th scope="row">${x.minutes} 分鐘 · ${x.area}</th><td style="font-weight:400">${x.n}</td><td class="muted">完成 ${x.done}</td><td style="width:35%">${bar(x.n, maxS, 'blush')}</td></tr>`).join('') || '<tr><td class="muted">—</td></tr>';
    $('bytherapist').innerHTML = r.byTherapist.map(x => `<tr><th scope="row">${esc(x.therapist)}</th><td style="font-weight:400">${x.n} 個</td><td class="muted">${Math.round(x.minutes / 60 * 10) / 10} 小時</td><td class="muted">完成 ${x.done}</td></tr>`).join('') || '<tr><td class="muted">—</td></tr>';
    const c = r.customers; $('customers').innerHTML = [['新客（期內建立）', c.new_customers + ' 人'], ['有預約的客人', c.active_customers + ' 人'], ['回頭客（期前已到訪過）', c.returning_customers + ' 人'], ['回頭率', c.active_customers ? Math.round(c.returning_customers / c.active_customers * 100) + '%' : '—']].map(([k, v]) => `<tr><th scope="row">${k}</th><td style="font-weight:400">${v}</td></tr>`).join('');
    $('packs').innerHTML = [['期內售出', r.packs.sold + ' 張'], ['套票收入', money(r.packs.revenue)], ['售出次數', r.packs.credits + ' 次'], ['現時未用次數（全店）', r.liability.credits + ' 次'], ['未用次數價值（預收）', money(r.liability.value)]].map(([k, v]) => `<tr><th scope="row">${k}</th><td style="font-weight:400">${v}</td></tr>`).join('');
    const maxH = Math.max(0, ...r.byHour.map(x => x.n));
    $('byhour').innerHTML = r.byHour.map(x => `<tr><th scope="row">${pad(x.hour)}:00</th><td style="font-weight:400">${x.n}</td><td style="width:50%">${bar(x.n, maxH, 'almond')}</td></tr>`).join('') || '<tr><td class="muted">—</td></tr>';
  };
  fromEl.onchange = toEl.onchange = () => { $('range').querySelectorAll('button').forEach(b => b.classList.remove('on')); draw().catch(fail); };
  $('range').querySelectorAll('button').forEach(b => b.onclick = () => { setRange(b.dataset.r); draw().catch(fail); });
  setRange('month'); draw().catch(fail);
}

/* ---------- 員工及權限 ---------- */
function staff() {
  const rows = $('rows'); const ROLE = { owner: '老闆', manager: '店長', front: '前台' };
  const me = window.WS_ME || {};
  const draw = async () => {
    const r = await api('/admin/api/staff');
    rows.innerHTML = r.staff.map(s => `<tr style="${s.active ? '' : 'opacity:.55'}"><th scope="row">${esc(s.username)}${me.u === s.username ? ' <span class="muted">（我）</span>' : ''}</th><td>${esc(s.name || '—')}</td>
      <td><select class="role" data-id="${s.id}" ${!s.active ? 'disabled' : ''}>${Object.entries(ROLE).map(([k, l]) => `<option value="${k}" ${k === s.role ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td class="muted">${s.lastLoginAt ? md(key(new Date(s.lastLoginAt))) : '未登入過'}</td><td>${s.active ? '<span class="badge">使用中</span>' : '<span class="badge outline">已停用</span>'}</td>
      <td style="white-space:nowrap"><button class="btn ghost sm pw" data-id="${s.id}">重設密碼</button><button class="btn ghost sm tg" data-id="${s.id}" data-on="${s.active}">${s.active ? '停用' : '啟用'}</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">未有資料庫帳戶。</td></tr>';
    $('envnote').textContent = r.envUsers.length ? `另外有 ${r.envUsers.length} 個由 Railway 變數 ADMIN_USERS 設定的老闆帳戶：${r.envUsers.join('、')}。建議在這裡建立正式帳戶後，把該變數從 Railway 移除。` : '';
    rows.querySelectorAll('.role').forEach(sel => sel.onchange = () => api('/admin/api/staff/' + sel.dataset.id, { method: 'PATCH', body: { role: sel.value } }).then(() => { toast('已更新角色'); draw(); }).catch(e => { fail(e); draw(); }));
    rows.querySelectorAll('.pw').forEach(b => b.onclick = () => { const v = prompt('新密碼（至少 8 位）'); if (!v) return; api('/admin/api/staff/' + b.dataset.id, { method: 'PATCH', body: { password: v } }).then(() => toast('已重設密碼')).catch(fail); });
    rows.querySelectorAll('.tg').forEach(b => b.onclick = () => { const on = b.dataset.on === 'true'; if (on && !confirm('停用後此員工立即不能登入。繼續？')) return; api('/admin/api/staff/' + b.dataset.id, { method: 'PATCH', body: { active: !on } }).then(draw).catch(fail); });
  };
  $('add').onsubmit = ev => { ev.preventDefault(); api('/admin/api/staff', { method: 'POST', body: { username: $('a-user').value, name: $('a-name').value, role: $('a-role').value, password: $('a-pass').value } }).then(() => { toast('已新增'); ev.target.reset(); draw(); }).catch(fail); };
  $('pw').onsubmit = ev => { ev.preventDefault(); api('/admin/api/staff/me', { method: 'POST', body: { current: $('p-cur').value, password: $('p-new').value } }).then(() => { toast('密碼已更改'); ev.target.reset(); }).catch(fail); };
  if (me.env) $('pwnote').textContent = '你目前用 Railway 變數的帳戶登入，密碼在 Railway 改。建議先在左邊為自己建立老闆帳戶。';
  draw().catch(fail);
}
/* ---------- Mindbody 匯入 ---------- */
function mindbody() {
  const when = s => s ? md(key(new Date(s))) + ' ' + pad(new Date(s).getHours()) + ':' + pad(new Date(s).getMinutes()) : '—';
  const sumText = o => o && o.customers ? `客人 +${o.customers.created}/更新 ${o.customers.updated} · 套票 +${o.packs.created}/更新 ${o.packs.updated}${o.packs.unmatched ? '/對不上 ' + o.packs.unmatched : ''} · 預約 +${o.bookings.created}/更新 ${o.bookings.updated}${o.bookings.noRoom ? '/未分配資源 ' + o.bookings.noRoom : ''} · 治療師 +${o.therapists.created}${o.errors && o.errors.length ? ' · 錯誤 ' + o.errors.length : ''}` : o && o.error ? '失敗：' + o.error : '';
  let timer = null;
  const draw = async () => {
    const r = await api('/admin/api/mindbody/status');
    $('mb-status').textContent = r.configured ? `已設定（Site ID ${r.siteId}）。${r.running ? '匯入進行中…' : ''}` : '未設定。請在 Railway 的 Variables 加入 MINDBODY_API_KEY、MINDBODY_SITE_ID、MINDBODY_STAFF_USER、MINDBODY_STAFF_PASS，再重新部署。';
    $('mb-dry').disabled = $('mb-run').disabled = !r.configured || !!r.running;
    const cur = r.runs[0];
    if (cur) { $('mb-log').style.display = cur.log ? '' : 'none'; $('mb-log').textContent = cur.log; const o = cur.summary || {};
      $('mb-summary').innerHTML = o.customers ? [['客人', `+${o.customers.created} · 更新 ${o.customers.updated}`], ['套票', `+${o.packs.created} · 更新 ${o.packs.updated}`], ['預約', `+${o.bookings.created} · 更新 ${o.bookings.updated}`], ['治療師', `+${o.therapists.created} · 對應 ${o.therapists.matched}`]].map(([k, v]) => `<div class="tile"><div>${k}${cur.dryRun ? '（預覽）' : ''}</div><div style="font-size:20px">${v}</div></div>`).join('') + (o.errors && o.errors.length ? `<p class="warnp" style="flex-basis:100%">${o.errors.map(esc).join('<br>')}</p>` : '') : ''; }
    $('mb-runs').innerHTML = r.runs.map(x => `<tr><th scope="row">${when(x.startedAt)}</th><td>${x.dryRun ? '預覽' : '正式匯入'}</td><td>${esc(x.actor.replace('staff:', ''))}</td><td class="${x.status === 'done' ? 'ok' : x.status === 'failed' ? 'warn' : 'muted'}">${{ running: '進行中', done: '完成', failed: '失敗' }[x.status]}</td><td class="muted" style="white-space:normal;font-size:12px">${esc(sumText(x.summary))}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">未匯入過。</td></tr>';
    if (r.running) { clearTimeout(timer); timer = setTimeout(() => draw().catch(fail), 2000); }
  };
  const start = dryRun => api('/admin/api/mindbody/import', { method: 'POST', body: { dryRun, since: $('mb-since').value || null } }).then(() => { toast(dryRun ? '預覽開始' : '匯入開始'); draw(); }).catch(fail);
  $('mb-test').onclick = () => { $('mb-test').disabled = true; $('mb-test-result').textContent = '連線中…'; api('/admin/api/mindbody/test', { method: 'POST' }).then(r => { $('mb-test-result').textContent = r.ok ? `連線成功：以 ${r.user || '員工'} 登入，Mindbody 有 ${r.clients ?? '?'} 位客人（${r.ms} ms）` : `連線失敗：${r.error}`; }).catch(fail).finally(() => $('mb-test').disabled = false); };
  $('mb-dry').onclick = () => start(true);
  $('mb-run').onclick = () => { if (confirm('正式匯入會把 Mindbody 的客人、套票餘額及預約寫入此系統。已對應的資料會更新。繼續？')) start(false); };
  draw().catch(fail);
}
return { calendar, clients, client, therapists, payments, packs, pricing, notifications, reports, staff, mindbody };
})();
