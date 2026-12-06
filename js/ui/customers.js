import { h, raw, route, store, toast, sheet, num, icons, go, fmtDate, nowISO, render } from '../app.js';
import { upsert, addPayment, voidPayment } from '../core/state.js';
import { fmtUSD, fmtSYP, usd2, toSYP } from '../core/money.js';
import { balanceUSD, statement, debtors } from '../core/ledger.js';
import { printOrShare } from './print-flow.js';

export const balBadge = b => b > 0.005 ? h`<span class="badge debt num">${fmtUSD(b)}</span>`
  : b < -0.005 ? h`<span class="badge credit num">${fmtUSD(-b)} له</span>` : h`<span class="badge zero">لا دَين</span>`;

let seg = 'all', q = '';

function customers() {
  const s = store.get();
  const list = seg === 'debt' ? debtors(s) : s.customers.map(c => ({ customer: c, balance: balanceUSD(s, c.id) }))
    .sort((a, b) => a.customer.name.localeCompare(b.customer.name, 'ar'));
  const shown = list.filter(x => !q || x.customer.name.includes(q) || (x.customer.area || '').includes(q) || (x.customer.phone || '').includes(q));
  const totalDebt = usd2(debtors(s).reduce((a, d) => a + d.balance, 0));
  return {
    title: 'العملاء',
    topAction: h`<button class="top-action" data-add>إضافة</button>`,
    html: h`<div class="search">${raw(icons.search)}<input type="search" placeholder="بحث بالاسم أو المنطقة" value="${q}" data-q></div>
      <div class="segmented"><button class="${seg === 'all' ? 'on' : ''}" data-seg="all">الكل</button><button class="${seg === 'debt' ? 'on' : ''}" data-seg="debt">المدينون</button></div>
      ${seg === 'debt' ? h`<div class="hero"><div class="amt" style="color:var(--red)">${fmtUSD(totalDebt)}</div><div class="cap">مجموع الديون على ${debtors(s).length} عميل</div></div>` : ''}
      ${shown.length ? h`<div class="group">${shown.map(({ customer: c, balance }) => h`
        <a class="row" href="#/customer/${c.id}"><span class="grow"><span class="title">${c.name}</span>${c.area || c.discountPct ? h`<span class="sub">${[c.area, c.discountPct ? `خصم ${c.discountPct}%` : ''].filter(Boolean).join(' · ')}</span>` : ''}</span>${balBadge(balance)}<span class="chev"></span></a>`)}</div>`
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
  c = c || { name: '', phone: '', area: '', discountPct: 0, openingUSD: 0, special: {} };
  const prods = s.products.filter(p => p.active !== false);
  sheet({
    title: isNew ? 'عميل جديد' : 'تعديل العميل', doneLabel: 'حفظ',
    html: h`<p class="section-h">المعلومات</p><div class="group">
        <div class="field"><label>الاسم</label><input data-f="name" value="${c.name}" placeholder="اسم المحل أو العميل"></div>
        <div class="field"><label>الجوال</label><input data-f="phone" type="tel" class="ltr" value="${c.phone}" placeholder="09xx xxx xxx"></div>
        <div class="field"><label>المنطقة</label><input data-f="area" value="${c.area}" placeholder="الحي أو العنوان"></div>
      </div>
      <p class="section-h">الحساب</p><div class="group">
        <div class="field"><label>نسبة الخصم</label><input data-f="discountPct" class="ltr" inputmode="decimal" value="${c.discountPct || ''}" placeholder="0"><span class="suffix">%</span></div>
        <div class="field"><label>دَين سابق</label><input data-f="openingUSD" class="ltr" inputmode="decimal" value="${c.openingUSD || ''}" placeholder="0.00"><span class="suffix">$</span></div>
      </div>
      <p class="section-f">الدَّين السابق: ما عليه في دفترك القديم قبل استخدام التطبيق.</p>
      ${prods.length ? h`<p class="section-h">أسعار خاصة لهذا العميل</p><div class="group">${prods.map(p => h`
        <div class="field"><label style="width:auto;flex:1">${p.name} <span class="sub" style="display:inline;color:var(--text2)">(${fmtUSD(p.priceUSD)})</span></label>
        <input data-sp="${p.id}" class="ltr" style="flex:none;width:90px" inputmode="decimal" value="${c.special?.[p.id] || ''}" placeholder="—"><span class="suffix">$</span></div>`)}</div>
        <p class="section-f">اترك الخانة فارغة ليُستعمل السعر العام.</p>` : ''}`,
    mount: a => isNew && setTimeout(() => a.el.querySelector('input').focus(), 350),
    done(a) {
      const g = k => a.el.querySelector(`[data-f=${k}]`).value.trim();
      const name = g('name');
      if (!name) { toast('اكتب اسم العميل', true); return false; }
      const special = {};
      a.el.querySelectorAll('[data-sp]').forEach(i => { const v = num(i.value); if (v > 0) special[i.dataset.sp] = v; });
      const item = { ...c, name, phone: g('phone'), area: g('area'), discountPct: Math.min(100, Math.max(0, num(g('discountPct')))), openingUSD: usd2(num(g('openingUSD'))), special };
      let saved;
      store.set(st => { const ns = upsert(st, 'customers', item); saved = ns.customers.find(x => x.name === name && (x.id === c.id || !c.id)) || ns.customers.at(-1); return ns; });
      toast(isNew ? 'تمت إضافة العميل' : 'تم الحفظ');
      onSaved?.(saved);
    },
  });
}

export function paymentSheet(customer) {
  const s = store.get();
  const rate = s.settings.rate;
  if (!rate) { toast('أدخل سعر الصرف أولاً', true); return; }
  const bal = balanceUSD(s, customer.id);
  sheet({
    title: 'تسجيل دفعة', doneLabel: 'حفظ',
    html: h`<div class="hero"><div class="cap">الدَّين الحالي على ${customer.name}</div><div class="amt">${fmtUSD(bal)}</div><div class="cap num">${fmtSYP(toSYP(bal, rate, s.settings.rounding))}</div></div>
      <div class="group">
        <div class="field"><label>دولار</label><input data-usd class="ltr" inputmode="decimal" placeholder="0.00"><span class="suffix">$</span></div>
        <div class="field"><label>ليرة سورية</label><input data-syp class="ltr" inputmode="decimal" placeholder="0"><span class="suffix">ل.س</span></div>
        <div class="field"><label>ملاحظة</label><input data-note placeholder="اختياري"></div>
      </div>
      <p class="section-f" data-left></p>
      <div class="group" style="margin-top:20px"><label class="row"><span class="grow">طباعة إيصال</span><input type="checkbox" data-print checked style="width:22px;height:22px"></label></div>`,
    mount(a) {
      const upd = () => {
        const paid = num(a.el.querySelector('[data-usd]').value) + num(a.el.querySelector('[data-syp]').value) / rate;
        const left = usd2(bal - paid);
        a.el.querySelector('[data-left]').textContent = paid ? `الدَّين بعد الدفعة: ${fmtUSD(left)}` : '';
      };
      a.el.querySelectorAll('input').forEach(i => i.addEventListener('input', upd));
      setTimeout(() => a.el.querySelector('[data-usd]').focus(), 350);
    },
    async done(a) {
      const usd = usd2(num(a.el.querySelector('[data-usd]').value)), syp = num(a.el.querySelector('[data-syp]').value);
      if (usd <= 0 && syp <= 0) { toast('أدخل مبلغ الدفعة', true); return false; }
      const p = { date: nowISO(), customerId: customer.id, usd, syp, rate, note: a.el.querySelector('[data-note]').value.trim() };
      let saved;
      store.set(st => { const ns = addPayment(st, p); saved = ns.payments.at(-1); return ns; });
      toast('تم تسجيل الدفعة');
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
      a.el.querySelector('[data-void]').onclick = () => { store.set(s => voidPayment(s, p.id, a.el.querySelector('[data-r]').value.trim())); a.close(); toast('تم إلغاء الدفعة'); };
    },
  });
}

function customer(id) {
  const s = store.get();
  const c = s.customers.find(x => x.id === id);
  if (!c) return { title: 'غير موجود', back: 'customers', tab: 'customers', html: '' };
  const rows = statement(s, id).reverse();
  const bal = balanceUSD(s, id);
  const r = s.settings.rate;
  const label = row => row.kind === 'opening' ? 'دَين سابق' : row.kind === 'invoice' ? `فاتورة #${row.ref.no}` : 'دفعة' + (row.ref.note ? ` · ${row.ref.note}` : '');
  return {
    title: c.name, back: 'customers', backLabel: 'العملاء', tab: 'customers',
    topAction: h`<button class="top-action" data-edit>تعديل</button>`,
    html: h`<div class="hero"><div class="cap">${bal > 0.005 ? 'الدَّين الحالي' : bal < -0.005 ? 'رصيد لصالح العميل' : 'الحساب'}</div>
        <div class="amt" style="color:${bal > 0.005 ? 'var(--red)' : bal < -0.005 ? 'var(--green)' : 'inherit'}">${fmtUSD(Math.abs(bal))}</div>
        ${r ? h`<div class="cap num">${fmtSYP(toSYP(Math.abs(bal), r, s.settings.rounding))}</div>` : ''}
        ${[c.phone, c.area, c.discountPct ? `خصم ${c.discountPct}%` : ''].filter(Boolean).length ? h`<div class="cap" style="margin-top:6px">${[c.phone, c.area, c.discountPct ? `خصم ${c.discountPct}%` : ''].filter(Boolean).join(' · ')}</div>` : ''}
      </div>
      <div class="btn-row"><button class="btn" data-new>فاتورة جديدة</button><button class="btn secondary" data-pay>تسجيل دفعة</button></div>
      <p class="section-h">كشف الحساب</p>
      ${rows.length ? h`<div class="group">${rows.map(row => h`
        <${row.kind === 'invoice' ? 'a' : row.kind === 'payment' ? 'button' : 'div'} class="row" ${row.kind === 'invoice' ? raw(`href="#/inv/${row.ref.id}"`) : row.kind === 'payment' ? raw(`data-payid="${row.ref.id}"`) : ''}>
          <span class="grow"><span class="title">${label(row)}</span><span class="sub">${fmtDate(row.date) || '—'}</span></span>
          <span style="text-align:end">
            ${row.debit ? h`<span class="badge debt num" style="display:block">+${fmtUSD(row.debit)}</span>` : ''}
            ${row.credit ? h`<span class="badge credit num" style="display:block">−${fmtUSD(row.credit)}</span>` : ''}
            <span class="sub">الرصيد <span class="num">${fmtUSD(row.balance)}</span></span></span>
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
