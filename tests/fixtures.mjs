import { emptyState } from '../js/core/state.js';
export function base() {
  const s = emptyState();
  s.settings.rate = 110; s.settings.rounding = 1; s.settings.nextInvoiceNo = 100;
  s.products = [
    { id: 'p1', name: 'سكر', unit: 'كيس', priceUSD: 2, active: true },
    { id: 'p2', name: 'زيت', unit: 'علبة', priceUSD: 1, active: true },
  ];
  s.customers = [{ id: 'c1', name: 'محل أبو أحمد', phone: '', area: '', discountPct: 5, openingUSD: 10, special: {} }];
  return s;
}
export function draft(over = {}) {
  return {
    date: '2026-12-06T10:00:00', customerId: 'c1', rate: 110, discountPct: 5,
    lines: [{ productId: 'p1', name: 'سكر', unit: 'كيس', qty: 10, priceUSD: 2 },
            { productId: 'p2', name: 'زيت', unit: 'علبة', qty: 5, priceUSD: 1 }],
    returns: [{ productId: 'p1', name: 'سكر', unit: 'كيس', qty: 2, priceUSD: 2 }],
    paidUSD: 5, paidSYP: 1100, ...over,
  };
}
