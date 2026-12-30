// 電郵通知：以 Senses 的 SMTP（例如 Google Workspace 的 cs@senses-studio.co）寄出，款式跟 design/booking/email-notifications。
// 設定：SMTP_HOST、SMTP_PORT、SMTP_USER、SMTP_PASS、MAIL_FROM（例如 "Senses Studio <cs@senses-studio.co>"）。
// 四樣未齊就不寄，但仍會把電郵記錄在資料庫，後台可見。
const nodemailer = require('nodemailer');

const cfg = () => ({ host: process.env.SMTP_HOST || '', port: Number(process.env.SMTP_PORT || 465), user: process.env.SMTP_USER || '', pass: process.env.SMTP_PASS || '', from: process.env.MAIL_FROM || '', replyTo: process.env.MAIL_REPLY_TO || '' });
const isConfigured = () => { const c = cfg(); return !!(c.host && c.user && c.pass && c.from); };
let transport = null, transportKey = '';
function getTransport() {
  const c = cfg(), key = [c.host, c.port, c.user, c.pass].join('|');
  if (!transport || transportKey !== key) {
    transportKey = key;
    transport = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.port === 465, auth: { user: c.user, pass: c.pass }, ignoreTLS: process.env.SMTP_IGNORE_TLS === 'true', connectionTimeout: 15e3, greetingTimeout: 15e3, socketTimeout: 30e3 });
  }
  return transport;
}
/** 寄出一封電郵。回傳 { id }；SMTP 未設定會拋出 not_configured。*/
async function send({ to, subject, html, text }) {
  if (!isConfigured()) throw Object.assign(new Error('not_configured'), { code: 'not_configured' });
  const c = cfg();
  const info = await getTransport().sendMail({ from: c.from, to, subject, html, text, replyTo: c.replyTo || undefined });
  return { id: info.messageId || '' };
}

/* ---------- 版面（跟設計稿：cream 卡片、serif 標題、ivory 資料表） ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const C = { sand: '#ece4dc', cream: '#f5efea', ivory: '#fbf8f4', linen: '#e9e0d8', taupe: '#8b7466', taupeSoft: '#a8988c', espresso: '#3a322c', ink: '#2e2622', fg2: '#6a5b53', clay: '#c8b4a4' };
const FONT = "'Cormorant Garamond','Noto Serif TC',Georgia,serif", SANS = "'Montserrat','Noto Sans TC',-apple-system,Helvetica,Arial,sans-serif";
const row = (k, v, last) => `<tr><th align="left" style="border-bottom:${last ? 0 : '1px solid ' + C.sand};font-weight:300;color:${C.taupeSoft};padding:11px 0;white-space:nowrap;vertical-align:top;font-family:${SANS};font-size:13px">${esc(k)}</th><td align="right" style="border-bottom:${last ? 0 : '1px solid ' + C.sand};color:${C.espresso};padding:11px 0 11px 16px;font-weight:400;font-family:${SANS};font-size:13px;line-height:1.5">${v}</td></tr>`;
const button = (label, href, primary) => `<a href="${esc(href)}" style="display:block;text-align:center;text-decoration:none;font-weight:500;font-size:12px;letter-spacing:.16em;text-transform:uppercase;border-radius:999px;padding:17px 24px;font-family:${SANS};${primary ? `background:${C.espresso};color:${C.ivory}` : `background:transparent;color:${C.espresso};border:1px solid ${C.clay}`}">${esc(label)}</a>`;
const icon = { check: '<path d="M20 6 9 17l-5-5"/>', calendar: '<rect x="3" y="4" width="18" height="18" rx="4"/><path d="M8 2v4M16 2v4M3 10h18"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', pack: '<path d="M4 7h16v12H4zM4 11h16M9 7V5a3 3 0 0 1 6 0v2"/>' };

/** 整封電郵的 HTML。rows 為 [[標籤, 值(HTML)]...]，buttons 為 [[文字, 連結, 是否主要]...] */
function layout({ title, intro, rows, note, buttons = [], glyph = 'check', origin, logoUrl, location }) {
  const addr = location ? `${esc(location.address)}${/Tsim Sha Tsui/.test(location.address) ? ' (TST MTR Exit A2)' : ''}` : '';
  const wa = location && location.whatsapp ? location.whatsapp.replace(/\D/g, '') : '98810801';
  return `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${C.sand}">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${C.sand}"><tr><td align="center" style="padding:32px 16px 48px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:${C.cream};border-radius:20px;overflow:hidden;font-family:${SANS};color:${C.ink}">
  <tr><td align="center" style="padding:34px 28px 0"><img src="${esc(logoUrl)}" alt="Senses Studio" height="32" style="height:32px;display:inline-block;border:0"></td></tr>
  <tr><td align="center" style="padding:30px 28px 0">
    <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 auto"><tr><td align="center" valign="middle" width="52" height="52" style="width:52px;height:52px;border-radius:26px;background:${C.taupe};color:${C.ivory}"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" style="fill:none;stroke:${C.ivory};stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round">${icon[glyph] || icon.check}</svg></td></tr></table>
    <div style="margin-top:22px;font-size:10px;font-weight:500;letter-spacing:.28em;line-height:1.7;text-transform:uppercase;color:${C.taupe}">Within Senses - Recovery Massage</div>
    <h1 style="font-family:${FONT};font-weight:400;font-size:32px;line-height:1.1;color:${C.espresso};margin:10px 0 12px">${esc(title)}</h1>
    <p style="margin:0;font-size:13px;line-height:1.7;color:${C.fg2}">${intro}</p>
  </td></tr>
  <tr><td style="padding:26px 28px 0">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${C.ivory};border-radius:20px;border:1px solid ${C.linen}"><tr><td style="padding:8px 22px">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">${rows.map(([k, v], i) => row(k, v, i === rows.length - 1)).join('')}</table>
    </td></tr></table>
    ${note ? `<p style="margin:16px 4px 0;font-size:12px;line-height:1.7;color:${C.taupe}">${note}</p>` : ''}
    ${buttons.length ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:24px">${buttons.map(([l, h, p]) => `<tr><td style="padding-bottom:10px">${button(l, h, p)}</td></tr>`).join('')}</table>` : ''}
  </td></tr>
  <tr><td align="center" style="margin-top:24px;padding:22px 28px 30px;border-top:1px solid ${C.linen};font-size:11px;line-height:1.8;color:${C.taupe}">
    <div>Senses Studio</div><div>${addr}</div>
    <div><a href="https://wa.me/852${wa}" style="color:${C.taupe};font-weight:400;text-decoration:none;border-bottom:1px solid ${C.clay};padding-bottom:1px">WhatsApp ${esc(location ? location.whatsapp : '9881 0801')}</a></div>
    <div>如需協助，請回覆此電郵或經 WhatsApp 聯絡我們。</div>
  </td></tr>
</table></td></tr></table></body></html>`;
}
const textOf = html => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<\/(tr|p|div|h1|td)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

module.exports = { isConfigured, send, layout, textOf, esc };
