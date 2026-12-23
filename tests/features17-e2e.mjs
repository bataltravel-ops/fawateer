// v17: exchange inside the invoice, resellable/damaged returns, print choice per invoice,
// invoice print switches, detailed daily PDF with what is left in the car, send-report page and 9 PM banner, Excel export.
import { createRequire } from 'module';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const APP = process.env.APP_URL || 'http://localhost:8080/';
const SHOTS = new globalThis.URL('../screenshots/', import.meta.url).pathname;
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: Number(process.env.SCALE || 1), locale: 'ar' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/bluetooth|Bluetooth/.test(m.text())) errors.push(m.text()); });
const shot = n => page.screenshot({ path: SHOTS + 'v17-' + n + '.png', fullPage: true });
const wait = ms => page.waitForTimeout(ms);
const closeSheets = async () => { for (const b of await page.$$('.sheet.show [data-x=cancel]')) await b.click().catch(() => {}); await wait(400); };

// a fixed evening clock: 21:30 today
const d0 = new Date(); const pad = n => String(n).padStart(2, '0');
const today = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;
await page.clock.install({ time: new Date(today + 'T21:30:00') });

await page.goto(APP); await page.waitForSelector('.tabbar a');
await page.evaluate(async ({ today }) => {
  localStorage.removeItem('invoiceDraft'); localStorage.removeItem('reportSent');
  const app = await import('/js/app.js');
  const S = await import('/js/core/state.js');
  app.store.set(s => {
    s = S.setSettings(s, { storeName: 'مؤسسة النور', rate: 10000, nextInvoiceNo: 50 });
    s = { ...s, products: [{ id: 'k55', brand: 'قرقش', name: 'شيبس', weight: '55 غ', flavor: 'جبنة', unit: 'كرتونة', priceUSD: 5, active: true, u: 1 },
      { id: 'b1', brand: 'بكراتي', name: 'صمون', unit: 'قطعة', priceUSD: 0.25, active: true, u: 1 }],
      customers: [{ id: 'c1', name: 'سوبر ماركت الأمل', openingUSD: 20, openingSYP: 0, u: 1 }] };
    return S.addMoves(s, [{ date: today + 'T08:00:00', type: 'load', productId: 'k55', qty: 10 }, { date: today + 'T08:00:00', type: 'load', productId: 'b1', qty: 30 }]);
  });
}, { today });
await page.reload(); await page.waitForSelector('.tabbar a');

// banner after 9 PM? not yet: no invoice today
assert.equal(await page.isVisible('.report-banner:not(.backup)'), false);

// car page: no exchange tile any more
await page.goto(APP + '#/car'); await wait(300);
assert.equal(await page.$('[data-act=exchange]'), null, 'exchange tile removed');
assert.ok(await page.$('[data-act=damage]'));

// 1. invoice: cash customer + exchange is refused
await page.goto(APP + '#/invoice'); await wait(300);
await page.click('[data-cust]'); await wait(400); await page.click('.sheet.show [data-cash]'); await wait(400);
await page.click('[data-toggle-exch]'); await wait(200);
assert.match(await page.textContent('#view'), /التبديل يحتاج اختيار عميل/);
await page.click('[data-list=exch] [data-pid=k55] [data-d="1"]'); await wait(200);
await page.click('[data-save]'); await wait(450);
await page.click('.sheet.show [data-x=done]'); await wait(300);
assert.match(await page.textContent('.toast'), /اختر العميل للتبديل/);
await closeSheets();
await page.click('[data-clear]'); await wait(300);

// 2. real invoice: sale 3, exchange 2 (marked damaged), return 1 (resellable, the default)
await page.click('[data-cust]'); await wait(400); await page.click('.sheet.show [data-id=c1]'); await wait(400);
for (let i = 0; i < 3; i++) await page.click('[data-list=sale] [data-pid=k55] [data-d="1"]');
await page.click('[data-toggle-exch]'); await wait(200);
await page.click('[data-list=exch] [data-pid=k55] [data-d="1"]'); await wait(200);
await page.click('[data-list=exch] [data-pid=k55] [data-d="1"]'); await wait(200);
assert.match(await page.textContent('[data-list=exch]'), /في السيارة: 10/);
await page.click('[data-cond=exch][data-pid=k55]'); await wait(100);
assert.equal(await page.textContent('[data-cond=exch][data-pid=k55]'), 'تالف');
await page.click('[data-toggle-ret]'); await wait(200);
assert.equal(await page.isVisible('[data-cond=ret][data-pid=b1]'), false, 'no condition button at 0');
// a quantity typed by hand also shows the condition button
await page.fill('[data-list=ret] [data-step=ret][data-pid=b1] .q', '2'); await wait(150);
assert.equal(await page.isVisible('[data-cond=ret][data-pid=b1]'), true, 'condition button after typing');
await page.fill('[data-list=ret] [data-step=ret][data-pid=b1] .q', '0'); await wait(150);
assert.equal(await page.isVisible('[data-cond=ret][data-pid=b1]'), false);
await page.click('[data-list=ret] [data-pid=k55] [data-d="1"]'); await wait(200);
assert.equal(await page.textContent('[data-cond=ret][data-pid=k55]'), 'صالح للبيع');
assert.equal(await page.textContent('[data-exchcount]'), '2 قطعة');
await page.fill('[data-note]', 'ملاحظة طويلة: ' + 'يدفع العميل الباقي في الزيارة القادمة مع الطلبية الجديدة '.repeat(5));
await shot('invoice-exchange');
await page.click('[data-save]'); await wait(450);
assert.equal(await page.textContent('.sheet.show [data-c].on'), (await page.evaluate(async () => (await import('/js/app.js')).store.get().settings.printCopies)) === 'SYP' ? 'ل.س فقط' : 'الاثنان');
await page.click('.sheet.show [data-c=SYP]');
await shot('checkout-copies');
await page.click('.sheet.show [data-full=none]'); await wait(100);
await page.click('.sheet.show [data-x=done]'); await wait(1500);
assert.equal(await page.$$eval('.sheet.show .receipt-preview canvas', c => c.length), 1, 'SYP copy only');
await page.screenshot({ path: SHOTS + 'v17-receipt-syp.png' });
await closeSheets();

