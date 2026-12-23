import { h, raw, route, store, toast, sheet, icons, go, fmtDate, confirmSheet, render } from '../app.js';
import { voidInvoice } from '../core/state.js';
import { totalsUSD, totalsSYP } from '../core/invoice.js';
import { fmtUSD, fmtSYP, usd2 } from '../core/money.js';
import { printOrShare } from './print-flow.js';
import { COPIES } from './invoice.js';
import { groupLines } from '../core/brands.js';

let q = '';
function invoices() {
  const st = store.get();
  const name = id => st.customers.find(c => c.id === id)?.name || 'عميل نقدي';
  const list = [...st.invoices].reverse().filter(i => !q || String(i.no).includes(q) || name(i.customerId).includes(q));
  return {
    title: 'الفواتير السابقة', back: 'more', backLabel: 'المزيد', tab: 'more',
    html: h`<div class="search">${raw(icons.search)}<input type="search" placeholder="رقم الفاتورة أو اسم العميل" value="${q}" data-q></div>
      ${list.length ? h`<div class="group">${list.slice(0, 300).map(i => { const t = totalsUSD(i); return h`
        <a class="row" href="#/inv/${i.id}"><span class="grow"><span class="title ${i.voided ? 'voided' : ''}">#${i.no} · ${name(i.customerId)}</span><span class="sub">${fmtDate(i.date)}</span></span>
        ${i.voided ? h`<span class="pill red">ملغاة</span>` : t.total - t.paid > 0.005 ? h`<span class="pill orange">آجل</span>` : ''}
        <span class="badge num">${fmtUSD(t.total)}</span><span class="chev"></span></a>`; })}</div>`
        : h`<div class="empty"><div class="big">لا توجد فواتير</div></div>`}`,
    mount(main) {
      const inp = main.querySelector('[data-q]');
      inp.oninput = () => { q = inp.value.trim(); const pos = inp.selectionStart; render(); const n = document.querySelector('[data-q]'); n.focus(); n.setSelectionRange(pos, pos); };
    },
  };
}

