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

test('duplicate invoice numbers: the later invoice takes the next number and the rest follow', async () => {
  const { renumberDuplicates } = await import('../js/core/merge.js');
  const a = base(), b = base();
  a.invoices = [
    { id: 'a1', no: 22, date: '2026-12-10T19:35:00', lines: [], u: 1 },
    { id: 'a2', no: 23, date: '2026-12-10T20:30:00', lines: [], u: 1 },
  ];
  b.invoices = [{ id: 'b1', no: 22, date: '2026-12-10T20:10:00', lines: [], u: 1 }];
  const m1 = mergeState(a, b), m2 = mergeState(b, a);
  const nos = s => Object.fromEntries(s.invoices.map(i => [i.id, i.no]));
  assert.deepEqual(nos(m1), { a1: 22, a2: 24, b1: 23 });
  assert.deepEqual(nos(m2), nos(m1));
  assert.equal(m1.invoices.find(i => i.id === 'b1').renumberedFrom, 22);
  assert.ok(m1.settings.nextInvoiceNo >= 25);
  assert.deepEqual(duplicateInvoiceNos(m1), []);
  // running again changes nothing
  assert.equal(renumberDuplicates(m1.invoices), m1.invoices);
  // the renumbered copy wins over the old one on the other phone
  const back = mergeState(b, { invoices: m1.invoices });
  assert.deepEqual(nos(back), nos(m1));
});
test('voided invoices keep their numbers and do not push others', async () => {
  const { renumberDuplicates } = await import('../js/core/merge.js');
  const inv = [
    { id: 'x', no: 5, date: '2026-12-10T10:00:00', voided: true },
    { id: 'y', no: 5, date: '2026-12-10T11:00:00' },
  ];
  assert.equal(renumberDuplicates(inv), inv);
});
test('renumbered() lists the changes for the notice', async () => {
  const { renumbered } = await import('../js/core/merge.js');
  const before = { invoices: [{ id: 'b1', no: 22 }] };
  const after = { invoices: [{ id: 'b1', no: 23, renumberedFrom: 22, date: '2026-12-10T20:10:00' }] };
  assert.deepEqual(renumbered(before, after), [{ from: 22, to: 23, date: '2026-12-10T20:10:00' }]);
});
