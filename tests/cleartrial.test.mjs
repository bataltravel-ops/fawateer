import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addInvoice, addPayment, addMoves, setSettings, clearTrialData } from '../js/core/state.js';
import { mergeState } from '../js/core/merge.js';
import { syncOnce, freshMem } from '../js/core/syncengine.js';
import { stockAt } from '../js/core/inventory.js';
import { balances } from '../js/core/ledger.js';
import { base, draft } from './fixtures.mjs';

function trial() {
  let s = base();
  s = addMoves(s, [{ date: '2026-12-06T08:00:00', type: 'load', productId: 'p1', qty: 50 }, { date: '2026-12-06T08:00:00', type: 'damage', productId: 'p2', qty: 1 }]);
  s = addInvoice(s, draft()).state;
  s = addInvoice(s, draft({ date: '2026-11-30T10:00:00' })).state;
  s = addPayment(s, { date: '2026-12-06T12:00:00', customerId: 'c1', usd: 3, syp: 0, rate: 110 });
  return s;
}

test('clears invoices, payments and car moves; keeps customers, products and settings', () => {
  const s = trial();
  const c = clearTrialData(s, { nextInvoiceNo: 100 });
  assert.deepEqual([c.invoices.length, c.payments.length, c.moves.length], [0, 0, 0]);
  assert.deepEqual(c.products, s.products);
  assert.deepEqual(c.customers, s.customers);
  assert.equal(c.settings.rate, 110);
  assert.equal(c.settings.nextInvoiceNo, 100);
  assert.deepEqual(stockAt(c, '2099-01-01'), {});
  assert.deepEqual(balances(c, 'c1'), { usd: 10, syp: 0 }, 'only the opening debt remains');
  assert.equal(c.deleted.length, 2 + 1 + 2);
});

test('the other phone, still holding the trial data, loses it after merging both ways', () => {
  const other = trial(), mine = clearTrialData(structuredClone(other), { nextInvoiceNo: 100 });
  for (const m of [mergeState(other, mine), mergeState(mine, other)]) {
    assert.deepEqual([m.invoices.length, m.payments.length, m.moves.length], [0, 0, 0]);
    assert.equal(m.settings.nextInvoiceNo, 100, 'lower start number wins because it was set later');
  }
});

test('a newer number set on the other phone after the reset still wins', () => {
  const mine = clearTrialData(trial(), { nextInvoiceNo: 100 });
  const other = setSettings(structuredClone(mine), { nextInvoiceNo: 500, noSetU: Date.now() + 10 });
  assert.equal(mergeState(mine, other).settings.nextInvoiceNo, 500);
});

test('real invoices after the reset keep numbering up from the new start', () => {
  const other = trial(), mine = clearTrialData(structuredClone(other), { nextInvoiceNo: 100 });
  const r = addInvoice(mine, draft());
  assert.equal(r.invoice.no, 100);
  assert.equal(mergeState(other, r.state).settings.nextInvoiceNo, 101);
});

test('sync rewrites month files that became empty, so the data folder is clean', async () => {
  const files = {}; let n = 0;
  const api = {
    async list() { return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.sha])); },
    async get(name) { return files[name].text; },
    async put(name, text) { files[name] = { text, sha: 's' + (++n) }; return files[name].sha; },
  };
  let r = await syncOnce(trial(), api, freshMem());
  assert.ok(files['2026-11.json'] && files['2026-12.json']);
  r = await syncOnce(clearTrialData(r.state, { nextInvoiceNo: 100 }), api, r.mem);
  for (const f of ['2026-11.json', '2026-12.json']) assert.deepEqual(JSON.parse(files[f].text), { invoices: [], payments: [], moves: [], expenses: [] });
  // a fresh third phone gets customers and products only
  const fresh = base(); fresh.products = []; fresh.customers = []; fresh.invoices = [];
  const third = (await syncOnce(fresh, api, freshMem())).state;
  assert.equal(third.products.length, 2); assert.equal(third.customers.length, 1);
  assert.deepEqual([third.invoices.length, third.payments.length, third.moves.length], [0, 0, 0]);
  assert.equal(third.settings.nextInvoiceNo, 100);
});
