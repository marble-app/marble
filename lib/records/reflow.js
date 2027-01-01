// Moving things on the page, with everything else making room as they go.
//
// Drag something that is already selected. An item goes to another place in
// its list, or to another list of the same kind, and takes on what that list
// asks of its items. Anything else in a column of words goes to the height it
// is held at, on the side it is held on: the words above it run full width,
// the ones beside it wrap around it line by line, and a part beside it takes
// the form that fits what is left. The page lays itself out for real at every
// step, so what is under the pointer is what the drop will be.
//
// A drop is one step to undo: a move, the values the place asks for, and the
// style that holds it at that height. Esc puts it back.
import { isItemEl, recordOf, collectionOf, isContainer } from './core.js';

const CSS_TEXT = `
:where(.marble-moving) { cursor: grabbing; }
.marble-moving-it { position: relative; z-index: 2147481000; pointer-events: none; transition: none !important; box-shadow: 0 10px 30px color-mix(in srgb, CanvasText 22%, transparent); }
.marble-beside-none { float: none !important; shape-outside: none !important; margin-inline: 0 !important; margin-top: 0 !important; width: auto !important; }
@media (prefers-reduced-motion: no-preference) { :where(.marble-moving) .marble-made-room { transition: transform .18s ease-out; } }
`;
const PLACED = ['float', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'width', 'shape-outside'];
const GAP = 16;
const NARROW = 9; // em of words beside a thing before it takes its own row

