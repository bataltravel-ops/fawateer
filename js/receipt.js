import { groupLines } from './core/brands.js';
// Draws receipts on a 384px-wide canvas (58mm paper at 203 dpi). Text is drawn as pixels so Arabic prints correctly.
import { totalsUSD, totalsSYP } from './core/invoice.js';
import { statement } from './core/ledger.js';
import { fmtUSD, fmtSYP, toSYP, usd2 } from './core/money.js';
import { fmtDate } from './app.js';
import { watermarkMask, STRENGTHS } from './core/watermark.js';

// the logo is decoded once and reused; call loadLogo(settings) before drawing
let logo = { src: '', img: null };
export function loadLogo(s) {
  if (!s.logo) { logo = { src: '', img: null }; return Promise.resolve(); }
  if (logo.src === s.logo && logo.img) return Promise.resolve();
  return new Promise(res => {
    const img = new Image();
    img.onload = () => { logo = { src: s.logo, img }; res(); };
    img.onerror = () => res();
    img.src = s.logo;
  });
}

function drawWatermark(ctx, height, s, scale = 1) {
  if (!s.logo || logo.src !== s.logo || !logo.img) return;
  const img = logo.img;
  const k = Math.min(260 / img.width, 260 / img.height, 1.5) * scale;
  const w = Math.round(img.width * k), h = Math.round(img.height * k);
  const t = document.createElement('canvas'); t.width = w; t.height = h;
  const tc = t.getContext('2d'); tc.drawImage(img, 0, 0, w, h);
  const mask = watermarkMask(tc.getImageData(0, 0, w, h).data, w, h, STRENGTHS[s.logoStrength] || STRENGTHS.medium);
  const dots = tc.createImageData(w, h);
  for (let i = 0; i < mask.length; i++) if (mask[i]) dots.data[i * 4 + 3] = 255; // black dot, else transparent
  tc.clearRect(0, 0, w, h); tc.putImageData(dots, 0, 0);
  ctx.drawImage(t, Math.round((W * scale - w) / 2), Math.round((height * scale - h) / 2));
}

const W = 384, M = 6;
const FONT = '-apple-system, "SF Arabic", "Geeza Pro", Tahoma, Arial, sans-serif';

// 58 mm paper = 384 dots; 80 mm paper = 576 dots. The layout is the same, drawn 1.5x larger on 80 mm.
export const paperScale = s => (s?.paperWidth === 80 ? 1.5 : 1);

function pen(s = {}) {
  const k = paperScale(s);
  const c = document.createElement('canvas');
  c.width = W * k; c.height = 12000 * k;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.scale(k, k);
  x.fillStyle = '#000'; x.textBaseline = 'top';
  let y = 8;
  const font = (size, bold) => { x.font = `${bold ? 700 : 500} ${size}px ${FONT}`; };
  const api = {
    // right-aligned Arabic text
    right(t, size = 22, bold = false) { font(size, bold); x.direction = 'rtl'; x.textAlign = 'right'; x.fillText(t, W - M, y); },
    // left-aligned LTR (numbers)
    left(t, size = 22, bold = false) { font(size, bold); x.direction = 'ltr'; x.textAlign = 'left'; x.fillText(t, M, y); },
    // amount with a currency word after it, left-aligned: "22,275 ل.س"
    amount(n, cur, size = 22, bold = false) {
      font(size, bold); x.direction = 'ltr'; x.textAlign = 'left'; x.fillText(n, M, y);
      if (cur) { const w = x.measureText(n).width; font(Math.round(size * .8), bold); x.direction = 'rtl'; x.textAlign = 'right';
        const cw = x.measureText(cur).width; x.fillText(cur, M + w + 6 + cw, y + size * .15); }
    },
    center(t, size = 22, bold = false) { font(size, bold); x.direction = 'rtl'; x.textAlign = 'center'; x.fillText(t, W / 2, y); },
    wrapRight(t, size, bold) { font(size, bold); x.direction = 'rtl'; for (const para of String(t).split('\n')) for (const line of wrap(x, para, W - 2 * M)) { api.right(line, size, bold); api.nl(size + 8); } },
    wrapCenter(t, size, bold) { font(size, bold); x.direction = 'rtl'; for (const line of wrap(x, t, W - 2 * M)) { api.center(line, size, bold); api.nl(size + 6); } },
    nl(h) { y += h; },
    pair(label, value, size = 22, bold = false, cur = '') { api.right(label, size, bold); api.amount(value, cur, size, bold); api.nl(size + 8); },
    dash() { x.fillRect(M, y + 6, W - 2 * M, 2); y += 16; },
    dots() { for (let i = M; i < W - M; i += 8) x.fillRect(i, y + 6, 4, 2); y += 16; },
    box(t, size = 22) {
      font(size, true); x.direction = 'rtl'; x.textAlign = 'center';
      x.fillRect(M, y, W - 2 * M, size + 14); x.fillStyle = '#fff'; x.fillText(t, W / 2, y + 7); x.fillStyle = '#000'; y += size + 22;
    },
    get y() { return y; },
    finish() {
      const out = document.createElement('canvas');
      const h = Math.ceil(y + 12);
      out.width = W * k; out.height = Math.ceil(h * k);
      const o = out.getContext('2d'); o.fillStyle = '#fff'; o.fillRect(0, 0, out.width, out.height);
      drawWatermark(o, h, s, k); // dots drawn at printer resolution, not stretched
      o.globalCompositeOperation = 'multiply'; // text on top, the logo dots stay visible behind it
      o.drawImage(c, 0, 0);
      return out;
    },
  };
  return api;
}

