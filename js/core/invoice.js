import { usd2, toSYP, roundTo } from './money.js';

export function priceFor(product, customer) {
  const sp = customer?.special?.[product.id];
  return typeof sp === 'number' && sp > 0 ? sp : product.priceUSD;
}

const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);

export function totalsUSD(inv) {
  const subtotal = usd2(sum(inv.lines, l => l.qty * l.priceUSD));
  const returns = usd2(sum(inv.returns || [], l => l.qty * l.priceUSD));
  const net = usd2(subtotal - returns);
  const discount = usd2(net * (inv.discountPct || 0) / 100);
  const total = usd2(net - discount);
  const paid = usd2((inv.paidUSD || 0) + (inv.paidSYP || 0) / inv.rate + (inv.paidAdjUSD || 0));
  return { subtotal, returns, net, discount, total, paid };
}

export function totalsSYP(inv, step = 1) {
  step = inv.rounding ?? step;
  const conv = l => { const priceSYP = toSYP(l.priceUSD, inv.rate, step); return { ...l, priceSYP, totalSYP: priceSYP * l.qty }; };
  const lines = inv.lines.map(conv);
  const rets = (inv.returns || []).map(conv);
  const subtotal = sum(lines, l => l.totalSYP);
  const returns = sum(rets, l => l.totalSYP);
  const net = subtotal - returns;
  const discount = roundTo(net * (inv.discountPct || 0) / 100, step);
  const total = net - discount;
  const paid = roundTo((inv.paidUSD || 0) * inv.rate + (inv.paidSYP || 0), 1);
  // "paid in full" comes from the USD ledger so both copies always agree on it;
  // otherwise remaining = total - paid on this copy, so with nothing paid it equals the total exactly
  const u = totalsUSD(inv);
  const left = u.total - u.paid <= 0.005 ? 0 : Math.max(0, total - paid);
  return { lines, returnLines: rets, subtotal, returns, net, discount, total, paid, left };
}

export function validateInvoice(inv) {
  if (!inv.lines.length && !(inv.returns || []).length && !(inv.exchanges || []).length) return 'أضف مادة واحدة على الأقل';
  if ((inv.exchanges || []).length && !inv.customerId) return 'اختر العميل للتبديل';
  if (!inv.customerId) {
    const t = totalsUSD(inv);
    if (t.paid + 0.005 < t.total) return 'العميل النقدي يجب أن يدفع كامل المبلغ';
  }
  return null;
}

// Paying exactly the SYP total (rounded per line) or exactly the USD total settles the invoice:
// the rounding gap (either direction) is recorded in paidAdjUSD so no fake debt or credit remains.
export function finalizePayment(inv, step = 1) {
  const out = { ...inv, paidAdjUSD: 0 };
  const u = totalsUSD(out), sy = totalsSYP(out, step);
  const paidSYPeq = (out.paidUSD || 0) * out.rate + (out.paidSYP || 0);
  const exact = sy.total > 0 && (Math.abs(paidSYPeq - sy.total) < 1 || Math.abs(paidSYPeq - u.total * out.rate) < 1);
  if (exact) out.paidAdjUSD = usd2(u.total - u.paid);
  return out;
}
