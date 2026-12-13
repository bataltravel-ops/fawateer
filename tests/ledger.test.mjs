import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addInvoice, voidInvoice, addPayment } from '../js/core/state.js';
import { balanceUSD, statement, debtors } from '../js/core/ledger.js';
import { base, draft } from './fixtures.mjs';

function withInvoiceAndPayment() {
  let s = base();
  const r = addInvoice(s, draft());
  s = addPayment(r.state, { date: '2026-12-06T12:00:00', customerId: 'c1', usd: 0, syp: 550, rate: 110 });
  return { s, inv: r.invoice };
}
test('addInvoice numbers and increments', () => {
  const s = base();
  const r = addInvoice(s, draft());
  assert.equal(r.invoice.no, 100);
  assert.equal(r.state.settings.nextInvoiceNo, 101);
  assert.equal(s.invoices.length, 0, 'input state not mutated');
  assert.equal(s.settings.nextInvoiceNo, 100);
});
test('balance = opening + unpaid - payments', () => {
  assert.equal(balanceUSD(withInvoiceAndPayment().s, 'c1'), 9.95);
});
test('balance unchanged after rate change', () => {
  const { s } = withInvoiceAndPayment();
  const s2 = { ...s, settings: { ...s.settings, rate: 150 } };
  assert.equal(balanceUSD(s2, 'c1'), 9.95);
});
test('void reverses debt', () => {
  const { s, inv } = withInvoiceAndPayment();
  const s2 = voidInvoice(s, inv.id, 'خطأ');
  assert.equal(balanceUSD(s2, 'c1'), 5);
  assert.equal(s2.invoices[0].voided, true);
  assert.equal(s2.invoices[0].voidReason, 'خطأ');
});
test('overpayment gives credit', () => {
  const { s } = withInvoiceAndPayment();
  const s2 = addPayment(s, { date: '2026-12-07T09:00:00', customerId: 'c1', usd: 30, syp: 0, rate: 110 });
  assert.equal(balanceUSD(s2, 'c1'), -20.05);
});
test('statement rows with running balance', () => {
  const rows = statement(withInvoiceAndPayment().s, 'c1');
  assert.deepEqual(rows.map(r => r.kind), ['opening', 'invoice', 'payment']);
  assert.equal(rows[1].debit, 19.95);
  assert.equal(rows[1].credit, 15);
  assert.equal(rows[2].creditSYP, 550); // shown in the currency paid
  assert.equal(rows.at(-1).balance, 9.95);
});
test('debtors sorted desc, positive only', () => {
  let { s } = withInvoiceAndPayment();
  s = { ...s, customers: [...s.customers,
    { id: 'c2', name: 'ب', openingUSD: 50, special: {}, discountPct: 0 },
    { id: 'c3', name: 'ج', openingUSD: 0, special: {}, discountPct: 0 }] };
  assert.deepEqual(debtors(s).map(d => [d.customer.id, d.balance]), [['c2', 50], ['c1', 9.95]]);
});

// --- review fixes ---
import { voidPayment } from '../js/core/state.js';
import { daySales } from '../js/core/inventory.js';
test('void keeping the payment moves it to a separate payment', () => {
  const { s, inv } = withInvoiceAndPayment();
  const s2 = voidInvoice(s, inv.id, 'خطأ', { keepPayment: true });
  // opening 10 - invoice paid 15 - later payment 5
  assert.equal(balanceUSD(s2, 'c1'), -10);
  const kept = s2.payments.find(p => p.fromInvoice === inv.id);
  assert.equal(kept.usd, 5); assert.equal(kept.syp, 1100); assert.equal(kept.rate, 110);
  assert.equal(daySales(s2, '2026-12-06').cashUSD, 0);
  assert.equal(daySales(s2, '2026-12-06').paymentsUSD, 5);
});
test('voided payment no longer counts', () => {
  const { s } = withInvoiceAndPayment();
  const p = s.payments[0];
  const s2 = voidPayment(s, p.id, 'خطأ');
  assert.equal(balanceUSD(s2, 'c1'), 14.95);
  assert.equal(s2.payments[0].voided, true);
  assert.equal(daySales(s2, '2026-12-06').paymentsSYP, 0);
});

