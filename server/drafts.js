// Somebody's own version of a document, and the parts of it somebody is holding.
//
// Edits land live, for everyone, and that is how most work together goes. Two
// things sit over it, and both come down to one: a second copy of the document.
//
//   A version of your own  Somebody keeps their changes to themselves for a while.
//   A held part            Somebody has said "I am working on this". Anybody
//                          else's changes to it become a version of theirs, which
//                          is offered back when they stop.
//
// The copy is a document like any other, `name~id`: it is served, edited,
// listened to, listed and taken back by the same routes and the same code, and
// two of one person's devices are in it together. What makes it a version of the
// first one is that the two are kept in step:
//
//   in    Everything that lands on the document is done in the copy as well,
//         rebased over what the copy has that the document does not, by the rules
//         in both.js. Where the two mean different things by one fact the copy
//         keeps its own, and says beside it what everyone else has.
//   out   A change made in the copy goes on to the document at once when it is
//         outside every held part, and otherwise when the copy is shared, taken
//         in, or taken in piece by piece. It lands as the batch it was, made on
//         the version of the document its writer had in front of them. So merging
//         is the rebase every late edit already goes through, and nothing else.
//
// The order is the document's. `of` on a line of the copy's ledger is the version
// of the document it stands for, and `aside` the ops of it the copy does not
// show; a line without `of` was made in the copy. From those two alone comes what
// the writer of any change had and had not seen.
//
// Nothing here is a lock. A held part says whose changes come first.

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { BOTH, readBoth, rebaseBoth, writeBoth, signature } from './both.js';
import { describeChanges } from './changes.js';
import { escapeAttr, openDocument } from './engine.js';
import { missedIn, ownIn, shaOf, squash } from './ledger.js';
import * as here from './paths.js';
import { mergeAttr } from './pieces.js';
import { addressedAbove, attrOf, idsInHtml } from './sync.js';

const ID = 'data-marble-id';
const PART = 'data-marble-part';
export const EVERYONE = 'everyone'; // the document, as a writer in somebody's copy
const CLOSED = 50;

const newId = () => crypto.randomBytes(6).toString('hex').slice(0, 10);
const factOf = (c) => ({ text: `words ${c.id}`, inner: `inside ${c.id}`, move: `place ${c.id}`, remove: `gone ${c.id}`, attr: `${String(c.name).toLowerCase()} ${c.id}` })[c.kind] ?? null;
const lowerName = (op) => String(op.name ?? '').toLowerCase();

