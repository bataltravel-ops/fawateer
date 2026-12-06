import { emptyState } from './core/state.js';

const DB = 'fawateer', STORE = 'kv', KEY = 'state';

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function normalize(s) {
  const base = emptyState();
  return { ...base, ...s, settings: { ...base.settings, ...(s?.settings || {}) } };
}

export async function load() {
  try { navigator.storage?.persist?.(); } catch {}
  try {
    const db = await open();
    const v = await new Promise((res, rej) => {
      const r = db.transaction(STORE).objectStore(STORE).get(KEY);
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    if (v) return normalize(v);
  } catch (e) {
    const ls = localStorage.getItem(DB);
    if (ls) return normalize(JSON.parse(ls));
  }
  return emptyState();
}

let pending = null;
export function save(state) {
  pending = state;
  return open().then(db => new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(pending, KEY);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  })).catch(() => { try { localStorage.setItem(DB, JSON.stringify(state)); } catch {} });
}

export async function shareOrDownload(blob, filename) {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}

export function exportFile(state) {
  const d = new Date();
  const name = `fawateer-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  return shareOrDownload(new Blob([JSON.stringify(state)], { type: 'application/json' }), name);
}

export async function importFile(file) {
  const s = JSON.parse(await file.text());
  if (!s || s.version !== 1 || !Array.isArray(s.invoices)) throw new Error('ملف غير صالح');
  return normalize(s);
}
