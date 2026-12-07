import { h, raw, route, store, toast, sheet, num, icons } from '../app.js';
import { upsert } from '../core/state.js';
import { fmtUSD, fmtSYP, toSYP } from '../core/money.js';
import { brandList, groupProducts, shortLabel, productLabel, OTHER } from '../core/brands.js';

const NEW = '__new__';
let last = null; // the last new product, so the next one starts with the same brand, name, size and price

const isCarton = u => /كرتون/.test(u || '');

export function editProduct(p = null) {
  const isNew = !p;
  const st = store.get();
  p = p || (last ? { ...last, id: undefined, flavor: '', active: true } : { brand: '', name: '', weight: '', flavor: '', unit: '', perCarton: '', priceUSD: '', active: true });
  delete p.u;
  const brands = brandList(st.products).filter(b => b !== OTHER);
  if (p.brand && !brands.includes(p.brand)) brands.push(p.brand);
  sheet({
    title: isNew ? 'مادة جديدة' : 'تعديل مادة', doneLabel: 'حفظ',
    html: h`<p class="section-h">الماركة</p><div class="group">
        <div class="field"><label>الماركة</label><select data-brand>
          <option value="">بدون ماركة</option>
          ${brands.map(b => h`<option value="${b}" ${b === p.brand ? 'selected' : ''}>${b}</option>`)}
          <option value="${NEW}">➕ ماركة جديدة…</option></select></div>
        <div class="field" data-newbrand hidden><label>اسم الماركة</label><input data-f="newBrand" placeholder="مثال: قرقش"></div>
      </div>
      <p class="section-h">المادة</p><div class="group">
        <div class="field"><label>الاسم</label><input data-f="name" value="${p.name}" placeholder="مثال: شيبس، صمون"></div>
        <div class="field"><label>الوزن</label><input data-f="weight" value="${p.weight || ''}" placeholder="مثال: 55 غ (اختياري)"></div>
        <div class="field"><label>النكهة</label><input data-f="flavor" value="${p.flavor || ''}" placeholder="مثال: جبنة (اختياري)"></div>
      </div>
      <p class="section-h">البيع</p>
      <div class="segmented" data-units>${['قطعة', 'كرتونة'].map(u => h`<button type="button" data-u="${u}" class="${p.unit === u ? 'on' : ''}">${u}</button>`)}</div>
      <div class="group">
        <div class="field"><label>الوحدة</label><input data-f="unit" value="${p.unit}" placeholder="كرتونة، قطعة، كيس…"></div>
        <div class="field" data-percarton><label>قطع الكرتونة</label><input data-f="perCarton" class="ltr" inputmode="numeric" value="${p.perCarton || ''}" placeholder="مثال: 24"></div>
        <div class="field"><label data-pricelabel>السعر</label><input data-f="priceUSD" class="ltr" inputmode="decimal" value="${p.priceUSD}" placeholder="0.00"><span class="suffix">$</span></div>
      </div>
      <p class="section-f" data-syp></p>
      ${isNew ? '' : h`<div class="group" style="margin-top:24px"><button class="row ${p.active === false ? 'action' : 'danger'}" data-toggle>${p.active === false ? 'إعادة تفعيل المادة' : 'إيقاف المادة (إخفاؤها من الفاتورة)'}</button></div>`}`,
    mount(a) {
      const $ = s => a.el.querySelector(s);
      const syp = $('[data-syp]'), price = $('[data-f=priceUSD]'), unit = $('[data-f=unit]'), per = $('[data-f=perCarton]');
      const upd = () => {
        const s = store.get().settings, u = unit.value.trim(), carton = isCarton(u);
        $('[data-percarton]').hidden = !carton;
        $('[data-pricelabel]').textContent = carton ? 'سعر الكرتونة' : u ? `سعر ال${u.replace(/^ال/, '')}` : 'السعر';
        a.el.querySelectorAll('[data-u]').forEach(b => b.classList.toggle('on', b.dataset.u === u));
        const n = num(per.value), pr = num(price.value);
        syp.textContent = [s.rate ? `بالليرة: ${fmtSYP(toSYP(pr, s.rate, s.rounding))}` : '', carton && n > 0 && pr > 0 ? `سعر القطعة: ${fmtUSD(pr / n)}` : ''].filter(Boolean).join(' · ');
      };
      [price, unit, per].forEach(i => i.addEventListener('input', upd)); upd();
      a.el.querySelectorAll('[data-u]').forEach(b => b.onclick = () => { unit.value = b.dataset.u; upd(); });
      const sel = $('[data-brand]');
      sel.onchange = () => { $('[data-newbrand]').hidden = sel.value !== NEW; if (sel.value === NEW) $('[data-f=newBrand]').focus(); };
      if (isNew) setTimeout(() => (last ? $('[data-f=flavor]') : sel.value ? $('[data-f=name]') : $('[data-f=name]')).focus(), 350);
      $('[data-toggle]')?.addEventListener('click', () => {
        store.set(s => upsert(s, 'products', { ...p, active: p.active === false }), { undo: p.active === false ? 'تم تفعيل المادة' : 'تم إيقاف المادة' });
        a.close();
      });
    },
    done(a) {
      const g = k => a.el.querySelector(`[data-f=${k}]`).value.trim();
      const sel = a.el.querySelector('[data-brand]').value;
      const brand = sel === NEW ? g('newBrand') : sel;
      if (sel === NEW && !brand) { toast('اكتب اسم الماركة', true); return false; }
      const name = g('name'), priceUSD = num(g('priceUSD')), unit = g('unit');
      if (!name) { toast('اكتب اسم المادة', true); return false; }
      if (priceUSD <= 0) { toast('أدخل السعر بالدولار', true); return false; }
      const item = { ...p, brand, name, weight: g('weight'), flavor: g('flavor'), unit, priceUSD, perCarton: isCarton(unit) ? Math.max(0, Math.floor(num(g('perCarton')))) || '' : '' };
      const st = store.get();
      const dup = st.products.find(x => x.id !== p.id && (x.brand || '') === brand && productLabel(x) === productLabel(item) && (x.unit || '') === unit);
      if (dup) { toast(`المادة "${productLabel(item)}" موجودة مسبقاً`, true); return false; }
      if (isNew) last = item;
      store.set(s => upsert(s, 'products', item), { undo: isNew ? `تمت إضافة: ${productLabel(item)}` : 'تم الحفظ' });
    },
  });
}