// `files` says where a host keeps things, for one whose documents are not laid out
// as this package's own are: { appPath(key), logDir(), documentOf(key), noteName(name) }.
export function createDrafts({ ledger, take, write, checkpoint, heard, changed, files = {} }) {
  const { appPath, documentOf, logDir, noteName } = { ...here, noteName: (name) => name, ...files };
  const docs = new Map(); // name → { areas, drafts, closed }
  const fileOf = (name) => path.join(logDir(), `${noteName(name)}.together.json`);

  async function of(name) {
    if (!docs.has(name)) {
      const kept = await fsp.readFile(fileOf(name), 'utf8').then(JSON.parse).catch(() => null);
      docs.set(name, { areas: kept?.areas ?? [], drafts: kept?.drafts ?? [], closed: kept?.closed ?? [] });
      await holdLedgers(name);
    }
    return docs.get(name);
  }
  async function keep(name) {
    const s = docs.get(name), file = fileOf(name);
    await holdLedgers(name);
    if (!s.areas.length && !s.drafts.length && !s.closed.length) return fsp.rm(file, { force: true });
    await fsp.mkdir(logDir(), { recursive: true });
    await fsp.writeFile(`${file}.tmp`, JSON.stringify(s));
    return fsp.rename(`${file}.tmp`, file);
  }
  const holdLedgers = async (name) => {
    const s = docs.get(name);
    ledger.hold(name, s.drafts.length ? Math.min(...s.drafts.map((d) => d.start)) : null);
    for (const d of s.drafts) ledger.hold(d.key, -1);
  };

  // -------------------------------------------------------------- reading one

  const draftOf = async (key) => (await of(documentOf(key))).drafts.find((d) => d.key === key) ?? null;
  const mineOf = async (name, me) => (await of(name)).drafts.find((d) => d.me === me) ?? null;
  const isIn = (e) => Boolean(e.of);
  const madeHere = (d) => (e) => !e.of && e.ops?.length && e.v > d.start;

  // The ops of a line of the copy that the document does not have.
  const left = (d, e) => {
    const done = d.done[e.v];
    return done === true ? [] : e.ops.map((_, i) => i).filter((i) => !done?.includes(i));
  };
  // The version of the document a writer in the copy had at `v`, and what of it
  // the copy was not showing them: what it kept aside, unless something later
  // about the same fact has been shown, or they have settled it.
  function seenAt(d, entries, v) {
    let base = d.start;
    const unseen = new Map(); // fact → [version, op]
    for (const e of entries) {
      if (e.v >= v) break;
      for (const c of e.record?.changes ?? []) if (!isIn(e) && c.kind === 'attr' && lowerName(c) === BOTH) for (const x of settledBy(c.before, e.ops[c.op]?.value)) if (x.of !== 'gone') unseen.delete(`${x.of} ${c.id}`);
      if (!isIn(e)) continue;
      base = Math.max(base, e.of);
      for (const f of e.shown ?? []) unseen.delete(f);
      for (const [f, i] of e.aside ?? []) unseen.set(f, [e.of, i]);
    }
    const out = {};
    for (const [of_, i] of unseen.values()) (out[of_] ??= []).push(i);
    return { base, unseen: Object.keys(out).length ? out : null };
  }
  const settledBy = (before, after) => { const now = readBoth(after); return readBoth(before).filter((x) => x.client === EVERYONE && !now.some((n) => n.client === EVERYONE && n.of === x.of)); };

  // Facts their writer has since chosen an answer for, and when. What they had
  // said about it before that is no answer any more, and does not go out.
  function settledIn(d, entries) {
    const out = new Map();
    for (const e of entries) if (madeHere(d)(e)) for (const c of e.record?.changes ?? []) if (c.kind === 'attr' && lowerName(c) === BOTH) for (const x of settledBy(c.before, e.ops[c.op]?.value)) if (x.of !== 'gone') out.set(`${x.of} ${c.id}`, e.v);
    return out;
  }

  // ------------------------------------------------------------- held parts

  // The part of somebody else's that this change is to, or null.
  function heldBy(doc, areas, c) {
    if (c.kind === 'look') return null;
    const under = new Set([...(c.ids ?? []), ...(c.added ?? [])]);
    const reach = (id) => {
      for (let n = id == null ? null : doc.node(id); n; n = n.p) if (n.id !== null) { const a = areas.find((x) => x.ids.includes(n.id)); if (a) return a; }
      return null;
    };
    // Its own words and values are its own; what replaces or takes away an
    // element takes everything in it.
    const whole = ['inner', 'text', 'remove', 'move'].includes(c.kind) ? areas.find((a) => a.ids.some((id) => id === c.id || under.has(id))) : null;
    return whole ?? reach(c.id) ?? (c.kind === 'attr' ? null : reach(c.parent) ?? reach(c.from) ?? (c.kind === 'insert' ? reach(c.at) && reach(c.parent) : null));
  }
  const othersAreas = (s, me) => s.areas.filter((a) => a.me !== me);

  // Which part somebody else holds a batch would change, and what it comes to.
  async function held(name, source, ops, ask) {
    const areas = othersAreas(await of(name), ask.me);
    if (!areas.length) return null;
    const doc = openDocument(source);
    const next = rebaseBoth(doc, ops, ask);
    const before = openDocument(source);
    const area = next.record.changes.map((c) => heldBy(doc, areas, c) ?? heldBy(before, areas, c)).find(Boolean);
    return area ? { area, ops: next.ops, dropped: next.dropped } : null;
  }

  // A batch on its way to the document. When it is to a part somebody else holds
  // it goes into a version of its writer's own, and this says which. `past` is
  // what the sender had not seen, asked for again once there is a copy: naming
  // everything for it is a change to the document too.
  async function divert(name, ops, ask, past) {
    const first = await held(name, (await take(name)).source, ops, { ...ask, ...(await past()) });
    if (!first) return null;
    const d = await mineOf(name, ask.me) ?? await open(name, { me: ask.me, who: ask.who, by: ask.kind ?? ask.by, kind: 'area' });
    const now = await held(name, (await take(name)).source, ops, { ...ask, ...(await past()) }) ?? first;
    const { next, entry } = await edit(d, now.ops, { note: null, change: null, back: null, unseen: null, ...ask, base: null }, { now: true });
    return { d, entry, area: now.area, ops: now.ops, dropped: [...now.dropped, ...next.dropped] };
  }

  // ------------------------------------------------------- opening and closing

  async function open(name, { me, who = null, by = 'person', kind }) {
    const s = await of(name);
    const had = s.drafts.find((d) => d.me === me);
    if (had) { if (kind === 'mine') { had.kind = 'mine'; had.offered = null; } await keep(name); changed(name); return had; }
    const at = await take(name);
    if (at.source === null) throw new Error(`there is no document "${name}"`);
    const { source, v } = await nameAll(name, at);
    const id = newId(), key = `${name}~${id}`;
    await fsp.mkdir(path.dirname(appPath(key)), { recursive: true });
    await write(key, source);
    await ledger.begin(key, source, v);
    const d = { id, key, me, who, by, kind, start: v, done: {}, offered: null, left: null, t: Date.now(), touched: Date.now() };
    s.drafts.push(d);
    await keep(name);
    changed(name);
    return d;
  }

  // Two copies agree on what a thing is by its name, so everything has one before
  // there are two.
  async function nameAll(name, { source, v }) {
    const doc = openDocument(source), ops = [];
    (function walk(n, at) {
      n.c.filter((k) => !k.tr).forEach((k, i) => {
        const here = [...at, i];
        if (k.id === null && k.loc && k.html && !k.ei) ops.push({ type: 'assignId', path: here, id: newId() });
        if (k.html) walk(k, here);
      });
    })(doc.index().root, []);
    if (!ops.length) return { source, v };
    const next = rebaseBoth(doc, ops, { client: null, by: 'page' });
    const entry = await ledger.landed(name, { by: 'page', source: next.source, ops: next.ops, record: next.record }, () => write(name, next.source, source));
    heard(name, entry);
    return { source: next.source, v: entry.v };
  }

  async function close(name, d, how) {
    const s = await of(name);
    s.drafts = s.drafts.filter((x) => x !== d);
    s.closed = [...s.closed, { id: d.id, key: d.key, v: (await ledger.of(name)).v, how, t: Date.now() }].slice(-CLOSED);
    await keep(name);
    await ledger.drop(d.key);
    await fsp.rm(appPath(d.key), { force: true });
    await fsp.rm(path.join(logDir(), 'history', noteName(d.key)), { recursive: true, force: true });
    for (const end of ['history', 'ops']) await fsp.rm(path.join(logDir(), `${noteName(d.key)}.${end}.jsonl`), { force: true });
    changed(name);
  }

  // ------------------------------------------------------------------ inwards

  // The copy, with everything the document has had since done in it too.
  async function catchUp(d) {
    const name = documentOf(d.key), main = await ledger.of(name), copy = await ledger.of(d.key);
    let seen = d.start;
    for (const e of copy.entries) if (e.of > seen) seen = e.of;
    for (const e of main.entries) {
      if (e.v <= seen || e.draft === d.id || d.stale) continue;
      if (!e.ops) { d.stale = true; await keep(name); break; } // read whole: it cannot be said in the copy
      if (!e.ops.length) continue;
      const { source } = await take(d.key);
      const doc = openDocument(source);
      const mine = copy.entries.filter(madeHere(d)).map((x) => ({ ...x, record: { ...x.record, changes: x.record.changes.filter((c) => left(d, x).includes(c.op)) } })).filter((x) => x.record.changes.length);
      const next = rebaseBoth(doc, e.ops, { client: EVERYONE, by: e.by, who: e.who ?? null, batch: `everyone-${e.v}`, quiet: true, concurrent: mine.map((x) => ({ ...x.record, v: x.v, who: x.who ?? null })), own: ownIn(copy, -1, isIn) });
      const out = new Set([...next.sides.map((x) => x.op), ...next.dropped.filter((x) => x.reason !== 'missing').map((x) => x.index)]);
      const facts = (e.record?.changes ?? []).filter((c) => c.kind !== 'look').map((c) => [factOf(c), c.op]).filter(([f]) => f);
      const entry = await ledger.landed(d.key, {
        client: e.client, by: e.by, who: e.who ?? null, me: e.me ?? null, note: e.note ?? null, change: e.change ?? null, back: null,
        source: next.source, ops: next.ops, record: next.record, own: next.own, of: e.v,
        aside: facts.filter(([, i]) => out.has(i)), shown: facts.filter(([, i]) => !out.has(i)).map(([f]) => f),
      }, next.source !== source && (() => write(d.key, next.source, source)));
      heard(d.key, entry);
    }
  }
  async function catchUpAll(name) { for (const d of [...(await of(name)).drafts]) await catchUp(d); }

  // ----------------------------------------------------------------- outwards

  // Lands lines of the copy on the document, or works out what that would come to.
  // `picks` is [{ e, ops: [their numbers] }], oldest first.
  async function land(d, picks, { dry = false, change = null, by = null } = {}) {
    const name = documentOf(d.key), copy = await ledger.of(d.key);
    let { source } = await take(name);
    const start = source, real = await ledger.of(name);
    const main = dry ? { v: real.v, entries: [...real.entries] } : real;
    const out = { ops: [], sides: [], dropped: [], landed: [], stayed: [] };
    const lane = (x) => x.draft === d.id;
    let kept = false;
    const settled = settledIn(d, copy.entries);
    const stale = (e, i) => e.record.changes.some((c) => c.op === i && settled.get(factOf(c)) > e.v);
    for (const { e, ops: all } of picks) {
      const want = all.filter((i) => !stale(e, i));
      if (!dry && want.length < all.length) markDone(d, e, all.filter((i) => stale(e, i)));
      const said = seenAt(d, copy.entries, e.v);
      const from = openDocument((await take(d.key)).source);
      const doc = openDocument(source);
      const own = ownIn(main, said.base, lane), all_ = ownIn(main, -1, lane);
      const there = namesOutside(copy, all_.names);
      const { ops, took, from: num } = outOps(e, want, from, doc, (id) => id in all_.aside || id in all_.names || everHad(main).has(id), there);
      for (const i of want) if (!took.includes(i)) out.stayed.push([e.v, i]);
      if (!ops.length) { if (!dry && took.length) markDone(d, e, took); continue; }
      const unseen = goneSince(main, doc, ops, said);
      const batch = `${d.id}.${e.v}.${shaOf(JSON.stringify(took)).slice(0, 8)}`;
      const next = rebaseBoth(doc, ops, {
        client: e.client ?? `draft-${d.id}`, by: e.by, who: e.who ?? d.who, batch, waits: true,
        concurrent: missedIn(main, said.base, (x) => !lane(x), unseen), own: { ...own, names: {}, aside: all_.aside },
      });
      const fields = { batch, client: e.client ?? `draft-${d.id}`, by: e.by, who: e.who ?? d.who ?? null, me: e.me ?? d.me, note: e.note ?? null, change: change ?? e.change ?? null, back: e.back ?? null, draft: d.id, ops: next.ops, record: next.record, own: next.own };
      // Something it is about never got there. It stays, and is not forgotten.
      for (const x of next.dropped) if (x.reason === 'missing') { out.stayed.push([e.v, num[x.index]]); took.splice(took.indexOf(num[x.index]), 1); }
      if (dry) { main.v += 1; main.entries.push({ ...fields, v: main.v, t: Date.now() }); }
      else {
        if (!kept && next.source !== source) { await checkpoint(name, source, by ?? e.by); kept = true; }
        const was = source;
        const entry = await ledger.landed(name, { ...fields, source: next.source }, next.source !== was && (() => write(name, next.source, was)));
        heard(name, entry);
        out.landed.push(entry);
        markDone(d, e, took);
      }
      source = next.source;
      out.ops.push(...next.ops);
      out.sides.push(...next.sides);
      out.dropped.push(...next.dropped);
    }
    if (!dry) { await keep(name); for (const other of (await of(name)).drafts) if (other !== d) await catchUp(other); }
    return { ...out, source, before: start };
  }
  // An op as the document would say it. Something of everyone's whose name was
  // taken in the copy has another one here, and something of the copy's whose
  // name was taken in the document has another one there.
  function namesOutside(copy, there = {}) {
    const to = new Map([...Object.entries(there), ...copy.entries.filter(isIn).flatMap((e) => Object.entries(e.own?.names ?? {}).map(([out, here]) => [here, out]))]);
    const name = (id) => to.get(id) ?? id;
    if (!to.size) return Object.assign((op) => op, { idOf: name });
    const html = (h) => h.replace(/data-marble-id="([^"]+)"/g, (m, id) => (to.has(id) ? `data-marble-id="${to.get(id)}"` : m));
    return Object.assign((op) => ({ ...op, ...(op.id != null ? { id: name(op.id) } : {}), ...(op.parentId != null ? { parentId: name(op.parentId) } : {}), ...(op.beforeId != null ? { beforeId: name(op.beforeId) } : {}), ...(op.html ? { html: html(op.html) } : {}) }), { idOf: name });
  }

  // Every name the document has had, as far back as is kept.
  const had = new WeakMap();
  function everHad(main) {
    let h = had.get(main);
    if (!h) had.set(main, h = { ids: new Set(), upTo: -1 });
    for (const x of main.entries) {
      if (x.v <= h.upTo) continue;
      for (const c of x.record?.changes ?? []) for (const id of [...(c.ids ?? []), ...(c.added ?? [])]) h.ids.add(id);
      for (const o of x.ops ?? []) if (o.html) for (const id of idsInHtml(o.html)) h.ids.add(id);
      h.upTo = x.v;
    }
    return h.ids;
  }

  // Something the document has lost and the copy went on with (its writer had
  // moved it out of what was taken away, say): that it went is news to them.
  function goneSince(main, doc, ops, { base, unseen }) {
    const out = structuredClone(unseen ?? {}), made = new Set(ops.flatMap((o) => [...idsInHtml(o.html ?? ''), ...(o.type === 'assignId' ? [o.id] : [])]));
    for (const id of new Set(ops.flatMap((o) => [o.id, o.parentId]))) {
      if (id == null || doc.has(id) || made.has(id)) continue;
      const e = main.entries.findLast((x) => x.record?.changes.some((c) => (c.kind === 'remove' || c.kind === 'inner') && c.ids?.includes(id)));
      if (!e || e.v > base) continue;
      out[e.v] = [...new Set([...(out[e.v] ?? []), ...e.record.changes.filter((c) => c.ids?.includes(id)).map((c) => c.op)])];
    }
    return Object.keys(out).length ? out : null;
  }
  function markDone(d, e, took) {
    for (let v = e.from ?? e.v; v <= e.v; v += 1) {
      if (v !== e.v) { d.done[v] = true; continue; }
      const all = new Set([...(d.done[v] === true ? [] : d.done[v] ?? []), ...took]);
      d.done[v] = e.ops.every((_, i) => all.has(i)) || d.done[v] === true ? true : [...all];
    }
  }

  // Ops of the copy, as the document is told them: names given by a place in the
  // copy are given by the same place in the document, and what is only true in the
  // copy (what everyone else has) stays there. An op about something the document
  // does not have stays as well.
  function outOps({ ops: said, record }, want, from, doc, knew, there) {
    const ops = [], took = [], num = []; // num: which of its ops each is
    const made = new Set();
    const has = (id) => id == null || doc.has(id) || made.has(id);
    // What the document knew once is for the rebase to settle (it may be
    // brought back). What it never knew has not come over yet.
    const known = (id) => has(id) || knew(id);
    for (const i of want) {
      const op = there(said[i]);
      if (op.type === 'assignId') {
        const at = doc.has(op.id) ? null : samePlace(from, doc, said[i].id, there);
        if (at === undefined) continue;
        if (at) ops.push({ ...op, path: at });
        made.add(op.id);
      } else if (op.type === 'setAttr' && lowerName(op) === BOTH) {
        const c = record.changes.find((x) => x.op === i);
        const ours = (s) => writeBoth(readBoth(s).filter((x) => x.client !== EVERYONE));
        if (!doc.has(op.id)) { took.push(i); continue; }
        const cur = readAttr(doc, op.id, BOTH);
        const to = mergeAttr(BOTH, ours(c?.before), ours(op.value), cur);
        if ((to ?? null) !== (cur ?? null)) ops.push({ ...op, value: to });
      } else {
        const id = op.type === 'insert' ? op.parentId : op.id;
        if (!known(id) || (op.type === 'move' && !known(op.parentId))) continue;
        const beforeId = op.beforeId != null && !has(op.beforeId) ? nextOver(from, doc, said[i].beforeId, there) : op.beforeId;
        ops.push({ ...op, ...(op.beforeId != null ? { beforeId } : {}), ...(op.html ? { html: withoutEveryone(op.html) } : {}) });
        for (const n of idsInHtml(op.html ?? '')) made.add(n);
      }
      took.push(i);
      if (ops.length > num.length) num.push(i);
    }
    return { ops, took, from: num };
  }

  // -------------------------------------------------------------- what is in it

  // What is in a copy and not in the document, in pieces somebody could take one
  // by one: a row with its price and its words, a card, an element put in with
  // everything in it.
  async function pieces(d) {
    const copy = await ledger.of(d.key);
    const { source } = await take(d.key);
    const doc = openDocument(source), was = openDocument((await take(documentOf(d.key))).source);
    const parent = new Map();
    const find = (x) => { while (parent.has(x)) x = parent.get(x); return x; };
    const join = (a, b) => { a = find(a); b = find(b); if (a !== b) parent.set(b, a); };
    const put = new Set();
    const lines = squash(copy.entries.filter(madeHere(d)).map((e) => ({ ...e, t: 0 }))).filter((e) => left(d, e).length);
    for (const e of lines) for (const c of e.record.changes) if (c.kind === 'insert' && left(d, e).includes(c.op)) for (const id of c.added ?? []) put.add(id);
    // The row it is in: what the page says is one thing, short of the held part.
    const s = docs.get(documentOf(d.key)), roots = new Set(s.areas.flatMap((a) => a.ids));
    const rowOf = (id) => {
      const at = doc.has(id) ? doc : was;
      let row = id;
      for (let n = at.node(id); n; n = n.p) {
        if (n.id === null) continue;
        if (put.has(n.id)) row = n.id;
        else if (roots.has(n.id)) { if (n.id === id) row = id; break; }
        else if (n.tag === 'li' || n.tag === 'tr' || (/^(article|section|div|p)$/.test(n.tag) && at.outerOf(n.id).slice(0, 400).split('>')[0].includes(PART))) { row = n.id; break; }
      }
      return row;
    };
    const all = new Map(); // root → { es: Map(v → [ops]) }
    const at = new Map();
    for (const e of lines) for (const i of left(d, e)) {
      const op = e.ops[i], c = e.record.changes.find((x) => x.op === i);
      if (c?.kind === 'look') continue;
      const id = op.type === 'insert' ? c?.added?.[0] ?? op.parentId : op.id;
      const root = find(rowOf(id));
      if (op.type === 'insert') for (const n of c?.added ?? []) join(root, n);
      if (op.type === 'insert' && put.has(rowOf(op.parentId))) join(rowOf(op.parentId), root);
      if (op.type === 'move' && put.has(rowOf(op.parentId))) join(rowOf(op.parentId), root);
      at.set(`${e.v} ${i}`, root);
    }
    for (const e of lines) for (const i of left(d, e)) {
      const root = at.get(`${e.v} ${i}`);
      if (root === undefined) continue;
      const k = find(root);
      if (!all.has(k)) all.set(k, new Map());
      const es = all.get(k);
      if (!es.has(e)) es.set(e, []);
      es.get(e).push(i);
    }
    return [...all].map(([id, es]) => {
      const picks = [...es].map(([e, ops]) => ({ e, ops }));
      const what = describeChanges(picks.map(({ e, ops }) => ({ ...e, record: { ...e.record, changes: e.record.changes.filter((c) => ops.includes(c.op) && !(c.kind === 'attr' && lowerName(c) === BOTH)) } })), source);
      return { id, what, picks };
    }).filter((p) => p.what.length);
  }

  // All of it, or the pieces named, as `land` wants them.
  async function picksOf(d, only = null) {
    const copy = await ledger.of(d.key);
    if (!only) return squash(copy.entries.filter((e) => e.v > d.start && (madeHere(d)(e) || e.of)).map((e) => ({ ...e, t: 0 }))).filter(madeHere(d)).map((e) => ({ e, ops: left(d, e) })).filter((p) => p.ops.length);
    const by = new Map();
    for (const p of await pieces(d)) if (only.includes(p.id)) for (const { e, ops } of p.picks) by.set(e.v, { e, ops: [...(by.get(e.v)?.ops ?? []), ...ops].sort((a, b) => a - b) });
    return [...by.values()].sort((a, b) => a.e.v - b.e.v);
  }

  // -------------------------------------------------------------- somebody edits

  // A batch made in a copy, or on its way into one. `now`: it was made on the
  // document as it is, so only what its own writer has not made is news to it.
  async function edit(d, ops, ask, { now = false } = {}) {
    await catchUp(d);
    const name = documentOf(d.key), copy = await ledger.of(d.key);
    const { source } = await take(d.key);
    const doc = openDocument(source);
    const other = (e) => Boolean(e.of) || (ask.client ? e.client !== ask.client : e.me !== ask.me);
    const past = now
      ? { concurrent: copy.entries.filter((e) => !e.of && e.record && e.v > d.start).map((e) => ({ ...e.record, client: null, v: e.v, who: e.who ?? null, changes: e.me === ask.me ? e.record.changes.filter((c) => c.kind === 'remove' || c.kind === 'inner') : e.record.changes })).filter((x) => x.changes.length), own: { names: {}, texts: {} } }
      : { concurrent: ask.base === null ? [] : missedIn(copy, ask.base, other, ask.unseen), own: ask.base === null ? null : ownIn(copy, ask.base, (e) => !other(e)) };
    if (now) ops = nearest(ops, doc, openDocument((await take(name)).source), ask);
    const next = rebaseBoth(doc, ops, { ...ask, ...past });
    const moved = next.source !== source;
    const entry = await ledger.landed(d.key, { batch: ask.batch, client: ask.client, by: ask.by, who: ask.who, me: ask.me, source: next.source, ops: next.ops, record: next.record, own: next.own, note: ask.note, change: ask.change, back: ask.back }, moved && (() => write(d.key, next.source, source)));
    heard(d.key, entry);
    if (moved) { d.touched = Date.now(); d.left = null; }
    if (d.kind === 'area') await passOn(d, entry, source);
    await keep(name);
    if (moved) changed(name, true);
    return { next, doc, entry };
  }

  // Words for something the document has and the copy does not: by what is nearest.
  const nearest = (ops, doc, main, ask) => ops.map((op) => {
    const x = op.type === 'insert' ? op.parentId : op.id, words = op.type === 'setText' ? op.text : op.html;
    if (x == null || doc.has(x) || !main.has(x) || !words?.trim()) return op;
    let n = main.node(x);
    while (n && !(n.id !== null && doc.has(n.id))) n = n.p;
    if (!n) return op;
    const left_ = { of: 'left', at: x, v: words, ...(op.type === 'setText' ? { text: true } : {}), ...signature(ask) };
    return { type: 'setAttr', id: n.id, name: BOTH, value: writeBoth([...readBoth(readAttr(doc, n.id, BOTH)).filter((e) => !(e.of === 'left' && e.at === x && e.client === left_.client)), left_]) };
  });

  // What is outside every held part goes on to everyone at once.
  async function passOn(d, entry, before) {
    const areas = othersAreas(await of(documentOf(d.key)), d.me);
    const doc = openDocument((await take(d.key)).source), old = openDocument(before);
    const ops = entry.ops.map((_, i) => i).filter((i) => {
      const cs = entry.record.changes.filter((c) => c.op === i);
      if (cs.some((c) => heldBy(doc, areas, c) || heldBy(old, areas, c))) return false;
      return true; // `land` keeps back what the document has nowhere for
    });
    if (ops.length) await land(d, [{ e: entry, ops }]);
  }

  // ------------------------------------------------------------- what a page asks

  async function hold(name, { me, who = null, by = 'person', client = null, ids, label = null }) {
    const s = await of(name);
    const doc = openDocument((await take(name)).source);
    const wanted = [...new Set(ids)].filter((id) => doc.has(id));
    const inside = (a, b) => { for (let n = doc.node(a); n; n = n.p) if (n.id === b) return true; return false; };
    // Whoever was there first holds it: a part that meets one of theirs is not
    // given out twice.
    const taken = wanted.filter((id) => s.areas.some((a) => a.me !== me && a.ids.some((x) => doc.has(x) && (inside(id, x) || inside(x, id)))));
    const free = wanted.filter((id) => !taken.includes(id) && !wanted.some((x) => x !== id && inside(id, x)));
    const mine = s.areas.find((a) => a.me === me);
    let area = mine ?? null;
    if (free.length) {
      if (mine) { mine.ids = free; mine.label = label ?? mine.label; mine.t = Date.now(); }
      else s.areas.push(area = { id: newId(), me, who, by, client, ids: free, label, since: Date.now(), t: Date.now() });
    }
    await keep(name);
    changed(name);
    return { area, taken: taken.length ? s.areas.filter((a) => a.me !== me && a.ids.some((x) => taken.some((id) => doc.has(x) && (inside(id, x) || inside(x, id))))).map((a) => a.id) : [] };
  }

  // Finished with a part. What was offered for it lands; what somebody is still
  // at goes on being theirs until they stop.
  async function release(name, id) {
    const s = await of(name);
    s.areas = s.areas.filter((a) => a.id !== id);
    await keep(name);
    for (const d of [...s.drafts]) if (d.kind === 'area') { if (d.offered) await share(d); else await loosen(d); }
    changed(name);
  }
  // Pieces of a copy that nobody holds any more.
  async function loosen(d) {
    if (othersAreas(await of(documentOf(d.key)), d.me).length) return;
    d.loose = true;
    await keep(documentOf(d.key));
  }

  async function offer(d) {
    const name = documentOf(d.key);
    if (!(await picksOf(d)).length) { await close(name, d, 'empty'); return { closed: true }; }
    if (!othersAreas(await of(name), d.me).length) return share(d);
    d.offered = Date.now();
    d.left = null;
    d.kept = false;
    await keep(name);
    changed(name);
    return { offered: true };
  }
  async function withdraw(d) { d.offered = null; d.kept = true; await keep(documentOf(d.key)); changed(documentOf(d.key)); return {}; }
  async function leave(d) { d.offered = null; d.left = Date.now(); await keep(documentOf(d.key)); changed(documentOf(d.key)); return {}; }

  // Everything in a copy goes to the document. What it changes in a part somebody
  // else holds is offered to them instead.
  async function share(d) {
    await catchUp(d);
    const name = documentOf(d.key), s = await of(name);
    const areas = othersAreas(s, d.me);
    const all = await picksOf(d);
    let picks = all;
    if (areas.length) {
      const doc = openDocument((await take(d.key)).source), main = openDocument((await take(name)).source);
      const held_ = new Set();
      for (const p of await pieces(d)) if (p.picks.some(({ e, ops }) => e.record.changes.some((c) => ops.includes(c.op) && (heldBy(doc, areas, c) || heldBy(main, areas, c))))) for (const { e, ops } of p.picks) for (const i of ops) held_.add(`${e.v} ${i}`);
      picks = all.map(({ e, ops }) => ({ e, ops: ops.filter((i) => !held_.has(`${e.v} ${i}`)) })).filter((p) => p.ops.length);
    }
    const did = await land(d, picks, { change: d.id });
    if (!areas.length && did.stayed.length) await leaveBehind(d, did.stayed);
    if (!areas.length || !(await picksOf(d)).length) { await close(name, d, 'landed'); return { landed: did.landed.length, sides: did.sides }; }
    d.kind = 'area';
    d.offered = Date.now();
    await keep(name);
    changed(name);
    return { landed: did.landed.length, sides: did.sides, offered: true };
  }

  // The last of a copy, where the document has nowhere for some of it: what it
  // says is kept by the nearest thing that is there.
  async function leaveBehind(d, stayed) {
    const name = documentOf(d.key), copy = await ledger.of(d.key);
    const from = openDocument((await take(d.key)).source), { source } = await take(name), doc = openDocument(source);
    const { idOf } = namesOutside(copy);
    const near = new Map();
    for (const [v, i] of stayed) {
      const op = copy.entries.find((e) => e.v === v)?.ops[i], id = op?.type === 'insert' ? op.parentId : op?.id;
      let n = id == null ? null : from.node(id), top = null;
      for (; n && !(n.id !== null && doc.has(idOf(n.id))); n = n.p) if (n.id !== null) top = n;
      if (n && top && /[^\s]/.test(from.outerOf(top.id).replace(/<[^>]*>/g, ''))) near.set(top.id, idOf(n.id));
    }
    if (!near.size) return;
    const ops = [...near].map(([top, at]) => ({ type: 'setAttr', id: at, name: BOTH, value: writeBoth([...readBoth(readAttr(doc, at, BOTH)), { of: 'left', at: top, v: withoutEveryone(from.outerOf(top)), ...signature({ ...d, client: `draft-${d.id}` }) }]) }));
    const next = rebaseBoth(doc, ops, { client: `draft-${d.id}`, by: d.by, who: d.who });
    const entry = await ledger.landed(name, { batch: `${d.id}.left`, client: `draft-${d.id}`, by: d.by, who: d.who, me: d.me, draft: d.id, change: d.id, source: next.source, ops: next.ops, record: next.record, own: next.own }, () => write(name, next.source, source));
    heard(name, entry);
    for (const other of (await of(name)).drafts) if (other !== d) await catchUp(other);
  }

  // Somebody takes in all of what was offered, or some of it.
  async function takeIn(d, only = null) {
    await catchUp(d);
    const name = documentOf(d.key);
    const did = await land(d, await picksOf(d, only), { change: d.id });
    if (only === null && did.stayed.length) await leaveBehind(d, did.stayed);
    if (only === null || !(await picksOf(d)).length) await close(name, d, 'landed');
    else { await keep(name); changed(name); }
    return { landed: did.landed.length, sides: did.sides };
  }

  // What taking it in would come to, for a page that wants to show it first.
  async function plan(d, only = null) {
    await catchUp(d);
    const { ops, sides, dropped } = await land(d, await picksOf(d, only), { dry: true });
    return { ops, sides, dropped, v: (await ledger.of(documentOf(d.key))).v };
  }

  // What everyone may know: whose, where, and how much. Not what is in it.
  async function state(name) {
    const s = await of(name);
    const drafts = [];
    for (const d of s.drafts) drafts.push({ id: d.id, key: d.key, me: d.me, who: d.who, by: d.by, kind: d.kind, loose: Boolean(d.loose), offered: d.offered, left: d.left, kept: Boolean(d.kept), t: d.touched, n: (await pieces(d)).length });
    return { areas: s.areas.map(({ id, me, who, by, ids, label, since }) => ({ id, me, who, by, ids, label, since })), drafts };
  }

  return { of, names: () => docs.keys(), draftOf, mineOf, divert, touches: async (name, source, ops) => Boolean(await held(name, source, ops, { me: 'by:outside', client: null, by: 'agent', concurrent: [] })), open, close, edit, catchUp, catchUpAll, hold, release, offer, withdraw, leave, share, takeIn, plan, pieces, state, areaOf: async (name, id) => (await of(name)).areas.find((a) => a.id === id) ?? null, // What its writer's later edits are measured against, once a copy has landed.
    after: async (was) => { const main = await ledger.of(documentOf(was.key)); const { names, aside } = ownIn(main, -1, (x) => x.draft === was.id); return { names, aside, texts: {} }; },
    closedAs: async (key) => (await of(documentOf(key))).closed.find((c) => c.key === key) ?? null };
}

