// Easing: every element in a part fits the room it has, declared or not.
//
// data-marble-hold and data-marble-fit (fit.js) let an author say what matters
// when there is less room. Most of what is on a page nobody said anything
// about, and it still has to work in a column a third as wide as the one it was
// written for. So in every part (data-marble-part) with nothing asked for,
// this looks at each thing where it sits, and where one does not work at the
// width it was given (it runs past its edge, its words are broken or a few
// letters to a line, a drawing's labels are too small to read) it is given the
// least that puts it right:
//
//   room     no wider than what holds it
//   wrap     things in a row go onto a second one
//   cols     a grid has fewer columns, down to one
//   stack    a table's rows become blocks, each value beside its column's name
//   scroll   a thing whose shape is its meaning (a week, a wide table, a
//            drawing) keeps it, and moves sideways under the finger
//   words    a word too long for its line breaks
//   snug     a thing a few pixels too wide is drawn that little smaller, before
//            anything around it is laid out again
//   type     a headline too large for its column is set smaller
//   flow     columns of words too thin to read become one
//
// from the outside in, so that a card that gets its own row has nothing left to
// fix inside. It asks how wide each thing is and never how wide the window is.
// What it did is data-marble-eased, which the page draws and the file never
// holds; it is worked out again from nothing whenever a width changes.
//
// A part that says data-marble-hold="fixed" keeps its size, and is left as it is.
// So is a row its author made to scroll. What is not a part can ask for the same
// (data-marble-fit="each", as in 0.5).
//
// It leans on nothing else here, so a host can load it alone (marble-ease.js).

const ROOTS = '[data-marble-part], [data-marble-fit~="each"]';
const PLACED = '[data-marble-place], [data-marble-place] > [data-marble-part]';
// Held to a size by its author, or standing where its values say: a bar on a timeline is as wide as what it lasts.
const FIXED = `[data-marble-hold="fixed"], ${PLACED}`;
const E = 'data-marble-eased';
const SKIP = 'style, script, template, option, [data-marble-transient]:not([data-marble-drawn], [data-marble-of]), .marble-moving-it';
const LEAST = 7.5; // px, the smallest most of a drawing's words are shown at
const CSS_TEXT = `
:where([data-marble-fit~="each"]) { min-width: 0; max-width: 100%; }
[${E}~="room"] { max-width: 100% !important; min-width: 0 !important; box-sizing: border-box !important; }
:is(img, svg, video, canvas)[${E}~="room"] { height: auto !important; }
[${E}~="wrap"] { flex-wrap: wrap !important; }
[${E}~="wrap"] > * { min-width: min(100%, var(--marble-least, 0px)) !important; max-width: 100% !important; }
[${E}~="cols"] { grid-template-columns: repeat(var(--marble-cols), minmax(0, 1fr)) !important; grid-template-areas: none !important; grid-auto-flow: row !important; }
[${E}~="one"] > * { grid-column: auto !important; grid-row: auto !important; }
[${E}~="words"] { white-space: normal !important; overflow-wrap: anywhere !important; min-width: 0 !important; }
[${E}~="type"] { font-size: var(--marble-type) !important; line-height: 1.16 !important; letter-spacing: -.01em !important; }
[${E}~="snug"] { zoom: var(--marble-snug) !important; }
[${E}~="less"] { font-size: var(--marble-less) !important; }
[${E}~="flow"] { columns: auto !important; }
[${E}~="scroll"] { overflow-x: auto !important; max-width: 100% !important; scrollbar-width: thin; }
table[${E}~="scroll"] { display: block !important; }
table[${E}~="scroll"] [${E}~="roomy"] { min-width: 6.5em !important; }
table[${E}~="scroll"] tr > :first-child { position: sticky; left: 0; min-width: 5.5em !important; background: var(--marble-under, var(--paper, Canvas)); }
[${E}~="scroll"] > [${E}~="wide"], [${E}~="scroll"][${E}~="wide"] > * { min-width: var(--marble-wide) !important; max-width: none !important; }
table[${E}~="stack"], table[${E}~="stack"] :is(tbody, tr, td, th) { display: block !important; width: auto !important; min-width: 0 !important; }
table[${E}~="stack"] :is([${E}~="names"], thead) { display: none !important; }
table[${E}~="stack"] tr { padding: .5em 0 !important; border-bottom: 1px solid var(--line, color-mix(in srgb, currentColor 16%, transparent)); }
table[${E}~="stack"] :is(td, th) { border: 0 !important; padding: .12em 0 !important; }
table[${E}~="stack"] tr > :first-child { font-weight: 600; }
table[${E}~="stack"] td[data-marble-column] { display: grid !important; grid-template-columns: minmax(5em, 38%) minmax(0, 1fr); gap: 0 .8em; }
table[${E}~="tiles"] tr:not([${E}~="names"]) { display: grid !important; grid-template-columns: repeat(auto-fill, minmax(min(100%, 6.5em), 1fr)) !important; gap: .4em .8em !important; }
table[${E}~="tiles"] tr > :first-child:is(th) { grid-column: 1 / -1; }
table[${E}~="tiles"] td[data-marble-column] { display: block !important; text-align: start !important; }
table[${E}~="tiles"] td[data-marble-column]::before { display: block; font-size: .8em; }
table[${E}~="tiles"] :is(input, select) { max-width: 100% !important; box-sizing: border-box; }
table[${E}~="stack"] td[data-marble-column]::before { content: attr(data-marble-column); font-weight: 400; color: var(--muted, color-mix(in srgb, currentColor 65%, transparent)); }
`;

