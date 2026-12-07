import { productLabel, sortProducts } from './brands.js';
import { usd2 } from './money.js';
import { totalsUSD } from './invoice.js';

// Dates are local ISO strings "YYYY-MM-DDTHH:mm:ss"; a day is the first 10 chars.
const dayOf = d => d.slice(0, 10);

function blankRow() {
  return { load: 0, sold: 0, gift: 0, exchange: 0, damage: 0, returnsIn: 0, unloadGood: 0, unloadDamaged: 0, adjust: 0 };
}

// Every stock event as {date, productId, field, qty}
function events(state) {
  const out = [];
  for (const inv of state.invoices) {
    if (inv.voided) continue;
    for (const l of inv.lines) out.push({ date: inv.date, productId: l.productId, field: 'sold', qty: l.qty });
    for (const l of inv.returns || []) out.push({ date: inv.date, productId: l.productId, field: 'returnsIn', qty: l.qty });
  }
  for (const m of state.moves) {
    if (m.voided) continue;
    const field = m.type === 'unload' ? (m.condition === 'damaged' ? 'unloadDamaged' : 'unloadGood') : m.type;
    out.push({ date: m.date, productId: m.productId, field, qty: m.qty });
  }
  return out;
}

function apply(st, e) {
  const s = st[e.productId] || (st[e.productId] = { good: 0, damaged: 0 });
  switch (e.field) {
    case 'load': s.good += e.qty; break;
    case 'sold': case 'gift': case 'unloadGood': s.good -= e.qty; break;
    case 'adjust': s.good += e.qty; break;
    case 'exchange': case 'damage': s.good -= e.qty; s.damaged += e.qty; break;
    case 'returnsIn': s.damaged += e.qty; break;
    case 'unloadDamaged': s.damaged -= e.qty; break;
  }
}

export function stockAt(state, untilISO) {
  const st = {};
  for (const e of events(state)) if (e.date < untilISO) apply(st, e);
  return st;
}

export function dayReport(state, day) {
  const opening = stockAt(state, day + 'T00:00:00');
  const rows = {};
  for (const e of events(state)) {
    if (dayOf(e.date) !== day) continue;
    (rows[e.productId] ||= blankRow())[e.field] += e.qty;
  }
  const out = [];
  for (const p of sortProducts(state.products)) {
    const o = opening[p.id] || { good: 0, damaged: 0 };
    const r = rows[p.id];
    if (!r && !o.good && !o.damaged) continue;
    const row = { productId: p.id, name: productLabel(p), brand: (p.brand || '').trim() || 'أخرى', unit: p.unit, opening: { ...o }, ...(r || blankRow()) };
    const exp = { ...o };
    for (const [field, qty] of Object.entries(r || {})) apply({ x: exp }, { productId: 'x', field, qty });
    row.expected = exp;
    out.push(row);
  }
  return out;
}

export function daySales(state, day) {
  const r = { invoices: 0, totalUSD: 0, cashUSD: 0, cashSYP: 0, newDebtUSD: 0, paymentsUSD: 0, paymentsSYP: 0 };
  for (const inv of state.invoices) {
    if (inv.voided || dayOf(inv.date) !== day) continue;
    const t = totalsUSD(inv);
    r.invoices++;
    r.totalUSD += t.total;
    r.cashUSD += inv.paidUSD || 0;
    r.cashSYP += inv.paidSYP || 0;
    r.newDebtUSD += Math.max(0, t.total - t.paid);
  }
  for (const p of state.payments) {
    if (p.voided || dayOf(p.date) !== day) continue;
    r.paymentsUSD += p.usd || 0;
    r.paymentsSYP += p.syp || 0;
  }
  for (const k of ['totalUSD', 'cashUSD', 'newDebtUSD', 'paymentsUSD']) r[k] = usd2(r[k]);
  return r;
}

export function unloadAllMoves(state, dateISO) {
  const st = stockAt(state, dateISO + '~');
  const out = [];
  for (const [productId, s] of Object.entries(st)) {
    if (s.good > 0) out.push({ date: dateISO, type: 'unload', condition: 'good', productId, qty: s.good });
    if (s.damaged > 0) out.push({ date: dateISO, type: 'unload', condition: 'damaged', productId, qty: s.damaged });
  }
  return out;
}

export function countAdjustMoves(state, dateISO, counts) {
  const st = stockAt(state, dateISO + '~');
  const out = [];
  for (const [productId, actual] of Object.entries(counts)) {
    const delta = actual - (st[productId]?.good || 0);
    if (delta !== 0) out.push({ date: dateISO, type: 'adjust', productId, qty: delta });
  }
  return out;
}
