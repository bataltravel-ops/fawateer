import { h, raw, route, store, toast, icons, num, go, confirmSheet, sheet, VERSION, render } from '../app.js';
import { productLabel } from '../core/brands.js';
import { setSettings, clearTrialData } from '../core/state.js';
import * as db from '../db.js';
import * as printer from '../printer.js';
import * as sync from '../sync.js';
import { fmtDate } from '../app.js';

// shrink the picked photo to a small greyscale PNG (max 300px) so it stays light for storage and sync
function shrinkImage(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 300 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < d.data.length; i += 4) { const l = 0.299 * d.data[i] + 0.587 * d.data[i + 1] + 0.114 * d.data[i + 2]; d.data[i] = d.data[i + 1] = d.data[i + 2] = l; }
      x.putImageData(d, 0, 0);
      URL.revokeObjectURL(img.src);
      res(c.toDataURL('image/png'));
    };
    img.onerror = rej;
    img.src = URL.createObjectURL(file);
  });
}

// show a sample invoice so the watermark strength can be judged
async function previewSample() {
  const st = store.get();
  const { printOrShare } = await import('./print-flow.js');
  const sample = { id: 'sample', no: st.settings.nextInvoiceNo, date: new Date().toISOString().slice(0, 16), customerId: null, rate: st.settings.rate || 1, rounding: st.settings.rounding || 1, discountPct: 0,
    lines: (st.products.length ? st.products.slice(0, 4) : [{ id: 'x', name: 'مادة تجريبية', unit: 'قطعة', priceUSD: 1 }]).map(p => ({ productId: p.id, name: productLabel(p), brand: p.brand, unit: p.unit, qty: 2, priceUSD: p.priceUSD })),
    returns: [], paidUSD: 0, paidSYP: 0 };
  printOrShare({ invoice: sample, previewOnly: true });
}

const menuRow = (href, color, icon, title, val = '') =>
  h`<a class="row icon" href="#/${href}"><span class="ico" style="background:${color}">${raw(icons[icon])}</span><span class="grow title">${title}</span><span class="val">${val}</span><span class="chev"></span></a>`;

function more() {
  const s = store.get();
  return {
    title: 'المزيد',
    html: h`<p class="section-h">البيانات</p>
      <div class="group">
        ${menuRow('products', '#FF9500', 'box', 'المواد', String(s.products.filter(p => p.active !== false).length))}
        ${menuRow('invoices', '#34C759', 'list', 'الفواتير السابقة', String(s.invoices.length))}
      </div>
      <p class="section-h">التطبيق</p>
      <div class="group">
        ${menuRow('settings', '#8E8E93', 'gear', 'الإعدادات ومعلومات المتجر')}
        ${menuRow('printer', '#5856D6', 'printer', 'الطابعة')}
        ${menuRow('sync', '#30B0C7', 'cloudSync', 'المزامنة بين الهاتفين', sync.isOn() ? 'مفعّلة' : '')}
        ${menuRow('backup', '#007AFF', 'cloud', 'النسخة الاحتياطية')}
      </div>
      <div class="group" style="margin-top:28px"><button class="row danger" data-clear-trial>حذف بيانات التجربة</button></div>
      <p class="section-f">يحذف الفواتير والدفعات وحركات السيارة، ويُبقي العملاء والمواد.</p>
      <p class="section-f" style="text-align:center;padding-top:24px">فواتيري · الإصدار ${VERSION} · يعمل بدون إنترنت</p>`,
    mount(main) { main.querySelector('[data-clear-trial]').onclick = clearTrialSheet; },
  };
}

