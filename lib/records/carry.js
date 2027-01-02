// Picking an item up and putting it down somewhere else.
//
//   <ul data-marble-field="tasks where status = doing" data-marble-drag>
//
// on a list or a place that shows one, for all that is in it; on an item; or on a
// handle in one. What it is put down in says what becomes of it: another list
// takes it in, and a place with a "where" gives it the values that make the
// "where" hold, so an event dropped on a day is on that day.
//
//   <li data-marble-drag="add clips source=key">
//
// puts down a new one there, and what was picked up stays: a clip from a bin, a dish
// from a menu.
//
// Nothing is moved until it is let go. What is shown meanwhile is a box of the
// page's own and never in the file.
import { ROW, collectionOf, ghostRecord, holding, listFor, inPlace, ownerContainer, readModel, recordOf, rowOf, takesKind } from './core.js';
import { spotIn } from './place.js';
import { parseDo } from './decl.js';
import { given } from './drawing.js';

const DRAG = 'data-marble-drag', BUSY = 'input, select, textarea, [contenteditable]';
const bare = (el) => el?.getAttribute(DRAG) === '';

export function carrier({ doc, win, me, run, say }) {
  let on = null, hold = null;
  const model = () => readModel(doc, { me: me() });
  // The item under a press, and what of it moves on the page.
  function held(t, m = model()) {
    const grip = t.closest?.(`[${DRAG}]`), adds = grip && /^add\s/.test(grip.getAttribute(DRAG).trim()) && !grip.closest('template') ? parseDo(grip.getAttribute(DRAG).trim()) : null;
    if (adds) {
      const coll = listFor(m, grip, adds.list); if (!coll?.containers?.length) return null;
      const row = rowOf(grip), own = recordOf(m, grip), kind = adds.kind || coll.kinds?.[0] || coll.kind, values = Object.fromEntries(Object.entries(given(m, grip, adds.values, coll)).filter(([, v]) => v !== undefined));
      return { grip, el: row && own && !row.contains(own.el) ? row : grip, from: null, rec: { ...ghostRecord(coll, values, null, kind), el: grip, kind, adds: { values, kind: adds.kind } }, adds: { text: grip.getAttribute(DRAG), values, kind: adds.kind } };
    }
    if (!bare(grip) || grip.closest('template')) return null;
    const list = m.views.some((v) => v.el === grip) || Boolean(collectionOf(m, grip)?.containers.includes(grip));
    const row = rowOf(t), rec = recordOf(m, list ? t : grip);
    if (!rec?.el || rec.coll.single) return null;
    const el = row && !row.contains(rec.el) ? row : rec.el;
    return list && el.parentElement !== grip ? null : { grip: list ? el : grip, rec, el, from: el.parentElement };
  }
  // Every place on the page that could take it.
  function places(m, rec) {
    const out = [], seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    for (const c of everyList(m)) if (c === rec.coll || takesKind(c, rec.kind)) c.containers.forEach((el, i) => { if (!el.closest('template') && !rec.el.contains(el)) out.push({ el, coll: c, kept: true, ordered: Boolean(c.order?.[i]?.by.length), where: c.where?.[i]?.ast || null, asker: c.parentRec || null }); });
    for (const v of m.views) if (v.coll === rec.coll && !v.ref && !rec.el.contains(v.el)) out.push({ el: v.el, coll: v.coll, kept: false, ordered: true, where: v.these && v.where ? { k: 'and', l: v.these.f.these.ast, r: v.where.ast } : v.these ? v.these.f.these.ast : v.where?.ast || null, asker: v.these ? v.these.rec : v.rec });
    // plantings by sown, shown again under each bed: putting one there gives it to that bed.
    for (const v of m.views) if (v.coll !== rec.coll && !v.ref && !v.these && v.coll?.parentRec && v.coll.containers?.length === 1 && takesKind(v.coll, rec.kind) && !rec.el.contains(v.el)) out.push({ el: v.el, coll: v.coll, kept: false, ordered: true, into: v.coll.containers[0], where: v.where?.ast || null, asker: v.rec });
    return out.filter((p) => seen(p.el) || seen(p.el.parentElement));
  }
  const everyList = (m) => { const out = []; const go = (c) => { out.push(c); for (const r of c.records) for (const s of Object.values(r.sub || {})) if (s?.containers) go(s); }; for (const c of m.list) go(c); return out.filter((c) => !c.single); };
  // The place under a point: the one it is in, or the one that what it is in
  // holds, so a column is its heading too, and a day all of its square.
  function under(all, x, y) {
    for (let n = doc.elementFromPoint(x, y); n && n !== doc.documentElement; n = n.parentElement) {
      if (on?.el.contains(n)) continue;
      const near = all.filter((p) => p.el === n || n.contains(p.el));
      if (!near.length) continue;
      if (n === doc.body && near.length > 1) return null;
      const away = (p) => { const r = p.el.getBoundingClientRect(); return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)); };
      return near.sort((a, b) => away(a) - away(b))[0];
    }
    return null;
  }
  // Which one it goes before, where the order is the person's own.
  function before(p, x, y) {
    if (!p.kept || p.ordered) return undefined;
    const items = [...p.el.children].filter((c) => c !== on.el && c.getClientRects().length && p.coll.records.some((r) => r.el === c)), boxes = items.map((c) => c.getBoundingClientRect());
    const across = boxes.some((r, i) => i && Math.abs(r.top - boxes[i - 1].top) < 4 && r.left !== boxes[i - 1].left);
    const i = boxes.findIndex((r) => (across ? y < r.top || (y <= r.bottom && x < r.left + r.width / 2) : y < r.top + r.height / 2));
    return { at: i < 0 ? null : items[i], across, last: items.at(-1) || null };
  }
  let box = null, line = null;
  const mark = () => { const d = doc.createElement('div'); d.setAttribute('data-marble-transient', ''); d.setAttribute('aria-hidden', 'true'); d.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:2147483000;box-sizing:border-box;display:none'; doc.body.append(d); return d; };
  function showAt(p, spot) {
    box ||= mark(); line ||= mark();
    if (!p) { box.style.display = line.style.display = 'none'; return; }
    const r = p.el.getBoundingClientRect(), q = r.width && r.height ? r : p.el.parentElement.getBoundingClientRect(), tone = 'var(--accent, Highlight)';
    box.style.cssText += `;display:block;transform:translate(${q.left - 3}px,${q.top - 3}px);width:${q.width + 6}px;height:${q.height + 6}px;border:2px solid ${tone};border-radius:8px;opacity:.55`;
    const by = spot && (spot.at || spot.last)?.getBoundingClientRect();
    if (!by) { line.style.display = 'none'; return; }
    const end = !spot.at;
    line.style.cssText += spot.across ? `;display:block;transform:translate(${(end ? by.right + 2 : by.left - 4)}px,${by.top}px);width:2px;height:${by.height}px;background:${tone}` : `;display:block;transform:translate(${by.left}px,${(end ? by.bottom + 1 : by.top - 3)}px);width:${by.width}px;height:2px;background:${tone}`;
  }
  const clear = () => { box?.remove(); line?.remove(); box = line = null; };
  // What putting it down here comes to. Null where nothing would change.
  function gesture(m, rec, p, next, at) {
    // On a day whose events stand by their start, the spot says when it starts.
    const spot = at ? spotIn(m, p.el, p.coll, rec, at) : {}, values = p.where ? inPlace(m, p.coll, p.where, rec, p.asker, p.el, spot) : spot;
    if (!values) return { refuse: 'This cannot go there' };
    if (rec.adds) return { do: 'add', collection: p.coll, container: p.kept ? p.el : p.into || null, values: { ...rec.adds.values, ...values }, ...(rec.adds.kind ? { kind: rec.adds.kind } : {}), ...(next ? { before: recordOf(m, next) } : {}) };
    if (p.into) return { do: 'move', record: rec, container: p.into, before: null, set: values };
    if (!p.kept) return Object.keys(values).length ? { do: 'set', record: rec, values } : null;
    if (ownerContainer(rec.el) === p.el && next === undefined) return Object.keys(values).length ? { do: 'set', record: rec, values } : null;
    return { do: 'move', record: rec, container: p.el, before: next ? recordOf(m, next) : null, set: values };
  }
  function start(g, e) {
    on = { ...g, x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, touch: e.pointerType === 'touch', style: g.el.getAttribute('style') };
  }
  doc.addEventListener('pointerdown', (e) => {
    if (e.button || !e.target.closest || on) return;
    const busy = e.target.closest(BUSY), g = held(e.target);
    if (!g || (busy && busy !== g.grip && g.el.contains(busy) && (!busy.isContentEditable || doc.activeElement === busy))) return;
    // A finger that moves at once is scrolling, unless it is on a handle.
    if (e.pointerType === 'touch' && g.grip === g.el) { const at = { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, pointerType: 'touch' }; hold = { ...at, t: win.setTimeout(() => { hold = null; start(g, at); lift(); }, 320) }; return; }
    start(g, e);
    const chosen = win.getSelection?.();
    if (chosen && !chosen.isCollapsed) chosen.removeAllRanges();
  }, true);
  for (const kind of ['dragstart', 'selectstart', 'contextmenu']) doc.addEventListener(kind, (e) => { if (on && !e.target?.closest?.('input, textarea')) e.preventDefault(); }, true);
  doc.addEventListener('touchmove', (e) => { if (on) e.preventDefault(); }, { capture: true, passive: false });
  function lift() {
    on.moved = true; on.m = model(); on.rec = on.adds ? on.rec : recordOf(on.m, on.rec.el) || on.rec; on.places = places(on.m, on.rec);
    // One that stands by its values already goes by its own corner.
    if (on.el.hasAttribute('data-marble-place') || on.from?.hasAttribute('data-marble-place')) { const r = on.el.getBoundingClientRect(); on.corner = { x: r.left, y: r.top }; }
    try { on.grip.setPointerCapture(on.id); } catch { /* */ }
  }
  let scrolling = 0;
  function nearEdge(x, y) {
    win.cancelAnimationFrame(scrolling);
    if (!on?.moved) return;
    let n = on.target?.el || on.from; while (n && n !== doc.body && !(n.scrollHeight > n.clientHeight + 4 || n.scrollWidth > n.clientWidth + 4 ? /auto|scroll/.test(win.getComputedStyle(n).overflow + win.getComputedStyle(n).overflowX) : false)) n = n.parentElement;
    const r = n && n !== doc.body ? n.getBoundingClientRect() : null, edge = 36, step = (v, a, b) => (v < a + edge ? -8 : v > b - edge ? 8 : 0);
    const dy = step(y, Math.max(0, r?.top ?? 0), Math.min(win.innerHeight, r?.bottom ?? win.innerHeight)), dx = r ? step(x, Math.max(0, r.left), Math.min(win.innerWidth, r.right)) : 0;
    if (!dx && !dy) return;
    (r ? n : win).scrollBy(dx, dy);
    scrolling = win.requestAnimationFrame(() => { if (on) { aim(x, y); nearEdge(x, y); } });
  }
  function aim(x, y) {
    const svg = on.el.getScreenCTM?.(), k = svg ? Math.hypot(svg.a, svg.b) || 1 : 1;
    on.el.style.setProperty('translate', `${(x - on.x) / k}px ${(y - on.y) / k}px`);
    on.el.style.setProperty('pointer-events', 'none'); on.el.style.setProperty('position', win.getComputedStyle(on.el).position === 'static' ? 'relative' : ''); on.el.style.setProperty('z-index', '10');
    on.now = { x, y };
    on.target = under(on.places, x, y); on.spot = on.target ? before(on.target, x, y) : null;
    showAt(on.target, on.spot);
  }
  doc.addEventListener('pointermove', (e) => {
    if (hold && e.pointerId === hold.pointerId && Math.hypot(e.clientX - hold.clientX, e.clientY - hold.clientY) > 8) { win.clearTimeout(hold.t); hold = null; }
    if (!on || e.pointerId !== on.id) return;
    if (!on.moved) { if (Math.hypot(e.clientX - on.x, e.clientY - on.y) < 5) return; lift(); }
    e.preventDefault(); aim(e.clientX, e.clientY); nearEdge(e.clientX, e.clientY);
  }, true);
  function end(keep) {
    win.clearTimeout(hold?.t); hold = null;
    const g = on; on = null; win.cancelAnimationFrame(scrolling); clear();
    if (!g?.moved) return;
    if (g.style === null) g.el.removeAttribute('style'); else g.el.setAttribute('style', g.style);
    try { g.grip.releasePointerCapture(g.id); } catch { /* it has gone */ }
    const no = (c) => { c.preventDefault(); c.stopPropagation(); };
    win.addEventListener('click', no, { capture: true, once: true }); setTimeout(() => win.removeEventListener('click', no, true), 0);
    if (keep && g.target) put(g.rec.el, g.target.el, g.spot?.at, g.spot, g.corner ? { x: g.corner.x + g.now.x - g.x, y: g.corner.y + g.now.y - g.y } : g.now);
  }
  // Put down: read again, since somebody else may have changed the page meanwhile.
  function put(el, place, next, spot, at = null) {
    const m = model(), adds = /^add\s/.test(el.getAttribute(DRAG)?.trim() || ''), rec = adds ? held(el, m)?.rec : recordOf(m, el), p = rec && places(m, rec).find((x) => x.el === place);
    if (!p) return undefined;
    const g = gesture(m, rec, p, spot ? next ?? null : undefined, at);
    if (g?.refuse) return void say(g.refuse, rec.el);
    return g ? run(g, { model: m, el: rec.el }) : undefined;
  }
  doc.addEventListener('pointerup', (e) => { if (hold?.pointerId === e.pointerId || on?.id === e.pointerId) end(true); }, true);
  doc.addEventListener('pointercancel', (e) => { if (hold?.pointerId === e.pointerId || on?.id === e.pointerId) end(false); }, true);
  // By key, on a handle or an item that has focus: up and down in its list, and
  // across to the next list that takes it.
  doc.addEventListener('keydown', (e) => {
    if (on?.moved && e.key === 'Escape') { end(false); return; }
    const way = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!way || e.altKey || e.metaKey || e.ctrlKey || e.target.matches?.('input, select, textarea') || e.target.isContentEditable) return;
    const m = model(), g = held(e.target, m);
    if (!g || g.adds || e.target !== g.grip) return;
    e.preventDefault();
    const id = g.rec.id;
    if (/Up|Down/.test(e.key)) { run({ do: way < 0 ? 'up' : 'down', record: g.rec }, { model: m, el: g.grip }); } else {
      const all = places(m, g.rec), i = all.findIndex((p) => p.el === g.from), to = all[i + way];
      if (i < 0 || !to) return;
      put(g.rec.el, to.el, null, to.kept && !to.ordered ? {} : undefined);
    }
    win.requestAnimationFrame(() => { const at = [...doc.querySelectorAll(`[data-marble-id="${id}"], [${ROW}="${id}"]`)].find((x) => x.getClientRects().length); (at?.matches('[tabindex]') ? at : at?.querySelector(`[${DRAG}][tabindex]`))?.focus(); });
  });
}
