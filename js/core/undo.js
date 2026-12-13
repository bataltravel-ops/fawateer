// Undo of one action: compare the state before and after it, then reverse just those records.
// New records are removed with a tombstone (so the other phone removes them too); edited ones get their old version back.
const COLLS = ['products', 'customers', 'invoices', 'payments', 'moves', 'expenses'];

export function undoOps(prev, next) {
  const ops = [];
  for (const c of COLLS) {
    const before = new Map((prev[c] || []).map(r => [r.id, r]));
    for (const r of next[c] || []) {
      const old = before.get(r.id);
      if (!old) ops.push({ coll: c, id: r.id, restore: null });
      else if (old !== r) ops.push({ coll: c, id: r.id, restore: old });
    }
  }
  if (prev.settings !== next.settings) ops.push({ coll: 'settings', restore: prev.settings });
  return ops;
}

export function applyUndo(state, ops) {
  const now = Date.now();
  let s = { ...state, deleted: [...(state.deleted || [])] };
  for (const op of ops) {
    if (op.coll === 'settings') { s.settings = { ...op.restore, nextInvoiceNo: s.settings.nextInvoiceNo, u: now }; continue; }
    if (op.restore) s[op.coll] = (s[op.coll] || []).map(r => r.id === op.id ? { ...op.restore, u: now } : r);
    else { s[op.coll] = (s[op.coll] || []).filter(r => r.id !== op.id); s.deleted.push({ id: op.id, coll: op.coll, u: now }); }
  }
  return s;
}
