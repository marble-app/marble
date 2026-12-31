// Batches that rebase onto what they missed.
//
// Every copy of a document — a tab, an agent, the file on disk — edits the
// version it last saw. The host gives the document a version number `v` that
// goes up by one per accepted batch, and every batch says which version it was
// made on (its base). A batch made on the current version applies as it is. A
// batch made on an older one missed the batches in between, and this module
// decides what it means now: which of its ops still apply as sent, which merge
// with what the others did, which fork into a <marble-alt> so that nobody's work
// is lost, and which no longer have anything to apply to.
//
//   applyBatch(doc, ops, { client, by, batch })
//     → { source, ops, record }
//   rebaseBatch(doc, ops, { client, by, batch, concurrent })
//     → { ops, forks, dropped, fixIds, record, source, lww, reload? }
//   mergeText(base, ours, theirs) → { text, clean }       (see merge-text.js)
//   fixesFor(doc, fixIds) → [{ id, html }]
//   textOfElement(doc, id) → the element's text as setText compares it
//
// `batch` is the batch id: every id this module mints comes from a generator
// seeded by it, so every machine mints the same ones. `by` is "person",
// "agent", "outside" or "restore".
//
// `doc` is an open document (openDocument). The ops run on its index one at a
// time, each decided against the document as the ones before it left it, and the
// text is joined once at the end: no op parses the whole document. The batch is
// checked the way guardOps checks one (shapes first; then no addressed element
// may go missing unless an op named it, and no id may end up in the file twice)
// and refused as a whole, by throwing, with the document left as it was.
//
// `concurrent` is the records of every batch the host applied after this one's
// base by OTHER clients, oldest first. With `concurrent = []` rebaseBatch is
// exactly applyBatch: the ops apply as sent, and one that cannot (an id the
// document does not have) refuses the batch, as it always has.
//
// A record is what the host keeps per version, compact by design (the host keeps
// two thousand per document): no copy of the document, only what each op touched.
//
//   { client, by, changes: [{ op, id, kind, name?, before?, ids?, up?,
//                             parent?, from?, at?, next?, added?, anon?,
//                             nl?, nlOut?, as? }] }
//
//   op      index of the canonical op this change came from
//   kind    'text' | 'attr' | 'inner' | 'remove' | 'insert' | 'move' | 'look'
//   id      the element changed (for an insert, the first element inserted)
//   name    the attribute, for attr
//   before  text before (text), value before (attr), inner HTML before (inner),
//           outerHTML before (remove)
//   ids     every id removed (remove) or replaced (inner), in document order
//   up      for each of `ids`, the index in `ids` of its nearest addressed
//           ancestor (-1: the removed element's parent, or the inner's owner)
//   parent  nearest addressed ancestor where the change sits: an insert's or a
//           move's destination, a removed element's former parent
//   from    a moved element's former parent
//   at      an insert's or a move's canonical beforeId (null: the end)
//   next    a removed or moved element's next sibling then ('' when it had no
//           id, null when there was none)
//   added   ids of the elements an insert put in its parent
//   anon    the insert also put unaddressed elements or bare text there
//   nl      the change may have moved line breaks (see "formatting" below);
//           nlOut, for a move, at the place it left
//   as      for a look change, the kind it would otherwise be (a look keeps no
//           `before` except an attribute's old value)
//   An assignId is recorded as kind 'attr' with name "data-marble-id".
//
// The rules (each has tests in test/sync-core.test.js):
//
//  1. Look ops (`look: true`: a view switch, an expand, a step) never conflict,
//     are last-write-wins, and are not content changes in anyone else's check.
//     One whose target is gone is dropped like any other op.
//  2. setAttr(id, name) against a concurrent setAttr of the same id and name:
//     last write wins (the incoming batch). Never a fork.
//  3. setText(id) against concurrent setText(id): three-way merge with base the
//     `before` of the earliest concurrent change, theirs the element's current
//     text, ours the incoming text. Clean → one setText of the merge. Overlap →
//     fork. A concurrent setInner of the id, or any concurrent change inside it,
//     also forks (the incoming text would erase it).
//  4. setInner(id) against any concurrent change to the id's content or anything
//     inside it → fork. (A concurrent setAttr on the id itself does not touch its
//     inside and does not fork.) An op on an element a concurrent setInner
//     replaced applies when the id still exists, else is dropped ("replaced").
//  5. remove(id) when another client added or changed content inside it (text,
//     inner, attributes, inserts, moves in) → fork: the current content stays as
//     the active version and an empty one stands for the removal, labelled with
//     who removed it. Otherwise remove wins. An op whose target or parent was
//     removed concurrently is dropped ("removed").
//  6. insert(parent, before): parent gone → dropped; `before` gone or moved out
//     → the end of the parent. Elements others inserted at the same point stay
//     after it (the order the sender's copy has). Ids that collide with the
//     document are re-minted.
//  7. move(id): id or target parent gone → dropped; into itself → dropped
//     ("cycle"); against a concurrent move of the same id, last write wins.
//  8. Forks wrap the element in a <marble-alt> with a FRESH id. The version in
//     the document keeps its id and every id inside it; the incoming version gets
//     re-minted ids. Each version carries data-marble-alt (its name, unique in the
//     wrapper), data-marble-by ("person" | "agent") and data-marble-client; the
//     wrapper's data-marble-active names the version in the document. Nothing
//     inside a <marble-alt> is forked again (last write wins there), nor are
//     html/head/body, or an element whose parent cannot hold a <marble-alt>
//     (tables, selects, head, foreign content) — those are last-write-wins and
//     reported in `lww`, except that a removal gives way to work done inside
//     what it would remove, and is dropped ("conflict").
//     If the parser would not keep the fork's shape where it lands, the fork is
//     undone and the op is last-write-wins too.
//  9. Determinism: the same document, ops and records give the same output on
//     every machine. Ids are minted from a generator seeded by the batch id.
//
// Naming by path (assignId) is positional, so it holds only if no concurrent
// change reshuffled children anywhere along the path; where one did it is
// dropped ("moved"), with every op of the batch on that name. When another
// client named the same element first, the sender's name is renamed onto it.
// An op that names a target nobody explains (not removed or replaced
// concurrently) is dropped as "missing" when there are concurrent records, and
// refuses the batch when there are none, as before.
//
// fixIds: the elements whose state on the host differs from what the sender's
// copy holds once it has applied its own ops and then the concurrent batches it
// is about to receive (merged text, forks, LWW against a concurrent write,
// reordered or re-minted inserts, dropped moves). Replacing each one's outerHTML
// with the host's (fixesFor) brings the sender's copy to the host's bytes. The
// list holds no element inside another one in it. They are worked out from
// pairs of (the sender's op as its copy applied it, a concurrent change) that do
// not commute, and from the engine's formatting: an insert takes its indentation
// from the line it lands on and a removal takes the line break before it, so two
// ops that commute as edits can still produce different bytes in the two orders.
// A fix the sender needs but nothing addressed can carry (an unaddressed <head>)
// sets `reload`: the sender should reconcile from the whole document.
//
// The model the fixes assume is the carrier's: the sender applied its own ops
// when it made them, then applies every concurrent batch (as canonical ops) in
// version order, then its fixes. Local edits it makes while the batch is in
// flight are not covered; it has to apply them again on top of the fixes.

import { parseFragment } from 'parse5';

