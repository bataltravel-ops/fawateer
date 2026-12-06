import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roundTo, usd2, toSYP, fmtUSD, fmtSYP } from '../js/core/money.js';

test('roundTo rounds to step', () => {
  assert.equal(roundTo(1234, 10), 1230);
  assert.equal(roundTo(1236, 5), 1235);
});
test('toSYP rounds half up', () => { assert.equal(toSYP(1.25, 110, 1), 138); });
test('usd2 fixes float noise', () => { assert.equal(usd2(0.1 + 0.2), 0.3); });
test('formatting', () => {
  assert.equal(fmtUSD(12.5), '$12.50');
  assert.equal(fmtSYP(1250), '1,250 ل.س');
});
