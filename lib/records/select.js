// Selection that knows what it holds.
//
// A drag across a page selects letters. On a page of parts the same drag also
// says which things it went over, because the markup already does: a part holds
// lists, a list holds items, an item holds fields, a field holds words. So the
// drag is left as it is, and this reads the levels under it, works out how much
// of each thing it holds, and finds the level where its two ends meet. Each
// thing is then marked in its own shape: letters keep a text highlight, a value
// fills, an item gets a band, a list or a part gets one region with a ring.
//
//   drag                     select, across fields that take typing too
//   ⌥-click                  the thing under the pointer; again, what holds it
//   ⌥↑ / ⌥↓                  wider, and back
//   Esc                      nothing
//
// Where a drag means something other than reading order, the element says so:
//   data-marble-select="along x"   a stretch of a timeline or a scale, empty or not
//   data-marble-select="along y"
//   data-marble-select="box"       everything a rectangle touches, on a canvas
//   data-marble-select="cells"     the cells from here to there, in a grid
//   data-marble-select="whole"     one thing, never a piece of it
//   data-marble-select="none"      not part of any selection
//
// A selection belongs to the tab. Its marks are marble-* classes, which a host
// never files, and `marble:select` on the document says what it holds.
import { recordOf, isPartEl, isItemEl, isListEl, kindOf, calc, display, formatWorked, titleOf, titleField, TYPES, NUMERIC } from './core.js';
import { parsePlace } from './decl.js';

const NODE = '[data-marble-part], [data-marble-field], [data-marble-do], [data-marble-select], p, h1, h2, h3, h4, h5, h6, label, li, dt, dd, th, td, figure, figcaption, blockquote, pre, img, svg, canvas, video';
const SKIP = 'template, script, style, [data-marble-transient], [data-marble-select="none"]';
const ATOM = 'output, input, select, textarea, button, img, svg, canvas, video, [data-marble-do], [data-marble-select="whole"]';
const DECLARED = '[data-marble-part], [data-marble-field], [data-marble-do], [data-marble-select="whole"]';
const WHOLE = 'marble-sel-whole', PART = 'marble-sel-part', TEXT = 'marble-sel-text';
export const V2 = '[data-marble-part*="{"]';

const CSS_TEXT = `
:where(.marble-selecting) ::selection { background: transparent; color: inherit; }
:where(.marble-selecting) :where(.marble-sel-text)::selection, :where(.marble-selecting) :where(.marble-sel-text) ::selection,
:where(.marble-selecting) :where(.marble-sel-letters)::selection { background: Highlight; color: HighlightText; }
:where(.marble-sel-whole) { background-color: color-mix(in srgb, Highlight 24%, transparent); box-shadow: 0 0 0 2px color-mix(in srgb, Highlight 24%, transparent); border-radius: 3px; }
:where(.marble-sel-whole.marble-sel-item) { box-shadow: 0 0 0 1px color-mix(in srgb, Highlight 55%, transparent); border-radius: 6px; }
:where(.marble-sel-whole.marble-sel-list, .marble-sel-whole.marble-sel-thing) { background-color: color-mix(in srgb, Highlight 14%, transparent); box-shadow: 0 0 0 2px Highlight; border-radius: 8px; }
:where(.marble-sel-box) { position: fixed; z-index: 2147482000; pointer-events: none; border-radius: 4px; background: color-mix(in srgb, Highlight 14%, transparent); box-shadow: 0 0 0 1px Highlight; }
@media (forced-colors: active) { :where(.marble-sel-whole) { outline: 2px solid Highlight; } }
@media print { :where(.marble-sel-whole) { background-color: transparent; box-shadow: none; } }
`;

const norm = (s) => String(s).replace(/\s+/g, ' ').trim();

