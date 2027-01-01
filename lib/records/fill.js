// An item written short: what it says about itself, and nothing of how it looks.
//
//   <li data-marble-part="bill" data-marble-key="rent" data-title="Rent" data-amount="1850"></li>
//   <li data-marble-part="message" data-from="ann">See you at <b>six</b></li>
//
// Somebody writing a page says what an item looks like once, in the <template>
// new ones come from. An item that holds nothing but its words and its own items
// takes the rest from there: its inside, and what the template says on the item
// itself and the item does not. The finished file has it written out, so each item
// can still be read, styled, copied and changed without the others.
import { kindOf, declHere } from './core.js';
import { parsePlace } from './decl.js';

const PART = 'data-marble-part', FIELD = 'data-marble-field', ID = 'data-marble-id';
const kids = (el) => Array.from(el.children || []);
const WORDS = new Set(['text', 'long-text', 'code']), MEDIA = new Set(['image', 'file']);
const INLINE = new Set(['b', 'i', 'em', 'strong', 'a', 'code', 'br', 's', 'u', 'sub', 'sup', 'mark', 'small']);
const has = (el, a) => el?.nodeType === 1 && el.hasAttribute(a);
const blank = (n) => n.nodeType === 8 || (n.nodeType === 3 && !n.textContent.trim());
const nodes = (el) => [...el.childNodes];
const ownMark = (el) => [...el.attributes].some((a) => a.name.startsWith('data-marble-') && a.name !== ID);
const inline = (n) => n.nodeType === 3 || (n.nodeType === 1 && INLINE.has(n.localName) && !ownMark(n) && nodes(n).every(inline));
// A place for a list with nothing in it but items.
const onlyItems = (el) => has(el, FIELD) && !has(el, PART) && kids(el).length > 0 && nodes(el).every((n) => blank(n) || has(n, PART));
// An element there only because HTML asks for one: the <ol> round an <li>'s own <li>s,
// the <td> in a row.
const onlyRound = (el) => el.nodeType === 1 && !has(el, FIELD) && !has(el, PART) && !ownMark(el) && el.localName !== 'template' && kids(el).length > 0 && nodes(el).every((n) => blank(n) || has(n, PART) || onlyItems(n) || onlyRound(n));
const isShort = (el) => nodes(el).every((n) => blank(n) || inline(n) || has(n, PART) || onlyItems(n) || onlyRound(n));
// <section bed><h3 name>Long bed</h3> and its plantings, in no list: nobody writes an item
// out like that, so it is its words and its items, and the rest is the template's.
const wordsOf = (n) => has(n, FIELD) && !has(n, PART) && !/^(?:input|textarea|select|output|button|ul|ol|table|tbody|dl)$/.test(n.localName) && nodes(n).some((c) => !blank(c)) && nodes(n).every((c) => blank(c) || inline(c));
const isLoose = (el) => kids(el).some((n) => has(n, PART)) && kids(el).some(wordsOf) && nodes(el).every((n) => blank(n) || wordsOf(n) || has(n, PART) || onlyItems(n) || onlyRound(n));
const unwrapped = (n) => (!blank(n) && onlyRound(n) ? kids(n).flatMap(unwrapped) : [n]);
// A template with something in it that an item can go without saying.
const isRich = (seed) => nodes(seed).some((n) => !blank(n) && !has(n, PART) && !(n.nodeType === 1 && n.localName !== 'template' && onlyItems(n)));
const values = (a) => a.name.startsWith('data-') && !a.name.startsWith('data-marble-');

