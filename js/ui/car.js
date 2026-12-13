import { h, raw, route, store, toast, sheet, num, icons, nowISO, today, fmtDate } from '../app.js';
import { addMoves, voidMove } from '../core/state.js';
import { stockAt, unloadAllMoves, countAdjustMoves, unloadReport, lastUnload } from '../core/inventory.js';
import { uid } from '../core/state.js';
import { printOrShare } from './print-flow.js';
import { drawUnload } from '../receipt.js';
import { productLabel, sortProducts, brandList } from '../core/brands.js';

const brandOf = p => (p.brand || '').trim() || 'أخرى';
// insert a heading before each brand when there is more than one brand
function withBrandHeads(list, head) {
  if (brandList(list).length < 2) return list.map(p => ({ p }));
  const out = []; let cur = null;
  for (const p of list) { if (brandOf(p) !== cur) { cur = brandOf(p); out.push({ head: head(cur) }); } out.push({ p }); }
  return out;
}

const ACTIONS = {
  load: { t: 'تحميل من المستودع', c: '#007AFF', i: 'load', help: 'ما حمّلته الآن إلى السيارة (يُضاف لما بقي من أمس).' },
  damage: { t: 'تالف في السيارة', c: '#FF9500', i: 'broken', help: 'بضاعة تلفت داخل السيارة. تُنقل إلى التالف لتسليمها للمستودع.' },
  exchange: { t: 'تبديل منتهي الصلاحية', c: '#AF52DE', i: 'swap', help: 'أعطيت العميل قطعة جديدة مجاناً مقابل قطعة منتهية. لا يتغير دَينه.', cust: true },
  gift: { t: 'هدية لعميل', c: '#FF2D55', i: 'gift', help: 'تُخصم من الجرد ولا تظهر على أي فاتورة.', cust: true },
  count: { t: 'جرد فعلي', c: '#34C759', i: 'check', help: 'اكتب العدد الموجود فعلاً في السيارة لكل مادة. يُعتمد هذا العدد لليوم التالي.' },
  unload: { t: 'تفريغ في المستودع', c: '#8E8E93', i: 'unload' },
};

function car() {
  const st = store.get();
  const stock = stockAt(st, nowISO() + '~');
  const prods = sortProducts(st.products.filter(p => stock[p.id]?.good || stock[p.id]?.damaged || p.active !== false));
  const withStock = prods.filter(p => stock[p.id]?.good || stock[p.id]?.damaged);
  const totalDamaged = Object.values(stock).reduce((a, s) => a + Math.max(0, s.damaged), 0);
  const tile = k => h`<button class="tile" data-act="${k}"><span class="ico" style="background:${ACTIONS[k].c}">${raw(icons[ACTIONS[k].i])}</span>${ACTIONS[k].t}</button>`;
  const todayMoves = st.moves.filter(m => m.date.startsWith(today())).reverse();
  const pname = id => { const p = st.products.find(p => p.id === id); return p ? productLabel(p) : ''; };
  const cname = id => st.customers.find(c => c.id === id)?.name;
  const mLabel = m => m.type === 'unload' ? (m.condition === 'damaged' ? 'تسليم تالف للمستودع' : 'تفريغ في المستودع') : m.type === 'adjust' ? (m.reason === 'unload' ? 'تصحيح عند التفريغ' : 'تصحيح جرد') : ACTIONS[m.type]?.t;
  const last = lastUnload(st);
  return {
    title: 'السيارة',
    html: h`<div class="tiles">${['load', 'damage', 'exchange', 'gift', 'count', 'unload'].map(tile)}</div>
      <p class="section-h">الموجود الآن في السيارة</p>
      ${withStock.length ? h`<div class="group"><table class="tbl"><thead><tr><th>المادة</th><th>صالح</th><th>تالف/منتهي</th></tr></thead><tbody>
        ${withBrandHeads(withStock, b => h`<tr class="brand-row"><td colspan="3">${b}</td></tr>`).map(({ p, head }) => head || h`<tr><td>${productLabel(p)}</td><td class="${stock[p.id].good < 0 ? 'neg' : ''}"><b>${stock[p.id].good}</b></td><td class="dmg">${stock[p.id].damaged || ''}</td></tr>`)}
      </tbody></table></div>
      ${totalDamaged ? h`<p class="section-f">لديك ${totalDamaged} قطعة تالفة/منتهية يجب تسليمها للمستودع.</p>` : ''}`
      : h`<div class="empty"><div class="big">السيارة فارغة</div>سجّل حمولة اليوم من زر "تحميل من المستودع".</div>`}
      ${last.length ? h`<div class="group" style="margin-top:12px"><button class="row action" data-last-unload>طباعة تقرير آخر تفريغ (${fmtDate(last[0].date)})</button></div>` : ''}
      ${todayMoves.length ? h`<p class="section-h">حركات اليوم</p><div class="group">${todayMoves.map(m => h`
        <button class="row ${m.voided ? 'voided' : ''}" data-move="${m.id}"><span class="grow"><span class="title">${mLabel(m)} · ${pname(m.productId)}</span><span class="sub">${fmtDate(m.date).slice(11)}${cname(m.customerId) ? ' · ' + cname(m.customerId) : ''}</span></span><span class="badge num">${m.type === 'load' || (m.type === 'adjust' && m.qty > 0) ? '+' : m.type === 'adjust' ? '' : '−'}${m.qty}</span></button>`)}</div>
      <p class="section-f">اضغط على أي حركة لإلغائها إن كانت خطأ.</p>` : ''}`,
    mount(main) {
      main.querySelectorAll('[data-act]').forEach(b => b.onclick = () => b.dataset.act === 'unload' ? unload() : moveSheet(b.dataset.act));
      main.querySelector('[data-last-unload]')?.addEventListener('click', () => printUnload(lastUnload(store.get())));
      main.querySelectorAll('[data-move]').forEach(b => b.onclick = () => voidMoveSheet(st.moves.find(m => m.id === b.dataset.move), mLabel, pname));
    },
  };
}

