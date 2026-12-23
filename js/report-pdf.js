// A4 PDF reports for the accountant. Each page is drawn on a canvas (so Arabic shapes correctly)
// and packed into a PDF as an image.
import { imagesToPdf } from './core/pdf.js';
import { dayReport, daySales } from './core/inventory.js';
import { balances } from './core/ledger.js';
import { totalsUSD, totalsSYP } from './core/invoice.js';
import { fmtUSD, fmtSYP, usd2 } from './core/money.js';
import { shareOrDownload } from './db.js';
import { brandSales } from './core/brands.js';
import { cashBook } from './core/cash.js';

const W = 1240, H = 1754, M = 80;               // A4 at 150 dpi
const FONT = '-apple-system, "SF Arabic", "Geeza Pro", Tahoma, Arial, sans-serif';
const INK = '#111', GREY = '#666', LINE = '#c8c8cc', HEAD = '#eef1f6', RED = '#c62828';

function fmtDay(d) { const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}`; }
function stamp() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function doc(st, title, subtitle) {
  const pages = [];
  let x, y;
  const font = (size, bold) => { x.font = `${bold ? 700 : 500} ${size}px ${FONT}`; };
  const text = (t, px, size, { bold = false, align = 'right', color = INK, dir = 'rtl' } = {}) => {
    font(size, bold); x.fillStyle = color; x.direction = dir; x.textAlign = align; x.fillText(String(t), px, y);
  };
  const fit = (t, maxW) => { // shorten long cell text with an ellipsis
    t = String(t ?? ''); if (x.measureText(t).width <= maxW) return t;
    while (t.length > 1 && x.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t + '…';
  };
  function newPage() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.textBaseline = 'alphabetic';
    pages.push(c); y = M + 30;
    if (pages.length === 1) {
      if (st.settings.storeName) { text(st.settings.storeName, W - M, 40, { bold: true }); y += 52; }
      text(title, W - M, 34, { bold: true }); y += 44;
      if (subtitle) { text(subtitle, W - M, 24, { color: GREY }); y += 20; }
    } else { text(title, W - M, 24, { bold: true, color: GREY }); }
    y += 16; x.fillStyle = INK; x.fillRect(M, y, W - 2 * M, 3); y += 40;
  }
  const need = h => { if (y + h > H - M - 40) newPage(); };
  newPage();

  const api = {
    section(t) { need(110); y += 18; text(t, W - M, 28, { bold: true }); y += 22; },
    need,
    newPage() { newPage(); },
    // dark heading bar of an invoice block: right text and left text
    bar(rightT, leftT, { muted = false } = {}) {
      const top = y, bh = 50;
      x.fillStyle = muted ? '#e5e5ea' : '#dde3ee'; x.beginPath(); x.roundRect(M, top, W - 2 * M, bh, 10); x.fill();
      y = top + 34; text(rightT, W - M - 14, 23, { bold: true, color: muted ? GREY : INK });
      if (leftT) text(leftT, M + 14, 23, { bold: true, align: 'left', dir: 'rtl', color: muted ? GREY : INK });
      y = top + bh + 6;
    },
    // a line of text, wrapped onto more lines when it is wider than the page
    line(t, { color = INK, bold = false, size = 20 } = {}) {
      font(size, bold);
      const maxW = W - 2 * M - 16, out = [];
      for (const para of String(t).split('\n')) {
        let cur = '';
        for (const w of para.split(' ')) { const next = cur ? cur + ' ' + w : w; if (cur && x.measureText(next).width > maxW) { out.push(cur); cur = w; } else cur = next; }
        out.push(cur);
      }
      for (const l of out) { need(34); y += 24; text(fit(l, maxW), W - M - 8, size, { color, bold }); y += 10; }
    },
    note(t, color = GREY) { need(50); y += 22; text(t, W - M, 21, { color }); y += 18; },
    // cols: [{ t: 'heading', w: fraction, num: true }] laid out right to left; rows: arrays of cells
    table(cols, rows, { total, compact = false, title } = {}) {
      const width = W - 2 * M, rowH = compact ? 38 : 46, fs = compact ? 19 : 21, sum = cols.reduce((a, c) => a + c.w, 0);
      const xs = []; let right = W - M;
      for (const c of cols) { const w = c.w / sum * width; xs.push({ right, w }); right -= w; }
      const drawRow = (cells, { head = false, bold = false, fill = null } = {}) => {
        const top = y;
        if (fill) { x.fillStyle = fill; x.fillRect(M, top, width, rowH); }
        y = top + (compact ? 26 : 31);
        cells.forEach((v, i) => {
          const { right: r, w } = xs[i], c = cols[i];
          const cell = v && typeof v === 'object' ? v : { v };
          font(fs, head || bold || cell.bold);
          const t = fit(cell.v, w - 16);
          if (c.num && !head) text(t, r - 8, fs, { bold: bold || cell.bold, align: 'right', dir: 'ltr', color: cell.color || INK });
          else text(t, r - 8, fs, { bold: head || bold || cell.bold, color: cell.color || INK });
        });
        y = top + rowH;
        x.fillStyle = LINE; x.fillRect(M, y - 1, width, 1);
      };
      const header = () => drawRow(cols.map(c => c.t), { head: true, fill: HEAD });
      need(rowH * 2); header();
      // a row may be {cells, fill} for a sub-heading inside the table
      for (const r of rows) {
        if (y + rowH > H - M - 40) { newPage(); if (title) { y += 6; text(title + ' (تابع)', W - M, 20, { bold: true, color: GREY }); y += 16; } header(); }
        if (Array.isArray(r)) drawRow(r); else drawRow(r.cells, { fill: r.fill });
      }
      if (total) { need(rowH); drawRow(total, { bold: true, fill: HEAD }); }
      y += 14;
    },
    // big figure boxes in a row
    boxes(items) {
      const gap = 20, n = items.length, w = (W - 2 * M - gap * (n - 1)) / n, bh = 120;
      need(bh + 20);
      items.forEach((it, i) => {
        const r = W - M - i * (w + gap), top = y;
        x.fillStyle = HEAD; x.beginPath(); x.roundRect(r - w, top, w, bh, 14); x.fill();
        y = top + 36; text(it.k, r - 18, 20, { color: GREY });
        y = top + 76; text(it.v, r - 18, 30, { bold: true, color: it.color || INK, dir: 'ltr' });
        if (it.v2) { y = top + 106; text(it.v2, r - 18, 20, { color: GREY, dir: 'ltr' }); }
        y = top;
      });
      y += bh + 20;
    },
    finish() {
      pages.forEach((c, i) => {
        x = c.getContext('2d'); y = H - M + 10;
        text(`صفحة ${i + 1} من ${pages.length}`, W - M, 18, { color: GREY });
        text(`أُنشئ في ${stamp()}`, M, 18, { color: GREY, align: 'left', dir: 'rtl' });
      });
      return pages;
    },
  };
  return api;
}

async function toPdf(pages) {
  const imgs = [];
  for (const c of pages) {
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
    imgs.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height });
    c.width = c.height = 0; // free the page's memory (long reports on the phone)
  }
  return new Blob([imagesToPdf(imgs)], { type: 'application/pdf' });
}

const custName = (st, id) => st.customers.find(c => c.id === id)?.name || 'عميل نقدي';
const dash = v => v ? v : '';

export function dailyPages(st, day) {
  const s = daySales(st, day);
  const d = doc(st, 'تقرير المبيعات اليومي', `التاريخ: ${fmtDay(day)}${st.settings.rate ? ` · سعر الصرف: $1 = ${st.settings.rate.toLocaleString('en-US')} ل.س` : ''}`);
  d.boxes([
    { k: `المبيعات (${s.invoices} فاتورة)`, v: fmtUSD(s.totalUSD) },
    { k: 'ديون جديدة', v: fmtUSD(s.newDebtUSD), color: RED },
    { k: 'مجموع النقد المستلم', v: fmtUSD(usd2(s.cashUSD + s.paymentsUSD)), v2: fmtSYP(s.cashSYP + s.paymentsSYP) },
  ]);
  d.table([{ t: 'البند', w: 4 }, { t: 'دولار', w: 2, num: true }, { t: 'ليرة سورية', w: 2, num: true }], [
    ['نقد مع الفواتير', fmtUSD(s.cashUSD), fmtSYP(s.cashSYP)],
    ['تحصيل ديون سابقة', fmtUSD(s.paymentsUSD), fmtSYP(s.paymentsSYP)],
  ], { total: ['المجموع', fmtUSD(usd2(s.cashUSD + s.paymentsUSD)), fmtSYP(s.cashSYP + s.paymentsSYP)] });

  const bs = brandSales(st, day);
  if (bs.length > 1) {
    d.section('المبيعات حسب الماركة');
    d.table([{ t: 'الماركة', w: 4 }, { t: 'الكمية', w: 2, num: true }, { t: 'المبيعات بالدولار', w: 2.4, num: true }],
      bs.map(b => [b.brand, String(b.qty), fmtUSD(b.usd)]), { total: ['المجموع', String(bs.reduce((a, b) => a + b.qty, 0)), fmtUSD(usd2(bs.reduce((a, b) => a + b.usd, 0)))] });
  }
  const invs = st.invoices.filter(i => i.date.slice(0, 10) === day).sort((a, b) => a.no - b.no);
  d.section('الفواتير');
  if (invs.length) {
    let tt = 0, tu = 0, tsy = 0, tl = 0;
    const rows = invs.map(i => {
      const t = totalsUSD(i), left = Math.max(0, usd2(t.total - t.paid));
      if (i.voided) return [String(i.no), { v: custName(st, i.customerId) + ' (ملغاة)', color: GREY }, { v: fmtUSD(t.total), color: GREY }, '', '', ''];
      tt += t.total; tu += i.paidUSD || 0; tsy += i.paidSYP || 0; tl += left;
      return [String(i.no), custName(st, i.customerId), fmtUSD(t.total), dash(i.paidUSD) && fmtUSD(i.paidUSD), dash(i.paidSYP) && fmtSYP(i.paidSYP), left > 0.005 ? { v: fmtUSD(left), color: RED } : ''];
    });
    d.table([{ t: 'رقم', w: 1 }, { t: 'العميل', w: 4 }, { t: 'الإجمالي', w: 2, num: true }, { t: 'مدفوع $', w: 2, num: true }, { t: 'مدفوع ل.س', w: 2.4, num: true }, { t: 'الباقي (دين)', w: 2, num: true }],
      rows, { total: ['', 'المجموع', fmtUSD(usd2(tt)), fmtUSD(usd2(tu)), fmtSYP(tsy), fmtUSD(usd2(tl))] });
  } else d.note('لا توجد فواتير في هذا اليوم.');

  const pays = st.payments.filter(p => p.date.slice(0, 10) === day && !p.voided);
  d.section('تحصيل الديون (دفعات منفصلة)');
  if (pays.length) {
    d.table([{ t: 'العميل', w: 4 }, { t: 'دولار', w: 2, num: true }, { t: 'ليرة سورية', w: 2.4, num: true }, { t: 'ملاحظة', w: 3 }],
      pays.map(p => [custName(st, p.customerId), dash(p.usd) && fmtUSD(p.usd), dash(p.syp) && fmtSYP(p.syp), p.note || '']),
      { total: ['المجموع', fmtUSD(s.paymentsUSD), fmtSYP(s.paymentsSYP), ''] });
  } else d.note('لا توجد دفعات في هذا اليوم.');

  const cb = cashBook(st, day);
  if (cb.rows.some(r => r.kind === 'warehouse' || r.kind === 'expense')) {
    d.section('المدفوع من النقد');
    cashTable(d, cb.rows.filter(r => r.usd < 0 || r.syp < 0), false);
    d.table([{ t: '', w: 4 }, { t: 'دولار', w: 2, num: true }, { t: 'ليرة سورية', w: 2.4, num: true }], [],
      { total: ['المتبقي معك من نقد اليوم', fmtUSD(cb.totals.netUSD), fmtSYP(cb.totals.netSYP)] });
  }

  // every invoice in detail
  if (invs.length) {
    d.section('تفاصيل الفواتير');
    for (const i of invs) invoiceBlock(d, st, i);
  }

  // at the end: the day's stock movement, then what is left in the car
  const rows = dayReport(st, day);
  const brandRows = list => list.flatMap((r, i) => [...(new Set(list.map(x => x.brand)).size > 1 && r.brand !== list[i - 1]?.brand ? [{ brandRow: r.brand }] : []), r]);
  d.section('جرد البضاعة: حركة اليوم');
  if (rows.length) {
    d.table([{ t: 'المادة', w: 3.4 }, { t: 'البداية', w: 1.4, num: true }, { t: 'تحميل', w: 1.3, num: true }, { t: 'مبيع', w: 1.2, num: true }, { t: 'مرتجع', w: 1.3, num: true }, { t: 'هدايا', w: 1.3, num: true },
      { t: 'تبديل', w: 1.3, num: true }, { t: 'تالف', w: 1.2, num: true }, { t: 'تفريغ', w: 1.3, num: true }, { t: 'فرق', w: 1.1, num: true }, { t: 'المتوقع', w: 1.6, num: true }],
      brandRows(rows).map(r => r.brandRow ? [{ v: r.brandRow, bold: true }, '', '', '', '', '', '', '', '', '', ''] : [r.name, String(r.opening.good), dash(r.load), dash(r.sold), r.returnsGood ? '+' + r.returnsGood : '', dash(r.gift), dash(r.exchange), dash(r.damage), dash(r.unloadGood),
        r.adjust ? { v: (r.adjust > 0 ? '+' : '') + r.adjust, color: r.adjust < 0 ? RED : INK } : '', { v: String(r.expected.good), bold: true }]), { title: 'جرد البضاعة' });
    d.note('مرتجع = المرتجع الصالح للبيع (عاد إلى البضاعة). تبديل = تبديل أُخذت قطعته تالفة.');
    d.note('المرتجع التالف والقطع التالفة من التبديل تُحسب في "تالف / منتهي".');
    const left = rows.filter(r => r.expected.good || r.expected.damaged);
    d.section('الباقي في السيارة آخر اليوم');
    if (left.length) {
      d.table([{ t: 'المادة', w: 5 }, { t: 'الوحدة', w: 1.6 }, { t: 'صالح للبيع', w: 1.8, num: true }, { t: 'تالف / منتهي', w: 1.8, num: true }],
        brandRows(left).map(r => r.brandRow ? [{ v: r.brandRow, bold: true }, '', '', ''] : [r.name, r.unit || '', { v: String(r.expected.good), bold: true, color: r.expected.good < 0 ? RED : INK }, r.expected.damaged ? { v: String(r.expected.damaged), color: RED } : '']),
        { title: 'الباقي في السيارة' });
      if (left.some(r => r.expected.good < 0)) d.note('رقم سالب = بيع أكثر من المحمّل. سجّل التحميل الناقص أو اعمل جرداً من صفحة السيارة.');
      if (left.some(r => r.expected.damaged > 0)) d.note('التالف/المنتهي يُسلَّم للمستودع عند التفريغ.');
    } else d.note('السيارة فارغة.');
  } else d.note('لا توجد بضاعة ولا حركة في هذا اليوم.');
  return d.finish();
}

// one invoice: heading bar, its lines (sales, returns in red, exchanges), then totals and payment
function invoiceBlock(d, st, i) {
  const t = totalsUSD(i), sy = totalsSYP(i, st.settings.rounding);
  const time = i.date.slice(11, 16), cust = custName(st, i.customerId);
  d.need(50 + 38 * Math.min(4, 2 + i.lines.length));
  d.bar(`فاتورة #${i.no} · ${cust}`, i.voided ? `ملغاة · ${time}` : time, { muted: i.voided });
  const cond = l => l.damaged === false ? ' (صالح)' : ' (تالف)';
  const rows = [
    ...i.lines.map((l, k) => [l.name, `${l.qty}${l.unit ? ' ' + l.unit : ''}`, fmtUSD(l.priceUSD), fmtUSD(usd2(l.qty * l.priceUSD)), fmtSYP(sy.lines[k].totalSYP)]),
    ...(i.returns || []).map((l, k) => [{ v: 'مرتجع: ' + l.name + cond(l), color: RED }, { v: `${l.qty}${l.unit ? ' ' + l.unit : ''}`, color: RED }, { v: fmtUSD(l.priceUSD), color: RED }, { v: '-' + fmtUSD(usd2(l.qty * l.priceUSD)), color: RED }, { v: '-' + fmtSYP(sy.returnLines[k].totalSYP), color: RED }]),
    ...(i.exchanges || []).map(l => [{ v: 'تبديل: ' + l.name + cond(l), color: GREY }, { v: `${l.qty}${l.unit ? ' ' + l.unit : ''}`, color: GREY }, { v: 'بدون قيمة', color: GREY }, '', '']),
  ];
  d.table([{ t: 'المادة', w: 5 }, { t: 'الكمية', w: 1.4 }, { t: 'السعر', w: 1.5, num: true }, { t: 'المجموع $', w: 1.7, num: true }, { t: 'المجموع ل.س', w: 2.2, num: true }], rows, { compact: true, title: `فاتورة #${i.no}`,
    total: ['الإجمالي' + (t.discount ? ` (بعد خصم ${i.discountPct}%: -${fmtUSD(t.discount)})` : ''), '', '', fmtUSD(t.total), fmtSYP(sy.total)] });
  const left = Math.max(0, usd2(t.total - t.paid));
  const paid = [dash(i.paidUSD) && fmtUSD(i.paidUSD), dash(i.paidSYP) && fmtSYP(i.paidSYP)].filter(Boolean).join(' + ') || 'لا شيء';
  if (!i.voided) d.line(`المدفوع: ${paid}${left > 0.005 ? `   ·   الباقي ديناً: ${fmtUSD(left)}` : '   ·   مدفوعة بالكامل'}`, { color: left > 0.005 ? RED : INK, bold: true });
  if (i.note) d.line('ملاحظة: ' + i.note, { color: GREY });
  d.line('', { size: 8 });
}

