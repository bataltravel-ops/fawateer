// Two phones syncing through a fake GitHub API. Run with the app served: APP_URL=... node tests/sync-e2e.mjs
import { createRequire } from 'module';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const APP = process.env.APP_URL || 'http://localhost:8080/';
const SHOTS = new globalThis.URL('../screenshots/', import.meta.url).pathname;

const files = {}; let n = 0;
async function fakeGitHub(route) {
  const req = route.request(), url = new globalThis.URL(req.url());
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const json = (status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!/Bearer good/.test(req.headers().authorization || '')) return json(401, { message: 'Bad credentials' });
  const m = url.pathname.match(/^\/repos\/[^/]+\/[^/]+(\/contents\/data(?:\/(.+))?)?$/);
  if (!m) return json(404, {});
  if (!m[1]) return json(200, { private: true, permissions: { push: true } });
  const name = m[2];
  if (!name) return Object.keys(files).length ? json(200, Object.entries(files).map(([k, v]) => ({ type: 'file', name: k, sha: v.sha }))) : json(404, {});
  if (req.method() === 'GET') return files[name] ? route.fulfill({ status: 200, headers: cors, body: files[name].text }) : json(404, {});
  if (req.method() === 'PUT') {
    const b = JSON.parse(req.postData());
    if ((files[name]?.sha ?? null) !== (b.sha ?? null)) return json(409, { message: 'conflict' });
    files[name] = { text: Buffer.from(b.content, 'base64').toString('utf8'), sha: 's' + (++n) };
    return json(200, { content: { sha: files[name].sha } });
  }
}

const browser = await chromium.launch();
async function phone() {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  await ctx.route('https://api.github.com/**', fakeGitHub);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(APP); await page.waitForSelector('.tabbar a');
  page.errors = errors;
  return page;
}
const getState = p => p.evaluate(async () => (await import('/js/app.js')).store.get());
const connect = async (p, token) => {
  await p.goto(APP + '#/sync'); await p.waitForTimeout(200);
  await p.fill('[data-token]', token); await p.click('[data-connect]'); await p.waitForTimeout(1500);
};

const A = await phone(), B = await phone();
// wrong key is refused with a message
await connect(A, 'bad');
assert.match(await A.locator('.toast').textContent(), /المفتاح/);
await connect(A, 'good');
// phone A adds a product
await A.goto(APP + '#/products'); await A.click('[data-add2]'); await A.waitForTimeout(400);
await A.fill('.sheet.show [data-f=name]', 'برغر'); await A.fill('.sheet.show [data-f=priceUSD]', '1.85');
await A.click('.sheet.show [data-x=done]'); await A.waitForTimeout(4500); // debounce 3s + upload
assert.ok(files['master.json'], 'uploaded');
// phone B connects and receives it
await connect(B, 'good');
assert.deepEqual((await getState(B)).products.map(p => p.name), ['برغر']);
// phone B adds a customer; phone A gets it on "sync now"
await B.goto(APP + '#/customers'); await B.click('[data-add]'); await B.waitForTimeout(400);
await B.fill('.sheet.show [data-f=name]', 'محل السلام'); await B.click('.sheet.show [data-x=done]'); await B.waitForTimeout(4500);
await A.goto(APP + '#/sync'); await A.click('[data-now]'); await A.waitForTimeout(1500);
assert.deepEqual((await getState(A)).customers.map(c => c.name), ['محل السلام']);
await A.screenshot({ path: SHOTS + '18-sync.png' });
await A.goto(APP + '#/customers'); await A.waitForTimeout(300);
await A.screenshot({ path: SHOTS + '19-synced-customers.png' });
assert.deepEqual([...A.errors, ...B.errors], []);
await browser.close();
console.log('SYNC E2E OK');
