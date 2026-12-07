import { h, raw, route, store, today, render, fmtDate, toast } from '../app.js';
import { totalsUSD } from '../core/invoice.js';
import { brandSales } from '../core/brands.js';
import { dayReport, daySales } from '../core/inventory.js';
import { fmtUSD, fmtSYP } from '../core/money.js';

let day = null, pickedOn = null;
function reports() {
  const st = store.get();
  if (!day || pickedOn !== today()) { day = today(); pickedOn = today(); }
  const s = daySales(st, day);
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
        <div class="card"><div class="k">مجموع النقد الذي يجب أن يكون معك اليوم</div><div class="v">${fmtUSD(s.cashUSD + s.paymentsUSD)}</div><div class="v2">${fmtSYP(s.cashSYP + s.paymentsSYP)}</div></div>
      </div>
      ${bs.length > 1 ? h`<p class="section-h">المبيعات حسب الماركة</p><div class="cards">${bs.map(b => h`<div class="card"><div class="k">${b.brand}</div><div class="v">${fmtUSD(b.usd)}</div><div class="v2">${b.qty} ${b.unit || 'وحدة'}</div></div>`)}</div>` : ''}
      <p class="section-h">تقارير PDF للمحاسب</p>
      <div class="btn-row"><button class="btn" data-pdf-day>تقرير هذا اليوم</button><button class="btn secondary" data-pdf-bal>أرصدة العملاء</button></div>
      <p class="section-h">جرد البضاعة لهذا اليوم</p>
      ${rows.length ? h`<div class="group scroll-x"><table class="tbl wide"><thead><tr>
          <th>المادة</th><th>أول اليوم</th><th>تحميل</th><th>مبيع</th><th>هدايا</th><th>تبديل</th><th>تالف</th><th>تفريغ</th><th>فرق الجرد</th><th>المتوقع</th><th>تالف بالسيارة</th></tr></thead><tbody>
        ${rows.map((r, i) => h`${multi && r.brand !== rows[i - 1]?.brand ? h`<tr class="brand-row"><td>${r.brand}</td><td colspan="10"></td></tr>` : ''}<tr><td>${r.name}</td><td>${r.opening.good}</td><td>${z(r.load)}</td><td>${z(r.sold)}</td><td>${z(r.gift)}</td><td>${z(r.exchange)}</td><td>${z(r.damage)}</td><td>${z(r.unloadGood)}</td><td class="${r.adjust < 0 ? 'neg' : ''}">${r.adjust ? (r.adjust > 0 ? '+' : '') + r.adjust : ''}</td>
          <td class="${r.expected.good < 0 ? 'neg' : ''}"><b>${r.expected.good}</b></td><td class="dmg">${z(r.expected.damaged)}</td></tr>`)}
      </tbody></table></div>
      <p class="section-f">المتوقع = أول اليوم + التحميل − المبيع − الهدايا − التبديل − التالف − التفريغ${rows.some(r => r.adjust) ? ' ± تصحيح الجرد' : ''}. المرتجع من الفواتير يُضاف إلى "تالف بالسيارة".</p>`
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

export function register() { route('reports', reports); route('dayinv', dayInvoices); }
