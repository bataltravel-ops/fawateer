import { h, route, store, toast, today, render, setBanner } from '../app.js';
import { daySales } from '../core/inventory.js';
import { fmtUSD, fmtSYP } from '../core/money.js';
import { dailyPdf, dailyName } from '../report-pdf.js';

// #/send-report: opened from the 9 PM reminder. The day's PDF is prepared as soon as the page opens,
// so one tap on the big button opens the share sheet (WhatsApp) at once.
const SENT = 'reportSent';
export const reportSentToday = () => localStorage.getItem(SENT) === today();

// after 9 PM, on a day with invoices, until the report is shared
export function reportDue(st) {
  if (new Date().getHours() < 21 || reportSentToday()) return false;
  const d = today();
  return st.invoices.some(i => !i.voided && i.date.slice(0, 10) === d);
}

export function reportBanner(st) {
  return reportDue(st) ? h`<a class="report-banner" href="#/send-report">🕘 لم ترسل تقرير اليوم بعد · <b>اضغط للإرسال</b></a>` : '';
}

let ready = null; // { file } of the PDF being shared

function view() {
  const st = store.get(), day = today(), s = daySales(st, day);
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const link = location.origin + location.pathname + '#/send-report';
  return {
    title: 'إرسال تقرير اليوم', back: 'reports', backLabel: 'التقارير', tab: 'reports',
    html: h`
      <div class="hero"><div class="cap">مبيعات اليوم (${s.invoices} فاتورة)</div><div class="amt">${fmtUSD(s.totalUSD)}</div>
        <div class="cap num">نقد مستلم: ${fmtUSD(s.cashUSD + s.paymentsUSD)} · ${fmtSYP(s.cashSYP + s.paymentsSYP)}</div>
        ${reportSentToday() ? h`<div style="margin-top:8px"><span class="pill green">أُرسل اليوم ✓</span></div>` : ''}</div>
      <button class="btn big-send" data-send disabled>جاري تحضير التقرير…</button>
      <p class="section-f">يفتح قائمة المشاركة: اختر واتساب ثم المحادثة. التقرير فيه كل الفواتير بالتفصيل والباقي في السيارة.</p>

      <p class="section-h">تذكير يومي الساعة 9 مساءً</p>
      <div class="group"><div class="row"><span class="grow" style="white-space:normal;line-height:1.7">
        من تطبيق <b>الاختصارات</b> (Shortcuts) في الآيفون:<br>
        1. اضغط <b>الأتمتة</b> في الأسفل، ثم <b>+</b> ثم <b>أتمتة شخصية جديدة</b> ثم <b>وقت من اليوم</b>.<br>
        2. اختر الساعة <b>9:00 م</b> و<b>يومياً</b>، ثم اختر <b>التشغيل بعد التأكيد</b> (أو اسأل قبل التشغيل)، ثم التالي.<br>
        ${standalone ? h`3. أضف إجراء <b>إظهار إشعار</b> واكتب: <b>أرسل تقرير فواتيري</b>. عند وصول الإشعار افتح أيقونة فواتيري: يظهر لك في الأعلى زر الإرسال.`
          : h`3. أضف إجراء <b>فتح عناوين URL</b> والصق الرابط المنسوخ من الزر في الأسفل، ثم تم.<br>
        كل يوم الساعة 9 يصلك إشعار، تضغط عليه فتفتح هذه الصفحة، وتضغط الزر الأخضر.`}
      </span></div>
      ${standalone ? '' : h`<button class="row action" data-copy>نسخ رابط هذه الصفحة</button>`}</div>
      <p class="section-f">وإذا فتحت التطبيق بعد الساعة 9 ولم ترسل التقرير، يظهر لك تنبيه في الأعلى.</p>`,
    mount(main) {
      const btn = main.querySelector('[data-send]');
      ready = null;
      const prep = async () => {
        try {
          // built afresh each time the page opens or the data changes (the page re-renders)
          const blob = await dailyPdf(store.get(), day);
          if (!btn.isConnected) return;
          ready = { file: new File([blob], dailyName(day), { type: 'application/pdf' }) };
          btn.disabled = false; btn.textContent = 'إرسال التقرير عبر واتساب';
        } catch (e) { btn.textContent = 'تعذّر تحضير التقرير'; toast(e.message || String(e), true); }
      };
      prep();
      btn.onclick = async () => {
        const file = ready?.file; if (!file) return;
        // straight from the tap: no awaiting before share(), Safari needs the tap to still be "fresh"
        if (navigator.canShare?.({ files: [file] })) {
          try { await navigator.share({ files: [file] }); localStorage.setItem(SENT, day); toast('تم ✓'); render(); }
          catch (e) { if (e.name !== 'AbortError') toast(e.message, true); }
        } else {
          const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
          document.body.appendChild(a); a.click(); a.remove(); localStorage.setItem(SENT, day);
        }
      };
      main.querySelector('[data-copy]')?.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(link); toast('تم نسخ الرابط'); } catch { prompt('انسخ الرابط:', link); }
      });
    },
  };
}

export function register() { route('send-report', view); setBanner(reportBanner); }
