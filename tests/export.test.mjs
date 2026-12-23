import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountantCSV, toCSV } from '../js/core/export.js';

test('CSV quoting and BOM', () => {
  assert.equal(toCSV([['a', 'b,c', 'd"e'], [1, '', null]]), '\uFEFFa,"b,c","d""e"\r\n1,,\r\n');
});

test('accountant export: lines (sale, return, exchange), invoice headers, cash', () => {
  const st = {
    customers: [{ id: 'c1', name: 'أبو أحمد' }],
    invoices: [
      { id: 'i1', no: 7, date: '2026-12-20T10:15:00', customerId: 'c1', rate: 10000, rounding: 1, discountPct: 0, paidUSD: 5, paidSYP: 0,
        lines: [{ productId: 'p', name: 'شيبس', unit: 'كرتونة', qty: 2, priceUSD: 4 }],
        returns: [{ productId: 'p', name: 'شيبس', unit: 'كرتونة', qty: 1, priceUSD: 4, damaged: false }],
        exchanges: [{ productId: 'p', name: 'شيبس', unit: 'كرتونة', qty: 3, damaged: true }] },
      { id: 'i2', no: 8, date: '2026-12-20T11:00:00', customerId: null, rate: 10000, voided: true, lines: [{ productId: 'p', name: 'x', qty: 1, priceUSD: 1 }], returns: [], paidUSD: 1, paidSYP: 0 },
      { id: 'i3', no: 9, date: '2026-12-21T11:00:00', customerId: null, rate: 10000, lines: [{ productId: 'p', name: 'x', qty: 1, priceUSD: 1 }], returns: [], paidUSD: 1, paidSYP: 0 },
    ],
    payments: [{ id: 'p1', date: '2026-12-20T12:00:00', customerId: 'c1', usd: 0, syp: 20000 }],
    expenses: [], moves: [], products: [],
  };
  const x = accountantCSV(st, '2026-12-20');
  const rows = t => t.slice(1).trim().split('\r\n');
  const L = rows(x.lines);
  assert.equal(L.length, 4);
  assert.equal(L[1], '2026-12-20,10:15,7,أبو أحمد,مبيع,شيبس,,كرتونة,2,4,8,40000,80000,10000,');
  assert.equal(L[2], '2026-12-20,10:15,7,أبو أحمد,مرتجع,شيبس,,كرتونة,-1,4,-4,40000,-40000,10000,صالح');
  assert.equal(L[3], '2026-12-20,10:15,7,أبو أحمد,تبديل,شيبس,,كرتونة,3,0,0,0,0,10000,تالف');
  const I = rows(x.invoices);
  assert.equal(I.length, 2); // voided and other days left out
  assert.equal(I[1], '2026-12-20,10:15,7,أبو أحمد,8,4,0,0,4,40000,5,0,0,10000,');
  const C = rows(x.cash);
  assert.deepEqual(C.slice(1), ['2026-12-20,10:15,نقد مع فاتورة,فاتورة #7 · أبو أحمد,5,0', '2026-12-20,12:00,تحصيل دين,دفعة · أبو أحمد,0,20000']);
});

test('discount gets its own line so the lines add up to the invoice total', () => {
  const st = { customers: [], payments: [], expenses: [], moves: [], products: [], invoices: [
    { id: 'i', no: 1, date: '2026-12-20T09:00:00', customerId: null, rate: 100, rounding: 1, discountPct: 10, paidUSD: 18, paidSYP: 0, lines: [{ productId: 'p', name: 'p', qty: 4, priceUSD: 5 }], returns: [] }] };
  const L = accountantCSV(st, '2026-12-20').lines.slice(1).trim().split('\r\n');
  assert.equal(L[2], '2026-12-20,09:00,1,عميل نقدي,خصم,خصم 10%,,,,,-2,,-200,100,');
  const sum = L.slice(1).reduce((a, r) => a + Number(r.split(',')[10]), 0);
  assert.equal(sum, 18);
});
