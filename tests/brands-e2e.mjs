// Brands end to end: Bakaratti by the piece, Karkish by the carton in 3 sizes, one invoice with both.
import { createRequire } from 'module';
import assert from 'node:assert/strict';
import fs from 'fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const APP = process.env.APP_URL || 'http://localhost:8080/';
const SHOTS = new globalThis.URL('../screenshots/', import.meta.url).pathname;
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: Number(process.env.SCALE || 1), locale: 'ar' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const shot = n => page.screenshot({ path: SHOTS + 'b-' + n + '.png' });
const wait = ms => page.waitForTimeout(ms);
const state = () => page.evaluate(async () => (await import('/js/app.js')).store.get());
const done = async () => { await page.click('.sheet.show [data-x=done]'); await wait(450); };

await page.goto(APP); await page.waitForSelector('.tabbar a');
await page.goto(APP + '#/settings');
await page.fill('[data-k=storeName]', 'مؤسسة النور للتوزيع'); await page.dispatchEvent('[data-k=storeName]', 'change');
await page.fill('[data-k=rate]', '110'); await page.dispatchEvent('[data-k=rate]', 'change');

// Bakaratti: new brand, sold by the piece
await page.goto(APP + '#/products'); await wait(200);
await page.click('[data-add]'); await wait(300);
await page.selectOption('.sheet.show [data-brand]', '__new__');
await page.fill('.sheet.show [data-f=newBrand]', 'بكراتي');
await page.fill('.sheet.show [data-f=name]', 'صمون عادي');
await page.click('.sheet.show [data-u="قطعة"]');
await page.fill('.sheet.show [data-f=priceUSD]', '0.25');
await done();
await page.click('[data-add]'); await wait(300);
assert.equal(await page.inputValue('.sheet.show [data-brand]'), 'بكراتي', 'brand prefilled from last product');
await page.fill('.sheet.show [data-f=name]', 'صمون بالسمسم');
await page.fill('.sheet.show [data-f=priceUSD]', '0.3');
await done();

// Karkish: new brand, carton, 3 sizes x 2 flavors
await page.click('[data-add]'); await wait(300);
await page.selectOption('.sheet.show [data-brand]', '__new__');
await page.fill('.sheet.show [data-f=newBrand]', 'قرقش');
await page.fill('.sheet.show [data-f=name]', 'شيبس');
await page.fill('.sheet.show [data-f=weight]', '55 غ');
await page.fill('.sheet.show [data-f=flavor]', 'جبنة');
await page.click('.sheet.show [data-u="كرتونة"]');
assert.equal(await page.isVisible('.sheet.show [data-f=perCarton]'), true, 'pieces per carton shown for cartons');
await page.fill('.sheet.show [data-f=perCarton]', '24');
await page.fill('.sheet.show [data-f=priceUSD]', '4.8');
assert.match(await page.textContent('.sheet.show [data-pricelabel]'), /سعر الكرتونة/);
assert.match(await page.textContent('.sheet.show [data-syp]'), /سعر القطعة: \$0.20/);
await shot('01-product-form');
await done();
for (const [w, f, price, per] of [['55 غ', 'كاتشب'], ['145 غ', 'جبنة', '6', '12'], ['145 غ', 'ملح وخل'], ['165 غ', 'شطة', '6.6', '12']]) {
  await page.click('[data-add]'); await wait(300);
  assert.equal(await page.inputValue('.sheet.show [data-f=name]'), 'شيبس');
  assert.equal(await page.inputValue('.sheet.show [data-f=flavor]'), '', 'flavor left empty');
  await page.fill('.sheet.show [data-f=weight]', w);
  await page.fill('.sheet.show [data-f=flavor]', f);
  if (price) { await page.fill('.sheet.show [data-f=priceUSD]', price); await page.fill('.sheet.show [data-f=perCarton]', per); }
  await done();
}
// duplicate is refused
await page.click('[data-add]'); await wait(300);
await page.fill('.sheet.show [data-f=flavor]', 'شطة');
await page.click('.sheet.show [data-x=done]'); await wait(300);
assert.match(await page.textContent('.toast'), /موجودة مسبقاً/);
await page.click('.sheet.show [data-x=cancel]'); await wait(400);
let st = await state();
assert.equal(st.products.length, 7);
assert.deepEqual(await page.$$eval('#view .brand-h', els => els.map(e => e.textContent)), ['بكراتي', 'قرقش']);
await shot('02-products');