function settings() {
  const s = store.get().settings;
  const f = (key, label, ph, type = 'text', mode = 'text', cls = '') =>
    h`<div class="field"><label>${label}</label><input data-k="${key}" type="${type}" inputmode="${mode}" class="${cls}" value="${s[key] ?? ''}" placeholder="${ph}"></div>`;
  return {
    title: 'الإعدادات', back: 'more', backLabel: 'المزيد', tab: 'more',
    html: h`<p class="section-h">رأس الفاتورة</p>
      <div class="group">
        ${f('storeName', 'اسم المتجر', 'مثال: مؤسسة النور للتوزيع')}
        ${f('taxNo', 'الرقم الضريبي', '000000', 'text', 'numeric', 'ltr')}
        ${f('commercialReg', 'السجل التجاري', '—', 'text', 'text', 'ltr')}
        ${f('industrialReg', 'السجل الصناعي', '—', 'text', 'text', 'ltr')}
        ${f('address', 'العنوان', 'المدينة، الشارع')}
        ${f('phone', 'رقم الجوال', '09xx xxx xxx', 'tel', 'tel', 'ltr')}
      </div>
      <p class="section-f">تُطبع هذه المعلومات تلقائياً في أعلى كل فاتورة. الخانة الفارغة لا تُطبع.</p>
      <p class="section-h">اللوغو (علامة مائية وسط الفاتورة)</p>
      <div class="group">
        ${s.logo ? h`<div class="row" style="justify-content:center;padding:14px"><img src="${s.logo}" alt="اللوغو" style="max-width:140px;max-height:140px;border-radius:8px;background:#fff"></div>
          <div class="field"><label>شدة العلامة</label><select data-k="logoStrength">
            ${[['light', 'خفيفة'], ['medium', 'متوسطة'], ['strong', 'واضحة']].map(([v, t]) => h`<option value="${v}" ${(s.logoStrength || 'medium') === v ? 'selected' : ''}>${t}</option>`)}
          </select></div>
          <button class="row action" data-preview-logo>معاينة على فاتورة</button>
          <label class="row action">تغيير الصورة<input type="file" accept="image/*" hidden data-logo></label>
          <button class="row danger" data-logo-del>حذف اللوغو</button>`
        : h`<label class="row action">اختيار صورة اللوغو<input type="file" accept="image/*" hidden data-logo></label>`}
      </div>
      <p class="section-f">الطابعة الحرارية تطبع أسود وأبيض فقط، لذلك يظهر اللوغو كنقاط باهتة خلف الكتابة.</p>
      <p class="section-h">العملة</p>
      <div class="group">
        <div class="field"><label>سعر الصرف</label><input data-k="rate" class="ltr" inputmode="decimal" value="${s.rate || ''}" placeholder="0"><span class="suffix">ل.س</span></div>
        <div class="field"><label>تقريب الليرة</label><select data-k="rounding">
          ${[1, 5, 10, 25, 50].map(v => h`<option value="${v}" ${s.rounding === v ? 'selected' : ''}>لأقرب ${v} ل.س</option>`)}
        </select></div>
      </div>
      <p class="section-h">الترقيم</p>
      <div class="group">
        <div class="field"><label>رقم الفاتورة التالية</label><input data-k="nextInvoiceNo" class="ltr" inputmode="numeric" value="${s.nextInvoiceNo}"></div>
      </div>
      <p class="section-f">اجعله يكمل من آخر رقم في دفترك.</p>`,
    mount(main) {
      main.querySelectorAll('[data-k]').forEach(el => el.addEventListener('change', () => {
        const k = el.dataset.k;
        let v = el.value.trim();
        if (k === 'rate') v = num(v);
        if (k === 'rounding') v = Number(v);
        if (k === 'logoStrength') { store.set(st => setSettings(st, { logoStrength: v })); toast('تم الحفظ'); return; }
        if (k === 'nextInvoiceNo') { v = Math.max(1, Math.floor(num(v))); store.set(st => setSettings(st, { nextInvoiceNo: v, noSetU: Date.now() })); toast('تم الحفظ'); return; }
        store.set(st => setSettings(st, { [k]: v }), { render: k === 'rate' });
        toast('تم الحفظ');
      }));
      main.querySelectorAll('[data-logo]').forEach(inp => inp.addEventListener('change', async () => {
        const file = inp.files[0]; if (!file) return;
        try { const logo = await shrinkImage(file); store.set(st => setSettings(st, { logo })); toast('تم حفظ اللوغو'); }
        catch { toast('تعذّر قراءة الصورة', true); }
      }));
      main.querySelector('[data-logo-del]')?.addEventListener('click', () => { store.set(st => setSettings(st, { logo: '' }), { undo: 'تم حذف اللوغو' }); });
      main.querySelector('[data-preview-logo]')?.addEventListener('click', () => previewSample());
    },
  };
}

