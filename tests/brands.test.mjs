import { test } from 'node:test';
import assert from 'node:assert/strict';
import { productLabel, shortLabel, brandList, sortProducts, groupProducts, groupLines, brandSales, OTHER } from '../js/core/brands.js';
import { base } from './fixtures.mjs';

const K = (id, flavor, weight, extra = {}) => ({ id, brand: 'قرقش', name: 'شيبس', flavor, weight, unit: 'كرتونة', perCarton: 24, priceUSD: 5, active: true, ...extra });
const B = (id, name) => ({ id, brand: 'بكراتي', name, unit: 'قطعة', priceUSD: 0.5, active: true });

test('product label joins name, flavor and weight; short label drops the weight', () => {
  assert.equal(productLabel(K('k1', 'جبنة', '55 غ')), 'شيبس جبنة 55 غ');
  assert.equal(shortLabel(K('k1', 'جبنة', '55 غ')), 'شيبس جبنة');
  assert.equal(productLabel(B('b1', 'صمون عادي')), 'صمون عادي');
});

test('brand list in order of first appearance, products without brand last as OTHER', () => {
  const ps = [{ id: 'x', name: 'سكر' }, B('b1', 'صمون'), K('k1', 'جبنة', '55 غ'), B('b2', 'صمون بالسمسم')];
  assert.deepEqual(brandList(ps), ['بكراتي', 'قرقش', OTHER]);
  assert.deepEqual(brandList([B('b1', 'صمون')]), ['بكراتي']);
});

test('sort and group: by brand, then by weight (numeric), then by label', () => {
  const ps = [K('k3', 'كاتشب', '145 غ'), K('k1', 'جبنة', '55 غ'), B('b1', 'صمون'), K('k2', 'ملح', '55 غ'), K('k4', 'جبنة', '165 غ')];
  assert.deepEqual(sortProducts(ps).map(p => p.id), ['k1', 'k2', 'k3', 'k4', 'b1']);
  const g = groupProducts(ps);
  assert.deepEqual(g.map(x => x.brand), ['قرقش', 'بكراتي']);
  assert.deepEqual(g[0].sizes.map(s => [s.weight, s.items.map(p => p.id)]), [['55 غ', ['k1', 'k2']], ['145 غ', ['k3']], ['165 غ', ['k4']]]);
  assert.deepEqual(g[1].sizes.map(s => s.weight), ['']);
});

test('group invoice lines by brand keeping order', () => {
  const lines = [{ name: 'a', brand: 'بكراتي' }, { name: 'b', brand: 'قرقش' }, { name: 'c', brand: 'بكراتي' }, { name: 'd' }];
  assert.deepEqual(groupLines(lines).map(g => [g.brand, g.lines.map(l => l.name)]), [['بكراتي', ['a', 'c']], ['قرقش', ['b']], [OTHER, ['d']]]);
});

test('sales per brand: line totals minus returns, after the invoice discount; voided skipped', () => {
  const s = base();
  s.invoices = [
    { id: 'i1', no: 1, date: '2026-12-07T09:00:00', rate: 110, discountPct: 10, voided: false,
      lines: [{ productId: 'b1', brand: 'بكراتي', qty: 20, priceUSD: 0.5 }, { productId: 'k1', brand: 'قرقش', qty: 2, priceUSD: 5 }],
      returns: [{ productId: 'k1', brand: 'قرقش', qty: 1, priceUSD: 5 }] },
    { id: 'i2', no: 2, date: '2026-12-07T10:00:00', rate: 110, discountPct: 0, voided: true, lines: [{ productId: 'k1', brand: 'قرقش', qty: 9, priceUSD: 5 }], returns: [] },
    { id: 'i3', no: 3, date: '2026-12-06T10:00:00', rate: 110, discountPct: 0, voided: false, lines: [{ productId: 'k1', brand: 'قرقش', qty: 9, priceUSD: 5 }], returns: [] },
  ];
  assert.deepEqual(brandSales(s, '2026-12-07'), [{ brand: 'بكراتي', usd: 9, qty: 20 }, { brand: 'قرقش', usd: 4.5, qty: 2 }]);
});
