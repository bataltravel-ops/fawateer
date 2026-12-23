// Excel (CSV) files for the accountant: one row per record, plain columns, so an accounting
// program such as Al-Ameen can import them (its importer lets the accountant pick each column).
import { totalsUSD, totalsSYP } from './invoice.js';
import { cashBook } from './cash.js';
import { usd2 } from './money.js';

const BOM = '\uFEFF'; // so Excel reads the Arabic text as UTF-8
const cell = v => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCSV = rows => BOM + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
const n2 = v => Math.round(v * 100) / 100;

// from/to: days "YYYY-MM-DD" inclusive. Returns { lines, invoices, cash } as CSV text.
export function accountantCSV(state, from, to = from, step = 1) {
  const inRange = d => d.slice(0, 10) >= from && d.slice(0, 10) <= to;
  const cust = id => state.customers.find(c => c.id === id)?.name || 'عميل نقدي';
  const invs = state.invoices.filter(i => !i.voided && inRange(i.date)).sort((a, b) => a.date.localeCompare(b.date) || a.no - b.no);

  const lines = [['التاريخ', 'الوقت', 'رقم الفاتورة', 'العميل', 'النوع', 'المادة', 'الماركة', 'الوحدة', 'الكمية', 'سعر الوحدة $', 'المجموع $', 'سعر الوحدة ل.س', 'المجموع ل.س', 'سعر الصرف', 'الحالة']];
  const invoices = [['التاريخ', 'الوقت', 'رقم الفاتورة', 'العميل', 'المجموع $', 'المرتجع $', 'نسبة الخصم %', 'الخصم $', 'الإجمالي $', 'الإجمالي ل.س', 'المدفوع $', 'المدفوع ل.س', 'الباقي ديناً $', 'سعر الصرف', 'ملاحظة']];
  for (const i of invs) {
    const u = totalsUSD(i), s = totalsSYP(i, step), day = i.date.slice(0, 10), time = i.date.slice(11, 16), c = cust(i.customerId);
    const base = [day, time, i.no, c];
    i.lines.forEach((l, k) => lines.push([...base, 'مبيع', l.name, l.brand || '', l.unit || '', l.qty, l.priceUSD, n2(l.qty * l.priceUSD), s.lines[k].priceSYP, s.lines[k].totalSYP, i.rate, '']));
    (i.returns || []).forEach((l, k) => lines.push([...base, 'مرتجع', l.name, l.brand || '', l.unit || '', -l.qty, l.priceUSD, -n2(l.qty * l.priceUSD), s.returnLines[k].priceSYP, -s.returnLines[k].totalSYP, i.rate, l.damaged === false ? 'صالح' : 'تالف']));
    if (u.discount) lines.push([...base, 'خصم', `خصم ${i.discountPct}%`, '', '', '', '', -u.discount, '', -s.discount, i.rate, '']);
    (i.exchanges || []).forEach(l => lines.push([...base, 'تبديل', l.name, l.brand || '', l.unit || '', l.qty, 0, 0, 0, 0, i.rate, l.damaged === false ? 'صالح' : 'تالف']));
    invoices.push([...base, u.subtotal, u.returns, i.discountPct || 0, u.discount, u.total, s.total, i.paidUSD || 0, i.paidSYP || 0, Math.max(0, usd2(u.total - u.paid)), i.rate, i.note || '']);
  }
  const KIND = { invoice: 'نقد مع فاتورة', payment: 'تحصيل دين', warehouse: 'دفع للمستودع', expense: 'مصروف' };
  const cash = [['التاريخ', 'الوقت', 'النوع', 'البيان', 'دولار', 'ليرة سورية']];
  for (const r of cashBook(state, from, to).rows) cash.push([r.date.slice(0, 10), r.date.slice(11, 16), KIND[r.kind] || r.kind, r.label, n2(r.usd), r.syp]);
  return { lines: toCSV(lines), invoices: toCSV(invoices), cash: toCSV(cash) };
}