function backup() {
  const s = store.get();
  const last = localStorage.getItem('lastBackup');
  return {
    title: 'النسخة الاحتياطية', back: 'more', backLabel: 'المزيد', tab: 'more',
    html: h`<div class="hero"><div class="cap">بياناتك محفوظة على هذا الهاتف فقط.<br>احفظ نسخة احتياطية كل يوم وأرسلها لنفسك على واتساب أو احفظها في iCloud.</div></div>
      <div class="group">
        <div class="row"><span class="grow">آخر نسخة احتياطية</span><span class="val">${last || 'لم تُحفظ بعد'}</span></div>
        <div class="row"><span class="grow">الفواتير</span><span class="val num">${s.invoices.length}</span></div>
        <div class="row"><span class="grow">العملاء</span><span class="val num">${s.customers.length}</span></div>
      </div>
      <button class="btn" data-export>حفظ نسخة احتياطية</button>
      <p class="section-h">استرجاع</p>
      <div class="group"><label class="row action">استرجاع من ملف<input type="file" accept=".json,application/json" hidden data-import></label></div>
      <p class="section-f">الاسترجاع يستبدل كل البيانات الحالية بمحتوى الملف.</p>
      <p class="section-h">بدء العمل الحقيقي</p>
      <div class="group"><button class="row danger" data-clear-trial>حذف بيانات التجربة</button></div>
      <p class="section-f">يحذف كل الفواتير والدفعات وحركات السيارة (الحمولة والتالف والمرتجع والهدايا والجرد). يبقى العملاء والمواد والإعدادات كما هي.</p>`,
    async mount(main) {
      main.querySelector('[data-clear-trial]').onclick = clearTrialSheet;
      main.querySelector('[data-export]').onclick = async () => {
        if (await db.exportFile(store.get())) {
          localStorage.setItem('lastBackup', new Date().toLocaleString('en-GB').slice(0, 17));
          localStorage.setItem('lastBackupAt', String(Date.now()));
          toast('تم حفظ النسخة الاحتياطية');
          store.set(x => x);
        }
      };
      main.querySelector('[data-import]').onchange = async e => {
        const file = e.target.files[0]; if (!file) return;
        try {
          const s = await db.importFile(file);
          if (await confirmSheet('استرجاع البيانات', `سيتم استبدال كل البيانات الحالية بالنسخة (${s.invoices.length} فاتورة، ${s.customers.length} عميل).`, 'استرجاع')) {
            store.replace(s); toast('تم الاسترجاع');
          }
        } catch (err) { toast(err.message || 'ملف غير صالح', true); }
        e.target.value = '';
      };
    },
  };
}

function clearTrialSheet() {
        const st = store.get();
        const nos = st.invoices.map(i => i.no);
        const startNo = nos.length ? Math.min(...nos) : st.settings.nextInvoiceNo;
        sheet({
          title: 'حذف بيانات التجربة', doneLabel: 'حذف',
          html: h`<p class="section-h">سيُحذف</p><div class="group">
              <div class="row"><span class="grow">الفواتير</span><span class="val num">${st.invoices.length}</span></div>
              <div class="row"><span class="grow">الدفعات</span><span class="val num">${st.payments.length}</span></div>
              <div class="row"><span class="grow">حركات السيارة (حمولة، تالف، هدايا، تبديل، جرد، تفريغ)</span><span class="val num">${st.moves.length}</span></div>
              <div class="row"><span class="grow">المصاريف والدفعات للمستودع</span><span class="val num">${(st.expenses || []).length}</span></div></div>
            <p class="section-h">يبقى كما هو</p><div class="group">
              <div class="row"><span class="grow">العملاء (مع ديونهم السابقة وأسعارهم الخاصة)</span><span class="val num">${st.customers.length}</span></div>
              <div class="row"><span class="grow">المواد</span><span class="val num">${st.products.length}</span></div></div>
            <p class="section-h">رقم أول فاتورة حقيقية</p>
            <div class="group"><div class="field"><label>يبدأ الترقيم من</label><input data-no class="ltr" inputmode="numeric" value="${startNo}"></div></div>
            <p class="section-f">بعد الحذف تصبح السيارة فارغة، فسجّل حمولة اليوم من جديد. الحذف يصل إلى الهاتف الثاني عبر المزامنة، ولا يمكن التراجع عنه، لذلك احفظ نسخة احتياطية قبله إن أردت.</p>
            <p class="section-h">للتأكيد اكتب كلمة: حذف</p>
            <div class="group"><div class="field"><input data-confirm placeholder="حذف"></div></div>`,
          async done(a) {
            if (a.el.querySelector('[data-confirm]').value.trim() !== 'حذف') { toast('اكتب كلمة "حذف" للتأكيد', true); return false; }
            const no = Math.max(1, Math.floor(num(a.el.querySelector('[data-no]').value)));
            store.set(s => clearTrialData(s, { nextInvoiceNo: no }));
            localStorage.removeItem('invoiceDraft');
            toast('تم حذف بيانات التجربة ✓');
            // send the deletion to the data folder now, then reload so every screen starts clean
            try { await sync.syncNow(); await sync.syncNow(); } catch { /* sync retries on next start */ }
            await db.save(store.get());
            setTimeout(() => location.reload(), 800);
          },
        });
      }

