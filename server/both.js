// Two people meant different things by the same fact, and both are kept.
//
// sync.js decides what a batch made on an older version comes to. Where two
// changes are about different facts it keeps both without asking, and that is
// nearly always. Where they are about the same one it has three old answers: the
// last value wins, a sentence forks into a <marble-alt>, and an edit to
// something that has gone is dropped. Each of those either loses somebody's work
// or changes the shape of the page because two people disagreed.
//
// A page that can show two answers says so when it sends (`both=1`), and gets
// this instead. The first change to land stays in effect. The other is written
// on the element it is about, in one attribute:
//
//   data-marble-both='[{"of":"data-price","v":"45","by":"person","who":"Ben","client":"x1"}]'
//
//   of      what they disagree about: an attribute's name, or one of
//             words   the element's text            v: the other text
//             inside  what is in the element        v: the other markup
//             place   where it stands               to: { parent, before }
//             gone    whether it is there at all    (the other one took it out)
//             left    something written in a part that is no longer anywhere
//                                               at: what it was in
//   by who client   whose the other one is
//   for     of a removal: the element that has started to use this one
//
// Nothing is wrapped and nothing moves, so a list is still a list and a row is
// still a row. It is in the file, so every page shows the same choice, an agent
// can read it, and it is there tomorrow. Choosing is an ordinary edit: the value
// that was chosen, and the attribute without that entry.
//
// The rules, over the ones in sync.js:
//
//  1. An attribute changed two ways: both kept. A class list, a style and a
//     declaration are made of pieces and are brought together where different
//     pieces changed. A number that each side added to (`sum: true` on the op)
//     is added up. The same value twice, or one side putting it back to what it
//     was, is no disagreement.
//  2. Words changed in the same place: both kept. In different places they merge.
//  3. New contents for an element others have worked in: their work is done again
//     on the new contents. Where some of it has nowhere to go there, both kept.
//  4. Moved to two places: both kept.
//  5. Removed by one, changed by the other, in either order: it stays, and says
//     who took it out. So does one that something else has started to point at.
//  6. A change to something inside contents that have since been replaced goes
//     into the old contents, which are kept beside the new. No words are dropped.
//
// `side: true` on an op goes on with the writer's own side of an open choice, so
// somebody in the middle of a sentence finishes theirs and not the other one.

import { parseFragment, serialize } from 'parse5';

import { breaksBetween, goneBy, modelOf, shutNow } from '../lib/records/node.js';
import { openDocument } from './engine.js';
import { checkShapes, guardOps } from './guard.js';
import { mergeText } from './merge-text.js';
import { BOTH, mergeAttr, without } from './pieces.js';
import { Rebase, addressedAbove, attrOf, foldOver, idsInHtml, idsUnder, textOf } from './sync.js';

// What an agent is called that gave no name: `agent:claude` is Claude.
export const nameOfAgent = (by) => { const n = /^agent:(.+)$/.exec(by ?? '')?.[1].replace(/[-_]+/g, ' ').slice(0, 40); return n ? n[0].toUpperCase() + n.slice(1) : null; };
// How an answer says whose it is.
export const signature = ({ by, who, client }) => {
  const name = who || nameOfAgent(by);
  return { by: by === 'person' ? 'person' : 'agent', ...(name ? { who: name } : {}), ...(client ? { client } : {}) };
};
export { BOTH };
const ID = 'data-marble-id';
const KEEP = 40; // sides of one element
const RAW = new Set(['style', 'script']);

export function readBoth(value) {
  if (!value) return [];
  try { const l = JSON.parse(value); return Array.isArray(l) ? l.filter((x) => x && typeof x.of === 'string') : []; } catch { return []; }
}
export const writeBoth = (list) => (list.length ? JSON.stringify(list) : null);

