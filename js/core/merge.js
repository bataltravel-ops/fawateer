// Merging data from two phones. Every record carries u (last change time); the newest version wins.
const COLLS = ['products', 'customers', 'invoices', 'payments', 'moves', 'expenses'];
export const MONTHLY = ['invoices', 'payments', 'moves', 'expenses'];

function mergeList(a = [], b = []) {
  const map = new Map(a.map(x => [x.id, x]));
  for (const r of b) {
    const cur = map.get(r.id);
    if (!cur || (r.u || 0) > (cur.u || 0)) map.set(r.id, r);
  }
  return [...map.values()];
}

// remote may hold only some collections (one file); untouched collections stay as they are
export function mergeState(local, remote) {
  const out = { ...local };
  for (const c of COLLS) if (remote[c]) out[c] = mergeList(local[c], remote[c]);
  // tombstones from "undo": a record removed on either phone stays removed unless edited again afterwards
  if (remote.deleted || local.deleted) {
    out.deleted = mergeList(local.deleted || [], remote.deleted || []);
    const gone = new Map(out.deleted.map(d => [d.id, d.u]));
    for (const c of COLLS) out[c] = (out[c] || []).filter(r => !(gone.has(r.id) && gone.get(r.id) >= (r.u || 0)));
  }
  if (remote.settings) {
    const newer = (remote.settings.u || 0) > (local.settings.u || 0) ? remote.settings : local.settings;
    // the invoice number normally only grows; a number set by hand (noSetU) later than the other phone's wins
    const ln = local.settings.noSetU || 0, rn = remote.settings.noSetU || 0;
    const nextInvoiceNo = ln === rn ? Math.max(local.settings.nextInvoiceNo || 1, remote.settings.nextInvoiceNo || 1)
      : (ln > rn ? local.settings.nextInvoiceNo : remote.settings.nextInvoiceNo) || 1;
    out.settings = { ...local.settings, ...newer, nextInvoiceNo, noSetU: Math.max(ln, rn) || undefined };
    if (!out.settings.noSetU) delete out.settings.noSetU;
  }
  if (remote.invoices) out.invoices = renumberDuplicates(out.invoices);
  const maxNo = out.invoices.reduce((m, i) => Math.max(m, i.no || 0), 0);
  if (maxNo + 1 > out.settings.nextInvoiceNo) out.settings = { ...out.settings, nextInvoiceNo: maxNo + 1 };
  return out;
}

export const emptyMonth = () => ({ invoices: [], payments: [], moves: [], expenses: [] });
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// files stored in the data repository: master.json + one file per month (YYYY-MM.json)
export function partition(state) {
  const files = { 'master.json': { settings: state.settings, products: [...state.products].sort(byId), customers: [...state.customers].sort(byId), deleted: [...(state.deleted || [])].sort(byId) } };
  for (const c of MONTHLY) {
    for (const r of state[c] || []) {
      const f = r.date.slice(0, 7) + '.json';
      const file = files[f] ||= emptyMonth();
      file[c].push(r);
    }
  }
  for (const [name, f] of Object.entries(files)) if (name !== 'master.json') for (const c of MONTHLY) f[c].sort(byId);
  return files;
}

export function duplicateInvoiceNos(state) {
  const seen = new Map();
  for (const i of state.invoices) if (!i.voided) seen.set(i.no, (seen.get(i.no) || 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([no]) => no);
}

// Two phones that were out of sync can give the same number to two invoices.
// The one printed first keeps it; the later one takes the next number, and the numbers after it move on in turn.
// The result depends only on the invoices, so both phones reach the same numbers.
export function renumberDuplicates(invoices) {
  const live = invoices.filter(i => !i.voided && i.no)
    .sort((a, b) => a.no - b.no || a.date.localeCompare(b.date) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const changed = new Map();
  let last = 0;
  for (const inv of live) {
    const no = Math.max(inv.no, last + 1);
    if (no !== inv.no) changed.set(inv.id, { ...inv, no, renumberedFrom: inv.renumberedFrom || inv.no, u: (inv.u || 0) + 1 });
    last = no;
  }
  return changed.size ? invoices.map(i => changed.get(i.id) || i) : invoices;
}

// invoices whose number changed between two states, for a notice after sync
export function renumbered(before, after) {
  const old = new Map(before.invoices.map(i => [i.id, i.no]));
  return after.invoices.filter(i => i.renumberedFrom && old.has(i.id) && old.get(i.id) !== i.no)
    .map(i => ({ from: old.get(i.id), to: i.no, date: i.date }));
}
