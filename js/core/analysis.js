// Customer analysis: what each customer really sells of each product, how much comes back
// (returns on invoices + expired items exchanged), and how much to give on each visit so
// less comes back as damaged. Plain rules, works offline.
import { productLabel, sortProducts } from './brands.js';
import { usd2 } from './money.js';

const DAY = 86400000;
const dayOf = d => d.slice(0, 10);
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const MIN_VISITS = 3;

// options: from (day, inclusive), to (day, inclusive)
export function customerAnalysis(state, customerId, { from = '0000-00-00', to = '9999-99-99' } = {}) {
  const inRange = d => dayOf(d) >= from && dayOf(d) <= to;
  const visitMap = new Map(); // day -> visit
  const visit = d => {
    const k = dayOf(d);
    if (!visitMap.has(k)) visitMap.set(k, { day: k, invoices: [], sold: {}, returned: {}, exchanged: {}, gift: {}, totalUSD: 0, returnUSD: 0 });
    return visitMap.get(k);
  };
  const add = (o, id, q) => { o[id] = (o[id] || 0) + q; };
  for (const inv of state.invoices) {
    if (inv.voided || inv.customerId !== customerId || !inRange(inv.date)) continue;
    const v = visit(inv.date);
    v.invoices.push(inv);
    for (const l of inv.lines) { add(v.sold, l.productId, l.qty); v.totalUSD += l.qty * l.priceUSD; }
    for (const l of inv.returns || []) { add(v.returned, l.productId, l.qty); v.returnUSD += l.qty * (l.priceUSD || 0); }
    for (const l of inv.exchanges || []) add(v.exchanged, l.productId, l.qty);
  }
  for (const m of state.moves) {
    if (m.voided || m.customerId !== customerId || !inRange(m.date)) continue;
    if (m.type === 'exchange') add(visit(m.date).exchanged, m.productId, m.qty);
    if (m.type === 'gift') add(visit(m.date).gift, m.productId, m.qty);
  }
  const visits = [...visitMap.values()].sort((a, b) => a.day.localeCompare(b.day));
  for (const v of visits) { v.totalUSD = usd2(v.totalUSD); v.returnUSD = usd2(v.returnUSD); }
  const saleVisits = visits.filter(v => Object.keys(v.sold).length);
  const first = saleVisits[0]?.day, last = saleVisits.at(-1)?.day;
  const span = first ? days(first, last) : 0;
  const interval = saleVisits.length > 1 ? span / (saleVisits.length - 1) : 0;

  const ids = new Set(visits.flatMap(v => [...Object.keys(v.sold), ...Object.keys(v.returned), ...Object.keys(v.exchanged)]));
  const products = sortProducts(state.products.filter(p => ids.has(p.id))).map(p => {
    // back = returned (on invoices, money taken off) + exchanged (swapped for a fresh one, no money): both are goods the customer did not sell
    const per = visits.map(v => { const ret = v.returned[p.id] || 0, exch = v.exchanged[p.id] || 0; return { day: v.day, sold: v.sold[p.id] || 0, returned: ret, exchanged: exch, back: ret + exch }; })
      .filter(x => x.sold || x.back);
    const sold = per.reduce((a, x) => a + x.sold, 0), back = per.reduce((a, x) => a + x.back, 0);
    const returned = per.reduce((a, x) => a + x.returned, 0), exchanged = per.reduce((a, x) => a + x.exchanged, 0);
    const withSale = per.filter(x => x.sold);
    const avg = withSale.length ? sold / withSale.length : 0;
    // what the customer really sells per day: goods given before the last visit, minus what came back, over the days they covered
    let perDay = null;
    if (withSale.length >= 2 && span > 0) {
      const lastDay = withSale.at(-1).day;
      const given = withSale.filter(x => x.day !== lastDay).reduce((a, x) => a + x.sold, 0);
      const coverDays = days(withSale[0].day, lastDay);
      if (coverDays > 0) perDay = Math.max(0, (given - back) / coverDays);
    }
    const suggest = perDay != null && interval ? Math.max(1, Math.round(perDay * interval)) : null;
    const rate = sold ? back / sold : (back ? 1 : 0);
    return { productId: p.id, name: productLabel(p), unit: p.unit || '', sold, back, returned, exchanged, rate, visits: withSale.length, avg, perDay, suggest, per };
  });

  const sold = products.reduce((a, p) => a + p.sold, 0), back = products.reduce((a, p) => a + p.back, 0);
  const returned = products.reduce((a, p) => a + p.returned, 0), exchanged = products.reduce((a, p) => a + p.exchanged, 0);
  const summary = {
    visits: saleVisits.length, first, last, interval, sold, back, returned, exchanged, rate: sold ? back / sold : 0,
    totalUSD: usd2(visits.reduce((a, v) => a + v.totalUSD, 0)), returnUSD: usd2(visits.reduce((a, v) => a + v.returnUSD, 0)),
    enough: saleVisits.length >= MIN_VISITS,
  };
  return { summary, products, visits: visits.slice().reverse(), advice: advise(summary, products) };
}