import { ID, escapeAttr, escapeText, parseSource } from './engine.js';
import { checkIntegrity, checkShapes } from './guard.js';
import { mergeOver, mergeText } from './merge-text.js';

export { mergeText };

const ALT = 'data-marble-alt';
const BY = 'data-marble-by';
const ACTIVE = 'data-marble-active';
const CLIENT = 'data-marble-client';
const REMOVED = 'data-marble-removed';

// Never forked: the document itself, and an existing fork.
const UNFORKABLE = new Set(['html', 'head', 'body', 'marble-alt']);

// Parents a <marble-alt> cannot sit in without the parser moving it or the
// element inside it somewhere else (or dropping the tags outright).
const NO_ALT_PARENT = new Set([
  'html', 'head', 'table', 'tbody', 'thead', 'tfoot', 'tr', 'colgroup', 'select', 'optgroup',
  'datalist', 'frameset', 'option', 'textarea', 'title', 'script', 'style', 'noscript',
  'template', 'iframe', 'xmp', 'noembed', 'noframes',
]);

const VOID = new Set([
  'area', 'base', 'basefont', 'bgsound', 'br', 'col', 'embed', 'frame', 'hr', 'img',
  'input', 'keygen', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);
const RCDATA = new Set(['textarea', 'title']);
const RAWTEXT = new Set(['style', 'script', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript']);

const ID_ATTR = /data-marble-id=(["'])(.*?)\1/g;
const NONE = [];

// ------------------------------------------------------------ minting

function hash32(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

// Ids from a seed: eight base-36 characters, the shape the drive mints.
export function seededIds(key) {
  let a = hash32(String(key));
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  return () => {
    let s = '';
    while (s.length < 8) s += next().toString(36);
    return s.slice(0, 8);
  };
}

export function idsInHtml(html) {
  const out = [];
  for (const m of String(html).matchAll(ID_ATTR)) if (m[2]) out.push(m[2]);
  return out;
}

// ------------------------------------------------------------ reading

export function textOf(doc, node) {
  if (!node?.loc || node.es < 0) return '';
  const inner = doc.read(node.te, node.es);
  if (!/[<&]/.test(inner)) return inner;
  if (node.html && RAWTEXT.has(node.tag)) return inner;
  const frag = node.html && RCDATA.has(node.tag)
    ? parseFragment(`<${node.tag}>${inner}</${node.tag}>`).childNodes[0]
    : parseFragment(inner);
  let text = '';
  (function walk(n) {
    for (const c of n?.childNodes ?? []) {
      if (c.nodeName === '#text') text += c.value;
      else if (c.nodeName !== '#comment') walk(c.content ?? c);
    }
  })(frag);
  return text;
}

export function attrOf(doc, node, lower) {
  const ix = doc.index();
  const at = ix.attrRange(node, lower);
  if (at === null) return null;
  const raw = doc.read(node.a[at + 1], node.a[at + 2]);
  const eq = raw.indexOf('=');
  if (eq < 0) return '';
  let value = raw.slice(eq + 1).trim();
  if (value[0] === '"' || value[0] === "'") value = value.slice(1, -1);
  if (!value.includes('&')) return value;
  const parsed = parseFragment(`<i ${raw}></i>`).childNodes[0];
  return parsed?.attrs?.find((a) => a.name === lower)?.value ?? value;
}

// Nearest addressed strict ancestor.
export function addressedAbove(node) {
  for (let n = node?.p; n; n = n.p) if (n.id !== null) return n.id;
  return null;
}

export function idsUnder(doc, node) {
  return doc.index().idsUnder(node);
}

// The addressed ids in a subtree, in document order, and for each the index in
// that list of its nearest addressed ancestor (-1: the subtree's own top).
function treeOf(node, withRoot) {
  const ids = [];
  const up = [];
  const stack = withRoot ? [[node, -1]] : [...node.c].reverse().map((c) => [c, -1]);
  while (stack.length) {
    const [n, above] = stack.pop();
    let here = above;
    if (n.id !== null) {
      ids.push(n.id);
      up.push(above);
      here = ids.length - 1;
    }
    for (let i = n.c.length - 1; i >= 0; i--) stack.push([n.c[i], here]);
  }
  return { ids, up };
}

// ------------------------------------------------------------ records in

function flatten(concurrent, client) {
  const out = [];
  for (const rec of concurrent ?? []) {
    if (!rec || (client != null && rec.client === client)) continue;
    for (const ch of rec.changes ?? []) {
      const look = ch.kind === 'look';
      out.push({ ...ch, k: look ? ch.as ?? 'attr' : ch.kind, look, v: rec.v, client: rec.client ?? null, by: rec.by ?? null, who: rec.who ?? null });
    }
  }
  return out;
}

function footprintsOfChange(w) {
  switch (w.k) {
    case 'text':
    case 'inner':
      return [{ t: 'I', x: w.id }];
    case 'attr':
      // Naming an element (assignId) went by a path: positions above it count.
      if (w.name === ID) return [{ t: 'A', x: w.id }];
      return [{ t: 'T', x: w.id, n: String(w.name ?? '').toLowerCase(), fresh: w.before == null }];
    case 'remove':
      return [{ t: 'L', p: w.parent ?? null, out: w.id }];
    case 'insert':
      return [{ t: 'L', p: w.parent ?? null, inn: true, at: w.at ?? null, anon: Boolean(w.anon) }];
    case 'move': {
      const m = { mv: w.id, from: w.from ?? null, to: w.parent ?? null };
      return [
        { t: 'L', p: w.from ?? null, out: w.id, ...m },
        { t: 'L', p: w.parent ?? null, inn: true, at: w.at ?? null, ...m },
      ];
    }
    default:
      return NONE;
  }
}

// ------------------------------------------------------------ the batch

// One writer's words with what others did to them, each change exactly as it was
// made and in the order it landed, and what the writer did in between with it.
// `theirs` is [{ v, before, after, run }], `own` [{ v, text, run }], both oldest
// first. Null where the steps do not join up, so something else was done here.
export function foldOver(theirs, own, text, run = null) {
  own = [...own];
  let chain = [];
  const over = (v) => { while (own.length && (v === null || own[0].v < v)) { const s = own.shift(); chain = mergeOver(chain, s.text, s.run ?? null).chain; } };
  for (const w of theirs) {
    over(w.v ?? 0);
    const last = chain.at(-1)?.after;
    if (last !== undefined && last !== (w.before ?? '')) return null;
    chain.push({ before: w.before ?? '', after: w.after, run: w.run ?? null });
  }
  over(null);
  return mergeOver(chain, text, run);
}

export class Rebase {
  constructor(doc, { client, by, batch, concurrent, own }) {
    this.doc = doc;
    this.client = client ?? null;
    this.by = by ?? 'person';
    this.W = flatten(concurrent, this.client);
    this.live = this.W.length > 0;
    this.mint0 = seededIds(`${batch ?? ''}\u0000${this.client ?? ''}`);
    this.minted = new Set();

    this.out = []; // canonical ops
    this.changes = [];
    this.dropped = [];
    this.forks = [];
    this.lww = [];
    this.fixSet = new Set();
    this.accountable = new Set();
    // What the sender's own batches since its base left behind: the names its
    // elements were given in a fork, which it had not heard of when it made this
    // one, and the text it had put in each element by then.
    this.rename = new Map(Object.entries(own?.names ?? {})); // sender's id → the id it has now
    this.mine = new Map(Object.entries(own?.texts ?? {})); // sender's id → { v, text }
    this.said = [...(own?.said ?? [])]; // [{ id, v, text, run }], every one of them in order
    this.told = []; // this batch's
    this.wrote = new Map(); // sender's id → the text this batch puts in it, or null
    this.mineAttrs = new Map(Object.entries(own?.attrs ?? {})); // "id name" → { v, value }, as `mine`
    this.gave = new Map(); // "id name" → the value this batch gives it
    this.lost = new Map(); // id an earlier dropped op would have made → reason
    this.memo = new Map();
    this.reload = false;

    // What the concurrent batches did, indexed.
    this.gone = new Map(); // id → 'removed' | 'replaced'
    this.lastParent = new Map(); // id → where it was last seen
    this.formerParents = new Map(); // id → parents concurrent moves took it from
    this.everMemo = new Map();
    this.arrived = new Map(); // parent → Map(id → anchor it arrived at)
    this.wfp = [];
    for (const w of this.W) {
      if (w.k === 'remove' && w.ids) {
        for (const id of w.ids) this.gone.set(id, 'removed');
        if (w.id != null) this.lastParent.set(w.id, w.parent ?? null);
        w.ids.forEach((id, k) => {
          if (id !== w.id) this.lastParent.set(id, w.up && w.up[k] >= 0 ? w.ids[w.up[k]] : w.id);
        });
      } else if (w.k === 'inner' && w.ids) {
        w.ids.forEach((id, k) => {
          this.gone.set(id, 'replaced');
          this.lastParent.set(id, w.up && w.up[k] >= 0 ? w.ids[w.up[k]] : w.id);
        });
      } else if (w.k === 'insert') {
        const at = this.arrivals(w.parent);
        for (const id of w.added ?? []) {
          at.set(id, w.at ?? null);
          this.lastParent.set(id, w.parent ?? null);
        }
      } else if (w.k === 'move') {
        this.arrivals(w.parent).set(w.id, w.at ?? null);
        this.lastParent.set(w.id, w.parent ?? null);
        if (w.from != null) {
          if (!this.formerParents.has(w.id)) this.formerParents.set(w.id, new Set());
          this.formerParents.get(w.id).add(w.from);
        }
      }
      for (const f of footprintsOfChange(w)) this.wfp.push(f);
    }
  }

  arrivals(parent) {
    const key = parent ?? '';
    let m = this.arrived.get(key);
    if (!m) this.arrived.set(key, (m = new Map()));
    return m;
  }

  mint() {
    const ix = this.doc.index();
    for (;;) {
      const id = this.mint0();
      if (!this.minted.has(id) && !ix.resolve(id)) {
        this.minted.add(id);
        return id;
      }
    }
  }

  // ---------------------------------------------------------- the tree

  node(id) {
    return id == null ? null : this.doc.node(id);
  }

  has(id) {
    return id != null && Boolean(this.doc.index().resolve(id));
  }

  // The id and its addressed ancestors, nearest first. An id no longer in the
  // document continues from where the records last saw it.
  chain(id) {
    if (id == null) return NONE;
    const hit = this.memo.get(id);
    if (hit) return hit;
    const out = [];
    const seen = new Set();
    let cur = id;
    while (cur != null && !seen.has(cur)) {
      seen.add(cur);
      const node = this.node(cur);
      out.push(cur);
      if (node) {
        for (let n = node.p; n; n = n.p) if (n.id !== null) out.push(n.id);
        break;
      }
      cur = this.lastParent.get(cur) ?? null;
    }
    this.memo.set(id, out);
    return out;
  }

  // a is b or an ancestor of b, now or before a concurrent move: the sender's
  // copy may still have it where it was.
  ancEver(a, b) {
    if (a == null || b == null) return false;
    if (a === b) return true;
    let set = this.everMemo.get(b);
    if (!set) {
      set = new Set();
      const todo = [b];
      while (todo.length) {
        for (const id of this.chain(todo.pop())) {
          if (set.has(id)) continue;
          set.add(id);
          for (const f of this.formerParents.get(id) ?? []) todo.push(f);
        }
      }
      this.everMemo.set(b, set);
    }
    return set.has(a);
  }

  // Where concurrent moves of an element holding `id` took it.
  carriers(id) {
    const out = [];
    for (const w of this.W) if (w.k === 'move' && w.id != null && this.ancEver(w.id, id)) out.push(w.parent);
    return out;
  }

  // a is b or an ancestor of b.
  anc(a, b) {
    if (a == null || b == null) return false;
    return a === b || this.chain(b).includes(a);
  }

  parentOf(id) {
    const node = this.node(id);
    if (node) return addressedAbove(node);
    return this.lastParent.get(id) ?? null;
  }

  // Why an id the sender named is not here, or null when it is.
  missing(id) {
    if (this.has(id)) return null;
    return this.lost.get(id) ?? this.gone.get(id) ?? (this.live ? 'missing' : null);
  }

  fix(id) {
    if (id != null) this.fixSet.add(id);
  }

  // A fix the sender needs. With nothing addressed to carry it (an unaddressed
  // <head> or <html>), only a whole-document reload repairs its copy.
  need(id) {
    if (id != null) this.fixSet.add(id);
    else this.reload = true;
  }

  // ---------------------------------------------------------- deciding

  run(ops) {
    const doc = this.doc;
    const prior = doc.source;
    const ix0 = doc.index();
    const journal = new Map();
    ix0.journal = journal;
    doc.begin();
    let next;
    try {
      for (let i = 0; i < ops.length; i++) {
        if (!(i in ops)) continue;
        this.one(ops[i], i);
      }
      next = doc.commit();
    } catch (err) {
      ix0.journal = null;
      doc.rollback();
      throw err;
    }
    ix0.journal = null;

    if (next !== prior) {
      const ix = doc.liveIndex;
      let refused = true;
      if (ix === ix0) {
        refused = ix.dups.size > 0;
        for (const [id, was] of journal) if (was && !ix.byId.has(id) && !this.accountable.has(id)) refused = true;
      }
      if (refused) {
        try {
          checkIntegrity(parseSource(prior), next, this.accountable);
        } catch (err) {
          doc.reset(prior);
          throw err;
        }
      }
    }

    this.memo.clear();
    this.everMemo.clear();
    const fixIds = this.finishFixes();
    return {
      ops: this.out,
      forks: this.forks,
      dropped: this.dropped,
      fixIds,
      record: { client: this.client, by: this.by, changes: this.changes },
      own: { names: Object.fromEntries(this.rename), texts: Object.fromEntries([...this.wrote].filter(([, text]) => text === null)), attrs: Object.fromEntries(this.gave), ...(this.told.length ? { said: this.told } : {}), ...(this.aside?.size ? { aside: Object.fromEntries(this.aside) } : {}) },
      source: doc.source,
      lww: this.lww,
      ...(this.reload ? { reload: true } : {}),
    };
  }

  finishFixes() {
    const there = new Set();
    for (let id of this.fixSet) {
      for (let n = 0; id != null && !this.has(id) && n < 10_000; n++) id = this.lastParent.get(id) ?? null;
      if (id != null) there.add(id);
    }
    return [...there].filter((id) => !this.chain(id).slice(1).some((a) => there.has(a)));
  }

  renamed(raw) {
    const { on, ...op } = raw; // which version it was written on is for this only
    if (!this.rename.size) return op;
    for (const f of ['id', 'parentId', 'beforeId']) {
      if (op[f] != null && this.rename.has(op[f])) op[f] = this.rename.get(op[f]);
    }
    return op;
  }

  drop(i, reason, op) {
    this.dropped.push({ index: i, reason });
    if (op?.type === 'insert') for (const id of idsInHtml(op.html)) this.lost.set(id, reason);
    if (op?.type === 'assignId' && op.id) this.lost.set(op.id, reason);
  }

  one(raw, i) {
    const op = this.renamed(raw);
    if (raw.type === 'setText') this.wrote.set(raw.id, String(raw.text ?? ''));
    else if (raw.type === 'setInner') this.wrote.set(raw.id, null);
    else if (raw.type === 'setAttr' && !raw.look && String(raw.value ?? '').length < 2000) this.gave.set(`${raw.id} ${String(raw.name).toLowerCase()}`, raw.value);
    if (!this.live && !this.ownSides) {
      if (raw.type === 'setText') this.told.push({ id: raw.id, text: String(raw.text ?? ''), ...(raw.run ? { run: raw.run } : {}) });
      return this.apply(op, i, raw);
    }
    // The sender's copy applied this op, whatever happens to it here.
    this.footprintFixes(raw);
    const result = this.decide(op, i, raw);
    if (raw.type === 'setText') {
      const said = { id: raw.id, text: String(raw.text ?? ''), ...(raw.run ? { run: raw.run } : {}) };
      this.said.push({ ...said, v: Infinity });
      this.told.push(said);
    }
    // An op on an element the host knows by another name (re-minted in a fork
    // or a collision): what it changed sits under that name, which the sender
    // does not have, so the nearest element it does know by name goes back.
    for (const f of ['id', 'parentId', 'beforeId']) {
      if (raw[f] != null && op[f] !== raw[f] && this.has(op[f])) {
        const unknown = new Set(this.rename.values());
        this.need(this.chain(op[f]).find((id) => !this.minted.has(id) && !unknown.has(id)) ?? null);
      }
    }
    return result;
  }

  decide(op, i, raw) {
    // Ids that only an op this batch already dropped would have made.
    for (const f of ['id', 'parentId']) {
      if (op[f] != null && this.lost.has(op[f]) && !this.has(op[f]) && !(f === 'parentId' && op.beforeId && this.has(op.beforeId))) {
        return this.drop(i, this.lost.get(op[f]), op);
      }
    }

    if (raw.look) return this.look(op, i, raw);
    switch (op.type) {
      case 'assignId':
        return this.assignId(op, i, raw);
      case 'setAttr':
        return this.setAttr(op, i, raw);
      case 'setText':
        return this.setText(op, i, raw);
      case 'setInner':
        return this.setInner(op, i, raw);
      case 'remove':
        return this.remove(op, i, raw);
      case 'insert':
        return this.insert(op, i, raw);
      case 'move':
        return this.move(op, i, raw);
      default:
        return this.apply(op, i, raw);
    }
  }

  // The concurrent changes that are content (not looks).
  content(pred) {
    const out = [];
    for (const w of this.W) if (!w.look && pred(w)) out.push(w);
    return out;
  }

  // w sits strictly inside x (a list change in x's own children counts).
  inside(w, x) {
    switch (w.k) {
      case 'text':
      case 'inner':
      case 'attr':
        return w.id !== x && this.anc(x, w.id);
      case 'insert':
      case 'remove':
        return this.anc(x, w.parent);
      case 'move':
        return this.anc(x, w.parent) || this.anc(x, w.from);
      default:
        return false;
    }
  }

  // w added or changed content inside x (removals and moves out do not).
  addsInside(w, x) {
    switch (w.k) {
      case 'text':
      case 'inner':
        return this.anc(x, w.id);
      case 'attr':
        return w.id !== x && this.anc(x, w.id);
      case 'insert':
      case 'move':
        return this.anc(x, w.parent);
      default:
        return false;
    }
  }

  look(op, i, raw) {
    if (op.type === 'assignId') return this.assignId(op, i, raw);
    if (op.type === 'insert' || op.type === 'move') return op.type === 'insert' ? this.insert(op, i, raw) : this.move(op, i, raw);
    const why = this.missing(op.id);
    if (why) return this.drop(i, why, op);
    return this.apply(op, i, raw);
  }

  setAttr(op, i, raw) {
    const why = this.missing(op.id);
    if (why) return this.drop(i, why, op);
    return this.apply(op, i, raw);
  }

  // What others changed in an element and the sender had not seen. Words come
  // with the version they were written on (`on`), which a page can put later than
  // the batch's: by the time they go out it has merged in all it has heard.
  unseenBy(raw, pred) {
    return this.content((w) => pred(w) && !(Number.isInteger(raw?.on) && w.v <= raw.on));
  }

  // The sender's words with everything the others wrote there, each exactly as it
  // was done and in the order it landed: the same steps every page takes with
  // them. What the sender did there since, and before this, goes first.
  wordsWith(op, raw, texts, theirs) {
    const id = raw?.id ?? op.id;
    if (texts.every((w) => w.after !== undefined)) {
      const m = foldOver(texts, this.said.filter((s) => s.id === id && !(Number.isInteger(raw?.on) && s.v <= raw.on)), op.text, raw?.run ?? null);
      if (m) return m;
    }
    const mine = this.mine.get(id);
    return mergeText(mine && mine.v > (texts[0].v ?? 0) ? mine.text : texts[0].before ?? '', op.text, theirs, raw?.run);
  }

  setText(op, i, raw) {
    const x = op.id;
    const why = this.missing(x);
    if (why) return this.drop(i, why, op);
    const structural = this.unseenBy(raw, (w) => (w.k === 'inner' && w.id === x) || this.inside(w, x));
    if (structural.length) return this.conflict(op, i, raw, structural[structural.length - 1]);
    // Addressed children the sender's copy did not have (it could not have sent
    // this otherwise): concurrent changes put them there, however indirectly.
    if (idsUnder(this.doc, this.node(x)).size) {
      const last = this.content(() => true).pop() ?? this.W[this.W.length - 1];
      return this.conflict(op, i, raw, last);
    }
    const texts = this.unseenBy(raw, (w) => w.k === 'text' && w.id === x);
    if (!texts.length) return this.apply(op, i, raw);
    const theirs = textOf(this.doc, this.node(x));
    const merged = this.wordsWith(op, raw, texts, theirs);
    if (merged.clean) {
      if (merged.text !== op.text) this.fix(x);
      return this.apply({ ...op, text: merged.text, ...(merged.run ? { run: merged.run } : {}) }, i, raw);
    }
    return this.conflict(op, i, raw, texts[texts.length - 1]);
  }

  setInner(op, i, raw) {
    const x = op.id;
    const why = this.missing(x);
    if (why) return this.drop(i, why, op);
    // Ids it brings that someone else put in the document meanwhile (its own
    // children's ids it may reuse: those are what it replaces).
    const under = idsUnder(this.doc, this.node(x));
    const clash = idsInHtml(op.html).filter((id) => !under.has(id) && this.has(id));
    if (clash.length) {
      op = { ...op, html: this.remint(op.html, clash) };
      this.fix(x);
    }
    const hits = this.content((w) => ((w.k === 'text' || w.k === 'inner') && w.id === x) || this.inside(w, x));
    if (hits.length) return this.conflict(op, i, raw, hits[hits.length - 1]);
    return this.apply(op, i, raw);
  }

  remove(op, i, raw) {
    const x = op.id;
    const why = this.missing(x);
    if (why) return this.drop(i, why, op);
    const hits = this.content((w) => this.addsInside(w, x));
    if (hits.length) return this.conflict(op, i, raw, hits[hits.length - 1]);
    return this.apply(op, i, raw);
  }

  // Where an insert or a move lands: [canonical beforeId, parent node] or a
  // reason to drop it. `subject` is the element being moved, if any.
  landing(op, subject) {
    let before = op.beforeId ?? null;
    let parentNode = null;
    if (before != null) {
      const b = this.node(before);
      const holder = b?.p;
      const ok = b && b !== subject && holder &&
        (op.parentId == null || holder.id === op.parentId || (holder.id === null && addressedAbove(b) === op.parentId));
      if (ok) parentNode = holder;
      else if (!this.live) parentNode = null; // as sent: the engine decides
      else {
        before = null;
        if (op.parentId != null) this.fix(op.parentId);
      }
    }
    if (!parentNode) {
      if (!this.live) return { before, parentNode: null };
      const why = this.missing(op.parentId);
      if (why) return { why };
      parentNode = this.node(op.parentId);
    }
    // Others' arrivals at the same point stay after this one.
    const key = parentNode.id ?? addressedAbove(parentNode);
    const arrived = this.arrived.get(key ?? '');
    if (arrived?.size) {
      const kids = parentNode.c;
      let k = before != null ? kids.indexOf(this.node(before)) : kids.length;
      let anchor = before;
      const run = new Set();
      while (k > 0) {
        const prev = kids[k - 1];
        if (prev === subject || prev.id === null || !arrived.has(prev.id)) break;
        const at = arrived.get(prev.id);
        if (at !== anchor && !run.has(at)) break;
        run.add(prev.id);
        k--;
      }
      if (run.size) {
        before = kids[k].id;
      }
    }
    return { before, parentNode };
  }

  // Fresh ids for these in the markup; the sender's later ops follow them.
  remint(html, ids) {
    const fresh = new Map(ids.map((id) => [id, this.mint()]));
    // On the copy, what others did to the element that has the name may have
    // gone to the sender's one.
    if (this.live) for (const id of ids) if (this.W.some((w) => w.id === id)) this.fix(this.parentOf(id));
    for (const [from, to] of fresh) this.rename.set(from, to);
    return html.replace(ID_ATTR, (m, q, id) => (fresh.has(id) ? `data-marble-id=${q}${fresh.get(id)}${q}` : m));
  }

  insert(op, i, raw) {
    const land = this.landing(op, null);
    if (land.why) return this.drop(i, land.why, op);
    let html = op.html;
    const key = land.parentNode ? land.parentNode.id ?? addressedAbove(land.parentNode) : op.parentId;
    const clash = idsInHtml(html).filter((id) => this.has(id));
    if (clash.length) {
      html = this.remint(html, clash);
      this.fix(key);
    }
    return this.apply({ ...op, html, beforeId: land.before }, i, raw);
  }

  move(op, i, raw) {
    const why = this.missing(op.id);
    if (why) {
      // The copy put it there, and then lost it with what removed it: the
      // spacing the move brought stays behind in the destination.
      const b = op.beforeId != null ? this.node(op.beforeId) : null;
      this.fix(b ? b.p?.id ?? addressedAbove(b) : this.has(op.parentId) ? op.parentId : null);
      return this.drop(i, why, op);
    }
    const xNode = this.node(op.id);
    const from = addressedAbove(xNode);
    const land = this.landing(op, xNode);
    if (land.why) {
      this.fix(from);
      return this.drop(i, land.why, op);
    }
    for (let n = land.parentNode; n; n = n.p) {
      if (n === xNode) {
        this.fix(from);
        // Whatever moved the destination under this element.
        for (const w of this.W) if (w.k === 'move' && w.id != null && this.anc(op.id, w.id)) this.fix(w.from);
        return this.drop(i, 'cycle', op);
      }
    }
    return this.apply({ ...op, beforeId: land.before }, i, raw);
  }

  assignId(op, i, raw) {
    // A path is positions, so it means what the sender meant only if no
    // concurrent change reshuffled children anywhere along it. Where one did, the
    // name is dropped, and the topmost element where it happened (which holds
    // the sender's element in both copies) goes back to the sender.
    const ix = this.doc.index();
    let node = ix.root;
    const along = []; // addressed elements the path passes through, top first
    for (const index of op.path) {
      if (!node) break;
      if (node.id !== null) along.push(node.id);
      node = node.c.filter((c) => !c.tr)[index];
    }
    const set = new Set(along);
    let shifted = null;
    for (const w of this.W) {
      const structural = w.k === 'insert' || w.k === 'remove' || w.k === 'move';
      const at = structural
        ? [w.parent, w.from].find((id) => set.has(id))
        : (w.k === 'inner' || w.k === 'text') && set.has(w.id) ? w.id : undefined;
      if (at !== undefined && (shifted === null || along.indexOf(at) < along.indexOf(shifted))) shifted = at;
    }
    if (shifted === null && !node) shifted = along[0] ?? null;
    if (shifted !== null || !node) {
      this.need(shifted);
      // What the sender named may have ridden along with a concurrent move out
      // of there: wherever such a move went goes back too.
      if (shifted !== null) for (const w of this.W) if (w.k === 'move' && this.ancEver(shifted, w.from)) this.need(w.parent);
      if (node?.id != null) for (const id of this.carriers(node.id)) this.need(id);
      return this.drop(i, 'moved', op);
    }
    if (node.id !== null && node.id !== op.id) {
      // Someone named it first; the sender's name for it means this one.
      this.rename.set(op.id, node.id);
      this.need(addressedAbove(node));
      return undefined;
    }
    return this.apply(op, i, raw);
  }

  // ---------------------------------------------------------- forks

  label(by, client) {
    const who = by === 'person' ? 'person' : 'agent';
    return { name: client ? `${who}:${client}` : who, by: who, client: client ?? null };
  }

  forkable(x) {
    const node = this.node(x);
    if (!node?.loc || UNFORKABLE.has(node.tag)) return false;
    for (let n = node; n; n = n.p) if (n.tag === 'marble-alt' || n.tr) return false;
    const p = node.p;
    if (!p?.loc || !p.html || NO_ALT_PARENT.has(p.tag)) return false;
    return addressedAbove(node) !== null;
  }

  conflict(op, i, raw, w) {
    if (!this.forkable(op.id)) {
      // A row of a table has nowhere to stand twice. Work somebody did in it
      // outlives its removal, and the sender gets it back.
      if (op.type === 'remove') {
        this.fix(this.parentOf(op.id));
        return this.drop(i, 'conflict', op);
      }
      return this.lwwApply(op, i, raw);
    }
    return this.fork(op, i, raw, w);
  }

  // The incoming op as sent, where a fork cannot go.
  lwwApply(op, i, raw) {
    const x = op.id;
    if (op.type === 'setText' && idsUnder(this.doc, this.node(x)).size) return this.drop(i, 'conflict', op);
    this.lww.push(x);
    this.fix(x);
    return this.apply(op, i, raw);
  }

  startTag(node, id, label) {
    const raw = this.doc.read(node.ts, node.te);
    const bare = raw.replace(/\s+data-marble-(?:id|alt|by|client|active|removed)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g, '');
    const m = /^<[^\s/>]+/.exec(bare);
    return `${m[0]}${this.marks(id, label)}${bare.slice(m[0].length)}`;
  }

  marks(id, label) {
    return ` ${ID}="${escapeAttr(id)}" ${ALT}="${escapeAttr(label.name)}" ${BY}="${label.by}"` +
      (label.client ? ` ${CLIENT}="${escapeAttr(label.client)}"` : '');
  }

  fork(op, i, raw, w) {
    const x = op.id;
    const node = this.node(x);
    const parentId = addressedAbove(node);
    const cur = this.label(w.by, w.client);
    const inc = this.label(this.by, this.client);
    if (inc.name === cur.name) inc.name += ' (2)';
    const wrap = this.mint();
    const versionId = this.mint();
    const tag = node.tag;
    const renames = new Map();
    let version;
    if (op.type === 'remove') {
      version = `<${tag}${this.marks(versionId, inc)} ${REMOVED}=""${VOID.has(tag) && node.html ? '>' : `></${tag}>`}`;
    } else {
      let inner = op.type === 'setText' ? escapeText(op.text) : op.html;
      inner = inner.replace(ID_ATTR, (m, q, id) => {
        const to = this.mint();
        if (id && !renames.has(id)) renames.set(id, to);
        return `data-marble-id=${q}${to}${q}`;
      });
      version = `${this.startTag(node, versionId, inc)}${inner}</${tag}>`;
      renames.set(x, versionId);
    }
    const ops = [
      { type: 'insert', parentId, beforeId: x, html: `<marble-alt ${ID}="${wrap}" ${ACTIVE}="${escapeAttr(cur.name)}"></marble-alt>` },
      { type: 'setAttr', id: x, name: ALT, value: cur.name },
      { type: 'setAttr', id: x, name: BY, value: cur.by },
      ...(cur.client ? [{ type: 'setAttr', id: x, name: CLIENT, value: cur.client }] : []),
      { type: 'move', id: x, parentId: wrap, beforeId: null },
      { type: 'insert', parentId: wrap, beforeId: null, html: version },
    ];
    // The parser can refuse the shape where it lands (an open <p> that a block
    // closes, say). Then the fork is undone and the incoming op is last-write-wins.
    const mark = this.doc.mark();
    const saved = [this.out.length, this.changes.length, new Map(this.lastParent)];
    let ok = true;
    try {
      for (const f of ops) this.apply(f, i, null);
      const wn = this.node(wrap);
      ok = Boolean(wn && wn.es >= 0 && this.node(x)?.p === wn && this.node(versionId)?.p === wn);
    } catch {
      ok = false;
    }
    if (!ok) {
      this.doc.restore(mark);
      this.out.length = saved[0];
      this.changes.length = saved[1];
      this.lastParent = saved[2];
      this.memo.clear();
      this.everMemo.clear();
      return this.lwwApply(op, i, raw);
    }
    for (const [from, to] of renames) this.rename.set(from, to);
    // The sender's own ops come back through fixes, not as its version twice.
    this.forks.push({ id: x, wrapper: wrap });
    this.fix(parentId);
    return undefined;
  }

  // ---------------------------------------------------------- applying

  footprints(op) {
    switch (op.type) {
      case 'setAttr': {
        const n = String(op.name).toLowerCase();
        return [{ t: 'T', x: op.id, n, fresh: op.value !== null && this.baseAttr(op.id, n) === null }];
      }
      case 'setText':
      case 'setInner':
        return [{ t: 'I', x: op.id }];
      case 'remove':
        return [{ t: 'L', p: this.parentOf(op.id), out: op.id }];
      case 'insert':
        return [{ t: 'L', p: op.beforeId != null && this.has(op.beforeId) ? this.parentOf(op.beforeId) : op.parentId ?? null, inn: true, at: op.beforeId ?? null }];
      case 'move': {
        const from = this.parentOf(op.id);
        const to = op.beforeId != null && this.has(op.beforeId) ? this.parentOf(op.beforeId) : op.parentId ?? null;
        const m = { mv: op.id, from, to };
        return [{ t: 'L', p: from, out: op.id, ...m }, { t: 'L', p: to, inn: true, at: op.beforeId ?? null, ...m }];
      }
      default:
        return NONE;
    }
  }

  // The attribute's value at the sender's base: what the earliest concurrent
  // change to it found, else what it is now.
  baseAttr(id, lower) {
    for (const w of this.W) {
      if (w.k === 'attr' && w.id === id && String(w.name ?? '').toLowerCase() === lower) return w.before ?? null;
    }
    const node = this.node(id);
    return node ? attrOf(this.doc, node, lower) : null;
  }

  // ---------------------------------------------------------- formatting
  //
  // The engine formats what it splices from the bytes around it: an insert
  // takes the indentation of the line it lands on, a removal takes the spaces
  // and the line break before it. So two ops that commute as edits can still
  // come out in different bytes in the two orders, when one changes the line
  // the other reads. Each op says which offsets it reads (R) and which ranges it
  // can re-line (C); where one's reads fall in the other's ranges, both
  // containers go back to the sender. Differences only ever land inside the
  // container (the parent an insert or removal sits in, the element whose
  // inner was replaced), so that is what is sent.

  leadingWs(p) {
    const start = this.doc.lineStart(p);
    let e = start;
    while (e < p) {
      const c = this.doc.read(e, e + 1);
      if (c !== ' ' && c !== '\t') break;
      e++;
    }
    return this.doc.read(start, e);
  }

  nextOf(node) {
    const kids = node.p?.c ?? [];
    const next = kids[kids.indexOf(node) + 1];
    return next ? next.id ?? '' : null;
  }

  innerBreaks(node, html) {
    if (!node.loc || node.es < 0) return false;
    return String(html).includes('\n') || this.doc.read(node.te, node.es).includes('\n');
  }

  // A removal that takes a line break with it, or spans lines, re-lines what
  // follows it.
  removalBreaks(node) {
    if (!node.loc) return false;
    let s = node.s;
    while (s > 0 && /[ \t]/.test(this.doc.read(s - 1, s))) s--;
    return this.doc.read(s - 1, s) === '\n' || this.doc.read(node.s, node.e).includes('\n');
  }

  // An insert at the end of an element whose end tag does not start a line
  // puts the end tag on a new line, indented like the element's start.
  endInsertBreaks(parent) {
    if (!parent.loc || parent.es < 0) return false;
    let w = parent.es;
    while (w > 0 && /[ \t]/.test(this.doc.read(w - 1, w))) w--;
    if (this.doc.read(w - 1, w) === '\n') return false;
    return this.leadingWs(parent.s) !== this.leadingWs(parent.es);
  }

  boxOf(node) {
    return node ? node.id ?? addressedAbove(node) : null;
  }

  line(p) {
    return [this.doc.lineStart(p), this.doc.lineEnd(p)];
  }

  fmtOwn(op) {
    const out = [];
    const into = (parentId, beforeId) => {
      const b = beforeId != null ? this.node(beforeId) : null;
      if (b) return out.push({ R: [b.s], C: [], box: this.boxOf(b.p) });
      const p = this.node(parentId);
      if (p?.loc && p.es >= 0) {
        out.push({ R: [p.s, p.es], C: this.endInsertBreaks(p) ? [[p.es, this.doc.lineEnd(p.es)]] : [], box: this.boxOf(p) });
      }
      return undefined;
    };
    const outOf = (id) => {
      const x = this.node(id);
      if (!x?.loc) return;
      out.push({ R: [x.s], C: this.removalBreaks(x) ? [[this.doc.lineStart(x.s), this.doc.lineEnd(x.e)]] : [], box: addressedAbove(x) });
    };
    switch (op.type) {
      case 'setText':
      case 'setInner': {
        const x = this.node(op.id);
        const html = op.type === 'setText' ? escapeText(op.text) : op.html;
        if (x && this.innerBreaks(x, html)) out.push({ R: [], C: [[x.te, this.doc.lineEnd(x.es)]], box: op.id });
        break;
      }
      case 'insert':
        into(op.parentId, op.beforeId);
        break;
      case 'remove':
        outOf(op.id);
        break;
      case 'move': {
        outOf(op.id);
        into(op.parentId, op.beforeId);
        // The moved element's first line takes the indentation of where it lands.
        const x = this.node(op.id);
        if (x?.loc && out.length) out[out.length - 1].C.push(this.line(x.s));
        break;
      }
      default:
        break;
    }
    return out;
  }

  fmtOfChange(w) {
    const out = [];
    const at = (id) => {
      const n = this.node(id);
      return n?.loc ? n : null;
    };
    const removedAt = (next, parent, nl, box) => {
      const n = next ? at(next) : null;
      const p = at(parent);
      const pos = n ? n.s : p && p.es >= 0 && next === null ? p.es : null;
      if (pos == null) {
        // Where it was is not known: the whole parent stands for it.
        if (p) out.push({ R: [p.s, p.e], C: nl ? [[this.doc.lineStart(p.s), this.doc.lineEnd(p.e)]] : [], box });
        return;
      }
      out.push({ R: [pos], C: nl ? [this.line(pos)] : [], box });
    };
    const arrivedAt = (ids, parent, anchor, nl, box) => {
      const p = at(parent);
      const first = (ids ?? []).map(at).find(Boolean);
      const R = [];
      if (first) R.push(first.s);
      if (anchor == null && p) R.push(p.s, p.es);
      const C = nl && p && p.es >= 0 ? [[p.es, this.doc.lineEnd(p.es)]] : [];
      if (R.length || C.length) out.push({ R, C, box });
    };
    switch (w.k) {
      case 'text':
      case 'inner': {
        const x = at(w.id);
        if (x && w.nl && x.es >= 0) out.push({ R: [], C: [[x.te, this.doc.lineEnd(x.es)]], box: w.id });
        break;
      }
      case 'remove':
        removedAt(w.next, w.parent, w.nl, w.parent);
        break;
      case 'insert':
        arrivedAt(w.added, w.parent, w.at, w.nl, w.parent);
        break;
      case 'move': {
        removedAt(w.next, w.from, w.nlOut, w.from);
        arrivedAt([w.id], w.parent, w.at, w.nl, w.parent);
        const x = at(w.id);
        if (x) out.push({ R: [], C: [this.line(x.s)], box: w.parent });
        break;
      }
      default:
        break;
    }
    return out;
  }

  formatFixes(raw) {
    const mine = this.fmtOwn(raw);
    if (!mine.length) return;
    const hit = (R, C) => R.some((r) => C.some(([a, b]) => r >= a && r <= b));
    for (const w of this.W) {
      for (const theirs of this.fmtOfChange(w)) {
        for (const o of mine) {
          if (hit(o.R, theirs.C) || hit(theirs.R, o.C)) {
            this.need(o.box);
            this.need(theirs.box);
          }
        }
      }
    }
  }

  // Pairs of the sender's op (as its copy applied it) and a concurrent change
  // that do not commute: the copy, which applies them in the other order, ends
  // up different there, and the host sends that element back.
  footprintFixes(raw) {
    if (!raw || !this.live) return;
    for (const o of this.footprints(raw)) {
      for (const w of this.wfp) for (const id of this.interact(o, w)) this.need(id);
      // Taken out and put back since: the copy lost what this op did there when
      // it went, and got back what was there before.
      for (const id of new Set([o.x, o.p, o.mv, o.from, o.to])) if (id != null) for (const a of this.returned(id)) this.need(a);
    }
    this.formatFixes(raw);
  }

  // The elements others put in that hold `id`, which the sender knew before.
  returned(id) {
    this.putIn ??= new Set(this.W.filter((w) => w.k === 'insert').flatMap((w) => w.added ?? []));
    const in_ = [...this.putIn].filter((a) => this.ancEver(a, id));
    return in_.length ? [...in_, id] : NONE;
  }

  interact(o, w) {
    if (w.t === 'A') {
      // The copy follows that path through its own changes: one that reshuffled
      // children above the element, or replaced what holds it, sends it elsewhere.
      let hit = NONE;
      if (o.t === 'L' && o.p != null && o.p !== w.x && this.ancEver(o.p, w.x)) hit = o.mv ? [o.from, o.to] : [o.p];
      if (o.t === 'I' && o.x !== w.x && this.ancEver(o.x, w.x)) hit = [o.x];
      // Wherever a concurrent move then carried what it named.
      return hit.length ? [...hit, ...this.carriers(w.x)] : NONE;
    }
    // Same attribute: last write wins on the host, the other order on the copy.
    // Two attributes new to the element: each lands first in the tag, so the
    // copy has them the other way round.
    if (o.t === 'T' && w.t === 'T') return o.x === w.x && (o.n === w.n || (o.fresh && w.fresh)) ? [o.x] : NONE;
    if (o.t === 'T' && w.t === 'I') return w.x !== o.x && this.ancEver(w.x, o.x) ? [w.x] : NONE;
    if (o.t === 'I' && w.t === 'T') return o.x !== w.x && this.ancEver(o.x, w.x) ? [o.x] : NONE;
    if (o.t === 'I' && w.t === 'I') return this.ancEver(o.x, w.x) ? [o.x] : this.ancEver(w.x, o.x) ? [w.x] : NONE;
    if (o.t === 'I' && w.t === 'L') {
      if (!this.ancEver(o.x, w.p)) return NONE;
      // Moved out of what the copy replaced: the copy has lost it, the host has
      // it where it went.
      // A move into or out of what the copy replaced fails there, leaving the
      // element where it was: both of its ends go back.
      return w.mv ? [o.x, w.from, w.to] : [o.x];
    }
    if (o.t === 'L' && w.t === 'I') return this.ancEver(w.x, o.p) ? [w.x] : NONE;
    if (o.t !== 'L' || w.t !== 'L') return NONE;
    if (o.mv && w.mv && o.mv === w.mv) return [o.from, o.to, w.from, w.to];
    // Two moves where one lands inside what the other moves: in one order
    // that is a cycle the copy cannot apply.
    if (o.mv && w.mv && (this.ancEver(o.mv, w.to) || this.ancEver(w.mv, o.to))) return [o.from, o.to, w.from, w.to];
    // The copy carried it off inside something else, to a place that has gone.
    if (o.mv && w.mv && o.to != null && !this.has(o.to) && this.ancEver(o.mv, w.mv)) return [o.from, o.to, w.from, w.to];
    // The copy removed what something was moved out of.
    if (!o.inn && !o.mv && w.mv && !w.inn && this.ancEver(o.out, w.from)) return [w.to];
    // The copy removed where something was moved into: the move fails there.
    if (!o.inn && !o.mv && w.mv && w.inn && this.ancEver(o.out, w.to)) return [w.from, o.p];
    // A move on either side can fail on the copy, which leaves the element where
    // it came from: both ends of it go back.
    const both = () => [...(o.mv ? [o.from, o.to] : [o.p]), ...(w.mv ? [w.from, w.to] : [w.p])];
    // One placed something before the element the other took away (wherever
    // the element sits now: a fork may have wrapped it since).
    if (o.inn && !w.inn && o.at != null && w.out === o.at) return both();
    if (w.inn && !o.inn && w.at != null && o.out === w.at) return both();
    if (o.p == null || o.p !== w.p) return NONE;
    if (o.inn && w.inn) return w.anon ? both() : NONE;
    return NONE;
  }

  apply(op, i, raw) {
    const doc = this.doc;
    const kind = raw?.look ? 'look' : null;
    let change = null;
    let finish = null;
    switch (op.type) {
      case 'setText': {
        const node = this.node(op.id);
        if (node) {
          const inside = idsUnder(doc, node);
          if (inside.size) {
            throw new Error(
              `setText on "${op.id}" would replace ${inside.size} addressed element(s) with plain text, ` +
                `and undo cannot bring an element back from a sentence — use setInner, ` +
                `or remove them by name first`,
            );
          }
          change = { id: op.id, kind: 'text', before: textOf(doc, node), parent: addressedAbove(node) };
          if (this.innerBreaks(node, escapeText(op.text))) change.nl = true;
        }
        break;
      }
      case 'setInner': {
        const node = this.node(op.id);
        if (node) {
          const { ids, up } = treeOf(node, false);
          for (const id of ids) this.accountable.add(id);
          change = { id: op.id, kind: 'inner', before: node.loc && node.es >= 0 ? doc.read(node.te, node.es) : '', ids, up, parent: addressedAbove(node) };
          if (this.innerBreaks(node, op.html)) change.nl = true;
          ids.forEach((id, k) => this.lastParent.set(id, up[k] < 0 ? op.id : ids[up[k]]));
        }
        break;
      }
      case 'setAttr': {
        const node = this.node(op.id);
        if (node) {
          change = { id: op.id, kind: 'attr', name: op.name, before: attrOf(doc, node, String(op.name).toLowerCase()), parent: addressedAbove(node) };
        }
        break;
      }
      case 'remove': {
        const node = this.node(op.id);
        if (node) {
          const { ids, up } = treeOf(node, true);
          for (const id of ids) this.accountable.add(id);
          const parent = addressedAbove(node);
          change = { id: op.id, kind: 'remove', before: node.loc ? doc.read(node.s, node.e) : '', ids, up, parent, next: this.nextOf(node) };
          if (this.removalBreaks(node)) change.nl = true;
          this.lastParent.set(op.id, parent);
          ids.forEach((id, k) => {
            if (k > 0) this.lastParent.set(id, ids[up[k]]);
          });
        }
        break;
      }
      case 'insert': {
        const b = op.beforeId != null ? this.node(op.beforeId) : null;
        const holder = b ? b.p : this.node(op.parentId);
        if (holder) {
          const parent = holder.id ?? addressedAbove(holder);
          // A row put in a table sits in a <tbody> the parser made for it.
          const kidsOf = (n) => n.c.flatMap((c) => (c.id === null && !c.loc ? kidsOf(c) : [c]));
          const before = kidsOf(holder);
          const was = new Set(before.map((c) => c.id));
          const count = before.length;
          const text = String(op.html).trim();
          const anonText = !(text.startsWith('<') && text.endsWith('>'));
          const nl = !b && this.endInsertBreaks(holder);
          finish = () => {
            const h = op.beforeId != null ? this.node(op.beforeId)?.p : this.node(op.parentId);
            const kids = h ? kidsOf(h) : [];
            const added = kids.filter((c) => c.id !== null && !was.has(c.id)).map((c) => c.id);
            const anon = anonText || kids.length - count > added.length;
            for (const id of added) this.lastParent.set(id, parent);
            return { id: added[0] ?? null, kind: 'insert', parent, at: op.beforeId ?? null, added, ...(anon ? { anon: true } : {}), ...(nl ? { nl: true } : {}) };
          };
        }
        break;
      }
      case 'move': {
        const node = this.node(op.id);
        if (node) {
          const from = addressedAbove(node);
          const b = op.beforeId != null ? this.node(op.beforeId) : null;
          const holder = b ? b.p : this.node(op.parentId);
          const parent = holder ? holder.id ?? addressedAbove(holder) : op.parentId;
          change = { id: op.id, kind: 'move', parent, from, at: op.beforeId ?? null, next: this.nextOf(node) };
          if (this.removalBreaks(node)) change.nlOut = true;
          if (!b && holder && this.endInsertBreaks(holder)) change.nl = true;
          this.lastParent.set(op.id, parent);
        }
        break;
      }
      case 'assignId': {
        change = { id: op.id, kind: 'attr', name: ID, before: null };
        // Naming an element that has a name already changes nothing.
        finish = () => (this.has(op.id) ? { ...change, parent: this.parentOf(op.id) } : null);
        break;
      }
      default:
        break;
    }
    doc.step(op);
    this.memo.clear();
    this.everMemo.clear();
    if (finish) change = finish();
    const index = this.out.length;
    this.out.push(op);
    if (change) {
      if (kind) {
        // A look keeps no copy of what it replaced, except an attribute's old
        // value (short, and what tells a concurrent writer it was new).
        const { before, ...rest } = change;
        this.changes.push({ op: index, ...rest, ...(change.kind === 'attr' ? { before } : {}), kind: 'look', as: change.kind });
      } else this.changes.push({ op: index, ...change });
    }
    return undefined;
  }
}

export function rebaseBatch(doc, ops, options = {}) {
  if (!doc || typeof doc.begin !== 'function') throw new TypeError('rebaseBatch expects a document from openDocument');
  if (!Array.isArray(ops)) throw new TypeError('expected an array of ops');
  checkShapes(ops);
  return new Rebase(doc, options).run(ops);
}

export function applyBatch(doc, ops, { client, by, batch } = {}) {
  const r = rebaseBatch(doc, ops, { client, by, batch, concurrent: [] });
  return { source: r.source, ops: r.ops, record: r.record, own: r.own };
}

// What the host sends the sender for `fixIds`: each element's outerHTML now.
export function fixesFor(doc, fixIds) {
  const out = [];
  for (const id of fixIds ?? []) {
    const html = doc.outerOf(id);
    if (html != null) out.push({ id, html });
  }
  return out;
}

// An element's text as setText would compare it (its textContent), or null.
// The page keeps the same thing per element as the base of its own merges.
export function textOfElement(doc, id) {
  const node = doc.node(id);
  return node ? textOf(doc, node) : null;
}

// The same reading of one element for anything else that decides an edit against
// an open document (server/changes.js): an attribute as it would be compared, the
// nearest addressed element around it, and the element after it.
export function attrOfElement(doc, id, name) {
  const node = doc.node(id);
  return node ? attrOf(doc, node, String(name).toLowerCase()) : null;
}
export function placeOfElement(doc, id) {
  const node = doc.node(id);
  if (!node) return null;
  const kids = node.p?.c ?? [];
  const next = kids.slice(kids.indexOf(node) + 1).find((n) => n.id !== null);
  return { parent: addressedAbove(node), next: next?.id ?? null };
}
