// What is different between two copies of a page, and drawing it on one of them.
//
// Every change is ops, and every op names an element, so the difference is asked
// of the elements the ops name and of what is worked out from them. It is drawn
// in the form the change has: words struck and added, a value beside the one it
// was, a row that came, the gap one left, the place a thing stood before it
// moved, its old edges when it changed size, and the old one beside the new when
// it was made again.
import { diffWords } from './words.js';

const ID = 'data-marble-id', BOTH = 'data-marble-both';
const idOf = (el) => el?.getAttribute?.(ID) ?? null;
const words = (el) => { const c = el.cloneNode(true); for (const t of c.querySelectorAll('[data-marble-transient]')) if (!t.hasAttribute('data-marble-drawn')) t.remove(); return c.textContent; };
const topIds = (html) => { const t = document.createElement('template'); t.innerHTML = html; return [...t.content.children].map(idOf).filter(Boolean); };
const named = (el) => [...el.querySelectorAll(`[${ID}]`)];
// What its style says about where it is and how big, and the rest of it.
const PLACE = /^(left|top|right|bottom|inset|translate|transform|--x|--y|--left|--top)$/, SIZE = /^(width|height|min-width|min-height|max-width|max-height|inline-size|block-size|--w|--h|--width|--height|flex|flex-basis|grid-column|grid-row|grid-area)$/;
const styleOf = (s) => new Map(String(s ?? '').split(/;(?![^(]*\))/).map((d) => { const i = d.indexOf(':'); return i < 0 ? null : [d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()]; }).filter(Boolean));
const styleDiff = (a, b) => { const x = styleOf(a), y = styleOf(b); return [...new Set([...x.keys(), ...y.keys()])].filter((k) => x.get(k) !== y.get(k)); };

// Both copies have to be laid out: where something is, is part of the answer.
// `kept(el, name)`: is this in the file, or only on the page?
export function differences(A, B, ops, kept = () => true) {
  const out = [], done = new Set();
  const say = (kind, id, more = {}) => { const key = `${kind} ${id}`; if (done.has(key)) return; done.add(key); out.push({ kind, id, a: A.q(id), b: B.q(id), ...more }); };
  const under = (set, el) => { for (let n = el?.parentElement; n; n = n.parentElement) if (set.has(idOf(n))) return true; return false; };
  const came = new Set(), went = new Set();
  const inside = (id, a, b) => {
    const na = named(a).filter((e) => !e.closest('[data-marble-transient]')), nb = named(b).filter((e) => !e.closest('[data-marble-transient]'));
    const ia = new Set(na.map(idOf)), ib = new Set(nb.map(idOf)), same = nb.filter((e) => ia.has(idOf(e)));
    if (!na.length && !nb.length) { if (a.children.length + b.children.length < 3 || words(a) !== words(b)) say(rich(a) || rich(b) ? 'remade' : 'words', id); else say('remade', id); return; }
    if (same.length < Math.max(na.length, nb.length) * 0.5) { say('remade', id); return; }
    for (const e of nb) if (!ia.has(idOf(e)) && !under(came, e)) { if (A.q(idOf(e))) say('moved', idOf(e)); else { came.add(idOf(e)); say('added', idOf(e)); } }
    for (const e of na) if (!ib.has(idOf(e)) && !under(went, e) && !B.q(idOf(e))) { went.add(idOf(e)); say('removed', idOf(e)); }
    for (const e of same) {
      const x = A.q(idOf(e));
      for (const n of new Set([...x.getAttributeNames(), ...e.getAttributeNames()])) if (x.getAttribute(n) !== e.getAttribute(n)) attr(idOf(e), n);
      if (!e.querySelector(`[${ID}]`) && !x.querySelector(`[${ID}]`) && words(x) !== words(e)) say(rich(x) || rich(e) ? 'remade' : 'words', idOf(e));
    }
  };
  const rich = (el) => [...el.children].some((c) => !c.hasAttribute('data-marble-transient') && !/^(b|strong|i|em|a|span|mark|code|br|u|s|small|sub|sup)$/.test(c.localName));
  const attr = (id, name) => {
    const n = String(name).toLowerCase(), a = A.q(id), b = B.q(id);
    if (!a || !b || n === BOTH || n === ID || a.getAttribute(n) === b.getAttribute(n) || (!kept(a, n) && !kept(b, n)) || (!kept(a, n) && !b.hasAttribute(n)) || (!kept(b, n) && !a.hasAttribute(n))) return;
    if (/^(contenteditable|draggable|spellcheck|data-marble-(drawn|form|eased|column|broken|cannot|ranged))$/.test(n)) return;
    if (n === 'style') {
      const p = styleDiff(a.getAttribute('style'), b.getAttribute('style'));
      if (p.length) say(p.every((k) => PLACE.test(k) || SIZE.test(k)) ? (p.some((k) => SIZE.test(k)) ? 'resized' : 'moved') : 'restyled', id, { of: p });
    } else if (n === 'data-marble-part') say('fields', id);
    else if (n.startsWith('data-') || /^(value|checked|open|hidden)$/.test(n)) say('value', id, { of: n, was: a.getAttribute(n), is: b.getAttribute(n) });
    else say('restyled', id, { of: [n] });
  };
  for (const op of ops) {
    if (op.type === 'insert') { for (const id of topIds(op.html)) if (B.q(id) && !A.q(id) && !under(came, B.q(id))) { came.add(id); say('added', id); } continue; }
    const a = A.q(op.id), b = B.q(op.id);
    if (a && !b) { if (!under(went, a)) { went.add(op.id); say('removed', op.id); } continue; }
    if (!a && b) { if (!under(came, b)) { came.add(op.id); say('added', op.id); } continue; }
    if (!a || !b) continue;
    if (/^(style|script)$/.test(b.localName)) { say(b.localName === 'style' ? 'sheet' : 'script', op.id); continue; }
    if (op.type === 'move') { const sib = (el) => { let n = el.nextElementSibling; while (n && !idOf(n)) n = n.nextElementSibling; return idOf(n); }; if (idOf(a.parentElement) !== idOf(b.parentElement) || sib(a) !== sib(b)) say('moved', op.id, { stood: true }); }
    else if (op.type === 'setAttr') attr(op.id, op.name);
    else if (op.type === 'setText') { if (words(a) !== words(b)) say('words', op.id); }
    else if (op.type === 'setInner') inside(op.id, a, b);
  }
  // What is in something that came or went is part of it.
  const list = out.filter((d) => d.kind === 'added' || d.kind === 'removed' || !(under(came, d.b) || under(went, d.a) || came.has(d.id) || went.has(d.id)));
  // Where each value is shown, and what followed: a total, a label, a control.
  const seen = follows(A, B);
  for (const d of list) if (d.kind === 'value') { const own = d.b, field = d.of.replace(/^data-/, ''); d.at = seen.filter((s) => own.contains(s.b) && s.name === field); if (!d.at.length) d.at = seen.filter((s) => own.contains(s.b) && s.near === d.id && !s.calc); for (const s of d.at) s.said = true; }
  const said = list.filter((d) => !['value', 'moved', 'resized', 'restyled', 'fields', 'sheet', 'script'].includes(d.kind)).map((d) => d.b).filter(Boolean);
  for (const s of seen) if (!s.said && !said.some((e) => e.contains(s.b))) list.push({ kind: 'follow', id: idOf(s.b.closest(`[${ID}]`)), a: s.a, b: s.b, at: [s] });
  return list;
}

