import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toMono, rasterBands, receiptJob, chunk } from '../js/core/escpos.js';

function img(w, h, blackAt = []) {
  const a = new Uint8ClampedArray(w * h * 4).fill(255);
  for (const [x, y] of blackAt) { const i = (y * w + x) * 4; a[i] = a[i + 1] = a[i + 2] = 0; }
  return a;
}
test('toMono marks dark pixels, transparent is white', () => {
  const a = img(2, 1, [[0, 0]]);
  a[7] = 0; a[4] = a[5] = a[6] = 0; // pixel 1 black but transparent
  assert.deepEqual([...toMono(a, 2, 1)], [1, 0]);
});
test('single band header and MSB-left packing', () => {
  const bands = rasterBands(toMono(img(16, 2, [[0, 0]]), 16, 2), 16, 2);
  assert.equal(bands.length, 1);
  assert.deepEqual([...bands[0]], [0x1D, 0x76, 0x30, 0, 2, 0, 2, 0, 0x80, 0, 0, 0]);
});
test('384x50 splits into 24,24,2 row bands', () => {
  const bands = rasterBands(toMono(img(384, 50), 384, 50), 384, 50);
  assert.deepEqual(bands.map(b => b[6] + b[7] * 256), [24, 24, 2]);
  assert.equal(bands[0].length, 8 + 48 * 24);
});
test('receiptJob wraps with init and feed', () => {
  const j = receiptJob([new Uint8Array([9])]);
  assert.deepEqual([...j], [0x1B, 0x40, 9, 0x1B, 0x64, 4]);
});
test('chunk splits', () => {
  assert.deepEqual(chunk(new Uint8Array(45), 20).map(c => c.length), [20, 20, 5]);
});
