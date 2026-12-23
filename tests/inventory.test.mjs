import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addInvoice, addMoves, voidInvoice } from '../js/core/state.js';
import { stockAt, dayReport, daySales, unloadAllMoves, countAdjustMoves } from '../js/core/inventory.js';
import { base, draft } from './fixtures.mjs';

const D1 = '2026-12-06', D2 = '2026-12-07';
function day1() {
  let s = base();
  s = addMoves(s, [{ date: D1 + 'T07:00:00', type: 'load', productId: 'p1', qty: 20 }]);
  const inv = draft({ lines: [{ productId: 'p1', name: 'سكر', unit: 'كيس', qty: 5, priceUSD: 2 }],
    returns: [{ productId: 'p1', name: 'سكر', unit: 'كيس', qty: 1, priceUSD: 2 }], discountPct: 0, paidUSD: 3, paidSYP: 110 });
  const r = addInvoice(s, inv);
  s = addMoves(r.state, [
    { date: D1 + 'T11:00:00', type: 'gift', productId: 'p1', qty: 1, customerId: 'c1' },
    { date: D1 + 'T12:00:00', type: 'exchange', productId: 'p1', qty: 2, customerId: 'c1' },
    { date: D1 + 'T13:00:00', type: 'damage', productId: 'p1', qty: 1 },
  ]);
  return { s, inv: r.invoice };
}
test('day 1 expected stock', () => {
  const st = stockAt(day1().s, D2 + 'T00:00:00');
  assert.deepEqual(st.p1, { good: 11, damaged: 4 });
});
test('day 2 opening carries over, load adds', () => {
  let { s } = day1();
  s = addMoves(s, [{ date: D2 + 'T07:00:00', type: 'load', productId: 'p1', qty: 9 }]);
  const row = dayReport(s, D2).find(r => r.productId === 'p1');
  assert.deepEqual(row.opening, { good: 11, damaged: 4 });
  assert.equal(row.load, 9);
  assert.deepEqual(row.expected, { good: 20, damaged: 4 });
});
test('day report columns', () => {
  const row = dayReport(day1().s, D1).find(r => r.productId === 'p1');
  assert.equal(row.sold, 5); assert.equal(row.returnsIn, 1); assert.equal(row.gift, 1);
  assert.equal(row.exchange, 2); assert.equal(row.damage, 1); assert.equal(row.load, 20);
  assert.equal(row.name, 'سكر');
});
test('voided invoice excluded from stock', () => {
  const { s, inv } = day1();
  const st = stockAt(voidInvoice(s, inv.id, 'x'), D2 + 'T00:00:00');
  assert.deepEqual(st.p1, { good: 16, damaged: 3 });
});
test('unload all zeroes stock', () => {
  let { s } = day1();
  s = addMoves(s, unloadAllMoves(s, D1 + 'T18:00:00'));
  assert.deepEqual(stockAt(s, D2 + 'T00:00:00').p1, { good: 0, damaged: 0 });
  const row = dayReport(s, D1).find(r => r.productId === 'p1');
  assert.equal(row.unloadGood, 11); assert.equal(row.unloadDamaged, 4);
});
test('count adjust sets next opening', () => {
  let { s } = day1();
  const mv = countAdjustMoves(s, D1 + 'T18:00:00', { p1: 10, p2: 0 });
  assert.deepEqual(mv.map(m => [m.type, m.productId, m.qty]), [['adjust', 'p1', -1]]);
  s = addMoves(s, mv);
  assert.equal(dayReport(s, D2).find(r => r.productId === 'p1').opening.good, 10);
});
test('daySales cash and new debt', () => {
  const r = daySales(day1().s, D1);
  assert.equal(r.invoices, 1);
  assert.equal(r.totalUSD, 8);
  assert.equal(r.cashUSD, 3);
  assert.equal(r.cashSYP, 110);
  assert.equal(r.newDebtUSD, 4);
});

