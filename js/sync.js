// Background sync of all data with a private GitHub repository (folder data/), shared by both phones.
import { syncOnce, freshMem } from './core/syncengine.js';
import { duplicateInvoiceNos, renumbered } from './core/merge.js';

const CFG = 'syncConfig', MEM = 'syncMem';
export const DEFAULT_REPO = 'bataltravel-ops/fawateer-data';
export const config = () => JSON.parse(localStorage.getItem(CFG) || 'null');
export const isOn = () => !!config()?.token;

const status = { state: 'off', last: localStorage.getItem('syncLast') || '', error: '' };
export const getStatus = () => ({ ...status, on: isOn() });
const listeners = new Set();
export const onStatus = fn => listeners.add(fn);
const emit = () => listeners.forEach(fn => fn(getStatus()));

function b64(str) {
  const bytes = new TextEncoder().encode(str); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function githubApi({ token, repo }) {
  const base = `https://api.github.com/repos/${repo}/contents/data`;
  const headers = { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' };
  const fail = async (res) => {
    const e = new Error(res.status === 401 ? 'المفتاح غير صحيح أو انتهت صلاحيته' : res.status === 403 ? 'المفتاح لا يملك صلاحية على المستودع' : res.status === 404 ? 'المستودع غير موجود' : `خطأ من GitHub (${res.status})`);
    e.status = res.status; e.conflict = res.status === 409 || res.status === 422; return e;
  };
  return {
    async list() {
      const res = await fetch(base, { headers: { ...headers, Accept: 'application/vnd.github+json' }, cache: 'no-store' });
      if (res.status === 404) return {};
      if (!res.ok) throw await fail(res);
      return Object.fromEntries((await res.json()).filter(f => f.type === 'file').map(f => [f.name, f.sha]));
    },
    async get(name) {
      const res = await fetch(`${base}/${name}`, { headers: { ...headers, Accept: 'application/vnd.github.raw+json' }, cache: 'no-store' });
      if (!res.ok) throw await fail(res);
      return res.text();
    },
    async put(name, text, sha) {
      const res = await fetch(`${base}/${name}`, {
        method: 'PUT', headers: { ...headers, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: `تحديث ${name}`, content: b64(text), ...(sha ? { sha } : {}) }),
      });
      if (!res.ok) throw await fail(res);
      return (await res.json()).content.sha;
    },
  };
}

// check the token and repository before saving them
export async function verify(token, repo) {
  const res = await fetch(`https://api.github.com/repos/${repo}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
  if (res.status === 401) throw new Error('المفتاح غير صحيح');
  if (res.status === 404) throw new Error('لم أجد المستودع، تأكد من الاسم ومن أن المفتاح يصل إليه');
  if (!res.ok) throw new Error(`خطأ من GitHub (${res.status})`);
  const r = await res.json();
  if (!r.private) throw new Error('المستودع يجب أن يكون خاصاً (Private) لحماية بياناتك');
  if (r.permissions && !r.permissions.push) throw new Error('المفتاح لا يملك صلاحية الكتابة');
}

let ctx = null, running = null, again = false, timer = null;

export function configure(cfg) {
  if (cfg) localStorage.setItem(CFG, JSON.stringify(cfg)); else { localStorage.removeItem(CFG); localStorage.removeItem(MEM); }
  status.state = cfg ? 'pending' : 'off'; status.error = ''; emit();
  if (cfg) syncNow();
}

export async function syncNow() {
  if (!isOn() || !ctx) return;
  if (running) { again = true; return running; }
  if (!navigator.onLine) { status.state = 'offline'; emit(); return; }
  status.state = 'busy'; emit();
  running = (async () => {
    try {
      const mem = JSON.parse(localStorage.getItem(MEM) || 'null') || freshMem();
      const before = ctx.get();
      const r = await syncOnce(before, githubApi(config()), mem);
      localStorage.setItem(MEM, JSON.stringify(r.mem));
      ctx.merged(before, r.state);
      status.state = 'ok'; status.error = '';
      status.last = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      localStorage.setItem('syncLast', status.last);
      const moved = renumbered(before, r.state);
      if (moved.length) ctx.note(moved.map(m => `الفاتورة #${m.from} (الساعة ${m.date.slice(11, 16)}) صار رقمها #${m.to}`).join(' · ') + ' — بسبب تكرار الرقم بين الهاتفين', 9000);
      const dup = duplicateInvoiceNos(r.state);
      if (dup.length) ctx.warn(`تنبيه: رقم الفاتورة ${dup.join('، ')} مكرر على الهاتفين`);
    } catch (e) {
      status.state = 'error'; status.error = navigator.onLine ? (e.message || 'تعذّرت المزامنة') : 'لا يوجد إنترنت';
    } finally {
      running = null; emit();
      if (again) { again = false; setTimeout(syncNow, 500); }
    }
  })();
  return running;
}

// called after every local change
export function changed() {
  if (!isOn()) return;
  status.state = 'pending'; emit();
  clearTimeout(timer); timer = setTimeout(syncNow, 3000);
}

export function start(c) {
  ctx = c;
  if (!isOn()) return;
  syncNow();
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 60000);
  window.addEventListener('online', syncNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
}
