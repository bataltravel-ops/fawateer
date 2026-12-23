// v15 screens: cash book + expenses, unload report, product detail, customer analysis, SYP payment split, renumber label.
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
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const shot = n => page.screenshot({ path: SHOTS + 'v15-' + n + '.png', fullPage: true });
const wait = ms => page.waitForTimeout(ms);
const done = async () => { await page.click('.sheet.show [data-x=done]'); await wait(450); };
const closeSheets = async () => { for (const b of await page.$$('.sheet.show [data-x=cancel]')) await b.click().catch(() => {}); await wait(400); };

await page.goto(APP); await page.waitForSelector('.tabbar a');
const today = await page.evaluate(async () => (await import('/js/app.js')).today());
const ago = n => { const d = new Date(today + 'T12:00:00'); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

// seed: products, a customer with 4 visits every 2 days (gives 10, 4 come back), loads, a sale without load, an old SYP debt
await page.evaluate(async ({ today, days }) => {
  const app = await import('/js/app.js');
  const S = await import('/js/core/state.js');
  app.store.set(s => {
    s = S.setSettings(s, { storeName: 'مؤسسة النور', rate: 100, nextInvoiceNo: 20 });
    s = { ...s, products: [
      { id: 'k55', brand: 'قرقش', name: 'شيبس', weight: '55 غ', flavor: 'جبنة', unit: 'كرتونة', perCarton: 24, priceUSD: 5, active: true, u: 1 },
      { id: 'b1', brand: 'بكراتي', name: 'صمون', unit: 'قطعة', priceUSD: 0.25, active: true, u: 1 }],
      customers: [{ id: 'c1', name: 'سوبر ماركت الأمل', openingUSD: 100, openingSYP: 100, u: 1 }] };
    const line = (productId, qty, priceUSD) => ({ productId, name: productId, unit: '', qty, priceUSD });
    days.forEach((d, i) => {
      s = S.addMoves(s, [{ date: d + 'T00:01:00', type: 'load', productId: 'k55', qty: 10 }]);
      s = S.addInvoice(s, { date: d + 'T00:02:00', customerId: 'c1', rate: 100, discountPct: 0, lines: [line('k55', 10, 5)], returns: i ? [line('k55', 4, 5)] : [], paidUSD: 10, paidSYP: 0 }).state;
    });
    s = S.addMoves(s, [{ date: today + 'T00:01:30', type: 'load', productId: 'k55', qty: 5 }]);
    s = S.addInvoice(s, { date: today + 'T00:03:00', customerId: 'c1', rate: 100, discountPct: 0, lines: [line('b1', 3, 0.25)], returns: [], paidUSD: 0, paidSYP: 500 }).state;
    s = S.addMoves(s, [{ date: today + 'T00:04:00', type: 'exchange', productId: 'k55', qty: 1, customerId: 'c1' }]);
    // renumbered invoice (as after a sync)
    s = { ...s, invoices: s.invoices.map((inv, i) => i === 1 ? { ...inv, renumberedFrom: inv.no - 1 } : inv) };
    return s;
  });
}, { today, days: [ago(6), ago(4), ago(2), today] });

// 4. SYP payment: SYP debt first, rest off USD at today's rate
await page.goto(APP + '#/customer/c1'); await wait(300);
await page.click('[data-pay]'); await wait(400);
await page.fill('.sheet.show [data-syp]', '150'); await page.dispatchEvent('.sheet.show [data-syp]', 'input');
const left = await page.textContent('.sheet.show [data-left]');
assert.match(left, /100 ل.س خُصمت من الدين بالليرة/); assert.match(left, /50 ل.س خُصمت من دين الدولار = \$0.50/);
await shot('payment-split');
await done(); await wait(800);
assert.equal(await page.isVisible('.sheet.show .receipt-preview canvas'), true, 'payment receipt shown');
await page.screenshot({ path: SHOTS + 'v15-payment-print.png' });
await closeSheets();

// 6. customer analysis
await page.goto(APP + '#/customer/c1'); await wait(300);
assert.match(await page.textContent('#view'), /تحليل المبيعات والمرتجع/);
await page.click('a[href="#/cust-an/c1"]'); await wait(400);
const an = await page.textContent('#view');
assert.match(an, /النصائح/); assert.match(an, /يرجع \d+%/);
await page.click('[data-prod=k55]'); await wait(200);
assert.equal(await page.isVisible('[data-detail=k55]'), true);
await shot('analysis');

// suggestion on the invoice screen
await page.evaluate(async () => { (await import('/js/ui/invoice.js')).startInvoiceFor('c1'); }); await wait(400);
assert.match(await page.textContent('#view'), /مقترح \d+/);
await shot('invoice-suggest');
await page.evaluate(() => localStorage.removeItem('invoiceDraft'));

// 1. renumber label
const ren = await page.evaluate(async () => (await import('/js/app.js')).store.get().invoices.find(i => i.renumberedFrom));
await page.goto(APP + '#/inv/' + ren.id); await wait(300);
assert.match(await page.textContent('#view'), new RegExp('طُبعت برقم #' + ren.renumberedFrom));

// 3. cash book with expenses
await page.goto(APP + '#/reports'); await wait(300);
await page.click(`a[href="#/cash/${today}/${today}"]`); await wait(400);
await page.click('[data-add=warehouse]'); await wait(400);
await page.fill('.sheet.show [data-usd]', '7'); await page.fill('.sheet.show [data-note]', 'دفعة للمستودع');
await done();
await page.click('[data-add=expense]'); await wait(400);
await page.fill('.sheet.show [data-syp]', '200'); await page.fill('.sheet.show [data-note]', 'بنزين');
await done();
const cash = await page.textContent('#view');
assert.match(cash, /دفع للمستودع · دفعة للمستودع/); assert.match(cash, /مصروف · بنزين/); assert.match(cash, /دفعة · سوبر ماركت الأمل/);
const t = await page.evaluate(async today => (await import('/js/core/cash.js')).cashBook((await import('/js/app.js')).store.get(), today).totals, today);
assert.equal(t.netUSD, 3); assert.equal(t.netSYP, 500 + 150 - 200);
await shot('cash');
await page.click('[data-print]'); await wait(800);
assert.equal(await page.isVisible('.sheet.show .receipt-preview canvas'), true, 'cash book printout shown');
await page.screenshot({ path: SHOTS + 'v15-cash-print.png' });
await closeSheets();
await page.goto(APP + '#/reports'); await wait(300);
assert.match(await page.textContent('#view'), /بعد خصم المدفوع/);

// 5. product detail from the inventory table
await page.click(`a[href="#/prod/k55/${today}"]`); await wait(400);
const pd = await page.textContent('#view');
assert.match(pd, /حسب العميل/); assert.match(pd, /سوبر ماركت الأمل/); assert.match(pd, /مبيع · سوبر ماركت الأمل/); assert.match(pd, /تبديل \(أخذنا تالفاً/);
await shot('product-day');

// 2. unload: everything to 0 (b1 sold without load -> corrected), report printed
await page.goto(APP + '#/car'); await wait(300);
await page.click('[data-act=unload]'); await wait(400);
assert.match(await page.textContent('.sheet.show'), /تصحيح/);
await shot('unload-sheet');
await done(); await wait(800);
assert.equal(await page.isVisible('.sheet.show .receipt-preview canvas'), true, 'unload report shown');
await page.screenshot({ path: SHOTS + 'v15-unload-print.png' });
await closeSheets();
const stock = await page.evaluate(async () => { const { stockAt } = await import('/js/core/inventory.js'); const { store } = await import('/js/app.js'); return stockAt(store.get(), '9999'); });
for (const [id, s] of Object.entries(stock)) assert.deepEqual(s, { good: 0, damaged: 0 }, id + ' is 0 after unload');
await page.goto(APP + '#/car'); await wait(300);
assert.match(await page.textContent('#view'), /طباعة تقرير آخر تفريغ/);
await page.click('[data-last-unload]'); await wait(800);
assert.equal(await page.isVisible('.sheet.show .receipt-preview canvas'), true);
await closeSheets();

assert.deepEqual(errors, []);
await browser.close();
console.log('V15 E2E OK');
