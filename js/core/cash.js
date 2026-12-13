// Cash book: every amount received (cash on invoices, debt payments) and paid out
// (to the warehouse, other expenses), in time order, with a running total per currency.
import { usd2 } from './money.js';

export const EXPENSE_KINDS = { warehouse: 'دفع للمستودع', expense: 'مصروف' };

// from/to are days "YYYY-MM-DD" (inclusive)
export function cashBook(state, from, to = from) {
  const inRange = d => { const day = d.slice(0, 10); return day >= from && day <= to; };
  const name = id => state.customers.find(c => c.id === id)?.name || 'عميل نقدي';
  const rows = [];
  for (const inv of state.invoices) {
    if (inv.voided || !inRange(inv.date)) continue;
    const usd = inv.paidUSD || 0, syp = inv.paidSYP || 0;
    if (usd || syp) rows.push({ date: inv.date, kind: 'invoice', ref: inv, label: `فاتورة #${inv.no} · ${name(inv.customerId)}`, usd, syp });
  }
  for (const p of state.payments) {
    if (p.voided || !inRange(p.date)) continue;
    if (p.usd || p.syp) rows.push({ date: p.date, kind: 'payment', ref: p, label: `دفعة · ${name(p.customerId)}${p.note ? ' · ' + p.note : ''}`, usd: p.usd || 0, syp: p.syp || 0 });
  }
  for (const e of state.expenses || []) {
    if (e.voided || !inRange(e.date)) continue;
    rows.push({ date: e.date, kind: e.kind, ref: e, label: (EXPENSE_KINDS[e.kind] || 'مصروف') + (e.note ? ' · ' + e.note : ''), usd: -(e.usd || 0), syp: -(e.syp || 0) });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date));
  const t = { inUSD: 0, inSYP: 0, outUSD: 0, outSYP: 0, warehouseUSD: 0, warehouseSYP: 0, expenseUSD: 0, expenseSYP: 0 };
  let usd = 0, syp = 0;
  for (const r of rows) {
    usd = usd2(usd + r.usd); syp = Math.round(syp + r.syp);
    r.balUSD = usd; r.balSYP = syp;
    if (r.usd > 0) t.inUSD += r.usd; else t.outUSD -= r.usd;
    if (r.syp > 0) t.inSYP += r.syp; else t.outSYP -= r.syp;
    if (r.kind === 'warehouse') { t.warehouseUSD -= r.usd; t.warehouseSYP -= r.syp; }
    if (r.kind === 'expense') { t.expenseUSD -= r.usd; t.expenseSYP -= r.syp; }
  }
  for (const k of Object.keys(t)) t[k] = k.endsWith('USD') ? usd2(t[k]) + 0 : Math.round(t[k]) + 0;
  return { rows, totals: { ...t, netUSD: usd, netSYP: syp } };
}