function products() {
  const s = store.get();
  const groups = groupProducts(s.products);
  const many = groups.length > 1 || groups[0]?.brand !== OTHER;
  const row = p => h`
        <button class="row ${p.active === false ? 'voided' : ''}" data-id="${p.id}">
          <span class="grow"><span class="title">${p.weight ? shortLabel(p) : productLabel(p)}</span><span class="sub">${p.unit || '—'}${p.perCarton ? ` · ${p.perCarton} قطعة` : ''}</span></span>
          <span style="text-align:end"><span class="badge num">${fmtUSD(p.priceUSD)}</span>${s.settings.rate ? h`<span class="sub num">${fmtSYP(toSYP(p.priceUSD, s.settings.rate, s.settings.rounding))}</span>` : ''}</span>
        </button>`;
  return {
    title: 'المواد', back: 'more', backLabel: 'المزيد', tab: 'more',
    topAction: h`<button class="top-action" data-add style="margin-inline-start:auto">إضافة</button>`,
    html: s.products.length ? h`${groups.map(g => h`
        ${many ? h`<p class="brand-h">${g.brand}</p>` : ''}
        ${g.sizes.map(sz => h`${sz.weight ? h`<p class="section-h">${sz.weight}</p>` : many ? h`<p class="section-h"> </p>` : ''}
          <div class="group">${[...sz.items].sort((a, b) => (b.active !== false) - (a.active !== false)).map(row)}</div>`)}`)}
        <p class="section-f">عند إضافة مادة جديدة تُملأ الماركة والاسم والوزن والسعر من آخر مادة أضفتها، فتكتب النكهة فقط.</p>`
      : h`<div class="empty"><div class="big">لا توجد مواد بعد</div>أضف المواد التي تبيعها مع سعرها بالدولار.</div><button class="btn" data-add2>إضافة مادة</button>`,
    mount(main, top) {
      top.querySelector('[data-add]').onclick = () => editProduct();
      main.querySelector('[data-add2]')?.addEventListener('click', () => editProduct());
      main.querySelectorAll('[data-id]').forEach(b => b.onclick = () => editProduct(s.products.find(p => p.id === b.dataset.id)));
    },
  };
}

export function register() { route('products', products); }
