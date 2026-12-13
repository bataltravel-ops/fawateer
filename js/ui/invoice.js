import { h, raw, route, store, toast, sheet, num, icons, go, nowISO, render } from '../app.js';
import { addInvoice } from '../core/state.js';
import { priceFor, totalsUSD, totalsSYP, validateInvoice, finalizePayment } from '../core/invoice.js';
import { balances } from '../core/ledger.js';
import { fmtUSD, fmtSYP, toSYP, usd2 } from '../core/money.js';
import { balBadge, editCustomer, debtText } from './customers.js';
import { printOrShare } from './print-flow.js';
import { productLabel, shortLabel, brandList, groupProducts, sortProducts } from '../core/brands.js';
import { suggestions } from '../core/analysis.js';

const KEY = 'invoiceDraft';
let draft = JSON.parse(localStorage.getItem(KEY) || 'null') || blank();
let filter = '', showReturns = false, brandTab = 'all';
function blank() { return { customerId: undefined, qty: {}, ret: {}, retPrice: {}, discountPct: null, note: '' }; }
function saveDraft() { localStorage.setItem(KEY, JSON.stringify(draft)); }

export function startInvoiceFor(customerId) {
  if (draft.customerId !== customerId) draft.discountPct = null;
  draft.customerId = customerId; saveDraft(); go('invoice');
}

function buildInvoice(st) {
  const cust = st.customers.find(c => c.id === draft.customerId) || null;
  const mk = (map, prices = {}) => Object.entries(map).filter(([, q]) => q > 0).map(([pid, qty]) => {
    const p = st.products.find(x => x.id === pid);
    return p && { productId: pid, name: productLabel(p), ...(p.brand ? { brand: p.brand } : {}), unit: p.unit, qty, priceUSD: prices[pid] > 0 ? prices[pid] : priceFor(p, cust) };
  }).filter(Boolean);
  return {
    date: nowISO(), customerId: cust ? cust.id : null, rate: st.settings.rate, rounding: st.settings.rounding || 1,
    discountPct: draft.discountPct ?? (cust?.discountPct || 0),
    lines: mk(draft.qty), returns: mk(draft.ret, draft.retPrice || {}), paidUSD: 0, paidSYP: 0,
    ...(draft.note?.trim() ? { note: draft.note.trim() } : {}),
  };
}

const stepper = (pid, q, kind) => h`<div class="stepper ${kind === 'ret' ? 'ret' : ''} ${q > 0 ? 'active' : ''}" data-step="${kind}" data-pid="${pid}">
  <button data-d="1" aria-label="زيادة">+</button><input class="q" inputmode="numeric" value="${q || 0}" aria-label="الكمية"><button data-d="-1" aria-label="إنقاص">−</button></div>`;

