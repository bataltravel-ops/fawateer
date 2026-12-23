import * as db from './db.js';
import { icons } from './icons.js';
import { setSettings } from './core/state.js';
import { mergeState } from './core/merge.js';
import { undoOps, applyUndo } from './core/undo.js';
import * as sync from './sync.js';

export const VERSION = 18; // keep equal to the number in sw.js CACHE

// ---------- HTML helper ----------
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Raw(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const out = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('') : (v === false || v == null) ? '' : esc(v);
export function h(strings, ...vals) {
  let s = strings[0];
  vals.forEach((v, i) => { s += out(v) + strings[i + 1]; });
  return new Raw(s);
}
export { icons };

// ---------- dates ----------
export function nowISO() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}
export const today = () => nowISO().slice(0, 10);
export function fmtDate(iso, withTime = true) {
  if (!iso) return '';
  const [d, t] = iso.split('T');
  const [y, m, dd] = d.split('-');
  return `${dd}/${m}/${y}` + (withTime && t ? ' ' + t.slice(0, 5) : '');
}
export const num = v => { const n = parseFloat(String(v).replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[٫,]/g, '.')); return isFinite(n) ? n : 0; };

// ---------- store ----------
let state = null;
export const store = {
  get: () => state,
  // undo: a message to show with a "تراجع" button that reverses exactly this change
  set(fn, { render: r = true, undo } = {}) {
    const prev = state;
    state = fn(state);
    db.save(state);
    if (state !== prev) sync.changed();
    if (r) render();
    if (undo && state !== prev) {
      const ops = undoOps(prev, state);
      if (ops.length) undoToast(undo, ops);
    }
  },
  replace(s) { state = s; db.save(state); sync.changed(); render(); },
};

