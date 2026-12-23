// u = last-change time, used to merge changes from two phones (newest wins)
const now = () => Date.now();

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function emptyState() {
  return {
    version: 1,
    settings: { storeName: '', taxNo: '', address: '', phone: '', rate: 0, rounding: 1, nextInvoiceNo: 1 },
    products: [], customers: [], invoices: [], payments: [], moves: [], expenses: [], deleted: [],
  };
}

export function addInvoice(state, draft) {
  const invoice = { returns: [], exchanges: [], paidUSD: 0, paidSYP: 0, ...draft, id: uid(), no: state.settings.nextInvoiceNo, voided: false, voidReason: '', u: now() };
  return {
    state: { ...state, invoices: [...state.invoices, invoice], settings: { ...state.settings, nextInvoiceNo: state.settings.nextInvoiceNo + 1, u: now() } },
    invoice,
  };
}

// keepPayment: money already paid on the invoice stays on the customer's account as a separate payment
export function voidInvoice(state, id, reason, { keepPayment = false } = {}) {
  const inv = state.invoices.find(i => i.id === id);
  let next = { ...state, invoices: state.invoices.map(i => i.id === id ? { ...i, voided: true, voidReason: reason || '', u: now() } : i) };
  const usd = Math.round(((inv.paidUSD || 0) + (inv.paidAdjUSD || 0)) * 100) / 100, syp = inv.paidSYP || 0;
  if (keepPayment && inv.customerId && (usd || syp)) {
    next = addPayment(next, { date: inv.date, customerId: inv.customerId, usd, syp, rate: inv.rate, note: `من الفاتورة الملغاة #${inv.no}`, fromInvoice: inv.id });
  }
  return next;
}

export function voidPayment(state, id, reason) {
  return { ...state, payments: state.payments.map(p => p.id === id ? { ...p, voided: true, voidReason: reason || '', u: now() } : p) };
}

export function addPayment(state, p) {
  return { ...state, payments: [...state.payments, { usd: 0, syp: 0, note: '', ...p, id: p.id || uid(), u: now() }] };
}

// money paid out: to the warehouse (kind 'warehouse') or any other expense (kind 'expense')
export function addExpense(state, e) {
  return { ...state, expenses: [...(state.expenses || []), { usd: 0, syp: 0, note: '', ...e, id: e.id || uid(), u: now() }] };
}

export function voidExpense(state, id, reason) {
  return { ...state, expenses: (state.expenses || []).map(e => e.id === id ? { ...e, voided: true, voidReason: reason || '', u: now() } : e) };
}

export function voidMove(state, id, reason) {
  return { ...state, moves: state.moves.map(m => m.id === id ? { ...m, voided: true, voidReason: reason || '', u: now() } : m) };
}

export function addMoves(state, moves) {
  return { ...state, moves: [...state.moves, ...moves.map(m => ({ ...m, id: m.id || uid(), u: now() }))] };
}

export function upsert(state, coll, item) {
  const list = state[coll];
  const exists = list.some(x => x.id === item.id);
  const next = exists ? list.map(x => x.id === item.id ? { ...item, u: now() } : x) : [...list, { ...item, id: item.id || uid(), u: now() }];
  return { ...state, [coll]: next };
}

export function setSettings(state, patch) {
  return { ...state, settings: { ...state.settings, ...patch, u: now() } };
}

// Start real work: remove all invoices, payments and car moves (trial data), keep customers, products and settings.
// Tombstones make the other phone and the data folder drop them too.
export function clearTrialData(state, { nextInvoiceNo } = {}) {
  const t = now();
  const gone = ['invoices', 'payments', 'moves', 'expenses'].flatMap(coll => (state[coll] || []).map(r => ({ id: r.id, coll, u: t })));
  return {
    ...state, invoices: [], payments: [], moves: [], expenses: [],
    deleted: [...(state.deleted || []), ...gone],
    settings: { ...state.settings, ...(nextInvoiceNo ? { nextInvoiceNo, noSetU: t } : {}), u: t },
  };
}
