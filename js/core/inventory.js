import { productLabel, sortProducts } from './brands.js';
import { usd2 } from './money.js';
import { totalsUSD } from './invoice.js';

// Dates are local ISO strings "YYYY-MM-DDTHH:mm:ss"; a day is the first 10 chars.
const dayOf = d => d.slice(0, 10);

function blankRow() {
  return { load: 0, sold: 0, gift: 0, exchange: 0, exchangeGood: 0, damage: 0, returnsIn: 0, returnsGood: 0, unloadGood: 0, unloadDamaged: 0, adjust: 0 };
}

// Every stock event as {date, productId, field, qty, customerId?, invoice?, move?}
function events(state) {
  const out = [];
  for (const inv of state.invoices) {
    if (inv.voided) continue;
    for (const l of inv.lines) out.push({ date: inv.date, productId: l.productId, field: 'sold', qty: l.qty, customerId: inv.customerId, invoice: inv });
    // returns and exchanges are marked resellable (damaged: false) or damaged; older invoices had no mark and counted as damaged
    for (const l of inv.returns || []) out.push({ date: inv.date, productId: l.productId, field: l.damaged === false ? 'returnsGood' : 'returnsIn', qty: l.qty, customerId: inv.customerId, invoice: inv });
    for (const l of inv.exchanges || []) out.push({ date: inv.date, productId: l.productId, field: l.damaged === false ? 'exchangeGood' : 'exchange', qty: l.qty, customerId: inv.customerId, invoice: inv });
  }
  for (const m of state.moves) {
    if (m.voided) continue;
    const field = m.type === 'unload' ? (m.condition === 'damaged' ? 'unloadDamaged' : 'unloadGood') : m.type;
    out.push({ date: m.date, productId: m.productId, field, qty: m.qty, customerId: m.customerId, move: m });
  }
  return out;
}

export const FIELD_LABELS = {
  load: 'تحميل من المستودع', sold: 'مبيع', returnsIn: 'مرتجع تالف (مع فاتورة)', returnsGood: 'مرتجع صالح للبيع (مع فاتورة)', gift: 'هدية',
  exchange: 'تبديل (أخذنا تالفاً وأعطينا جديداً)', exchangeGood: 'تبديل (القطعة المأخوذة صالحة للبيع)', damage: 'تالف في السيارة',
  unloadGood: 'تفريغ صالح في المستودع', unloadDamaged: 'تسليم تالف للمستودع', adjust: 'تصحيح جرد',
};

// one product's movements between two days (inclusive), in time order, plus totals per customer
export function productEvents(state, productId, from, to = from) {
  const list = events(state).filter(e => e.productId === productId && dayOf(e.date) >= from && dayOf(e.date) <= to)
    .sort((a, b) => a.date.localeCompare(b.date));
  const per = new Map();
  for (const e of list) {
    if (!e.customerId) continue;
    const c = per.get(e.customerId) || { customerId: e.customerId, sold: 0, returnsIn: 0, exchange: 0, gift: 0 };
    const k = { returnsGood: 'returnsIn', exchangeGood: 'exchange' }[e.field] || e.field;
    if (k in c) c[k] += e.qty;
    per.set(e.customerId, c);
  }
  return { events: list, customers: [...per.values()].sort((a, b) => b.sold - a.sold) };
}

function apply(st, e) {
  const s = st[e.productId] || (st[e.productId] = { good: 0, damaged: 0 });
  switch (e.field) {
    case 'load': s.good += e.qty; break;
    case 'sold': case 'gift': case 'unloadGood': s.good -= e.qty; break;
    case 'adjust': s.good += e.qty; break;
    case 'exchange': case 'damage': s.good -= e.qty; s.damaged += e.qty; break;
    case 'returnsIn': s.damaged += e.qty; break;
    case 'returnsGood': s.good += e.qty; break; // taken back in sellable condition: sold again from the car
    case 'exchangeGood': break;                 // gave a fresh one, took back a sellable one: no change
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

// Empty the car: everything good and damaged goes to the warehouse, and stock that went below zero
// (sold more than was recorded as loaded) is corrected, so every product ends at 0.
// All moves share one batch id, so the unload report can be printed again later.
export function unloadAllMoves(state, dateISO, batch = dateISO) {
  const st = stockAt(state, dateISO + '~');
  const out = [];
  for (const [productId, s] of Object.entries(st)) {
    if (s.good > 0) out.push({ date: dateISO, type: 'unload', condition: 'good', productId, qty: s.good, batch });
    if (s.good < 0) out.push({ date: dateISO, type: 'adjust', productId, qty: -s.good, batch, reason: 'unload' });
    if (s.damaged > 0) out.push({ date: dateISO, type: 'unload', condition: 'damaged', productId, qty: s.damaged, batch });
  }
  return out;
}

// What one unload handed to the warehouse, per product: {rows:[{name, brand, unit, good, damaged, short}], totals}
export function unloadReport(state, moves) {
  const by = {};
  for (const m of moves) {
    if (m.voided) continue;
    const r = by[m.productId] ||= { good: 0, damaged: 0, short: 0 };
    if (m.type === 'unload') r[m.condition === 'damaged' ? 'damaged' : 'good'] += m.qty;
    else if (m.type === 'adjust') r.short += m.qty;
  }
  const rows = [];
  for (const p of sortProducts(state.products)) {
    const r = by[p.id]; if (!r) continue;
    rows.push({ productId: p.id, name: productLabel(p), brand: (p.brand || '').trim() || 'أخرى', unit: p.unit || '', ...r, valueUSD: usd2(r.good * (p.priceUSD || 0)) });
  }
  const sum = k => rows.reduce((a, r) => a + r[k], 0);
  return { date: moves[0]?.date || '', rows, totals: { good: sum('good'), damaged: sum('damaged'), short: sum('short'), valueUSD: usd2(sum('valueUSD')) } };
}

// the moves of the most recent unload (for printing its report again)
export function lastUnload(state) {
  const live = state.moves.filter(m => !m.voided && m.batch && (m.type === 'unload' || m.reason === 'unload'));
  if (!live.length) return [];
  const last = live.reduce((a, m) => (m.date > a.date ? m : a)).batch;
  return live.filter(m => m.batch === last);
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
