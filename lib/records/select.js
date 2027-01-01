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
// Nothing has to be declared to be held. What the author declared has a name and
// values; everything else on the page is found by how it is laid out, so that
// whatever can be seen can be selected: a box is a thing, a box that only wraps
// one other is that other, boxes that sit together are a group, and what is set
// inside a run of words (a link, a tag, a bit of code) or drawn inside a picture
// (a bar, a label) is a thing of its own when it is pointed at.
//
//   drag                     select, across fields that take typing too
//   ⌥-click                  the thing under the pointer; again, what holds it
//                            (a link, a button and a shape in a drawing too)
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
import { asOneReading, recordOf, isPartEl, isItemEl, isListEl, kindOf, calc, display, formatWorked, titleOf, titleField, TYPES, NUMERIC } from './core.js';
import { parsePlace } from './decl.js';

const NODE = '[data-marble-part], [data-marble-field], [data-marble-do], [data-marble-select], p, h1, h2, h3, h4, h5, h6, label, li, dt, dd, th, td, figure, figcaption, blockquote, pre, img, svg, canvas, video';
const SKIP = 'template, script, style, [data-marble-transient]:not([data-marble-of]), [data-marble-select="none"]';
const ATOM = 'output, input, select, textarea, button, progress, meter, hr, img, svg, canvas, video, audio, iframe, object, embed, details:not([open]), [data-marble-do], [data-marble-select="whole"]';
const CONTROL = 'a[href], button, input, select, textarea, output, progress, meter, img, svg, canvas, video, audio, iframe, object, embed';
const SET_IN_WORDS = 'a[href], code, kbd, samp, mark, time, abbr';
const SHAPE = 'g, path, rect, circle, ellipse, line, polyline, polygon, text, image, use, foreignObject';
const ITEM = 'li, dt, dd, td, th, tr, figcaption, label';
const SVG = 'http://www.w3.org/2000/svg';
const DECLARED = '[data-marble-part], [data-marble-field], [data-marble-do], [data-marble-select="whole"]';
const WHOLE = 'marble-sel-whole', PART = 'marble-sel-part', TEXT = 'marble-sel-text', LIT = 'marble-sel-lit', RING = 'marble-sel-ring', NONE = 'marble-sel-through', IN = 'marble-sel-in';
export const V2 = '[data-marble-part*="{"]';

const CSS_TEXT = `
:where(.marble-sel-whole, .marble-unlit)::selection, :where(.marble-sel-whole, .marble-unlit) ::selection { background: transparent; color: inherit; }
:where(.marble-sel-text, .marble-sel-beside)::selection, :where(.marble-sel-text) ::selection { background: Highlight; color: HighlightText; }
.marble-sel-whole { box-shadow: inset 0 0 0 100vmax color-mix(in srgb, Highlight 24%, transparent), 0 0 0 1px color-mix(in srgb, Highlight 24%, transparent) !important; }
:where(.marble-sel-whole) { border-radius: 3px; }
.marble-sel-whole.marble-sel-item { box-shadow: inset 0 0 0 100vmax color-mix(in srgb, Highlight 24%, transparent), 0 0 0 1px color-mix(in srgb, Highlight 55%, transparent) !important; }
:where(.marble-sel-whole.marble-sel-item) { border-radius: 6px; }
.marble-sel-whole.marble-sel-list, .marble-sel-whole.marble-sel-thing { box-shadow: inset 0 0 0 100vmax color-mix(in srgb, Highlight 14%, transparent), 0 0 0 2px Highlight !important; }
:where(.marble-sel-whole.marble-sel-list, .marble-sel-whole.marble-sel-thing) { border-radius: 8px; }
.marble-sel-whole.marble-sel-lit { box-shadow: inset 0 0 0 100vmax color-mix(in srgb, Highlight 24%, transparent), 0 0 0 1px color-mix(in srgb, Highlight 70%, transparent) !important; }
.marble-sel-whole.marble-sel-in { box-shadow: inset 0 0 0 100vmax color-mix(in srgb, Highlight 18%, transparent) !important; }
.marble-sel-whole.marble-sel-ring { box-shadow: 0 0 0 2px Highlight !important; }
.marble-sel-whole.marble-sel-through { box-shadow: none !important; }
:is(img, video, canvas, iframe, object, embed, svg, svg *).marble-sel-whole { outline: 2px solid Highlight !important; outline-offset: 1px; }
:where(.marble-sel-box) { position: fixed; z-index: 2147482000; pointer-events: none; border-radius: 4px; background: color-mix(in srgb, Highlight 14%, transparent); box-shadow: 0 0 0 1px Highlight; }
:where(.marble-sel-box.marble-sel-band) { background: none; border-radius: 8px; box-shadow: 0 0 0 2px Highlight; }
@media (forced-colors: active) { :where(.marble-sel-whole) { outline: 2px solid Highlight; } }
@media print { .marble-sel-whole { box-shadow: none !important; outline: 0 !important; } }
`;

const norm = (s) => String(s).replace(/\s+/g, ' ').trim();

