import { test } from 'node:test';
import assert from 'node:assert/strict';
import { watermarkMask } from '../js/core/watermark.js';

const solid = (w, h, v, a = 255) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { d.set([v, v, v, a], i * 4); } return d; };
const coverage = m => m.reduce((a, x) => a + x, 0) / m.length;

test('white and transparent areas get no dots', () => {
  assert.equal(coverage(watermarkMask(solid(8, 8, 255), 8, 8, 0.25)), 0);
  assert.equal(coverage(watermarkMask(solid(8, 8, 0, 0), 8, 8, 0.25)), 0);
});
test('black areas are only partly dotted, by strength', () => {
  assert.equal(coverage(watermarkMask(solid(8, 8, 0), 8, 8, 0.25)), 0.25);
  assert.equal(coverage(watermarkMask(solid(8, 8, 0), 8, 8, 0.5)), 0.5);
});
test('mid grey gets fewer dots than black', () => {
  const grey = coverage(watermarkMask(solid(8, 8, 128), 8, 8, 0.5));
  assert.ok(grey > 0 && grey < 0.5);
});
