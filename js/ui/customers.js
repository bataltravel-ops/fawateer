import { h, raw, route, store, toast, sheet, num, icons, go, fmtDate, nowISO, render } from '../app.js';
import { productLabel, sortProducts } from '../core/brands.js';
import { upsert, addPayment, voidPayment } from '../core/state.js';
import { fmtUSD, fmtSYP, usd2, toSYP } from '../core/money.js';
import { balances, statement, debtors, owes, paymentSplit, splitText } from '../core/ledger.js';
import { printOrShare } from './print-flow.js';
import { customerAnalysis } from '../core/analysis.js';

// b = {usd, syp}
export const balBadge = b => owes(b)
  ? h`<span style="text-align:end">${b.usd > 0.005 ? h`<span class="badge debt num" style="display:block">${fmtUSD(b.usd)}</span>` : ''}${b.syp > 0.5 ? h`<span class="badge debt num" style="display:block">${fmtSYP(b.syp)}</span>` : ''}</span>`
  : b.usd < -0.005 ? h`<span class="badge credit num">${fmtUSD(-b.usd)} له</span>` : h`<span class="badge zero">لا دَين</span>`;
// both debts as text, e.g. "$12.00 + 150,000 ل.س"
export const debtText = b => [b.usd > 0.005 ? fmtUSD(b.usd) : '', b.syp > 0.5 ? fmtSYP(b.syp) : ''].filter(Boolean).join(' + ') || (b.usd < -0.005 ? `${fmtUSD(-b.usd)} لصالحه` : 'لا دَين');

let seg = 'all', q = '';

function customers() {
  const s = store.get();
  const list = seg === 'debt' ? debtors(s) : s.customers.map(c => ({ customer: c, ...balances(s, c.id) }))
    .sort((a, b) => a.customer.name.localeCompare(b.customer.name, 'ar'));
  const shown = list.filter(x => !q || x.customer.name.includes(q) || (x.customer.area || '').includes(q) || (x.customer.phone || '').includes(q));
  const totalDebt = usd2(debtors(s).reduce((a, d) => a + Math.max(0, d.usd), 0));
  const totalSYP = debtors(s).reduce((a, d) => a + d.syp, 0);
  return {
    title: 'العملاء',
    topAction: h`<button class="top-action" data-add>إضافة</button>`,
    html: h`<div class="search">${raw(icons.search)}<input type="search" placeholder="بحث بالاسم أو المنطقة" value="${q}" data-q></div>
      <div class="segmented"><button class="${seg === 'all' ? 'on' : ''}" data-seg="all">الكل</button><button class="${seg === 'debt' ? 'on' : ''}" data-seg="debt">المدينون</button></div>
      ${seg === 'debt' ? h`<div class="hero"><div class="amt" style="color:var(--red)">${fmtUSD(totalDebt)}</div>${totalSYP ? h`<div class="amt" style="color:var(--red);font-size:28px">${fmtSYP(totalSYP)}</div>` : ''}<div class="cap">مجموع الديون على ${debtors(s).length} عميل</div></div>` : ''}
      ${shown.length ? h`<div class="group">${shown.map(({ customer: c, usd, syp }) => h`
        <a class="row" href="#/customer/${c.id}"><span class="grow"><span class="title">${c.name}</span>${c.area || c.discountPct ? h`<span class="sub">${[c.area, c.discountPct ? `خصم ${c.discountPct}%` : ''].filter(Boolean).join(' · ')}</span>` : ''}</span>${balBadge({ usd, syp })}<span class="chev"></span></a>`)}</div>`
        : h`<div class="empty"><div class="big">${s.customers.length ? 'لا نتائج' : 'لا يوجد عملاء بعد'}</div>${s.customers.length ? '' : 'أضف عملاءك لتتابع ديونهم وفواتيرهم.'}</div>`}`,
    mount(main, top) {
      top.querySelector('[data-add]').onclick = () => editCustomer();
      main.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => { seg = b.dataset.seg; render(); });
      const inp = main.querySelector('[data-q]');
      inp.oninput = () => { q = inp.value.trim(); const pos = inp.selectionStart; render(); const n = document.querySelector('[data-q]'); n.focus(); n.setSelectionRange(pos, pos); };
    },
  };
}