const inside = (t) => t.content || t;
// The template of each kind, those of lists in lists too.
export function seedsOf(root) {
  const out = new Map();
  const go = (at) => { for (const t of at.querySelectorAll('template')) { for (const f of kids(inside(t))) if (has(f, PART) && !out.has(kindOf(f))) out.set(kindOf(f), f); if (t.content) go(t.content); } };
  go(root);
  return out;
}
function declsOf(root) {
  const out = new Map();
  const go = (at) => { for (const el of at.querySelectorAll(`[${PART}]`)) { const d = declHere(el); if (d && !out.has(d.kind)) out.set(d.kind, d); } for (const t of at.querySelectorAll('template')) if (t.content) go(t.content); };
  go(root);
  return out;
}
const near = (el, seeds) => { const up = el.parentElement; if (up) for (const t of kids(up)) if (t.localName === 'template') for (const f of kids(inside(t))) if (has(f, PART) && kindOf(f) === kindOf(el)) return f; return seeds.get(kindOf(el)) || null; };

// Can this one be filled, and from what?
export function wantsFilling(el, seeds) {
  if (!isShort(el) && !isLoose(el)) return null;
  const seed = near(el, seeds);
  if (!seed || seed === el || seed.contains?.(el)) return null;
  if (isRich(seed)) return seed;
  // A seed with nothing in it (a step, a square) still says how one looks.
  const plain = (a) => a.name === PART || a.name === ID || a.name === 'data-marble-key' || values(a);
  return [...el.attributes].every(plain) && ![...seed.attributes].every(plain) ? seed : null;
}