function voidMoveSheet(m, mLabel, pname) {
  if (!m) return;
  if (m.voided) { toast('هذه الحركة ملغاة' + (m.voidReason ? ': ' + m.voidReason : '')); return; }
  sheet({
    title: 'إلغاء الحركة', doneLabel: 'إلغاء الحركة',
    html: h`<p class="section-f" style="font-size:15px;padding-top:0">${mLabel(m)} · ${pname(m.productId)} · الكمية ${Math.abs(m.qty)}</p>
      <div class="group"><div class="field"><label>السبب</label><input data-r placeholder="مثلاً: كمية خاطئة"></div></div>
      <p class="section-f">تُشطب الحركة ويعود الجرد كما كان قبلها. يمكنك تسجيلها من جديد بالكمية الصحيحة.</p>`,
    done(a) { store.set(s => voidMove(s, m.id, a.el.querySelector('[data-r]').value.trim()), { undo: 'تم إلغاء الحركة' }); },
  });
}

function printUnload(moves) {
  return printOrShare({ draw: st => [drawUnload(unloadReport(st, moves), st)], name: 'unload-' + (moves[0]?.date || '').slice(0, 10), title: 'تقرير التفريغ' });
}

function unload() {
  const st = store.get();
  const date = nowISO();
  const moves = unloadAllMoves(st, date, uid());
  if (!moves.length) { toast('السيارة فارغة'); return; }
  const rep = unloadReport(st, moves);
  const multi = new Set(rep.rows.map(r => r.brand)).size > 1;
  sheet({
    title: 'تفريغ السيارة في المستودع', doneLabel: 'تفريغ',
    html: h`<p class="section-f" style="padding-top:0">هذه المواد تُسلَّم للمستودع، وبعدها تصبح السيارة فارغة (0 من جميع المواد).</p>
      <div class="group"><table class="tbl"><thead><tr><th>المادة</th><th>صالح</th><th>تالف</th>${rep.totals.short ? h`<th>تصحيح</th>` : ''}</tr></thead><tbody>
        ${rep.rows.map((r, i) => h`${multi && r.brand !== rep.rows[i - 1]?.brand ? h`<tr class="brand-row"><td colspan="4">${r.brand}</td></tr>` : ''}<tr><td>${r.name}</td><td><b>${r.good || ''}</b></td><td class="dmg">${r.damaged || ''}</td>${rep.totals.short ? h`<td>${r.short ? '+' + r.short : ''}</td>` : ''}</tr>`)}
        <tr class="brand-row"><td>المجموع</td><td>${rep.totals.good}</td><td>${rep.totals.damaged}</td>${rep.totals.short ? h`<td>${rep.totals.short}</td>` : ''}</tr>
      </tbody></table></div>
      ${rep.totals.short ? h`<p class="section-f">"تصحيح" = مواد بيعت أكثر مما سُجّل في التحميل، فيُصحَّح رصيدها إلى 0.</p>` : ''}
      <div class="group" style="margin-top:16px"><label class="row"><span class="grow">طباعة تقرير التفريغ</span><input type="checkbox" data-print checked style="width:22px;height:22px"></label></div>`,
    done(a) {
      const print = a.el.querySelector('[data-print]').checked;
      store.set(s => addMoves(s, moves), { undo: 'تم تفريغ السيارة' });
      if (print) setTimeout(() => printUnload(moves), 350);
    },
  });
}

