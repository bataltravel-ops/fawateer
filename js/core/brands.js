// Brands (e.g. بكراتي, قرقش): naming, ordering and grouping of products and invoice lines.
import { usd2 } from './money.js';

export const OTHER = 'أخرى';
const brandOf = x => (x?.brand || '').trim() || OTHER;
const clean = v => String(v ?? '').trim();
const weightNum = w => { const m = clean(w).replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).match(/\d+(\.\d+)?/); return m ? Number(m[0]) : Infinity; };

export const shortLabel = p => [p.name, p.flavor].map(clean).filter(Boolean).join(' ');
export const productLabel = p => [p.name, p.flavor, p.weight].map(clean).filter(Boolean).join(' ');

// brands in the order they first appear; products without a brand come last
export function brandList(items) {
  const seen = [];
  for (const x of items) { const b = brandOf(x); if (!seen.includes(b)) seen.push(b); }
  return [...seen.filter(b => b !== OTHER), ...seen.filter(b => b === OTHER)];
}

export function sortProducts(products) {
  const order = brandList(products);
  return [...products].sort((a, b) =>
    order.indexOf(brandOf(a)) - order.indexOf(brandOf(b))
    || weightNum(a.weight) - weightNum(b.weight)
    || productLabel(a).localeCompare(productLabel(b), 'ar'));
}

// [{ brand, sizes: [{ weight, items }] }]
export function groupProducts(products) {
  const out = [];
  for (const p of sortProducts(products)) {
    const b = brandOf(p);
    let g = out.find(x => x.brand === b); if (!g) out.push(g = { brand: b, sizes: [] });
    const w = clean(p.weight);
    let s = g.sizes.find(x => x.weight === w); if (!s) g.sizes.push(s = { weight: w, items: [] });
    s.items.push(p);
  }
  return out;
}

// [{ brand, lines }] in the order brands first appear
export function groupLines(lines) {
  const out = [];
  for (const l of lines) {
    const b = brandOf(l);
    let g = out.find(x => x.brand === b); if (!g) out.push(g = { brand: b, lines: [] });
    g.lines.push(l);
  }
  return [...out.filter(g => g.brand !== OTHER), ...out.filter(g => g.brand === OTHER)];
}

// sales of one day per brand: lines minus returns, then the invoice discount
export function brandSales(state, day) {
  const map = new Map();
  for (const inv of state.invoices) {
    if (inv.voided || inv.date.slice(0, 10) !== day) continue;
    const k = 1 - (inv.discountPct || 0) / 100;
    for (const [list, sign] of [[inv.lines, 1], [inv.returns || [], -1]]) for (const l of list) {
      const b = brandOf(l), r = map.get(b) || { brand: b, usd: 0, qty: 0 };
      r.usd += sign * l.qty * l.priceUSD * k;
      if (sign > 0) { r.qty += l.qty; (r.units ||= new Set()).add(l.unit || ''); }
      map.set(b, r);
    }
  }
  const out = [...map.values()].map(({ units, ...r }) => {
    const u = units?.size === 1 ? [...units][0] : '';
    return { ...r, usd: usd2(r.usd), ...(u ? { unit: u } : {}) };
  });
  return [...out.filter(r => r.brand !== OTHER), ...out.filter(r => r.brand === OTHER)];
}