function invoiceView() {
  const st = store.get();
  const { rate, rounding } = st.settings;
  const cust = st.customers.find(c => c.id === draft.customerId);
  if (draft.customerId && !cust) draft.customerId = undefined;
  const prods = sortProducts(st.products.filter(p => p.active !== false));
  const brands = brandList(prods);
  if (brandTab !== 'all' && !brands.includes(brandTab)) brandTab = 'all';
  const groups = groupProducts(prods).filter(g => brandTab === 'all' || g.brand === brandTab);
  const many = brands.length > 1;
  const brandQty = b => prods.filter(p => groupOf(p) === b).reduce((a, p) => a + (draft.qty[p.id] || 0), 0);
  const sug = cust ? suggestions(st, cust.id) : {}; // from this customer's sales and returns
  const hasItems = Object.values(draft.qty).some(q => q > 0) || Object.values(draft.ret).some(q => q > 0);
  const prodRow = (p, kind) => {
    const price = priceFor(p, cust), special = price !== p.priceUSD;
    const q = (kind === 'ret' ? draft.ret : draft.qty)[p.id] || 0;
    const label = productLabel(p), search = `${p.brand || ''} ${label}`;
    if (kind === 'ret') return h`<div class="row" data-name="${search}">
      <span class="grow"><span class="title">${label}</span>
      <span class="sub">السعر: <input data-retprice="${p.id}" class="ltr" inputmode="decimal" style="width:70px;border:0;border-bottom:1px solid var(--sep);background:none;color:var(--blue)" value="${draft.retPrice?.[p.id] || price}"> $</span></span>
      ${stepper(p.id, q, kind)}</div>`;
    return h`<div class="row" data-name="${search}">
      <span class="grow"><span class="title">${p.weight ? shortLabel(p) : label}</span>
      <span class="sub"><span class="num" style="${special ? 'color:var(--blue);font-weight:600' : ''}">${fmtUSD(price)}</span>${rate ? h` · <span class="num">${fmtSYP(toSYP(price, rate, rounding))}</span>` : ''}${p.unit ? ` · ${p.unit}` : ''}${p.perCarton ? ` ${p.perCarton} قطعة` : ''}${sug[p.id] ? h` · <span style="color:var(--green);font-weight:600">مقترح ${sug[p.id]}</span>` : ''}</span></span>
      ${stepper(p.id, q, kind)}</div>`;
  };
  const custLabel = draft.customerId === null ? 'عميل نقدي' : cust ? cust.name : null;
  return {
    title: 'فاتورة جديدة', tab: 'invoice', footer: true,
    topAction: hasItems || draft.customerId !== undefined ? h`<button class="top-action" data-clear>مسح</button>` : '',
    html: h`
      ${!rate ? h`<div class="group" style="margin-bottom:12px"><button class="row" data-rate2 style="color:var(--orange)"><span class="grow">⚠️ أدخل سعر الصرف لحساب الليرة</span><span class="chev"></span></button></div>` : ''}
      <div class="group"><button class="row" data-cust>
        <span class="ico" style="background:${custLabel ? '#34C759' : '#8E8E93'}">${raw(icons.people)}</span>
        <span class="grow"><span class="title" style="${custLabel ? '' : 'color:var(--blue)'}">${custLabel || 'اختر العميل'}</span>
        ${cust ? h`<span class="sub">${cust.discountPct ? `خصم ${cust.discountPct}% · ` : ''}الدَّين: ${debtText(balances(st, cust.id))}</span>` : ''}</span><span class="chev"></span></button></div>
      ${prods.length ? h`
        <p class="section-h">المواد</p>
        ${prods.length > 6 ? h`<div class="search">${raw(icons.search)}<input type="search" placeholder="بحث عن مادة" value="${filter}" data-filter></div>` : ''}
        ${many ? h`<div class="brand-tabs"><div class="segmented">${['all', ...brands].map(b => { const q = b === 'all' ? 0 : brandQty(b); return h`<button data-brandtab="${b}" class="${brandTab === b ? 'on' : ''}">${b === 'all' ? 'الكل' : b}${q ? h` <span class="num">(${q})</span>` : ''}</button>`; })}</div></div>` : ''}
        <div data-list="sale">${groups.map(g => h`<div data-block>
          ${many && brandTab === 'all' ? h`<p class="brand-h">${g.brand}</p>` : ''}
          ${g.sizes.map(sz => h`<div data-block>${sz.weight ? h`<p class="section-h">${sz.weight}</p>` : many ? h`<p class="section-h"> </p>` : ''}
            <div class="group">${sz.items.map(p => prodRow(p, 'sale'))}</div></div>`)}</div>`)}</div>
        <p class="section-h">خصم ومرتجع</p>
        <div class="group">
          <div class="field"><label>نسبة الخصم</label><input data-disc class="ltr" inputmode="decimal" value="${draft.discountPct ?? (cust?.discountPct || '')}" placeholder="0"><span class="suffix">%</span></div>
          <button class="row" data-toggle-ret><span class="grow">مرتجع (يُخصم من الفاتورة)</span><span class="val" data-retcount></span><span class="chev" style="transform:rotate(${showReturns || Object.values(draft.ret).some(q => q > 0) ? -90 : 0}deg)"></span></button>
        </div>
        ${showReturns || Object.values(draft.ret).some(q => q > 0) ? h`<p class="section-f">المادة المرتجعة تدخل السيارة كبضاعة تالفة/منتهية.</p><div class="group" data-list="ret" style="margin-top:8px">${prods.map(p => prodRow(p, 'ret'))}</div>` : ''}
        <p class="section-h">ملاحظات</p>
        <div class="group"><textarea data-note rows="2" maxlength="300" placeholder="تُطبع على الفاتورة (اختياري)">${draft.note || ''}</textarea></div>
      ` : h`<div class="empty"><div class="big">أضف المواد أولاً</div>أضف المواد التي تبيعها مع أسعارها بالدولار.</div><button class="btn" data-goprod>إضافة المواد</button>`}
      <div class="inv-footer"><div class="tot"><div class="usd" data-tusd>$0.00</div><div class="syp" data-tsyp></div></div>
        <button class="btn" data-save disabled>حفظ وطباعة</button></div>`,
    mount(main, top) {
      top.querySelector('[data-clear]')?.addEventListener('click', () => { draft = blank(); saveDraft(); render(); });
      main.querySelector('[data-rate2]')?.addEventListener('click', async () => (await import('../app.js')).editRate());
      main.querySelector('[data-goprod]')?.addEventListener('click', () => go('products'));
      main.querySelector('[data-cust]').onclick = pickCustomer;
      main.querySelectorAll('[data-brandtab]').forEach(b => b.onclick = () => { brandTab = b.dataset.brandtab; render(); });
      main.querySelector('[data-toggle-ret]')?.addEventListener('click', () => { showReturns = !showReturns; render(); });
      const disc = main.querySelector('[data-disc]');
      disc?.addEventListener('input', () => { draft.discountPct = disc.value.trim() === '' ? null : Math.min(100, Math.max(0, num(disc.value))); saveDraft(); refresh(main); });
      const note = main.querySelector('[data-note]');
      note?.addEventListener('input', () => { draft.note = note.value; saveDraft(); });
      const flt = main.querySelector('[data-filter]');
      flt?.addEventListener('input', () => { filter = flt.value.trim(); applyFilter(main); });
      applyFilter(main);
      main.addEventListener('click', e => {
        const b = e.target.closest('[data-d]'); if (!b) return;
        const s = b.closest('[data-step]');
        const map = s.dataset.step === 'ret' ? draft.ret : draft.qty;
        const v = Math.max(0, (map[s.dataset.pid] || 0) + Number(b.dataset.d));
        map[s.dataset.pid] = v; saveDraft();
        s.querySelector('.q').value = v; s.classList.toggle('active', v > 0);
        navigator.vibrate?.(8);
        refresh(main);
      });
      main.addEventListener('input', e => {
        if (e.target.matches('[data-retprice]')) { draft.retPrice ||= {}; draft.retPrice[e.target.dataset.retprice] = num(e.target.value); saveDraft(); refresh(main); return; }
        if (!e.target.matches('.q')) return;
        const s = e.target.closest('[data-step]');
        const map = s.dataset.step === 'ret' ? draft.ret : draft.qty;
        const v = Math.max(0, Math.floor(num(e.target.value)));
        map[s.dataset.pid] = v; saveDraft(); s.classList.toggle('active', v > 0); refresh(main);
      });
      main.addEventListener('focusin', e => { if (e.target.matches('.q, [data-retprice]')) e.target.select(); });
      main.querySelector('[data-save]').onclick = () => checkout();
      refresh(main);
    },
  };
}