export function balancesPages(st) {
  const rate = st.settings.rate || 0;
  const list = st.customers.map(c => ({ c, ...balances(st, c.id) }))
    .filter(b => Math.abs(b.usd) > 0.005 || Math.abs(b.syp) > 0.5)
    .sort((a, b) => (b.usd + (rate ? b.syp / rate : 0)) - (a.usd + (rate ? a.syp / rate : 0)));
  const today = new Date(); const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const d = doc(st, 'تقرير أرصدة العملاء', `حتى تاريخ: ${fmtDay(day)} · عدد العملاء: ${list.length}`);
  const owedUSD = list.reduce((a, b) => a + Math.max(0, b.usd), 0), owedSYP = list.reduce((a, b) => a + Math.max(0, b.syp), 0);
  d.boxes([
    { k: 'مجموع الديون بالدولار', v: fmtUSD(usd2(owedUSD)), color: RED },
    { k: 'مجموع الديون بالليرة', v: fmtSYP(owedSYP), color: RED },
  ]);
  const cell = (v, f) => Math.abs(v) < (f === fmtUSD ? 0.005 : 0.5) ? '' : v > 0 ? { v: f(v), color: RED } : { v: f(-v) + ' له' };
  if (list.length) {
    d.table([{ t: '#', w: 0.8 }, { t: 'العميل', w: 4.5 }, { t: 'الهاتف', w: 2.6 }, { t: 'الدين بالدولار', w: 2.4, num: true }, { t: 'الدين بالليرة', w: 2.8, num: true }],
      list.map((b, i) => [String(i + 1), b.c.name, b.c.phone || '', cell(b.usd, fmtUSD), cell(b.syp, fmtSYP)]),
      { total: ['', 'الصافي', '', fmtUSD(usd2(list.reduce((a, b) => a + b.usd, 0))), fmtSYP(list.reduce((a, b) => a + b.syp, 0))] });
    d.note('"له" تعني رصيداً لصالح العميل.');
  } else d.note('لا توجد ديون على أي عميل.');
  return d.finish();
}

