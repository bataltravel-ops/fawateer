// End-to-end smoke test on an iPhone-sized viewport. Run: node tests/smoke.mjs (with app served on :8080)
import { createRequire } from 'module';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const APP = process.env.APP_URL || 'http://localhost:8080/';
const SHOTS = new globalThis.URL('../screenshots/', import.meta.url).pathname;
const scale = Number(process.env.SCALE || 1);

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: scale, locale: 'ar' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const shot = n => page.screenshot({ path: SHOTS + n + '.png' });
const sheetDone = () => page.click('.sheet.show [data-x=done]');
const wait = ms => page.waitForTimeout(ms);

await page.goto(APP);
await page.waitForSelector('.tabbar a');
assert.equal(await page.evaluate(() => !!navigator.bluetooth?.requestDevice), false);
await shot('01-empty-invoice');

// settings
await page.goto(APP + '#/settings');
await page.fill('[data-k=storeName]', 'مؤسسة النور للتوزيع'); await page.dispatchEvent('[data-k=storeName]', 'change');
await page.fill('[data-k=taxNo]', '123456789'); await page.dispatchEvent('[data-k=taxNo]', 'change');
await page.fill('[data-k=address]', 'دمشق - المزة'); await page.dispatchEvent('[data-k=address]', 'change');
await page.fill('[data-k=phone]', '0944 123 456'); await page.dispatchEvent('[data-k=phone]', 'change');
await page.fill('[data-k=rate]', '110'); await page.dispatchEvent('[data-k=rate]', 'change');
await page.fill('[data-k=nextInvoiceNo]', '250'); await page.dispatchEvent('[data-k=nextInvoiceNo]', 'change');
await page.fill('[data-k=commercialReg]', '12345'); await page.dispatchEvent('[data-k=commercialReg]', 'change');
await page.fill('[data-k=industrialReg]', '67890'); await page.dispatchEvent('[data-k=industrialReg]', 'change');
await page.setInputFiles('[data-logo]', new globalThis.URL('../icon-512.png', import.meta.url).pathname);
await page.waitForSelector('[data-logo-del]');
await wait(300);
await shot('02-settings');

// products
for (const [n, u, p] of [['سكر 1 كغ', 'كيس', '1.2'], ['زيت دوار الشمس 1 ل', 'علبة', '2.5'], ['رز مصري 5 كغ', 'كيس', '6'], ['شاي 500 غ', 'علبة', '3.75']]) {
  await page.goto(APP + '#/products');
  await page.click('[data-add]');
  await page.fill('.sheet.show [data-f=name]', n); await page.fill('.sheet.show [data-f=unit]', u); await page.fill('.sheet.show [data-f=priceUSD]', p);
  await sheetDone(); await wait(400);
}
await shot('03-products');

// customer with discount + opening debt + special price
await page.goto(APP + '#/customers');
await page.click('[data-add]');
await page.fill('.sheet.show [data-f=name]', 'سوبرماركت الأمانة');
await page.fill('.sheet.show [data-f=area]', 'المزة');
await page.fill('.sheet.show [data-f=discountPct]', '5');
await page.fill('.sheet.show [data-f=openingUSD]', '10');
await page.fill('.sheet.show [data-sp]:first-of-type >> nth=0', '');
await sheetDone(); await wait(400);

// load the car
await page.goto(APP + '#/car');
await page.click('[data-act=load]');
const steppers = page.locator('.sheet.show [data-pid]');
for (let i = 0; i < 4; i++) await steppers.nth(i).locator('.q').fill('20');
await sheetDone(); await wait(400);
await shot('04-car');

// invoice
await page.goto(APP + '#/invoice');
await page.click('[data-cust]');
await page.click('.sheet.show [data-id]'); await wait(400);
const sale = page.locator('[data-list=sale] [data-step]');
for (let i = 0; i < 10; i++) await sale.nth(0).locator('[data-d="1"]').click(); // رز? sorted by name
for (let i = 0; i < 4; i++) await sale.nth(1).locator('[data-d="1"]').click();
await sale.nth(1).locator('[data-d="-1"]').click();
await page.click('[data-toggle-ret]'); await wait(200);
await page.locator('[data-list=ret] [data-step]').nth(1).locator('[data-d="1"]').click();
await page.locator('[data-list=ret] [data-retprice]').nth(1).fill('2');
await page.fill('[data-note]', 'التسليم يوم الخميس\nالدفع نهاية الشهر');
await shot('05-invoice');
await page.click('[data-save]'); await wait(400);
await shot('06-payment');
await page.fill('.sheet.show [data-usd]', '10');
await page.fill('.sheet.show [data-syp]', '1100');
await sheetDone(); await wait(1200);
await shot('07-receipt-sheet');
// save receipt images
const imgs = await page.$$eval('.receipt-preview canvas', cs => cs.map(c => c.toDataURL()));
assert.equal(imgs.length, 2, 'two receipts (SYP + USD)');
assert.ok((await page.evaluate(async () => (await import('/js/app.js')).store.get().settings.logo)).startsWith('data:image/png'));
const fs = await import('fs');
imgs.forEach((d, i) => fs.writeFileSync(SHOTS + `receipt-${i ? 'usd' : 'syp'}.png`, Buffer.from(d.split(',')[1], 'base64')));
await page.click('.sheet.show [data-x=cancel]'); await wait(400);
await shot('08-invoice-view');

