import { h, raw, sheet, store, toast, icons } from '../app.js';
import * as printer from '../printer.js';
import { drawInvoice, drawPayment, loadLogo } from '../receipt.js';

// Print an invoice (two copies: SYP then USD) or a payment receipt; fall back to sharing images.
// Any other printout (reports): pass draw(state) -> [canvas], a file name and a title.
export async function printOrShare({ invoice, payment, draw, name, title, copies: chosen, previewOnly = false }) {
  const st = store.get();
  if (st.settings.logo) await loadLogo(st.settings);
  // copies printed for an invoice: both (SYP then USD), or one of them (half the time to send). Preview shows both.
  const copies = previewOnly ? 'both' : chosen || st.settings.printCopies || 'both';
  const canvases = draw ? draw(st) : invoice ? ['SYP', 'USD'].filter(c => copies === 'both' || copies === c).map(c => drawInvoice(invoice, st, c)) : [drawPayment(payment, st)];
  const base = draw ? name || 'report' : invoice ? `invoice-${invoice.no}` : 'payment';
  const helper = printer.getMode() === 'share';
  if (!previewOnly && helper && await printer.shareJoined(canvases, base)) return;
  if (!previewOnly && !helper && printer.isSupported()) {
    toast('جاري الطباعة…');
    try { await printer.printCanvases(canvases); toast('تمت الطباعة ✓'); return; }
    catch (e) { toast(printer.errorText(e), true); }
  }
  const api = sheet({
    title: draw ? title || 'تقرير' : invoice ? `فاتورة #${invoice.no}` : 'إيصال دفعة', cancelLabel: 'إغلاق',
    html: h`<div class="btn-row">
        ${helper ? h`<button class="btn" data-helper>طباعة عبر التطبيق المساعد</button>` : ''}
        ${!helper && printer.isSupported() ? h`<button class="btn" data-print>${raw(icons.printer.replace('<svg', '<svg style="width:20px;height:20px;vertical-align:-4px;margin-inline-end:6px"'))}طباعة</button>` : ''}
        <button class="btn secondary" data-share>مشاركة كصورة</button></div>
      ${helper || printer.isSupported() ? '' : h`<p class="section-f" style="text-align:center">للطباعة المباشرة افتح التطبيق من متصفح Bluefy.</p>`}
      <div class="receipt-preview" data-prev></div>`,
    mount(a) {
      const prev = a.el.querySelector('[data-prev]');
      canvases.forEach(c => prev.appendChild(c));
      a.el.querySelector('[data-share]').onclick = () => printer.shareCanvases(canvases, base);
      a.el.querySelector('[data-helper]')?.addEventListener('click', async () => { if (!await printer.shareJoined(canvases, base)) toast('تعذّر فتح نافذة المشاركة', true); });
      a.el.querySelector('[data-print]')?.addEventListener('click', async () => {
        toast('جاري الطباعة…');
        try { await printer.printCanvases(canvases); toast('تمت الطباعة ✓'); a.close(); } catch (e) { toast(printer.errorText(e), true); }
      });
    },
  });
  return api;
}
