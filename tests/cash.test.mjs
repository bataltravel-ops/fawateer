import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addInvoice, addPayment, addExpense, voidExpense, voidInvoice } from '../js/core/state.js';
import { cashBook } from '../js/core/cash.js';
import { mergeState, partition } from '../js/core/merge.js';
import { undoOps, applyUndo } from '../js/core/undo.js';
import { base, draft } from './fixtures.mjs';

function day() {
  let s = base();
  s = addInvoice(s, draft({ date: '2026-12-10T09:00:00', paidUSD: 5, paidSYP: 1100 })).state;
  s = addInvoice(s, draft({ date: '2026-12-10T11:00:00', paidUSD: 0, paidSYP: 0 })).state; // on credit: no cash
  s = addPayment(s, { date: '2026-12-10T10:00:00', customerId: 'c1', usd: 20, syp: 0, rate: 110 });
  s = addExpense(s, { date: '2026-12-10T18:00:00', kind: 'warehouse', usd: 15, syp: 0, note: 'دفعة بضاعة' });
  s = addExpense(s, { date: '2026-12-10T12:00:00', kind: 'expense', usd: 0, syp: 500, note: 'بنزين' });
  s = addPayment(s, { date: '2026-12-11T10:00:00', customerId: 'c1', usd: 7, syp: 0, rate: 110 });
  return s;
}
test('cash book lists money in and out in time order with running totals', () => {
  const { rows, totals } = cashBook(day(), '2026-12-10');
  assert.deepEqual(rows.map(r => r.kind), ['invoice', 'payment', 'expense', 'warehouse']);
  assert.deepEqual(rows.map(r => r.balUSD), [5, 25, 25, 10]);
  assert.deepEqual(rows.map(r => r.balSYP), [1100, 1100, 600, 600]);
  assert.equal(totals.inUSD, 25); assert.equal(totals.outUSD, 15);
  assert.equal(totals.inSYP, 1100); assert.equal(totals.outSYP, 500);
  assert.equal(totals.warehouseUSD, 15); assert.equal(totals.expenseSYP, 500);
  assert.equal(totals.netUSD, 10); assert.equal(totals.netSYP, 600);
});
test('cash book over a range, without voided records', () => {
  let s = day();
  s = voidExpense(s, s.expenses.find(e => e.kind === 'warehouse').id, 'خطأ');
  s = voidInvoice(s, s.invoices[0].id, 'x');
  const { totals, rows } = cashBook(s, '2026-12-10', '2026-12-11');
  assert.equal(rows.length, 3);
  assert.equal(totals.netUSD, 27);
});
test('expenses sync through month files, undo and tombstones', () => {
  const s = day();
  const files = partition(s);
  assert.equal(files['2026-12.json'].expenses.length, 2);
  const other = mergeState(base(), files['2026-12.json']);
  assert.equal(other.expenses.length, 2);
  const next = addExpense(s, { date: '2026-12-10T19:00:00', kind: 'expense', usd: 1, syp: 0 });
  const back = applyUndo(next, undoOps(s, next));
  assert.equal(back.expenses.length, 2);
  assert.equal(mergeState(next, { deleted: back.deleted }).expenses.length, 2);
});
test('old saved data without expenses still works', () => {
  const s = base(); delete s.expenses;
  assert.equal(cashBook(s, '2026-12-10').rows.length, 0);
  assert.equal(addExpense(s, { date: '2026-12-10T10:00:00', kind: 'expense', usd: 1 }).expenses.length, 1);
});