// Markup leaving a copy, without what is only true in it.
function withoutEveryone(html) {
  if (!html.includes(EVERYONE)) return html;
  return html.replace(/\sdata-marble-both="([^"]*)"/g, (m, v) => {
    const list = readBoth(v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')).filter((x) => x.client !== EVERYONE);
    return list.length ? ` ${BOTH}="${escapeAttr(writeBoth(list.map((x) => (typeof x.v === 'string' && x.v.includes('<') ? { ...x, v: withoutEveryone(x.v) } : x))))}"` : '';
  });
}

const readAttr = (doc, id, name) => attrOf(doc, doc.node(id), name);

// The first element after this one, beside it, that the other document has too.
function nextOver(from, doc, id, { idOf }) {
  const n = from.node(id), kids = n?.p?.c ?? [];
  const next = kids.slice(kids.indexOf(n) + 1).find((x) => x.id !== null && doc.has(idOf(x.id)));
  return next ? idOf(next.id) : null;
}

// The path in `doc` of the element `from` calls `id`, where nothing has named it
// yet: null when it has that name already, undefined when it is not there.
function samePlace(from, doc, id, { idOf }) {
  const n = from.node(id), above = n && addressedAbove(n);
  if (!n || (above && !doc.has(idOf(above)))) return undefined;
  const kids = (x) => x.c.filter((k) => !k.tr);
  const rel = [];
  for (let x = n; x.id !== above || x === n; x = x.p) { if (!x.p) return undefined; rel.unshift(kids(x.p).indexOf(x)); }
  const full = [];
  let at = above ? doc.node(idOf(above)) : null;
  if (!at) return undefined;
  for (let y = at; y.tag !== 'html'; y = y.p) { if (!y.p) return undefined; full.unshift(kids(y.p).indexOf(y)); }
  for (const i of rel) { at = kids(at)[i]; if (!at) return undefined; full.push(i); }
  const bare = (d, node) => String(d.read(node.te, node.es)).replace(/\sdata-marble-id="[^"]*"/g, '');
  if (at.id !== null || at.tag !== n.tag || (n.es >= 0 && at.es >= 0 && bare(from, n) !== bare(doc, at))) return undefined;
  return full;
}