export function editCustomer(c = null, onSaved) {
  const isNew = !c;
  const s = store.get();
  c = c || { name: '', phone: '', area: '', discountPct: 0, openingUSD: 0, openingSYP: 0, special: {} };
  const prods = sortProducts(s.products.filter(p => p.active !== false));
  sheet({
    title: isNew ? 'عميل جديد' : 'تعديل العميل', doneLabel: 'حفظ',
    html: h`<p class="section-h">المعلومات</p><div class="group">
        <div class="field"><label>الاسم</label><input data-f="name" value="${c.name}" placeholder="اسم المحل أو العميل"></div>
        <div class="field"><label>الجوال</label><input data-f="phone" type="tel" class="ltr" value="${c.phone}" placeholder="09xx xxx xxx"></div>
        <div class="field"><label>المنطقة</label><input data-f="area" value="${c.area}" placeholder="الحي أو العنوان"></div>
      </div>
      <p class="section-h">الحساب</p><div class="group">
        <div class="field"><label>نسبة الخصم</label><input data-f="discountPct" class="ltr" inputmode="decimal" value="${c.discountPct || ''}" placeholder="0"><span class="suffix">%</span></div>
        <div class="field"><label>دَين سابق بالدولار</label><input data-f="openingUSD" class="ltr" inputmode="decimal" value="${c.openingUSD || ''}" placeholder="0.00"><span class="suffix">$</span></div>
        <div class="field"><label>دَين سابق بالليرة</label><input data-f="openingSYP" class="ltr" inputmode="decimal" value="${c.openingSYP || ''}" placeholder="0"><span class="suffix">ل.س</span></div>
      </div>
      <p class="section-f">الدَّين السابق: ما عليه في دفترك القديم. دَين الليرة يبقى بالليرة ولا يتأثر بسعر الصرف.</p>
      ${prods.length ? h`<p class="section-h">أسعار خاصة لهذا العميل</p><div class="group">${prods.map(p => h`
        <div class="field"><label style="width:auto;flex:1">${p.brand ? p.brand + ' · ' : ''}${productLabel(p)} <span class="sub" style="display:inline;color:var(--text2)">(${fmtUSD(p.priceUSD)})</span></label>
        <input data-sp="${p.id}" class="ltr" style="flex:none;width:90px" inputmode="decimal" value="${c.special?.[p.id] || ''}" placeholder="—"><span class="suffix">$</span></div>`)}</div>
        <p class="section-f">اترك الخانة فارغة ليُستعمل السعر العام.</p>` : ''}`,
    mount: a => isNew && setTimeout(() => a.el.querySelector('input').focus(), 350),
    done(a) {
      const g = k => a.el.querySelector(`[data-f=${k}]`).value.trim();
      const name = g('name');
      if (!name) { toast('اكتب اسم العميل', true); return false; }
      const special = {};
      a.el.querySelectorAll('[data-sp]').forEach(i => { const v = num(i.value); if (v > 0) special[i.dataset.sp] = v; });
      const item = { ...c, name, phone: g('phone'), area: g('area'), discountPct: Math.min(100, Math.max(0, num(g('discountPct')))), openingUSD: usd2(num(g('openingUSD'))), openingSYP: Math.round(num(g('openingSYP'))), special };
      let saved;
      store.set(st => { const ns = upsert(st, 'customers', item); saved = ns.customers.find(x => x.name === name && (x.id === c.id || !c.id)) || ns.customers.at(-1); return ns; }, { undo: isNew ? 'تمت إضافة العميل' : 'تم الحفظ' });
      onSaved?.(saved);
    },
  });
}

