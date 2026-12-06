import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncOnce, freshMem } from '../js/core/syncengine.js';
import { upsert, addInvoice } from '../js/core/state.js';
import { base, draft } from './fixtures.mjs';

// in-memory stand-in for the GitHub data folder
function fakeRepo() {
  const files = {}; let n = 0; const calls = { put: 0, get: 0 };
  return {
    files, calls,
    async list() { return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.sha])); },
    async get(name) { calls.get++; return files[name].text; },
    async put(name, text, sha) {
      calls.put++;
      if ((files[name]?.sha ?? null) !== (sha ?? null)) { const e = new Error('conflict'); e.conflict = true; throw e; }
      files[name] = { text, sha: 'sha' + (++n) }; return files[name].sha;
    },
  };
}
const empty = () => { const s = base(); s.products = []; s.customers = []; return s; };

test('second phone receives what the first uploaded', async () => {
  const repo = fakeRepo();
  const a = await syncOnce(base(), repo, freshMem());
  const b = await syncOnce(empty(), repo, freshMem());
  assert.deepEqual(b.state.products.map(p => p.name).sort(), ['زيت', 'سكر']);
});
test('edits and new invoices flow both ways', async () => {
  const repo = fakeRepo();
  let A = await syncOnce(base(), repo, freshMem());
  let B = await syncOnce(empty(), repo, freshMem());
  // offline on both phones
  const bState = upsert(B.state, 'products', { ...B.state.products.find(p => p.id === 'p1'), priceUSD: 9 });
  await new Promise(r => setTimeout(r, 2));
  const aState = addInvoice(A.state, draft()).state;
  const bState2 = addInvoice({ ...bState, settings: { ...bState.settings, nextInvoiceNo: 500 } }, draft({ date: '2026-11-30T09:00:00' })).state;
  B = await syncOnce(bState2, repo, B.mem);
  A = await syncOnce(aState, repo, A.mem);
  B = await syncOnce(B.state, repo, B.mem);
  for (const s of [A.state, B.state]) {
    assert.equal(s.invoices.length, 2);
    assert.equal(s.products.find(p => p.id === 'p1').priceUSD, 9);
    assert.equal(s.settings.nextInvoiceNo, 501);
  }
});
test('nothing is uploaded or downloaded when nothing changed', async () => {
  const repo = fakeRepo();
  const A = await syncOnce(base(), repo, freshMem());
  const before = { ...repo.calls };
  await syncOnce(A.state, repo, A.mem);
  assert.deepEqual(repo.calls, before);
});
test('only the changed month file is uploaded', async () => {
  const repo = fakeRepo();
  let A = await syncOnce(addInvoice(base(), draft({ date: '2026-11-02T09:00:00' })).state, repo, freshMem());
  const puts = repo.calls.put;
  A = await syncOnce(addInvoice(A.state, draft({ date: '2026-12-02T09:00:00' })).state, repo, A.mem);
  assert.equal(repo.calls.put - puts, 2); // 2026-12.json + master (invoice number changed)
  assert.ok(repo.files['2026-11.json'] && repo.files['2026-12.json']);
});
test('upload conflict is retried after pulling', async () => {
  const repo = fakeRepo();
  let A = await syncOnce(base(), repo, freshMem());
  let B = await syncOnce(empty(), repo, freshMem());
  await syncOnce(upsert(B.state, 'customers', { id: 'z', name: 'جديد' }), repo, B.mem);
  // A has a stale view of master.json; its upload must not erase B's customer
  A = await syncOnce(upsert(A.state, 'customers', { id: 'y', name: 'آخر' }), repo, A.mem);
  const C = await syncOnce(empty(), repo, freshMem());
  assert.deepEqual(C.state.customers.map(c => c.id).sort(), ['c1', 'y', 'z']);
});
test('a file changed between listing and uploading is merged, not overwritten', async () => {
  const repo = fakeRepo();
  let A = await syncOnce(base(), repo, freshMem());
  let B = await syncOnce(empty(), repo, freshMem());
  const realList = repo.list.bind(repo);
  let raced = false;
  repo.list = async () => {
    const r = await realList();
    if (!raced) { raced = true; await syncOnce(upsert(B.state, 'customers', { id: 'z', name: 'جديد' }), { ...repo, list: realList }, B.mem); }
    return r;
  };
  A = await syncOnce(upsert(A.state, 'customers', { id: 'y', name: 'آخر' }), repo, A.mem);
  repo.list = realList;
  const C = await syncOnce(empty(), repo, freshMem());
  assert.deepEqual(C.state.customers.map(c => c.id).sort(), ['c1', 'y', 'z']);
  assert.deepEqual(A.state.customers.map(c => c.id).sort(), ['c1', 'y', 'z']);
});
