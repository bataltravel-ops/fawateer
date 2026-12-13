import { h, route, store, today, render, toast, sheet, num, nowISO, go } from '../app.js';
import { cashBook, EXPENSE_KINDS } from '../core/cash.js';
import { addExpense, voidExpense } from '../core/state.js';
import { fmtUSD, fmtSYP, usd2 } from '../core/money.js';
import { printOrShare } from './print-flow.js';
import { drawCashBook } from '../receipt.js';

// Cash book: money received and paid out, in order, with running totals. #/cash/<from>/<to>
function cash(from, to) {
  const st = store.get();
  from = from || today(); to = to && to >= from ? to : from;
  const { rows, totals: t } = cashBook(st, from, to);
  const one = from === to;
  const money = (usd, syp) => [usd ? (usd > 0 ? '+' : '−') + fmtUSD(Math.abs(usd)) : '', syp ? (syp > 0 ? '+' : '−') + fmtSYP(Math.abs(syp)) : ''].filter(Boolean);
  return {
    title: 'الحركة المالية', back: 'reports', backLabel: 'التقارير', tab: 'reports',
    html: h`<div class="group" style="margin-bottom:14px">
        <div class="field"><label>من</label><input type="date" class="ltr" value="${from}" data-from max="${today()}"></div>
        <div class="field"><label>إلى</label><input type="date" class="ltr" value="${to}" data-to max="${today()}"></div></div>
      <div class="cards">
        <div class="card"><div class="k">المقبوض</div><div class="v" style="color:var(--green)">${fmtUSD(t.inUSD)}</div><div class="v2">${fmtSYP(t.inSYP)}</div></div>
        <div class="card"><div class="k">المدفوع</div><div class="v" style="color:var(--red)">${fmtUSD(t.outUSD)}</div><div class="v2">${fmtSYP(t.outSYP)}</div></div>
      </div>
      <div class="cards" style="grid-template-columns:1fr;margin-top:10px">
        <div class="card"><div class="k">الصافي (المتبقي معك)</div><div class="v">${fmtUSD(t.netUSD)}</div><div class="v2">${fmtSYP(t.netSYP)}</div></div></div>
      <div class="btn-row"><button class="btn secondary" data-add="warehouse">+ دفع للمستودع</button><button class="btn secondary" data-add="expense">+ مصروف</button></div>
      <p class="section-h">الحركات بالتسلسل (${rows.length})</p>
      ${rows.length ? h`<div class="group">${rows.map((r, i) => h`
        <button class="row" data-i="${i}" style="width:100%;text-align:start"><span class="grow"><span class="title">${r.label}</span>
          <span class="sub num">${one ? r.date.slice(11, 16) : r.date.slice(8, 10) + '/' + r.date.slice(5, 7) + ' ' + r.date.slice(11, 16)} · الرصيد ${fmtUSD(r.balUSD)}${r.balSYP ? ' · ' + fmtSYP(r.balSYP) : ''}</span></span>
          <span style="text-align:end">${money(r.usd, r.syp).map(m => h`<span class="badge num" style="display:block;color:var(${m[0] === '+' ? '--green' : '--red'})">${m}</span>`)}</span></button>`)}</div>`
        : h`<div class="empty">لا توجد حركة مالية في ${one ? 'هذا اليوم' : 'هذه الفترة'}</div>`}
      <p class="section-f">المقبوض = النقد المدفوع مع الفواتير + دفعات الديون. المدفوع = ما دفعته للمستودع أو كمصروف. اضغط على أي حركة لفتحها.</p>
      <div class="btn-row"><button class="btn" data-print>طباعة</button><button class="btn secondary" data-pdf>تقرير PDF</button></div>`,
    mount(main) {
      const f = main.querySelector('[data-from]'), tt = main.querySelector('[data-to]');
      const upd = () => { const a = f.value || today(); let b = tt.value || a; if (b < a) b = a; go(`cash/${a}/${b}`); };
      f.onchange = upd; tt.onchange = upd;
      main.querySelectorAll('[data-add]').forEach(b => b.onclick = () => expenseSheet(b.dataset.add));
      main.querySelectorAll('[data-i]').forEach(b => b.onclick = () => {
        const r = rows[+b.dataset.i];
        if (r.kind === 'invoice') go('inv/' + r.ref.id);
        else if (r.kind === 'payment') go('customer/' + r.ref.customerId);
        else expenseActions(r.ref);
      });
      main.querySelector('[data-print]').onclick = () => printOrShare({ draw: s => [drawCashBook(cashBook(s, from, to), from, to, s)], name: `cash-${from}`, title: 'الحركة المالية' });
      const pdf = main.querySelector('[data-pdf]');
      pdf.onclick = async () => {
        if (pdf.disabled) return; pdf.disabled = true; const label = pdf.textContent; pdf.textContent = 'جاري التجهيز…';
        try { const m = await import('../report-pdf.js'); await m.shareCash(store.get(), from, to); }
        catch (e) { console.error(e); toast('تعذّر إنشاء التقرير: ' + (e?.message || e), true); }
        finally { pdf.disabled = false; pdf.textContent = label; }
      };
    },
  };
}

function expenseSheet(kind) {
  sheet({
    title: EXPENSE_KINDS[kind], doneLabel: 'حفظ',
    html: h`<div class="group">
        <div class="field"><label>دولار</label><input data-usd class="ltr" inputmode="decimal" placeholder="0.00"><span class="suffix">$</span></div>
        <div class="field"><label>ليرة سورية</label><input data-syp class="ltr" inputmode="decimal" placeholder="0"><span class="suffix">ل.س</span></div>
        <div class="field"><label>${kind === 'warehouse' ? 'ملاحظة' : 'البيان'}</label><input data-note placeholder="${kind === 'warehouse' ? 'اختياري' : 'مثال: بنزين، غداء، صيانة'}"></div></div>
      <p class="section-f">يُخصم من النقد الذي معك ويظهر في الحركة المالية.</p>`,
    mount(a) { setTimeout(() => a.el.querySelector('[data-usd]').focus(), 350); },
    done(a) {
      const usd = usd2(num(a.el.querySelector('[data-usd]').value)), syp = Math.round(num(a.el.querySelector('[data-syp]').value));
      if (usd <= 0 && syp <= 0) { toast('أدخل المبلغ', true); return false; }
      const note = a.el.querySelector('[data-note]').value.trim();
      store.set(s => addExpense(s, { date: nowISO(), kind, usd, syp, note }), { undo: `تم تسجيل ${EXPENSE_KINDS[kind]}` });
    },
  });
}

function expenseActions(e) {
  sheet({
    title: EXPENSE_KINDS[e.kind] || 'مصروف', cancelLabel: 'إغلاق',
    html: h`<div class="hero"><div class="amt" style="color:var(--red)">${[e.usd ? fmtUSD(e.usd) : '', e.syp ? fmtSYP(e.syp) : ''].filter(Boolean).join(' + ')}</div>
        <div class="cap num">${e.date.slice(0, 10)} ${e.date.slice(11, 16)}${e.note ? ' · ' + e.note : ''}</div></div>
      <p class="section-h">إلغاء (إذا كان خاطئاً)</p>
      <div class="group"><div class="field"><input data-r placeholder="سبب الإلغاء"></div><button class="row danger" data-void>إلغاء هذا المبلغ</button></div>`,
    mount(a) {
      a.el.querySelector('[data-void]').onclick = () => { store.set(s => voidExpense(s, e.id, a.el.querySelector('[data-r]').value.trim()), { undo: 'تم الإلغاء' }); a.close(); };
    },
  });
}

export function register() { route('cash', cash); }
