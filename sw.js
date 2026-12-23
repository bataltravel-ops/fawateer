const CACHE = 'fawateer-v18'; // bump on every release so all files update together
const FILES = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  'js/app.js', 'js/db.js', 'js/icons.js', 'js/printer.js', 'js/receipt.js',
  'js/core/money.js', 'js/core/invoice.js', 'js/core/ledger.js', 'js/core/inventory.js', 'js/core/state.js', 'js/core/escpos.js', 'js/core/merge.js', 'js/core/watermark.js', 'js/core/syncengine.js', 'js/core/undo.js', 'js/core/brands.js', 'js/core/pdf.js', 'js/core/cash.js', 'js/core/analysis.js', 'js/report-pdf.js', 'js/sync.js',
  'js/ui/settings.js', 'js/ui/products.js', 'js/ui/customers.js', 'js/ui/invoice.js', 'js/ui/invoices.js', 'js/ui/car.js', 'js/ui/reports.js', 'js/ui/print-flow.js', 'js/ui/cash.js', 'js/ui/analysis.js', 'js/ui/send-report.js', 'js/core/export.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
// stale-while-revalidate: open instantly from cache (works offline), refresh the cache in the background
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(res => { if (res.ok) c.put(e.request, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  }));
});
