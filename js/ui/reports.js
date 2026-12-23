import { accountantCSV } from '../core/export.js';
import { h, raw, route, store, today, render, fmtDate, toast } from '../app.js';
import { totalsUSD } from '../core/invoice.js';
import { brandSales } from '../core/brands.js';
import { dayReport, daySales, productEvents, FIELD_LABELS } from '../core/inventory.js';
import { productLabel } from '../core/brands.js';
import { fmtUSD, fmtSYP } from '../core/money.js';
import { cashBook } from '../core/cash.js';

let day = null, pickedOn = null;
function reports() {
  const st = store.get();
  if (!day || pickedOn !== today()) { day = today(); pickedOn = today(); }
  const s = daySales(st, day);
  const cb = cashBook(st, day).totals;
  const rows = dayReport(st, day);
  const bs = brandSales(st, day);
  const multi = new Set(rows.map(r => r.brand)).size > 1;
  const z = v => v ? v : '';
  return {
    title: 'التقارير',
    html: h`<div class="group" style="margin-bottom:14px"><div class="field"><label>اليوم</label><input type="date" class="ltr" value="${day}" data-day max="${today()}"></div></div>
      <div class="cards">
        <a class="card link" href="#/dayinv/${day}"><div class="k">المبيعات (${s.invoices} فاتورة) <span class="chev"></span></div><div class="v">${fmtUSD(s.totalUSD)}</div></a>
        <div class="card"><div class="k">ديون جديدة</div><div class="v" style="color:var(--red)">${fmtUSD(s.newDebtUSD)}</div></div>
        <div class="card"><div class="k">نقد مع الفواتير</div><div class="v">${fmtUSD(s.cashUSD)}</div><div class="v2">${fmtSYP(s.cashSYP)}</div></div>
        <div class="card"><div class="k">تحصيل ديون</div><div class="v" style="color:var(--green)">${fmtUSD(s.paymentsUSD)}</div><div class="v2">${fmtSYP(s.paymentsSYP)}</div></div>
      </div>
      <div class="cards" style="grid-template-columns:1fr;margin-top:10px">
        <a class="card link" href="#/cash/${day}/${day}"><div class="k">الحركة المالية · النقد الذي يجب أن يكون معك <span class="chev"></span></div><div class="v">${fmtUSD(cb.netUSD)}</div><div class="v2">${fmtSYP(cb.netSYP)}</div>
          ${cb.outUSD || cb.outSYP ? h`<div class="k" style="margin-top:4px">بعد خصم المدفوع: ${[cb.outUSD ? fmtUSD(cb.outUSD) : '', cb.outSYP ? fmtSYP(cb.outSYP) : ''].filter(Boolean).join(' + ')}</div>` : h`<div class="k" style="margin-top:4px">اضغط لتسجيل دفع للمستودع أو مصروف</div>`}</a>
      </div>
      ${bs.length > 1 ? h`<p class="section-h">المبيعات حسب الماركة</p><div class="cards">${bs.map(b => h`<div class="card"><div class="k">${b.brand}</div><div class="v">${fmtUSD(b.usd)}</div><div class="v2">${b.qty} ${b.unit || 'وحدة'}</div></div>`)}</div>` : ''}
      <p class="section-h">تقارير PDF للمحاسب</p>
      <div class="btn-row"><button class="btn" data-pdf-day>تقرير هذا اليوم</button><button class="btn secondary" data-pdf-bal>أرصدة العملاء</button></div>
      <div class="group" style="margin-top:10px"><a class="row" href="#/send-report"><span class="grow">إرسال تقرير اليوم عبر واتساب<span class="sub">وتذكير يومي الساعة 9 مساءً</span></span><span class="chev"></span></a></div>
      <p class="section-h">ملفات Excel للمحاسب (برنامج الأمين)</p>
      <div class="btn-row"><button class="btn secondary" data-xls="day">هذا اليوم</button><button class="btn secondary" data-xls="month">هذا الشهر</button></div>
      <p class="section-f">ثلاثة ملفات: أسطر الفواتير (مبيع، مرتجع، تبديل)، الفواتير، والحركة المالية. المحاسب يستوردها من Excel ويحدد الأعمدة.</p>
      <p class="section-h">جرد البضاعة لهذا اليوم</p>
      ${rows.length ? h`<div class="group scroll-x"><table class="tbl wide"><thead><tr>
          <th>المادة</th><th>أول اليوم</th><th>تحميل</th><th>مبيع</th><th>مرتجع صالح</th><th>هدايا</th><th>تبديل تالف</th><th>تالف</th><th>تفريغ</th><th>فرق الجرد</th><th>المتوقع</th><th>تالف بالسيارة</th></tr></thead><tbody>
        ${rows.map((r, i) => h`${multi && r.brand !== rows[i - 1]?.brand ? h`<tr class="brand-row"><td>${r.brand}</td><td colspan="11"></td></tr>` : ''}<tr><td><a class="plink" href="#/prod/${r.productId}/${day}">${r.name}</a></td><td>${r.opening.good}</td><td>${z(r.load)}</td><td>${z(r.sold)}</td><td>${r.returnsGood ? '+' + r.returnsGood : ''}</td><td>${z(r.gift)}</td><td>${z(r.exchange)}</td><td>${z(r.damage)}</td><td>${z(r.unloadGood)}</td><td class="${r.adjust < 0 ? 'neg' : ''}">${r.adjust ? (r.adjust > 0 ? '+' : '') + r.adjust : ''}</td>
          <td class="${r.expected.good < 0 ? 'neg' : ''}"><b>${r.expected.good}</b></td><td class="dmg">${z(r.expected.damaged)}</td></tr>`)}
      </tbody></table></div>
      <p class="section-f">المتوقع = أول اليوم + التحميل − المبيع + المرتجع الصالح − الهدايا − التبديل التالف − التالف − التفريغ${rows.some(r => r.adjust) ? ' ± تصحيح الجرد' : ''}. المرتجع والتبديل "التالف" يُضاف إلى "تالف بالسيارة"، و"الصالح للبيع" يعود إلى البضاعة. اضغط على اسم المادة لترى لمن بيعت وممن أُخذ التالف.</p>`
      : h`<div class="empty">لا توجد حركة في هذا اليوم</div>`}`,
    mount(main) {
      const d = main.querySelector('[data-day]');
      d.onchange = () => { day = d.value || today(); pickedOn = today(); render(); };
      const pdf = (btn, fn) => btn.onclick = async () => {
        if (btn.disabled) return; btn.disabled = true; const t = btn.textContent; btn.textContent = 'جاري التجهيز…';
        try { const m = await import('../report-pdf.js'); await fn(m); }
        catch (e) { console.error(e); toast('تعذّر إنشاء التقرير: ' + (e?.message || e), true); }
        finally { btn.disabled = false; btn.textContent = t; }
      };
      pdf(main.querySelector('[data-pdf-day]'), m => m.shareDaily(store.get(), day));
      pdf(main.querySelector('[data-pdf-bal]'), m => m.shareBalances(store.get()));
      main.querySelectorAll('[data-xls]').forEach(b => b.onclick = async () => {
        const from = b.dataset.xls === 'day' ? day : day.slice(0, 8) + '01', tag = b.dataset.xls === 'day' ? day : day.slice(0, 7);
        const to = b.dataset.xls === 'day' ? day : day.slice(0, 8) + '31'; // whole month
        const st = store.get(), x = accountantCSV(st, from, to, st.settings.rounding);
        const files = [['أسطر-الفواتير', x.lines], ['الفواتير', x.invoices], ['الحركة-المالية', x.cash]]
          .map(([n, t]) => new File([t], `${n}-${tag}.csv`, { type: 'text/csv' }));
        if (navigator.canShare?.({ files })) {
          try { await navigator.share({ files }); } catch (e) { if (e.name !== 'AbortError') toast(e.message, true); }
        } else for (const f of files) { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); }
      });
    },
  };
}
// invoices of one day, in number order
function dayInvoices(d = today()) {
  const st = store.get();
  const name = id => st.customers.find(c => c.id === id)?.name || 'عميل نقدي';
  const list = st.invoices.filter(i => i.date.slice(0, 10) === d).sort((a, b) => a.no - b.no);
  const live = list.filter(i => !i.voided).map(totalsUSD);
  const total = live.reduce((a, t) => a + t.total, 0), debt = live.reduce((a, t) => a + Math.max(0, t.total - t.paid), 0);
  return {
    title: `فواتير ${fmtDate(d, false)}`, back: 'reports', backLabel: 'التقارير', tab: 'reports',
    html: h`${list.length ? h`<div class="group">${list.map(i => { const t = totalsUSD(i); return h`
        <a class="row" href="#/inv/${i.id}"><span class="grow"><span class="title ${i.voided ? 'voided' : ''}">#${i.no} · ${name(i.customerId)}</span><span class="sub">${fmtDate(i.date).slice(11)}${t.total - t.paid > 0.005 && !i.voided ? ' · باقي ' + fmtUSD(t.total - t.paid) : ''}</span></span>
        ${i.voided ? h`<span class="pill red">ملغاة</span>` : t.total - t.paid > 0.005 ? h`<span class="pill orange">آجل</span>` : ''}
        <span class="badge num">${fmtUSD(t.total)}</span><span class="chev"></span></a>`; })}</div>
      <p class="section-f">${live.length} فاتورة · المجموع ${fmtUSD(total)}${debt > 0.005 ? ' · منها آجل ' + fmtUSD(debt) : ''}</p>`
      : h`<div class="empty"><div class="big">لا توجد فواتير في هذا اليوم</div></div>`}`,
  };
}

