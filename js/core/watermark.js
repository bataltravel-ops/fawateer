// Thermal printers print only black or white, so a faint logo is drawn as a sparse dot pattern
// (ordered 4x4 dithering). strength = share of dots in fully dark areas (0.15 light ... 0.4 strong).
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export function watermarkMask(rgba, w, h, strength = 0.25) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, a = rgba[i * 4 + 3] / 255;
    const lum = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    const dark = (1 - lum / 255) * a;
    out[i] = dark * strength > (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 ? 1 : 0;
  }
  return out;
}

export const STRENGTHS = { light: 0.15, medium: 0.25, strong: 0.4 };