const pct = r => Math.round(r * 100) + '%';
const q = (n, unit) => `${Math.round(n * 10) / 10}${unit ? ' ' + unit : ''}`;

// advice: {level: 'bad'|'warn'|'good'|'info', text}
export function advise(s, products) {
  const out = [];
  if (!s.visits) return out;
  if (!s.enough) {
    out.push({ level: 'info', text: `تحتاج ${MIN_VISITS} زيارات على الأقل لنصائح دقيقة (الآن ${s.visits}).` });
  }
  for (const p of products) {
    if (!p.sold && p.back) { out.push({ level: 'bad', text: `${p.name}: أُخذ منه ${q(p.back, p.unit)} تالف/منتهي دون مبيع في هذه الفترة. لا تعطه هذه المادة حالياً.` }); continue; }
    if (!s.enough || p.visits < 2) continue;
    const cut = p.suggest != null && p.suggest < p.avg - 0.5;
    if (p.rate >= 0.2) {
      out.push({ level: 'bad', text: `${p.name}: يرجع ${pct(p.rate)} مما يأخذه.${cut ? ` خفّض الكمية من ${q(p.avg, p.unit)} إلى ${q(p.suggest, p.unit)} في كل زيارة.` : ' خفّض الكمية في كل زيارة.'}` });
    } else if (p.rate >= 0.05) {
      out.push({ level: 'warn', text: `${p.name}: مرتجع ${pct(p.rate)}.${cut ? ` الأفضل ${q(p.suggest, p.unit)} في كل زيارة بدل ${q(p.avg, p.unit)}.` : ' راقب الكمية.'}` });
    } else if (p.back === 0 && p.visits >= MIN_VISITS) {
      out.push({ level: 'good', text: `${p.name}: لا مرتجع. الكمية الحالية (${q(p.avg, p.unit)}) مناسبة، ويمكن زيادتها قليلاً إن طلب.` });
    }
  }
  if (s.enough && s.interval > 7 && s.rate >= 0.1) {
    out.push({ level: 'warn', text: `الزيارات متباعدة (كل ${Math.round(s.interval)} يوم تقريباً) والمرتجع ${pct(s.rate)}. البضاعة تبقى عنده طويلاً: زُره أكثر أو أعطه كميات أقل.` });
  }
  if (s.enough && s.rate < 0.05 && out.every(a => a.level !== 'bad' && a.level !== 'warn')) {
    out.push({ level: 'good', text: 'عميل ممتاز: المرتجع قليل جداً.' });
  }
  const order = { bad: 0, warn: 1, info: 2, good: 3 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

// suggested quantity per product for the next invoice (only when there is enough history)
export function suggestions(state, customerId) {
  const a = customerAnalysis(state, customerId);
  if (!a.summary.enough) return {};
  return Object.fromEntries(a.products.filter(p => p.suggest != null).map(p => [p.productId, p.suggest]));
}
