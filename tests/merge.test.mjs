import { test } from 'node:test';
import assert from 'node:assert/strict';
import { upsert, addInvoice, setSettings } from '../js/core/state.js';
import { mergeState, partition, duplicateInvoiceNos } from '../js/core/merge.js';
import { base, draft } from './fixtures.mjs';

test('actions stamp records with update time', () => {
  const s = upsert(base(), 'products', { id: 'p1', name: 'x', priceUSD: 3, active: true });
  assert.ok(s.products.find(p => p.id === 'p1').u > 0);
  assert.ok(addInvoice(base(), draft()).invoice.u > 0);
  assert.ok(setSettings(base(), { rate: 5 }).settings.u > 0);
});
test('newer record wins in both directions', () => {
  const a = base(), b = base();
  a.products = [{ id: 'p1', name: 'old', priceUSD: 2, u: 1 }];
  b.products = [{ id: 'p1', name: 'new', priceUSD: 3, u: 2 }];
  assert.equal(mergeState(a, b).products[0].name, 'new');
  assert.equal(mergeState(b, a).products[0].name, 'new');
});
test('records from both sides are kept', () => {
  const a = base(), b = base();
  a.customers = [{ id: 'x', name: 'a', u: 1 }];
  b.customers = [{ id: 'y', name: 'b', u: 1 }];
  assert.deepEqual(mergeState(a, b).customers.map(c => c.id).sort(), ['x', 'y']);
});
test('partial remote leaves other collections alone', () => {
  const a = base();
  const m = mergeState(a, { invoices: [] });
  assert.equal(m.products.length, 2);
  assert.equal(m.customers.length, 1);
});
test('settings: newer wins, invoice number never goes back', () => {
  const a = base(), b = base();
  a.settings = { ...a.settings, rate: 100, nextInvoiceNo: 120, u: 5 };
  b.settings = { ...b.settings, rate: 150, nextInvoiceNo: 110, u: 9 };
  b.invoices = [{ id: 'i', no: 130, date: '2026-12-06T10:00:00', lines: [], u: 1 }];
  const m = mergeState(a, b);
  assert.equal(m.settings.rate, 150);
  assert.equal(m.settings.nextInvoiceNo, 131);
});
test('partition: master file plus one file per month, sorted by id', () => {
  const s = base();
  s.invoices = [{ id: 'b', date: '2026-12-06T10:00:00' }, { id: 'a', date: '2026-12-01T10:00:00' }, { id: 'c', date: '2027-01-02T10:00:00' }];
  s.payments = [{ id: 'p', date: '2026-12-03T10:00:00' }];
  s.moves = [{ id: 'm', date: '2027-01-02T07:00:00' }];
  const files = partition(s);
  assert.deepEqual(Object.keys(files).sort(), ['2026-12.json', '2027-01.json', 'master.json']);
  assert.deepEqual(files['2026-12.json'].invoices.map(i => i.id), ['a', 'b']);
  assert.deepEqual(files['2026-12.json'].payments.map(i => i.id), ['p']);
  assert.deepEqual(files['2027-01.json'].moves.map(i => i.id), ['m']);
  assert.equal(files['master.json'].products.length, 2);
  assert.ok(files['master.json'].settings);
});
test('duplicate valid invoice numbers are reported', () => {
  const s = base();
  s.invoices = [{ id: 'a', no: 5 }, { id: 'b', no: 5 }, { id: 'c', no: 6 }, { id: 'd', no: 6, voided: true }];
  assert.deepEqual(duplicateInvoiceNos(s), [5]);
});
