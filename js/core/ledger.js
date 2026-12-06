import { usd2 } from './money.js';
import { totalsUSD } from './invoice.js';

const payUSD = p => (p.usd || 0) + (p.syp || 0) / p.rate;

export function statement(state, customerId) {
  const c = state.customers.find(x => x.id === customerId);
  const rows = [];
  if (c?.openingUSD) rows.push({ date: '', kind: 'opening', ref: null, debit: usd2(c.openingUSD), credit: 0 });
  const ev = [];
  for (const inv of state.invoices) {
    if (inv.customerId !== customerId || inv.voided) continue;
    const t = totalsUSD(inv);
    ev.push({ date: inv.date, kind: 'invoice', ref: inv, debit: t.total, credit: t.paid });
  }
  for (const p of state.payments) {
    if (p.customerId !== customerId || p.voided) continue;
    ev.push({ date: p.date, kind: 'payment', ref: p, debit: 0, credit: usd2(payUSD(p)) });
  }
  ev.sort((a, b) => a.date.localeCompare(b.date));
  rows.push(...ev);
  let bal = 0;
  for (const r of rows) { bal = usd2(bal + r.debit - r.credit); r.balance = bal; }
  return rows;
}

export function balanceUSD(state, customerId) {
  const rows = statement(state, customerId);
  return rows.length ? rows.at(-1).balance : 0;
}

export function debtors(state) {
  return state.customers
    .map(customer => ({ customer, balance: balanceUSD(state, customer.id) }))
    .filter(d => d.balance > 0.005)
    .sort((a, b) => b.balance - a.balance);
}