function printerView() {
  const ok = printer.isSupported();
  return {
    title: 'الطابعة', back: 'more', backLabel: 'المزيد', tab: 'more',
    html: h`<div class="group">
        <div class="row"><span class="grow">الاتصال بالبلوتوث</span><span class="val">${ok ? 'مدعوم ✓' : 'غير مدعوم في هذا المتصفح'}</span></div>
        <div class="row"><span class="grow">الطابعة</span><span class="val" data-name>${printer.deviceName() || 'غير متصلة'}</span></div>
        <div class="field"><label>طريقة الطباعة</label><select data-mode>
          ${[['bluetooth', 'مباشرة بالبلوتوث'], ['share', 'عبر تطبيق مساعد']].map(([v, t]) => h`<option value="${v}" ${printer.getMode() === v ? 'selected' : ''}>${t}</option>`)}
        </select></div>
        <div class="field"><label>عرض الورق</label><select data-paper>
          ${[[58, '58 ملم (صغيرة)'], [80, '80 ملم (كبيرة)']].map(([v, t]) => h`<option value="${v}" ${(store.get().settings.paperWidth || 58) === v ? 'selected' : ''}>${t}</option>`)}
        </select></div>
        <div class="field"><label>حجم الخط</label><select data-text>
          ${[['normal', 'عادي'], ['small', 'أصغر (الفاتورة أقصر وتُرسل أسرع)']].map(([v, t]) => h`<option value="${v}" ${(store.get().settings.printText || 'normal') === v ? 'selected' : ''}>${t}</option>`)}
        </select></div>
        <div class="field"><label>النسخة الافتراضية</label><select data-copies>
          ${[['both', 'نسختان: سوري ودولار'], ['SYP', 'نسخة السوري فقط'], ['USD', 'نسخة الدولار فقط']].map(([v, t]) => h`<option value="${v}" ${(store.get().settings.printCopies || 'both') === v ? 'selected' : ''}>${t}</option>`)}
        </select></div>
        <div class="field"><label>سرعة الطباعة</label><select data-speed>
          ${[['fast', 'سريعة'], ['normal', 'عادية'], ['safe', 'بطيئة (إذا خرجت الطباعة مشوّهة)']].map(([v, t]) => h`<option value="${v}" ${printer.getSpeed() === v ? 'selected' : ''}>${t}</option>`)}
        </select></div>
      </div>
      <p class="section-f">لطباعة أسرع: ورق 58 ملم، وحجم خط "أصغر"، ونسخة واحدة. ورق 80 ملم بخط عادي يرسل ضعف البيانات تقريباً. "سرعة الطباعة" تخص الطباعة المباشرة بالبلوتوث: جرّب "سريعة" مع صفحة التجربة، وإن خرجت الطباعة ناقصة أو مشوّهة اختر "عادية" أو "بطيئة".</p>
      <p class="section-h">الفاتورة المطبوعة</p>
      <div class="group">
        <label class="row"><span class="grow">رصيد العميل الكلي على الفاتورة<span class="sub">في الفاتورة السورية يظهر بالليرة فقط</span></span><input type="checkbox" data-flag="showBalance" ${store.get().settings.showBalance !== false ? 'checked' : ''} style="width:22px;height:22px"></label>
        <label class="row"><span class="grow">سعر الصرف على الفاتورة السورية</span><input type="checkbox" data-flag="showRateSYP" ${store.get().settings.showRateSYP ? 'checked' : ''} style="width:22px;height:22px"></label>
      </div>
      <pre data-diag hidden style="white-space:pre-wrap;direction:rtl;text-align:right;font:13px/1.5 ui-monospace,monospace;background:var(--cell);border:1px solid var(--red);color:var(--text);border-radius:12px;margin:12px 16px;padding:12px"></pre>
      ${printer.getMode() === 'share' ? h`<button class="btn" data-helper-test>تجربة: إرسال صفحة إلى التطبيق المساعد</button>
          <p class="section-f" style="font-size:15px;line-height:1.5">عند حفظ الفاتورة تفتح نافذة المشاركة ومعها الفاتورة كصورة واحدة (نسخة الليرة ثم نسخة الدولار، وبينهما خط للقص). اختر منها تطبيق الطباعة، مثل <b>BR RawPrinter</b>، ثم اطبع.<br><br>هذا الوضع يعمل من Safari أيضاً، ولا يحتاج Bluefy.</p>`
        : ok ? h`<button class="btn" data-connect>اختيار الطابعة</button><button class="btn secondary" data-test>طباعة صفحة تجربة</button>
          <p class="section-f">إن لم تظهر طابعتك في القائمة، اختر "عبر تطبيق مساعد" من طريقة الطباعة في الأعلى.</p>`
           : h`<p class="section-f" style="font-size:15px;line-height:1.5">لطباعة الفواتير مباشرة على الآيفون افتح هذا التطبيق من داخل متصفح <b>Bluefy</b> (مجاني على App Store).<br><br>بدون ذلك يمكنك دائماً مشاركة الفاتورة كصورة وطباعتها من تطبيق الطابعة.</p>`}
      <p class="section-h">مواصفات الطابعة المناسبة</p>
      <div class="group">
        <div class="row"><span class="grow">العرض</span><span class="val">58 أو 80 ملم</span></div>
        <div class="row"><span class="grow">البلوتوث</span><span class="val">BLE / Bluetooth 4.0</span></div>
        <div class="row"><span class="grow">الأوامر</span><span class="val">ESC/POS</span></div>
        <div class="row"><span class="grow">مثال</span><span class="val">GOOJPRT PT-210 (MPT-II)</span></div>
      </div>`,
    mount(main) {
      main.querySelector('[data-helper-test]')?.addEventListener('click', async () => {
        const { drawTest } = await import('../receipt.js');
        if (!await printer.shareJoined([drawTest(store.get())], 'test')) toast('تعذّر فتح نافذة المشاركة', true);
      });
      main.querySelector('[data-mode]').onchange = e => { printer.setMode(e.target.value); toast('تم الحفظ'); render(); };
      main.querySelector('[data-paper]').onchange = e => { store.set(st => setSettings(st, { paperWidth: Number(e.target.value) }), { render: false }); toast('تم الحفظ. اطبع صفحة تجربة للتأكد'); };
      main.querySelectorAll('[data-flag]').forEach(c => c.onchange = () => { store.set(st => setSettings(st, { [c.dataset.flag]: c.checked }), { render: false }); toast('تم الحفظ'); });
      main.querySelector('[data-text]').onchange = e => { store.set(st => setSettings(st, { printText: e.target.value }), { render: false }); toast('تم الحفظ. اطبع صفحة تجربة للتأكد'); };
      main.querySelector('[data-copies]').onchange = e => { store.set(st => setSettings(st, { printCopies: e.target.value }), { render: false }); toast('تم الحفظ'); };
      main.querySelector('[data-speed]').onchange = e => { printer.setSpeed(e.target.value); toast('تم الحفظ'); };
      main.querySelector('[data-connect]')?.addEventListener('click', async () => {
        const box = main.querySelector('[data-diag]'); box.hidden = true;
        try { await printer.connect(true); toast('تم الاتصال: ' + printer.deviceName()); main.querySelector('[data-name]').textContent = printer.deviceName(); }
        catch (e) { showFail(e); }
      });
      // on failure show the technical details so a screenshot tells exactly what went wrong
      const showFail = e => {
        toast(printer.errorText(e), true);
        if (e?.name === 'NotFoundError' && printer.diag.step === 'choose') return;
        const box = main.querySelector('[data-diag]');
        box.textContent = printer.errorText(e) + '\n\n' + printer.diagText(); box.hidden = false;
      };
      main.querySelector('[data-test]')?.addEventListener('click', async () => {
        const { drawTest } = await import('../receipt.js');
        main.querySelector('[data-diag]').hidden = true;
        try { await printer.printCanvases([drawTest(store.get())]); toast('تمت الطباعة'); }
        catch (e) { showFail(e); }
      });
    },
  };
}

