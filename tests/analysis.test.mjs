import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addInvoice, addMoves } from '../js/core/state.js';
import { customerAnalysis, suggestions } from '../js/core/analysis.js';
import { base, draft } from './fixtures.mjs';

const line = (productId, qty) => ({ productId, name: productId, unit: '', qty, priceUSD: 1 });
// visits every 2 days: gives 10 of p1 each time, gets 4 back (returns) -> really sells 6 per 2 days = 3/day
function history() {
  let s = base();
  const ds = ['2026-12-01', '2026-12-03', '2026-12-05', '2026-12-07'];
  ds.forEach((d, i) => {
    s = addInvoice(s, draft({ date: d + 'T10:00:00', lines: [line('p1', 10), line('p2', 2)], returns: i ? [line('p1', 4)] : [], paidUSD: 0, paidSYP: 0, discountPct: 0 })).state;
  });
  s = addMoves(s, [{ date: '2026-12-05T10:05:00', type: 'exchange', productId: 'p2', qty: 0, customerId: 'c1' }]);
  return s;
}
test('per product: sold, back, return rate, real daily sales and suggested quantity per visit', () => {
  const a = customerAnalysis(history(), 'c1');
  assert.equal(a.summary.visits, 4);
  assert.equal(a.summary.interval, 2);
  const p1 = a.products.find(p => p.productId === 'p1');
  assert.equal(p1.sold, 40); assert.equal(p1.back, 12);
  assert.equal(Math.round(p1.rate * 100), 30);
  assert.equal(p1.avg, 10);
  assert.equal(p1.perDay, 3);       // (30 given before last visit - 12 back) / 6 days
  assert.equal(p1.suggest, 6);      // 3/day * every 2 days
  const bad = a.advice.find(x => x.level === 'bad');
  assert.match(bad.text, /30%/); assert.match(bad.text, /10/); assert.match(bad.text, /6/);
  const p2 = a.products.find(p => p.productId === 'p2');
  assert.equal(p2.back, 0);
  assert.ok(a.advice.some(x => x.level === 'good' && x.text.includes('لا مرتجع')));
  assert.deepEqual(suggestions(history(), 'c1'), { p1: 6, p2: 2 });
});
test('exchanged expired items count as coming back', () => {
  let s = history();
  s = addMoves(s, [{ date: '2026-12-07T10:05:00', type: 'exchange', productId: 'p2', qty: 3, customerId: 'c1' }]);
  const p2 = customerAnalysis(s, 'c1').products.find(p => p.productId === 'p2');
  assert.equal(p2.back, 3);
  assert.ok(p2.rate > 0.3);
});
test('too few visits: no quantity advice, a note instead', () => {
  let s = base();
  s = addInvoice(s, draft({ date: '2026-12-01T10:00:00' })).state;
  const a = customerAnalysis(s, 'c1');
  assert.equal(a.summary.enough, false);
  assert.equal(a.advice[0].level, 'info');
  assert.deepEqual(suggestions(s, 'c1'), {});
});
test('irregular visits use the real days between them', () => {
  let s = base();
  // days 1, 2, 9: average gap 4 days
  for (const d of ['2026-12-01', '2026-12-02', '2026-12-09']) s = addInvoice(s, draft({ date: d + 'T10:00:00', lines: [line('p1', 8)], returns: [], paidUSD: 0, paidSYP: 0 })).state;
  const a = customerAnalysis(s, 'c1');
  assert.equal(a.summary.interval, 4);
  const p1 = a.products.find(p => p.productId === 'p1');
  assert.equal(p1.perDay, 2);       // 16 given before last visit over 8 days
  assert.equal(p1.suggest, 8);
});
test('no history: empty analysis', () => {
  const a = customerAnalysis(base(), 'c1');
  assert.equal(a.summary.visits, 0);
  assert.deepEqual(a.advice, []);
});

test('analysis counts sales, invoice returns, invoice exchanges and old car exchanges, and shows them apart', () => {
  let s = history();
  s = addInvoice(s, draft({ date: '2026-12-07T11:00:00', lines: [], returns: [], exchanges: [{ productId: 'p2', name: 'p2', unit: '', qty: 2, damaged: true }], paidUSD: 0, paidSYP: 0 })).state;
  s = addMoves(s, [{ date: '2026-12-06T10:05:00', type: 'exchange', productId: 'p2', qty: 1, customerId: 'c1' }]);
  const a = customerAnalysis(s, 'c1');
  const p1 = a.products.find(p => p.productId === 'p1'), p2 = a.products.find(p => p.productId === 'p2');
  assert.equal(p1.returned, 12); assert.equal(p1.exchanged, 0);
  assert.equal(p2.exchanged, 3); assert.equal(p2.back, 3);
  assert.equal(a.summary.returned, 12); assert.equal(a.summary.exchanged, 3);
});
