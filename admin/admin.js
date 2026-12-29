/* 後台示範資料與畫面。第 2 階段接資料庫後，這裡的 DEMO 會換成 API。 */
window.WS = (() => {
'use strict';
const WD = ['日', '一', '二', '三', '四', '五', '六'];
const pad = n => String(n).padStart(2, '0');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); x.setHours(0, 0, 0, 0); return x; };
const TODAY = addDays(new Date(), 0);
const md = d => (d.getMonth() + 1) + '月' + d.getDate() + '日';
const mdw = d => md(d) + '（' + WD[d.getDay()] + '）';
const tToM = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const mToT = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
const DUR = { 30: '肩頸', 45: '肩頸', 60: '全身', 90: '全身' };
const money = n => '$' + n.toLocaleString('en-US');

const CLIENTS = {
  'c-001': { name: '陳嘉欣', phone: '+852 9123 4567', email: 'kayan.chan@gmail.com', login: 'Google', pack: { title: '60 分鐘 · 全身 · 5 次套票', total: 5, left: 3, bought: '12月25日' }, firstVisit: '2026 年 11 月 10 日', notes: '', tags: ['套票客戶'] },
  'c-002': { name: '李慧敏', phone: '+852 9234 5678', email: 'wm.lee@example.com', login: '電話', pack: null, firstVisit: '2026 年 10 月 2 日', notes: '', tags: [] },
  'c-003': { name: '黃子晴', phone: '+852 9345 6789', email: 'tc.wong@example.com', login: 'Google', pack: null, firstVisit: '2026 年 12 月 1 日', notes: '右肩舊患，避免過重力度。', tags: [] },
  'c-004': { name: '張美玲', phone: '+852 9456 7890', email: 'ml.cheung@example.com', login: '電話', pack: null, firstVisit: '2026 年 12 月 15 日', notes: '', tags: ['首次客'] },
  'c-005': { name: '林凱婷', phone: '+852 9567 8901', email: 'ht.lam@example.com', login: 'Google', pack: null, firstVisit: '2026 年 11 月 20 日', notes: '', tags: [] },
  'c-006': { name: '何詠琪', phone: '+852 9678 9012', email: 'wk.ho@example.com', login: '電話', pack: null, firstVisit: '2026 年 9 月 8 日', notes: '', tags: [] },
};
// 以本週（週一起）為基準的示範預約：dow 0=週一 … 6=週日
const WEEK = [
  { dow: 0, time: '11:30', dur: 30, c: 'c-002', th: 'A', ref: 'SS-2398', pay: '$280 · Visa' },
  { dow: 0, time: '14:30', dur: 60, c: 'c-001', th: '', ref: 'SS-2403', pay: '套票扣減 1 次' },
  { dow: 0, time: '17:00', dur: 90, c: 'c-003', th: 'B', ref: 'SS-2401', pay: '$850 · Apple Pay' },
  { dow: 1, time: '12:00', dur: 45, c: 'c-004', th: 'A', ref: 'SS-2405', pay: '$350 · 首次' },
  { dow: 1, time: '18:00', dur: 60, c: 'c-005', th: 'A', ref: 'SS-2406', pay: '$650 · Visa' },
  { dow: 2, time: '13:00', dur: 60, c: 'c-006', th: 'B', ref: 'SS-2407', pay: '$650 · Alipay HK' },
  { dow: 2, time: '15:30', dur: 30, c: 'c-002', th: 'B', ref: 'SS-2408', pay: '$280 · Visa' },
  { dow: 3, time: '11:00', dur: 90, c: 'c-003', th: 'A', ref: 'SS-2409', pay: '$850 · Visa' },
  { dow: 3, time: '16:00', dur: 45, c: 'c-005', th: '', ref: 'SS-2410', pay: '$380 · Visa' },
  { dow: 4, time: '14:30', dur: 60, c: 'c-001', th: 'A', ref: 'SS-2411', pay: '套票扣減 1 次' },
  { dow: 5, time: '11:00', dur: 60, c: 'c-004', th: 'B', ref: 'SS-2412', pay: '$650 · Visa' },
  { dow: 5, time: '12:30', dur: 60, c: 'c-006', th: 'B', ref: 'SS-2413', pay: '$650 · Visa' },
  { dow: 5, time: '15:00', dur: 90, c: 'c-002', th: 'A', ref: 'SS-2414', pay: '$850 · Visa' },
  { dow: 6, time: '13:30', dur: 30, c: 'c-005', th: 'A', ref: 'SS-2415', pay: '$280 · Visa' },
];
const monday = d => addDays(d, -((d.getDay() + 6) % 7));
const THERAPISTS = ['未編配', '治療師 A', '治療師 B'];