// --- two-currency debt (old SYP debts stay in SYP) ---
import { balances } from '../js/core/ledger.js';
function two(openingUSD, openingSYP) {
  const s = base();
  s.customers = [{ id: 'k', name: 'ك', openingUSD, openingSYP, special: {}, discountPct: 0 }];
  return s;
}
const pay = (s, usd, syp, rate = 100, date = '2026-12-06T12:00:00') => addPayment(s, { date, customerId: 'k', usd, syp, rate });
test('opening SYP debt stays in SYP and ignores rate changes', () => {
  const s = two(0, 150000);
  assert.deepEqual(balances(s, 'k'), { usd: 0, syp: 150000 });
  assert.deepEqual(balances({ ...s, settings: { ...s.settings, rate: 999 } }, 'k'), { usd: 0, syp: 150000 });
});
test('SYP payment reduces SYP debt first', () => {
  assert.deepEqual(balances(pay(two(10, 1000), 0, 1000), 'k'), { usd: 10, syp: 0 });
});
test('SYP payment beyond SYP debt converts to USD at the payment rate', () => {
  assert.deepEqual(balances(pay(two(10, 1000), 0, 1500), 'k'), { usd: 5, syp: 0 });
});
test('USD payment reduces USD debt first, excess goes to SYP debt', () => {
  assert.deepEqual(balances(pay(two(10, 1000), 12, 0), 'k'), { usd: 0, syp: 800 });
});
test('overpaying everything leaves a USD credit', () => {
  assert.deepEqual(balances(pay(two(10, 1000), 25, 0), 'k'), { usd: -5, syp: 0 });
});
test('new invoice debt goes to USD, SYP debt untouched', () => {
  let s = two(0, 1000);
  s = addInvoice(s, draft({ customerId: 'k' })).state; // total 19.95, paid 15
  assert.deepEqual(balances(s, 'k'), { usd: 4.95, syp: 1000 });
});
test('statement carries the SYP balance', () => {
  const rows = statement(pay(two(10, 1000), 0, 400), 'k');
  assert.equal(rows[0].debitSYP, 1000);
  assert.equal(rows.at(-1).creditSYP, 400);
  assert.equal(rows.at(-1).balanceSYP, 600);
  assert.equal(rows.at(-1).balance, 10);
});
test('debtors include SYP-only debtors, sorted by USD value', () => {
  let s = two(0, 5000); // $50 at rate 100
  s.settings.rate = 100;
  s.customers.push({ id: 'm', name: 'م', openingUSD: 20, openingSYP: 0, special: {}, discountPct: 0 });
  assert.deepEqual(debtors(s).map(d => [d.customer.id, d.usd, d.syp]), [['k', 0, 5000], ['m', 20, 0]]);
});

test('SYP payment: SYP debt first, the rest off the USD debt at the payment-day rate', async () => {
  const { balances, paymentSplit } = await import('../js/core/ledger.js');
  let s = base();
  s.customers = [{ id: 'k', name: 'ك', openingUSD: 100, openingSYP: 100 }];
  s = addPayment(s, { date: '2026-12-10T10:00:00', customerId: 'k', usd: 0, syp: 150, rate: 100 });
  assert.deepEqual(balances(s, 'k'), { usd: 99.5, syp: 0 });
  assert.deepEqual(paymentSplit({ usd: 100, syp: 100 }, { syp: 150, rate: 100 }),
    [{ kind: 'syp-own', syp: 100 }, { kind: 'syp-to-usd', syp: 50, usd: 0.5, rate: 100 }]);
});
test('SYP payment with no SYP debt goes to the USD debt at that day\'s rate, not today\'s', async () => {
  const { balances, paymentSplit } = await import('../js/core/ledger.js');
  let s = base();
  s.customers = [{ id: 'k', name: 'ك', openingUSD: 100 }];
  s = addPayment(s, { date: '2026-12-10T10:00:00', customerId: 'k', usd: 0, syp: 2000, rate: 100 });
  s = { ...s, settings: { ...s.settings, rate: 200 } };
  assert.deepEqual(balances(s, 'k'), { usd: 80, syp: 0 });
  assert.deepEqual(paymentSplit({ usd: 100, syp: 0 }, { syp: 2000, rate: 100 }), [{ kind: 'syp-to-usd', syp: 2000, usd: 20, rate: 100 }]);
});
test('USD payment larger than the USD debt pays the SYP debt', async () => {
  const { balances, paymentSplit } = await import('../js/core/ledger.js');
  let s = base();
  s.customers = [{ id: 'k', name: 'ك', openingUSD: 10, openingSYP: 5000 }];
  s = addPayment(s, { date: '2026-12-10T10:00:00', customerId: 'k', usd: 30, syp: 0, rate: 100 });
  assert.deepEqual(balances(s, 'k'), { usd: 0, syp: 3000 });
  assert.deepEqual(paymentSplit({ usd: 10, syp: 5000 }, { usd: 30, rate: 100 }),
    [{ kind: 'usd-own', usd: 10 }, { kind: 'usd-to-syp', usd: 20, syp: 2000, rate: 100 }]);
});