// Every value a page draws or sets, by where it is: the ones that differ.
function follows(A, B) {
  const read = (P) => {
    const m = new Map(), n = new Map();
    const put = (el, what, v) => { const by = el.closest(`[${ID}]`), key = `${idOf(by)} ${what}`, i = n.get(key) ?? 0; n.set(key, i + 1); m.set(`${key} ${i}`, { el, v, near: idOf(by) }); };
    for (const el of P.html.querySelectorAll('[data-marble-drawn]')) put(el, 'drawn', el.textContent);
    for (const el of P.html.querySelectorAll('input, select, textarea')) put(el, 'control', el.type === 'checkbox' || el.type === 'radio' ? (el.checked ? 'on' : 'off') : el.localName === 'select' ? [...el.selectedOptions].map((o) => o.textContent.trim()).join(', ') : el.value);
    return m;
  };
  const a = read(A), out = [];
  for (const [k, y] of read(B)) {
    const x = a.get(k);
    if (!x || x.v === y.v || y.el.closest('[data-marble-preview], .marble-over')) continue;
    const holder = y.el.hasAttribute('data-marble-drawn') ? y.el.parentElement : y.el;
    out.push({ a: x.el, b: y.el, was: x.v, is: y.v, near: y.near, control: !y.el.hasAttribute('data-marble-drawn'), calc: holder.hasAttribute('data-marble-calc') || holder.localName === 'output', name: holder.getAttribute('data-marble-field') || holder.getAttribute('data-marble-bind') || holder.getAttribute('data-marble-show') || null });
  }
  return out;
}

// ------------------------------------------------------------------- drawing

