import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPayment, addMoves, upsert, setSettings, voidMove } from '../js/core/state.js';
import { undoOps, applyUndo } from '../js/core/undo.js';
import { mergeState } from '../js/core/merge.js';
import { balanceUSD } from '../js/core/ledger.js';
import { stockAt } from '../js/core/inventory.js';
import { base } from './fixtures.mjs';

const tick = () => new Promise(r => setTimeout(r, 2));

test('undo of a new payment removes it and leaves a tombstone', () => {
  const prev = base();
  const next = addPayment(prev, { date: '2026-12-07T10:00:00', customerId: 'c1', usd: 5, syp: 0, rate: 100 });
  const s = applyUndo(next, undoOps(prev, next));
  assert.equal(s.payments.length, 0);
  assert.equal(balanceUSD(s, 'c1'), 10);
  assert.equal(s.deleted.length, 1);
});
test('undo of an edit restores the old version as the newest change', async () => {
  const prev = base();
  await tick();
  const next = upsert(prev, 'products', { ...prev.products[0], priceUSD: 99 });
  await tick();
  const s = applyUndo(next, undoOps(prev, next));
  const p = s.products.find(x => x.id === 'p1');
  assert.equal(p.priceUSD, 2);
  assert.ok(p.u > (next.products.find(x => x.id === 'p1').u || 0));
});
test('undo of a settings change restores settings', () => {
  const prev = base();
  const next = setSettings(prev, { rate: 777 });
  assert.equal(applyUndo(next, undoOps(prev, next)).settings.rate, 110);
});
test('undo applies to the current state even if other changes came after', () => {
  const prev = base();
  const next = addMoves(prev, [{ date: '2026-12-07T07:00:00', type: 'load', productId: 'p1', qty: 20 }]);
  const later = upsert(next, 'customers', { id: 'z', name: 'جديد' });
  const s = applyUndo(later, undoOps(prev, next));
  assert.equal(s.moves.length, 0);
  assert.ok(s.customers.find(c => c.id === 'z'));
});
test('a tombstone removes the record on the other phone too', () => {
  const prev = base();
  const next = addPayment(prev, { date: '2026-12-07T10:00:00', customerId: 'c1', usd: 5, syp: 0, rate: 100 });
  const other = mergeState(base(), next);          // other phone got the payment
  const undone = applyUndo(next, undoOps(prev, next));
  const merged = mergeState(other, undone);
  assert.equal(merged.payments.length, 0);
  assert.equal(mergeState(undone, other).payments.length, 0, 'and it does not come back');
});
test('voided car move no longer counts', () => {
  const s = addMoves(base(), [{ date: '2026-12-07T07:00:00', type: 'load', productId: 'p1', qty: 20 }]);
  const v = voidMove(s, s.moves[0].id, 'خطأ');
  assert.deepEqual(stockAt(v, '2026-12-08T00:00:00').p1 || { good: 0, damaged: 0 }, { good: 0, damaged: 0 });
  assert.equal(v.moves[0].voided, true);
});