export function mover(kit) {
  const { doc, win, quiet } = kit;
  let drag = null;
  const block = (el) => /^(block|flow-root|list-item)$/.test(win.getComputedStyle(el).display);
  // What it is to its neighbours: a grid or a flex box stands in a column as a
  // paragraph does. Only what is inside it is laid out another way.
  const stands = (el) => /^(block|flow-root|list-item|flex|grid|table)$/.test(win.getComputedStyle(el).display);
  const inFlow = (el) => el.nodeType === 1 && !el.hasAttribute('data-marble-transient') && !['SCRIPT', 'STYLE', 'TEMPLATE', 'script', 'style', 'template'].includes(el.tagName) && el.getClientRects().length > 0;

  // Can this be picked up here? An item of a list, or a block in a column.
  function canMove(el) {
    if (!el || !el.parentElement || el === doc.body || el.closest('[data-marble-readonly]')) return false;
    if (isItemEl(el)) return true;
    return (stands(el) || win.getComputedStyle(el).float !== 'none') && block(el.parentElement) && !isContainer(el.parentElement);
  }

  // ------------------------------------------------------------ FLIP for lists
  function shifting(els, change) {
    const was = new Map(els.map((e) => [e, e.getBoundingClientRect()]));
    change();
    for (const [e, a] of was) {
      const b = e.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top;
      if (!dx && !dy) continue;
      e.classList.remove('marble-made-room');
      e.style.transform = `translate(${dx}px, ${dy}px)`;
      e.getBoundingClientRect();
      e.classList.add('marble-made-room');
      e.style.transform = '';
    }
  }
  const lists = (rec) => rec.coll.containers;
  function overList(e) {
    const { rec, el } = drag;
    const all = lists(rec).filter((c) => c.getClientRects().length);
    const dist = (b) => Math.hypot(Math.max(b.left - e.clientX, 0, e.clientX - b.right), Math.max(b.top - e.clientY, 0, e.clientY - b.bottom));
    const list = all.reduce((best, c) => { const d = dist(c.getBoundingClientRect()); return !best || d < best.d ? { c, d } : best; }, null)?.c;
    if (!list) return;
    const others = rec.coll.records.map((r) => r.el).filter((x) => x !== el && list.contains(x) && x.getClientRects().length);
    // Reading order: the first item the pointer is before.
    const rtl = win.getComputedStyle(list).direction === 'rtl';
    const boxes = others.map((x) => { const b = x.getBoundingClientRect(); return [x, b]; });
    const across = boxes.some(([, a], i) => i && Math.abs(boxes[i - 1][1].top - a.top) < a.height / 2 && Math.abs(boxes[i - 1][1].left - a.left) > 4);
    const next = boxes.find(([, b]) => (across ? e.clientY < b.top || (e.clientY < b.bottom && (rtl ? e.clientX > b.left + b.width / 2 : e.clientX < b.left + b.width / 2)) : e.clientY < b.top + b.height / 2))?.[0] || null;
    const last = others[others.length - 1];
    const before = next || (last ? last.nextElementSibling : firstAfterNothing(list));
    const parent = next ? next.parentElement : last ? last.parentElement : list;
    if (before === el || (el.parentElement === parent && el.nextElementSibling === before)) return;
    shifting(others, () => parent.insertBefore(el, before));
    drag.moved = true;
  }
  const firstAfterNothing = (list) => [...list.children].find((c) => c.localName === 'template') || null;

  // ------------------------------------------------------------ placing in words
  function overWords(e) {
    const { el, flow, w, h } = drag;
    const area = flow.getBoundingClientRect(), cs = win.getComputedStyle(flow);
    const inner = { left: area.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), right: area.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth) };
    const room = inner.right - inner.left;
    const x = e.clientX - drag.dx, y = e.clientY - drag.dy;
    const em = parseFloat(cs.fontSize);
    const wide = room - w < NARROW * em;
    const side = wide ? 'none' : x + w / 2 < (inner.left + inner.right) / 2 ? 'left' : 'right';
    // Where each piece sits is measured with the moving one out of the way,
    // so the answer does not depend on where it was a moment ago.
    el.style.display = 'none';
    const rest = [...flow.children].filter((c) => c !== el && inFlow(c));
    const boxes = rest.map((c) => [c, c.getBoundingClientRect()]);
    const flowTop = boxes[0]?.[1].top ?? area.top;
    el.style.display = drag.display;
    let at = null, down = 0;
    if (side === 'none') at = boxes.find(([, b]) => y < b.top + b.height / 2)?.[0] || null;
    else {
      const hit = boxes.find(([c, b]) => win.getComputedStyle(c).float === 'none' && y < b.bottom) || null;
      if (hit) { at = hit[0]; down = Math.max(0, Math.round(y - hit[1].top)); } else if (boxes.length) { at = null; down = Math.max(0, Math.round(y - boxes[boxes.length - 1][1].bottom)); }
    }
    const key = `${side}|${down}|${at ? [...flow.children].indexOf(at) : 'end'}`;
    if (key !== drag.key) {
      drag.key = key;
      drag.moved = true;
      const before = at || drag.end;
      if (el.nextElementSibling !== before || el.parentElement !== flow) flow.insertBefore(el, before);
      place(el, side, down, w, h);
      kit.fit?.later();
    }
  }
  function place(el, side, down, w) {
    const s = el.style;
    if (side === 'none') { for (const p of PLACED) s.removeProperty(p); if (!el.getAttribute('style')) el.removeAttribute('style'); return; }
    s.setProperty('float', side);
    const cs = win.getComputedStyle(el);
    const edge = cs.boxSizing === 'border-box' ? 0 : ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((n, k) => n + (parseFloat(cs[k]) || 0), 0);
    s.setProperty('width', `${Math.round(w - edge)}px`);
    s.setProperty('margin-top', `${down}px`);
    s.setProperty('margin-bottom', `${GAP / 2}px`);
    s.setProperty('margin-left', side === 'right' ? `${GAP}px` : '0px');
    s.setProperty('margin-right', side === 'left' ? `${GAP}px` : '0px');
    // The words above it keep the full width: only its own box is in the way.
    if (down) s.setProperty('shape-outside', `inset(${down}px 0 0 0)`); else s.removeProperty('shape-outside');
  }
  function follow(e) {
    const { el } = drag;
    el.style.transform = 'none';
    const b = el.getBoundingClientRect();
    el.style.transform = `translate(${e.clientX - drag.dx - b.left}px, ${e.clientY - drag.dy - b.top}px)`;
  }

  // ------------------------------------------------------------ the drag
  function grab(e, el) {
    if (drag || !canMove(el)) return false;
    const b = el.getBoundingClientRect();
    drag = { el, id: e.pointerId, x: e.clientX, y: e.clientY, dx: e.clientX - b.left, dy: e.clientY - b.top, w: b.width, h: b.height, started: false, moved: false, key: null };
    e.preventDefault();
    return true;
  }
  function begin() {
    const { el } = drag;
    const m = kit.read();
    const item = isItemEl(el);
    Object.assign(drag, {
      started: true, item,
      rec: item ? recordOf(m, el) : null,
      was: { parent: el.parentElement, next: el.nextElementSibling, style: el.getAttribute('style') },
      flow: item ? null : el.parentElement,
      display: el.style.display,
    });
    // A float's own top margin is part of where it is held, not of its size.
    drag.end = drag.flow ? [...drag.flow.children].reverse().find((c) => inFlow(c) && c !== el)?.nextElementSibling || null : null;
    if (drag.end === el) drag.end = el.nextElementSibling;
    el.classList.add('marble-moving-it');
    doc.documentElement.classList.add('marble-moving');
  }
  function put() {
    const { el, was } = drag;
    was.parent.insertBefore(el, was.next?.parentElement === was.parent ? was.next : null);
    if (was.style === null) el.removeAttribute('style'); else el.setAttribute('style', was.style);
  }
  function tidy() {
    drag.el.classList.remove('marble-moving-it');
    if (!drag.el.getAttribute('class')) drag.el.removeAttribute('class');
    doc.documentElement.classList.remove('marble-moving');
    if (!doc.documentElement.getAttribute('class')) doc.documentElement.removeAttribute('class');
    for (const e of doc.querySelectorAll('.marble-made-room')) { e.classList.remove('marble-made-room'); if (!e.getAttribute('class')) e.removeAttribute('class'); e.style.transform = ''; if (!e.getAttribute('style')) e.removeAttribute('style'); }
  }
  win.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.started) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return; quiet(begin); }
    e.preventDefault();
    quiet(() => { drag.el.style.transform = 'none'; if (drag.item) overList(e); else overWords(e); follow(e); });
  });
  function finish(e, keep) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const d = drag;
    if (!d.started) { drag = null; if (keep) kit.pressed?.(d.el, e); return; }
    const { el } = d;
    el.style.transform = '';
    const to = { parent: el.parentElement, next: el.nextElementSibling, style: el.getAttribute('style') || null };
    // The page goes back to what the file holds, and the drop is planned and
    // filed from there like any other gesture.
    quiet(() => { put(); tidy(); });
    drag = null;
    if (!keep || !d.moved) { kit.refresh(); return; }
    if (d.item) {
      const m = kit.read();
      const rec = recordOf(m, el);
      let next = to.next;
      while (next && !isItemEl(next)) next = next.nextElementSibling;
      const list = to.parent && collectionOf(m, to.parent) ? (isContainer(to.parent) ? to.parent : null) : null;
      kit.run({ do: 'move', record: rec, before: next ? recordOf(m, next) : null, container: list || to.parent }, { model: m, el });
      return;
    }
    kit.place(el, to);
  }
  win.addEventListener('pointerup', (e) => finish(e, true));
  win.addEventListener('pointercancel', (e) => finish(e, false));
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag?.started) { e.preventDefault(); e.stopPropagation(); finish(null, false); } }, true);

  // Where a column is too narrow for words beside a thing, it takes a row of
  // its own; the file still says where it goes when there is room.
  // Only what a drop placed (it writes these three together): a float the page's
  // author wrote is the author's.
  const placed = (el) => !!el.style.float && el.style.float !== 'none' && !!el.style.width && el.style.marginBottom === `${GAP / 2}px`;
  function settle() {
    if (!doc.querySelector('[data-marble-part*="{"]')) return;
    for (const el of doc.querySelectorAll('[style*="float"]')) {
      if (drag?.el === el || !placed(el) || el.closest('[data-marble-transient]') || !el.parentElement) continue;
      const cs = win.getComputedStyle(el.parentElement);
      const room = el.parentElement.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const none = room - (parseFloat(el.style.width) || 0) < NARROW * parseFloat(cs.fontSize);
      if (el.classList.contains('marble-beside-none') !== none) { el.classList.toggle('marble-beside-none', none); if (!el.getAttribute('class')) el.removeAttribute('class'); }
    }
  }
  let t = false;
  win.addEventListener('resize', () => { if (t) return; t = true; win.requestAnimationFrame(() => { t = false; quiet(settle); }); });

  const style = doc.createElement('style');
  style.setAttribute('data-marble-transient', '');
  style.textContent = CSS_TEXT;
  quiet(() => (doc.head || doc.documentElement).appendChild(style));
  return { grab, canMove, settle, get moving() { return !!drag?.started; } };
}