// one product on one day: every movement, with the customer and invoice behind it
function productDay(id, d = today()) {
  const st = store.get();
  const p = st.products.find(x => x.id === id);
  if (!p) return { title: 'غير موجود', back: 'reports', tab: 'reports', html: '' };
  const { events, customers } = productEvents(st, id, d);
  const row = dayReport(st, d).find(r => r.productId === id);
  const name = cid => st.customers.find(c => c.id === cid)?.name || 'عميل نقدي';
  const unit = p.unit ? ' ' + p.unit : '';
  const out = new Set(['sold', 'gift', 'exchange', 'damage', 'unloadGood', 'unloadDamaged']);
  const sign = e => e.field === 'exchangeGood' ? '↔ ' : e.field === 'adjust' ? (e.qty > 0 ? '+' : '') : out.has(e.field) ? '−' : '+';
  const z = v => v || '';
  return {
    title: productLabel(p), back: 'reports', backLabel: 'التقارير', tab: 'reports',
    html: h`<p class="section-f" style="padding-top:0">${fmtDate(d, false)}</p>
      ${row ? h`<div class="cards">
        <div class="card"><div class="k">أول اليوم</div><div class="v">${row.opening.good}</div></div>
        <div class="card"><div class="k">المتوقع آخر اليوم</div><div class="v">${row.expected.good}</div>${row.expected.damaged ? h`<div class="v2">تالف ${row.expected.damaged}</div>` : ''}</div></div>` : ''}
      ${customers.length ? h`<p class="section-h">حسب العميل</p><div class="group scroll-x"><table class="tbl"><thead><tr><th>العميل</th><th>مبيع</th><th>مرتجع</th><th>تبديل</th><th>هدية</th></tr></thead><tbody>
        ${customers.map(c => h`<tr><td><a class="plink" href="#/customer/${c.customerId}">${name(c.customerId)}</a></td><td><b>${z(c.sold)}</b></td><td class="dmg">${z(c.returnsIn)}</td><td class="dmg">${z(c.exchange)}</td><td>${z(c.gift)}</td></tr>`)}
      </tbody></table></div>` : ''}
      <p class="section-h">كل الحركات بالتسلسل</p>
      ${events.length ? h`<div class="group">${events.map(e => h`
        <a class="row" href="${e.invoice ? '#/inv/' + e.invoice.id : e.customerId ? '#/customer/' + e.customerId : '#/car'}"><span class="grow"><span class="title">${FIELD_LABELS[e.field] || e.field}${e.customerId ? ' · ' + name(e.customerId) : ''}</span>
          <span class="sub">${e.date.slice(11, 16)}${e.invoice ? ' · فاتورة #' + e.invoice.no : ''}${unit ? ' ·' + unit : ''}</span></span>
          <span class="badge num">${sign(e)}${Math.abs(e.qty)}</span><span class="chev"></span></a>`)}</div>`
        : h`<div class="empty">لا توجد حركة لهذه المادة في هذا اليوم</div>`}`,
  };
}

export function register() { route('reports', reports); route('dayinv', dayInvoices); route('prod', productDay); }
