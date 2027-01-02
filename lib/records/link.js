// Links: what a copy stays in step with.
//
// A copied element holds everything it needs, so it works wherever it is put,
// with nothing around it and no connection. A link is something said on top of
// that: this value is the same value as that one, there. If the other side is
// away, or gone, the copy goes on with what it last had.
//
//   data-marble-link="with Home bills#rent"      the whole part: every value both
//                                                sides declare
//   serves: number, from Tacos#top.serves        one value, in the declaration,
//   split: number, own                           that is from somewhere else, or
//                                                from nowhere
//
//   with <where>     the same value in both places; a change on either side reaches the other
//   from <where>     follows the other side, and is not changed here
//   was <where>      came from there, and no longer follows it
//   own              kept here, whatever the part's link says
//
// <where> is a page and the id (or key) of an element in it, `Home bills#rent`,
// or `#rent` on this page. For one value it ends in the value's name there.
//
// A value the other side works out can only be followed, whatever the line says.
//
// To tell which side changed since they last agreed, the copy keeps what they
// agreed on in data-marble-seen: a value for each value, and for a list a mark
// for each item. It is what lets two sides that were apart be put together:
// only one changed, take it; both changed to different things, both are kept
// (data-marble-both) for a person to choose; an item both knew that is missing
// on one side was removed there, and one only that side has is new.

import { setsNow, stored, formatWorked, recordOf, collectionOf, TYPES, isListEl, ownerHolderEl, calc, titleOf, named, display, declOn, choicesFrom, seenIn, fieldFor, isOf, cannot, lockedNow, meAt } from './core.js';
import { parsePlace, parseLink, formatDecl, formatLink, linkOn, saidOn, LINK, SEEN, agreedOn, withAgreed, itemsSeen } from './decl.js';

export const BOTH = 'data-marble-both';
// ------------------------------------------------------------------ small things
const json = (s) => { try { return JSON.parse(s || 'null'); } catch { return null; } };
export function mark(str) { let h = 5381; for (const c of String(str)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); }
export const readBoth = (el) => { const l = json(el?.getAttribute(BOTH)); return Array.isArray(l) ? l : []; };
const writeBoth = (l) => (l.length ? JSON.stringify(l) : null);
export const nameOfItem = (el) => el.getAttribute('data-marble-key') || el.getAttribute('data-marble-id');
export const findAt = (root, id) => root.querySelector(`[data-marble-id="${id}"]`) || root.querySelector(`[data-marble-key="${id}"]`);

// Two edits to the same words, made apart. Where they touched different places
// both stand; null when they did not.
export function mergeWords(base, a, b) {
  if (base === undefined || base === null) return null;
  const span = (x) => { let i = 0; while (i < base.length && i < x.length && base[i] === x[i]) i++; let j = 0; while (j < base.length - i && j < x.length - i && base[base.length - 1 - j] === x[x.length - 1 - j]) j++; return { from: i, to: base.length - j, put: x.slice(i, x.length - j) }; };
  const p = span(a), q = span(b);
  const [one, two] = p.from <= q.from ? [p, q] : [q, p];
  if (one.to > two.from || (one.from === two.from && one.to === two.to)) return null;
  return base.slice(0, one.from) + one.put + base.slice(one.to, two.from) + two.put + base.slice(two.to);
}