const hhmm = d => d.slice(11, 16);
function cashTable(d, rows, withDay) {
  const amt = (v, f) => v > 0 ? f(v) : '';
  d.table([{ t: withDay ? 'التاريخ' : 'الوقت', w: withDay ? 2.4 : 1.5 }, { t: 'البيان', w: 4.6 }, { t: 'وارد $', w: 1.7, num: true }, { t: 'وارد ل.س', w: 2.1, num: true },
    { t: 'صادر $', w: 1.7, num: true }, { t: 'صادر ل.س', w: 2.1, num: true }, { t: 'الرصيد $', w: 1.8, num: true }, { t: 'الرصيد ل.س', w: 2.2, num: true }],
    rows.map(r => [withDay ? `${fmtDay(r.date.slice(0, 10))} ${hhmm(r.date)}` : hhmm(r.date), r.label, amt(r.usd, fmtUSD), amt(r.syp, fmtSYP),
      r.usd < 0 ? { v: fmtUSD(-r.usd), color: RED } : '', r.syp < 0 ? { v: fmtSYP(-r.syp), color: RED } : '', fmtUSD(r.balUSD), fmtSYP(r.balSYP)]));
}

export function cashPages(st, from, to = from) {
  const { rows, totals: t } = cashBook(st, from, to);
  const d = doc(st, 'الحركة المالية', from === to ? `التاريخ: ${fmtDay(from)}` : `من ${fmtDay(from)} إلى ${fmtDay(to)}`);
  d.boxes([
    { k: 'المقبوض', v: fmtUSD(t.inUSD), v2: fmtSYP(t.inSYP) },
    { k: 'المدفوع', v: fmtUSD(t.outUSD), v2: fmtSYP(t.outSYP), color: RED },
    { k: 'الصافي (المتبقي معك)', v: fmtUSD(t.netUSD), v2: fmtSYP(t.netSYP) },
  ]);
  if (rows.length) {
    cashTable(d, rows, from !== to);
    d.table([{ t: 'الملخص', w: 4 }, { t: 'دولار', w: 2, num: true }, { t: 'ليرة سورية', w: 2.4, num: true }], [
      ['المقبوض (فواتير ودفعات)', fmtUSD(t.inUSD), fmtSYP(t.inSYP)],
      ['دفع للمستودع', fmtUSD(t.warehouseUSD), fmtSYP(t.warehouseSYP)],
      ['مصاريف أخرى', fmtUSD(t.expenseUSD), fmtSYP(t.expenseSYP)],
    ], { total: ['الصافي', fmtUSD(t.netUSD), fmtSYP(t.netSYP)] });
  } else d.note('لا توجد حركة مالية في هذه الفترة.');
  return d.finish();
}
export async function shareCash(st, from, to = from) {
  await shareOrDownload(await toPdf(cashPages(st, from, to)), from === to ? `الحركة-المالية-${from}.pdf` : `الحركة-المالية-${from}-${to}.pdf`);
}

export const dailyName = day => `تقرير-مبيعات-${day}.pdf`;
// built ahead, so the share button can open the share sheet straight from the tap
export async function dailyPdf(st, day) { return toPdf(dailyPages(st, day)); }
export async function shareDaily(st, day) { await shareOrDownload(await toPdf(dailyPages(st, day)), `تقرير-مبيعات-${day}.pdf`); }
export async function shareBalances(st) {
  const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await shareOrDownload(await toPdf(balancesPages(st)), `تقرير-أرصدة-${day}.pdf`);
}
