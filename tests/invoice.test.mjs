import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priceFor, totalsUSD, totalsSYP, validateInvoice } from '../js/core/invoice.js';
import { draft } from './fixtures.mjs';

test('priceFor uses customer special price', () => {
  const p = { id: 'p1', priceUSD: 2 };
  assert.equal(priceFor(p, { special: { p1: 1.8 } }), 1.8);
  assert.equal(priceFor(p, { special: {} }), 2);
  assert.equal(priceFor(p, null), 2);
});
test('totalsUSD: returns then discount', () => {
  const t = totalsUSD(draft());
  assert.deepEqual(t, { subtotal: 25, returns: 4, net: 21, discount: 1.05, total: 19.95, paid: 15 });
});
test('totalsSYP per-line rounding', () => {
  const t = totalsSYP(draft(), 1);
  assert.equal(t.lines[0].priceSYP, 220);
  assert.equal(t.lines[0].totalSYP, 2200);
  assert.equal(t.subtotal, 2750);
  assert.equal(t.returns, 440);
  assert.equal(t.net, 2310);
  assert.equal(t.discount, 116);
  assert.equal(t.total, 2194);
  assert.equal(t.paid, 1650);
});
test('validateInvoice messages', () => {
  assert.equal(validateInvoice(draft({ lines: [], returns: [] })), 'أضف مادة واحدة على الأقل');
  assert.equal(validateInvoice(draft({ customerId: null })), 'العميل النقدي يجب أن يدفع كامل المبلغ');
  assert.equal(validateInvoice(draft({ customerId: null, paidUSD: 19.95, paidSYP: 0 })), null);
  assert.equal(validateInvoice(draft()), null);
});
test('invoice with only returns is allowed', () => {
  assert.equal(validateInvoice(draft({ lines: [], paidUSD: 0, paidSYP: 0 })), null);
});

import { finalizePayment } from '../js/core/invoice.js';
test('paying the full SYP total settles the invoice despite rounding', () => {
  // 3 x $0.333 at rate 100 -> SYP line price 33 each = 99 SYP; USD total 0.999 -> 1.00
  const inv = { rate: 100, discountPct: 0, lines: [{ productId: 'a', qty: 3, priceUSD: 0.333 }], returns: [], paidUSD: 0, paidSYP: 99 };
  const f = finalizePayment(inv, 1);
  assert.equal(totalsUSD(f).paid, totalsUSD(f).total);
});
test('partial SYP payment is not rounded up', () => {
  const inv = { rate: 100, discountPct: 0, lines: [{ productId: 'a', qty: 1, priceUSD: 10 }], returns: [], paidUSD: 0, paidSYP: 500 };
  assert.equal(totalsUSD(finalizePayment(inv, 1)).paid, 5);
});

// --- review fixes ---
const big = (over = {}) => ({ rate: 118, discountPct: 3, returns: [], paidUSD: 0, paidSYP: 0, rounding: 50,
  lines: [1.17, 2.33, 0.99, 3.41, 1.87].map((p, i) => ({ productId: 'x' + i, qty: 3, priceUSD: p })), ...over });
test('totalsSYP uses the rounding saved on the invoice', () => {
  const inv = big();
  assert.deepEqual(totalsSYP(inv, 1), totalsSYP(inv, 50));
  assert.equal(totalsSYP(inv, 1).lines[0].priceSYP % 50, 0);
});
test('paying the full SYP total at step 50 settles exactly', () => {
  const inv = big();
  const f = finalizePayment({ ...inv, paidSYP: totalsSYP(inv).total });
  assert.equal(totalsUSD(f).paid, totalsUSD(f).total);
  assert.equal(totalsSYP(f).left, 0);
});
test('paying the full USD total shows zero SYP remaining', () => {
  const inv = big();
  const f = finalizePayment({ ...inv, paidUSD: totalsUSD(inv).total });
  assert.equal(totalsSYP(f).left, 0);
});
test('partial payment: SYP remaining = SYP total - paid', () => {
  const inv = big();
  const f = finalizePayment({ ...inv, paidUSD: 10 });
  const t = totalsSYP(f);
  assert.equal(t.left, t.total - t.paid);
});
test('nothing paid: SYP remaining equals the SYP total exactly (no rounding gap)', () => {
  const t = totalsSYP(big());
  assert.equal(t.left, t.total);
});

test('exchanges have no money effect; exchange-only invoice is valid but needs a customer', async () => {
  const { validateInvoice, totalsUSD } = await import('../js/core/invoice.js');
  const ex = [{ productId: 'x', name: 'x', unit: '', qty: 3, damaged: true }];
  const inv = { rate: 100, discountPct: 0, lines: [], returns: [], exchanges: ex, paidUSD: 0, paidSYP: 0, customerId: 'c1' };
  assert.equal(validateInvoice(inv), null);
  assert.equal(totalsUSD(inv).total, 0);
  assert.equal(validateInvoice({ ...inv, customerId: null }), 'اختر العميل للتبديل');
  assert.equal(validateInvoice({ ...inv, exchanges: [] }), 'أضف مادة واحدة على الأقل');
});