// load the car
await page.goto(APP + '#/car'); await wait(200);
await page.click('[data-act=load]'); await wait(300);
const rows = page.locator('.sheet.show [data-pid]');
for (let i = 0; i < 7; i++) await rows.nth(i).locator('.q').fill(i < 2 ? '100' : '10');
await shot('03-load-sheet');
await done();
await shot('04-car');

// invoice with both brands
await page.goto(APP + '#/invoice'); await wait(200);
await page.evaluate(async () => { const { store } = await import('/js/app.js'); const { upsert } = await import('/js/core/state.js'); store.set(s => upsert(s, 'customers', { name: 'سوبرماركت الأمانة', phone: '', area: '', discountPct: 0, special: {} })); });
await page.click('[data-cust]'); await wait(300);
await page.click('.sheet.show [data-id]'); await wait(400);
assert.deepEqual(await page.$$eval('[data-brandtab]', b => b.map(x => x.textContent.trim())), ['الكل', 'بكراتي', 'قرقش']);
await page.click('[data-brandtab="بكراتي"]'); await wait(200);
assert.equal(await page.locator('[data-list=sale] [data-step]').count(), 2, 'only Bakaratti shown');
await page.locator('[data-list=sale] [data-step]').nth(0).locator('.q').fill('30');
await page.click('[data-brandtab="قرقش"]'); await wait(200);
assert.deepEqual(await page.$$eval('[data-list=sale] .section-h', e => e.map(x => x.textContent.trim())), ['55 غ', '145 غ', '165 غ'], 'Karkish grouped by size');
await page.locator('[data-list=sale] [data-step]').nth(0).locator('[data-d="1"]').click();
await page.locator('[data-list=sale] [data-step]').nth(0).locator('[data-d="1"]').click();
await page.locator('[data-list=sale] [data-step]').nth(3).locator('[data-d="1"]').click();
await wait(100);
await shot('05-invoice-karkish-tab');
await page.click('[data-brandtab=all]'); await wait(200);
assert.match(await page.textContent('[data-brandtab="قرقش"]'), /\(3\)/, 'tab shows count');
await shot('06-invoice-all');
await page.click('[data-save]'); await wait(400);
await page.click('.sheet.show [data-x=done]'); await wait(1200);
const imgs = await page.$$eval('.receipt-preview canvas', cs => cs.map(c => c.toDataURL()));
imgs.forEach((d, i) => fs.writeFileSync(SHOTS + `b-receipt-${i ? 'usd' : 'syp'}.png`, Buffer.from(d.split(',')[1], 'base64')));
await page.click('.sheet.show [data-x=cancel]').catch(() => {}); await wait(400);
st = await state();
const inv = st.invoices.at(-1);
assert.ok(inv, 'invoice saved');
assert.deepEqual(inv.lines.map(l => [l.brand, l.name, l.qty]), [['بكراتي', 'صمون بالسمسم', 30], ['قرقش', 'شيبس جبنة 55 غ', 2], ['قرقش', 'شيبس ملح وخل 145 غ', 1]]);
await shot('07-invoice-view');

// reports split by brand
await page.goto(APP + '#/reports'); await wait(300);
assert.match(await page.textContent('#view'), /المبيعات حسب الماركة/);
await shot('08-reports');
const pages = await page.evaluate(async () => {
  const m = await import('/js/report-pdf.js'); const { store } = await import('/js/app.js');
  const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return m.dailyPages(store.get(), d).map(c => c.toDataURL('image/png'));
});
pages.forEach((d, i) => fs.writeFileSync(SHOTS + `b-report-${i + 1}.png`, Buffer.from(d.split(',')[1], 'base64')));
assert.deepEqual(errors, [], 'no page errors');
await browser.close();
console.log('BRANDS E2E OK');
