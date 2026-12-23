import { h, route, store, today, render, fmtDate } from '../app.js';
import { customerAnalysis, MIN_VISITS } from '../core/analysis.js';
import { fmtUSD } from '../core/money.js';

const PERIODS = [{ k: 30, t: 'آخر شهر' }, { k: 90, t: 'آخر 3 أشهر' }, { k: 0, t: 'الكل' }];
let period = 90;
const daysAgo = n => { const d = new Date(today() + 'T12:00:00'); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
const pct = r => Math.round(r * 100) + '%';
const n1 = v => String(Math.round(v * 10) / 10);
const COLORS = { bad: 'var(--red)', warn: 'var(--orange)', good: 'var(--green)', info: 'var(--text2)' };
const ICON = { bad: '●', warn: '●', good: '✓', info: 'ℹ︎' };

// #/cust-an/<id>: what the customer sells of each product, what comes back, and how much to give per visit
function analysis(id) {
  const st = store.get();
  const c = st.customers.find(x => x.id === id);
  if (!c) return { title: 'غير موجود', back: 'customers', tab: 'customers', html: '' };
  const a = customerAnalysis(st, id, period ? { from: daysAgo(period) } : {});
  const s = a.summary;
  const rateCls = r => r >= 0.2 ? 'neg' : r >= 0.05 ? 'dmg' : '';
  return {
    title: 'تحليل ' + c.name, back: 'customer/' + id, backLabel: c.name, tab: 'customers',
    html: h`<div class="seg" style="display:flex;gap:6px;margin:0 16px 14px">${PERIODS.map(p => h`<button class="btn ${period === p.k ? '' : 'secondary'}" style="margin:0;flex:1;padding:8px" data-period="${p.k}">${p.t}</button>`)}</div>
      ${!s.visits ? h`<div class="empty"><div class="big">لا توجد فواتير لهذا العميل في هذه الفترة</div></div>` : h`
      <div class="cards">
        <div class="card"><div class="k">الزيارات</div><div class="v">${s.visits}</div><div class="v2">${s.interval ? 'كل ' + n1(s.interval) + ' يوم تقريباً' : ''}</div></div>
        <div class="card"><div class="k">نسبة المرتجع</div><div class="v" style="color:${s.rate >= 0.2 ? 'var(--red)' : s.rate >= 0.05 ? 'var(--orange)' : 'var(--green)'}">${pct(s.rate)}</div><div class="v2" style="direction:rtl;text-align:start">رجع ${s.back} من ${s.sold} (مرتجع ${s.returned} · تبديل ${s.exchanged})</div></div>
        <div class="card"><div class="k">المبيعات</div><div class="v">${fmtUSD(s.totalUSD)}</div></div>
        <div class="card"><div class="k">قيمة المرتجع بالفواتير</div><div class="v" style="color:var(--red)">${fmtUSD(s.returnUSD)}</div></div>
      </div>
      ${a.advice.length ? h`<p class="section-h">النصائح</p><div class="group">${a.advice.map(x => h`<div class="row"><span style="color:${COLORS[x.level]};font-size:14px">${ICON[x.level]}</span><span class="grow" style="white-space:normal;line-height:1.5">${x.text}</span></div>`)}</div>` : ''}
      <p class="section-h">حسب المادة</p>
      <div class="group scroll-x"><table class="tbl"><thead><tr><th>المادة</th><th>أخذ</th><th>مرتجع</th><th>تبديل</th><th>نسبة</th><th>بالمتوسط</th><th>المقترح</th></tr></thead><tbody>
        ${a.products.map(p => h`<tr data-prod="${p.productId}"><td><a class="plink" href="javascript:void 0">${p.name}</a></td><td>${p.sold}</td><td class="dmg">${p.returned || ''}</td><td class="dmg">${p.exchanged || ''}</td><td class="${rateCls(p.rate)}">${p.sold ? pct(p.rate) : '—'}</td><td>${p.visits ? n1(p.avg) : ''}</td><td><b>${p.suggest ?? '—'}</b></td></tr>
          <tr data-detail="${p.productId}" hidden><td colspan="7" style="padding:0"><table class="tbl" style="background:var(--fill)"><thead><tr><th>الزيارة</th><th>أخذ</th><th>مرتجع</th><th>تبديل</th><th>بعد كم يوم</th></tr></thead><tbody>
            ${p.per.map((x, i) => h`<tr><td>${fmtDate(x.day, false)}</td><td>${x.sold || ''}</td><td class="dmg">${x.returned || ''}</td><td class="dmg">${x.exchanged || ''}</td><td>${i ? Math.round((Date.parse(x.day) - Date.parse(p.per[i - 1].day)) / 86400000) : ''}</td></tr>`)}
          </tbody></table></td></tr>`)}
      </tbody></table></div>
      <p class="section-f">"أخذ" = ما بيع له. "مرتجع" = ما أرجعه مع الفواتير. "تبديل" = ما بدّلناه له. النسبة تحسب المرتجع والتبديل معاً من المبيع. "بالمتوسط" = ما يأخذه في كل زيارة.
        "المقترح" = ما يبيعه فعلاً في اليوم (ما أخذه − المرتجع − التبديل) × عدد الأيام بين زياراتك${s.enough ? '' : ` (يظهر بعد ${MIN_VISITS} زيارات)`}. اضغط على اسم المادة لرؤية كل زيارة.</p>
      <p class="section-h">الزيارات</p>
      <div class="group">${a.visits.map(v => h`<a class="row" href="${v.invoices[0] ? '#/inv/' + v.invoices[0].id : '#/customer/' + id}"><span class="grow"><span class="title">${fmtDate(v.day, false)}</span>
          <span class="sub">${v.invoices.map(i => '#' + i.no).join('، ')}${Object.values(v.returned).length || Object.values(v.exchanged).length ? ` · رجع ${[...Object.values(v.returned), ...Object.values(v.exchanged)].reduce((x, y) => x + y, 0)}` : ''}</span></span>
          <span class="badge num">${fmtUSD(v.totalUSD)}</span><span class="chev"></span></a>`)}</div>`}
      <p class="section-f">التحليل يعمل على الهاتف دون إنترنت، ويتحسن كلما زادت الفواتير. كل التحاليل من بيانات هذا العميل فقط.</p>`,
    mount(main) {
      main.querySelectorAll('[data-period]').forEach(b => b.onclick = () => { period = +b.dataset.period; render(); });
      main.querySelectorAll('[data-prod]').forEach(r => r.onclick = () => { const d = main.querySelector(`[data-detail="${r.dataset.prod}"]`); d.hidden = !d.hidden; });
    },
  };
}

export function register() { route('cust-an', analysis); }
