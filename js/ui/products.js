import { h, raw, route, store, toast, sheet, num, icons, confirmSheet } from '../app.js';
import { upsert } from '../core/state.js';
import { fmtUSD, fmtSYP, toSYP } from '../core/money.js';

export function editProduct(p = null) {
  const isNew = !p;
  p = p || { name: '', unit: '', priceUSD: '', active: true };
  sheet({
    title: isNew ? 'مادة جديدة' : 'تعديل مادة', doneLabel: 'حفظ',
    html: h`<p class="section-h"> </p><div class="group">
        <div class="field"><label>الاسم</label><input data-f="name" value="${p.name}" placeholder="مثال: سكر 1 كغ"></div>
        <div class="field"><label>الوحدة</label><input data-f="unit" value="${p.unit}" placeholder="كرتونة، كيس، قطعة…"></div>
        <div class="field"><label>السعر</label><input data-f="priceUSD" class="ltr" inputmode="decimal" value="${p.priceUSD}" placeholder="0.00"><span class="suffix">$</span></div>
      </div>
      <p class="section-f" data-syp></p>
      ${isNew ? '' : h`<div class="group" style="margin-top:24px"><button class="row ${p.active === false ? 'action' : 'danger'}" data-toggle>${p.active === false ? 'إعادة تفعيل المادة' : 'إيقاف المادة (إخفاؤها من الفاتورة)'}</button></div>`}`,
    mount(a) {
      const syp = a.el.querySelector('[data-syp]');
      const price = a.el.querySelector('[data-f=priceUSD]');
      const upd = () => { const s = store.get().settings; syp.textContent = s.rate ? `بالليرة: ${fmtSYP(toSYP(num(price.value), s.rate, s.rounding))}` : ''; };
      price.addEventListener('input', upd); upd();
      if (isNew) setTimeout(() => a.el.querySelector('input').focus(), 350);
      a.el.querySelector('[data-toggle]')?.addEventListener('click', () => {
        store.set(s => upsert(s, 'products', { ...p, active: p.active === false }), { undo: p.active === false ? 'تم تفعيل المادة' : 'تم إيقاف المادة' });
        a.close();
      });
    },
    done(a) {
      const g = k => a.el.querySelector(`[data-f=${k}]`).value.trim();
      const name = g('name'), priceUSD = num(g('priceUSD'));
      if (!name) { toast('اكتب اسم المادة', true); return false; }
      if (priceUSD <= 0) { toast('أدخل السعر بالدولار', true); return false; }
      store.set(s => upsert(s, 'products', { ...p, name, unit: g('unit'), priceUSD }), { undo: isNew ? 'تمت إضافة المادة' : 'تم الحفظ' });
    },
  });
}

function products() {
  const s = store.get();
  const list = [...s.products].sort((a, b) => (b.active !== false) - (a.active !== false) || a.name.localeCompare(b.name, 'ar'));
  return {
    title: 'المواد', back: 'more', backLabel: 'المزيد', tab: 'more',
    topAction: h`<button class="top-action" data-add style="margin-inline-start:auto">إضافة</button>`,
    html: list.length ? h`<div class="group">${list.map(p => h`
        <button class="row ${p.active === false ? 'voided' : ''}" data-id="${p.id}">
          <span class="grow"><span class="title">${p.name}</span><span class="sub">${p.unit || '—'}</span></span>
          <span style="text-align:end"><span class="badge num">${fmtUSD(p.priceUSD)}</span>${s.settings.rate ? h`<span class="sub num">${fmtSYP(toSYP(p.priceUSD, s.settings.rate, s.settings.rounding))}</span>` : ''}</span>
        </button>`)}</div>`
      : h`<div class="empty"><div class="big">لا توجد مواد بعد</div>أضف المواد التي تبيعها مع سعرها بالدولار.</div><button class="btn" data-add2>إضافة مادة</button>`,
    mount(main, top) {
      top.querySelector('[data-add]').onclick = () => editProduct();
      main.querySelector('[data-add2]')?.addEventListener('click', () => editProduct());
      main.querySelectorAll('[data-id]').forEach(b => b.onclick = () => editProduct(s.products.find(p => p.id === b.dataset.id)));
    },
  };
}

export function register() { route('products', products); }