const inv = await page.evaluate(async () => (await import('/js/app.js')).store.get().invoices.at(-1));
assert.deepEqual(inv.exchanges.map(l => [l.productId, l.qty, l.damaged, 'priceUSD' in l]), [['k55', 2, true, false]]);
assert.deepEqual(inv.returns.map(l => [l.qty, l.damaged]), [[1, false]]);
const stock = await page.evaluate(async today => (await import('/js/core/inventory.js')).stockAt((await import('/js/app.js')).store.get(), today + 'T23:59:59'), today);
assert.deepEqual(stock.k55, { good: 10 - 3 + 1 - 2, damaged: 2 });

// 3. invoice view: exchange section, condition, 3 print buttons
assert.match(page.url(), /#\/inv\//);
const iv = await page.textContent('#view');
assert.match(iv, /تبديل \(بدون قيمة\)/); assert.match(iv, /صالح للبيع \(عاد إلى السيارة\)/); assert.match(iv, /تالف \(يُسلَّم للمستودع\)/);
assert.equal((await page.$$('[data-print]')).length, 3);
await shot('invoice-view');
await page.click('[data-print=USD]'); await wait(1500);
assert.equal(await page.$$eval('.sheet.show .receipt-preview canvas', c => c.length), 1, 'USD copy only');
await page.screenshot({ path: SHOTS + 'v17-receipt-usd.png' });
await closeSheets();
await page.click('[data-preview]'); await wait(1200);
assert.equal(await page.$$eval('.sheet.show .receipt-preview canvas', c => c.length), 2, 'preview shows both');
await closeSheets();

// 4. settings switches: rate on the SYP invoice (off by default), balance (on by default)
await page.goto(APP + '#/printer'); await wait(400);
const flags = await page.$$eval('[data-flag]', l => l.map(c => [c.dataset.flag, c.checked]));
assert.deepEqual(flags, [['showBalance', true], ['showRateSYP', false]]);
await page.click('[data-flag=showRateSYP]'); await wait(200);
assert.equal(await page.evaluate(async () => (await import('/js/app.js')).store.get().settings.showRateSYP), true);
await shot('settings');

// SYP balance: earlier $20 debt + this invoice's remaining, all in SYP
const balSYP = await page.evaluate(async () => {
  const { balanceSYP } = await import('/js/receipt.js');
  const { totalsUSD, totalsSYP } = await import('/js/core/invoice.js');
  const st = (await import('/js/app.js')).store.get(), i = st.invoices.at(-1);
  return balanceSYP({ usd: 30, syp: 0 }, i, totalsUSD(i), totalsSYP(i, 1), 1);
});
assert.equal(balSYP, 300000);

// 5. after 9 PM with an invoice today: banner, send-report page builds the PDF
await page.goto(APP + '#/reports'); await wait(300);
assert.equal(await page.isVisible('.report-banner:not(.backup)'), true);
await page.click('.report-banner:not(.backup)'); await wait(300);
await page.waitForSelector('[data-send]:not([disabled])', { timeout: 20000 });
assert.equal(await page.textContent('[data-send]'), 'إرسال التقرير عبر واتساب');
assert.match(await page.textContent('#view'), /الاختصارات/);
await shot('send-report');

// 6. detailed daily PDF pages (saved as images to look at)
const pages = await page.evaluate(async today => {
  const { dailyPages } = await import('/js/report-pdf.js');
  const ps = dailyPages((await import('/js/app.js')).store.get(), today);
  return ps.map(c => c.toDataURL('image/png'));
}, today);
const fs = await import('node:fs');
pages.forEach((u, i) => fs.writeFileSync(SHOTS + `v17-daily-${i + 1}.png`, Buffer.from(u.split(',')[1], 'base64')));
assert.ok(pages.length >= 1);

// 7. Excel files
await page.goto(APP + '#/reports'); await wait(300);
const dl = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
await page.click('[data-xls=day]'); await dl;

// 8. customer analysis shows the split
await page.goto(APP + '#/cust-an/c1'); await wait(400);
const an = await page.textContent('#view');
assert.match(an, /مرتجع 1 · تبديل 2/);

// 9. backup reminder (sync off, invoices exist, no backup yet) and it goes away after a backup
await page.goto(APP + '#/invoices'); await wait(300);
assert.equal(await page.isVisible('.report-banner.backup'), true, 'backup reminder');
await page.evaluate(() => localStorage.setItem('lastBackupAt', String(Date.now())));
await page.goto(APP + '#/car'); await wait(300);
assert.equal(await page.isVisible('.report-banner.backup'), false);

assert.deepEqual(errors, []);
await browser.close();
console.log('V17 E2E OK');