// Markup of its own, to try ops on. `inner` reads back what is in it.
const ROOT = 'marble-scratch-root';
function scratch(html, tag = 'div') {
  const table = { tr: ['<table><tbody>', '</tbody></table>'], td: ['<table><tbody><tr>', '</tr></tbody></table>'], th: ['<table><tbody><tr>', '</tr></tbody></table>'], tbody: ['<table>', '</table>'], thead: ['<table>', '</table>'], tfoot: ['<table>', '</table>'], select: ['', ''], svg: ['', ''] }[tag];
  const t = table || /^(ul|ol|dl|table|p|h[1-6]|li|section|article|main|span|pre)$/.test(tag) ? tag : 'div';
  const doc = openDocument(`<!doctype html><html><head></head><body>${table?.[0] ?? ''}<${t} ${ID}="${ROOT}">${html}</${t}>${table?.[1] ?? ''}</body></html>`);
  return {
    doc,
    has: (id) => doc.has(id),
    run: (op) => { guardOps(doc, [op]); },
    inner: () => { const n = doc.node(ROOT); return n && n.es >= 0 ? doc.read(n.te, n.es) : null; },
  };
}
const escaped = (s) => String(s).replace(/&/g, '&amp;').replace(/\u00a0/g, '&nbsp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Words with bold, links and line breaks in them, merged as words are. A tag is
// one character that belongs to no word, so making a word bold and changing the
// sentence after it are two different places. Null where both changed the same
// words, where the parts with ids in it are not the same ones on every side (those
// are brought together by their ids), or where what comes out does not nest.
const TAG = /<\/?[a-z](?:"[^"]*"|'[^']*'|[^"'>])*>/gi;
const IN_TAG = /\sdata-marble-id="([^"]*)"/;
const FREE = [...Array(31).keys()].map((n) => String.fromCharCode(n + 1)).filter((c) => !/[\t\n\f\r]/.test(c));
const same = (html) => { try { return serialize(parseFragment(html)); } catch { return null; } };
// Several pieces of markup as strings whose tags are single characters, the same
// one for the same tag in all of them, and the way back.
function flattened(all) {
  all = all.map((h) => same(String(h ?? '')));
  if (all.some((h) => h === null || h.includes('<!--') || FREE.some((c) => h.includes(c)))) return null;
  const named = (h) => { const ids = [...h.matchAll(TAG)].flatMap((m) => m[0].match(IN_TAG)?.[1] ?? []).sort(); return new Set(ids).size === ids.length ? ids.join('\n') : null; };
  const ids = named(all[0]);
  if (ids === null || all.some((h) => named(h) !== ids)) return null;
  const tags = [];
  const flat = all.map((h) => {
    let out = '', at = 0;
    for (const m of h.matchAll(TAG)) {
      if (!tags.includes(m[0])) tags.push(m[0]);
      out += unescaped(h.slice(at, m.index)) + (FREE[tags.indexOf(m[0])] ?? ''); at = m.index + m[0].length;
    }
    return out + unescaped(h.slice(at));
  });
  if (tags.length > FREE.length) return null;
  // A browser writes the space somebody types at the end of a line, or beside
  // another one, as a hard space, and makes it a plain one again when a letter
  // follows, whoever's it was. Those are one space here. One between two words
  // is there on purpose. Where the source has runs of plain spaces of its own
  // (it is laid out over lines) there is no telling, and all stay as they are.
  const br = FREE[tags.findIndex((t) => /^<br\b/i.test(t))], tag = (c) => c !== br && FREE.includes(c);
  const beside = (s, i, step) => { for (i += step; i >= 0 && i < s.length && tag(s[i]); i += step); return s[i] === undefined || s[i] === br ? '' : s[i]; };
  const edge = (c) => c === '' || c === ' ' || c === '\u00a0';
  const typed = !flat.some((s) => /[\t\n\r\f]|  /.test(s));
  if (typed) flat.forEach((s, k) => { flat[k] = s.replace(/\u00a0/g, (c, i) => (edge(beside(s, i, -1)) || edge(beside(s, i, 1)) ? ' ' : c)); });
  const hard = (s) => { let out = ''; for (let i = 0; i < s.length; i += 1) out += s[i] === ' ' && (beside(s, i, 1) === '' || edge(beside(out + s.slice(i), i, -1)) && beside(out, out.length, -1) !== '\u00a0') ? '\u00a0' : s[i]; return out; };
  const back = (text) => { const html = escaped(typed ? hard(text) : text).replace(/[\x01-\x1f]/g, (c) => tags[FREE.indexOf(c)] ?? c); return same(html) === html && named(html) === ids ? html : null; };
  return { flat, back };
}
// Where somebody is typing is said in letters, and tags are none. What they typed
// begins after the tags at its start and ends before the ones at its end.
function runIn(flat, run) {
  if (!run) return null;
  const end = (n) => { let i = 0; for (let k = 0; i < flat.length && k < n; i += 1) if (!FREE.includes(flat[i])) k += 1; return i; };
  const to = end(run[1]);
  let from = end(run[0]);
  while (from < to && FREE.includes(flat[from])) from += 1;
  return [from, to];
}
const runOut = (flat, run) => run && run.map((n) => [...flat.slice(0, n)].filter((c) => !FREE.includes(c)).join('').length);
export function mergeMarkup(base, ours, theirs, run = null) {
  const f = flattened([base, ours, theirs]);
  if (!f) return null;
  const m = mergeText(...f.flat, runIn(f.flat[1], run));
  return m.clean ? f.back(m.text) : null;
}
// The same with every step of the others' and of the writer's own (foldOver).
export function foldMarkup(theirs, own, html, run = null) {
  if (theirs.some((w) => w.after === undefined) || own.some((s) => s.html === null)) return undefined;
  const f = flattened([html, ...theirs.flatMap((w) => [w.before ?? '', w.after]), ...own.map((s) => s.html)]);
  if (!f) return null;
  const at = (i) => f.flat[i], mine = 1 + theirs.length * 2;
  const m = foldOver(
    theirs.map((w, i) => ({ v: w.v, before: at(1 + i * 2), after: at(2 + i * 2), run: runIn(at(2 + i * 2), w.run) })),
    own.map((s, i) => ({ v: s.v, text: at(mine + i), run: runIn(at(mine + i), s.run) })), at(0), runIn(at(0), run));
  if (!m) return undefined;
  const out = m.clean ? f.back(m.text) : null;
  return out === null ? null : { html: out, ...(m.run ? { run: runOut(m.text, m.run) } : {}) };
}
const unescaped = (s) => s.replace(/&(lt|gt|nbsp|amp);/g, (m, n) => ({ lt: '<', gt: '>', nbsp: '\u00a0', amp: '&' })[n]);
const inScratch = (op, x, s) => ({ ...op, ...(op.id === x ? { id: ROOT } : {}), ...(op.parentId === x ? { parentId: ROOT } : {}), ...(op.beforeId && !s.has(op.beforeId) ? { beforeId: null } : {}) });