// A choice squeezed until it no longer shows what was chosen. Its box says
// nothing about that, so the words are measured.
let ink = null;
export function pinched(a, cs) {
  const said = a.selectedOptions[0]?.textContent.trim();
  if (!said || a.multiple || !a.clientWidth) return false;
  ink ||= a.ownerDocument.createElement('canvas').getContext?.('2d');
  if (!ink) return false;
  ink.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  // A box is said in whole pixels, and one made to its words is as wide as they are.
  return ink.measureText(said).width > 1.5 + a.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - (cs.appearance === 'none' ? 0 : 12);
}

export function easer(win, { quiet = (fn) => fn(), after = null } = {}) {
  const doc = win.document;
  const css = (el) => win.getComputedStyle(el);
  const seen = (el) => el.nodeType === 1 && !el.matches(SKIP) && (el.checkVisibility ? el.checkVisibility() : el.getClientRects().length > 0);
  const num = (v) => parseFloat(v) || 0;
  const did = (el) => (el.getAttribute(E) || '').split(' ').filter(Boolean);
  // An author's style attribute is put back letter for letter, not as the
  // browser would write it.
  const wrote = new WeakMap();
  // What was wrong, for whoever asks why a page does not look as it was written.
  const why = new WeakMap();
  let found = null;
  const ease = (el, how, vars = {}) => { if (found && !why.has(el)) why.set(el, found); if (Object.keys(vars).length && !wrote.has(el)) wrote.set(el, { was: el.getAttribute('style') }); el.setAttribute(E, [...new Set([...did(el), ...how.split(' ')])].join(' ')); for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v); if (wrote.has(el)) wrote.get(el).now = el.getAttribute('style'); };
  const VARS = ['--marble-snug', '--marble-less', '--marble-under', '--marble-cols', '--marble-least', '--marble-wide'];
  const undo = (el, how) => { const left = did(el).filter((x) => !how.split(' ').includes(x)); if (left.length) el.setAttribute(E, left.join(' ')); else el.removeAttribute(E); const style = wrote.get(el); wrote.delete(el); if (style && style.now === el.getAttribute('style')) { if (style.was === null) el.removeAttribute('style'); else el.setAttribute('style', style.was); return; } if (!VARS.some((v) => el.style.getPropertyValue(v))) return; for (const v of VARS) el.style.removeProperty(v); if (!el.getAttribute('style')) el.removeAttribute('style'); };
  const inner = (el) => { const c = css(el), r = el.getBoundingClientRect(); return { left: r.left + num(c.borderLeftWidth) + num(c.paddingLeft), right: r.right - num(c.borderRightWidth) - num(c.paddingRight) }; };
  const scrolls = (el) => /auto|scroll/.test(css(el).overflowX);

  // ------------------------------------------------------------ what is wrong
  const rg = doc.createRange();
  // Words in a column too narrow for them: one is broken in two, or there are
  // only a few letters to a line.
  // Where spaces are kept (words being typed), the one that ends a line hangs past
  // its edge, and nobody sees it.
  const hung = (c) => (/^(?:preserve|break-spaces)/.test(c.whiteSpaceCollapse || '') || /pre-wrap/.test(c.whiteSpace) ? num(c.fontSize) * 0.4 : 0);
  function tightWords(el) {
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());
    if (!own.length) return false;
    const box = el.getBoundingClientRect(), c = css(el);
    if ((c.whiteSpace.startsWith('pre') && !el.isContentEditable) || c.textOverflow === 'ellipsis') return false;
    let lines = 0, last = null, letters = 0;
    const room = box.right + 2.5 + hung(c);
    for (const n of own) {
      rg.selectNodeContents(n);
      for (const q of rg.getClientRects()) { if (q.width < 1) continue; if (last === null || Math.abs(q.bottom - last) > 4) lines += 1; last = q.bottom; if (q.right > room && c.display !== 'inline') return true; }
      letters += n.data.trim().length;
    }
    if (lines < 2) return false;
    if (el.children.length === 0 && lines > 3 && letters / lines < 10) return true;
    if (letters / lines > 26) return false;
    for (const n of own) {
      for (const w of n.data.matchAll(/[\p{L}\p{N}’']{4,}/gu)) {
        rg.setStart(n, w.index); rg.setEnd(n, w.index + w[0].length);
        const q = [...rg.getClientRects()].filter((x) => x.width > 0.5);
        if (q.length > 1 && q[q.length - 1].top > q[0].top + 2) return true;
      }
    }
    return false;
  }
  // How small a drawing's words are shown, as a share of the least that reads.
  function smallWords(svg) {
    const m = svg.getScreenCTM?.();
    if (!m) return 1;
    const all = [];
    for (const t of svg.querySelectorAll('text, foreignObject *')) { if (!t.textContent.trim() || (t.localName !== 'text' && t.children.length)) continue; const s = num(css(t).fontSize); const k = t.getScreenCTM ? Math.hypot(t.getScreenCTM().a, t.getScreenCTM().b) : Math.hypot(m.a, m.b); if (s * k > 0) all.push([s * k, s]); }
    // A few small marks in it were small where it was drawn.
    const big = all.filter(([, s]) => s >= 8).map(([x]) => x).sort((a, b) => a - b);
    return big.length ? big[Math.floor(big.length / 3)] / LEAST : 1;
  }
  // Something laid over the page (a menu, a form open beside its row) may hang
  // past what it came from. Only what stands in the flow is asked to fit.
  // Nor is what cannot be seen yet (words that come up on a point), nor a line
  // a stylesheet draws on it. Words cut with an ellipsis were meant to be cut,
  // until there is hardly a word left.
  const over = (c) => /^(?:absolute|fixed)$/.test(c.position) && num(c.zIndex) > 0;
  const unlit = (c) => c.visibility === 'hidden' || c.opacity === '0';
  const stroke = (el, c) => /^(?:absolute|fixed)$/.test(c.position) && c.content !== 'none' && c.content !== 'normal';
  // Is this placed by its author to a hair, in something that is?
  const laidOut = (el) => { for (let at = el, n = 0; at && n < 3; at = at.parentElement, n++) { if (css(at).position === 'absolute') return true; if (at.matches('[data-marble-part]')) break; } return false; };
  function runsPast(el) {
    // A slider has two pixels of its own on each side of it.
    if (el.scrollWidth <= el.clientWidth + (el.querySelector(':scope > input[type="range"]') ? 5 : 2)) return false;
    const c = css(el);
    const cut = c.overflowX !== 'visible';
    // A bar on a timeline is as wide as what it stands for, whatever it says.
    if (c.textOverflow === 'ellipsis' && cut) return !laidOut(el) && el.clientWidth < Math.min(el.scrollWidth, num(c.fontSize) * 3.5);
    const right = el.getBoundingClientRect().left + el.clientLeft + el.clientWidth + 2;
    let let_go = false;
    const own = (n) => { for (const t of n.childNodes) if (t.nodeType === 3 && t.data.trim()) { rg.selectNodeContents(t); if (rg.getBoundingClientRect().right > right) return true; } return false; };
    // What is drawn out past its column on purpose (a negative margin) may be, and so may what stands where its values say.
    const walk = (n, more = 0) => {
      for (const k of n.children) {
        if (!seen(k)) continue;
        const d = css(k);
        if (over(d) || unlit(d) || (cut && d.position === 'absolute')) { let_go = true; continue; }
        if (k.matches(PLACED)) { let_go = true; continue; }
        const out = more + Math.max(0, -num(d.marginRight)); if (out > more) let_go = true;
        if (k.getBoundingClientRect().right > right + out) return true;
        if (stroke(k, win.getComputedStyle(k, '::after')) || stroke(k, win.getComputedStyle(k, '::before'))) let_go = true;
        if (d.overflowX === 'visible' && walk(k, out)) return true;
      }
      return false;
    };
    if (stroke(el, win.getComputedStyle(el, '::after')) || stroke(el, win.getComputedStyle(el, '::before'))) let_go = true;
    return own(el) || walk(el) || !let_go;
  }
  const tight = (el) => { const is = isTight(el); if (is) found = el; return is; };
  function isTight(el) {
    // What its author holds to a size is as it should be; whether it has room is
    // for what it is in to say.
    if (!seen(el) || el.matches(FIXED)) return false;
    if (el.localName === 'svg') return smallWords(el) < 0.98;
    const c = css(el);
    if (el.localName === 'select') return pinched(el, c);
    if (c.display !== 'inline' && !scrolls(el) && el.clientWidth > 0 && runsPast(el) && !el.matches('input, select, textarea')) return true;
    return tightWords(el);
  }
  const anyTight = (el) => {
    if (tight(el)) return true;
    if (el.matches(FIXED) || el.localName === 'svg' || el.matches('table') || scrolls(el)) return false;
    for (const k of el.children) if (!k.matches(SKIP) && anyTight(k)) return true;
    return false;
  };

  // A cure is not worse than what it cures. In a table of a hundred words, one
  // heading that hangs a little past its column, or a choice whose name is cut by
  // a few letters, is no reason to lay the whole of it out again.
  function slight(el) {
    if (el.localName === 'select') return true;
    if (el.children.length || el.clientWidth < 1 || el.scrollWidth > el.clientWidth * 1.45) return false;
    return !/\s/.test(el.textContent.trim()) && el.getBoundingClientRect().height < num(css(el).fontSize) * 2.4;
  }
  function worn(kids) {
    let words = 0, few = 0;
    const walk = (el) => {
      if (el.matches(SKIP) || !seen(el)) return false;
      if (el.matches('select, input, textarea') || (!el.children.length && el.textContent.trim())) words += 1;
      if (tight(el)) { if (!slight(el)) return true; few += el.localName === 'select' ? 0.5 : 1; return false; }
      if (el.matches(FIXED) || el.localName === 'svg' || el.matches('table') || scrolls(el)) return false;
      for (const k of el.children) if (walk(k)) return true;
      return false;
    };
    for (const k of kids) if (walk(k)) return true;
    return few > words * 0.06;
  }

  // ------------------------------------------------------------ what helps
  // What is nearest to where it runs over gives way first: a total six pixels too wide is
  // set a little smaller, and the two panes it is in stay two.
  const SNUG = 0.9;
  function snug(el, bad) {
    const by = (el.clientWidth - 0.5) / el.scrollWidth;
    if (!(by >= SNUG && by < 1)) return false;
    const size = num(css(el).fontSize);
    for (const k of [by, by * 0.97]) {
      if (k < SNUG) break;
      ease(el, 'less', { '--marble-less': `${(size * k).toFixed(2)}px` }); if (!bad()) return true; undo(el, 'less');
      ease(el, 'snug', { '--marble-snug': k.toFixed(3) }); if (!bad()) return true; undo(el, 'snug');
    }
    return false;
  }
  // The innermost things that run a little past their own edge.
  function trim(root) {
    const all = [];
    const walk = (el) => {
      if (el.matches(SKIP) || el.matches(FIXED) || el.matches('svg, table, select, input, textarea, [contenteditable]') || !seen(el) || scrolls(el)) return false;
      let inside = false; for (const k of el.children) inside = walk(k) || inside;
      if (inside) return true;
      if (css(el).display === 'inline' || css(el).textOverflow === 'ellipsis' || el.clientWidth < 1 || el.scrollWidth <= el.clientWidth + 2 || !tight(el)) return false;
      if (el.getElementsByTagName('*').length <= 12 && snug(el, () => tight(el))) all.push(el);
      return true;
    };
    walk(root);
    return all;
  }
  // The colour a thing is on, for what stays put while the rest moves under it.
  const under = (el) => { for (let at = el; at; at = at.parentElement) { const b = css(at).backgroundColor; if (b && b !== 'transparent' && !/,\s*0\)$|\/\s*0\)$/.test(b)) return b; } return ''; };
  // Its author let it move sideways, or shows it one screen at a time.
  const strip = (el, kids) => scrolls(el) || (/hidden|clip/.test(css(el).overflowX) && kids.length > 1 && kids.every((k) => k.getBoundingClientRect().width > el.clientWidth * 0.9));
  function row(el, kids) {
    const own = strip(el, kids), past = () => { if (own) return false; const b = inner(el); return kids.some((k) => { const r = k.getBoundingClientRect(); const m = css(k); return r.right > b.right + 1.5 + Math.max(0, -num(m.marginRight)) || r.left < b.left - 1.5 - Math.max(0, -num(m.marginLeft)); }); };
    if (css(el).flexWrap !== 'nowrap' && !past()) return;
    if (!past() && !kids.some(anyTight)) return;
    if (!/^row/.test(css(el).flexDirection)) return;
    // Each piece asks for enough to be read in, or for all it has if it is short.
    const em = num(css(el).fontSize), below = () => { const b = el.getBoundingClientRect(); return kids.some((k) => { const r = k.getBoundingClientRect(); return r.bottom > b.bottom + 2 || r.top < b.top - 2; }); };
    const was = below();
    ease(el, 'wrap');
    if (kids.some(anyTight)) ease(el, 'wrap', { '--marble-least': `${Math.round(em * 9)}px` });
    // A bar with a height of its own has no second line to give.
    if (!was && below()) undo(el, 'wrap');
  }
  const flowed = (el) => { const c = css(el); return c.gridColumnStart === 'auto' && c.gridRowStart === 'auto' && c.position !== 'absolute'; };
  function grid(el, kids) {
    const cols = css(el).gridTemplateColumns.split(' ').filter((w) => /px$/.test(w));
    if (cols.length < 2 || !kids.length) return;
    const own = strip(el, kids);
    // One leaf that hangs over is its own affair (worn); the grid runs past when a
    // column of it does.
    const past = () => { if (own) return false; const b = inner(el), k = kids.find((x) => x.getBoundingClientRect().right > b.right + 2 + Math.max(0, -num(css(x).marginRight))); if (k) found = k; return !!k; };
    const bad = () => past() || worn(kids);
    if (!bad()) return;
    const free = kids.every(flowed);
    // One thing a little too wide in a pane is put right in that pane. Two panes
    // with room to be read in are not one pane for the sake of a button.
    if (cols.every((w) => parseFloat(w) >= num(css(el).fontSize) * 12) && mended(kids, bad)) return;
    // One of several rows laid out alike is a row of a table, whatever it is made
    // of: a word a little too long for its column is no reason to deal it out.
    if (cols.length > 2 && rowOfMany(el) && nearly(el, bad)) return;
    // One of a row of three, taken without the others: it has the row to itself.
    if (kids.length === 1) { if (free) ease(el, 'cols', { '--marble-cols': 1 }); return; }
    // Cells that only mean something together (a name, a bar, an amount) go on
    // meaning it: such a grid is a table, and is never dealt out again.
    const kind = (k) => `${k.localName}.${String(k.className.baseVal ?? k.className).split(' ')[0]}`;
    const n = cols.length, first = kids.slice(0, n).map(kind).join();
    // A grid whose rows take their columns from it is a table, and says so.
    const shared = kids.some((k) => /subgrid/.test(css(k).gridTemplateColumns));
    const table = shared || n > 2 && kids.length > n && new Set(kids.slice(0, n).map(kind)).size > 1 && kids.slice(n, 2 * n).map(kind).join() === first;
    if (free && !table) {
      for (let c = Math.min(n - 1, Math.max(1, Math.floor(n / 2) + (n > 4 ? 1 : 0))); c >= 1; c = c === 1 ? 0 : Math.max(1, Math.floor(c / 2))) {
        ease(el, 'cols', { '--marble-cols': c });
        if (!bad() || c === 1) return;
      }
      return;
    }
    if (!free && !shared && kids.length <= 4) { ease(el, 'cols one', { '--marble-cols': 1 }); if (!past()) return; undo(el, 'cols one'); }
    // A week, a chart: as wide as it needs, and it moves.
    sideways(el, kids, () => past() || worn(kids));
  }
  function mended(kids, bad) {
    const was = found;
    for (const k of kids) thing(k);
    found = was;
    if (!bad()) return true;
    for (const k of kids) for (const e of [k, ...k.querySelectorAll(`[${E}]`)]) if (e.hasAttribute(E)) undo(e, e.getAttribute(E));
    return false;
  }
  const rowOfMany = (el) => { const c = css(el).gridTemplateColumns; let n = 0; for (const k of el.parentElement?.children || []) if (k.localName === el.localName && !k.matches(SKIP) && css(k).display === css(el).display && css(k).gridTemplateColumns.split(' ').length === c.split(' ').length && ++n > 2) return true; return false; };
  // Would a sixth more room put it right?
  function nearly(el, bad) {
    const was = el.getAttribute('style');
    el.style.setProperty('min-width', `${Math.round(el.clientWidth * 1.17)}px`, 'important'); el.style.setProperty('max-width', 'none', 'important');
    const ok = !bad();
    if (was === null) el.removeAttribute('style'); else el.setAttribute('style', was);
    return ok;
  }
  function sideways(el, kids, bad) {
    const w = el.clientWidth;
    const wide = [1.25, 1.5, 1.8, 2.2].map((k) => Math.round(w * k)).find((px) => {
      const was = el.getAttribute('style');
      el.style.setProperty('min-width', `${px}px`, 'important'); el.style.setProperty('max-width', 'none', 'important');
      const ok = !bad();
      if (was === null) el.removeAttribute('style'); else el.setAttribute('style', was);
      return ok;
    });
    if (!wide) { if (el.scrollWidth > el.clientWidth + 2 && !/hidden|clip/.test(css(el).overflowX)) ease(el, 'scroll'); return; }
    const held = el.parentElement;
    if (held && held.childElementCount === 1 && !/flex|grid/.test(css(held).display)) { ease(el, 'wide', { '--marble-wide': `${wide}px` }); ease(held, 'scroll'); }
  }
  function table(el) {
    const b = inner(el.parentElement), cells = [...el.querySelectorAll('td, th')].filter((c) => c.closest('table') === el && seen(c));
    if (!cells.length) return;
    const tr = [...el.rows].filter(seen), n = Math.max(...tr.map((r) => r.cells.length));
    const bad = () => el.getBoundingClientRect().right > b.right + 2 || el.scrollWidth > el.clientWidth + 2 || worn(cells);
    if (!bad()) return;
    if (snug(el, bad)) return;
    const head = tr.length > 1 && [...tr[0].cells].every((c) => c.localName === 'th') ? tr[0] : null;
    const plain = tr.every((r) => [...r.cells].every((c) => c.colSpan === 1 && c.rowSpan === 1));
    // A row or two of a wide table says more as a card than through a slot.
    if (plain && ((n <= 5 && tr.length <= 24 && (head || n <= 3)) || (head && tr.length <= 3))) {
      if (head) {
        ease(head, 'names');
        for (const r of tr) if (r !== head) [...r.cells].forEach((c, i) => { const t = head.cells[i]?.textContent.replace(/\s+/g, ' ').trim(); if (i && t && c.localName === 'td') c.setAttribute('data-marble-column', t); });
      }
      ease(el, n > 5 ? 'stack tiles' : 'stack');
      return;
    }
    const on = under(el);
    ease(el, 'scroll', on ? { '--marble-under': on } : {});
    // A column of numbers is as wide as its numbers, so as much as can be is in sight.
    for (const k of cells) if (k.textContent.trim().length > 14 || k.querySelector('input, select, textarea')) ease(k, 'roomy');
  }
  function drawing(svg) {
    const k = smallWords(svg);
    if (k >= 0.98) return;
    const held = svg.parentElement, w = svg.getBoundingClientRect().width;
    if (!held || held.closest('button, a, p, h1, h2, h3, li > span, td') || w < 120) return;
    const need = Math.round(w / k);
    found = svg;
    // Only up to the size it was drawn at: past that there was nothing to read.
    ease(svg, 'wide', { '--marble-wide': `${need}px` });
    ease(held, 'scroll');
  }

  // ------------------------------------------------------------ all of it, outside in
  function thing(el) {
    found = null;
    if (!seen(el) || el.matches('marble-alt') || el.matches(FIXED)) return;
    const c = css(el), held = el.parentElement;
    if (c.position !== 'absolute' && c.position !== 'fixed' && c.display !== 'inline' && c.display !== 'contents' && held && !scrolls(held) && !el.matches('td, th, tr, tbody, thead')) {
      const b = inner(held), r = el.getBoundingClientRect();
      // Drawn out past its column on purpose (a negative margin) is where it belongs.
      const out = Math.max(0, -num(c.marginLeft)) + Math.max(0, -num(c.marginRight));
      if (r.width - out > b.right - b.left + 1.5 && b.right - b.left > 40 && el.localName !== 'table') ease(el, 'room');
    }
    if (el.localName === 'svg') return drawing(el);
    if (el.localName === 'table') table(el);
    if (el.matches('pre, input, select, textarea, canvas, video, img')) return;
    const kids = [...el.children].filter((k) => seen(k) && css(k).position !== 'absolute');
    if (/flex$/.test(c.display) && kids.length > 1) row(el, kids);
    else if (/grid$/.test(c.display)) grid(el, kids);
    // Columns of words, each too thin to read, are one.
    if (+c.columnCount > 1 && kids.some((k) => tightWords(k))) ease(el, 'flow');
    for (const k of el.children) thing(k);
    alike(el, kids);
    // A headline set for a page is a few letters to a line in a column.
    if (c.display !== 'inline' && num(c.fontSize) >= 22 && !el.children.length && tightWords(el)) {
      const size = num(c.fontSize), room = inner(el).right - inner(el).left;
      ease(el, 'type', { '--marble-type': `${Math.max(17, Math.min(size, Math.round(room / 6.4)))}px` });
    }
    if (c.display !== 'inline' && !scrolls(el) && !kids.some((k) => css(k).display !== 'inline') && tightWords(el)) { const b = el.getBoundingClientRect(); rg.selectNodeContents(el); if ([...rg.getClientRects()].some((q) => q.right > b.right + 2.5 + hung(c))) ease(el, 'words'); }
  }
  // Items of one list have one shape: when one of them has to change how it is
  // laid out, so do the others.
  const LAID = ['wrap', 'cols', 'one', 'stack'];
  function alike(list, kids) {
    const items = kids.filter((k) => k.hasAttribute('data-marble-part'));
    if (items.length < 2) return;
    const shape = (k) => did(k).filter((x) => LAID.includes(x)).join(' ');
    const how = items.find(shape);
    if (!how) return;
    const cols = Math.min(...items.map((k) => +k.style.getPropertyValue('--marble-cols') || Infinity)), least = how.style.getPropertyValue('--marble-least');
    for (const k of items) if (shape(k) !== shape(how) || (cols < Infinity && +k.style.getPropertyValue('--marble-cols') !== cols)) ease(k, shape(how), { ...(cols < Infinity ? { '--marble-cols': cols } : {}), ...(least ? { '--marble-least': least } : {}) });
  }
  let styled = false;
  function look() {
    if (styled) return;
    styled = true;
    const s = doc.createElement('style');
    s.setAttribute('data-marble-transient', '');
    s.textContent = CSS_TEXT;
    (doc.head || doc.documentElement).appendChild(s);
  }
  const width = new Map();
  function one(root) {
    look();
    for (const el of [root, ...root.querySelectorAll(`[${E}]`)]) if (el.hasAttribute(E)) undo(el, el.getAttribute(E));
    for (const el of root.querySelectorAll('[data-marble-column]')) el.removeAttribute('data-marble-column');
    if (!root.getClientRects().length) return;
    const small = trim(root);
    thing(root);
    // With the room it has now, it may not need to be.
    for (const el of small) for (const how of ['less', 'snug']) { const k = `--marble-${how}`, v = el.style.getPropertyValue(k); if (!v) continue; undo(el, how); if (tight(el)) ease(el, how, { [k]: v }); }
  }
  function run(only = null) {
    const roots = only ? [only] : [...doc.querySelectorAll(ROOTS)].filter((r) => !r.parentElement?.closest(ROOTS) && !r.closest('[data-marble-transient]:not([data-marble-of])') && !r.matches(FIXED));
    // One told to keep its size since it was eased has it back.
    const held = only ? [] : [...doc.querySelectorAll(FIXED)].filter((r) => r.matches(`[${E}]`) || r.querySelector(`[${E}]`));
    if (!roots.length && !held.length) return void after?.();
    quiet(() => {
      look();
      for (const r of held) for (const el of [r, ...r.querySelectorAll(`[${E}]`)]) if (el.hasAttribute(E)) undo(el, el.getAttribute(E));
      for (const root of roots) {
        one(root);
        if (root.getClientRects().length) watch(root);
      }
    });
    changes?.takeRecords();
    after?.();
  }
  // A width of its own that changed is what asks again; so is a page that did.
  // What the page draws on it (this, box.js, type.js) is not a change to it.
  const MINE = new Set([E, 'data-marble-column', 'data-marble-boxed', 'data-marble-left-out', 'data-marble-words-laid', 'data-marble-form']);
  const drawn = (m) => m.type === 'childList' ? [...m.addedNodes, ...m.removedNodes].every((n) => n.nodeType === 1 && n.hasAttribute('data-marble-transient') && !n.hasAttribute('data-marble-of')) || !!m.target.closest?.('[data-marble-transient]') : !!m.target.parentElement?.closest('[data-marble-transient]:not([data-marble-of])');
  let queued = false, all = false;
  const touched = new Set();
  const again = () => { if (queued) return; queued = true; win.requestAnimationFrame(() => { queued = false; const near = all ? null : pieces(); all = false; touched.clear(); if (near) some(near); else run(); }); };
  const later = () => { all = true; again(); };
  // On a long page a change is looked at where it was made, so a key pressed in
  // one row of hundreds does not measure the others.
  const LONG = 400, FEW = 12;
  const count = (el) => el.getElementsByTagName('*').length;
  function pieces() {
    const near = new Set();
    for (const t of touched) {
      const el = t.nodeType === 1 ? t : t.parentElement;
      if (!el?.isConnected) continue;
      let root = el.closest(ROOTS);
      if (!root || el.closest(FIXED)) continue;
      for (let up; (up = root.parentElement?.closest(ROOTS));) root = up;
      if (count(root) < LONG) return null;
      // The item it is in, or the most of the page around it that is still small.
      let at = el;
      if (at === root) return null;
      while (!at.matches('[data-marble-part]') && at.parentElement !== root && count(at.parentElement) < LONG / 4) at = at.parentElement;
      // A table and a drawing are looked at whole.
      for (let whole; (whole = at.closest('table, svg')) && root.contains(whole);) at = whole.parentElement;
      if (at === root || !root.contains(at) || count(at) >= LONG) return null;
      near.add(at);
      if (near.size > FEW) return null;
    }
    for (const a of near) for (const b of near) if (a !== b && a.contains(b)) near.delete(b);
    return [...near];
  }
  // If it still fits the way it did, nothing around it has to know.
  const fits = (el) => `${did(el).join(' ')}|${el.style.getPropertyValue('--marble-cols')}|${seen(el) && anyTight(el)}`;
  function some(near) {
    let spread = false;
    quiet(() => { for (const el of near) { const was = fits(el); one(el); if (fits(el) !== was) spread = true; } });
    changes?.takeRecords();
    if (spread) run(); else after?.();
  }
  const watched = new Set();
  const sizes = win.ResizeObserver ? new win.ResizeObserver((entries) => {
    let moved = false;
    for (const { target } of entries) { const w = Math.round(target.getBoundingClientRect().width); if (Math.abs((width.get(target) ?? -9) - w) > 1) { width.set(target, w); moved = true; } }
    if (moved) run();
  }) : null;
  const counts = (m) => (m.type !== 'attributes' && !drawn(m)) || (m.type === 'attributes' && !MINE.has(m.attributeName) && !['style', 'class'].includes(m.attributeName)) || (m.attributeName === 'class' && !/marble-/.test(`${m.oldValue} ${m.target.getAttribute('class')}`) && m.oldValue !== m.target.getAttribute('class'));
  const changes = win.MutationObserver ? new win.MutationObserver((list) => { let any = false; for (const m of list) if (counts(m)) { touched.add(m.target); any = true; } if (any) again(); }) : null;
  function watch(root) {
    for (const el of [root, ...[...root.querySelectorAll('*')].filter((e) => e.childElementCount > 1 && !e.closest('svg') && !/inline|contents/.test(css(e).display)).slice(0, 60)]) {
      if (watched.has(el)) continue;
      watched.add(el);
      width.set(el, Math.round(el.getBoundingClientRect().width));
      sizes?.observe(el);
    }
    for (const el of watched) if (!el.isConnected) { watched.delete(el); width.delete(el); sizes?.unobserve(el); }
    if (!root.marbleEases) { Object.defineProperty(root, 'marbleEases', { value: true }); changes?.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeOldValue: true }); }
  }
  // One that comes later (pasted in, or given a fit) is seen when it comes: a page
  // that had none was watching nothing.
  const FITS = '[data-marble-part], [data-marble-fit]';
  const comes = win.MutationObserver ? new win.MutationObserver((list) => { if (list.some((m) => m.type === 'attributes' || [...m.addedNodes].some((n) => n.nodeType === 1 && !n.hasAttribute('data-marble-transient') && (n.matches(FITS) || n.querySelector(FITS))))) later(); }) : null;
  const begin = () => { run(); if (doc.fonts?.status === 'loading') doc.fonts.ready.then(later); comes?.observe(doc.body || doc.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-marble-part', 'data-marble-fit', 'data-marble-hold'] }); };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', begin, { once: true }); else begin();
  // What was laid out again, and the first thing in it that did not fit.
  const told = () => [...doc.querySelectorAll(`[${E}]`)].map((el) => { const by = why.get(el), t = by?.textContent.replace(/\s+/g, ' ').trim(); return { el, how: el.getAttribute(E), by: by || null, why: by && by.isConnected ? `${by.localName}${t ? ` “${t.length > 40 ? `${t.slice(0, 39)}…` : t}”` : ''} did not fit` : null }; });
  return { run, later, one, told };
}