function moveSheet(type) {
  const st = store.get();
  const A = ACTIONS[type];
  const stock = stockAt(st, nowISO() + '~');
  const prods = sortProducts(st.products.filter(p => p.active !== false || stock[p.id]?.good));
  if (!prods.length) { toast('أضف المواد أولاً', true); return; }
  const qty = {};
  if (type === 'count') prods.forEach(p => { qty[p.id] = Math.max(0, stock[p.id]?.good || 0); });
  sheet({
    title: A.t, doneLabel: 'حفظ',
    html: h`<p class="section-f" style="padding-top:0;padding-bottom:10px">${A.help}</p>
      ${A.cust ? h`<div class="group" style="margin-bottom:12px"><div class="field"><label>العميل</label><select data-cust><option value="">— بدون —</option>${st.customers.map(c => h`<option value="${c.id}">${c.name}</option>`)}</select></div></div>` : ''}
      <div class="group">${withBrandHeads(prods, b => h`</div><p class="brand-h" style="font-size:19px">${b}</p><div class="group">`).map(({ p, head }) => head || h`<div class="row"><span class="grow"><span class="title">${productLabel(p)}</span><span class="sub">${type === 'count' ? 'المتوقع' : 'في السيارة'}: ${stock[p.id]?.good || 0}${p.unit ? ' ' + p.unit : ''} <b data-diff="${p.id}"></b></span></span>
        <div class="stepper ${qty[p.id] ? 'active' : ''}" data-pid="${p.id}"><button data-d="1">+</button><input class="q" inputmode="numeric" value="${qty[p.id] || 0}"><button data-d="-1">−</button></div></div>`)}</div>`,
    mount(a) {
      a.el.addEventListener('click', e => {
        const b = e.target.closest('[data-d]'); if (!b) return;
        const s = b.closest('[data-pid]'); const v = Math.max(0, (qty[s.dataset.pid] || 0) + Number(b.dataset.d));
        qty[s.dataset.pid] = v; s.querySelector('.q').value = v; s.classList.toggle('active', v > 0); showDiff(s.dataset.pid);
      });
      const showDiff = pid => {
        if (type !== 'count') return;
        const d = qty[pid] - Math.max(0, stock[pid]?.good || 0), el = a.el.querySelector(`[data-diff="${pid}"]`);
        el.textContent = d < 0 ? ` · نقص ${-d}` : d > 0 ? ` · زيادة ${d}` : '';
        el.style.color = d < 0 ? 'var(--red)' : 'var(--green)';
      };
      a.el.addEventListener('input', e => {
        if (!e.target.matches('.q')) return; const s = e.target.closest('[data-pid]');
        const v = Math.max(0, Math.floor(num(e.target.value))); qty[s.dataset.pid] = v; s.classList.toggle('active', v > 0); showDiff(s.dataset.pid);
      });
      a.el.addEventListener('focusin', e => { if (e.target.matches('.q')) e.target.select(); });
    },
    done(a) {
      const date = nowISO();
      let moves;
      if (type === 'count') moves = countAdjustMoves(store.get(), date, qty);
      else {
        const customerId = a.el.querySelector('[data-cust]')?.value || undefined;
        moves = Object.entries(qty).filter(([, q]) => q > 0).map(([productId, q]) => ({ date, type, productId, qty: q, ...(customerId ? { customerId } : {}) }));
      }
      if (!moves.length) { if (type === 'count') { toast('الجرد مطابق ✓'); return; } toast('لم تحدد أي كمية', true); return false; }
      let msg = 'تم الحفظ';
      if (type === 'count') { const short = moves.filter(m => m.qty < 0).reduce((x, m) => x - m.qty, 0), extra = moves.filter(m => m.qty > 0).reduce((x, m) => x + m.qty, 0);
        msg = [short ? `نقص ${short} قطعة` : '', extra ? `زيادة ${extra} قطعة` : ''].filter(Boolean).join(' · ') + ' — تم تصحيح الجرد'; }
      store.set(s => addMoves(s, moves), { undo: msg });
    },
  });
}

export function register() { route('car', car); }