class Both extends Rebase {
  constructor(doc, options) {
    super(doc, options);
    this.who = options.who ?? null;
    this.sides = []; // { id, of } for each side kept
    // Ids that are in contents of the sender's that were kept beside the
    // document's: what it does to them next, it does there.
    this.aside = new Map(Object.entries(options.own?.aside ?? {}));
    this.brought = new Set(); // ids that were gone and are back
    // The document's changes on their way into somebody's own version: what they
    // took out of it stays out, whatever is done to it elsewhere.
    this.quiet = Boolean(options.quiet);
    // Changes that would break one of the page's own rules beside what others did.
    this.apart = options.apart ?? null;
    // And what somebody else has done already, which is not done twice.
    this.done = options.done ?? null;
    this.shut = options.shut ?? null;
    // Its sender asks again later about what is not here.
    this.waits = Boolean(options.waits);
    // The markup it gave elements of words, in order, and what this batch gives.
    this.mineInner = [...(options.own?.inners ?? [])];
    this.gaveInner = [];
    // Sides it has and has not been told of: it goes on with them.
    this.mineSides = new Set(options.own?.sides ?? []);
    this.ownSides = true; // sync.js: ask, also when nobody else has done anything
  }
  one(raw, i) {
    const out = super.one(raw, i);
    if (raw.type === 'setInner' && raw.id) {
      const html = String(raw.html ?? ''), said = { id: raw.id, html: html.length < 20_000 ? html : null, ...(raw.run ? { run: raw.run } : {}) };
      this.gaveInner.push(said);
      this.mineInner.push({ ...said, v: Infinity });
    } else if (raw.type === 'setText' && raw.id) this.mineInner.push({ id: raw.id, v: Infinity, text: String(raw.text ?? ''), ...(raw.run ? { run: raw.run } : {}) });
    return out;
  }
  onMySide(raw, id, of) {
    return Boolean((raw?.side || this.mineSides.has(`${id} ${of}`)) && this.ownSide(id, of));
  }

  // The sender lost what was taken out, so a correction to something that is
  // back is a correction to where it is now.
  finishFixes() {
    if (this.brought.size) {
      for (const id of [...this.fixSet]) {
        if (!this.brought.has(id)) continue;
        this.fixSet.delete(id);
        this.need(this.chain(id).find((a) => !this.brought.has(a)) ?? null);
      }
    }
    return super.finishFixes();
  }

  // What it names is not here. With nothing known that took it away, its sender
  // is looking at something else than the document and has to read it again.
  missing(id) {
    if (id == null || this.has(id)) return null;
    const why = super.missing(id);
    if (why === null || why === 'missing') this.reload = true;
    return why ?? 'missing';
  }

  decide(op, i, raw) {
    const x = op.type === 'insert' ? op.parentId : op.id;
    if (this.done?.has(i) && this.has(x)) { this.fix(x); return undefined; }
    const shut = op.type === 'setAttr' ? null : this.apart?.get(i);
    if (shut && raw.asks && this.has(x)) {
      // A move is only where it would have stood with the value it was given: it
      // is put back, on the page it was made on too.
      if (op.type === 'move') { this.fix(addressedAbove(this.node(op.id))); this.fix(op.parentId); return undefined; }
      const asks = { says: shut, asks: raw.asks };
      if (op.type === 'insert') { this.keep(x, this.signed({ of: 'added', at: idsInHtml(op.html)[0] ?? null, v: op.html, ...(op.beforeId ? { to: { before: op.beforeId } } : {}), ...asks }), i); this.need(x); return undefined; }
      if (op.type === 'remove') { this.keep(x, this.signed({ of: 'gone', ...asks }), i); this.need(this.parentOf(x) ?? x); return undefined; }
      return this.keep(x, this.signed({ of: op.type === 'setText' ? 'words' : 'inside', v: op.type === 'setText' ? op.text : op.html, ...asks }), i);
    }
    if (x != null && this.aside.has(x) && !raw.look && op.type !== 'assignId' && this.onSide(op, this.aside.get(x), i)) return undefined;
    // Their own side of an open choice, also when nobody else has done anything
    // since: sync.js has nothing to decide then, and would write it on theirs.
    // Words for something that was called by its place, and the place has moved:
    // which element was meant is not known, and the words are kept all the same.
    if (x != null && !this.has(x) && this.lost.has(x) && !this.quiet && !this.waits) {
      const words = op.type === 'setText' ? op.text : op.html, at = words?.trim() ? this.top() : null;
      if (at) { this.need(at); return this.leftOver(at, this.signed({ of: 'left', at: idsInHtml(words)[0] ?? x, v: words, ...(op.type === 'setText' ? { text: true } : {}) }), i); }
    }
    if (!this.live && !this.missing(x) && !(op.type === 'move' && op.parentId != null && this.missing(op.parentId))) {
      const of = raw.look ? null : { setAttr: String(op.name).toLowerCase(), setText: 'words', setInner: 'inside' }[op.type];
      if (!of || of === BOTH || !this.has(op.id) || !this.onMySide(raw, op.id, of)) {
        // Words for something that has more than words in it by now.
        if (of === 'words' && this.has(op.id) && idsUnder(this.doc, this.node(op.id)).size) return this.keep(op.id, this.signed({ of, v: op.text }), i);
        if (op.type === 'setInner') return this.refill(op, i, raw);
        const taken = op.type === 'insert' ? idsInHtml(op.html).filter((id) => this.has(id)) : [];
        return this.apply(taken.length ? { ...op, html: this.remint(op.html, taken) } : op, i, raw);
      }
      return of === 'inside' ? this.beside(op.id, op.html, i) : this.keep(op.id, this.signed({ of, v: of === 'words' ? op.text : op.value }), i);
    }
    return super.decide(op, i, raw);
  }