export function selector(kit) {
  const { doc, win, quiet } = kit;
  const st = { model: null, root: null, T: null, marks: new Map() };
  const stack = [], drawnOn = new Map();
  let aimed = null, letGo = 0;
  let level = null, dragging = false, press = null, locked = null, said = '', lastPress = { t: 0, x: 0, y: 0 };
  const active = () => !!doc.querySelector(V2);
  const editable = (el) => el?.closest?.('[contenteditable]:not([contenteditable="false"])') || null;

  // ------------------------------------------------------------ the levels
  // What is on the page, as things and what holds them. `inner` things are the
  // ones a drag does not count apart from what they are in: a link in a
  // sentence is some of its letters, and a bar is some of its chart. Pointing
  // at one still holds it. A box beside loose words is not in their line, so it
  // is counted as any other box is.
  const inline = (cs) => cs.display === 'inline' || cs.display.startsWith('ruby');
  const says = (t) => /[\p{L}\p{N}]/u.test(t);
  // Whether it has a ground or an edge of its own. Asked before it is marked
  // and remembered, since a mark is a shadow too.
  const known = new WeakMap();
  const looks = (el) => hasGround(el);
  function hasGround(el, cs) {
    if (known.has(el) && drawnOn.has(el)) return known.get(el);
    const v = grounded(cs || win.getComputedStyle(el));
    known.set(el, v);
    return v;
  }
  function grounded(cs) {
    if (cs.boxShadow !== 'none' || cs.backgroundImage !== 'none' || !/^transparent$|[,/] ?0\)$/.test(cs.backgroundColor)) return true;
    return ['Top', 'Right', 'Bottom', 'Left'].filter((e) => parseFloat(cs[`border${e}Width`]) > 0 && !/none|hidden/.test(cs[`border${e}Style`])).length > 1;
  }
  function treeOf(root) {
    const grounds = new Map(), looks = (el) => { let v = grounds.get(el); if (v === undefined) grounds.set(el, v = hasGround(el, css(el))); return v; };
    const up = new Map(), down = new Map(), inner = new Set(), loose = new Set();
    const styles = new Map();
    const css = (el) => { let v = styles.get(el); if (!v) styles.set(el, v = win.getComputedStyle(el)); return v; };
    const hang = (el, par) => { up.set(el, par); if (!down.has(par)) down.set(par, []); down.get(par).push(el); };
    const away = (el) => el.matches(SKIP) || css(el).display === 'none';
    // Words of its own, as against words in the boxes it holds.
    const wordy = (el) => [...el.childNodes].some((n) => (n.nodeType === 3 ? says(n.data) : n.nodeType === 1 && !n.matches(NODE) && !n.matches(CONTROL) && !away(n) && (css(n).display === 'contents' || inline(css(n))) && wordy(n)));
    function shapes(el, par) {
      for (const c of el.children) {
        if (c.matches(SKIP) || c.matches('defs, title, desc, clipPath, mask, marker, symbol, linearGradient, radialGradient, pattern')) continue;
        const thing = c.getClientRects().length > 0 && (c.matches(DECLARED) || (c.matches(SHAPE) && !(c.localName === 'g' && c.children.length < 2)));
        if (thing) { hang(c, par); inner.add(c); }
        if (c.localName !== 'foreignObject') shapes(c, thing ? c : par);
      }
    }
    // Hangs what `el` holds under `par`. `mixed`: it is a run of words, so what
    // the author did not declare in it is set in those words.
    function walk(el, par, mixed) {
      for (const c of el.children) {
        if (away(c)) continue;
        const cs = css(c);
        if ((cs.display === 'contents' && !c.matches(NODE)) || c.matches('tbody:not([data-marble-field], [data-marble-part]), thead, tfoot')) { walk(c, par, mixed); continue; }
        const named = c.matches(NODE), words = wordy(c), flows = inline(cs);
        const there = cs.visibility === 'visible' && c.getClientRects().length > 0;
        const atom = c.matches(ATOM);
        let thing = there && (named || c.matches(CONTROL) || c.matches(ATOM) || (flows ? c.matches(SET_IN_WORDS) || looks(c) : words || c.children.length > 0 || looks(c)));
        // An empty box is worth holding only if it is something to see.
        if (thing && !named && !atom && !norm(c.textContent) && !c.querySelector(CONTROL) && !looks(c) && !c.querySelector('*')) thing = false;
        if (thing) {
          hang(c, par);
          looks(c);
          if (mixed && !named && cs.display.startsWith('inline')) inner.add(c);
          if (words) loose.add(c);
        }
        if (atom) { if (thing && c.localName === 'svg' && !c.matches('[data-marble-do] *')) shapes(c, c); continue; }
        if (cs.contentVisibility === 'hidden') continue;
        walk(c, thing ? c : par, thing ? words : (flows && mixed) || words);
        // A box that only wraps one thing is that thing.
        const ks = down.get(c);
        if (thing && (!named || c.matches('figure:not([data-marble-part], [data-marble-field], [data-marble-do], [data-marble-select])')) && c.matches('div, span, main, center, figure, section, article, header, footer') && ks && ks.length === 1 && !words && !looks(c) && !inner.has(ks[0])) {
          const at = down.get(par);
          at[at.indexOf(c)] = ks[0];
          up.set(ks[0], par);
          up.delete(c); down.delete(c);
          if (inner.delete(c)) inner.add(ks[0]);
        }
      }
    }
    walk(root, root, wordy(root));
    const counted = new Map();
    for (const [el, ks] of down) counted.set(el, ks.filter((k) => !inner.has(k)));
    const all = [...up.keys()].filter((el) => !inner.has(el)), leaves = all.filter((el) => !counted.get(el)?.length), end = new Set(leaves);
    return {
      root, css, has: (el) => up.has(el), up: (el) => up.get(el) || null, all: () => all, leaves: () => leaves, isLeaf: (el) => end.has(el),
      kids: (el) => counted.get(el) || [], under: (el) => down.get(el) || [], inner: (el) => inner.has(el), loose: (el) => loose.has(el),
    };
  }
  // The page holds still while a press is down, so it is read once for it.
  const trees = new Map();
  const readTree = (root) => { if (!press) return treeOf(root); if (!trees.has(root)) trees.set(root, treeOf(root)); return trees.get(root); };
  const tree = () => (st.T && st.T.root === st.root ? st.T : (st.T = readTree(st.root)));
  // The page's own chrome, as against a value the page draws in its place.
  const chrome = (el) => !!el.closest('[data-marble-transient]:not([data-marble-drawn], [data-marble-layer], [data-marble-layer] *, [data-marble-of])');
  const rank = (el) => (el === doc.body ? 'page' : isItemEl(el) ? 'item' : isPartEl(el) ? 'part' : isListEl(el) ? 'list' : tree().kids(el).length > 1 ? 'group' : 'field');
  const leaf = (el) => !tree().kids(el).length;
  // In or out, never by halves: a value, a picture, a button, and a link drawn as one.
  const atomic = (el) => el.matches(ATOM) || (el.localName === 'a' && tree().has(el) && !tree().inner(el) && looks(el));
  const lettered = (el) => leaf(el) && !atomic(el) && !!norm(el.textContent);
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
    if (el.matches('td, th')) return cellName(el);
    if (el.localName === 'tr') return start(el.cells[0]) || brief(cellsOf(el)) || 'row';
    if (el.hasAttribute('data-marble-do') || el.localName === 'button') return `${norm(el.textContent) || el.getAttribute('aria-label') || ''} button`.trim();
    if (fieldName(el)) return fieldName(el).replace(/-/g, ' ');
    if (el.localName === 'a') return `${norm(el.textContent) || el.getAttribute('aria-label') || ''} link`.trim();
    if (r === 'group' || el.localName === 'details') return headOf(el) || groupOf(el);
    if (el.localName === 'svg') return brief(el.getAttribute('aria-label') || el.querySelector(':scope > title')?.textContent) || start(el.closest('figure')?.querySelector('figcaption')) || start(el.querySelector('text')) || 'drawing';
    if (el.localName === 'img') return brief(el.alt) || start(el.closest('figure')?.querySelector('figcaption')) || 'picture';
    if (el.matches('input, select, textarea, meter, progress')) return norm(el.getAttribute('aria-label') || el.labels?.[0]?.textContent || el.name || '') || 'control';
    if (el.namespaceURI === SVG && el.localName !== 'svg') return norm(el.querySelector(':scope > title')?.textContent || el.getAttribute('aria-label') || '') || (el.localName === 'text' ? norm(el.textContent) : start(el.querySelector('text')) || 'shape');
    const all = norm(el.textContent);
    return start(el) || (all.length < 4 && all) || kindWord(el);
  }
  // Its first few words, which is how a person tells one line from the next.
  const start = (el) => brief(el?.localName === 'svg' ? '' : textIn(el));
  const cellsOf = (tr) => [...(tr?.cells || [])].map((c) => norm(c.textContent)).filter(says).join(', ');
  const textIn = (el) => { if (!el?.querySelector?.('style, script, template')) return el?.textContent; const w = doc.createTreeWalker(el, 4); let s = ''; while (w.nextNode() && s.length < 200) if (!w.currentNode.parentElement.closest('style, script, template')) s += `${w.currentNode.data} `; return s; };
  const brief = (text) => { const all = norm(text || '').split(' '); const few = all.slice(0, 6).join(' '); const cut = few.length > 48 ? `${few.slice(0, 46).trim()}…` : all.length > 6 ? `${few.replace(/[,;:.]$/, '')}…` : few; return says(cut) ? cut : ''; };
  // A cell is its row and its column.
  function cellName(el) {
    const row = el.parentElement, table = el.closest('table'), head = table?.rows[0];
    const across = head && head !== row && [...head.cells].every((c) => c.localName === 'th') ? start(head.cells[el.cellIndex]) : '';
    const down = el.cellIndex > 0 ? start(row.cells[0]) : '';
    return [down, across].filter(Boolean).join(', ') || start(el) || 'cell';
  }
  function kindWord(el) {
    return /^h[1-6]$/.test(el.localName) ? 'heading' : ({ p: 'paragraph', figcaption: 'caption', aside: 'note', td: 'cell', th: 'heading', tr: 'row', div: 'box', span: 'words', b: 'words', strong: 'words', em: 'words', i: 'mark', dt: 'name', dd: 'value', summary: 'line', canvas: 'drawing', figure: 'figure', table: 'table', g: 'shape', path: 'shape', rect: 'shape', circle: 'shape', line: 'shape', polyline: 'shape', polygon: 'shape', ellipse: 'shape', text: 'label', code: 'code', kbd: 'key', hr: 'line', li: 'line', img: 'picture', svg: 'drawing', label: 'label' })[el.localName] || el.localName;
  }
  // A group is called what it is headed, or by what it is a group of.
  function headOf(el) {
    const own = el.getAttribute('aria-label') || norm(el.querySelector('h1, h2, h3, h4, h5, h6, caption, figcaption, legend, summary')?.textContent || '');
    return own.length > 60 ? `${own.slice(0, 57).trim()}…` : own;
  }
  function groupOf(el) {
    const ks = tree().kids(el), of = new Set(ks.map((k) => (k.matches('a') ? 'link' : k.matches('button') ? 'button' : k.matches('li') ? 'line' : k.matches('tr, tbody, thead') ? 'row' : k.matches('p') ? 'paragraph' : k.matches('img, svg') ? 'picture' : '')));
    if (el.localName === 'table') return brief(cellsOf(el.rows[0])) || 'table';
    const [one] = of;
    const first = () => (tree().loose(el) ? start(el) : ks.slice(0, 4).map(start).find(Boolean) || '');
    if (of.size !== 1 || !one || ks.length < 2) return first() || 'group';
    return /link|button|picture/.test(one) || !first() ? count(ks.length, one) : `${count(ks.length, one)} from “${first()}”`;
  }
  const count = (n, one) => `${n} ${n === 1 ? one : one.endsWith('s') ? one : `${one}s`}`;
  function whatIs(el, how) {
    const r = rank(el), n = nameOf(el);
    if (how === 'whole') {
      if (r === 'page') return 'The whole page';
      if (r === 'list') return `All ${tree().kids(el).filter(isItemEl).length} ${n}`;
      if (r === 'item') return `“${n}”`;
      if (r === 'part') return `The whole ${n}`;
      if (r === 'group' && /^\d+ (?:link|button|picture|line|row|paragraph)s?\b/.test(n)) return n;
      if (r === 'group' || el.localName === 'details') return n === 'group' ? 'The group' : `“${n}”`;
      const t = el.matches(DECLARED) ? wordsOf(recOf(el)) : '';
      if (t && t !== norm(el.textContent)) return `The ${n} of “${t}”`;
      return el.matches(DECLARED) || el.matches('button, a') || n === kindWord(el) || (leaf(el) && fieldName(el)) ? `The ${n}` : `The ${kindWord(el)} “${n}”`;
    }
    if (leaf(el)) return `${count(letters(el).split(' ').filter(Boolean).length, 'word')} of the ${fieldName(el) ? n : kindWord(el)}`;
    const on = tree().kids(el).filter((k) => st.marks.has(k));
    const wholes = on.filter((k) => st.marks.get(k) === 'whole').length, parts = on.length - wholes;
    if (r === 'list') { const one = recOf(on[0] || el)?.coll.kind || 'item'; return parts ? (wholes ? `${count(wholes, one)}, and part of ${parts === 1 ? 'another' : parts}` : `Part of ${count(parts, one)}`) : `${count(wholes, one)} of ${tree().kids(el).filter(isItemEl).length}`; }
    return `Part of ${r === 'page' ? 'the page' : r === 'item' || (r === 'group' && !/^(?:\d+ |group$)/.test(n)) ? `“${n}”` : `the ${n}`}`;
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
    if (atomic(el) || !full) {
      const c = clip(r, el, true);
      return c.collapsed || (full && !norm(c.toString())) ? 'none' : 'whole';
    }
    const got = norm(clip(r, el).toString());
    return !got ? 'none' : got === full ? 'whole' : 'part';
  }
  // How much of its own words, leaving out those of the things it holds.
  function ownWords(r, el) {
    let all = 0, got = 0;
    const T = tree(), walker = doc.createTreeWalker(el, 4);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!says(n.data)) continue;
      let h = n.parentElement;
      while (h !== el && !(T.has(h) && !T.inner(h))) h = h.parentElement;
      if (h !== el || n.parentElement.closest(SKIP)) continue;
      all += norm(n.data).length;
      if (r.intersectsNode(n)) got += norm(n.data.slice(n === r.startContainer ? r.startOffset : 0, n === r.endContainer ? r.endOffset : undefined)).length;
    }
    return !got ? 'none' : got >= all ? 'whole' : 'part';
  }
  // Rows of a table and cards that sit together are taken one by one, as the
  // items of a declared list are.
  const card = (el) => rank(el) === 'group' && (el.localName === 'tr' || (!/^(?:table|tbody|thead|tfoot|section|article|main)$/.test(el.localName) && looks(el)));
  // Things side by side are in the order they are read, so the ones a range is
  // in stand together: on a long list both ends of them are found by halves.
  function touched(r, ks) {
    if (ks.length < 32) return ks;
    const one = doc.createRange();
    const first = (from, test) => { let lo = from, hi = ks.length; while (lo < hi) { const mid = (lo + hi) >> 1; one.selectNode(ks[mid]); if (test()) hi = mid; else lo = mid + 1; } return lo; };
    const from = first(0, () => one.compareBoundaryPoints(win.Range.START_TO_END, r) > 0);
    return ks.slice(from, first(from, () => one.compareBoundaryPoints(win.Range.END_TO_START, r) >= 0));
  }
  const measure = () => asOneReading(doc.documentElement, measureAll);
  function measureAll() {
    const marks = (st.marks = new Map());
    const T = tree();
    if (st.model.type === 'range') {
      const walk = (el) => {
        const ks = T.kids(el);
        let v;
        if (!ks.length) v = el === st.root ? 'none' : probe(st.model.range, el);
        else if (el !== st.root && !st.model.range.intersectsNode(el)) return 'none';
        else {
          const on = touched(st.model.range, ks), vs = on.map(walk);
          if (on.length < ks.length) vs.push('none');
          if (T.loose(el)) vs.push(ownWords(st.model.range, el));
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
      // Half a label or half a number means nothing once the drag has gone past
      // it, and half a row of a grid no more than half a row of a table.
      const ends = [...marks].filter(([el, v]) => v === 'part' && leaf(el));
      if (ends.length && [...marks.keys()].filter(leaf).length > 1) for (const [el] of ends) if (norm(el.textContent).length <= 24 && !editable(el)) { marks.set(el, 'whole'); st.items = true; }
      for (const el of [...marks.keys()]) {
        if (marks.get(el) !== 'part') continue;
        const rows = rowsOf(el, T.kids(el)).filter((r) => r.some((k) => marks.has(k)));
        if (rows.length > 1) for (const k of rows.flat()) if (marks.get(k) !== 'whole') { marks.set(k, 'whole'); st.items = true; }
      }
      for (const el of [...marks.keys()]) {
        const one = rank(el) === 'list' ? isItemEl : card, on = T.kids(el).filter((k) => marks.has(k) && one(k));
        if (on.length < 2) continue;
        for (const k of on) if (marks.get(k) !== 'whole') { marks.set(k, 'whole'); st.items = true; }
        for (let p = el; p && (p === el || rank(p) === 'group') && T.kids(p).every((k) => marks.get(k) === 'whole') && !(T.loose(p) && ownWords(st.model.range, p) !== 'whole'); p = T.up(p)) marks.set(p, 'whole');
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
      const on = T.under(l).filter((k) => marks.has(k));
      if (on.length !== 1) break;
      l = on[0];
    }
    return l;
  }

  // ------------------------------------------------------------ levels nothing holds
  // A reader sees two that no element is: a heading and what is under it, and a
  // row of a grid whose cells were set one after another. Both are held as the
  // things they are made of, and come between a thing and what holds it.
  const headRank = (el) => {
    if (/^h[1-6]$/.test(el.localName)) return +el.localName[1];
    if (!lettered(el) || el.matches('button, a, td, th, li')) return 0;
    const cs = tree().css(el);
    return +cs.fontWeight >= 600 && !cs.display.startsWith('inline') && norm(el.textContent).length <= 80 ? 7 : 0;
  };
  const ruled = (el) => { const cs = tree().css(el); return el.localName === 'hr' || (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' && !(parseFloat(cs.borderBottomWidth) > 0)); };
  function rowsOf(par, ks) {
    if (ks.length < 4 || !(par.localName === 'dl' || tree().css(par).display.endsWith('grid'))) return [];
    const tag = (k) => k.localName, sort = (k) => `${k.localName}.${k.classList[0] || ''}`;
    if (par.localName === 'dl' && ks[0].localName === 'dt') { const out = []; for (const k of ks) { if (k.localName === 'dt' && out.at(-1)?.at(-1).localName !== 'dt') out.push([]); out.at(-1).push(k); } return out.length > 1 ? out : []; }
    for (const of of [tag, sort]) {
      for (let n = 2; n <= 8 && n * 2 <= ks.length; n += 1) {
        if (new Set(ks.slice(0, n).map(of)).size < 2) continue;
        // A line under the rows (a total, a state) is not one of them.
        const m = Math.floor(ks.length / n);
        if (ks.slice(0, m * n).every((k, i) => of(k) === of(ks[i % n])) && (m * n === ks.length || (ks.length - m * n === 1 && sort(ks.at(-1)) !== sort(ks[0])))) return Array.from({ length: m }, (_, i) => ks.slice(i * n, i * n + n));
      }
    }
    return [];
  }
  function bandsOf(par) {
    const ks = tree().kids(par);
    if (ks.length < 3 || ks.length > 600) return [];
    const out = rowsOf(par, ks).map((els) => ({ kind: 'row', els, head: els[0] }));
    if (out.length) return out;
    const ranks = ks.map(headRank);
    if (/grid|flex/.test(tree().css(par).display) && !/^column/.test(tree().css(par).flexDirection) && tree().css(par).gridTemplateColumns.split(' ').length > 1) return [];
    ranks.forEach((rank, i) => {
      if (!rank) return;
      let j = i + 1;
      if (rank === 7) j = ranks[j] === 0 && ks[j] && !ruled(ks[j]) ? j + 1 : j;
      else while (j < ks.length && !(ranks[j] && ranks[j] <= rank) && !ruled(ks[j])) j += 1;
      if (j - i > 1 && j - i < ks.length) out.push({ kind: 'section', els: ks.slice(i, j), head: ks[i] });
    });
    return out;
  }
  // The least of them that holds these and more than these.
  function bandAround(els) {
    const par = els.length && tree().up(els[0]);
    if (!par || els.some((e) => tree().up(e) !== par)) return null;
    return bandsOf(par).filter((b) => b.els.length > els.length && els.every((e) => b.els.includes(e))).sort((a, b) => a.els.length - b.els.length)[0] || null;
  }

  // ------------------------------------------------------------ drawing
  // A thing with no ground of its own is lit through what it holds: a card or a
  // button in it is solid, and would stay unlit on a tint laid behind it.
  const seeThrough = (el) => tree().kids(el).length > 0 && !looks(el) && !el.matches(ATOM);
  function light(el, want) {
    for (const k of tree().kids(el)) {
      if (seeThrough(k) && (rank(k) === 'group' || k.localName === 'tr')) light(k, want);
      else { want.set(k, [WHOLE, ...(looks(k) ? [LIT] : [])]); solid(k, want); }
    }
  }
  // What is solid inside a thing that is lit takes the light too.
  function solid(el, want) {
    for (const k of tree().kids(el)) {
      if (looks(k) && !k.matches('img, video, canvas, iframe, object, embed, svg')) want.set(k, [WHOLE, IN]);
      solid(k, want);
    }
  }
  // Until a press is let go the browser goes on with a selection of its own,
  // which can reach over things that are not held here. It is put out on those.
  function besides(want) {
    const sel = win.getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    const r = sel.getRangeAt(0), out = (k) => { if (r.intersectsNode(k)) want.set(k, ['marble-unlit']); };
    const inside = (el) => { for (const k of touched(r, tree().kids(el))) { if (st.marks.get(k) === 'part') inside(k); else if (!want.has(k)) out(k); } };
    inside(st.root);
    for (let n = st.root; n !== doc.body && n.parentElement && !n.contains(r.commonAncestorContainer); n = n.parentElement) for (const k of touched(r, [...n.parentElement.children])) if (k !== n) out(k);
  }
  // While something is held whole its own mark says so, and the browser's
  // highlight is put out on it. That is said on the thing alone: said on what
  // holds it, or for every element, it would have the whole page styled again
  // each time a selection began and ended.
  function render() {
    const want = new Map();
    const selecting = !!st.model && [...st.marks.values()].includes('whole');
    if (selecting) for (const el of doc.querySelectorAll('[data-marble-select="none"]')) want.set(el, ['marble-unlit']);
    level = !st.model ? null : st.marks.size ? meet() : st.model.region;
    for (const [el, v] of st.marks) {
      if (el === doc.body) continue;
      const asText = v === 'whole' && st.model.type === 'range' && el === level && lettered(el);
      const r = rank(el);
      const cls = v === 'part' ? [PART] : asText ? [TEXT] : [WHOLE, ...(r === 'item' ? ['marble-sel-item'] : r === 'list' ? ['marble-sel-list'] : r === 'part' || (r === 'group' && el.localName !== 'tr') ? ['marble-sel-thing'] : [])];
      if (v === 'part' && st.model.type === 'range' && (leaf(el) || tree().loose(el))) cls.push('marble-sel-letters', ...(selecting ? ['marble-sel-beside'] : []));
      want.set(el, cls);
      if (v === 'whole' && !asText && seeThrough(el) && (r === 'group' || tree().kids(el).some((k) => looks(k)))) {
        light(el, want);
        want.set(el, [...cls, el === level ? RING : NONE]);
      } else if (v === 'whole' && !asText) solid(el, want);
    }
    if (selecting && press) besides(want);
    quiet(() => {
      for (const [el, cls] of drawnOn) { const w = want.get(el) || []; const off = cls.filter((c) => !w.includes(c)); if (off.length) { el.classList.remove(...off); if (!el.getAttribute('class')) el.removeAttribute('class'); } }
      for (const [el, cls] of want) if (!cls.every((c) => el.classList.contains(c))) el.classList.add(...cls);
      doc.body.classList.toggle('marble-selecting', selecting);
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
      if (f.type === 'records' || f.type === 'these' || f.type === 'referrers') continue;
      let v = rec.values[f.name];
      if (f.ast) { try { v = calc(kit.model(), f.ast, rec); } catch { v = null; } } else if (f.type === 'toggle') v = v !== null;
      else if (v !== null && v !== undefined && NUMERIC.has(f.type)) v = +v;
      out[f.name] = v ?? null;
    }
    return out;
  }
  const over = (el) => (st.marks.get(el) === 'whole' || (st.marks.has(el) && leaf(el)) ? [el] : tree().kids(el).filter((k) => st.marks.has(k)).flatMap(over));
  const wholes = () => [...st.marks].filter(([el, v]) => v === 'whole' && el !== doc.body).map(([el]) => el);
  function describe() {
    if (!st.model || !level) return null;
    const how = st.marks.get(level), { band } = st.model;
    const path = [];
    for (let n = level; n; n = tree().up(n)) if (n !== doc.body && (n.matches(DECLARED) || n === level)) path.unshift(nameOf(n));
    const m = kit.model();
    return {
      level: band ? 'group' : rank(level) === 'field' && how !== 'whole' && leaf(level) ? 'text' : rank(level),
      whole: how === 'whole' || !!band,
      name: band ? start(band.head) : nameOf(level),
      what: band ? (band.kind === 'row' ? `The row “${start(band.head)}”` : `“${start(band.head)}” and what is under it`) : st.marks.size ? whatIs(level, how) : `An empty stretch of ${rank(level) === 'list' ? '' : 'the '}${nameOf(level)}`,
      path,
      id: level.getAttribute('data-marble-id') || null,
      element: level,
      things: wholes().map((el) => {
        const r = rank(el), rec = recOf(el), f = r === 'field' && rec ? rec.coll.schema.fields.get(fieldName(el)) : null;
        const said = f ? (f.ast ? formatWorked(calc(m, f.ast, rec), f, m) : TYPES[f.type] === 'words' ? norm(rec.values[f.name] ?? '') : display(f, rec.values[f.name], m)) : null;
        return { level: r, name: nameOf(el), id: el.getAttribute('data-marble-id') || null, ...(r === 'item' || r === 'part' ? { kind: kindOf(el), values: rec ? valuesOf(rec) : {} } : {}), ...(said !== null ? { value: said } : {}), element: el };
      }),
      // Every thing it goes over, an end held in part counted as that thing: what
      // a copy of the interface takes, where a copy of the words takes letters.
      over: st.model.type === 'things' ? st.model.els : over(st.root),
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
  function set(model, root, T = null) {
    st.model = model;
    if (!press || (root && root !== st.root)) st.T = null;
    if (root) st.root = root;
    if (T) st.T = T; // read from the page a moment ago, for this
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
    const T = readTree(root);
    const leaves = T.leaves();
    let on = at;
    while (on && on !== root && !T.isLeaf(on)) on = on.parentElement;
    if (on === root) on = null;
    if (on && !on.matches(ATOM) && !(on.localName === 'a' && looks(on)) && norm(on.textContent)) {
      const c = doc.caretPositionFromPoint?.(x, y);
      const r = c ? null : doc.caretRangeFromPoint?.(x, y);
      const [node, offset] = c ? [c.offsetNode, c.offset] : r ? [r.startContainer, r.startOffset] : [];
      if (node && on.contains(node)) return { letters: true, node, offset, thing: on, past: pastEnd(on, x, y, node, offset) };
    }
    if (on) return { leaf: on, before: true, after: true };
    // In the space inside a thing, its own pieces say where; outside every
    // thing, the page's do.
    let box = at;
    while (box && box !== root && !(T.has(box) && T.kids(box).length)) box = box.parentElement;
    const near = box && box !== root ? leaves.filter((e) => box.contains(e)) : leaves;
    if (!near.length) return {};
    // Off the box it was pressed in, the box is what was pressed.
    const own = box && box !== root && (box.matches(ITEM) || looks(box)) ? { thing: box, past: true } : {};
    const passed = near.filter((e) => { const b = e.getBoundingClientRect(); return b.bottom <= y || (b.top < y && b.right <= x); });
    return passed.length ? { leaf: passed.at(-1), after: true, ...own } : { leaf: near[0], before: true, ...own };
  }
  // Pressed in the empty end of a line, beyond its last letter: from there the
  // letters give none of it, but a person who goes on to another thing began on
  // this one. So it is past the last line of an item; a paragraph of several
  // lines is left to its letters.
  function pastEnd(el, x, y, node, offset) {
    const r = doc.createRange();
    r.selectNodeContents(el);
    const on = [...r.getClientRects()].filter((q) => q.width > 0);
    if (!on.length) return false;
    if (Math.max(...on.map((q) => q.bottom)) - Math.min(...on.map((q) => q.top)) > 1.8 * Math.max(...on.map((q) => q.height))) {
      if (!el.matches(ITEM)) return false;
      r.setStart(node, offset);
      return !says(r.toString()) && !on.some((q) => x <= q.right + 2 && x >= q.left - 2 && y >= q.top && y <= q.bottom);
    }
    return x > Math.max(...on.map((q) => q.right)) + 2 || x < Math.min(...on.map((q) => q.left)) - 2;
  }
  const asThing = (p, other) => (p.past && (other.thing || other.leaf) && !p.thing.contains(other.thing || other.leaf) && !(other.thing || other.leaf).contains(p.thing) ? { leaf: p.thing, before: true, after: true } : p);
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
    const from = placeAt(press.x, press.y, root), to = placeAt(e.clientX, e.clientY, root), p = asThing(from, to), q = asThing(to, from);
    // Chrome, in a frame, sometimes never starts selecting from a press on
    // letters: its caret follows the pointer instead of staying at the press.
    const own = win.getSelection();
    if (p.letters && q.letters && own.rangeCount && own.isCollapsed && (own.anchorNode !== p.node || Math.abs(own.anchorOffset - p.offset) > 1)) press.taken = true;
    press.range = p.letters && q.letters && !press.taken ? null : between(p, q);
    // Then its letters are marked here, as they are from a press on a control.
    if (press.taken && press.range) { const n = win.getSelection(); n.removeAllRanges(); n.addRange(press.range); }
    if (press.range && (a || b)) set({ type: 'range', range: press.range }, root);
    else if (!(p.letters && q.letters) && st.model) set(null);
  }
  const partAround = (n) => { let hit = null; for (let e = n?.nodeType === 1 ? n : n?.parentElement; e; e = e.parentElement) if (e.hasAttribute('data-marble-part')) hit = e; return hit; };
  // The field a drag began and ended in. It has the caret, so the letters
  // chosen can be typed over, cut or deleted like any others.
  let within = null;
  function readNative() {
    if (press?.region) return;
    if (press?.range) { if (st.marks.size) render(); return; }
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
    // The browser telling of the letters just held here, which is no news.
    const held = st.model?.type === 'range' ? st.model.range : null, root = inside || doc.body;
    if (!press && held && root === st.root && held.startContainer === r.startContainer && held.startOffset === r.startOffset && held.endContainer === r.endContainer && held.endOffset === r.endOffset) return;
    set({ type: 'range', range: r.cloneRange() }, root);
  }
  doc.addEventListener('selectionchange', readNative);

  // One thing, whole. Words on their own are selected as text, so ⌘C and a
  // spoken selection see them; anything else is selected as itself.
  function pick(el, root = null, T = null) {
    const top = root || partAround(el) || doc.body;
    if (st.root !== top) { st.root = top; st.T = null; }
    if (T) st.T = T;
    if (el !== top && lettered(el) && !tree().inner(el) && el.localName !== 'a') {
      const r = doc.createRange();
      r.selectNodeContents(el);
      lock();
      const s = win.getSelection();
      s.removeAllRanges();
      s.addRange(r);
      return set({ type: 'range', range: r.cloneRange() }, top, T);
    }
    return set({ type: 'things', els: [el] }, top, T);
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
    const band = bandAround(st.marks.get(level) === 'whole' ? [level] : tree().kids(level).filter((k) => st.marks.has(k)));
    if (band) { stack.push(snap()); set({ type: 'things', els: band.els, band }, st.root); return true; }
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
  function putBox(r, ring = false) {
    if (!box) { box = doc.createElement('div'); box.setAttribute('data-marble-transient', ''); box.className = 'marble-sel-box'; quiet(() => doc.body.appendChild(box)); }
    quiet(() => box.classList.toggle('marble-sel-band', ring));
    quiet(() => Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${Math.max(1, r.right - r.left)}px`, height: `${Math.max(1, r.bottom - r.top)}px` }));
  }
  function dropBox() { if (box) { const b = box; box = null; quiet(() => b.remove()); } }
  function boxOfSpan() {
    const { span, region, band } = st.model || {};
    // A row or a section nothing holds is ringed as one thing, as any other is.
    if (band) {
      const all = band.els.filter((e) => e.isConnected).map((e) => e.getBoundingClientRect());
      if (!all.length) return dropBox();
      return putBox({ left: Math.min(...all.map((r) => r.left)) - 1, top: Math.min(...all.map((r) => r.top)) - 1, right: Math.max(...all.map((r) => r.right)) + 1, bottom: Math.max(...all.map((r) => r.bottom)) + 1 }, true);
    }
    if (!span || !region.isConnected) return dropBox();
    const a = region.getBoundingClientRect(), at = (from, size, f) => from + size * f;
    putBox(span.axis === 'x' ? { left: at(a.left, a.width, span.from), right: at(a.left, a.width, span.to), top: a.top, bottom: a.bottom } : { left: a.left, right: a.right, top: at(a.top, a.height, span.from), bottom: at(a.top, a.height, span.to) });
  }
  for (const t of ['scroll', 'resize']) win.addEventListener(t, () => { if (box && !press) boxOfSpan(); }, { capture: true, passive: true });
  const modeOf = (el) => { const r = el?.closest?.('[data-marble-select]'); const m = r?.getAttribute('data-marble-select'); return m && /^(along [xy]|box|cells)$/.test(m) ? { region: r, mode: m } : null; };
  function candidates(region, mode) {
    const T = readTree(region);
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
    // What a drag moves is moved by it (place.js). ⌥-click still takes it.
    if (!e.altKey && t.closest('[data-marble-drag]') && !t.closest('input, select, textarea')) return;
    st.T = null; // the page may have moved since the last press
    trees.clear();
    if (e.altKey) {
      if (!partAround(t)) return;
      e.preventDefault();
      e.stopPropagation();
      press = null;
      const root = partAround(t);
      const T = treeOf(root);
      let n = t;
      while (n && n !== root && !T.has(n)) n = n.parentElement;
      n ||= root;
      // Again on the same thing is what holds it. On another thing inside what
      // is held, it is that thing.
      const held = st.model && (wholes().includes(n) || (aimed === n && wholes().some((w) => w.contains(n))));
      if (held) wider(); else { stack.length = 0; pick(n, root, T); }
      aimed = n;
      return;
    }
    aimed = null;
    if (t.closest('input, select, textarea, [draggable="true"], audio, video')) { if (st.model?.type === 'things') clear(); return; }
    // A press on a control is the control's until it is dragged off it, and
    // stays the control's if the page takes the drag for something else.
    const control = t.closest('button, a[href], summary, label');
    if (control) {
      if (st.model?.type === 'things') clear();
      const cs = win.getComputedStyle(t);
      if (cs.touchAction === 'none' || /grab|resize|move/.test(cs.cursor)) return;
      press = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, host: null, control, on: t, down: e };
      return;
    }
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
  // Off the control it began on: from here it is a selection like any other,
  // and letting go is not a click.
  function leave(e) {
    const { control, on, down } = press, b = control.getBoundingClientRect();
    if (down.defaultPrevented || on.hasPointerCapture?.(e.pointerId) || control.hasPointerCapture?.(e.pointerId)) { press = null; return; }
    const out = e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom;
    if (!out && !(control.matches('summary, label') && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 12)) return;
    trees.clear();
    if (doc.activeElement?.isContentEditable && doc.activeElement !== doc.body) doc.activeElement.blur();
    unlock();
    lock();
    stack.length = 0;
    within = null;
    dragging = true;
    press.control = null;
    press.taken = true;
    press.moved = true;
  }
  doc.addEventListener('mousemove', (e) => { if (press?.taken) e.preventDefault(); }, true);
  // A link and a picture would be dragged off the page by the browser, and so
  // would the letters just selected when the hand is quick.
  doc.addEventListener('dragstart', (e) => { const t = e.target.nodeType === 1 ? e.target : e.target.parentElement; if (press && !press.region && !t?.closest('[draggable="true"]')) e.preventDefault(); }, true);
  win.addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.id) return;
    if (press.control) leave(e);
    if (!press || press.control) return;
    if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) press.moved = true;
    if (press.moved && press.region) sweep(e);
    else if (press.moved) { press.at = { x: e.clientX, y: e.clientY }; follow(e); }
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
    // A quick hand lets go past where the last move was told of.
    if (p.moved && !p.region && !p.control && e.type === 'pointerup' && !(p.at?.x === e.clientX && p.at.y === e.clientY)) follow(e);
    press = null;
    trees.clear();
    if (p.control) return;
    if (p.on) letGo = Date.now();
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
  doc.addEventListener('click', (e) => { if (Date.now() - letGo < 80) { letGo = 0; e.preventDefault(); e.stopPropagation(); } }, true);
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
    clean: () => !!st.model && ![...st.marks].some(([el, v]) => v === 'part' && st.model.type === 'range' && leaf(el)),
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
