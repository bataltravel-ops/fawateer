// One sync round with the shared data folder: pull files that changed remotely, merge, push files that changed locally.
// api: { list() -> {name: sha}, get(name) -> text, put(name, text, sha|null) -> newSha (throws {conflict:true} on stale sha) }
import { mergeState, partition } from './merge.js';

export const freshMem = () => ({ shas: {}, hashes: {} });

function hash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + ':' + s.length;
}

export async function syncOnce(state, api, mem, tries = 3) {
  mem = { shas: { ...mem.shas }, hashes: { ...mem.hashes } };
  for (let attempt = 1; ; attempt++) {
    const remote = await api.list();
    for (const [name, sha] of Object.entries(remote)) {
      if (mem.shas[name] === sha) continue;
      const text = await api.get(name);
      state = mergeState(state, JSON.parse(text));
      mem.shas[name] = sha; mem.hashes[name] = hash(text);
    }
    try {
      const parts = partition(state);
      // a month whose records were all removed is written back empty
      for (const name of Object.keys(remote)) if (!parts[name] && /^\d{4}-\d{2}\.json$/.test(name)) parts[name] = { invoices: [], payments: [], moves: [] };
      for (const [name, part] of Object.entries(parts)) {
        const text = JSON.stringify(part);
        const h = hash(text);
        if (mem.hashes[name] === h) continue;
        mem.shas[name] = await api.put(name, text, mem.shas[name] ?? null);
        mem.hashes[name] = h;
      }
      return { state, mem };
    } catch (e) {
      if (!e.conflict || attempt >= tries) throw e;
      // someone else changed a file meanwhile: forget it so the next round pulls and merges it
      for (const name of Object.keys(remote)) delete mem.hashes[name];
    }
  }
}