export const DIFF_CSS = `
ins.marble-new, del.marble-old { all: unset; }
ins.marble-new { background: color-mix(in srgb, var(--marble-tone) 20%, transparent); box-shadow: 0 0 0 1px color-mix(in srgb, var(--marble-tone) 20%, transparent); border-radius: 2px; }
del.marble-old { text-decoration: line-through; opacity: .62; margin-inline-end: .3em; }
del.marble-old.marble-tight { margin-inline-end: 0; }
.marble-lit { outline: 1.5px solid var(--marble-tone) !important; outline-offset: 2px; }
.marble-came { outline: 1.5px solid var(--marble-tone) !important; outline-offset: 1px; background-color: color-mix(in srgb, var(--marble-tone) 9%, transparent) !important; }
.marble-ghost { opacity: .5 !important; outline: 1.5px dashed color-mix(in srgb, currentColor 60%, transparent) !important; outline-offset: 1px; }
.marble-gone, .marble-gone * { text-decoration: line-through !important; }
.marble-over { position: absolute; inset: 0; pointer-events: none; z-index: 2147483000; }
.marble-over i { position: absolute; box-sizing: border-box; border: 1.5px dashed color-mix(in srgb, currentColor 55%, transparent); border-radius: 3px; }
.marble-over i.gap { border: 0; background: var(--marble-tone); border-radius: 1px; }
.marble-over b { position: absolute; font: 500 11.5px/1 system-ui, sans-serif; padding: 3px 6px; border-radius: 5px; background: Canvas; color: CanvasText; border: 1px solid color-mix(in srgb, CanvasText 22%, transparent); white-space: nowrap; }
`;

// A clone leaves behind what is chosen and typed in its controls.
const likeness = (el) => { const c = el.cloneNode(true), q = 'input, select, textarea', a = [el, ...el.querySelectorAll(q)], b = [c, ...c.querySelectorAll(q)]; a.forEach((x, i) => { if (!x.matches(q)) return; b[i].checked = x.checked; if (x.type !== 'file') b[i].value = x.value; }); return c; };
const strip = (el) => { for (const n of [el, ...el.querySelectorAll(`[${ID}]`)]) n.removeAttribute(ID); el.removeAttribute('id'); return el; };

function drawWords(el, was, is, mode) {
  const drawnIn = [...el.children].find((c) => c.hasAttribute('data-marble-drawn')), into = drawnIn ?? el;
  const doc = el.ownerDocument, lit = [], out = [];
  let at = 0;
  // A value is one thing, however little of it is another: $26 where it said $24.
  const parts = drawnIn && (was.length < 24 || is.length < 24) && !/\s/.test(was.trim() + is.trim()) ? [[0, was.length, 0, is.length]] : diffWords(was, is);
  const tag = (name, cls, t) => { const n = doc.createElement(name); n.className = cls; n.textContent = t; return n; };
  for (const [as, ae, bs, be] of parts) {
    out.push(is.slice(at, bs));
    if (mode === 'both' && ae > as) { const old = tag('del', `marble-old${be > bs && !/\s$/.test(was.slice(as, ae)) ? '' : ' marble-tight'}`, was.slice(as, ae)); out.push(old); lit.push(old); }
    if (be > bs) { const n = tag('ins', 'marble-new', is.slice(bs, be)); out.push(n); lit.push(n); }
    at = be;
  }
  out.push(is.slice(at));
  into.replaceChildren(...out.filter((x) => x !== ''));
  return lit;
}