function applyFilter(main) {
  main.querySelectorAll('[data-list=sale] [data-name]').forEach(r => { r.style.display = !filter || r.dataset.name.includes(filter) ? '' : 'none'; });
  // hide headings whose products are all filtered out (inner blocks first)
  [...main.querySelectorAll('[data-list=sale] [data-block]')].reverse().forEach(b => {
    b.style.display = [...b.querySelectorAll('[data-name]')].some(r => r.style.display !== 'none') ? '' : 'none';
  });
}
const groupOf = p => (p.brand || '').trim() || 'أخرى';

function refresh(main) {
  const st = store.get();
  const inv = buildInvoice(st);
  const u = totalsUSD(inv);
  const has = inv.lines.length || inv.returns.length;
  main.querySelector('[data-tusd]').textContent = fmtUSD(u.total);
  main.querySelector('[data-tsyp]').textContent = st.settings.rate ? fmtSYP(totalsSYP(inv, st.settings.rounding).total) : '';
  main.querySelector('[data-save]').disabled = !has || !st.settings.rate;
  const rc = main.querySelector('[data-retcount]');
  if (rc) rc.textContent = inv.returns.length ? `${inv.returns.reduce((a, l) => a + l.qty, 0)} قطعة` : '';
}

function pickCustomer() {
  const st = store.get();
  const list = st.customers.map(c => ({ c, b: balances(st, c.id) })).sort((a, b) => a.c.name.localeCompare(b.c.name, 'ar'));
  const api = sheet({
    title: 'اختر العميل',
    html: h`<div class="search">${raw(icons.search)}<input type="search" placeholder="بحث" data-q></div>
      <div class="group"><button class="row action" data-new>+ عميل جديد</button><button class="row" data-cash><span class="grow">عميل نقدي (زبون عابر)</span></button></div>
      <p class="section-h">العملاء</p>
      <div class="group">${list.map(({ c, b }) => h`<button class="row" data-id="${c.id}" data-n="${c.name} ${c.area || ''}"><span class="grow"><span class="title">${c.name}</span>${c.area ? h`<span class="sub">${c.area}</span>` : ''}</span>${balBadge(b)}</button>`)}</div>`,
    mount(a) {
      const pick = id => { startInvoiceFor(id); a.close(); render(); };
      a.el.querySelectorAll('[data-id]').forEach(b => b.onclick = () => pick(b.dataset.id));
      a.el.querySelector('[data-cash]').onclick = () => pick(null);
      a.el.querySelector('[data-new]').onclick = () => { a.close(); editCustomer(null, c => c && pick(c.id)); };
      const q = a.el.querySelector('[data-q]');
      q.oninput = () => a.el.querySelectorAll('[data-n]').forEach(r => { r.style.display = r.dataset.n.includes(q.value.trim()) ? '' : 'none'; });
    },
  });
}