function invView(id) {
  const st = store.get();
  const inv = st.invoices.find(i => i.id === id);
  if (!inv) return { title: 'غير موجودة', back: 'invoices', tab: 'more', html: '' };
  const cust = st.customers.find(c => c.id === inv.customerId);
  const u = totalsUSD(inv), s = totalsSYP(inv, st.settings.rounding);
  // condition of an item taken back (older invoices have no mark: they counted as damaged)
  const cond = d => h`<span class="sub">${d === false ? 'صالح للبيع (عاد إلى السيارة)' : 'تالف (يُسلَّم للمستودع)'}</span>`;
  const line = (l, sy, sign = '', bad) => h`<div class="row"><span class="grow"><span class="title">${l.name}</span><span class="sub num">${l.qty} × ${fmtUSD(l.priceUSD)}</span>${sign ? cond(bad) : ''}</span>
    <span style="text-align:end"><span class="badge num">${sign}${fmtUSD(usd2(l.qty * l.priceUSD))}</span><span class="sub num">${sign}${fmtSYP(sy.totalSYP)}</span></span></div>`;
  const pair = (k, usd, syp, strong) => h`<div class="row"><span class="grow" style="${strong ? 'font-weight:600' : ''}">${k}</span><span style="text-align:end"><span class="badge num">${usd}</span><span class="sub num">${syp}</span></span></div>`;
  return {
    title: `فاتورة #${inv.no}`, back: 'invoices', backLabel: 'رجوع', tab: cust ? 'customers' : 'more',
    html: h`<div class="hero"><div class="cap">${cust ? h`<a href="#/customer/${cust.id}" style="color:var(--blue);text-decoration:none">${cust.name}</a>` : 'عميل نقدي'} · ${fmtDate(inv.date)}</div>
        <div class="amt ${inv.voided ? 'voided' : ''}">${fmtUSD(u.total)}</div><div class="cap num">${fmtSYP(s.total)} · سعر الصرف ${inv.rate}</div>
        ${inv.renumberedFrom ? h`<div style="margin-top:8px"><span class="pill orange">طُبعت برقم #${inv.renumberedFrom} · تكرر الرقم</span></div>` : ''}
        ${inv.voided ? h`<div style="margin-top:8px"><span class="pill red">ملغاة${inv.voidReason ? ' · ' + inv.voidReason : ''}</span></div>` : ''}</div>
      <p class="section-h">طباعة</p>
      <div class="btn-row" style="margin-top:0">${COPIES.map(([v, t]) => h`<button class="btn ${v === (st.settings.printCopies || 'both') ? '' : 'secondary'}" data-print="${v}">${t}</button>`)}</div>
      <div class="btn-row" style="margin-top:0"><button class="btn secondary" data-preview>عرض / مشاركة كصورة</button></div>
      ${inv.lines.length ? h`<p class="section-h">المواد</p>` : ''}
      ${(() => { const gs = groupLines(inv.lines.map((l, i) => ({ ...l, _s: s.lines[i] })));
        return gs.length > 1 ? gs.map(g => h`<p class="section-h" style="font-weight:600;color:var(--text)">${g.brand}</p><div class="group">${g.lines.map(l => line(l, l._s))}</div>`)
          : h`<div class="group">${inv.lines.map((l, i) => line(l, s.lines[i]))}</div>`; })()}
      ${inv.returns?.length ? h`<p class="section-h">مرتجع</p><div class="group">${inv.returns.map((l, i) => line(l, s.returnLines[i], '-', l.damaged))}</div>` : ''}
      ${inv.exchanges?.length ? h`<p class="section-h">تبديل (بدون قيمة)</p><div class="group">${inv.exchanges.map(l => h`<div class="row"><span class="grow"><span class="title">${l.name}</span>${cond(l.damaged)}</span><span class="badge num">${l.qty}${l.unit ? ' ' + l.unit : ''}</span></div>`)}</div>` : ''}
      ${inv.note ? h`<p class="section-h">ملاحظات</p><div class="group"><div class="row"><span class="grow" style="white-space:pre-wrap">${inv.note}</span></div></div>` : ''}
      <p class="section-h">الحساب</p>
      <div class="group">
        ${u.returns || u.discount ? pair('المجموع', fmtUSD(u.subtotal), fmtSYP(s.subtotal)) : ''}
        ${u.returns ? pair('المرتجع', '-' + fmtUSD(u.returns), '-' + fmtSYP(s.returns)) : ''}
        ${u.discount ? pair(`الخصم ${inv.discountPct}%`, '-' + fmtUSD(u.discount), '-' + fmtSYP(s.discount)) : ''}
        ${pair('الإجمالي', fmtUSD(u.total), fmtSYP(s.total), true)}
        <div class="row"><span class="grow">المدفوع</span><span class="val num">${[inv.paidUSD ? fmtUSD(inv.paidUSD) : '', inv.paidSYP ? fmtSYP(inv.paidSYP) : ''].filter(Boolean).join(' + ') || '0'}</span></div>
        <div class="row"><span class="grow">الباقي على العميل</span><span class="badge ${u.total - u.paid > 0.005 ? 'debt' : 'zero'} num">${fmtUSD(Math.max(0, usd2(u.total - u.paid)))}</span></div>
      </div>
      ${inv.voided ? '' : h`<div class="group" style="margin-top:28px"><button class="row danger" data-void>إلغاء الفاتورة</button></div>
      <p class="section-f">الإلغاء يعيد البضاعة إلى السيارة ويحذف المبلغ من دَين العميل. تبقى الفاتورة ظاهرة كملغاة.</p>`}`,
    mount(main) {
      main.querySelectorAll('[data-print]').forEach(b => b.onclick = () => printOrShare({ invoice: store.get().invoices.find(i => i.id === id), copies: b.dataset.print }));
      main.querySelector('[data-preview]').onclick = () => printOrShare({ invoice: store.get().invoices.find(i => i.id === id), previewOnly: true });
      main.querySelector('[data-void]')?.addEventListener('click', () => {
        sheet({
          title: `إلغاء الفاتورة #${inv.no}`, doneLabel: 'إلغاء الفاتورة', cancelLabel: 'رجوع',
          html: h`<p class="section-h">سبب الإلغاء</p><div class="group"><div class="field"><input data-r placeholder="مثال: خطأ في الكمية"></div></div>
            ${cust && u.paid > 0 ? h`<p class="section-h">المبلغ المدفوع على هذه الفاتورة: ${fmtUSD(u.paid)}</p><div class="group"><label class="row"><span class="grow">إبقاء المبلغ المدفوع في حساب العميل كدفعة</span><input type="checkbox" data-keep checked style="width:22px;height:22px"></label></div>
            <p class="section-f">ألغِ التحديد فقط إن أعدت المال للعميل.</p>` : ''}`,
          done(a) { const keep = !!a.el.querySelector('[data-keep]')?.checked; store.set(s2 => voidInvoice(s2, id, a.el.querySelector('[data-r]').value.trim(), { keepPayment: keep }), { undo: 'تم إلغاء الفاتورة' }); },
        });
      });
    },
  };
}

export function register() { route('invoices', invoices); route('inv', invView); }