// Draws the differences on B, the page as it is afterwards. `both` keeps what
// was there in sight; `after` only says where to look. Answers with the elements
// to look at, the nearest to the change first.
export function drawDiff(A, B, list, { mode = 'both', tone = 'currentColor' } = {}) {
  const lit = [], over = B.layer(), doc = B.html.ownerDocument;
  B.html.style.setProperty('--marble-tone', tone);
  const big = (r) => r.h > B.view.clientHeight * 0.7;
  const box = (r, cls = '') => { const i = doc.createElement('i'); i.className = cls; i.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`; over.append(i); return i; };
  const cap = (el, text) => {
    const r = B.rect(el), b = doc.createElement('b');
    b.textContent = text;
    over.append(b);
    // Over a field there is often another one, so where the field has room at its
    // end it goes in there.
    const w = b.offsetWidth, inside = el.matches('input') && w + String(el.value).length * 8.5 + 11 < r.w;
    b.style.cssText = inside ? `left:${r.x + r.w - w - 5}px;top:${r.y + r.h / 2 - b.offsetHeight / 2}px` : `left:${Math.max(2, r.x)}px;top:${Math.max(2, r.y - 21)}px`;
    return b;
  };
  // The one that was there, standing where it stood.
  const ghost = (d, cls, beside = null) => {
    const up = beside?.parentElement ?? B.q(idOf(d.a.parentElement?.closest(`[${ID}]`)));
    if (!up) return null;
    const g = strip(likeness(d.a));
    g.classList.add('marble-ghost', ...cls);
    if (beside) { up.insertBefore(g, beside); return g; }
    let n = d.a.nextElementSibling;
    while (n && !(idOf(n) && B.q(idOf(n))?.parentElement === up && !list.some((x) => x.kind === 'moved' && x.id === idOf(n)))) n = n.nextElementSibling;
    up.insertBefore(g, n ? B.q(idOf(n)) : null);
    return g;
  };
  const value = (s) => {
    if (s.control) { s.b.classList.add('marble-lit'); lit.push(s.b); if (mode === 'both' && !/^(on|off)$/.test(s.was)) cap(s.b, `was ${s.was || 'empty'}`); return; }
    lit.push(...drawWords(s.b.parentElement, s.was, s.is, mode));
  };
  const last = [];
  for (const d of list) {
    if (d.kind === 'words') lit.push(...(B.html.contains(d.b) ? drawWords(d.b, words(d.a), words(d.b), mode) : []));
    else if (d.kind === 'value') { if (d.at.length) d.at.forEach(value); else if (d.b.getClientRects().length) { d.b.classList.add('marble-lit'); lit.push(d.b); } }
    else if (d.kind === 'follow') last.push(d);
    else if (d.kind === 'added') { d.b.classList.add('marble-came'); lit.push(d.b); }
    else if (d.kind === 'removed') {
      if (mode === 'both') { const g = ghost(d, ['marble-gone']); if (g) lit.push(g); } else {
        // A line where it stood: across, or down where things stand side by side.
        const near = (way) => { for (let n = d.a[way]; n; n = n[way]) { const e = idOf(n) && B.q(idOf(n)); if (e?.getClientRects().length) return B.rect(e); } return null; };
        const next = near('nextElementSibling'), prev = near('previousElementSibling'), was = A.rect(d.a), up = B.q(idOf(d.a.parentElement?.closest(`[${ID}]`)));
        const beside = (r) => r && Math.abs(r.y - was.y) < 4 && (r.x + r.w <= was.x + 1 || r.x >= was.x + was.w - 1);
        const r = beside(prev) ? { x: prev.x + prev.w + 4, y: prev.y, w: 2, h: prev.h } : beside(next) ? { x: next.x - 6, y: next.y, w: 2, h: next.h } : next ? { x: next.x, y: next.y - 1, w: next.w, h: 2 } : up ? (({ x, y, w, h }) => ({ x, y: y + h - 1, w, h: 2 }))(B.rect(up)) : null;
        if (r?.w && r.h) lit.push(box(r, 'gap'));
      }
    } else if (d.kind === 'moved') {
      if (mode === 'both') { const r = A.rect(d.a); if (d.stood && !big(r)) { const g = ghost(d, []); if (g) lit.push(g); } else box(r); }
      d.b.classList.add('marble-lit'); lit.unshift(d.b);
    } else if (d.kind === 'resized') {
      if (mode === 'both') { const a = A.rect(d.a), b = B.rect(d.b); box({ x: b.x + (Math.abs(a.x - b.x) < 2 ? 0 : a.x - b.x), y: b.y, w: a.w, h: a.h }); }
      d.b.classList.add('marble-lit'); lit.push(d.b);
    } else if (d.kind === 'restyled' || d.kind === 'remade' || d.kind === 'fields') {
      const r = B.rect(d.b);
      if (!r.w && !r.h) continue;
      const out = /absolute|fixed/.test(d.b.ownerDocument.defaultView.getComputedStyle(d.b).position);
      if (mode === 'both' && !big(A.rect(d.a)) && !out && d.kind !== 'fields') { const g = ghost(d, [], d.b); if (g) { lit.push(g); last.push({ kind: 'names', g, b: d.b }); } }
      d.b.classList.add('marble-lit'); lit.push(d.b);
    }
  }
  // What followed from it is drawn after, and is not where to look first.
  for (const d of last) if (d.kind === 'follow') value(d.at[0]);
  for (const d of last) if (d.kind === 'names') { cap(d.g, 'Before'); cap(d.b, 'After'); }
  return lit;
}

// The page as it was, with where to look.
export function drawBefore(A, list, { tone = 'currentColor' } = {}) {
  A.html.style.setProperty('--marble-tone', tone);
  const lit = [];
  for (const d of list) for (const el of d.kind === 'value' && d.at.length ? d.at.map((s) => (s.control ? s.a : s.a.parentElement)) : [d.a]) if (el && el.getClientRects?.().length && d.kind !== 'follow') { el.classList.add('marble-lit'); lit.push(el); }
  return lit;
}