// Fill one item, and what is in it. Returns what has changed on it.
export function fillItem(el, seed, { seeds, decls }) {
  const decl = declHere(el) || declHere(seed) || decls?.get(kindOf(el)), fields = decl?.fields || new Map();
  const attrs = {}, set = (name, value) => { attrs[name] = value; if (value === null) el.removeAttribute(name); else el.setAttribute(name, value); };
  for (const a of [...seed.attributes]) {
    if (a.name === PART || a.name === ID || a.name === 'id' || a.name === 'data-marble-key' || values(a)) continue;
    if (!el.hasAttribute(a.name)) set(a.name, a.value);
    // A class of its own is beside the ones they all have.
    else if (a.name === 'class') { const own = el.getAttribute('class').split(/\s+/).filter(Boolean), all = [...new Set([...a.value.split(/\s+/).filter(Boolean), ...own])].join(' '); if (all !== el.getAttribute('class')) set('class', all); }
  }
  if (!isRich(seed)) return { attrs, filled: false };
  const given = nodes(el).filter((n) => !blank(n)).flatMap(unwrapped), said = given.filter((n) => inline(n)), made = seed.cloneNode(true);
  const strip = (n) => { n.removeAttribute?.(ID); for (const c of kids(n)) strip(c); if (n.localName === 'template' && n.content) for (const c of kids(n.content)) strip(c); };
  strip(made);
  // What is this item's own in the new inside: not what belongs to an item in it.
  const own = []; const walk = (n) => { for (const c of kids(n)) { if (has(c, FIELD)) own.push(c); if (!has(c, PART) && c.localName !== 'template') walk(c); } };
  walk(made);
  const holderOf = (name) => own.find((w) => !has(w, PART) && w.getAttribute(FIELD).trim() === name && !/^(?:input|textarea|select|output)$/.test(w.localName));
  const fill = (w, type, text, list) => { if (list) { for (const n of nodes(w)) w.removeChild(n); for (const n of list) w.appendChild(n); } else if (type === 'long-text' && /<[a-z]/i.test(text)) w.innerHTML = text; else w.textContent = text; };
  for (const [name, f] of fields) {
    const a = `data-${name}`, v = el.getAttribute(a);
    if (v === null || !(WORDS.has(f.type) || MEDIA.has(f.type))) continue;
    const w = holderOf(name);
    if (!w) continue;
    if (WORDS.has(f.type)) fill(w, f.type, v); else w.setAttribute(w.localName === 'a' ? 'href' : 'src', v);
    set(a, null);
  }
  // What it holds as plain text is its first words.
  if (said.length) {
    const first = [...fields].find(([name, f]) => WORDS.has(f.type) && holderOf(name) && !(`data-${name}` in attrs)), w = first && holderOf(first[0]);
    if (w && said.every((n) => n.nodeType === 3)) fill(w, 'text', said.map((n) => n.textContent).join('').trim());
    else if (w) {
      if (said[0].nodeType === 3) said[0].data = said[0].data.trimStart();
      if (said.at(-1).nodeType === 3) said.at(-1).data = said.at(-1).data.trimEnd();
      fill(w, 'long-text', '', said);
    }
  }
  // Its items go in the list that takes their kind, which starts with those alone.
  // (The list may be one that a part around this one declares.)
  const listOf = (w) => { const name = parsePlace(w.getAttribute(FIELD))?.name, f = name && (fields.get(name) || [...(decls?.values() || [])].map((d) => d.fields.get(name)).find((x) => x?.type === 'records')); return f?.type === 'records' ? f : null; };
  const lists = own.filter((w) => !has(w, PART) && (listOf(w) || kids(w).some((t) => t.localName === 'template' && kids(inside(t)).some((f) => has(f, PART)))));
  const emptied = new Set();
  const into = (w, item) => { if (!emptied.has(w)) { emptied.add(w); for (const c of kids(w)) if (has(c, PART)) w.removeChild(c); } w.appendChild(item); };
  for (const n of given) {
    if (has(n, PART)) {
      const fits = lists.filter((w) => { const f = listOf(w); return f ? (f.kinds || [f.list]).includes(kindOf(n)) : kids(w).some((t) => t.localName === 'template' && kids(inside(t)).some((x) => has(x, PART) && kindOf(x) === kindOf(n))); });
      // A view shows what is kept elsewhere: the list they live in is the one that makes them.
      const home = fits.filter((x) => !kids(x).some((t) => t.localName === 'template' && kids(inside(t)).length && !kids(inside(t)).some((y) => has(y, PART)))), some = home.length ? home : fits;
      const w = some.find((x) => belongs(x, n)) || some[0];
      if (w) into(w, n);
    } else if (wordsOf(n) && holderOf(n.getAttribute(FIELD).trim())) fill(holderOf(n.getAttribute(FIELD).trim()), 'long-text', '', nodes(n));
    else if (has(n, FIELD)) {
      const w = lists.find((x) => x.getAttribute(FIELD).trim() === n.getAttribute(FIELD).trim()) || lists.find((x) => parsePlace(x.getAttribute(FIELD))?.name === parsePlace(n.getAttribute(FIELD))?.name);
      if (w) for (const c of kids(n)) into(w, c);
    }
  }
  for (const n of nodes(el)) el.removeChild(n);
  for (const n of nodes(made)) el.appendChild(n);
  fillAll(el, { seeds, decls });
  return { attrs, filled: true };
}
// A place with a "where" of its own takes the item that fits it, where that can be
// read off the item alone.
function belongs(place, item) {
  const w = parsePlace(place.getAttribute(FIELD))?.where;
  if (!w) return true;
  const m = String(w).trim().match(/^(not\s+)?([a-z][\w-]*)(?:\s*=\s*['"]?([\w-]+)['"]?)?$/);
  if (!m) return false;
  const v = item.getAttribute(`data-${m[2]}`), is = m[3] ? (/^(no|none)$/.test(m[3]) ? v === null : m[3] === 'yes' ? v !== null : v === m[3]) : v !== null;
  return m[1] ? !is : is;
}

// Every short item under an element. `each` hears of the outermost ones.
export function fillAll(root, { root: page = root, seeds = seedsOf(page), decls = null, each = null } = {}) {
  let n = 0;
  if (!seeds.size) return 0;
  const go = (at) => {
    for (const el of kids(at)) {
      if (has(el, PART) && el.parentNode?.nodeType !== 11) { const seed = wantsFilling(el, seeds); if (seed) { decls ||= declsOf(page); const was = each ? each.before?.(el) : null, did = fillItem(el, seed, { seeds, decls }); each?.after?.(el, did, was); n += 1; if (did.filled) continue; } }
      go(el);
      if (el.localName === 'template' && el.content) go(el.content);
    }
  };
  go(root);
  return n;
}
