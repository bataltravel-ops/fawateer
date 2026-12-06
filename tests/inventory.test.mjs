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