  onSide(op, owner, i) {
    if (!this.has(owner)) return false;
    const x = op.type === 'insert' ? op.parentId : op.id;
    const entry = this.entries(owner).findLast((e) => !e.text && (e.of === 'inside' || e.of === 'left') && this.isMine(e) && (e.of === 'inside' && x === owner ? true : idsInHtml(e.v).includes(x)));
    if (!entry) return false;
    try {
      const s = scratch(entry.v, entry.of === 'left' ? 'div' : this.node(owner).tag);
      s.run(inScratch(op, owner, s));
      if (entry.of === 'left') this.leftOver(owner, { ...entry, v: s.inner() }, i);
      else this.beside(owner, s.inner(), i);
      return true;
    } catch { return false; }
  }
  isMine(e) { return this.client !== null && e.client === this.client; }
  // Written in something that is no longer anywhere: kept by what was nearest.
  leftOver(id, entry, i) {
    this.keep(id, entry, i);
    if (!entry.text) for (const n of idsInHtml(entry.v)) this.aside.set(n, id);
  }
  // The sender's contents for an element, kept beside the ones it has.
  beside(id, html, i) {
    this.keep(id, this.signed({ of: 'inside', v: html }), i);
    for (const n of idsInHtml(html)) this.aside.set(n, id);
  }

  // ---------------------------------------------------------- keeping a side

  entries(id) {
    const node = this.node(id);
    return node ? readBoth(attrOf(this.doc, node, BOTH)) : [];
  }

  signed(more = {}) {
    return { ...signature(this), ...more };
  }

  // The other side, written on the element. One writer has one side of a thing.
  keep(id, entry, i) {
    const same = (e) => e.of === entry.of && (e.at ?? null) === (entry.at ?? null) && (e.client || entry.client ? e.client === entry.client : (e.who ?? null) === (entry.who ?? null));
    const list = this.entries(id).filter((e) => !same(e));
    list.push(entry);
    this.apply({ type: 'setAttr', id, name: BOTH, value: writeBoth(list.slice(-KEEP)) }, i, null);
    this.sides.push({ id, of: entry.of, op: i });
    if (this.client !== null && entry.client === this.client) this.mineSides.add(`${id} ${entry.of}`);
    this.fix(id);
  }

  ownSide(id, of) {
    return this.client === null ? null : this.entries(id).find((e) => e.of === of && e.client === this.client) ?? null;
  }

  // ---------------------------------------------------------- the rules

  // `by` somebody else, on this attribute, that the sender had not seen.
  attrBase(id, lower) {
    const w = this.W.find((c) => c.k === 'attr' && !c.look && c.id === id && String(c.name ?? '').toLowerCase() === lower);
    if (!w) return null;
    const mine = this.mineAttrs.get(`${id} ${lower}`);
    return { value: mine && mine.v > (w.v ?? 0) ? mine.value ?? null : w.before ?? null };
  }

  setAttr(op, i, raw) {
    const lower = String(op.name).toLowerCase();
    if (!this.reach(op, i, raw)) return undefined;
    if (lower === ID) return this.apply(op, i, raw);
    if (!raw.look && op.value != null && lower.startsWith('data-') && !lower.startsWith('data-marble-')) this.bringNamed(String(op.value), i);
    if (lower === BOTH) {
      const w = this.W.find((c) => c.k === 'attr' && !c.look && c.id === op.id && String(c.name ?? '').toLowerCase() === BOTH);
      if (!w) return this.apply(op, i, raw);
      const cur = attrOf(this.doc, this.node(op.id), BOTH), to = mergeAttr(BOTH, w.before ?? null, op.value ?? null, cur);
      this.fix(op.id);
      return to === cur ? undefined : this.apply({ ...op, value: to }, i, raw);
    }
    if (this.onMySide(raw, op.id, lower)) return this.keep(op.id, this.signed({ of: lower, v: op.value }), i);
    const says = this.apart?.get(i);
    if (says && (attrOf(this.doc, this.node(op.id), lower) ?? null) !== (op.value ?? null)) return this.keep(op.id, this.signed({ of: lower, v: op.value, says, ...(raw.asks && this.shut?.has(i) ? { asks: raw.asks } : {}) }), i);
    const base = this.attrBase(op.id, lower);
    // Where a song is, which slide is up: the last to say so is right, and nobody is asked.
    if (!base || raw.last) return this.apply(op, i, raw);
    const cur = attrOf(this.doc, this.node(op.id), lower), want = op.value ?? null, was = base.value;
    if (cur === was) return this.apply(op, i, raw);
    // Two that each added one make two, though both of them wrote the same number.
    if (cur === want && !(raw.sum && want !== was)) return this.apply(op, i, raw);
    this.fix(op.id);
    if (want === was) return undefined; // the sender put it back to what it was: theirs stands
    if (raw.sum) { const n = Number(cur ?? 0) + Number(want ?? 0) - Number(was ?? 0); if (Number.isFinite(n)) return this.apply({ ...op, value: String(Number(n.toFixed(10))) }, i, raw); }
    // A set each side put something in or took something out of.
    if (raw.set) { const w = (s) => String(s ?? '').split(/\s+/).filter(Boolean), A = w(was), M = w(want), T = w(cur); return this.apply({ ...op, value: [...T.filter((x) => M.includes(x) || !A.includes(x)), ...M.filter((x) => !A.includes(x) && !T.includes(x))].join(' ') || null }, i, raw); }
    const m = mergeAttr(lower, was, want, cur);
    if (m !== undefined) return m === cur ? undefined : this.apply({ ...op, value: m }, i, raw);
    return this.keep(op.id, this.signed({ of: lower, v: want }), i);
  }