const plain = (v) => (v === null || v === undefined ? null : String(v));
const worked = (v) => (v === null || v === undefined || v === false ? null : v === true ? '' : typeof v === 'number' ? String(Math.round(v * 1e9) / 1e9) : typeof v === 'object' ? v.iso ?? null : String(v));
const unnamed = (v) => (typeof v === 'string' ? v.replace(/ data-marble-id="[^"]*"/g, '') : v);
function valueAt(model, rec, f) {
  f = fieldFor(rec, f);
  if (f.calc || f.ast) { try { return worked(calc(model, f.ast, rec)); } catch { return null; } }
  // The names of what is in the words are each page's own.
  const v = plain(stored(rec, f.name));
  return f.type === 'rich' ? unnamed(v) : v;
}
const listsOf = (rec, name) => rec.sub?.[name]?.containers || [];
const whereOf = (c) => parsePlace(c.getAttribute('data-marble-field'))?.where || '';
// A choice standing in for a pointer, and the other way round, read the same:
// both are the key. A pointer settled to its title reads as the title.
function across(from, value, fromF, toF, model, rec) {
  if (value === null || fromF.type === toF.type) return value;
  // Several names, said in words: read there, and never written back as names.
  if (fromF.type === 'refs' && toF.type === 'string') return display(fromF, value, model) || value;
  if (fromF.type === 'ref' && toF.type === 'string') return display(fromF, value, model) || value;
  if (fromF.type === 'string' && toF.type === 'ref') { const t = named(from, rec.coll.scope, toF.of); const hit = t?.records.find((r) => titleOf(r) === value); return hit ? hit.key || hit.id : value; }
  return value;
}

// What an item holds, as one short mark: the values both sides keep. One that
// is worked out on either side says nothing of what somebody did.
function markOf(model, rec, other = null) {
  const out = [], kept = (f) => f && !f.calc && !f.ast && TYPES[f.type] !== 'records' && f.type !== 'these';
  for (const f of rec.coll.schema.fields.values()) {
    const g = other?.schema.fields.get(f.name);
    if (!kept(f) || (other && (!kept(g) || (f.type === 'string') !== (g.type === 'string')))) continue;
    out.push(`${f.name}=${stored(rec, f.name) ?? ''}`);
  }
  return mark(out.sort().join('|'));
}

// ------------------------------------------------------------------ bringing two sides together
// A side is a page: { model(), do(gesture) → plan, attr(el, name, value), who }.
// `here` holds the part with the link and `there` what it is linked to; they may
// be the same page. Returns what was done, for a page that wants to say so.
// A file read again after a change has new elements for the same ids.
const now = (side, el) => (side.fresh && el ? side.fresh(el) || el : el);
export function keepInStep(here, there, el, line, { who = null } = {}) {
  const did = { here: 0, there: 0, both: [], refused: [], gone: false };
  el = now(here, el);
  const target = findAt(there.model().root, line.id);
  if (!target) { did.gone = true; return did; }
  const others = linkOn(el).filter((l) => l !== line && !(l.id === line.id && l.way === line.way && String(l.names) === String(line.names)));
  const skip = new Set(others.flatMap((l) => l.names || []));
  const wants = (n) => (line.names ? line.names.includes(n) : !skip.has(n));
  const ctx = { here, there, did, who, way: line.way };
  if (isListEl(target)) {
    const rec = recordOf(here.model(), el);
    const names = line.names || [...rec.coll.schema.fields.values()].filter((f) => f.type === 'records').map((f) => f.name);
    for (const n of names) for (const c of listsOf(recordOf(here.model(), now(here, el)), n)) stepList(ctx, c, target);
    return did;
  }
  stepPart(ctx, el, target, wants, line.field);
  return did;
}

function stepPart(ctx, a, b, wants = () => true, as = null) {
  const { here, there, did, way } = ctx;
  a = now(here, a); b = now(there, b);
  let ma = here.model(), mb = there.model();
  const ra = recordOf(ma, a), rb = recordOf(mb, b);
  if (!ra || !rb || ra.el !== a) return;
  const agreed = agreedOn(a);
  const next = { ...agreed };
  const toHere = {}, toThere = {}, pairs = [], shut = [];
  for (const f0 of ra.coll.schema.fields.values()) {
    const fa = fieldFor(ra, f0);
    if (!isOf(ra, f0) || !wants(fa.name) || fa.calc || fa.ast) continue;
    const fb = fieldFor(rb, rb.coll.schema.fields.get(as || fa.name));
    if (!fb || !isOf(rb, rb.coll.schema.fields.get(as || fa.name))) continue;
    if (fa.type === 'records') { if (fb.type === 'records') pairs.push([fa.name, fb.name]); continue; }
    if (fb.type === 'records' || fa.type === 'these' || fb.type === 'these') continue;
    if (fa.type === 'choice' && fb.type === 'ref' && sameChoices(here, there, a, fa, fb)) { did.here += 1; a = now(here, a); ma = here.model(); }
    const mine = valueAt(ma, ra, fa), theirs = across(mb, valueAt(mb, rb, fb), fb, fa, mb, rb);
    const shutThere = !!fb.locked && !!lockedNow(mb, rb, fb), follow = way === 'from' || !!fb.calc || !!fb.ast || shutThere || (fb.type === 'refs' && fa.type === 'string');
    const known = fa.name in agreed, was = known ? (fa.type === 'rich' ? unnamed(agreed[fa.name]) : agreed[fa.name]) : undefined;
    if (shutThere && way === 'with') shut.push({ fa, fb, mine, theirs, was, known });
    if (mine === theirs) { next[fa.name] = mine; dropBoth(ctx, a, b, ra, rb, fa, fb, mine); continue; }
    if (follow || (known && mine === was)) { toHere[fa.name] = theirs; next[fa.name] = theirs; continue; }
    if (known && theirs === was) { toThere[fb.name] = { v: across(ma, mine, fa, fb, mb, rb), from: fa.name, mine, theirs }; next[fa.name] = mine; continue; }
    // Both changed. Words that were touched in different places are brought together.
    const joined = TYPES[fa.type] === 'words' && known ? mergeWords(was, mine ?? '', theirs ?? '') : null;
    if (joined !== null) { toHere[fa.name] = joined; toThere[fb.name] = { v: joined, from: fa.name, mine, theirs }; next[fa.name] = joined; continue; }
    toHere[fa.name] = theirs; next[fa.name] = theirs;
    if (!fa.latest) keepBoth(ctx, a, b, ra, rb, fa, fb, mine);
  }
  sendAct(ctx, { a, b, ra, rb, shut, toHere, toThere, next });
  a = now(here, a); b = now(there, b);
  if (Object.keys(toThere).length) {
    const send = (values) => there.do({ do: 'set', record: b, values, link: true });
    const p = send(Object.fromEntries(Object.entries(toThere).map(([k, x]) => [k, x.v])));
    if (p?.refused) {
      // One value the other side will not take does not hold up the rest.
      for (const [k, x] of Object.entries(toThere)) {
        const q = Object.keys(toThere).length > 1 ? send({ [k]: x.v }) : p;
        if (!q?.refused) { did.there += 1; continue; }
        did.refused.push({ field: x.from, value: x.mine, says: q.says });
        toHere[x.from] = x.theirs; next[x.from] = x.theirs;
        keepBoth(ctx, a, null, ra, null, ra.coll.schema.fields.get(x.from), null, x.mine, q.says);
      }
    } else did.there += Object.keys(toThere).length;
  }
  if (Object.keys(toHere).length) {
    const p = here.do({ do: 'set', record: a, values: toHere, link: true });
    if (p?.refused) did.refused.push({ says: p.says }); else did.here += Object.keys(toHere).length;
  }
  a = now(here, a); b = now(there, b);
  const text = withAgreed(a, next);
  if (text !== a.getAttribute(SEEN)) here.attr(a, SEEN, text);
  stepSettled(ctx, a, b);
  for (const [na, nb] of pairs) {
    a = now(here, a); b = now(there, b);
    const ca = listsOf(recordOf(here.model(), a), na), cb = listsOf(recordOf(there.model(), b), nb);
    for (const c of ca) { const d = cb.find((x) => whereOf(x) === whereOf(c)) || (cb.length === 1 && ca.length === 1 ? cb[0] : null); if (d) stepList(ctx, c, d, declOn(a)?.fields.get(na)?.link?.way === 'some'); }
  }
}

// A value nobody sets by hand changes by what its part can do. Where that was done
// in a copy, the same is done at home, if it can be done there now: approving from
// a list approves the report. What comes of it is then the same in both.
function sendAct(ctx, { a, b, ra, rb, shut, toHere, toThere, next }) {
  const { here, there, did } = ctx, changed = shut.filter((x) => x.known && x.mine !== x.was && x.theirs === x.was && x.fa.locked && x.mine !== x.theirs);
  if (!changed.length) return;
  const model = there.model(), says = (act) => changed.every((x) => { const s = setsNow(model, rb, act).find((y) => !y.up && !y.list && y.field === x.fb.name); if (!s) return false; try { return worked(s.ast ? calc(model, s.ast, rb) : null) === x.mine || /\b(now|today)\b/.test(s.expr || ''); } catch { return false; } });
  const act = [...(rb.coll.schema.acts?.values() || [])].find((x) => isOf(rb, x) && says(x.byKind?.get(rb.kind) || x));
  if (!act) return;
  const no = cannot(model, rb, act.name), p = no ? { refused: true, says: no } : there.do({ do: 'act', record: b, act: act.name });
  if (p?.refused) { for (const x of changed) did.refused.push({ field: x.fa.name, value: x.mine, says: p.says }); return; }
  did.there += 1;
  const after = recordOf(there.model(), now(there, b));
  for (const s of setsNow(model, rb, act)) { const fb = !s.up && !s.list && rb.coll.schema.fields.get(s.field), fa = fb && ra.coll.schema.fields.get(s.field); if (!fa || fa.calc || fa.ast) continue; delete toThere[fb.name]; const v = across(there.model(), valueAt(there.model(), after, fb), fb, fa, there.model(), after); toHere[fa.name] = v; next[fa.name] = v; }
}

// What a copy could not work out for itself is written in it as it read there.
// While it follows, it reads as the original does now.
const SETTLED = 'data-marble-settled';
function stepSettled(ctx, a, b) {
  const { here, there, did } = ctx;
  const list = here.text ? [...a.querySelectorAll(`[${SETTLED}]`)].filter((e) => ownerHolderEl(e) === a) : [];
  if (!list.length) return;
  const mb = there.model(), rb = recordOf(mb, b);
  for (const e of list) {
    const said = e.getAttribute(SETTLED), out = mb.outputs.find((o) => o.recEl === rb.el && o.expr === said), f = rb.coll.schema.fields.get(said);
    let text = null;
    try { text = out?.ast ? formatWorked(calc(mb, out.ast, rb, null, out.el), out.shape, mb) : f ? (f.ast ? formatWorked(calc(mb, f.ast, rb), f, mb) : display(f, rb.values[said], mb)) : null; } catch { text = null; }
    if (text !== null && text !== e.textContent) { here.text(now(here, e), text); did.here += 1; }
  }
}

// A choice that stands in for a pointer has the names of what it could point at.
// They are the original's to change.
function sameChoices(here, there, a, fa, fb) {
  const list = choicesFrom(there.model(), fb);
  if (!list || JSON.stringify(list.map((o) => [o.value, o.label])) === JSON.stringify(fa.options.map((o) => [o.value, o.label]))) return false;
  const rec = recordOf(here.model(), a), els = rec.coll.single ? [a] : rec.coll.records.map((r) => r.el);
  const said = els.map(declOn).find(Boolean);
  if (!said?.fields.has(fa.name)) return false;
  const text = formatDecl({ ...said, fields: new Map([...said.fields].map(([k, f]) => [k, k === fa.name ? { ...f, options: list.map(({ value, label }) => ({ value, label })) } : f])) });
  const was = els.filter(declOn).map((e) => [e, e.getAttribute('data-marble-part')]);
  const said1 = { ...said, fields: new Map([...said.fields].map(([k, f]) => [k, k === fa.name ? { ...f, options: list.map(({ value, label }) => ({ value, label })) } : f])) };
  for (const [e] of was) here.attr(now(here, e), 'data-marble-part', saidOn(now(here, e), said1) || text);
  for (const c of rec.coll.containers || []) for (const t of now(here, c).children) if (t.localName === 'template' && t.getAttribute('data-marble-id')) here.inner?.(t, t.innerHTML.split(escaped(was[0][1])).join(escaped(text)));
  return true;
}
const escaped = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

// Which element an open choice is written on: the part for a value, the words
// for words.
const spotOf = (rec, f) => (TYPES[f.type] === 'words' ? rec.words[f.name] || rec.el : rec.el);
const ofName = (f, rec) => (TYPES[f.type] === 'words' && (!rec || rec.words[f.name]) ? 'words' : `data-${f.name}`);
function keepBoth(ctx, a, b, ra, rb, fa, fb, mine, says = null) {
  const entry = (f, rec) => ({ of: ofName(f, rec), v: mine, by: 'person', ...(ctx.who ? { who: ctx.who } : {}), ...(says ? { says } : {}) });
  const put = (side, rec, f) => { const e = rec && now(side, spotOf(rec, f)); if (!e) return; const l = readBoth(e).filter((x) => !(x.of === ofName(f, rec) && x.v === mine)); side.attr(e, BOTH, writeBoth([...l, entry(f, rec)])); };
  put(ctx.here, ra, fa);
  if (rb && ctx.way === 'with') put(ctx.there, rb, fb);
  ctx.did.both.push(fa.name);
}
// Chosen on one side is chosen on both.
function dropBoth(ctx, a, b, ra, rb, fa, fb, value) {
  const ea = spotOf(ra, fa), eb = spotOf(rb, fb);
  if (!ea || !eb || (!ea.hasAttribute(BOTH) && !eb.hasAttribute(BOTH))) return;
  const la = readBoth(ea), lb = readBoth(eb), A = la.filter((x) => x.of === ofName(fa, ra) && !x.says), B = lb.filter((x) => x.of === ofName(fb, rb));
  const settled = A.some((x) => x.v === value) || B.some((x) => x.v === value) || A.length !== B.length;
  if (!settled) return;
  const ka = la.filter((x) => x.of !== ofName(fa, ra)), kb = lb.filter((x) => x.of !== ofName(fb, rb));
  if (ka.length !== la.length) ctx.here.attr(ea, BOTH, writeBoth(ka));
  if (kb.length !== lb.length) ctx.there.attr(eb, BOTH, writeBoth(kb));
}

const itemsIn = (model, c) => { const coll = collectionOf(model, c); return coll ? coll.records.filter((r) => ownerOfList(r.el) === c) : []; };
const ownerOfList = (el) => { for (let n = el.parentElement; n; n = n.parentElement) if (isListEl(n)) return n; return null; };

// A list that holds only some of the other's takes up what its views would show:
// somebody new in the team, and not everybody in the company. One that points at
// something that did not come along is no longer one of them.
function wanted(here, a, there, b) {
  const ma = here.model(), coll = collectionOf(ma, a), asks = [...ma.views, ...ma.points].filter((v) => v.coll === coll && !v.ref), all = collectionOf(there.model(), b)?.records || [];
  return new Set(asks.flatMap((v) => seenIn({ ...ma, me: meAt(ma, v.el) }, v.order ? v : { ...v, order: { by: [] } }, all)).map((r) => nameOfItem(r.el)));
}
function pointsAway(here, a, there, r) {
  const ma = here.model(), coll = collectionOf(ma, a);
  return [...coll.schema.fields.values()].some((f) => { const g = f.type === 'ref' && !f.ast && r.coll.schema.fields.get(f.name); const v = g && !g.ast ? r.values[f.name] : null, t = v && named(ma, coll.scope, f.of); return !!t && !t.records.some((x) => x.key === v || x.id === v || nameOfItem(x.el) === v); });
}

function stepList(ctx, a, b, some = false) {
  const { here, there, did, way } = ctx;
  const known = itemsSeen(a);
  const seen = { ...known };
  const cur = (side, c) => { const e = now(side, c); if (c === a) a = e; if (c === b) b = e; return e; };
  a = now(here, a); b = now(there, b);
  const at = (side, c) => new Map(itemsIn(side.model(), cur(side, c)).map((r) => [nameOfItem(r.el), r]));
  let A = at(here, a), B = at(there, b);
  const orderA = [...A.keys()], orderB = [...B.keys()], order0 = Object.keys(known);
  const add = (side, from, c, r, key, before) => {
    c = now(side, c); before = before && now(side, before);
    const coll = collectionOf(side.model(), c), values = {};
    const srcModel = from.model(), src = recordOf(srcModel, now(from, r.el));
    for (const f of coll.schema.fields.values()) {
      if (f.calc || f.ast || f.type === 'records' || f.type === 'these') continue;
      const g = src.coll.schema.fields.get(f.name);
      const v = g ? across(srcModel, valueAt(srcModel, src, g), g, f, srcModel, src) : null;
      if (v !== null) values[f.name] = v; else if (TYPES[f.type] === 'scalar') values[f.name] = null;
    }
    const p = side.do({ do: 'add', collection: coll, container: c, values, key, before, link: true });
    if (p?.refused) { did.refused.push({ says: p.says, item: key }); return null; }
    const el = findAt(side.model().root, p.added?.id || p.ops?.[0]?.html?.match(/data-marble-id="([^"]+)"/)?.[1]);
    if (el && nameOfItem(el) !== key) side.attr(el, 'data-marble-key', key);
    return el;
  };
  const nextIn = (order, key, map) => { for (const k of order.slice(order.indexOf(key) + 1)) if (map.has(k)) return map.get(k).el; return null; };
  const gone = (side, was) => { const el = now(side, was); side.attr(el, BOTH, writeBoth([...readBoth(el).filter((x) => x.of !== 'gone'), { of: 'gone', by: 'person', ...(ctx.who ? { who: ctx.who } : {}) }])); };
  // In another place of the same list: a column it was moved to.
  const elsewhere = (side, c, k) => collectionOf(side.model(), cur(side, c))?.records.find((r) => nameOfItem(r.el) === k) || null;
  // Missing on one side.
  for (const [k, r0] of [...A]) {
    const r = A.get(k) || r0;
    if (B.has(k)) continue;
    const moved = elsewhere(there, b, k);
    if (moved) {
      // It says the same on both sides first. Then it goes where it belongs,
      // which is out of here when its place did not come along.
      stepPart(ctx, r.el, moved.el);
      A = at(here, a); B = at(there, b);
      if (A.has(k) && !B.has(k) && elsewhere(there, b, k)) { const p = here.do({ do: 'remove', record: A.get(k).el, link: true }); if (!p?.refused) { delete seen[k]; A = at(here, a); did.here += 1; } }
      continue;
    }
    const changed = k in known && markOf(here.model(), r, collectionOf(there.model(), now(there, b))) !== known[k];
    if (k in known && (!changed || way === 'from')) { const p = here.do({ do: 'remove', record: r.el, link: true }); if (!p?.refused) { delete seen[k]; A.delete(k); did.here += 1; } continue; }
    if (way === 'from') continue; // its own addition to a list it follows
    const el = add(there, here, b, r, k, nextIn(orderA, k, B));
    if (el) { did.there += 1; B = at(there, b); A = at(here, a); if (changed) gone(there, el); }
  }
  for (const [k, r0] of [...B]) {
    const r = B.get(k) || r0;
    if (A.has(k)) continue;
    const moved = elsewhere(here, a, k);
    if (moved) { stepPart(ctx, moved.el, r.el); A = at(here, a); B = at(there, b); continue; }
    if (some && !(k in known) && !wanted(here, now(here, a), there, now(there, b)).has(k)) continue;
    const changed = k in known && markOf(there.model(), r, collectionOf(here.model(), now(here, a))) !== known[k];
    if (k in known && !changed && way !== 'from') { const p = there.do({ do: 'remove', record: r.el, link: true }); if (!p?.refused) { delete seen[k]; B.delete(k); did.there += 1; } else { const el = add(here, there, a, r, k, nextIn(orderB, k, A)); if (el) { did.refused.push({ says: p.says, item: k }); A = at(here, a); } } continue; }
    const el = add(here, there, a, r, k, nextIn(orderB, k, A));
    if (el) { did.here += 1; A = at(here, a); B = at(there, b); if (changed) gone(here, el); }
  }
  if (some) for (const [k, r] of at(here, a)) { const t = at(there, b).get(k); if (t && pointsAway(here, now(here, a), there, t) && !pointsAway(here, now(here, a), here, r)) { const p = here.do({ do: 'remove', record: r.el, link: true }); if (!p?.refused) { delete seen[k]; did.here += 1; } } }
  // What both have, value by value.
  A = at(here, a); B = at(there, b);
  a = now(here, a); b = now(there, b);
  for (const [k, r] of A) if (B.has(k)) stepPart(ctx, r.el, B.get(k).el);
  A = at(here, a); B = at(there, b);
  // The order: whichever side moved something; where both did, the other side's.
  const both = (o, m) => o.filter((k) => m.has(k)), nowA = both([...A.keys()], B), nowB = both([...B.keys()], A);
  if (nowA.join() !== nowB.join()) {
    const base = both(order0, A).filter((k) => B.has(k)), sameSet = (o) => o.filter((k) => base.includes(k)).join() === base.join();
    const toThere = base.length && sameSet(nowB) && !sameSet(nowA) && way !== 'from';
    const [side, want, map] = toThere ? [there, nowA, () => at(there, b)] : [here, nowB, () => at(here, a)];
    for (let i = want.length - 1; i >= 0; i--) {
      const m = map(), is = both([...m.keys()], new Map(want.map((k) => [k, 1])));
      const next = want[i + 1] ? m.get(want[i + 1]).el : null, j = is.indexOf(want[i]);
      if ((is[j + 1] || null) === (want[i + 1] || null)) continue;
      side.do({ do: 'move', record: m.get(want[i]).el, container: cur(side, toThere ? b : a), before: next, link: true });
      did[toThere ? 'there' : 'here'] += 1;
    }
  }
  A = at(here, a); a = now(here, a);
  const collB = collectionOf(there.model(), now(there, b));
  const text = JSON.stringify(Object.fromEntries([...A].filter(([k]) => B.has(k)).map(([k, r]) => [k, markOf(here.model(), r, collB)])));
  if (text !== a.getAttribute(SEEN)) here.attr(a, SEEN, text === '{}' && !a.hasAttribute(SEEN) ? null : text);
}

// A copy just taken says the same as what it was taken from. It carries that, so
// the first change on either side is known for a change and not for a difference.
export function agreeNow(copied, source) {
  const say = { refused: true, ops: [], undo: [] };
  const here = { model: () => copied, do: () => say, attr: (el, name, value) => { if (name === SEEN && value !== null) el.setAttribute(name, value); } };
  const there = { model: () => source, do: () => say, attr() {} };
  for (const { el, line } of linksIn(copied.root)) keepInStep(here, there, el, line);
}

// Every link that is followed in a page, with the element it is on.
const MAY = `[${LINK}], [data-marble-part*="#"]`;
export function linksIn(root) {
  const out = [];
  for (const el of (root.matches?.(MAY) ? [root] : []).concat([...root.querySelectorAll(MAY)])) {
    if (el.closest?.('template')) continue;
    for (const line of linkOn(el)) if (line.way === 'with' || line.way === 'from') out.push({ el, line });
  }
  return out;
}
// The same link, said another way: follow it, let it go, take it up again. For
// the whole part, or for the values named. What to write, by attribute.
export function relink(el, way, names = null) {
  const out = {}, [at] = parseLink(el.getAttribute(LINK) || '').lines, d = declOn(el);
  const again = (fn) => { if (!d) return; const fields = new Map([...d.fields].map(([k, f]) => [k, { ...f, link: fn(k, f) }])); const text = formatDecl({ ...d, links: null, fields }); if (text !== formatDecl(d)) out['data-marble-part'] = text; };
  if (!names) {
    if (at) { const text = formatLink([at.way === 'own' ? at : { ...at, way }]); if (text !== el.getAttribute(LINK)) out[LINK] = text; }
    again((k, f) => (f.link && f.link.way !== 'own' && f.link.way !== 'some' ? { ...f.link, way } : f.link));
    return out;
  }
  again((k, f) => {
    if (!names.includes(k)) return f.link;
    if (way === 'own') return at ? { way: 'own' } : undefined;
    if (f.link?.id) return { ...f.link, way };
    return !at?.id || at.way === way ? undefined : { way, page: at.page, id: at.id, field: k };
  });
  return out;
}