export function paymentSheet(customer) {
  const s = store.get();
  const rate = s.settings.rate;
  if (!rate) { toast('أدخل سعر الصرف أولاً', true); return; }
  const bal = balances(s, customer.id);
  sheet({
    title: 'تسجيل دفعة', doneLabel: 'حفظ',
    html: h`<div class="hero"><div class="cap">الدَّين الحالي على ${customer.name}</div><div class="amt" style="font-size:30px">${debtText(bal)}</div></div>
      <div class="group">
        <div class="field"><label>دولار</label><input data-usd class="ltr" inputmode="decimal" placeholder="0.00"><span class="suffix">$</span></div>
        <div class="field"><label>ليرة سورية</label><input data-syp class="ltr" inputmode="decimal" placeholder="0"><span class="suffix">ل.س</span></div>
        <div class="field"><label>ملاحظة</label><input data-note placeholder="اختياري"></div>
      </div>
      <p class="section-f" data-left></p>
      <div class="group" style="margin-top:20px"><label class="row"><span class="grow">طباعة إيصال</span><input type="checkbox" data-print checked style="width:22px;height:22px"></label></div>`,
    mount(a) {
      const upd = () => {
        const usd = num(a.el.querySelector('[data-usd]').value), syp = num(a.el.querySelector('[data-syp]').value);
        const after = balances(addPayment(store.get(), { date: '9999', customerId: customer.id, usd, syp, rate }), customer.id);
        const split = paymentSplit(bal, { usd, syp, rate }).map(splitText);
        a.el.querySelector('[data-left]').innerHTML = usd || syp ? [...split, `الدَّين بعد الدفعة: ${debtText(after)}`].map(t => h`<div>${t}</div>`).join('') : '';
      };
      a.el.querySelectorAll('input').forEach(i => i.addEventListener('input', upd));
      setTimeout(() => a.el.querySelector('[data-usd]').focus(), 350);
    },
    async done(a) {
      const usd = usd2(num(a.el.querySelector('[data-usd]').value)), syp = num(a.el.querySelector('[data-syp]').value);
      if (usd <= 0 && syp <= 0) { toast('أدخل مبلغ الدفعة', true); return false; }
      const p = { date: nowISO(), customerId: customer.id, usd, syp, rate, note: a.el.querySelector('[data-note]').value.trim() };
      let saved;
      store.set(st => { const ns = addPayment(st, p); saved = ns.payments.at(-1); return ns; }, { undo: 'تم تسجيل الدفعة' });
      if (a.el.querySelector('[data-print]').checked) printOrShare({ payment: saved });
    },
  });
}

function paymentActions(p) {
  sheet({
    title: 'دفعة ' + fmtDate(p.date), cancelLabel: 'إغلاق',
    html: h`<div class="hero"><div class="amt">${fmtUSD(usd2(p.usd + p.syp / p.rate))}</div><div class="cap num">${[p.usd ? fmtUSD(p.usd) : '', p.syp ? fmtSYP(p.syp) : ''].filter(Boolean).join(' + ')}</div></div>
      <div class="group"><button class="row action" data-reprint>طباعة الإيصال مرة أخرى</button></div>
      <p class="section-h">إلغاء الدفعة (إذا كانت خاطئة)</p>
      <div class="group"><div class="field"><input data-r placeholder="سبب الإلغاء"></div><button class="row danger" data-void>إلغاء الدفعة</button></div>`,
    mount(a) {
      a.el.querySelector('[data-reprint]').onclick = () => { a.close(); printOrShare({ payment: p }); };
      a.el.querySelector('[data-void]').onclick = () => { store.set(s => voidPayment(s, p.id, a.el.querySelector('[data-r]').value.trim()), { undo: 'تم إلغاء الدفعة' }); a.close(); };
    },
  });
}