test('unload brings every product to 0, including stock that went below zero, and reports it', async () => {
  const { unloadReport, lastUnload } = await import('../js/core/inventory.js');
  let { s } = day1();
  // p2 was sold without a recorded load: stock is -3
  s = addMoves(s, [{ date: D1 + 'T13:00:00', type: 'gift', productId: 'p2', qty: 3 }]);
  const mv = unloadAllMoves(s, D1 + 'T18:00:00', 'B1');
  s = addMoves(s, mv);
  const st = stockAt(s, D2 + 'T00:00:00');
  assert.deepEqual(st.p1, { good: 0, damaged: 0 });
  assert.deepEqual(st.p2, { good: 0, damaged: 0 });
  const rep = unloadReport(s, lastUnload(s));
  assert.deepEqual(rep.rows.map(r => [r.productId, r.good, r.damaged, r.short]).sort(), [['p1', 11, 4, 0], ['p2', 0, 0, 3]]);
  assert.equal(rep.totals.good, 11); assert.equal(rep.totals.damaged, 4);
  assert.equal(rep.totals.valueUSD, 22);
  assert.equal(lastUnload(s).length, 3);
});

test('productEvents shows who bought and who returned one product on a day', async () => {
  const { productEvents } = await import('../js/core/inventory.js');
  const { s } = day1();
  const r = productEvents(s, 'p1', D1);
  assert.deepEqual(r.events.map(e => e.field), ['load', 'sold', 'returnsIn', 'gift', 'exchange', ...r.events.slice(5).map(e => e.field)]);
  const c = r.customers.find(x => x.customerId === 'c1');
  assert.equal(c.sold, 5); assert.equal(c.returnsIn, 1); assert.equal(c.exchange, 2); assert.equal(c.gift, 1);
  assert.ok(r.events.find(e => e.field === 'sold').invoice.no);
});

test('returns/exchanges on the invoice: resellable goes back to good stock, damaged to the damaged pile', async () => {
  const { productEvents } = await import('../js/core/inventory.js');
  let s = base();
  s = addMoves(s, [{ date: D1 + 'T07:00:00', type: 'load', productId: 'p1', qty: 10 }]);
  const L = (qty, damaged) => ({ productId: 'p1', name: 'سكر', unit: 'كيس', qty, priceUSD: 2, damaged });
  s = addInvoice(s, draft({ date: D1 + 'T09:00:00', lines: [L(4)], returns: [L(2, false), L(1, true)], exchanges: [{ productId: 'p1', name: 'سكر', unit: 'كيس', qty: 3, damaged: true }, { productId: 'p1', name: 'سكر', unit: 'كيس', qty: 2, damaged: false }] })).state;
  // good: 10 - 4 sold + 2 resellable return - 3 damaged exchange (fresh given) = 5 ; damaged: 1 return + 3 exchange = 4
  assert.deepEqual(stockAt(s, D2), { p1: { good: 5, damaged: 4 } });
  const row = dayReport(s, D1)[0];
  assert.equal(row.returnsGood, 2); assert.equal(row.exchange, 3); assert.equal(row.exchangeGood, 2);
  assert.deepEqual(row.expected, { good: 5, damaged: 4 });
  const c = productEvents(s, 'p1', D1).customers[0];
  assert.equal(c.returnsIn, 3); assert.equal(c.exchange, 5);
  // old invoices without the mark still count returns as damaged
  let o = base();
  o = addInvoice(o, draft({ date: D1 + 'T09:00:00', lines: [], returns: [{ productId: 'p1', qty: 2, priceUSD: 2 }] })).state;
  assert.deepEqual(stockAt(o, D2).p1, { good: 0, damaged: 2 });
  // voiding the invoice reverses everything
  s = { ...s, invoices: s.invoices.map(i => ({ ...i, voided: true })) };
  assert.deepEqual(stockAt(s, D2), { p1: { good: 10, damaged: 0 } });
});