// state checks
const st = await page.evaluate(async () => (await import('/js/app.js')).store.get());
assert.equal(st.invoices.length, 1);
assert.equal(st.invoices[0].no, 250);
assert.deepEqual(st.invoices[0].lines.map(l => l.qty), [10, 3], 'each + tap counts once');
assert.deepEqual(st.invoices[0].returns.map(l => l.qty), [1]);
assert.equal(st.invoices[0].returns[0].priceUSD, 2, 'return price editable');
assert.equal(st.invoices[0].rounding, 1, 'rounding saved on invoice');
assert.equal(st.invoices[0].note, 'التسليم يوم الخميس\nالدفع نهاية الشهر', 'invoice note saved');
assert.match(await page.textContent('#view'), /التسليم يوم الخميس/, 'note shown on invoice view');
const { totalsUSD } = await import('../js/core/invoice.js');
const { balanceUSD } = await import('../js/core/ledger.js');
const t = totalsUSD(st.invoices[0]);
assert.equal(t.paid, 20);
assert.equal(balanceUSD(st, st.customers[0].id), Math.round((10 + t.total - 20) * 100) / 100);

// gift + payment + report
await page.goto(APP + '#/car');
await page.click('[data-act=gift]');
await page.locator('.sheet.show [data-pid]').nth(3).locator('[data-d="1"]').click();
await sheetDone(); await wait(400);
await page.goto(APP + '#/customers');
await page.click('a.row'); await wait(300);
await shot('09-customer');
await page.click('[data-pay]'); await wait(300);
await page.fill('.sheet.show [data-usd]', '5');
await page.click('.sheet.show [data-print]');
await sheetDone(); await wait(1000);
await page.click('.sheet.show [data-x=cancel]').catch(() => {}); await wait(400);
await page.goto(APP + '#/reports'); await wait(300);
await shot('10-reports');
const st2 = await page.evaluate(async () => (await import('/js/app.js')).store.get());
const { dayReport } = await import('../js/core/inventory.js');
const day = st2.invoices[0].date.slice(0, 10);
const rep = dayReport(st2, day);
const shai = rep.find(r => r.name.startsWith('شاي'));
assert.equal(shai.gift, 1);
assert.equal(shai.expected.good, 19);
assert.equal(st2.payments.length, 1);
await page.goto(APP + '#/car'); await wait(300);
await shot('11-car-after');
await page.goto(APP + '#/more'); await wait(200);
await shot('12-more');

// void the invoice keeping its payment; then void the mistaken payment
const balBefore = balanceUSD(st2, st2.customers[0].id);
await page.goto(APP + '#/inv/' + st2.invoices[0].id); await wait(300);
await page.click('[data-void]'); await wait(300);
await page.fill('.sheet.show [data-r]', 'خطأ');
await sheetDone(); await wait(400);
let st4 = await page.evaluate(async () => (await import('/js/app.js')).store.get());
assert.equal(st4.invoices[0].voided, true);
assert.equal(balanceUSD(st4, st4.customers[0].id), Math.round((10 - 20 - 5) * 100) / 100, 'payment kept after void');
await page.goto(APP + '#/customer/' + st4.customers[0].id); await wait(300);
await shot('14-customer-after-void');
await page.locator('[data-payid]').first().click(); await wait(300);
await page.fill('.sheet.show [data-r]', 'رقم خطأ');
await page.click('.sheet.show [data-void]'); await wait(400);
st4 = await page.evaluate(async () => (await import('/js/app.js')).store.get());
assert.equal(st4.payments.filter(p => p.voided).length, 1);
// physical count shows shortage
await page.goto(APP + '#/car'); await wait(200);
await page.click('[data-act=count]'); await wait(300);
await page.locator('.sheet.show [data-pid]').nth(3).locator('[data-d="-1"]').click();
assert.match(await page.locator('.sheet.show [data-diff]').nth(3).textContent(), /نقص 1/);
await sheetDone(); await wait(400);
await page.goto(APP + '#/reports'); await wait(300);
await shot('15-reports-after-count');

