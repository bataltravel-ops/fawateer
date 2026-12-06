import { h, raw, route, store, toast, icons, num, go, confirmSheet } from '../app.js';
import { setSettings } from '../core/state.js';
import * as db from '../db.js';
import * as printer from '../printer.js';
import * as sync from '../sync.js';
import { fmtDate } from '../app.js';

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
      <p class="section-f" style="text-align:center;padding-top:24px">فواتيري · يعمل بدون إنترنت</p>`,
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
        ${f('address', 'العنوان', 'المدينة، الشارع')}
        ${f('phone', 'رقم الجوال', '09xx xxx xxx', 'tel', 'tel', 'ltr')}
      </div>
      <p class="section-f">تُطبع هذه المعلومات تلقائياً في أعلى كل فاتورة.</p>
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
        if (k === 'nextInvoiceNo') { v = Math.max(1, Math.floor(num(v))); }
        store.set(st => setSettings(st, { [k]: v }), { render: k === 'rate' });
        toast('تم الحفظ');
      }));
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
      <p class="section-f">الاسترجاع يستبدل كل البيانات الحالية بمحتوى الملف.</p>`,
    async mount(main) {
      main.querySelector('[data-export]').onclick = async () => {
        if (await db.exportFile(store.get())) {
          localStorage.setItem('lastBackup', new Date().toLocaleString('en-GB').slice(0, 17));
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

function printerView() {
  const ok = printer.isSupported();
  return {
    title: 'الطابعة', back: 'more', backLabel: 'المزيد', tab: 'more',
    html: h`<div class="group">
        <div class="row"><span class="grow">الاتصال بالبلوتوث</span><span class="val">${ok ? 'مدعوم ✓' : 'غير مدعوم في هذا المتصفح'}</span></div>
        <div class="row"><span class="grow">الطابعة</span><span class="val" data-name>${printer.deviceName() || 'غير متصلة'}</span></div>
        <div class="field"><label>سرعة الطباعة</label><select data-speed>
          ${[['fast', 'سريعة'], ['normal', 'عادية'], ['safe', 'بطيئة (إذا خرجت الطباعة مشوّهة)']].map(([v, t]) => h`<option value="${v}" ${printer.getSpeed() === v ? 'selected' : ''}>${t}</option>`)}
        </select></div>
      </div>
      <p class="section-f">جرّب "سريعة" مع صفحة التجربة. إن خرجت الطباعة ناقصة أو مشوّهة اختر "عادية" أو "بطيئة".</p>
      ${ok ? h`<button class="btn" data-connect>اختيار الطابعة</button><button class="btn secondary" data-test>طباعة صفحة تجربة</button>`
           : h`<p class="section-f" style="font-size:15px;line-height:1.5">لطباعة الفواتير مباشرة على الآيفون افتح هذا التطبيق من داخل متصفح <b>Bluefy</b> (مجاني على App Store).<br><br>بدون ذلك يمكنك دائماً مشاركة الفاتورة كصورة وطباعتها من تطبيق الطابعة.</p>`}
      <p class="section-h">مواصفات الطابعة المناسبة</p>
      <div class="group">
        <div class="row"><span class="grow">العرض</span><span class="val">58 ملم</span></div>
        <div class="row"><span class="grow">البلوتوث</span><span class="val">BLE / Bluetooth 4.0</span></div>
        <div class="row"><span class="grow">الأوامر</span><span class="val">ESC/POS</span></div>
        <div class="row"><span class="grow">مثال</span><span class="val">GOOJPRT PT-210 (MPT-II)</span></div>
      </div>`,
    mount(main) {
      main.querySelector('[data-speed]').onchange = e => { printer.setSpeed(e.target.value); toast('تم الحفظ'); };
      main.querySelector('[data-connect]')?.addEventListener('click', async () => {
        try { await printer.connect(true); toast('تم الاتصال: ' + printer.deviceName()); main.querySelector('[data-name]').textContent = printer.deviceName(); }
        catch (e) { toast(printer.errorText(e), true); }
      });
      main.querySelector('[data-test]')?.addEventListener('click', async () => {
        const { drawTest } = await import('../receipt.js');
        try { await printer.printCanvases([drawTest(store.get())]); toast('تمت الطباعة'); }
        catch (e) { toast(printer.errorText(e), true); }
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
