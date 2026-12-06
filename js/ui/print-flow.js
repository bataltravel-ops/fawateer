import { h, raw, sheet, store, toast, icons } from '../app.js';
import * as printer from '../printer.js';
import { drawInvoice, drawPayment, loadLogo } from '../receipt.js';

// Print an invoice (two copies: SYP then USD) or a payment receipt; fall back to sharing images.
export async function printOrShare({ invoice, payment, previewOnly = false }) {
  const st = store.get();
  if (st.settings.logo) await loadLogo(st.settings);
  const canvases = invoice ? [drawInvoice(invoice, st, 'SYP'), drawInvoice(invoice, st, 'USD')] : [drawPayment(payment, st)];
  const base = invoice ? `invoice-${invoice.no}` : 'payment';
  if (!previewOnly && printer.isSupported()) {
    toast('جاري الطباعة…');
    try { await printer.printCanvases(canvases); toast('تمت الطباعة ✓'); return; }
    catch (e) { toast(printer.errorText(e), true); }
  }
  const api = sheet({
    title: invoice ? `فاتورة #${invoice.no}` : 'إيصال دفعة', cancelLabel: 'إغلاق',
    html: h`<div class="btn-row">
        ${printer.isSupported() ? h`<button class="btn" data-print>${raw(icons.printer.replace('<svg', '<svg style="width:20px;height:20px;vertical-align:-4px;margin-inline-end:6px"'))}طباعة</button>` : ''}
        <button class="btn secondary" data-share>مشاركة كصورة</button></div>
      ${printer.isSupported() ? '' : h`<p class="section-f" style="text-align:center">للطباعة المباشرة افتح التطبيق من متصفح Bluefy.</p>`}
      <div class="receipt-preview" data-prev></div>`,
    mount(a) {
      const prev = a.el.querySelector('[data-prev]');
      canvases.forEach(c => prev.appendChild(c));
      a.el.querySelector('[data-share]').onclick = () => printer.shareCanvases(canvases, base);
      a.el.querySelector('[data-print]')?.addEventListener('click', async () => {
        toast('جاري الطباعة…');
        try { await printer.printCanvases(canvases); toast('تمت الطباعة ✓'); a.close(); } catch (e) { toast(printer.errorText(e), true); }
      });
    },
  });
  return api;
}