  setText(op, i, raw) {
    const x = op.id;
    if (!this.reach(op, i, raw)) return undefined;
    if (this.onMySide(raw, x, 'words')) return this.keep(x, this.signed({ of: 'words', v: op.text }), i);
    const node = this.node(x), under = idsUnder(this.doc, node).size;
    const changed = this.unseenBy(raw, (w) => (w.k === 'inner' && w.id === x) || this.inside(w, x));
    const texts = this.unseenBy(raw, (w) => w.k === 'text' && w.id === x);
    const theirs = textOf(this.doc, node);
    if (!under && theirs === op.text && !(raw?.run && texts.length)) return this.apply(op, i, raw);
    // Words that have become words with bold in them since, or the other way:
    // both are markup, and are brought together as that.
    if (!under && !RAW.has(node.tag) && changed.length && changed.every((w) => w.k === 'inner' && w.id === x)) return this.setInner({ type: 'setInner', id: x, html: escaped(op.text) }, i, raw);
    if (changed.length || under) return this.keep(x, this.signed({ of: 'words', v: op.text }), i);
    if (!texts.length) return this.apply(op, i, raw);
    if (this.mineInner.findLast((s) => s.id === raw?.id)?.html !== undefined) return this.setInner({ type: 'setInner', id: x, html: escaped(op.text) }, i, raw);
    const merged = this.wordsWith(op, raw, texts, theirs);
    if (!merged.clean) return this.keep(x, this.signed({ of: 'words', v: op.text }), i);
    if (merged.text !== op.text) this.fix(x);
    return this.apply({ ...op, text: merged.text, ...(merged.run ? { run: merged.run } : {}) }, i, raw);
  }

  setInner(op, i, raw) {
    const x = op.id;
    if (!this.reach(op, i, raw)) return undefined;
    const node = this.node(x);
    const hits = this.content((w) => ((w.k === 'text' || w.k === 'inner') && w.id === x) || this.inside(w, x));
    if (this.onMySide(raw, x, 'inside')) return this.beside(x, op.html, i);
    if (!hits.length) return this.refill(op, i, raw);
    const cur = node.es >= 0 ? this.doc.read(node.te, node.es) : '';
    if (cur === op.html && !raw?.run) return this.apply(op, i, raw);
    this.fix(x);
    if (RAW.has(node.tag)) {
      const m = hits.every((w) => w.k === 'inner' && w.id === x) ? mergeText(hits[0].before ?? '', op.html, cur) : { clean: false };
      return m.clean ? this.apply({ ...op, html: m.text }, i, raw) : this.beside(x, op.html, i);
    }
    if (hits.every((w) => w.id === x)) {
      const said = (w) => (w.html !== undefined ? w.html : escaped(w.text));
      const own = this.mineInner.filter((s) => s.id === raw?.id).map((s) => ({ ...s, html: said(s) }));
      const theirs = hits.map((w) => (w.k === 'text' ? { ...w, before: escaped(w.before ?? ''), ...(w.after !== undefined ? { after: escaped(w.after) } : {}) } : w));
      let m = foldMarkup(theirs, own, op.html, raw?.run);
      if (m === undefined) {
        const last = own.at(-1), was = last && last.v > (hits[0].v ?? 0) ? last.html : theirs[0].before ?? '';
        const html = was === null ? null : mergeMarkup(was, op.html, cur, raw?.run);
        m = html === null ? null : { html };
      }
      if (m) return m.html === cur ? undefined : this.apply({ ...op, html: m.html, ...(m.run ? { run: m.run } : {}) }, i, raw);
      return this.beside(x, op.html, i);
    }
    const html = this.redone(x, node.tag, op.html, hits);
    if (html === null) return this.beside(x, op.html, i);
    return this.refill({ ...op, html }, i, raw);
  }
  refill(op, i, raw) {
    const under = idsUnder(this.doc, this.node(op.id));
    const taken = idsInHtml(op.html).filter((id) => !under.has(id) && this.has(id));
    if (taken.length) { op = { ...op, html: this.remint(op.html, taken) }; this.fix(op.id); }
    return this.apply(op, i, raw);
  }