function wrap(ctx, text, maxW) {
  const words = String(text).split(/\s+/); const lines = []; let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

function header(p, st) {
  const s = st.settings;
  if (s.storeName) p.wrapCenter(s.storeName, 28, true);
  if (s.taxNo) { p.center(`الرقم الضريبي: ${s.taxNo}`, 19); p.nl(25); }
  if (s.commercialReg) { p.center(`السجل التجاري: ${s.commercialReg}`, 19); p.nl(25); }
  if (s.industrialReg) { p.center(`السجل الصناعي: ${s.industrialReg}`, 19); p.nl(25); }
  if (s.address) p.wrapCenter(s.address, 19, false);
  if (s.phone) { p.center(`جوال: ${s.phone}`, 19); p.nl(25); }
  p.dash();
}

const runningBalance = (st, customerId, refId) => {
  const r = statement(st, customerId).find(x => x.ref?.id === refId);
  return r ? { usd: r.balance, syp: r.balanceSYP } : { usd: 0, syp: 0 };
};
// customer's balance after this document: USD line, plus SYP line when there is an SYP debt
function balanceLines(p, bal, title) {
  p.pair(title, fmtUSD(bal.usd), 21, true);
  if (bal.syp > 0.5) p.pair('', Math.round(bal.syp).toLocaleString('en-US'), 21, true, 'ل.س');
}

export function drawInvoice(inv, st, currency) {
  const p = pen(st.settings);
  const step = inv.rounding ?? st.settings.rounding ?? 1;
  const isSYP = currency === 'SYP';
  const cust = st.customers.find(c => c.id === inv.customerId);
  header(p, st);
  if (inv.voided) p.box('فاتورة ملغاة', 24);
  p.box(isSYP ? 'فاتورة — بالليرة السورية' : 'فاتورة — بالدولار', 21);
  p.pair(`فاتورة رقم ${inv.no}`, fmtDate(inv.date), 21, true);
  p.right(`العميل: ${cust ? cust.name : 'عميل نقدي'}`, 21); p.nl(30);
  p.dash();
  const money = isSYP ? v => Math.round(v).toLocaleString('en-US') : v => fmtUSD(v);
  const T = isSYP ? totalsSYP(inv, step) : null;
  const U = totalsUSD(inv);
  const lines = isSYP ? T.lines : inv.lines.map(l => ({ ...l, priceSYP: l.priceUSD, totalSYP: usd2(l.qty * l.priceUSD) }));
  const rets = isSYP ? T.returnLines : (inv.returns || []).map(l => ({ ...l, priceSYP: l.priceUSD, totalSYP: usd2(l.qty * l.priceUSD) }));
  const item = (l, sign = '') => {
    p.right(l.name, 22, true); p.left(sign + money(l.totalSYP), 22, true); p.nl(28);
    p.right(`${l.qty} ${l.unit || ''} × ${money(l.priceSYP)}`, 18); p.nl(28);
  };
  const groups = groupLines(lines);
  if (groups.length > 1) groups.forEach((g, i) => {
    if (i) p.dots();
    p.center(`— ${g.brand} —`, 23, true); p.nl(32);
    g.lines.forEach(l => item(l));
    p.pair(`مجموع ${g.brand}`, money(g.lines.reduce((a, l) => a + l.totalSYP, 0)), 19, false, isSYP ? 'ل.س' : ''); 
  });
  else lines.forEach(l => item(l));
  if (rets.length) { p.dots(); p.right('مرتجع:', 20, true); p.nl(28); rets.forEach(l => item(l, '-')); }
  p.dash();
  const cur = isSYP ? 'ل.س' : '';
  const t = isSYP ? T : U;
  if (t.returns || t.discount) p.pair('المجموع', money(t.subtotal), 20, false, cur);
  if (t.returns) p.pair('المرتجع', '-' + money(t.returns), 20, false, cur);
  if (t.discount) p.pair(`الخصم ${inv.discountPct}%`, '-' + money(t.discount), 20, false, cur);
  p.pair('الإجمالي', money(t.total), 26, true, cur);
  const paid = isSYP ? T.paid : U.paid;
  p.pair('المدفوع', money(paid), 21, false, cur);
  const left = isSYP ? T.left : Math.max(0, usd2(U.total - U.paid));
  p.pair('الباقي', money(left), 21, true, cur);
  if (cust && !inv.voided) {
    const bal = runningBalance(st, cust.id, inv.id);
    p.dash();
    balanceLines(p, bal, 'الرصيد الكلي على العميل');
    if (isSYP && bal.syp <= 0.5 && bal.usd > 0.005) p.pair('ما يعادل', Math.round(toSYP(bal.usd, inv.rate, step)).toLocaleString('en-US'), 19, false, 'ل.س');
  }
  if (isSYP) { p.dash(); p.pair('سعر الصرف', `$1 = ${inv.rate.toLocaleString('en-US')}`, 19, false, 'ل.س'); }
  if (inv.note) { p.dash(); p.right('ملاحظات:', 19, true); p.nl(28); p.wrapRight(inv.note, 20); }
  p.nl(8); p.center('شكراً لتعاملكم', 21, true); p.nl(30);
  return p.finish();
}

export function drawPayment(pay, st) {
  const p = pen(st.settings);
  const cust = st.customers.find(c => c.id === pay.customerId);
  header(p, st);
  p.box('إيصال استلام دفعة', 22);
  p.pair('التاريخ', fmtDate(pay.date), 20);
  p.right(`العميل: ${cust?.name || ''}`, 21); p.nl(30);
  p.dash();
  if (pay.usd) p.pair('المبلغ بالدولار', fmtUSD(pay.usd), 22, true);
  if (pay.syp) p.pair('المبلغ بالليرة', Math.round(pay.syp).toLocaleString('en-US'), 22, true, 'ل.س');
  if (pay.syp) p.pair('سعر الصرف', `$1 = ${pay.rate.toLocaleString('en-US')}`, 18, false, 'ل.س');
  if (pay.note) { p.right(pay.note, 19); p.nl(28); }
  p.dash();
  const bal = runningBalance(st, pay.customerId, pay.id);
  balanceLines(p, bal, 'الرصيد المتبقي');
  p.nl(8); p.center('شكراً لكم', 21, true); p.nl(30);
  return p.finish();
}

export function drawTest(st) {
  const p = pen(st.settings);
  header(p, st);
  p.box('صفحة تجربة', 24);
  p.right('الطابعة تعمل بشكل صحيح ✓', 22); p.nl(32);
  p.pair('سكر 1 كغ', '$12.50', 22);
  p.pair('التاريخ', fmtDate(new Date().toISOString().slice(0, 16)), 20);
  p.nl(20);
  return p.finish();
}