function customer(id) {
  const s = store.get();
  const c = s.customers.find(x => x.id === id);
  if (!c) return { title: 'غير موجود', back: 'customers', tab: 'customers', html: '' };
  const rows = statement(s, id).reverse();
  const bal = balances(s, id);
  const an = customerAnalysis(s, id).summary;
  const label = row => row.kind === 'opening' ? 'دَين سابق' : row.kind === 'invoice' ? `فاتورة #${row.ref.no}` : 'دفعة' + (row.ref.note ? ` · ${row.ref.note}` : '');
  return {
    title: c.name, back: 'customers', backLabel: 'العملاء', tab: 'customers',
    topAction: h`<button class="top-action" data-edit>تعديل</button>`,
    html: h`<div class="hero"><div class="cap">${owes(bal) ? 'الدَّين الحالي' : bal.usd < -0.005 ? 'رصيد لصالح العميل' : 'الحساب'}</div>
        ${owes(bal) ? h`${bal.usd > 0.005 ? h`<div class="amt" style="color:var(--red)">${fmtUSD(bal.usd)}</div>` : ''}${bal.syp > 0.5 ? h`<div class="amt" style="color:var(--red);font-size:${bal.usd > 0.005 ? 28 : 40}px">${fmtSYP(bal.syp)}</div>` : ''}`
          : h`<div class="amt" style="color:${bal.usd < -0.005 ? 'var(--green)' : 'inherit'}">${fmtUSD(Math.abs(bal.usd))}</div>`}
        ${[c.phone, c.area, c.discountPct ? `خصم ${c.discountPct}%` : ''].filter(Boolean).length ? h`<div class="cap" style="margin-top:6px">${[c.phone, c.area, c.discountPct ? `خصم ${c.discountPct}%` : ''].filter(Boolean).join(' · ')}</div>` : ''}
      </div>
      <div class="btn-row"><button class="btn" data-new>فاتورة جديدة</button><button class="btn secondary" data-pay>تسجيل دفعة</button></div>
      ${an.visits ? h`<div class="group"><a class="row" href="#/cust-an/${c.id}"><span class="grow"><span class="title">تحليل المبيعات والمرتجع</span>
        <span class="sub">${an.visits} زيارة${an.enough ? ` · المرتجع ${Math.round(an.rate * 100)}%` : ''} · كمية مقترحة لكل مادة</span></span>
        ${an.enough && an.rate >= 0.2 ? h`<span class="pill red">مرتجع عالٍ</span>` : an.enough && an.rate >= 0.05 ? h`<span class="pill orange">انتبه</span>` : ''}<span class="chev"></span></a></div>` : ''}
      <p class="section-h">كشف الحساب</p>
      ${rows.length ? h`<div class="group">${rows.map(row => h`
        <${row.kind === 'invoice' ? 'a' : row.kind === 'payment' ? 'button' : 'div'} class="row" ${row.kind === 'invoice' ? raw(`href="#/inv/${row.ref.id}"`) : row.kind === 'payment' ? raw(`data-payid="${row.ref.id}"`) : ''}>
          <span class="grow"><span class="title">${label(row)}</span><span class="sub">${fmtDate(row.date) || '—'}</span></span>
          <span style="text-align:end">
            ${row.debit ? h`<span class="badge debt num" style="display:block">+${fmtUSD(row.debit)}</span>` : ''}
            ${row.debitSYP ? h`<span class="badge debt num" style="display:block">+${fmtSYP(row.debitSYP)}</span>` : ''}
            ${row.credit ? h`<span class="badge credit num" style="display:block">−${fmtUSD(row.credit)}</span>` : ''}
            ${row.creditSYP ? h`<span class="badge credit num" style="display:block">−${fmtSYP(row.creditSYP)}</span>` : ''}
            <span class="sub">الرصيد <span class="num">${debtText({ usd: row.balance, syp: row.balanceSYP })}</span></span></span>
        </${row.kind === 'invoice' ? 'a' : row.kind === 'payment' ? 'button' : 'div'}>`)}</div>` : h`<div class="empty">لا توجد حركات بعد</div>`}`,
    mount(main, top) {
      top.querySelector('[data-edit]').onclick = () => editCustomer(c);
      main.querySelector('[data-pay]').onclick = () => paymentSheet(c);
      main.querySelectorAll('[data-payid]').forEach(b => b.onclick = () => paymentActions(store.get().payments.find(p => p.id === b.dataset.payid)));
      main.querySelector('[data-new]').onclick = async () => { const m = await import('./invoice.js'); m.startInvoiceFor(c.id); };
    },
  };
}

export function register() {
  route('customers', customers);
  route('customer', customer);
}