  // The sender's new contents with everything others did in the old ones done
  // again, or null when some of it has nowhere to go.
  redone(x, tag, html, hits) {
    let s;
    try { s = scratch(html, tag); } catch { return null; }
    if (s.inner() === null) return null;
    const seen = new Set();
    try {
      for (const w of hits) {
        if ((w.k === 'inner' || w.k === 'text') && w.id === x) return null;
        const key = `${w.k} ${w.id} ${w.name ?? ''}`;
        if (w.k === 'text') {
          if (seen.has(key)) continue;
          if (!s.has(w.id) || !this.has(w.id) || idsUnder(s.doc, s.doc.node(w.id)).size) return null;
          const m = mergeText(w.before ?? '', textOf(s.doc, s.doc.node(w.id)), textOf(this.doc, this.node(w.id)));
          if (!m.clean) return null;
          s.run({ type: 'setText', id: w.id, text: m.text });
        } else if (w.k === 'attr') {
          if (seen.has(key)) continue;
          if (!this.has(w.id)) { if (this.gone.get(w.id)) continue; return null; }
          if (!s.has(w.id)) return null;
          const n = String(w.name).toLowerCase(), mine = attrOf(s.doc, s.doc.node(w.id), n), theirs = attrOf(this.doc, this.node(w.id), n), was = w.before ?? null;
          if (n === ID || mine === theirs) continue;
          const to = mine === was ? theirs : theirs === was ? mine : mergeAttr(n, was, mine, theirs);
          if (to === undefined) return null;
          if (to !== mine) s.run({ type: 'setAttr', id: w.id, name: w.name, value: to });
        } else if (w.k === 'insert') {
          if (w.anon) return null; // loose words, which nothing names
          for (const id of w.added ?? []) {
            if (!this.has(id) || s.has(id)) continue;
            const into = w.parent === x ? ROOT : w.parent;
            if (!s.has(into)) return null;
            const next = this.nextIn(id, (n) => s.has(n));
            s.run({ type: 'insert', parentId: into, beforeId: next, html: this.doc.outerOf(id) });
          }
        } else if (w.k === 'remove') {
          if (this.has(w.id)) continue;
          if (s.has(w.id)) s.run({ type: 'remove', id: w.id });
        } else if (w.k === 'move') {
          const to = this.parentOf(w.id);
          if (!this.has(w.id)) continue;
          if (!this.anc(x, to)) { if (s.has(w.id)) s.run({ type: 'remove', id: w.id }); continue; }
          if (!s.has(w.id)) { if (!s.has(to === x ? ROOT : to)) return null; s.run({ type: 'insert', parentId: to === x ? ROOT : to, beforeId: this.nextIn(w.id, (n) => s.has(n)), html: this.doc.outerOf(w.id) }); continue; }
          if (!s.has(to === x ? ROOT : to)) return null;
          s.run({ type: 'move', id: w.id, parentId: to === x ? ROOT : to, beforeId: this.nextIn(w.id, (n) => s.has(n)) });
        } else return null;
        seen.add(key);
      }
    } catch { return null; }
    return s.inner();
  }

  // The next element after this one that `there` knows, beside it.
  nextIn(id, there) {
    const node = this.node(id), kids = node?.p?.c ?? [];
    return kids.slice(kids.indexOf(node) + 1).find((n) => n.id !== null && there(n.id))?.id ?? null;
  }

  move(op, i, raw) {
    if (!this.reach(op, i, raw)) return undefined;
    const node = this.node(op.id), says = this.apart?.get(i);
    // What puts it in that list is kept beside, so its place there is too.
    if (says) {
      this.fix(addressedAbove(node)); this.fix(op.parentId);
      return this.keep(op.id, this.signed({ of: 'place', to: { parent: op.parentId, before: op.beforeId ?? null }, says }), i);
    }
    const theirs = this.content((w) => w.k === 'move' && w.id === op.id);
    if (theirs.length) {
      const at = this.has(op.beforeId) ? this.parentOf(op.beforeId) : op.parentId;
      const here = addressedAbove(node), next = this.nextIn(op.id, () => true);
      // Which list it is in counts for more than where in the list: started by
      // one and put first by the other, it is with the ones that are started.
      const from = theirs[0].from;
      if (theirs.at(-1).parent != null && here !== theirs.at(-1).parent) return super.move(op, i, raw); // the sender has moved it since
      if (from != null && here === from && at !== from) return super.move(op, i, raw);
      if (from != null && here !== from && at === from) { this.fix(from); this.fix(here); return undefined; }
      if (here === at && next === (op.beforeId ?? null)) return undefined;
      if (this.has(at) && !this.anc(op.id, at)) return this.keep(op.id, this.signed({ of: 'place', to: { parent: at, before: this.has(op.beforeId) ? op.beforeId : null } }), i);
    }
    return super.move(op, i, raw);
  }

  remove(op, i, raw) {
    const x = op.id, why = this.missing(x);
    if (why) return this.drop(i, why, op);
    const hit = this.content((w) => this.addsInside(w, x) || (w.id === x && (w.k === 'move' || (w.k === 'attr' && w.name !== ID)))).pop();
    const use = hit ? null : this.pointer(x);
    if (!hit && !use) return this.apply(op, i, raw);
    this.fix(this.parentOf(x));
    return this.keep(x, this.signed({ of: 'gone', ...(use ? { for: use } : {}) }), i);
  }

