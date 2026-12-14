// Convert RGBA pixels to ESC/POS raster commands (GS v 0), printed in bands.
export function toMono(rgba, w, h, threshold = 160) {
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3];
    if (a < 128) continue;
    const lum = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    out[i] = lum < threshold ? 1 : 0;
  }
  return out;
}

// Blank rows are not sent as white pixels: a paper feed (ESC J n) replaces them, so a receipt
// with spacing between lines sends far fewer bytes over Bluetooth.
export function rasterBands(mono, w, h, bandRows = 24) {
  const bpr = Math.ceil(w / 8);
  const blank = y => { for (let x = 0, o = y * w; x < w; x++) if (mono[o + x]) return false; return true; };
  const bands = [];
  let y = 0;
  while (y < h) {
    if (blank(y)) {
      let n = 0;
      while (y < h && blank(y) && n < 255) { y++; n++; }
      bands.push(new Uint8Array([0x1B, 0x4A, n]));
      continue;
    }
    const y0 = y;
    while (y < h && y - y0 < bandRows && !blank(y)) y++;
    const rows = y - y0;
    const b = new Uint8Array(8 + bpr * rows);
    b.set([0x1D, 0x76, 0x30, 0, bpr & 255, bpr >> 8, rows & 255, rows >> 8]);
    for (let r = 0; r < rows; r++)
      for (let x = 0; x < w; x++)
        if (mono[(y0 + r) * w + x]) b[8 + r * bpr + (x >> 3)] |= 0x80 >> (x & 7);
    bands.push(b);
  }
  return bands;
}

export function receiptJob(bands) {
  const len = bands.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(2 + len + 3);
  out.set([0x1B, 0x40]);
  let o = 2;
  for (const b of bands) { out.set(b, o); o += b.length; }
  out.set([0x1B, 0x64, 4], o);
  return out;
}

export function chunk(bytes, size) {
  const out = [];
  for (let i = 0; i < bytes.length; i += size) out.push(bytes.subarray(i, i + size));
  return out;
}