// ---------- toast ----------
let toastTimer;
export function toast(msg, err = false, ms = 2200) {
  let el = document.querySelector('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
  el.textContent = msg; el.classList.toggle('err', err);
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// a toast with an undo button, kept for 6 seconds
export function undoToast(msg, ops) {
  toast(msg);
  const el = document.querySelector('.toast');
  const b = document.createElement('button'); b.className = 'undo'; b.textContent = 'تراجع';
  b.onclick = () => {
    clearTimeout(toastTimer); el.classList.remove('show');
    store.set(s => applyUndo(s, ops));
    toast('تم التراجع ↩︎');
  };
  el.append(b);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 6000);
}

// ---------- sheet ----------
let sheetStack = [];
export function sheet({ title, html, done, doneLabel = 'تم', cancelLabel = 'إلغاء', mount }) {
  const bd = document.createElement('div'); bd.className = 'backdrop';
  const sh = document.createElement('div'); sh.className = 'sheet'; sh.setAttribute('role', 'dialog');
  sh.innerHTML = `<div class="grab"></div><div class="sheet-head"><button data-x="cancel">${esc(cancelLabel)}</button><h2>${esc(title)}</h2>${done ? `<button class="done" data-x="done">${esc(doneLabel)}</button>` : '<span style="min-width:60px"></span>'}</div><div class="sheet-body">${out(html)}</div>`;
  document.body.append(bd, sh);
  requestAnimationFrame(() => { bd.classList.add('show'); sh.classList.add('show'); });
  const api = {
    el: sh.querySelector('.sheet-body'),
    close() {
      bd.classList.remove('show'); sh.classList.remove('show');
      setTimeout(() => { bd.remove(); sh.remove(); }, 320);
      sheetStack = sheetStack.filter(x => x !== api);
    },
    setBody(html) { api.el.innerHTML = out(html); },
  };
  sheetStack.push(api);
  bd.onclick = () => api.close();
  sh.querySelector('[data-x=cancel]').onclick = () => api.close();
  const d = sh.querySelector('[data-x=done]');
  let busy = false;
  if (d) d.onclick = async () => {
    if (busy) return; busy = true; d.disabled = true;
    try { if ((await done(api)) !== false) { api.close(); return; } }
    catch (e) { console.error(e); toast('خطأ: ' + (e?.message || e), true); }
    finally { busy = false; d.disabled = false; }
  };
  mount?.(api);
  return api;
}
export function confirmSheet(title, message, okLabel, danger = true) {
  return new Promise(resolve => {
    let ok = false;
    const api = sheet({ title, html: h`<p class="section-f" style="font-size:15px;padding:4px 24px 0">${message}</p>
      <button class="btn ${danger ? 'danger' : ''}" data-ok>${okLabel}</button>`,
      mount: a => { a.el.querySelector('[data-ok]').onclick = () => { ok = true; a.close(); resolve(true); }; } });
    const c = api.close; api.close = () => { c(); if (!ok) resolve(false); };
  });
}

// ---------- router ----------
const routes = {};
export function route(name, view) { routes[name] = view; }
export function go(path) { location.hash = '#/' + path; }
function parse() {
  const [name, ...params] = (location.hash.replace(/^#\/?/, '') || 'invoice').split('/').map(decodeURIComponent);
  return { name, params };
}

const TABS = [
  ['invoice', 'فاتورة', 'invoice'], ['customers', 'العملاء', 'people'], ['car', 'السيارة', 'truck'],
  ['reports', 'التقارير', 'chart'], ['more', 'المزيد', 'more'],
];

function syncChip() {
  const st = sync.getStatus();
  if (!st.on) return '';
  const map = { ok: ['var(--green)', '✓'], busy: ['var(--blue)', '⟳'], pending: ['var(--blue)', '⟳'], error: ['var(--red)', '!'], offline: ['var(--text2)', '—'] };
  const [color, mark] = map[st.state] || map.pending;
  return h`<button class="sync-chip ${st.state}" data-sync style="color:${color}" aria-label="المزامنة">${raw(icons.cloudSync)}<b>${mark}</b></button>`;
}

// refresh only the sync icon, so typing on the page is never interrupted
function updateSyncChip() {
  const top = document.getElementById('topbar');
  const old = top.querySelector('[data-sync]');
  const html = String(syncChip());
  if (old) old.outerHTML = html || '<span hidden></span>';
  else if (html) top.querySelector('[data-rate]')?.insertAdjacentHTML('beforebegin', html);
  top.querySelector('[data-sync]')?.addEventListener('click', () => go('sync'));
  if (location.hash === '#/sync') document.querySelector('[data-sync-status]') && render();
}

function rateChip() {
  const r = state.settings.rate;
  return h`<button class="rate-chip ${r ? '' : 'warn'}" data-rate>${r ? raw(`$1 = <span class="num">${r.toLocaleString('en-US')}</span> ل.س`) : 'أدخل سعر الصرف'}</button>`;
}

export function editRate() {
  sheet({
    title: 'سعر الصرف', done: a => {
      const v = num(a.el.querySelector('input').value);
      if (v <= 0) { toast('أدخل سعراً صحيحاً', true); return false; }
      store.set(s => setSettings(s, { rate: v }), { undo: 'تم تحديث سعر الصرف' });
    },
    html: h`<p class="section-h">سعر الدولار بالليرة السورية الجديدة</p>
      <div class="group"><div class="field"><label>1 دولار =</label><input class="ltr" type="text" inputmode="decimal" value="${state.settings.rate || ''}" placeholder="0"><span class="suffix">ل.س</span></div></div>
      <p class="section-f">الفواتير القديمة تحتفظ بسعر الصرف الذي كُتبت به.</p>`,
    mount: a => setTimeout(() => a.el.querySelector('input').focus(), 350),
  });
}

let banner = () => ''; // reminder shown on top of every page (set by the send-report view)
export const setBanner = f => { banner = f; };
// without sync the data lives only on this phone: remind to save a backup file every 3 days
export function backupDue(st, now = Date.now()) {
  if (sync.isOn() || !st.invoices.length) return false;
  return now - Number(localStorage.getItem('lastBackupAt') || 0) > 3 * 86400000;
}
const backupBanner = st => backupDue(st) ? h`<a class="report-banner backup" href="#/backup">💾 بياناتك على هذا الهاتف فقط ولم تحفظ نسخة احتياطية منذ أيام · <b>احفظ الآن</b></a>` : '';
let current = null;
export function render() {
  if (!state) return;
  const { name, params } = parse();
  const view = routes[name] || routes.invoice;
  const v = view(...params);
  const tab = v.tab || name;
  const top = document.getElementById('topbar');
  top.innerHTML = out(h`${v.back ? h`<button class="back" data-back>${raw(icons.back)}${v.backLabel || 'رجوع'}</button>` : ''}
    <span class="small-title">${v.title}</span>${v.topAction || ''}${syncChip()}${v.hideRate ? '' : rateChip()}`);
  const main = document.getElementById('view');
  main.className = v.footer ? 'with-footer' : '';
  // fresh page element each render so view listeners never pile up
  const page = document.createElement('div');
  page.innerHTML = out(h`${name === 'send-report' ? '' : banner(state)}${name === 'backup' ? '' : backupBanner(state)}${v.largeTitle === false ? '' : h`<h1 class="large-title">${v.title}</h1>`}${v.html}`);
  main.replaceChildren(page);
  document.getElementById('tabbar').innerHTML = TABS.map(([r, label, ic]) =>
    `<a href="#/${r}" class="${r === tab ? 'on' : ''}">${icons[ic]}<span>${label}</span></a>`).join('');
  top.querySelector('[data-rate]')?.addEventListener('click', editRate);
  top.querySelector('[data-sync]')?.addEventListener('click', () => go('sync'));
  top.querySelector('[data-back]')?.addEventListener('click', () => history.length > 1 ? history.back() : go(v.back));
  if (current?.name !== name || current?.key !== params.join('/')) window.scrollTo(0, 0);
  current = { name, key: params.join('/') };
  v.mount?.(page, top);
  onScroll();
}

function onScroll() {
  document.getElementById('topbar').classList.toggle('scrolled', window.scrollY > 30);
}

// show unexpected errors on screen so problems on the phone can be reported
window.addEventListener('error', e => toast('خطأ: ' + (e.message || 'غير معروف'), true));
window.addEventListener('unhandledrejection', e => toast('خطأ: ' + (e.reason?.message || e.reason || 'غير معروف'), true));

async function start() {
  state = await db.load();
  // ask the browser to keep this app's data permanently (not cleared when the phone needs space)
  navigator.storage?.persist?.().catch(() => {});
  const views = await Promise.all(['settings', 'products', 'customers', 'invoice', 'car', 'reports', 'invoices', 'cash', 'analysis', 'send-report']
    .map(n => import(`./ui/${n}.js`).catch(e => { console.error(n, e); return null; })));
  views.forEach(m => m?.register?.());
  window.addEventListener('hashchange', render);
  window.addEventListener('scroll', onScroll, { passive: true });
  render();
  sync.onStatus(updateSyncChip);
  sync.start({
    get: () => state,
    // merge what came from the other phone into the current state (which may have changed during the sync)
    merged(before, after) {
      const next = state === before ? after : mergeState(state, after);
      if (JSON.stringify(next) === JSON.stringify(state)) return;
      const localChanged = state !== before;
      state = next; db.save(state);
      if (localChanged) sync.changed();
      // do not disturb typing: re-render later if an input on the page is focused
      if (document.activeElement?.closest('#view') && document.activeElement.matches('input, select, textarea')) {
        document.activeElement.addEventListener('blur', () => render(), { once: true });
      } else render();
    },
    warn: (msg, ms) => toast(msg, true, ms),
    note: (msg, ms) => toast(msg, false, ms),
  });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // when a new version takes over, reload once so the new screens appear right away
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return; reloaded = true;
      if (document.querySelector('.sheet.show')) return; // never interrupt an open form
      location.reload();
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  }
}
start();