  // Something others have pointed at this since the sender last looked: a value
  // that names it by its key.
  pointer(x) {
    const key = attrOf(this.doc, this.node(x), 'data-marble-key');
    if (!key) return null;
    const names = (v) => String(v ?? '').split(/[\s,]+/).includes(key);
    for (const w of this.content((c) => (c.k === 'attr' && c.id !== x) || c.k === 'insert')) {
      if (w.k === 'attr') { const n = String(w.name).toLowerCase(); if (n.startsWith('data-') && !n.startsWith('data-marble-') && this.has(w.id) && !this.anc(x, w.id) && names(attrOf(this.doc, this.node(w.id), n)) && !names(w.before)) return w.id; continue; }
      for (const id of w.added ?? []) if (this.has(id) && !this.anc(x, id) && [...String(this.doc.outerOf(id)).matchAll(/\sdata-(?!marble-)[\w-]+="([^"]*)"/g)].some((m) => names(m[1]))) return id;
    }
    return null;
  }

  // The other way round: what this points at was taken out before it was heard of.
  // It comes back, and says who took it out.
  bringNamed(said, i) {
    const names = said.split(/[\s,]+/).filter((x) => /^[\w.-]{1,80}$/.test(x));
    for (const key of names) {
      const w = this.W.findLast((c) => c.k === 'remove' && !c.look && c.before && c.before.includes(`data-marble-key="${key}"`));
      if (w && !this.has(w.id)) this.bring(w.id, i);
    }
  }

  insert(op, i, raw) {
    // The same thing added by two who had not heard of each other is there once.
    if (raw?.once && this.has(idsInHtml(op.html)[0])) { this.fix(op.parentId); return undefined; }
    if (!this.reach(op, i, raw, 'parentId')) return undefined;
    for (const m of String(op.html ?? '').matchAll(/\sdata-(?!marble-)[\w-]+="([^"]{1,300})"/g)) this.bringNamed(m[1], i);
    return super.insert(op, i, raw);
  }

  // ---------------------------------------------------------- what has gone

  // True when what the op names is there, brought back if somebody took it out.
  // False when the op has been dealt with: it went into the contents that were
  // replaced, or there is nothing left it could mean.
  reach(op, i, raw, field = 'id') {
    if (field === 'id' && op.type === 'move' && op.parentId != null && !this.has(op.parentId) && !this.beforeHolds(op)) {
      if (!this.bring(op.parentId, i)) { this.fix(this.has(op.id) ? this.parentOf(op.id) : null); this.drop(i, this.missing(op.parentId) ?? 'missing', op); return false; }
    }
    const x = op[field];
    if (field === 'parentId' && this.beforeHolds(op)) return true;
    if (!this.missing(x)) return true;
    if (this.bring(x, i)) return true;
    if (this.intoOld(op, x, i)) return false;
    if (op.type === 'move') { super.move(op, i, raw); return false; }
    // Nothing it was in is left. The words go on what is nearest.
    const words = op.type === 'setText' ? op.text : op.type === 'insert' || op.type === 'setInner' ? op.html : null;
    const near = words?.trim() && !this.quiet ? this.chain(x).find((id) => this.has(id)) ?? (this.waits ? null : this.top()) : null;
    if (near) { this.need(near); this.leftOver(near, this.signed({ of: 'left', at: idsInHtml(words)[0] ?? x, v: words, ...(op.type === 'setText' ? { text: true } : {}) }), i); return false; }
    this.drop(i, this.missing(x) ?? 'missing', op);
    return false;
  }

  // The page itself, for words with nothing nearer to be kept by.
  top() {
    let found = null;
    const walk = (n) => { for (const c of n.c) { if (found) return; if (c.tag === 'body' && c.id !== null) found = c.id; else if (c.tag === 'body' || c.tag === 'html') { walk(c); found ??= c.c.find((k) => k.id !== null)?.id ?? null; } } };
    walk({ c: [this.doc.index().root] });
    return found;
  }

  // The element it goes before says where, when the parent is not known.
  beforeHolds(op) {
    return op.beforeId != null && this.has(op.beforeId) && (op.parentId == null || this.parentOf(op.beforeId) === op.parentId);
  }

  // Somebody took it out, not knowing. It comes back as it was when they did,
  // and says who took it out.
  bring(id, i, depth = 0) {
    if (this.has(id)) return true;
    if (this.quiet || depth > 8) return false;
    const w = this.W.findLast((c) => c.k === 'remove' && !c.look && c.ids?.includes(id));
    if (!w || !w.before || !w.parent) return false;
    if (!this.has(w.parent) && !this.bring(w.parent, i, depth + 1)) return false;
    if (this.has(id)) return true;
    if (!this.has(w.id)) {
      const next = w.next && this.has(w.next) && this.parentOf(w.next) === w.parent ? w.next : null;
      const html = without(w.before, idsInHtml(w.before).filter((n) => n !== w.id && this.has(n)));
      this.apply({ type: 'insert', parentId: w.parent, beforeId: next, html }, i, null);
      for (const n of idsInHtml(html)) { this.gone.delete(n); this.brought.add(n); }
      this.need(w.parent);
      this.keep(w.id, { of: 'gone', ...signature(w) }, i);
    }
    return this.has(id);
  }

  // It was in contents somebody has replaced. The change is made in the old
  // ones, which are kept as this writer's side.
  intoOld(op, x, i) {
    const w = this.W.findLast((c) => c.k === 'inner' && !c.look && c.ids?.includes(x));
    if (!w || w.before == null || !this.has(w.id)) return false;
    const tag = this.node(w.id).tag;
    const was = this.entries(w.id).find((e) => e.of === 'inside' && this.client !== null && e.client === this.client)?.v;
    for (const html of [was, w.before]) {
      if (html == null) continue;
      try {
        const s = scratch(html, tag);
        s.run(inScratch(op, w.id, s));
        const v = s.inner();
        if (v === null || v === html) continue;
        this.need(w.id);
        this.beside(w.id, v, i);
        return true;
      } catch { /* not in that one */ }
    }
    return false;
  }

  finish(result) {
    return { ...result, sides: this.sides, own: { ...result.own, ...(this.gaveInner.length ? { inners: this.gaveInner } : {}), ...(this.sides.length ? { sides: this.sides.map((s) => `${s.id} ${s.of}`) } : {}) } };
  }
}

// rebaseBatch, for a sender that can show two answers.
export function rebaseBoth(doc, ops, options = {}) {
  if (!Array.isArray(ops)) throw new TypeError('expected an array of ops');
  checkShapes(ops);
  const shut = shutSince(doc, ops, options), held = (broke) => (broke?.apart || shut ? { ...options, ...(shut ?? {}), apart: new Map([...(broke?.apart ?? []), ...(shut?.apart ?? [])]) } : options);
  const broke = together(doc, ops, held(null));
  const b = new Both(doc, held(broke));
  return b.finish(b.run(broke?.ops ?? ops));
}

//  8. A change made where a lock was open, or an act where its "when" held, that
//     lands after somebody has shut it: what shut it stands, and the change is
//     kept beside it with why. So nothing is added to an order that was placed,
//     and nothing is merged past a check that has started again. An act that
//     somebody else did first is done, and is not done twice.
//
// (Written before 7 because it is asked first.)
const LOCKS = /lock|\bwhen\b/, STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d/;
function shutSince(doc, ops, options) {
  if (options.quiet || !options.concurrent?.some((w) => !w.look) || !ops.some((o) => o.asks) || doc.source.length > LARGE || !LOCKS.test(doc.source)) return null;
  try {
    const first = modelOf(doc.source), apart = new Map(), done = new Set(), acts = new Map();
    // The sender's own earlier steps count: they opened it, then wrote in it.
    const asOf = (i) => { const d = openDocument(doc.source), mine = ops.slice(0, i).filter((o, n) => !apart.has(n) && !done.has(n)); if (!mine.length) return null; new Both(d, options).run(mine); return modelOf(d.source); };
    const ask = (op, i) => { const says = shutNow(first, op); if (!says || !i) return says; const later = asOf(i); return later ? shutNow(later, op) : says; };
    ops.forEach((op, i) => {
      if (!op.asks || op.look) return;
      if (typeof op.asks !== 'string') { const says = ask(op, i); if (says) apart.set(i, says); return; }
      if (!acts.has(op.asks)) {
        const gone = () => { const mine = ops.map((o, n) => [o, n]).filter(([o]) => o.asks === op.asks), no = mine.map(([o]) => goneBy(first, o)).find(Boolean); if (!no || !i) return no || null; const later = asOf(i); return later ? mine.map(([o]) => goneBy(later, o)).find(Boolean) || null : no; };
        const says = ask(op, i) || gone(), all = says ? ops.filter((o) => o.asks === op.asks) : [], sets = all.filter((o) => o.type === 'setAttr' && !STAMP.test(o.value ?? ''));
        const there = (o) => { const n = doc.node(o.id); return Boolean(n) && (attrOf(doc, n, o.name) ?? null) === (o.value ?? null); };
        acts.set(op.asks, says ? { says, done: sets.length > 0 && sets.every(there) } : null);
      }
      const a = acts.get(op.asks);
      if (a?.done) done.add(i); else if (a) apart.set(i, a.says);
    });
    return apart.size || done.size ? { apart, done, shut: new Set(apart.keys()) } : null;
  } catch { return null; }
}

//  7. Two changes that each keep a rule of the page ("must", "only one") and
//     break it between them: the first stays in effect, and the second is kept
//     beside it with the rule's own words. Which of several is open is only where
//     people are looking, so there the last one is.
//
// Asked only where somebody else has changed a value too, and the page has a rule.
const VALUE = (o) => o.type === 'setAttr' && /^data-(?!marble-)/.test(String(o.name));
const RULED = /must:|only one|data-marble-schema/, LARGE = 4_000_000;
function together(doc, ops, options) {
  if (options.quiet || !options.concurrent?.length || !ops.some(VALUE) || doc.source.length > LARGE || !RULED.test(doc.source)) return null;
  try {
    const was = doc.source, trial = openDocument(was);
    new Both(trial, options).run(ops);
    if (trial.source === was) return null;
    const broke = breaksBetween(modelOf(was), modelOf(trial.source));
    if (!broke) return null;
    if (broke.one?.look) {
      const mine = ops.filter((o) => VALUE(o) && o.value !== null && o.name === `data-${broke.one.name}`).at(-1);
      return mine ? { ops: [...ops, ...broke.on.filter((r) => r.id && r.id !== mine.id).map((r) => ({ type: 'setAttr', id: r.id, name: mine.name, value: null, look: true }))] } : null;
    }
    const kept = new Map(ops.flatMap((o, i) => (VALUE(o) && !o.look && !(broke.one && o.value === null) ? [[i, broke.says]] : []))), held = new Set([...kept.keys()].map((i) => ops[i].id));
    ops.forEach((o, i) => { if (o.type === 'move' && held.has(o.id)) kept.set(i, broke.says); });
    return { apart: kept };
  } catch { return null; } // a page that cannot be read has no rule to keep
}