function checkout() {
  const st = store.get();
  if (draft.customerId === undefined) { toast('اختر العميل أولاً', true); pickCustomer(); return; }
  const inv = buildInvoice(st);
  const u = totalsUSD(inv), sy = totalsSYP(inv, st.settings.rounding);
  const rate = inv.rate;
  const cust = st.customers.find(c => c.id === inv.customerId);
  sheet({
    title: 'الدفع', doneLabel: 'حفظ وطباعة',
    html: h`<div class="hero"><div class="cap">الإجمالي</div><div class="amt">${fmtUSD(u.total)}</div><div class="cap num" style="font-size:20px">${fmtSYP(sy.total)}</div></div>
      <div class="btn-row" style="margin-top:0"><button class="btn secondary" data-full="usd">دفع كامل $</button><button class="btn secondary" data-full="syp">دفع كامل ل.س</button>${cust ? h`<button class="btn secondary" data-full="none">آجل</button>` : ''}</div>
      <p class="section-h">المبلغ المدفوع</p>
      <div class="group">
        <div class="field"><label>دولار</label><input data-usd class="ltr" inputmode="decimal" placeholder="0.00"><span class="suffix">$</span></div>
        <div class="field"><label>ليرة سورية</label><input data-syp class="ltr" inputmode="decimal" placeholder="0"><span class="suffix">ل.س</span></div>
      </div>
      <div class="group" style="margin-top:16px"><div class="row"><span class="grow">الباقي (يُضاف للدَّين)</span><span class="badge num" data-left></span></div></div>
      ${cust ? '' : h`<p class="section-f">العميل النقدي يجب أن يدفع كامل المبلغ.</p>`}`,
    mount(a) {
      const iu = a.el.querySelector('[data-usd]'), is = a.el.querySelector('[data-syp]');
      const upd = () => {
        const f = finalizePayment({ ...inv, paidUSD: num(iu.value), paidSYP: num(is.value) });
        const left = usd2(u.total - totalsUSD(f).paid);
        const el = a.el.querySelector('[data-left]');
        el.textContent = left > 0.005 ? `${fmtUSD(left)} · ${fmtSYP(totalsSYP(f).left)}` : left < -0.005 ? (cust ? `زيادة ${fmtUSD(-left)} لصالحه` : `الباقي للزبون ${fmtUSD(-left)}`) : 'مدفوعة بالكامل ✓';
        el.className = 'badge num ' + (left > 0.005 ? 'debt' : 'credit');
      };
      a.el.querySelectorAll('[data-full]').forEach(b => b.onclick = () => {
        iu.value = b.dataset.full === 'usd' ? u.total : ''; is.value = b.dataset.full === 'syp' ? sy.total : ''; upd();
      });
      iu.oninput = is.oninput = upd; upd();
    },
    done(a) {
      inv.paidUSD = usd2(num(a.el.querySelector('[data-usd]').value));
      inv.paidSYP = num(a.el.querySelector('[data-syp]').value);
      Object.assign(inv, finalizePayment(inv, st.settings.rounding));
      const err = validateInvoice(inv);
      if (err) { toast(err, true); return false; }
      let saved;
      store.set(s => { const r = addInvoice(s, inv); saved = r.invoice; return r.state; }, { render: false });
      draft = blank(); saveDraft(); filter = ''; showReturns = false;
      toast(`تم حفظ الفاتورة #${saved.no}`);
      go('inv/' + saved.id);
      printOrShare({ invoice: saved }); // still inside the tap, so the browser allows the printer prompt
    },
  });
}

export function register() { route('invoice', invoiceView); }