// customer with old debts in both currencies; SYP payment goes to the SYP debt first
await page.goto(APP + '#/customers');
await page.click('[data-add]');
await page.fill('.sheet.show [data-f=name]', 'بقالة الخير');
await page.fill('.sheet.show [data-f=openingUSD]', '20');
await page.fill('.sheet.show [data-f=openingSYP]', '150000');
await sheetDone(); await wait(400);
let st5 = await page.evaluate(async () => (await import('/js/app.js')).store.get());
const khair = st5.customers.find(c => c.name === 'بقالة الخير');
await page.goto(APP + '#/customer/' + khair.id); await wait(300);
await page.click('[data-pay]'); await wait(300);
await page.fill('.sheet.show [data-syp]', '50000');
assert.match(await page.locator('.sheet.show [data-left]').textContent(), /100,000/);
await sheetDone(); await wait(1000);
const payImg = await page.$$eval('.receipt-preview canvas', cs => cs.map(c => c.toDataURL()));
fs.writeFileSync(SHOTS + 'receipt-payment.png', Buffer.from(payImg[0].split(',')[1], 'base64'));
await page.click('.sheet.show [data-x=cancel]').catch(() => {}); await wait(400);
st5 = await page.evaluate(async () => (await import('/js/app.js')).store.get());
const { balances } = await import('../js/core/ledger.js');
assert.deepEqual(balances(st5, khair.id), { usd: 20, syp: 100000 });
await shot('16-customer-two-currency');
await page.goto(APP + '#/customers'); await wait(300);
await page.click('[data-seg=debt]'); await wait(300);
await shot('17-debtors');

// undo: a car load can be taken back from the toast
await page.goto(APP + '#/car'); await wait(300);
const movesBefore = (await page.evaluate(async () => (await import('/js/app.js')).store.get().moves.length));
await page.click('[data-act=load]');
await page.locator('.sheet.show [data-pid]').nth(0).locator('.q').fill('7');
await sheetDone(); await wait(500);
await shot('18-undo-toast');
await page.click('.toast .undo'); await wait(400);
let st6 = await page.evaluate(async () => (await import('/js/app.js')).store.get());
assert.equal(st6.moves.length, movesBefore, 'undo removed the load');
assert.ok(st6.deleted.length >= 1, 'tombstone kept for the other phone');
// tap a move to void it
await page.click('[data-act=load]');
await page.locator('.sheet.show [data-pid]').nth(0).locator('.q').fill('5');
await sheetDone(); await wait(500);
await page.locator('[data-move]').first().click(); await wait(300);
await page.fill('.sheet.show [data-r]', 'كمية خاطئة');
await sheetDone(); await wait(400);
st6 = await page.evaluate(async () => (await import('/js/app.js')).store.get());
assert.equal(st6.moves.at(-1).voided, true, 'move voided');
assert.equal(await page.locator('[data-move].voided').count(), 1);
await shot('19-car-voided-move');

// reports: sales card opens the day's invoices; PDF reports
await page.goto(APP + '#/reports'); await wait(300);
await page.click('a.card.link'); await wait(300);
assert.match(page.url(), /#\/dayinv\//);
assert.equal(await page.locator('#view a.row').count(), 1);
await shot('20-day-invoices');
await page.click('#view a.row'); await wait(300);
assert.match(page.url(), /#\/inv\//);
await page.goto(APP + '#/reports'); await wait(300);
for (const [sel, name] of [['[data-pdf-day]', 'report-daily'], ['[data-pdf-bal]', 'report-balances']]) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click(sel)]);
  const file = SHOTS + name + '.pdf'; await dl.saveAs(file);
  const head = fs.readFileSync(file).subarray(0, 8).toString('latin1');
  assert.equal(head, '%PDF-1.4', name);
}
const pages = await page.evaluate(async () => {
  const m = await import('/js/report-pdf.js'); const { store } = await import('/js/app.js');
  const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return [...m.dailyPages(store.get(), d), ...m.balancesPages(store.get())].map(c => c.toDataURL('image/png'));
});
pages.forEach((d, i) => fs.writeFileSync(SHOTS + `report-page-${i + 1}.png`, Buffer.from(d.split(',')[1], 'base64')));

// dark mode
await page.emulateMedia({ colorScheme: 'dark' });
await page.goto(APP + '#/invoice'); await wait(300);
await shot('13-dark-invoice');

// persistence
await page.reload(); await page.waitForSelector('.tabbar a');
const st3 = await page.evaluate(async () => (await import('/js/app.js')).store.get());
assert.equal(st3.invoices.length, 1, 'persisted after reload');

assert.deepEqual(errors, [], 'no page errors');
await browser.close();
console.log('SMOKE OK');