function syncView() {
  const st = sync.getStatus();
  const cfg = sync.config();
  const label = { ok: 'متزامن ✓', busy: 'جارية…', pending: 'بانتظار المزامنة', error: 'خطأ', offline: 'لا يوجد إنترنت', off: 'غير مفعّلة' }[st.state] || '';
  return {
    title: 'المزامنة', back: 'more', backLabel: 'المزيد', tab: 'more',
    html: h`<div class="hero"><div class="cap">بياناتك تُحفظ في مستودع خاص على GitHub، فيراها الهاتفان ويُحدَّث كل منهما تلقائياً.</div></div>
      ${st.on ? h`<div class="group" data-sync-status>
          <div class="row"><span class="grow">الحالة</span><span class="val" style="color:${st.state === 'error' ? 'var(--red)' : st.state === 'ok' ? 'var(--green)' : ''}">${label}</span></div>
          <div class="row"><span class="grow">آخر مزامنة</span><span class="val num">${st.last || '—'}</span></div>
          <div class="row"><span class="grow">المستودع</span><span class="val ltr">${cfg.repo}</span></div>
        </div>
        ${st.error ? h`<p class="section-f" style="color:var(--red)">${st.error}</p>` : ''}
        <button class="btn" data-now>مزامنة الآن</button>
        <div class="group" style="margin-top:24px"><button class="row danger" data-off>إيقاف المزامنة على هذا الهاتف</button></div>
        <p class="section-f">الإيقاف لا يحذف أي بيانات، لا من الهاتف ولا من GitHub.</p>`
      : h`<p class="section-h">الإعداد (مرة واحدة على كل هاتف)</p>
        <div class="group">
          <div class="field"><label>المستودع</label><input data-repo class="ltr" value="${sync.DEFAULT_REPO}" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
          <div class="field"><label>المفتاح</label><input data-token class="ltr" type="password" placeholder="github_pat_…" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
        </div>
        <p class="section-f">ألصق مفتاح GitHub الذي أنشأته لمستودع البيانات. نفس المفتاح يُستعمل على الهاتفين.</p>
        <button class="btn" data-connect>تفعيل المزامنة</button>`}`,
    mount(main) {
      main.querySelector('[data-now]')?.addEventListener('click', () => sync.syncNow());
      main.querySelector('[data-off]')?.addEventListener('click', async () => {
        if (await confirmSheet('إيقاف المزامنة', 'سيتوقف هذا الهاتف عن المزامنة. بياناتك تبقى كما هي.', 'إيقاف')) { sync.configure(null); store.set(x => x); }
      });
      main.querySelector('[data-connect]')?.addEventListener('click', async e => {
        const token = main.querySelector('[data-token]').value.trim(), repo = main.querySelector('[data-repo]').value.trim().replace(/^https:\/\/github.com\//, '');
        if (!token) { toast('ألصق المفتاح أولاً', true); return; }
        e.target.disabled = true; e.target.textContent = 'جاري التحقق…';
        try { await sync.verify(token, repo); sync.configure({ token, repo }); toast('تم تفعيل المزامنة ✓'); store.set(x => x); }
        catch (err) { toast(err.message || 'تعذّر الاتصال', true); e.target.disabled = false; e.target.textContent = 'تفعيل المزامنة'; }
      });
    },
  };
}

export function register() {
  route('sync', syncView);
  route('more', more);
  route('settings', settings);
  route('backup', backup);
  route('printer', printerView);
}
