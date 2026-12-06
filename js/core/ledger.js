import { usd2 } from './money.js';
import { totalsUSD } from './invoice.js';

// A customer owes in two currencies: USD (new invoices) and SYP (old debts kept in SYP).
// Payments go to their own currency first; any excess crosses over at that payment's rate.
function settle(b, rate) {
  if (!rate) return;
  if (b.usd < 0 && b.syp > 0) {
    const move = Math.min(b.syp, -b.usd * rate);
    b.syp -= move; b.usd += move / rate;
  } else if (b.syp < 0 && b.usd > 0) {
    const move = Math.min(b.usd, -b.syp / rate);
    b.usd -= move; b.syp += move * rate;
  }
  if (b.syp < 0) { b.usd += b.syp / rate; b.syp = 0; } // leftover SYP credit is kept as USD credit
}
const fix = b => ({ usd: usd2(b.usd) + 0, syp: Math.round(b.syp) + 0 });

export function statement(state, customerId) {
  const c = state.customers.find(x => x.id === customerId);
  const rows = [];
  if (c?.openingUSD || c?.openingSYP) rows.push({ date: '', kind: 'opening', ref: null, debit: usd2(c.openingUSD || 0), credit: 0, debitSYP: c.openingSYP || 0, creditSYP: 0 });
  const ev = [];
  for (const inv of state.invoices) {
    if (inv.customerId !== customerId || inv.voided) continue;
    const t = totalsUSD(inv);
    ev.push({ date: inv.date, kind: 'invoice', ref: inv, debit: t.total, credit: t.paid, debitSYP: 0, creditSYP: 0, rate: inv.rate });
  }
  for (const p of state.payments) {
    if (p.customerId !== customerId || p.voided) continue;
    ev.push({ date: p.date, kind: 'payment', ref: p, debit: 0, credit: usd2(p.usd || 0), debitSYP: 0, creditSYP: p.syp || 0, rate: p.rate });
  }
  ev.sort((a, b) => a.date.localeCompare(b.date));
  rows.push(...ev);
  const b = { usd: 0, syp: 0 };
  for (const r of rows) {
    b.usd += r.debit - r.credit; b.syp += r.debitSYP - r.creditSYP;
    settle(b, r.rate);
    const f = fix(b); r.balance = f.usd; r.balanceSYP = f.syp;
  }
  return rows;
}

export function balances(state, customerId) {
  const rows = statement(state, customerId);
  return rows.length ? { usd: rows.at(-1).balance, syp: rows.at(-1).balanceSYP } : { usd: 0, syp: 0 };
}

export function balanceUSD(state, customerId) {
  return balances(state, customerId).usd;
}

export const owes = b => b.usd > 0.005 || b.syp > 0.5;

export function debtors(state) {
  const rate = state.settings.rate || 0;
  return state.customers
    .map(customer => { const b = balances(state, customer.id); return { customer, usd: b.usd, syp: b.syp, balance: b.usd }; })
    .filter(owes)
    .sort((a, b) => (b.usd + (rate ? b.syp / rate : 0)) - (a.usd + (rate ? a.syp / rate : 0)));
}