export function selector(kit) {
  const { doc, win, quiet } = kit;
  const st = { model: null, root: null, T: null, marks: new Map() };
  const stack = [];
  let level = null, dragging = false, press = null, locked = null, said = '', lastPress = { t: 0, x: 0, y: 0 };
  const active = () => !!doc.querySelector(V2);
  const editable = (el) => el?.closest?.('[contenteditable]:not([contenteditable="false"])') || null;

  // ------------------------------------------------------------ the levels
  const shown = (el) => !el.closest(SKIP) && !(el.parentElement?.closest('[data-marble-select="whole"], output, button, svg, [data-marble-do]')) && el.getClientRects().length > 0;
  function treeOf(root) {
    const up = new Map(), down = new Map();
    for (const el of root.querySelectorAll(NODE)) {
      if (!shown(el)) continue;
      let p = el.parentElement.closest(NODE);
      while (p && p !== root && root.contains(p) && !up.has(p)) p = p.parentElement?.closest(NODE);
      const par = p && root.contains(p) ? p : root;
      up.set(el, par);
      if (!down.has(par)) down.set(par, []);
      down.get(par).push(el);
    }
    return { root, has: (el) => up.has(el), up: (el) => up.get(el) || null, kids: (el) => down.get(el) || [], all: () => [...up.keys()] };
  }
  const tree = () => (st.T && st.T.root === st.root ? st.T : (st.T = treeOf(st.root)));
  // The page's own chrome, as against a value the page draws in its place.
  const chrome = (el) => !!el.closest('[data-marble-transient]:not([data-marble-drawn], [data-marble-layer], [data-marble-layer] *)');
  const rank = (el) => (el === doc.body ? 'page' : isItemEl(el) ? 'item' : isPartEl(el) ? 'part' : isListEl(el) ? 'list' : 'field');
  const leaf = (el) => !tree().kids(el).length;
  const lettered = (el) => leaf(el) && !el.matches(ATOM) && !!norm(el.textContent);
  const fieldName = (el) => { const t = el.getAttribute?.('data-marble-field'); return t ? parsePlace(t)?.name || t : null; };
  const recOf = (el) => { const m = kit.model(); return m ? recordOf(m, el) : null; };

  // What a thing is called, in the page's own words. One with no words of its
  // own is called by its kind, since an id means nothing to a person.
  const wordsOf = (rec) => (rec && titleField(rec.coll) ? titleOf(rec) : '');
  function nameOf(el) {
    const r = rank(el);
    if (r === 'page') return 'the page';
    if (r === 'list') return fieldName(el);
    if (r === 'item' || r === 'part') { return wordsOf(recOf(el)) || kindOf(el); }
    if (el.hasAttribute('data-marble-do')) return `${norm(el.textContent)} button`;
    if (fieldName(el)) return fieldName(el).replace(/-/g, ' ');
    return /^h[1-6]$/.test(el.localName) ? 'heading' : ({ p: 'paragraph', figcaption: 'caption', td: 'cell', th: 'heading', li: 'line', img: 'picture', svg: 'drawing', label: 'label' })[el.localName] || el.localName;
  }
  const count = (n, one) => `${n} ${n === 1 ? one : one.endsWith('s') ? one : `${one}s`}`;
  function whatIs(el, how) {
    const r = rank(el), n = nameOf(el);
    if (how === 'whole') {
      if (r === 'page') return 'The whole page';
      if (r === 'list') return `All ${tree().kids(el).filter(isItemEl).length} ${n}`;
      if (r === 'item') return `“${n}”`;
      if (r === 'part') return `The whole ${n}`;
      const t = el.matches(DECLARED) ? wordsOf(recOf(el)) : '';
      return t && t !== norm(el.textContent) ? `The ${n} of “${t}”` : `The ${n}`;
    }
    if (leaf(el)) return `${count(letters(el).split(' ').filter(Boolean).length, 'word')} of the ${n}`;
    const on = tree().kids(el).filter((k) => st.marks.has(k));
    const wholes = on.filter((k) => st.marks.get(k) === 'whole').length, parts = on.length - wholes;
    if (r === 'list') { const one = recOf(on[0] || el)?.coll.kind || 'item'; return parts ? (wholes ? `${count(wholes, one)}, and part of ${parts === 1 ? 'another' : parts}` : `Part of ${count(parts, one)}`) : `${count(wholes, one)} of ${tree().kids(el).filter(isItemEl).length}`; }
    return `Part of ${r === 'page' ? 'the page' : r === 'item' ? `“${n}”` : `the ${n}`}`;
  }

  // ------------------------------------------------------------ how much of each
  function clip(r, el, whole) {
    const ir = doc.createRange();
    if (whole) ir.selectNode(el); else ir.selectNodeContents(el);
    if (r.compareBoundaryPoints(win.Range.START_TO_START, ir) > 0) ir.setStart(r.startContainer, r.startOffset);
    if (r.compareBoundaryPoints(win.Range.END_TO_END, ir) < 0) ir.setEnd(r.endContainer, r.endOffset);
    return ir;
  }
  const letters = (el) => (st.model?.type === 'range' ? norm(clip(st.model.range, el).toString()) : norm(el.textContent));
  // Letters are counted; a value, a picture or a button is in or out, since
  // half an amount means nothing.
  function probe(r, el) {
    if (!r.intersectsNode(el)) return 'none';
    const full = norm(el.textContent);
    if (el.matches(ATOM) || !full) {
      const c = clip(r, el, true);
      return c.collapsed || (full && !norm(c.toString())) ? 'none' : 'whole';
    }
    const got = norm(clip(r, el).toString());
    return !got ? 'none' : got === full ? 'whole' : 'part';
  }
  function measure() {
    const marks = (st.marks = new Map());
    const T = tree();
    if (st.model.type === 'range') {
      const walk = (el) => {
        const ks = T.kids(el);
        let v;
        if (!ks.length) v = el === st.root ? 'none' : probe(st.model.range, el);
        else if (el !== st.root && !st.model.range.intersectsNode(el)) return 'none';
        else {
          const vs = ks.map(walk);
          v = vs.every((x) => x === 'whole') ? 'whole' : vs.some((x) => x !== 'none') ? 'part' : 'none';
          // A drag inside the only item of a list is about that item.
          const { range } = st.model;
          if (v === 'whole' && rank(el) === 'list' && ks.length === 1 && isItemEl(ks[0]) && ks[0].contains(range.startContainer) && ks[0].contains(range.endContainer)) v = 'part';
        }
        if (v !== 'none') marks.set(el, v);
        return v;
      };
      walk(st.root);
      // From one item to another is every item between, both ends included:
      // nobody aims for the checkbox before the words to have the first one.
      st.items = false;
      for (const el of [...marks.keys()]) {
        if (rank(el) !== 'list') continue;
        const items = T.kids(el).filter(isItemEl), on = items.filter((k) => marks.has(k));
        if (on.length < 2) continue;
        for (const k of on) if (marks.get(k) !== 'whole') { marks.set(k, 'whole'); st.items = true; }
        if (on.length === items.length && T.kids(el).every((k) => marks.get(k) === 'whole')) marks.set(el, 'whole');
      }
    } else {
      for (const el of st.model.els) { marks.set(el, 'whole'); for (let p = T.up(el); p; p = T.up(p)) if (!marks.has(p)) marks.set(p, 'part'); }
    }
    // Once a thing is whole, its pieces' marks give way to its own.
    for (const el of [...marks.keys()]) for (let p = T.up(el); p; p = T.up(p)) if (marks.get(p) === 'whole') { marks.delete(el); break; }
  }
  // Where the two ends meet, narrowed while only one thing below is touched.
  function meet() {
    const { marks } = st, T = tree();
    let l = st.root;
    while (marks.get(l) !== 'whole') {
      const on = T.kids(l).filter((k) => marks.has(k));
      if (on.length !== 1) break;
      l = on[0];
    }
    return l;
  }

  // ------------------------------------------------------------ drawing
  const drawnOn = new Map();
  function render() {
    const want = new Map();
    level = !st.model ? null : st.marks.size ? meet() : st.model.region;
    for (const [el, v] of st.marks) {
      if (el === doc.body) continue;
      const asText = v === 'whole' && st.model.type === 'range' && el === level && lettered(el);
      const r = rank(el);
      const cls = v === 'part' ? [PART] : asText ? [TEXT] : [WHOLE, ...(r === 'item' ? ['marble-sel-item'] : r === 'list' ? ['marble-sel-list'] : r === 'part' ? ['marble-sel-thing'] : [])];
      if (v === 'part' && leaf(el)) cls.push('marble-sel-letters');
      want.set(el, cls);
    }
    quiet(() => {
      for (const [el, cls] of drawnOn) { const w = want.get(el) || []; const off = cls.filter((c) => !w.includes(c)); if (off.length) { el.classList.remove(...off); if (!el.getAttribute('class')) el.removeAttribute('class'); } }
      for (const [el, cls] of want) if (!cls.every((c) => el.classList.contains(c))) el.classList.add(...cls);
      doc.body.classList.toggle('marble-selecting', !!st.model && [...st.marks.values()].includes('whole'));
      if (!doc.body.getAttribute('class')) doc.body.removeAttribute('class');
    });
    drawnOn.clear();
    for (const [el, cls] of want) drawnOn.set(el, cls);
    if (!dragging) tell();
  }

  // ------------------------------------------------------------ what it holds
  function valuesOf(rec) {
    const out = {};
    for (const f of rec.coll.schema.fields.values()) {
      if (f.type === 'records' || f.type === 'referrers') continue;
      let v = rec.values[f.name];
      if (f.ast) { try { v = calc(kit.model(), f.ast, rec); } catch { v = null; } } else if (f.type === 'toggle') v = v !== null;
      else if (v !== null && v !== undefined && NUMERIC.has(f.type)) v = +v;
      out[f.name] = v ?? null;
    }
    return out;
  }
  const wholes = () => [...st.marks].filter(([el, v]) => v === 'whole' && el !== doc.body).map(([el]) => el);
  function describe() {
    if (!st.model || !level) return null;
    const how = st.marks.get(level);
    const path = [];
    for (let n = level; n; n = tree().up(n)) if (n !== doc.body && (n.matches(DECLARED) || n === level)) path.unshift(nameOf(n));
    const m = kit.model();
    return {
      level: rank(level) === 'field' && how !== 'whole' && leaf(level) ? 'text' : rank(level),
      whole: how === 'whole',
      name: nameOf(level),
      what: st.marks.size ? whatIs(level, how) : `An empty stretch of ${rank(level) === 'list' ? '' : 'the '}${nameOf(level)}`,
      path,
      id: level.getAttribute('data-marble-id') || null,
      element: level,
      things: wholes().map((el) => {
        const r = rank(el), rec = recOf(el), f = r === 'field' && rec ? rec.coll.schema.fields.get(fieldName(el)) : null;
        const said = f ? (f.ast ? formatWorked(calc(m, f.ast, rec), f, m) : TYPES[f.type] === 'words' ? norm(rec.values[f.name] ?? '') : display(f, rec.values[f.name], m)) : null;
        return { level: r, name: nameOf(el), id: el.getAttribute('data-marble-id') || null, ...(r === 'item' || r === 'part' ? { kind: kindOf(el), values: rec ? valuesOf(rec) : {} } : {}), ...(said !== null ? { value: said } : {}), element: el };
      }),
      text: st.model.type === 'range' && !st.items ? st.model.range.toString() : (st.model.els || wholes()).map((e) => norm(e.innerText ?? e.textContent)).join('\n'),
      ...(st.model.span ? { span: st.model.span } : {}),
    };
  }
  function tell() {
    const d = describe();
    const key = d ? `${d.level}|${d.what}|${d.text}|${d.things.map((t) => t.id).join(',')}|${JSON.stringify(d.span || '')}` : '';
    if (key === said) return;
    said = key;
    doc.dispatchEvent(new win.CustomEvent('marble:select', { detail: d }));
  }

  // ------------------------------------------------------------ setting it
  // A drag cannot cross a field that takes typing, so while a press is down,
  // and while the selection it made is held, the page's fields are not
  // editable. A plain click still puts the caret in one.
  function lock() {
    if (locked) return;
    quiet(() => {
      locked = [...doc.querySelectorAll('[contenteditable]')].filter((h) => h.getAttribute('contenteditable') !== 'false').map((h) => [h, h.getAttribute('contenteditable')]);
      for (const [h] of locked) h.setAttribute('contenteditable', 'false');
    });
  }
  function unlock() {
    if (!locked) return;
    const was = locked;
    locked = null;
    quiet(() => { for (const [h, v] of was) if (h.getAttribute('contenteditable') === 'false') h.setAttribute('contenteditable', v); });
  }
  function set(model, root) {
    st.model = model;
    if (root && root !== st.root) { st.root = root; st.T = null; }
    if (model && model.type !== 'range') { const s = win.getSelection(); if (s.rangeCount) s.removeAllRanges(); }
    st.marks = new Map();
    if (model) measure();
    if (st.model && !st.marks.size && !st.model.span) st.model = null;
    if (!st.model && !press) unlock();
    if (!press) boxOfSpan();
    render();
  }
  // Where a point falls among the things of the page: in some letters, on a
  // value or a control, or between things, in the order they are read. The
  // browser finds only letters, and a row of controls has none.
  function placeAt(x, y, root) {
    const at = doc.elementFromPoint(x, y);
    const T = treeOf(root);
    const leaves = T.all().filter((e) => !T.kids(e).length && e.getClientRects().length);
    const on = at && leaves.find((e) => e.contains(at));
    if (on && !on.matches(ATOM) && norm(on.textContent)) {
      const c = doc.caretPositionFromPoint?.(x, y);
      const r = c ? null : doc.caretRangeFromPoint?.(x, y);
      const [node, offset] = c ? [c.offsetNode, c.offset] : r ? [r.startContainer, r.startOffset] : [];
      if (node && on.contains(node)) return { letters: true, node, offset };
    }
    if (on) return { leaf: on, before: true, after: true };
    // In the space inside a thing, its own pieces say where; outside every
    // thing, the page's do.
    let box = at;
    while (box && box !== root && !(T.has(box) && T.kids(box).length)) box = box.parentElement;
    const near = box && box !== root ? leaves.filter((e) => box.contains(e)) : leaves;
    if (!near.length) return {};
    const passed = near.filter((e) => { const b = e.getBoundingClientRect(); return b.bottom <= y || (b.top < y && b.right <= x); });
    return passed.length ? { leaf: passed.at(-1), after: true } : { leaf: near[0], before: true };
  }
  function between(a, b) {
    if (!a.leaf && !a.node) return null;
    if (!b.leaf && !b.node) return null;
    const edge = (p, side) => { const r = doc.createRange(); if (p.letters) r.setStart(p.node, p.offset); else if (side === 'start' ? p.before : !p.after) r.setStartBefore(p.leaf); else r.setStartAfter(p.leaf); r.collapse(true); return r; };
    const [x, y] = edge(a, 'start').compareBoundaryPoints(win.Range.START_TO_START, edge(b, 'start')) <= 0 ? [a, b] : [b, a];
    const from = edge(x, 'start'), to = edge(y, 'end');
    const r = doc.createRange();
    r.setStart(from.startContainer, from.startOffset);
    r.setEnd(to.startContainer, to.startOffset);
    return r.collapsed ? null : r;
  }
  // The drag as a range of things, where an end of it is not in letters.
  function follow(e) {
    const a = partAround(doc.elementFromPoint(press.x, press.y)), b = partAround(doc.elementFromPoint(e.clientX, e.clientY));
    const root = a && a === b ? a : doc.body;
    const [p, q] = [placeAt(press.x, press.y, root), placeAt(e.clientX, e.clientY, root)];
    press.range = p.letters && q.letters ? null : between(p, q);
    if (press.range && (a || b)) set({ type: 'range', range: press.range }, root);
    else if (!(p.letters && q.letters) && st.model) set(null);
  }
  const partAround = (n) => { let hit = null; for (let e = n?.nodeType === 1 ? n : n?.parentElement; e; e = e.parentElement) if (e.hasAttribute('data-marble-part')) hit = e; return hit; };
  // The field a drag began and ended in. It has the caret, so the letters
  // chosen can be typed over, cut or deleted like any others.
  let within = null;
  function readNative() {
    if (press?.region || press?.range) return;
    const sel = win.getSelection();
    const none = () => { if (st.model?.type === 'range') set(null); };
    if (!sel.rangeCount || sel.isCollapsed || !active()) { if (!press) within = null; return none(); }
    const r = sel.getRangeAt(0);
    const at = sel.anchorNode?.nodeType === 1 ? sel.anchorNode : sel.anchorNode?.parentElement;
    if (!at || chrome(at) || at.getRootNode() !== doc) return none();
    // Letters inside the field being typed in are the browser's own business,
    // unless a drag chose them: then they stay held until they change.
    const ed = editable(at);
    if (ed && ed === doc.activeElement && ed.contains(r.commonAncestorContainer) && ed !== within) return none();
    const a = partAround(r.startContainer), b = partAround(r.endContainer);
    const inside = a && a === b ? a : null;
    if (!inside && ![...doc.querySelectorAll(V2)].some((p) => r.intersectsNode(p))) return none();
    set({ type: 'range', range: r.cloneRange() }, inside || doc.body);
  }
  doc.addEventListener('selectionchange', readNative);

  // One thing, whole. Words on their own are selected as text, so ⌘C and a
  // spoken selection see them; anything else is selected as itself.
  function pick(el, root = null) {
    const top = root || partAround(el) || doc.body;
    if (st.root !== top) { st.root = top; st.T = null; }
    if (el !== top && lettered(el)) {
      const r = doc.createRange();
      r.selectNodeContents(el);
      lock();
      const s = win.getSelection();
      s.removeAllRanges();
      s.addRange(r);
      return set({ type: 'range', range: r.cloneRange() }, top);
    }
    return set({ type: 'things', els: [el] }, top);
  }
  function wider() {
    if (!st.model || !level) {
      // From the keyboard: the field the caret is in.
      const at = win.getSelection()?.anchorNode || doc.activeElement;
      const el = (at?.nodeType === 1 ? at : at?.parentElement)?.closest?.(DECLARED);
      if (!el || !active()) return false;
      doc.activeElement?.blur?.();
      stack.length = 0;
      pick(el);
      return true;
    }
    let next = st.marks.get(level) === 'whole' ? tree().up(level) : level;
    // Past the outermost part is the page that holds it.
    if (!next && st.root !== doc.body) { const from = st.root; stack.push(snap()); st.root = doc.body; st.T = null; next = tree().up(from) || doc.body; set({ type: 'things', els: [next] }, doc.body); return true; }
    if (!next) return true;
    stack.push(snap());
    pick(next, st.root);
    return true;
  }
  const snap = () => ({ model: st.model.type === 'range' ? { type: 'range', range: st.model.range.cloneRange() } : { ...st.model }, root: st.root });
  function narrower() {
    const was = stack.pop();
    if (!was) return !!st.model;
    if (was.model.type === 'range') { const s = win.getSelection(); s.removeAllRanges(); s.addRange(was.model.range.cloneRange()); }
    set(was.model, was.root);
    return true;
  }
  function clear() {
    stack.length = 0;
    const had = !!st.model;
    if (st.model?.type === 'range') win.getSelection()?.removeAllRanges();
    set(null);
    return had;
  }

  // ------------------------------------------------------------ along, box, cells
  // A stretch of a line is held for itself, so an empty afternoon can be. Its
  // box stays while it is held, drawn from the span so it follows the page.
  let box = null;
  function putBox(r) {
    if (!box) { box = doc.createElement('div'); box.setAttribute('data-marble-transient', ''); box.className = 'marble-sel-box'; quiet(() => doc.body.appendChild(box)); }
    quiet(() => Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${Math.max(1, r.right - r.left)}px`, height: `${Math.max(1, r.bottom - r.top)}px` }));
  }
  function dropBox() { if (box) { const b = box; box = null; quiet(() => b.remove()); } }
  function boxOfSpan() {
    const { span, region } = st.model || {};
    if (!span || !region.isConnected) return dropBox();
    const a = region.getBoundingClientRect(), at = (from, size, f) => from + size * f;
    putBox(span.axis === 'x' ? { left: at(a.left, a.width, span.from), right: at(a.left, a.width, span.to), top: a.top, bottom: a.bottom } : { left: a.left, right: a.right, top: at(a.top, a.height, span.from), bottom: at(a.top, a.height, span.to) });
  }
  for (const t of ['scroll', 'resize']) win.addEventListener(t, () => { if (box && !press) boxOfSpan(); }, { capture: true, passive: true });
  const modeOf = (el) => { const r = el?.closest?.('[data-marble-select]'); const m = r?.getAttribute('data-marble-select'); return m && /^(along [xy]|box|cells)$/.test(m) ? { region: r, mode: m } : null; };
  function candidates(region, mode) {
    const T = treeOf(region);
    const all = T.all();
    if (mode === 'cells') { const cells = all.filter((e) => e.matches('td, th')); return cells.length ? cells : all.filter((e) => !T.kids(e).length); }
    const items = all.filter(isItemEl);
    return items.length ? items.filter((e) => ![...items].some((o) => o !== e && o.contains(e))) : all.filter((e) => T.up(e) === region);
  }
  const overlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  function sweep(e) {
    const { region, mode, cells } = press;
    const area = region.getBoundingClientRect();
    let r = { left: Math.min(press.x, e.clientX), right: Math.max(press.x, e.clientX), top: Math.min(press.y, e.clientY), bottom: Math.max(press.y, e.clientY) };
    let span = null;
    if (mode === 'along x') { r = { ...r, left: Math.max(r.left, area.left), right: Math.min(r.right, area.right), top: area.top, bottom: area.bottom }; span = { axis: 'x', from: (r.left - area.left) / area.width, to: (r.right - area.left) / area.width }; }
    if (mode === 'along y') { r = { ...r, top: Math.max(r.top, area.top), bottom: Math.min(r.bottom, area.bottom), left: area.left, right: area.right }; span = { axis: 'y', from: (r.top - area.top) / area.height, to: (r.bottom - area.top) / area.height }; }
    let hit;
    const boxes = cells.map((c) => [c, c.getBoundingClientRect()]);
    if (mode === 'cells') {
      const near = (x, y) => boxes.reduce((best, [c, b]) => { const d = Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom)); return !best || d < best[1] ? [b, d] : best; }, null)?.[0];
      const a = near(press.x, press.y), b = near(e.clientX, e.clientY);
      if (!a || !b) return;
      r = { left: Math.min(a.left, b.left) + 1, right: Math.max(a.right, b.right) - 1, top: Math.min(a.top, b.top) + 1, bottom: Math.max(a.bottom, b.bottom) - 1 };
    }
    hit = boxes.filter(([, b]) => overlap(b, r)).map(([c]) => c);
    const top = partAround(region) || doc.body;
    set(hit.length || span ? { type: 'things', els: hit, span, region } : null, top);
    if (mode !== 'cells') putBox(r);
  }

  // ------------------------------------------------------------ the gestures
  const mouse = (e) => e.pointerType !== 'touch' && e.button === 0;
  doc.addEventListener('pointerdown', (e) => {
    const t = e.target;
    if (!mouse(e) || !active() || !t.closest || chrome(t) || t.getRootNode() !== doc) return;
    st.T = null; // the page may have moved since the last press
    if (e.altKey) {
      if (!partAround(t)) return;
      e.preventDefault();
      e.stopPropagation();
      press = null;
      const root = partAround(t);
      const T = treeOf(root);
      let n = t;
      while (n && n !== root && !T.has(n)) n = n.parentElement;
      const held = st.model && wholes().some((w) => w.contains(n || root));
      if (held) wider(); else { stack.length = 0; pick(n || root, root); }
      return;
    }
    if (t.closest('input, select, textarea, button, a[href], summary, label, [draggable="true"], audio, video')) { if (st.model?.type === 'things') clear(); return; }
    // A press on what is already selected may be the start of moving it.
    if (st.model && kit.grab?.(e, wholes().find((w) => w.contains(t) && !(st.model.type === 'range' && lettered(w))) || null)) return;
    const again = Date.now() - lastPress.t < 500 && Math.hypot(e.clientX - lastPress.x, e.clientY - lastPress.y) < 6;
    lastPress.t = 0;
    within = null;
    stack.length = 0;
    const on = doc.activeElement;
    const typing = on?.isContentEditable && on.contains(t) && on !== doc.body;
    if (st.model) set(null);
    if (typing || again) return;
    // Pressing on letters already selected would start the browser's own drag
    // of that text; here it starts a new selection.
    if (!win.getSelection().isCollapsed) win.getSelection().removeAllRanges();
    const mode = modeOf(t);
    dragging = true;
    const host = editable(t);
    // The browser starts its own selection from this press only where nothing
    // is editable, so the fields let go of it first.
    if (on?.isContentEditable && on !== doc.body) on.blur();
    unlock();
    lock();
    press = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, host, ...(mode ? { ...mode, cells: candidates(mode.region, mode.mode) } : {}) };
  }, true);
  doc.addEventListener('selectstart', (e) => { if (press?.region) e.preventDefault(); }, true);
  win.addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.id) return;
    if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) press.moved = true;
    if (press.moved && press.region) sweep(e);
    else if (press.moved) follow(e);
  });
  // Put the caret where a click landed, in the field that is there.
  function caret(host, e) {
    if (!host?.isConnected) return;
    host.focus({ preventScroll: true });
    const c = doc.caretPositionFromPoint?.(e.clientX, e.clientY);
    let r = null;
    if (c) { r = doc.createRange(); r.setStart(c.offsetNode, c.offset); } else r = doc.caretRangeFromPoint?.(e.clientX, e.clientY) || null;
    if (r && host.contains(r.startContainer)) { const s = win.getSelection(); s.removeAllRanges(); s.addRange(r); }
  }
  function release(e) {
    const p = press;
    if (!p || e.pointerId !== p.id) return;
    press = null;
    dragging = false;
    boxOfSpan();
    // Held as the browser's own selection too, so copy and speech agree with it.
    if (p.range && st.model) { const n = win.getSelection(); n.removeAllRanges(); n.addRange(p.range); }
    if (!p.moved && e.type === 'pointerup') {
      lastPress = { t: Date.now(), x: e.clientX, y: e.clientY };
      unlock();
      caret(p.host, e);
    } else if (!st.model) unlock();
    else if (p.moved && !p.range && !p.region && p.host?.isConnected) {
      const sel = win.getSelection(), r = sel.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0).cloneRange() : null;
      if (r && p.host.contains(r.startContainer) && p.host.contains(r.endContainer)) {
        const back = sel.focusNode === r.startContainer && sel.focusOffset === r.startOffset;
        within = p.host;
        unlock();
        p.host.focus({ preventScroll: true });
        sel.removeAllRanges();
        if (back) { sel.setBaseAndExtent(r.endContainer, r.endOffset, r.startContainer, r.startOffset); } else sel.addRange(r);
      }
    }
    if (st.model) tell();
  }
  win.addEventListener('pointerup', release);
  win.addEventListener('pointercancel', release);
  doc.addEventListener('click', (e) => { if (e.altKey && active() && e.target.closest && partAround(e.target)) { e.preventDefault(); e.stopPropagation(); } }, true);
  doc.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || !active()) return;
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { if (e.key === 'ArrowUp' ? wider() : st.model && narrower()) e.preventDefault(); return; }
    if (e.key === 'Escape' && st.model) { e.preventDefault(); clear(); return; }
    if ((e.key === 'Backspace' || e.key === 'Delete') && st.model && !editable(doc.activeElement) && !doc.activeElement?.matches?.('input, select, textarea')) {
      const els = wholes();
      if (els.length && els.every(isItemEl)) { e.preventDefault(); clear(); kit.removeAll(els); }
    }
  });

  const style = doc.createElement('style');
  style.setAttribute('data-marble-transient', '');
  style.textContent = CSS_TEXT;
  quiet(() => (doc.head || doc.documentElement).appendChild(style));

  return {
    active,
    get locked() { return !!locked; },
    get: describe,
    els: () => (st.model ? wholes() : []),
    // Every whole thing it holds, when it holds nothing by halves.
    clean: () => !!st.model && ![...st.marks].some(([el, v]) => v === 'part' && leaf(el)),
    set: (el) => { stack.length = 0; if (!el) return clear(); if (Array.isArray(el)) { const top = partAround(el[0]) || doc.body; set({ type: 'things', els: el }, el.every((x) => (partAround(x) || doc.body) === top) ? top : doc.body); } else pick(el); return describe(); },
    wider, narrower, clear,
    // A press on something selected that turned out to be a click.
    click(e) { clear(); caret(editable(doc.elementFromPoint(e.clientX, e.clientY)), e); },
    // The page changed under it: keep what is still there.
    refresh() {
      if (!st.model || press) return;
      st.T = null;
      if (st.model.type === 'things') { const els = st.model.els.filter((x) => x.isConnected); if (!els.length && !(st.model.span && st.model.region.isConnected)) return void set(null); st.model = { ...st.model, els }; } else if (!st.root?.isConnected || st.model.range.collapsed) return void set(null);
      if (!st.root?.isConnected) return void set(null);
      measure();
      if (!st.marks.size && !st.model.span) return void set(null);
      boxOfSpan();
      render();
    },
  };
}