function calendar() {
  let weekOff = 0, sel = WEEK[1], assign = {};
  const $ = id => document.getElementById(id);
  const draw = () => {
    const mon = addDays(monday(TODAY), weekOff * 7), sun = addDays(mon, 6);
    $('range').textContent = md(mon) + ' – ' + md(sun);
    const events = WEEK.map(e => ({ ...e, th: assign[e.ref] ?? e.th, date: addDays(mon, e.dow) }));
    $('n-week').textContent = events.length;
    $('n-today').textContent = events.filter(e => e.date.getTime() === TODAY.getTime()).length;
    $('n-un').textContent = events.filter(e => !e.th).length;
    let h = '<div></div>';
    for (let i = 0; i < 7; i++) { const d = addDays(mon, i), today = d.getTime() === TODAY.getTime(); h += `<div class="dh"><small>週${WD[d.getDay()]}${today ? ' · 今日' : ''}</small><b class="${today ? 'today' : ''}">${d.getDate()}</b></div>`; }
    h += '<div class="hours">' + Array.from({ length: 10 }, (_, i) => `<div style="top:${i * 60}px">${11 + i}:00</div>`).join('') + '</div>';
    for (let i = 0; i < 7; i++) {
      const d = addDays(mon, i);
      h += `<div class="col ${d.getTime() === TODAY.getTime() ? 'today' : ''}">` + events.filter(e => e.dow === i).map(e => {
        const top = tToM(e.time) - 660, hgt = e.dur;
        const cls = e.th ? e.th : 'none';
        return `<a href="#" class="ev ${cls} ${e.ref === sel.ref ? 'sel' : ''}" data-ref="${e.ref}" style="top:${top}px;height:${hgt}px;padding:${hgt <= 30 ? '5px 8px' : '7px 8px'}">
          <div style="white-space:nowrap"><b>${e.time}</b> ${esc(CLIENTS[e.c].name)}</div>${hgt >= 45 ? `<div class="m">${e.dur} 分鐘</div>` : ''}${hgt >= 60 ? (e.th ? `<div class="m">治療師 ${e.th}</div>` : '<div class="u">未編配</div>') : ''}</a>`;
      }).join('') + '</div>';
    }
    $('grid').innerHTML = h;
    const e = events.find(x => x.ref === sel.ref) || events[0], c = CLIENTS[e.c];
    $('detail').innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px"><div class="label">已選預約</div><span class="badge"><i></i>已付款</span></div>
      <h2 class="serif" style="font-weight:400;font-size:30px;line-height:1.1;color:var(--espresso);margin:12px 0 4px">${esc(c.name)}</h2><div class="muted">${esc(c.phone)}</div>
      <div class="kvs">${[['預約編號', `<span style="letter-spacing:.06em">${e.ref}</span>`], ['療程', `${e.dur} 分鐘 · ${DUR[e.dur]}`], ['日期', mdw(e.date)], ['時間', `${e.time} – ${mToT(tToM(e.time) + e.dur)}`], ['付款', e.pay], ['來源', '網上預約']].map(([k, v]) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`).join('')}</div>
      <div class="sec"><div class="field"><label for="th">治療師</label><select id="th">${THERAPISTS.map((t, i) => `<option value="${i ? t.slice(-1) : ''}" ${(e.th || '') === (i ? t.slice(-1) : '') ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        ${e.th ? '' : '<p class="warnp">此預約尚未編配治療師。</p>'}</div>
      <div class="sec"><div class="label">健康及注意事項</div><p class="note" style="font-size:13px;margin-top:8px">${c.notes ? esc(c.notes) : '客人未有填寫。'}</p></div>
      <div style="margin-top:24px;display:flex;flex-wrap:wrap;gap:8px"><button class="btn sec sm" disabled title="第 2 階段製作">改期</button><button class="btn ghost sm" disabled title="第 2 階段製作">取消預約</button></div>
      <p class="note">預約時間 12 小時前可免費改期或取消；12 小時內只可改期。</p>
      <a href="/admin/clients/${e.c}" class="ul" style="display:inline-block;margin-top:16px">查看客戶檔案</a>`;
    $('th').onchange = ev => { assign[e.ref] = ev.target.value; draw(); };
    $('grid').querySelectorAll('.ev').forEach(a => a.onclick = ev => { ev.preventDefault(); sel = WEEK.find(x => x.ref === a.dataset.ref); draw(); });
  };
  $('prev').onclick = () => { weekOff--; draw(); };
  $('next').onclick = () => { weekOff++; draw(); };
  draw();
}

function clients() {
  const rows = document.getElementById('rows'), q = document.getElementById('q');
  const visits = { 'c-001': 2, 'c-002': 6, 'c-003': 1, 'c-004': 0, 'c-005': 3, 'c-006': 4 };
  const draw = () => {
    const s = (q.value || '').trim().toLowerCase();
    rows.innerHTML = Object.entries(CLIENTS).filter(([, c]) => !s || c.name.includes(s) || c.phone.replace(/\s/g, '').includes(s.replace(/\s/g, ''))).map(([id, c]) => {
      const next = WEEK.filter(e => e.c === id).map(e => addDays(monday(TODAY), e.dow)).sort((a, b) => a - b)[0];
      return `<tr><th scope="row"><a href="/admin/clients/${id}">${esc(c.name)}</a></th><td>${esc(c.phone)}</td><td>${visits[id]} 次</td><td>${c.pack ? c.pack.left + ' 次' : '<span class="muted">—</span>'}</td><td>${next ? mdw(next) : '<span class="muted">—</span>'}</td><td>${c.tags.length ? `<span class="badge blush">${c.tags[0]}</span>` : '<span class="muted">一般</span>'}</td></tr>`;
    }).join('') || '<tr><td colspan="6" class="muted">沒有符合的客戶。</td></tr>';
  };
  q.oninput = draw; draw();
}

function client() {
  const id = location.pathname.split('/').pop(), c = CLIENTS[id], m = document.getElementById('client');
  if (!c) { m.innerHTML = '<h1 class="pg">找不到此客戶</h1><p class="note" style="font-size:13px"><a href="/admin/clients">返回客戶列表</a></p>'; return; }
  const mon = monday(TODAY);
  const hist = WEEK.filter(e => e.c === id).map(e => ({ ...e, date: addDays(mon, e.dow) }));
  const past = id === 'c-001' ? [
    { date: addDays(TODAY, -21), time: '11:00', dur: 30, th: 'B', status: '已完成', pay: '$280' },
    { date: addDays(TODAY, -49), time: '18:30', dur: 60, th: 'A', status: '已完成', pay: '$600 · 首次' }] : [];
  const rows = [...hist.map(e => ({ ...e, status: e.date.getTime() === TODAY.getTime() ? '今日' : e.date > TODAY ? '已確認' : '已完成' })), ...past];
  const purchases = id === 'c-001' ? [['12月25日', '5 次套票 · 60 分鐘 全身', 'PK-0318', '$2,825', 'Visa •••• 4242'], ['12月6日', '30 分鐘 · 肩頸 · 單次', 'SS-2210', '$280', 'Visa •••• 4242'], ['11月7日', '60 分鐘 · 全身 · 首次體驗價', 'SS-2144', '$600', 'Visa •••• 4242']] : hist.map(e => [md(addDays(e.date, -3)), `${e.dur} 分鐘 · ${DUR[e.dur]} · 單次`, e.ref, e.pay.split(' · ')[0], e.pay.split(' · ')[1] || 'Visa']);
  const spent = purchases.reduce((s, r) => s + Number(r[3].replace(/[^\d]/g, '')), 0);
  m.innerHTML = `<div class="crumb"><a href="/admin/clients">客戶</a> / ${esc(c.name)}</div>
    <div style="margin-top:20px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:20px">
      <div style="display:flex;align-items:center;gap:20px"><div class="avatar" aria-hidden="true">${esc(c.name[0])}</div><div><h1 class="pg" style="margin:0">${esc(c.name)}<span class="demo-tag">示範資料</span></h1>
        <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:8px">${c.tags.map(t => `<span class="badge blush">${t}</span>`).join('')}<span class="badge outline">${c.login} 登入</span></div></div></div>
      <div style="display:flex;flex-wrap:wrap;gap:8px"><button class="btn sec" disabled title="第 2 階段製作">編輯資料</button><button class="btn" disabled title="第 2 階段製作">新增預約</button></div></div>
    <div style="margin-top:24px;display:flex;flex-wrap:wrap;gap:14px">
      <div class="tile"><div>已完成到訪</div><div>${rows.filter(r => r.status === '已完成').length} 次</div></div><div class="tile"><div>即將到來</div><div>${rows.filter(r => r.status !== '已完成').length} 個預約</div></div>
      <div class="tile"><div>累計消費</div><div>${money(spent)}</div></div><div class="tile"><div>套票餘額</div><div>${c.pack ? c.pack.left + ' 次' : '—'}</div></div></div>
    <div class="grid2">
      <div style="flex:999 1 560px;min-width:0;display:flex;flex-direction:column;gap:24px">
        <section class="panel"><h2>預約紀錄</h2><div style="overflow-x:auto"><table class="t"><thead><tr><th scope="col">日期</th><th scope="col">時間</th><th scope="col">療程</th><th scope="col">治療師</th><th scope="col">狀態</th><th scope="col">付款</th></tr></thead><tbody>
          ${rows.sort((a, b) => b.date - a.date).map(r => `<tr><th scope="row">${mdw(r.date)}</th><td>${r.time} – ${mToT(tToM(r.time) + r.dur)}</td><td>${r.dur} 分鐘 · ${DUR[r.dur]}</td><td class="${r.th ? '' : 'warn'}">${r.th ? '治療師 ' + r.th : '未編配'}</td><td class="${r.status === '已完成' ? 'muted' : 'ok'}">${r.status}</td><td>${esc(r.pay)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">未有預約。</td></tr>'}
        </tbody></table></div></section>
        <section class="panel"><h2>購買紀錄</h2><div style="overflow-x:auto"><table class="t"><thead><tr><th scope="col">購買日期</th><th scope="col">項目</th><th scope="col">編號</th><th scope="col">金額</th><th scope="col">付款方式</th></tr></thead><tbody>
          ${purchases.map(r => `<tr><th scope="row">${r[0]}</th><td>${r[1]}</td><td style="letter-spacing:.04em">${r[2]}</td><td style="font-weight:400">${r[3]}</td><td>${r[4]}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">未有購買紀錄。</td></tr>'}
        </tbody></table></div></section>
      </div>
      <div style="flex:1 1 300px;max-width:380px;display:flex;flex-direction:column;gap:24px">
        <section class="panel"><div class="label">聯絡資料</div><div class="kvs" style="margin-top:14px">
          <div class="kv"><span>電話</span><span>${esc(c.phone)}</span></div><div class="kv"><span>電郵</span><span style="overflow-wrap:anywhere">${esc(c.email)}</span></div><div class="kv"><span>提醒方式</span><span>WhatsApp 及電郵</span></div><div class="kv"><span>首次到訪</span><span>${c.firstVisit}</span></div></div></section>
        ${c.pack ? `<section class="pack" style="margin:0;border-radius:16px"><div class="ey">${c.pack.title}</div><div style="display:flex;align-items:baseline;gap:8px;margin-top:10px"><div class="serif" style="font-size:44px;line-height:1">${c.pack.left}</div><div style="font-size:12px;opacity:.85">次餘額 · 共 ${c.pack.total} 次</div></div>
          <div class="dots">${Array.from({ length: c.pack.total }, (_, i) => `<i style="opacity:${i < c.pack.left ? 1 : .25}"></i>`).join('')}</div>
          <div style="font-size:12px;opacity:.8;margin-top:12px;line-height:1.7">已用 ${c.pack.total - c.pack.left} 次 · 購買日期 ${c.pack.bought}<br>有效期 [待定]</div>
          <button class="btn sm" style="margin-top:20px;background:transparent;border-color:rgba(245,239,234,.5);color:var(--cream)" disabled title="第 2 階段製作">調整次數</button></section>` : ''}
        <section class="panel"><div class="label">健康及注意事項</div><p class="note" style="font-size:13px;margin:8px 0 20px">${c.notes ? esc(c.notes) : '客人未有填寫。'}</p>
          <div class="field"><label for="memo">內部備註</label><textarea id="memo" placeholder="只有員工看到，例如偏好力度、舊患位置" style="height:150px"></textarea><div class="hint">示範版本：備註不會儲存。</div></div></section>
      </div>
    </div>`;
}
return { calendar, clients, client };
})();
