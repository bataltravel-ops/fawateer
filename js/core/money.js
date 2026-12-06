// Money helpers. USD amounts keep 2 decimals; SYP (new Syrian pound) is rounded to a step.
export function roundTo(x, step = 1) {
  return Math.round((x + Number.EPSILON) / step) * step;
}
export function usd2(x) {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}
export function toSYP(usd, rate, step = 1) {
  return roundTo(usd2(usd * rate * 1e6) / 1e6, step);
}
export function fmtUSD(x) {
  const v = usd2(x);
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (v < 0 ? '-$' : '$') + s;
}
export function fmtSYP(x) {
  return Math.round(x).toLocaleString('en-US') + ' ل.س';
}
