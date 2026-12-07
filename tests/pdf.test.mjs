import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imagesToPdf } from '../js/core/pdf.js';

const text = b => Buffer.from(b).toString('latin1');
test('pdf with one page per image and a valid cross-reference table', () => {
  const jpg = new Uint8Array([0xFF, 0xD8, 1, 2, 3, 0xFF, 0xD9]);
  const pdf = imagesToPdf([{ jpeg: jpg, width: 100, height: 141 }, { jpeg: jpg, width: 100, height: 141 }]);
  const s = text(pdf);
  assert.ok(s.startsWith('%PDF-1.4'));
  assert.ok(s.trimEnd().endsWith('%%EOF'));
  assert.match(s, /\/Type \/Pages \/Kids \[[^\]]+\] \/Count 2/);
  assert.equal((s.match(/\/Subtype \/Image/g) || []).length, 2);
  // every xref offset points at "N 0 obj"
  const xref = s.slice(s.lastIndexOf('xref'));
  const offsets = [...xref.matchAll(/^(\d{10}) 00000 n/mg)].map(m => Number(m[1]));
  offsets.forEach((o, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, o), `object ${i + 1}`));
  const start = Number(s.match(/startxref\s+(\d+)/)[1]);
  assert.ok(s.startsWith('xref', start));
});
