// Marble parts: copying any element out of a page so that it keeps working
// wherever it is pasted, and pasting one in.
//
// A person picks any element: a figure, one row of a table, a number in a
// sentence, a whole answer. `copyOut` works out what that element leans on
// around it and brings it along or settles it, so the copy is a part (an
// element with data-marble-part) that stands on its own:
//
//   a record           arrives in a list of one: its container (shallow), its
//                      seed and its schema come with it
//   something inside   a record or a part with values of its own: the copy
//                      keeps those values itself, as a part with its own schema
//   a list             brings its schema and its seed if they sat elsewhere
//   rows whose list    is outside the selection: the element that holds them
//                      becomes their list
//   a kind it uses     its script comes with it, once
//   a value read from  outside (a calc, a worked-out field, a ref into a list
//                      left behind) is settled: written as it read when copied
//
// Names inside a part are looked up inside it first (core.js), so a copy
// pasted twice is two lists, not one. Ids are the host's: a copy carries none,
// and a paste mints new ones. Where it came from is kept in data-marble-link.
//
// A part of the second language (0.4) carries its own declaration, so its copy
// is the element itself: nothing is wrapped around it and no schema comes with
// it. What its declaration reads outside the copy is settled in the
// declaration, in the same words a person would write it.
//
// Both run on any DOM: the page's, or dom-lite's for an agent or a test.

import {
  readModel, recordOf, collectionOf, named, allCollections, validate, calc, formatOutput, display,
  isPartEl, isContainer, isRecordEl, isHolderEl, ownerHolderEl, ownerContainer, ownerRecordEl,
  TYPES, SEL, KIND_DEF, plan, declOn, declFor, kindOf, isListEl, isItemEl, isControlEl, seedIn, recordsIn, formatWorked,
  breaksTogether, stored, chainOf, fieldIn, unrange, around, choicesFrom, sameKind, shownNow, WHEN, isViewEl, viewRow, rowOf, seenIn, ROW, takesKind, isOf, fieldFor, hasField, seedsIn,
  meAt, listFor, isList, declHere, EACH, parseEach, holding, scopeFrom, whereAsked, LET, lets,
} from './core.js';
import { sourceAt } from './source.js';
import { agreeNow } from './link.js';
import { PLACE, readPlace } from './place.js';
import { readAs, saySpan, whenOf, formatDecl, parsePlace, parseDo, stepsOf, VERBS, LINK, SEEN, sayWay, saidOn, unlinked, answersOn, askedAt, withAnswers, forgetAgreed } from './decl.js';
import { seriesReads, parse as parseExpr, evaluate, truthy } from './expr.js';

// Attributes the runtime sets for the page alone.
// A choice between two people's answers is this document's to make: a copy takes
// what is in effect, and brings nobody's name with it.
const BOTH = 'data-marble-both';
export const PAGE_ONLY_ATTRS = ['data-marble-ranged', 'contenteditable', 'data-marble-broken', 'data-marble-cannot', 'data-marble-is', 'data-marble-drawn', 'data-marble-form', 'data-marble-eased', 'data-marble-column', 'data-marble-boxed', 'data-marble-left-out', 'data-marble-words-laid', 'data-marble-unseen', 'draggable', 'aria-invalid', 'spellcheck'];
// Markers the records runtime answers; a part holding any of them needs it.
export const RUNTIME_MARKERS = '[data-marble-points],[data-marble-place],[data-marble-drag],[data-marble-records],[data-marble-record],[data-marble-field],[data-marble-bind],[data-marble-do],[data-marble-calc],[data-marble-show],[data-marble-kind],[data-marble-part],dp-collection';
// What easing writes to draw by is in a style beside the author's own.
const dropDrawnStyle = (n) => {
  const was = n.getAttribute('style');
  if (!was || !was.includes('--marble-')) return;
  const now = was.replace(/--marble-(?:cols|least|wide|type|small|pad|box|words-[a-z]):[^;]*;?\s*/g, '').trim();
  if (now) n.setAttribute('style', now); else n.removeAttribute('style');
};
const READS = '[data-marble-points],[data-marble-place],[data-marble-drag],[data-marble-field],[data-marble-show],[data-marble-bind],[data-marble-do],[data-marble-calc],[data-marble-kind],[data-marble-when]';
// Elements that take no children: a copy of one is wrapped so it can hold its schema.
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'select', 'textarea', 'option']);
const BARE = /(data-marble-[a-z][a-z-]*)=""/g;

const kids = (el) => Array.from(el.children || []);
const qsa = (el, sel) => Array.from(el.querySelectorAll(sel));
const selfAndBelow = (el, sel) => (el.matches(sel) ? [el] : []).concat(qsa(el, sel));
// Every element, the insides of templates too.
function allEls(root) {
  const out = [];
  const walk = (n) => { out.push(n); for (const c of kids(n)) walk(c); if (n.localName === 'template' && n.content) for (const c of kids(n.content)) walk(c); };
  walk(root);
  return out;
}
const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const randomKey = () => Math.random().toString(36).slice(2, 8);

function editSchema(el, fn) {
  let obj;
  try { obj = JSON.parse(el.textContent || '{}'); } catch { return false; }
  obj.fields = obj.fields || {};
  fn(obj);
  el.textContent = JSON.stringify(obj);
  return true;
}

// copyOut(model, el, { from, doc, pageOnly, history, name }) →
//   { html, root, part, from, carried, settled, kinds, dangling, wrapped, check }
export function copyOut(model, el, opts = {}) {
  const seen = opts.seen ? null : whatViewsShow(model, [].concat(el), opts.link === 'with');
  if (seen) return copyDeclared(model, seen.els, { ...opts, seen });
  if (Array.isArray(el)) { if (el.length === 1) return copyOut(model, el[0], opts); return copyDeclared(model, el, opts); }
  if (isDeclared(model, el)) return copyDeclared(model, [el], opts);
  const doc = opts.doc || model.doc;
  const make = (tag) => doc.createElement(tag);
  const report = { part: null, from: null, carried: [], settled: [], kinds: [], dangling: [], wrapped: null };

  // 1. The element as the page shows it, and each copy's source.
  const clone = el.cloneNode(true);
  const back = new Map();
  const pair = (a, b) => { back.set(b, a); const ka = kids(a), kb = kids(b); for (let i = 0; i < ka.length && i < kb.length; i++) pair(ka[i], kb[i]); };
  pair(el, clone);
  // What only the page draws stays behind: the file never held it, and the
  // runtime draws it again wherever the copy lands.
  const pageOnly = new Set([...PAGE_ONLY_ATTRS, ...(opts.pageOnly || [])]);
  const scrub = (n) => {
    for (const c of kids(n)) { if (c.hasAttribute('data-marble-transient')) { c.remove(); continue; } scrub(c); }
    for (const a of pageOnly) n.removeAttribute(a);
    n.removeAttribute(BOTH);
    dropDrawnStyle(n);
    const cls = (n.getAttribute('class') || '').split(/\s+/).filter(Boolean);
    const kept = cls.filter((c) => !c.startsWith('marble-'));
    if (kept.length !== cls.length) { if (kept.length) n.setAttribute('class', kept.join(' ')); else n.removeAttribute('class'); }
  };
  scrub(clone);

  let root = clone;
  const carry = new Map(); // source collection -> the copy's container for it
  let stateFrom = null; // the source record whose values the copy keeps on its root

  // 2. What the element leans on around it.
  const rec = isRecordEl(el) ? recordOf(model, el) : null;
  if (rec) {
    // A record arrives in a list of one.
    const cont = ownerContainer(el);
    const wrap = cont.cloneNode(false);
    for (const a of pageOnly) wrap.removeAttribute(a);
    wrap.removeAttribute(BOTH);
    wrap.appendChild(clone);
    for (const t of kids(cont).filter((x) => x.localName === 'template')) wrap.appendChild(t.cloneNode(true));
    back.set(wrap, cont);
    root = wrap;
    report.wrapped = 'list';
    carry.set(rec.coll, wrap);
  } else if (!isContainer(el) && !isPartEl(el)) {
    const holderEl = ownerHolderEl(el);
    const holder = holderEl ? recordOf(model, holderEl) : null;
    const reads = holder && selfAndBelow(el, READS).some((x) => (x === el ? holderEl : ownerHolderEl(x)) === holderEl);
    if (reads) {
      // It shows, binds or works out the values of the record or part around
      // it: the copy keeps those values itself, as a part with its own fields.
      // An element that takes no children, or a field that would hold the
      // schema in its own words, is wrapped in a span that is the part.
      if (VOID.has(root.localName) || root.hasAttribute('data-marble-field') || root.hasAttribute('field')) { const w = make('span'); w.appendChild(root); root = w; report.wrapped = 'span'; }
      const coll = holder.coll;
      const spec = { fields: {} };
      const dpml = coll.spelling === 'dpml';
      for (const f of coll.schema.fields.values()) {
        const kind = TYPES[f.type];
        if (kind === 'records' || f.type === 'referrers') continue;
        if (kind === 'scalar' || f.calc) {
          spec.fields[f.name] = f.raw || { type: f.type };
          const v = stored(holder, f.name);
          if (kind === 'scalar' && !f.calc && v !== null && v !== undefined) root.setAttribute(`data-${f.name}`, v);
        } else if (kind === 'words' || kind === 'media') {
          const sel = dpml ? `[field="${f.name}"]` : `[data-marble-field="${f.name}"]`;
          const inside = selfAndBelow(root, sel);
          if (!inside.length) continue;
          spec.fields[f.name] = f.raw || { type: f.type };
          if (dpml) for (const w of inside) { w.setAttribute('data-marble-field', f.name); w.removeAttribute('field'); }
        }
      }
      // The root's own data-* are fields now too.
      for (const { name } of [...root.attributes]) {
        if (name.startsWith('data-') && !name.startsWith('data-marble-') && !(name.slice(5) in spec.fields)) spec.fields[name.slice(5)] = { type: 'string' };
      }
      const s = make('script');
      s.setAttribute('type', 'application/json');
      s.setAttribute('data-marble-schema', '');
      s.textContent = JSON.stringify(spec);
      root.appendChild(s);
      stateFrom = holder;
      report.carried.push(`the values of ${holder.coll.single ? `the part "${holder.coll.path}"` : `a record of "${holder.coll.name}"`}`);
    }
  }

  // Rows whose list is outside the selection: what holds them becomes their list.
  const loose = new Map();
  for (const r of selfAndBelow(clone, SEL.record)) {
    const src = back.get(r);
    if (!src || src === el) continue;
    const c = ownerContainer(src);
    if (c && !el.contains(c)) {
      const coll = collectionOf(model, c);
      if (!coll) continue;
      if (!loose.has(coll)) loose.set(coll, []);
      loose.get(coll).push(r);
    }
  }
  for (const [coll, rs] of loose) {
    let at = rs[0].parentElement;
    while (at && at !== root && !rs.every((r) => at.contains(r))) at = at.parentElement;
    if (!at || isRecordEl(at) || isContainer(at)) { report.dangling.push(`rows of "${coll.name}"`); continue; }
    at.setAttribute('data-marble-records', coll.name);
    const srcCont = coll.containers.find((c) => el.contains(c) || c.contains(el)) || coll.containers[0];
    for (const t of kids(srcCont).filter((x) => x.localName === 'template')) at.appendChild(t.cloneNode(true));
    carry.set(coll, at);
  }

  // Lists inside the selection whose schema sits elsewhere.
  for (const c of selfAndBelow(el, SEL.container)) {
    const coll = collectionOf(model, c);
    if (!coll || carry.has(coll)) continue;
    if (coll.parentRec && el.contains(coll.parentRec.el)) continue; // nested: its schema is its parent's
    let into = null;
    for (const [k, v] of back) if (v === c) { into = k; break; }
    if (into) carry.set(coll, into);
  }
  const carriedSchemas = new Set();
  for (const [coll] of carry) {
    if (coll.spelling === 'dpml') continue;
    if (coll.parentRec && !el.contains(coll.parentRec.el)) {
      // A nested list, copied without the record it belongs to: its fields
      // come from its parent's schema.
      const raw = coll.parentRec.coll.schema.fields.get(coll.field)?.raw || {};
      const s = make('script');
      s.setAttribute('type', 'application/json');
      s.setAttribute('data-marble-schema', coll.name);
      s.textContent = JSON.stringify({ fields: raw.fields || {}, ...(raw.rules ? { rules: raw.rules } : {}), ...(raw.unique ? { unique: raw.unique } : {}) });
      root.appendChild(s);
      report.carried.push(`the fields of "${coll.name}"`);
      continue;
    }
    if (coll.schemaEl && !el.contains(coll.schemaEl) && !carriedSchemas.has(coll.schemaEl)) {
      carriedSchemas.add(coll.schemaEl);
      root.appendChild(coll.schemaEl.cloneNode(true));
      report.carried.push(`the schema of "${coll.name}"`);
    }
    const seedT = qsa(model.root, `template[data-marble-seed="${coll.name}"]`)[0];
    if (seedT && !el.contains(seedT)) { root.appendChild(seedT.cloneNode(true)); report.carried.push(`the seed of "${coll.name}"`); }
  }

  // Kinds it uses, each once.
  const usedKinds = new Set(selfAndBelow(root, '[data-marble-kind]').map((x) => x.getAttribute('data-marble-kind')));
  for (const k of usedKinds) {
    const defs = model.kinds.get(k) || [];
    report.kinds.push(k);
    if (!defs.length || defs.some((d) => el.contains(d))) continue;
    root.appendChild(defs[0].cloneNode(true));
    report.carried.push(`the kind "${k}"`);
  }

  // The copy is a part.
  if (!isPartEl(root)) {
    const cls = (el.getAttribute('class') || '').split(/\s+/).filter((c) => c && !c.startsWith('marble-'))[0];
    const name = opts.name || el.getAttribute('data-marble-part') || (rec ? rec.coll.name : isContainer(el) ? collectionOf(model, el)?.name : null) || stateFrom?.coll.name || el.getAttribute('id') || cls || el.localName;
    root.setAttribute('data-marble-part', name);
  }
  report.part = root.getAttribute('data-marble-part');

  // 3. Settle what still reads something left behind. The copy is read on
  // its own, and anything that would come out different is written down as
  // it read when copied.
  const box = make('div');
  box.appendChild(root);
  let cm = readModel(box, { me: model.me });
  const sourceOf = (r) => {
    if (r.el === root && stateFrom) return stateFrom;
    const s = back.get(r.el);
    return s ? recordOf(model, s) : null;
  };
  // Refs: into a list the copy holds, by key; into a list left behind, the
  // titles they showed.
  let changed = false;
  for (const coll of allCollections(cm)) {
    for (const f of coll.schema.fields.values()) {
      if (f.type !== 'ref' && f.type !== 'refs') continue;
      const target = named(cm, coll.scope, f.of);
      const schemaEl = coll.single ? coll.schemaEl : coll.schemaEl;
      if (!target) {
        for (const r of coll.records) {
          const v = r.values[f.name];
          if (!v) continue;
          const src = sourceOf(r);
          const shown = src ? display(src.coll.schema.fields.get(f.name) || f, v, model) : v;
          r.el.setAttribute(`data-${f.name}`, shown);
          report.settled.push({ what: `${coll.path} › ${f.name}`, was: v, now: shown });
        }
        if (schemaEl) editSchema(schemaEl, (o) => { o.fields[f.name] = { type: 'string', label: f.label }; });
        changed = true;
        continue;
      }
      for (const r of coll.records) {
        const v = r.values[f.name];
        if (!v) continue;
        const keys = String(v).split(/\s+/).filter(Boolean).map((k) => {
          if (target.records.some((x) => x.key === k)) return k;
          const hit = target.records.find((x) => x.id === k);
          if (!hit) { report.dangling.push(`${coll.path} › ${f.name}: "${k}"`); return k; }
          let key = hit.el.getAttribute('data-marble-key');
          if (!key) { const taken = new Set(target.records.map((x) => x.key)); do key = randomKey(); while (taken.has(key)); hit.el.setAttribute('data-marble-key', key); }
          return key;
        });
        if (keys.join(' ') !== v) { r.el.setAttribute(`data-${f.name}`, keys.join(' ')); changed = true; }
      }
    }
  }
  if (changed) cm = readModel(box, { me: model.me });
  // A log left behind: the copy's changes are not logged.
  for (const coll of allCollections(cm)) {
    if (!coll.schemaEl || !coll.schema.log || named(cm, coll.scope, coll.schema.log)) continue;
    editSchema(coll.schemaEl, (o) => { delete o.log; });
    report.settled.push({ what: `${coll.path} › its log`, now: `"${coll.schema.log}" stays behind, so changes to the copy are not logged` });
    changed = true;
  }
  if (changed) cm = readModel(box, { me: model.me });
  // Worked-out fields first: a value on the page may read them.
  for (const coll of allCollections(cm)) {
    if (!coll.schemaEl) continue;
    for (const f of coll.schema.fields.values()) {
      if (!f.calc || !f.ast) continue;
      const pairs = coll.records.map((r) => {
        const src = sourceOf(r);
        let a = null, b;
        try { a = src ? calc(model, src.coll.schema.fields.get(f.name)?.ast || f.ast, src) : null; } catch { a = null; }
        try { b = calc(cm, f.ast, r); } catch { b = Symbol('unread'); }
        return [r, a, b];
      });
      if (pairs.every(([, a, b]) => typeof b !== 'symbol' && sameValue(a, b))) continue;
      const numeric = pairs.every(([, a]) => a === null || typeof a === 'number');
      editSchema(coll.schemaEl, (o) => { o.fields[f.name] = { type: numeric ? 'number' : 'string', label: f.label }; });
      for (const [r, a] of pairs) {
        if (a === null || a === undefined) continue;
        r.el.setAttribute(`data-${f.name}`, typeof a === 'number' ? String(Math.round(a * 1e9) / 1e9) : String(a && typeof a === 'object' && 'iso' in a ? a.iso : a));
      }
      report.settled.push({ what: `${coll.path} › ${f.name}`, now: 'its values as they were' });
    }
  }

  cm = readModel(box, { me: model.me });
  // Worked-out values on the page.
  for (const out of cm.outputs) {
    const srcEl = back.get(out.el);
    if (!srcEl || !out.ast) continue;
    const srcHolder = isHolderEl(srcEl) ? srcEl : ownerHolderEl(srcEl);
    const srcRec = srcHolder ? recordOf(model, srcHolder) : null;
    let a, b;
    try { a = calc(model, out.ast, srcRec, null, srcEl); } catch { a = null; }
    try { b = calc(cm, out.ast, out.recEl ? recordOf(cm, out.recEl) : null, null, out.el); } catch { b = Symbol('unread'); }
    if (sameValue(a, b) && typeof b !== 'symbol') continue;
    const text = formatOutput(a, out.format, out.el.getAttribute('data-marble-currency') || 'USD');
    out.el.textContent = text;
    out.el.removeAttribute('data-marble-calc');
    out.el.setAttribute('data-marble-settled', out.expr);
    report.settled.push({ what: out.expr, now: text });
  }
  // 4. Versions travel with what they are versions of, unless left out.
  if (opts.history === false) for (const t of qsa(root, 'template[data-marble-versions]')) t.remove();

  // 5. Ids are the host's; where it came from is kept.
  const srcId = el.getAttribute('data-marble-id');
  if (opts.link !== false) sayWhereFrom(model, { homes: [], brought: [], back, root, page: opts.from || null, way: opts.link || 'was' });
  for (const n of allEls(root)) n.removeAttribute('data-marble-id');
  const from = opts.from ? `${opts.from}${srcId ? `#${srcId}` : ''}` : srcId ? `#${srcId}` : null;
  if (from && !root.hasAttribute(LINK)) root.setAttribute(LINK, sayWay({ way: 'was', page: opts.from || null, id: srcId, field: null }));
  report.from = from;

  report.check = validate(readModel(box, { me: model.me }));
  box.removeChild ? box.removeChild(root) : root.remove();
  return { html: root.outerHTML.replace(BARE, '$1'), root, sources: back, ...report };
}


// ------------------------------------------------------------ copying a declared part
const isV2 = (model, el) => { const r = isHolderEl(el) ? el : ownerHolderEl(el); return !!r && !!recordOf(model, r)?.coll.v2; };
function isDeclared(model, el) {
  if (isListEl(el)) return true;
  if (isHolderEl(el)) return isV2(model, el);
  // Inside one: when it reads its values. A plain heading is only itself.
  return isV2(model, el) && (selfAndBelow(el, READS).some((x) => x === el || ownerHolderEl(x) === ownerHolderEl(el)) || recordsIn(el).some((x) => !el.contains(ownerContainer(x))));
}
// A piece of a table or a drawing means nothing outside one, so it brings the
// frame it was drawn in, empty but for itself.
const FRAME = { tr: ['table', 'tbody'], td: ['table', 'tbody', 'tr'], th: ['table', 'tbody', 'tr'], tbody: ['table'], thead: ['table'], tfoot: ['table'], caption: ['table'] };
const SVG_NS = 'http://www.w3.org/2000/svg';
const inSVG = (el) => el.localName !== 'svg' && (el.namespaceURI === SVG_NS ? true : !!el.parentElement?.closest?.('svg'));

// Which names an expression reads that the copy does not have.
function leansOut(ast, coll, src, cm, model) {
  const seen = (n, c, s) => {
    if (!n || typeof n !== 'object') return false;
    if (n.series) return seriesReads(n).some((x) => seen(x, c, s));
    if (n.k === 'name' || n.k === 'agg') {
      const path = n.k === 'name' ? n.v : n.path;
      const parts = path.split('.');
      let at = c, from = s;
      if (path.startsWith('#')) { if (!named(cm, coll.scope, parts[0])) return true; } else {
        while (parts[0] === 'parent' && parts.length > 1) { parts.shift(); at = at?.parentRec?.coll || null; from = from?.parentRec?.coll || null; if (!at) return true; }
        // count(before), last(before.total): the items above and below are in its own list.
        if (/^(?:before|after|others)$/.test(parts[0]) && !at.schema.fields.has(parts[0])) return n.k === 'agg' && n.where ? whereLeans(n.where, at, at.schema.fields) : false;
        if (!at.schema.fields.has(parts[0])) {
          if (n.k === 'name') { if (!fieldIn(chainOf(cm, at), parts[0]) && fieldIn(chainOf(model, from), parts[0])) return true; } else {
            let up = at.parentRec?.coll;
            while (up && !up.schema.fields.has(parts[0])) up = up.parentRec?.coll;
            if (!up && !named(cm, coll.scope, parts[0])) return true;
          }
        }
      }
      // Some of a list that stayed behind is some of nothing.
      { const some = fieldIn(chainOf(cm, at), parts[0]); if (some?.type === 'these' && !some.fields) return true; }
      // Rows are read against their own fields; only what they ask of this one matters here.
      if (n.k !== 'agg' || !n.where) return false;
      const list = fieldIn(chainOf(cm, at), parts[0]);
      return whereLeans(n.where, at, isList(list) ? list.fields : named(cm, coll.scope, parts[0])?.schema.fields);
    }
    return ['l', 'r', 'e'].some((k) => seen(n[k], c, s)) || (n.args || []).some((a) => seen(a, c, s));
  };
  const whereLeans = (n, asking, rows) => {
    if (!n || typeof n !== 'object') return false;
    if (n.k === 'name' && n.v.startsWith('parent.')) return seen({ k: 'name', v: n.v.slice(7) }, asking, src);
    if (n.k === 'name' && !rows?.has(n.v.split('.')[0])) return seen(n, asking, src);
    return ['l', 'r', 'e'].some((k) => whereLeans(n[k], asking, rows)) || (n.args || []).some((a) => whereLeans(a, asking, rows));
  };
  return seen(ast, coll, src);
}
// A view shows things that are kept somewhere else, so a copy of one brings them:
// the items it shows now, in a list nobody sees, for the view to go on showing. A
// row taken by itself is the view with only that item.
const whereReads = (n, test) => !!n && typeof n === 'object' && ((n.k === 'name' && test(n.v)) || n.k === 'agg' || [n.l, n.r, n.e, ...(n.args || [])].some((x) => whereReads(x, test)));
function whatViewsShow(model, els, both = false) {
  const only = new Map(), taken = [];
  for (const e of els) {
    const row = rowOf(e), view = row && row.parentElement, rec = row && recordOf(model, row);
    if (!rec) { taken.push(e); continue; }
    if (!only.has(view)) { only.set(view, []); taken.push(view); }
    if (only.get(view) && !only.get(view).includes(rec)) only.get(view).push(rec);
  }
  const keep = new Set();
  let some = only.size > 0;
  const bare = new Set();
  for (const v of [...model.views, ...model.points, ...model.eaches]) {
    if (!v.coll || rowOf(v.el) || !taken.some((e) => e === v.el || e.contains(v.el))) continue;
    some = true;
    const shows = only.get(v.el) || seenIn(model, v);
    if (!shows.length && !v.ref && v.coll.containers[0] && !taken.some((e) => e.contains(v.coll.containers[0]))) bare.add(v.coll.containers[0]);
    // channels.shows goes through every channel, so the channels are what comes.
    const path = v.these?.f?.these?.name || v.place?.name || v.each?.list || '', first = path.includes('.') && !only.get(v.el) ? listFor(model, v.el, path.split('.')[0]) : null; // or by a name of its own: way: stages.legs
    for (const r of first?.records || shows) if (!taken.some((e) => e === r.el || e.contains(r.el))) keep.add(r.el);
  }
  // What is added in a copy that is the same as the original goes there, so there is a list to add it to.
  if (both) for (const b of taken.flatMap((e) => selfAndBelow(e, '[data-marble-do]'))) for (const g of stepsOf(b.getAttribute('data-marble-do'))) {
    const h = ownerHolderEl(b), r = h && recordOf(model, h), act = r?.coll.schema.acts?.get(g.verb);
    for (const n of g.verb === 'add' ? g.args.slice(0, 1) : (act?.sets || []).filter((s) => s.add).map((s) => s.list)) { const c = listFor(model, b, n)?.containers[0]; if (c && !taken.some((e) => e === c || e.contains(c) || c.contains(e))) { bare.add(c); some = true; } }
  }
  // What a row reads through a ref (team.short, who.name) is read through it here too.
  for (const v of model.views) {
    if (!v.coll || rowOf(v.el) || !taken.some((e) => e === v.el || e.contains(v.el))) continue;
    const row = viewRow(v.el), said = row ? selfAndBelow(row, '[data-marble-field], [data-marble-when]').map((x) => `${x.getAttribute('data-marble-field') || ''} ${x.getAttribute(WHEN) || ''}`).join(' ').replace(/'[^']*'/g, '') : '';
    for (const f of v.coll.schema.fields.values()) {
      if (f.type !== 'ref' || f.ast || !new RegExp(`(^|[^\\w.-])${f.name}[.]\\w`).test(said)) continue;
      const to = named(model, v.coll.scope, f.of);
      for (const r of only.get(v.el) || seenIn(model, v)) { const at = r.values[f.name], t = at && to?.records.find((x) => x.key === at || x.id === at); if (t && !taken.some((e) => e === t.el || e.contains(t.el))) { keep.add(t.el); some = true; } }
    }
  }
  // A list shown inside each row (what this speaker is stuck on), kept somewhere else on the page.
  for (const v of model.views) {
    if (!v.coll || rowOf(v.el) || !taken.some((e) => e === v.el || e.contains(v.el))) continue;
    const row = viewRow(v.el);
    for (const x of row ? selfAndBelow(row, '[data-marble-field]') : []) {
      const p = parsePlace(readAs(x.getAttribute('data-marble-field')).rest), c = p && !p.name.includes('.') && !v.coll.schema.fields.has(p.name) ? listFor(model, v.el, p.name) : null;
      if (!c?.containers?.[0] || c === v.coll || taken.some((e) => e.contains(c.containers[0]))) continue;
      let asks = null; try { asks = p.where ? whereAsked(model, v.el, c, p.where) : null; } catch { continue; }
      const on = only.get(v.el) || seenIn(model, v), hit = c.records.filter((r) => !asks || on.some((o) => { try { return truthy(evaluate(asks, scopeFrom(model, r, o, v.el))); } catch { return false; } }));
      some = true; bare.add(c.containers[0]);
      for (const r of hit) if (!taken.some((e) => e === r.el || e.contains(r.el))) keep.add(r.el);
    }
  }
  // A chart of days or hours counts what is in a list kept somewhere else: sum(orders.total where hour = at).
  // All it could count comes, and nothing it never would (an order not paid yet).
  for (const v of [...model.eaches, ...model.views]) {
    if (!v.rec || rowOf(v.el) || !taken.some((e) => e === v.el || e.contains(v.el))) continue;
    const row = viewRow(v.el), mine = new Map([...(v.coll?.schema.fields || []), ...(v.each ? [[v.each.name, {}]] : []), ...lets(row).map(([n]) => [n, {}])]);
    const counts = (x) => [...lets(x).map(([, c]) => c), x.hasAttribute('data-marble-field') && !isListEl(x) ? readAs(x.getAttribute('data-marble-field')).rest : null, x.getAttribute(WHEN)].filter(Boolean);
    for (const text of row ? selfAndBelow(row, `[data-marble-field], [${WHEN}], [${LET}]`).flatMap(counts) : []) {
      let ast = null; try { ast = parseExpr(text); } catch { continue; }
      for (const x of readsOf(model, ast, v.rec, mine)) {
        const c = x.list && !mine.has(x.name) ? listFor(model, v.el, x.name) : null, box = c?.containers?.[0];
        if (!box || c.from || taken.some((e) => e.contains(box))) continue;
        const own = (n) => (n.k === 'and' ? own(n.l).concat(own(n.r)) : [n]).filter((n) => !whereReads(n, (k) => !c.schema.fields.has(k.split('.')[0])));
        let asks = []; try { asks = x.where ? own(whereAsked(model, v.el, c, x.where)) : []; } catch { /* all of them, then */ }
        some = true; bare.add(box);
        for (const r of c.records) { let no = false; try { no = asks.some((a) => !truthy(evaluate(a, scopeFrom(model, r, v.rec, v.el)))); } catch { /* what cannot be told comes */ } if (!no && !taken.some((e) => e === r.el || e.contains(r.el))) keep.add(r.el); }
      }
    }
  }
  for (const x of workedFromHere(model, taken)) { some = true; keep.add(x); }
  for (const e of [...keep]) if ([...keep].some((o) => o !== e && o.contains(e))) keep.delete(e); // a stage brings its own legs
  return some ? { els: [...taken, ...keep], keep, only, bare } : null;
}
// A figure read through what is picked (open.monthly) that is worked out from
// something that can be changed here (the deposit) goes on being worked out, so
// what is picked comes too.
function workedFromHere(model, taken) {
  const out = new Set(), set = new Map(); // holder → the names a control here sets
  const all = (sel) => taken.flatMap((e) => selfAndBelow(e, sel)).filter((x) => !patternIn(x) && !rowOf(x));
  const ownerOf = (r, name) => { while (r && !hasField(r, name)) r = around(model, r); return r; };
  for (const x of all('input[data-marble-field], select[data-marble-field], textarea[data-marble-field]')) {
    const h = ownerHolderEl(x), n = x.getAttribute('data-marble-field'), r = h && ownerOf(recordOf(model, h), n);
    if (r) set.set(r.el, (set.get(r.el) || new Set()).add(n));
  }
  if (!set.size) return out;
  const rests = (r, name, seen = new Set()) => {
    const on = ownerOf(r, name), f = on?.coll.schema.fields.get(name), id = on && `${on.key ?? ''} ${name}`;
    if (!on || seen.has(id)) return false;
    if (set.get(on.el)?.has(name)) return true;
    seen.add(id);
    return !!f.ast && readsOf(model, f.ast, on).some((x) => !x.list && rests(x.rec, x.name, seen));
  };
  const look = (x, text) => {
    const h = ownerHolderEl(x), rec = h && recordOf(model, h);
    for (const m of rec && text ? text.replace(/'[^']*'/g, '').matchAll(/(?:^|[^\w.-])([a-z][\w-]*)\.([a-z][\w-]*)(?![\w.-])/g) : []) {
      const on = ownerOf(rec, m[1]), f = on?.coll.schema.fields.get(m[1]), to = f?.type === 'ref' && on.values[m[1]] ? named(model, on.coll.scope, f.of)?.records.find((t) => String(t.key) === String(on.values[m[1]])) : null;
      if (to?.coll.schema.fields.get(m[2])?.ast && !taken.some((e) => e === to.el || e.contains(to.el)) && rests(to, m[2])) out.add(to.el);
    }
  };
  for (const x of all('[data-marble-field]')) if (!isListEl(x) && !isViewEl(x)) look(x, readAs(x.getAttribute('data-marble-field')).rest);
  for (const x of all(`[${WHEN}]`)) look(x, x.getAttribute(WHEN));
  return out;
}
const cloneDecl = (d) => ({ kind: d.kind, fields: new Map(d.fields), rules: [...d.rules], locks: [...(d.locks || [])], events: [...(d.events || [])], acts: new Map(d.acts) });
const written = (v, f = null) => (f?.type === 'duration' && typeof v === 'number' ? saySpan(Math.round(v * 1000) / 1000) : v === null || v === undefined || v === false ? null : v === true ? '' : typeof v === 'number' ? String(Math.round(v * 1e9) / 1e9) : typeof v === 'object' ? v.iso ?? null : String(v));
// The declaration of a value written down where it used to be worked out.
const settledSpec = (f) => { const type = ['toggle', 'date', 'datetime', 'month', 'money', 'percent', 'number', 'rating'].includes(f.type) ? f.type : TYPES[f.type] === 'scalar' && f.type !== 'ref' && f.type !== 'refs' ? f.type : 'string'; return { type, ...(type === 'money' && f.currency && f.currency !== 'USD' ? { currency: f.currency } : {}), ...(type === 'choice' || type === 'tags' ? { options: f.options } : {}), ...(f.places !== null && f.places !== undefined ? { places: f.places } : {}), ...(f.as ? { as: f.as, ...(f.orElse !== null ? { orElse: f.orElse } : {}) } : {}), ...(f.short ? { short: true } : {}), ...(f.raw?.label ? { label: f.raw.label } : {}) }; };

function copyDeclared(model, els, opts = {}) {
  const doc = opts.doc || model.doc;
  const make = (tag) => doc.createElement(tag);
  const report = { part: null, from: null, carried: [], settled: [], kinds: [], dangling: [], wrapped: null };
  const el = els[0];
  const back = new Map();
  const cloneOf = (e) => {
    const c = e.cloneNode(true);
    const pair = (a, b) => { back.set(b, a); const ka = kids(a), kb = kids(b); for (let i = 0; i < ka.length && i < kb.length; i++) pair(ka[i], kb[i]); };
    pair(e, c);
    scrubPage(c, opts.pageOnly);
    // One day's row, taken by itself, is a part like any other.
    if (c.hasAttribute(EACH) && e.hasAttribute('data-marble-transient')) for (const a of [EACH, 'data-marble-transient']) c.removeAttribute(a);
    // What leaves says in full what it is, wherever the file says it once.
    for (const n of allEls(c)) if (n.hasAttribute('data-marble-part') && !declHere(n)) { const d = model.decls.get(kindOf(n)); if (d) n.setAttribute('data-marble-part', d.source); }
    return c;
  };
  const shell = (e, inner) => {
    // The frame, from the ones it sat in where they are there.
    const names = FRAME[e.localName] || (inSVG(e) ? ['svg'] : []);
    let out = inner;
    for (const n of [...names].reverse()) {
      const was = e.parentElement?.closest?.(n);
      const f = was ? was.cloneNode(false) : make(n);
      if (was) { back.set(f, was); scrubPage(f, opts.pageOnly); }
      for (const a of ['data-marble-part', 'data-marble-field', 'data-marble-key']) f.removeAttribute(a);
      for (const { name } of [...f.attributes]) if (name.startsWith('data-') && !name.startsWith('data-marble-')) f.removeAttribute(name);
      f.appendChild(out); out = f;
      // A row says what its columns are by the names over them, so those come too.
      if (n === 'table' && was) { const names = headOf(was, e); if (names) { f.insertBefore(names, f.firstChild); report.carried.push('the names of its columns'); } }
    }
    if (names.length) report.wrapped = names[0];
    return out;
  };

  let root, stateFrom = null, listed = null;
  const holderRec = (e) => recordOf(model, e);
  const items = els.every(isItemEl);
  // What each part of the copy stands for: the thing whose values it holds.
  const homes = [];
  const bares = [...(opts.seen?.bare || [])], beside = els.length === 1 && items && bares.some((c) => ownerHolderEl(c) === ownerHolderEl(el));
  const together = beside || els.length > 1 && !(items && els.every((e) => holderRec(e).coll === holderRec(el).coll));
  if (together) {
    root = gather(model, els, { make, cloneOf, shell, homes, report, back, bare: bares });
    stateFrom = homes[0]?.rec || null;
    for (const [c, src] of [...back]) if (opts.seen && isListEl(src) && [...opts.seen.keep].some((e) => ownerContainer(e) === src) && ![...opts.seen.els].some((e) => !opts.seen.keep.has(e) && ownerContainer(e) === src)) { let n = c; while (n.parentElement && n.parentElement !== root) n = n.parentElement; if (n.parentElement === root) n.setAttribute('hidden', ''); }
  } else
  if (items && els.length === 1 && !FRAME[el.localName] && !inSVG(el)) {
    // An item is a part already.
    root = cloneOf(el);
    root.setAttribute('data-marble-part', full(model, el));
  } else if (items) {
    listed = holderRec(el).coll;
    const cont = ownerContainer(el);
    const list = cont.cloneNode(false);
    scrubPage(list, opts.pageOnly);
    back.set(list, cont);
    for (const e of [...els].sort((a, b) => listed.records.indexOf(holderRec(a)) - listed.records.indexOf(holderRec(b)))) { const c = cloneOf(e); c.setAttribute('data-marble-part', full(model, e)); list.appendChild(c); }
    for (const t of kids(cont).filter((x) => x.localName === 'template')) list.appendChild(t.cloneNode(true));
    root = list;
  } else if (isListEl(el)) {
    listed = collectionOf(model, el);
    root = cloneOf(el);
  } else if (isPartEl(el)) {
    root = cloneOf(el);
    root.setAttribute('data-marble-part', full(model, el));
  } else {
    const row = recordsIn(el).find((x) => !el.contains(ownerContainer(x)));
    if (row) {
      // What holds some of a list's items, without the list, is that list here.
      listed = recordOf(model, row).coll;
      root = cloneOf(el);
      root.setAttribute('data-marble-field', listed.name);
      const seed = kids(ownerContainer(row)).find((x) => x.localName === 'template');
      if (seed) root.appendChild(seed.cloneNode(true));
    } else {
      // Something inside a part: a part of the same kind, holding what it reads.
      stateFrom = holderRec(el);
      let c = cloneOf(el);
      if (c.hasAttribute('data-marble-field') || VOID.has(c.localName) || FRAME[c.localName] || inSVG(el)) {
        c = shell(el, c);
        if (c.hasAttribute('data-marble-field') || VOID.has(c.localName)) { const w = make(BLOCK.has(c.localName) ? 'div' : 'span'); w.appendChild(c); c = w; report.wrapped = 'span'; }
      }
      root = c;
      // A view that shows nothing yet still has the list it asks, with nothing in it.
      for (const from of opts.seen?.bare || []) if (ownerHolderEl(from) === stateFrom.el) { const list = cloneEmpty(from); list.setAttribute('hidden', ''); scrubPage(list, opts.pageOnly); back.set(list, from); root.appendChild(list); }
      holdWhatItReads(model, root, stateFrom, back, homes);
      const src = stateFrom.coll;
      report.carried.push(`the values of ${src.single ? `the part "${src.path}"` : `${/^[aeiou]/.test(src.kind) ? 'an' : 'a'} ${src.kind} of "${src.name}"`}`);
    }
  }
  if (listed) {
    // A list is held by a part that says so.
    const list = root;
    for (const t of kids(list)) if (t.localName === 'template') for (const s of kids(t.content || t)) if (s.hasAttribute('data-marble-part') && !declOn(s) && listed.decl) s.setAttribute('data-marble-part', listed.decl.source);
    root = shell(listed.containers[0], root);
    if (root === list) { root = make(inlineTag(list) ? 'span' : 'div'); root.appendChild(list); report.wrapped = 'list'; }
    const kept = listed.parentRec?.coll.schema.fields.get(listed.field)?.raw;
    root.setAttribute('data-marble-part', formatDecl({ kind: listed.name, fields: new Map([[listed.name, { type: 'records', list: listed.kind, ...(kept?.order ? { order: kept.order } : {}), ...(kept?.keep ? { keep: kept.keep } : {}) }]]) }));
  }
  // A list on its own is not in the column it was in: what it asked of that is so of all that is in it.
  if (listed) for (const n of selfAndBelow(root, '[data-marble-field]')) {
    const text = n.getAttribute('data-marble-field'), w = back.has(n) && isListEl(back.get(n)) && collectionOf(model, back.get(n)) === listed ? parsePlace(text)?.where : null;
    if (!w || !/\bparent\./.test(w)) continue;
    const all = andsOf(w);
    if (!all) continue;
    const stay = all.filter((x) => !/\bparent\./.test(x));
    n.setAttribute('data-marble-field', text.replace(stay.length ? w : ` where ${w}`, () => stay.join(' and ')));
  }
  if (opts.name && !root.getAttribute('data-marble-part').startsWith(opts.name)) root.setAttribute('data-marble-part', root.getAttribute('data-marble-part').replace(/^[^\s{]+/, opts.name));

  const usedKinds = new Set(selfAndBelow(root, '[data-marble-kind]').map((x) => x.getAttribute('data-marble-kind')));
  for (const k of usedKinds) {
    const defs = model.kinds.get(k) || [];
    report.kinds.push(k);
    if (!defs.length || selfAndBelow(root, KIND_DEF).some((d) => d.getAttribute('data-marble-defines') === k)) continue;
    root.appendChild(defs[0].cloneNode(true));
    report.carried.push(`the kind "${k}"`);
  }

  // What a new one is made from may be said once for many lists (the sections of every
  // chapter), outside the one that was taken: it comes along, once.
  const blank = new Set(allEls(root).filter((x) => x.localName === 'template').flatMap((t) => seedsIn({ children: [t] })).map(kindOf));
  for (const n of selfAndBelow(root, '[data-marble-field]')) {
    const src = back.get(n), from = src && isListEl(src) ? collectionOf(model, src) : null, seed = from?.v2 && from.seed;
    if (!seed || from.records.some((r) => r.el === seed) || src.contains(seed) || from.kinds?.length > 1 || blank.has(kindOf(seed))) continue;
    blank.add(kindOf(seed));
    const box = make('div'), c = seed.cloneNode(true); box.innerHTML = '<template></template>'; const t = kids(box)[0]; // read, so it has its insides wherever this runs
    scrubPage(c, opts.pageOnly); for (const x of selfAndBelow(c, '[data-marble-id]')) x.removeAttribute('data-marble-id');
    c.setAttribute('data-marble-part', full(model, seed)); (t.content || t).appendChild(c); n.appendChild(t);
  }
  bringDrawings(model.doc || doc, root, make);
  for (const [view, recs] of opts.seen?.only || []) {
    const c = [...back.keys()].find((x) => back.get(x) === view);
    if (!c) continue;
    for (const r of recs) { const n = [...back.keys()].find((x) => back.get(x) === r.el); if (n && !n.hasAttribute('data-marble-key')) n.setAttribute('data-marble-key', r.id); }
    c.setAttribute('data-marble-field', `${recs[0].coll.name} where ${recs.map((r) => `key = '${r.key || r.id}'`).join(' or ')}`);
  }
  const box = make('div');
  box.appendChild(root);
  if (!homes.length) homes.push({ root, rec: !listed && back.has(root) && isHolderEl(back.get(root)) ? holderRec(back.get(root)) : null, list: listed ? { name: listed.name, el: listed.containers.find((x) => els.length === 1 ? x === el : false) || null } : null });
  const brought = bringInputs(model, box, { back, root, homes, report, styled: opts.styled });
  settleDeclared(model, box, { back, stateFrom: stateFrom || listed?.parentRec || null, root, report, homes });

  if (opts.history === false) for (const t of qsa(root, 'template[data-marble-versions]')) t.remove();
  const srcId = (listed && els.length > 1 ? ownerContainer(el) : el).getAttribute('data-marble-id');
  const linked = opts.link === false ? 0 : sayWhereFrom(model, { homes, brought, back, root, keep: opts.seen?.keep, page: opts.from || null, way: opts.link || 'was' });
  if (linked && (opts.link === 'with' || opts.link === 'from')) agreeNow(readModel(box, { me: model.me }), model);
  // What is mine in a copy that follows is whose it was, whoever reads it there.
  const whose = opts.link === 'from' && meAt(model, el);
  if (whose && allEls(root).some((n) => ['data-marble-part', 'data-marble-field', 'data-marble-when'].some((a) => /\bme\b/.test(n.getAttribute(a) || '')))) root.setAttribute('data-marble-me', whose);
  for (const n of allEls(root)) n.removeAttribute('data-marble-id');
  const from = opts.from ? `${opts.from}${srcId ? `#${srcId}` : ''}` : srcId ? `#${srcId}` : null;
  if (from && !root.hasAttribute(LINK) && !linked) root.setAttribute(LINK, sayWay({ way: 'was', page: opts.from || null, id: srcId, field: null }));
  report.together = together ? kids(root).filter((x) => x.localName !== 'script') : null;
  report.from = from;
  report.part = kindOf(root);
  report.check = validate(readModel(box, { me: model.me }));
  box.removeChild ? box.removeChild(root) : root.remove();
  // The rows a view had, for as long as somebody reads how they look.
  const showRows = () => {
    const put = [];
    for (const [c, src] of [...back]) {
      if (!root.contains(c) || !isViewEl(src)) continue;
      const mine = opts.seen?.only.get(src)?.map((r) => r.id);
      for (const row of kids(src).filter((x) => x.hasAttribute(ROW) && (!mine || mine.includes(x.getAttribute(ROW)))).slice(0, 12)) {
        const n = row.cloneNode(true), pair = (a, b) => { back.set(b, a); const ka = kids(a), kb = kids(b); for (let i = 0; i < ka.length && i < kb.length; i++) pair(ka[i], kb[i]); };
        pair(row, n);
        for (const x of qsa(n, '[data-marble-drawn], [data-marble-layer]')) x.remove();
        c.appendChild(n); put.push(n);
      }
    }
    return () => { for (const n of put) n.remove(); };
  };
  return { html: root.outerHTML.replace(BARE, '$1'), root, sources: back, showRows, ...report };
}
const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'section', 'article', 'aside', 'figure', 'blockquote', 'pre', 'ul', 'ol', 'dl', 'table', 'header', 'footer', 'form', 'fieldset', 'details', 'main', 'nav', 'hr', 'li']);
const full = (model, el) => { const d = declFor(model, el); return declHere(el) || !d ? el.getAttribute('data-marble-part') : d.source; };
const inlineTag = (el) => el.localName === 'span';
function scrubPage(root, extra = []) {
  const names = new Set([...PAGE_ONLY_ATTRS, ...(extra || [])]);
  const walk = (n) => {
    for (const c of kids(n)) { if (c.hasAttribute('data-marble-transient')) { c.remove(); continue; } walk(c); }
    unrange(n);
    dropDrawnStyle(n);
    for (const a of names) n.removeAttribute(a);
    n.removeAttribute(BOTH);
    if (n.hasAttribute('data-marble-points')) { n.removeAttribute('points'); n.removeAttribute('d'); }
    forgetAgreed(n);
    const was = n.getAttribute('class');
    if (was) { const kept = was.split(/\s+/).filter((c) => c && !c.startsWith('marble-')).join(' '); if (kept !== was) { if (kept) n.setAttribute('class', kept); else n.removeAttribute('class'); } }
  };
  walk(root);
}

// What was asked of the part around is asked of this one. In "count(cards where
// stage = parent.key)" parent is the one asking, which is still here, so there it
// takes two to reach what was around it.
function withoutParent(text) {
  const open = [];
  let out = '';
  for (const t of text.match(/'[^']*'|"[^"]*"|(?:parent\.)+|[\w-]+|\s+|./g) || []) {
    if (t === '(') open.push(0); else if (t === ')') open.pop(); else if (t === 'where' && open.length) open[open.length - 1] = 1;
    const ups = /^(?:parent\.)+$/.test(t) ? t.length / 7 : 0, deep = open.reduce((n, x) => n + x, 0);
    out += ups > deep ? 'parent.'.repeat(ups - 1) : t;
  }
  return out;
}
// a and (b or c) and d: a | (b or c) | d. Nothing where an "or" joins them.
function andsOf(text) {
  const out = ['']; let deep = 0;
  for (const t of text.match(/'[^']*'|"[^"]*"|[\w-]+|\s+|./g) || []) {
    if (t === '(') deep += 1; else if (t === ')') deep -= 1;
    if (!deep && t === 'or') return null;
    if (!deep && t === 'and') out.push(''); else out[out.length - 1] += t;
  }
  return out.map((x) => x.trim()).filter(Boolean);
}
// All that is shown and asked in it, also by what its rows are made from.
function saidIn(root) {
  const out = [], go = (n) => { for (const x of selfAndBelow(n, '[data-marble-field], [data-marble-when], template')) { out.push(x.getAttribute('data-marble-field') || '', x.getAttribute(WHEN) || ''); if (x.content) for (const c of kids(x.content)) go(c); } };
  go(root);
  return out.join(' ; ').replace(/'[^']*'/g, '');
}

// What a copy still reads that stayed behind is written into it as it read
// when it was copied, in its declaration and on its elements.
function settleDeclared(model, box, { back, stateFrom, root, report, homes = [] }) {
  const sourceOf = (r) => homes.find((h) => h.root === r.el && h.rec)?.rec || (r.el === root && stateFrom ? stateFrom : back.has(r.el) && isHolderEl(back.get(r.el)) ? recordOf(model, back.get(r.el)) : null);
  const rewrite = (coll, fn, only = null) => {
    const seeds = coll.containers.flatMap(seedsIn), every = coll.records.map((r) => r.el).concat(seeds);
    // A reply holds replies: what a new one is made from is in what it is made from.
    const inSeeds = (el) => { for (const t of qsa(el, 'template')) for (const e of qsa(t.content || t, '[data-marble-part]')) { if (kindOf(e) === coll.kind && !every.includes(e)) every.push(e); if (t.content) inSeeds(e); } };
    for (const e of seeds) inSeeds(e);
    // And a frame in what a new team is made from is a frame, where the teams are what came.
    inSeeds(root);
    for (const kind of coll.kinds || [null]) {
    if (only && kind && kind !== only) continue;
    const els = kind ? every.filter((e) => kindOf(e) === kind) : every;
    const was = els.map(declOn).find(Boolean);
    if (!was) continue;
    const next = cloneDecl(was);
    fn(next);
    if (kind) for (const n of [...next.fields.keys()]) if (!was.fields.has(n)) next.fields.delete(n);
    const text = formatDecl(next);
    for (const e of els) e.setAttribute('data-marble-part', saidOn(e, next) || text);
    }
  };
  // An empty list of a kind is read as the original reads the kind.
  const kindAt = (kind) => { const go = (l) => { for (const c of l) { if (c.v2 && (c.kind === kind || c.kinds?.includes(kind))) return c; for (const r of c.records) { const q = go(Object.values(r.sub)); if (q) return q; } } return null; }; return kind ? go(model.list) : null; };
  let cm = readModel(box, { me: model.me });
  const place = (coll) => (coll.single ? coll.kind : `${coll.name}`);
  // Refs into a list left behind read as the title they showed.
  let changed = false;
  for (const coll of allCollections(cm)) {
    if (!coll.v2) continue;
    for (const f of [...coll.schema.fields.values()]) {
      if (f.type !== 'ref' && f.type !== 'refs') continue;
      let target = named(cm, coll.scope, f.of);
      if (f.calc) continue; // worked out: here still, or written down below as the name it read
      const keyed = (r) => String(r.values[f.name] || '').split(/\s+/).filter(Boolean);
      // Some of the list it points into came along, and not the one it points at.
      if (target && coll.records.some((r) => keyed(r).some((k) => !target.records.some((x) => x.key === k || x.id === k)))) { const s = coll.records.map((r) => sourceOf(r)?.coll.schema.fields.get(f.name)).find(Boolean); if (s && choicesFrom(model, s)) target = null; else if (f.look) { for (const r of coll.records) { const on = keyed(r).filter((k) => target.records.some((x) => x.key === k || x.id === k)); if (on.length) r.el.setAttribute(`data-${f.name}`, on.join(' ')); else { r.el.removeAttribute(`data-${f.name}`); r.values[f.name] = null; } } } else target = null; }
      // Only some of what it could point at came along. It can still be set to the
      // others, so it is a choice of all of them, unless something here reads
      // through it to the one it points at.
      if (target && !target.records.some((r) => !back.has(r.el))) {
        const s = coll.records.map((r) => sourceOf(r)?.coll.schema.fields.get(f.name)).find(Boolean), all = s && choicesFrom(model, s, coll.records.map(sourceOf).filter(Boolean));
        const through = new RegExp(`(^|[^\\w.-])${f.name}\\.`), reads = allCollections(cm).some((c) => [...c.schema.fields.values()].some((g) => g.calc && through.test(g.calc))) || cm.outputs.some((o) => through.test(o.expr || '')) || cm.views.some((v) => v.ref?.f.name === f.name) || through.test(saidIn(root));
        if (all && all.length > target.records.length && !reads) target = null;
      }
      if (target) {
        // A key that is an id does not survive the copy; give the record a key.
        for (const r of coll.records) {
          const keys = keyed(r).map((k) => {
            if (target.records.some((x) => x.key === k)) return k;
            const hit = target.records.find((x) => x.id === k);
            if (!hit) { report.dangling.push(`${place(coll)} › ${f.name}: "${k}"`); return k; }
            const key = hit.key || randomKey();
            hit.key = key; hit.el.setAttribute('data-marble-key', key);
            return key;
          });
          if (keys.length) r.el.setAttribute(`data-${f.name}`, keys.join(' '));
        }
        continue;
      }
      // One of a list that stayed behind is still one of the same few: the
      // names it could be come along, so it can still be changed.
      const bare = !coll.records.length && kindAt(coll.kind);
      const srcf = coll.records.map((r) => sourceOf(r)?.coll.schema.fields.get(f.name)).find(Boolean) || (bare && bare.schema?.fields.get(f.name)) || f;
      const names = choicesFrom(model, srcf, coll.records.map(sourceOf).filter(Boolean));
      if (names?.length > 1) { // one name is no choice: it is said in words
        for (const r of coll.records) { const v = r.values[f.name], hit = v && String(v).split(/\s+/).map((x) => names.find((o) => o.value === x || o.id === x)?.value).filter(Boolean); if (hit?.length) r.el.setAttribute(`data-${f.name}`, hit.join(' ')); }
        report.settled.push({ what: `${place(coll)} › ${f.name}`, was: `ref ${f.of}`, now: `one of ${names.length} names` });
        rewrite(coll, (d) => { if (!d.fields.has(f.name)) return; const { of, type, withIt, ...rest } = d.fields.get(f.name); d.fields.set(f.name, { ...rest, ...(f.required || srcf.type === 'refs' ? {} : { none: true }), type: srcf.type === 'refs' ? 'tags' : 'choice', options: names.map(({ value, label }) => ({ value, label })) }); });
        changed = true;
        continue;
      }
      for (const r of coll.records) {
        const v = r.values[f.name];
        if (!v) continue;
        const src = sourceOf(r);
        const shown = src ? display(src.coll.schema.fields.get(f.name) || f, v, model) : v;
        r.el.setAttribute(`data-${f.name}`, shown);
        report.settled.push({ what: `${place(coll)} › ${f.name}`, was: v, now: shown });
      }
      rewrite(coll, (d) => { d.fields.set(f.name, { type: 'string', ...(f.raw?.label ? { label: f.raw.label } : {}) }); });
      changed = true;
    }
  }
  if (changed) cm = readModel(box, { me: model.me });
  // Worked-out fields, then rules and acts, that read outside. What is worked out
  // from one that had to be written down can often still be worked out, so the
  // first to fail are written down, and the rest are asked again.
  const whence = (coll) => { const srcs = coll.records.map(sourceOf); return { srcs, srcColl: srcs.find(Boolean)?.coll || (!coll.records.length && back.get(coll.containers?.[0]) && collectionOf(model, back.get(coll.containers[0]))) || null }; };
  // What it pointed at stayed behind, so nothing is read through it here.
  const cutBy = (coll, srcColl) => { const cut = srcColl ? [...srcColl.schema.fields.values()].filter((g) => g.type === 'ref' && coll.schema.fields.has(g.name) && coll.schema.fields.get(g.name).type !== 'ref').map((g) => new RegExp(`(^|[^\\w.-])${g.name}\\.`)) : []; return (t) => cut.some((re) => re.test(t || '')); };
  // price: money, default service.price, and the service stays behind: what it stood at is its own now.
  let own = false;
  for (const coll of allCollections(cm)) {
    if (!coll.v2) continue;
    const { srcs, srcColl } = whence(coll);
    for (const f of srcColl?.schema.fields.values() || []) {
      const by = f.startsBy?.includes('.') ? f.startsBy.split('.')[0] : null, to = by && coll.schema.fields.get(by);
      if (!by || (to?.type === 'ref' && named(cm, coll.scope, to.of))) continue;
      coll.records.forEach((r, i) => { const v = srcs[i]?.values[f.name]; if (v !== null && v !== undefined && !r.el.hasAttribute(`data-${f.name}`)) r.el.setAttribute(`data-${f.name}`, v); });
      rewrite(coll, (d) => { const g = d.fields.get(f.name); if (g) { const { default: _, ...rest } = g; d.fields.set(f.name, rest); } }); own = true;
    }
  }
  if (own) cm = readModel(box, { me: model.me });
  for (let round = 0; round < 9; round += 1) {
    const read = [], sayKind = (x) => `${x.kind || x.coll.kind} ${x.f.name} ${x.f.calc}`;
    for (const coll of allCollections(cm)) {
      if (!coll.v2) continue;
      const { srcs, srcColl } = whence(coll);
      const through = cutBy(coll, srcColl);
      for (const [f, kind] of [...coll.schema.fields.values()].flatMap((f) => (f.each ? [...f.each].map(([k, own]) => [own, k]) : [[f, f.only && f.only.size === 1 ? [...f.only][0] : null]]))) {
        if (!f.calc || !f.ast) continue;
        const pairs = coll.records.map((r, i) => [r, i]).filter(([r]) => (kind ? r.kind === kind : isOf(r, f))).map(([r, i]) => {
          let a = null, b;
          try { a = srcs[i] ? calc(model, fieldFor(srcs[i], srcs[i].coll.schema.fields.get(f.name))?.ast || f.ast, srcs[i]) : null; } catch { a = null; }
          try { b = calc(cm, f.ast, r); } catch { b = Symbol('unread'); }
          return [r, a, b];
        });
        const out = leansOut(f.ast, coll, srcColl, cm, model) || through(f.calc) || (f.type === 'ref' && !named(cm, coll.scope, f.of));
        read.push({ coll, f, kind, pairs, srcColl, lost: out || !pairs.every(([, a, b]) => typeof b !== 'symbol' && sameValue(a, b)) });
      }
    }
    // A kind is one kind: written down for the lines of one order, it is for those of every order.
    const gone = new Set(read.filter((x) => x.lost).map(sayKind)), lost = read.filter((x) => gone.has(sayKind(x)));
    if (!lost.length) break;
    const first = lost.filter((x) => !lost.some((y) => y.f.name !== x.f.name && new RegExp(`(^|[^\\w-])${y.f.name}(?![\\w-])`).test(x.f.calc)));
    for (const { coll, f, kind, pairs, srcColl } of first.length ? first : lost) {
      const sf = (kind && srcColl ? fieldFor({ kind }, srcColl.schema.fields.get(f.name)) : srcColl?.schema.fields.get(f.name)) || f;
      for (const [r, a] of pairs) { const v = sf.type === 'ref' && a !== null && a !== undefined ? display(sf, typeof a === 'object' ? a.key ?? a.id ?? null : String(a), model) || null : written(a, sf); if (v === null) r.el.removeAttribute(`data-${f.name}`); else r.el.setAttribute(`data-${f.name}`, v); }
      // A new one has none of what stayed behind: no notes, no rounds.
      const s = settledSpec(sf), none = f.ast?.k === 'agg' && /^(?:count|sum)$/.test(f.ast.fn) && (s.type === 'string' ? !sf.type || sf.type === 'string' : /^(?:number|money|duration)$/.test(s.type));
      rewrite(coll, (d) => { d.fields.set(f.name, none ? { ...s, type: s.type === 'string' ? 'number' : s.type, default: '0' } : s); }, kind);
      report.settled.push({ what: `${place(coll)} › ${f.name}`, was: f.calc, now: pairs.length === 1 ? formatWorked(pairs[0][1], sf, model) : 'the values they had' });
    }
    cm = readModel(box, { me: model.me });
  }
  for (const coll of allCollections(cm)) {
    if (!coll.v2) continue;
    const { srcColl } = whence(coll);
    const lean = (ast) => ast && leansOut(ast, coll, srcColl, cm, model);
    const through = cutBy(coll, srcColl);
    const lostRules = coll.schema.rules.filter((r) => lean(r.ast) || through(r.test));
    const lostActs = [...(coll.schema.acts?.values() || [])].filter((a) => lean(a.whenAst) || through(a.when) || a.sets.some((s) => lean(s.ast) || through(s.expr) || (s.given || []).some(([, , x]) => lean(x))));
    const first = coll.records[0]?.el || (srcColl && seedsIn(coll.containers?.[0])[0]), kindDecl = first && declOn(first);
    // A step that changes something which stayed behind has nothing to change here.
    const held = (f) => isList(f) && !(f.type === 'these' && !f.fields); // some of a list that is not here is no list
    const nowhere = (s) => { const up = chainOf(cm, coll); return s.self ? false : s.list ? !(held(fieldIn(up, s.list.split('.')[0])) || named(cm, coll.scope, s.list.split('.').pop())) : through(s.field) || (!kindDecl.fields.has(s.field) && !fieldIn(up, s.field.replace(/^(?:parent\.)+/, ''))); };
    const missing = kindDecl ? [...kindDecl.acts.values()].filter((a) => a.sets.some(nowhere)) : [];
    // The rest of the act still goes: paying is still paid, without the seats it counted.
    const trimmed = new Map();
    for (const a of missing) {
      const read = coll.schema.acts?.get(a.name), rest = a.sets.filter((s) => !nowhere(s));
      if (!read || (a.turns?.length || 1) > 1 || !rest.some((s) => !s.list) || lean(read.whenAst) || through(a.when)) continue;
      const reads = read.sets.filter((s, i) => !nowhere(a.sets[i] || s));
      if (reads.some((s) => lean(s.ast) || through(s.expr) || (s.given || []).some(([, , x]) => lean(x)))) continue;
      trimmed.set(a.name, { ...a, sets: rest });
    }
    if (lostRules.length || lostActs.length || missing.length) {
      const gone = new Set([...lostActs, ...missing].map((a) => a.name).filter((n) => !trimmed.has(n)));
      rewrite(coll, (d) => { d.rules = d.rules.filter((r) => !lostRules.some((x) => x.test === r.test && x.says === r.says)); for (const n of gone) d.acts.delete(n); for (const [n, a] of trimmed) if (d.acts.has(n)) d.acts.set(n, a); d.events = (d.events || []).filter((e) => !gone.has(e.act)); });
      for (const r of lostRules) report.settled.push({ what: `the rule "${r.says}"`, was: r.test, now: 'left behind: it reads what is around the original' });
      for (const n of trimmed.keys()) report.settled.push({ what: `the act "${n}"`, now: 'changes only what is in the copy' });
      for (const n of gone) report.settled.push({ what: `the act "${n}"`, now: 'left behind: it reads or sets what is not in the copy' });
      for (const r of coll.records) for (const b of qsa(r.el, '[data-marble-do]')) if (ownerHolderEl(b) === r.el && gone.has(parseDo(b.getAttribute('data-marble-do')).verb)) { b.removeAttribute('data-marble-do'); b.setAttribute('disabled', ''); }
      // So does a button in what a view draws for each of them.
      for (const v of srcColl && gone.size ? model.views : []) if (v.coll === srcColl) for (const n of selfAndBelow(root, '[data-marble-field]')) {
        const row = back.get(n) === v.el ? viewRow(n) : null;
        for (const b of row ? selfAndBelow(row, '[data-marble-do]') : []) if (gone.has(parseDo(b.getAttribute('data-marble-do')).verb)) { b.removeAttribute('data-marble-do'); b.setAttribute('disabled', ''); }
      }
    }
  }
  cm = readModel(box, { me: model.me });
  // Values drawn on the page that the copy cannot work out itself.
  const settle = (e, text, was) => {
    e.textContent = text;
    e.removeAttribute('data-marble-field');
    e.setAttribute('data-marble-settled', was);
    report.settled.push({ what: was, now: text });
  };
  const outOf = new Map(model.outputs.map((o) => [o.el, o]));
  const showOf = new Map(model.shows.map((s) => [s.el, s]));
  const at = (o) => (o.recEl ? recordOf(model, o.recEl) : null);
  const known = (f) => !!f && !(f.type === 'these' && !f.fields);
  for (const out of cm.outputs) {
    const src = outOf.get(back.get(out.el));
    if (!src || !src.ast || !out.ast || !out.v2) continue;
    let a, b;
    try { a = calc(model, src.ast, at(src), null, src.el); } catch { a = null; }
    try { b = calc(cm, out.ast, out.recEl ? recordOf(cm, out.recEl) : null, null, out.el); } catch { b = Symbol('unread'); }
    // None of a list that is not here is no answer, even where there were none.
    const on = out.recEl && recordOf(cm, out.recEl), missing = (n) => !!n && typeof n === 'object' && ((n.k === 'agg' && !n.series && !/^(#|parent\.)/.test(n.path) && !/^(before|after)\b/.test(n.path) && !known(fieldIn(on ? chainOf(cm, on.coll) : null, n.path.split('.')[0])) && !named(cm, out.scope || null, n.path.split('.')[0])) || [n.l, n.r, n.e, ...(n.args || [])].some(missing));
    if (typeof b !== 'symbol' && sameValue(a, b) && !missing(out.ast)) continue;
    settle(out.el, formatWorked(a, src.shape, model), out.expr);
  }
  // What a panel waited for stayed behind: it is as it was seen, or not there.
  const whenOf = new Map(model.whens.map((w) => [w.el, w]));
  for (const w of cm.whens) {
    const src = whenOf.get(back.get(w.el));
    if (!src) continue;
    const was = shownNow(model, src), rec = w.recEl ? recordOf(cm, w.recEl) : null;
    if (!(rec && leansOut(w.ast, rec.coll, src.recEl ? recordOf(model, src.recEl)?.coll : null, cm, model)) && shownNow(cm, w) === was) continue;
    if (was) w.el.removeAttribute(WHEN); else w.el.remove();
  }
  // Some of a list that stayed behind is some of nothing here.
  for (const coll of allCollections(cm)) for (const f of coll.v2 ? coll.schema.fields.values() : []) if (f.type === 'these' && !f.fields) rewrite(coll, (d) => { d.fields.delete(f.name); });
  for (const { el: e, text, control } of cm.lost) {
    const from = back.get(e);
    if (!from) continue;
    if (control) { e.removeAttribute('data-marble-field'); e.setAttribute('disabled', ''); report.dangling.push(`a control for "${text}"`); continue; }
    const src = outOf.get(from), show = showOf.get(from);
    if (src?.ast) { let a = null; try { a = calc(model, src.ast, at(src), null, src.el); } catch { /* */ } settle(e, formatWorked(a, src.shape, model), text); } else if (show) settle(e, display(show.f, show.rec.values[show.f.name], model), text);
  }
}

// ------------------------------------------------------------ what a copy brings along
// The names an expression reads around it, as { name, rec, list }: `rec` is
// where the looking starts, and `list` says the name is a list being added up.
function readsOf(model, ast, rec, rows = null, out = []) {
  if (!ast || typeof ast !== 'object') return out;
  if (ast.series) { for (const x of seriesReads(ast)) { if (x.k === 'name' && !ast.series.to && x === ast.series.from) readsOf(model, { k: 'agg', fn: 'count', path: x.v, where: null }, rec, rows, out); else readsOf(model, x, rec, rows, out); } return out; }
  if (ast.k === 'name' || ast.k === 'agg') {
    const path = ast.k === 'name' ? ast.v : ast.path;
    if (!path.startsWith('#')) {
      const bits = path.split('.');
      let from = rec, up = false;
      while (bits[0] === 'parent' && bits.length > 1) { bits.shift(); up = true; if (!rows) from = from && around(model, from); }
      if (up || !rows?.has(bits[0])) out.push({ name: bits[0], rec: from, ...(ast.k === 'agg' && ast.where && bits.length < 3 ? { where: ast.where } : {}), list: ast.k === 'agg', up: up && !rows, over: up });
      if (ast.k === 'agg' && ast.where) {
        let r = from, f = null;
        while (r && !(f = r.coll.schema.fields.get(bits[0]))) r = around(model, r);
        readsOf(model, ast.where, rec, f?.fields || (f?.type === 'records' && r.sub[bits[0]]?.schema.fields) || named(model, rec?.coll.scope || null, bits[0])?.schema.fields || new Map(), out);
      }
    }
  }
  for (const k of ['l', 'r', 'e']) readsOf(model, ast[k], rec, rows, out);
  for (const a of ast.args || []) readsOf(model, a, rec, rows, out);
  return out;
}
const specOf = (model, rec, name) => (rec.coll.single ? declFor(model, rec.el) : rec.coll.decls?.get(rec.kind) || rec.coll.decl)?.fields.get(name) || rec.coll.schema.fields.get(name)?.raw || { type: rec.coll.schema.fields.get(name)?.type || 'string' };
// Something inside a part becomes a part of the same kind, holding the words
// and lists that are in it. The values it reads are brought in next.
function holdWhatItReads(model, root, rec, back, homes) {
  const src = rec.coll, decl = src.single ? declFor(model, rec.el) : src.decls?.get(rec.kind) || src.decl;
  const next = { kind: decl?.kind || src.kind || 'part', fields: new Map(), rules: [], acts: new Map() };
  const places = selfAndBelow(root, '[data-marble-field]').filter((x) => back.has(x) && ownerHolderEl(back.get(x)) === rec.el);
  for (const [name, spec] of decl?.fields || []) {
    if (spec.type === 'records') { if (places.some((x) => isListEl(back.get(x)) && parsePlace(x.getAttribute('data-marble-field'))?.name === name)) next.fields.set(name, spec); }
    else if (!spec.calc && TYPES[spec.type] !== 'scalar' && places.some((x) => rec.words[name] === back.get(x))) next.fields.set(name, spec);
  }
  root.setAttribute('data-marble-part', decl ? formatDecl(next) : next.kind);
  homes.push({ root, rec, inside: true, decl });
}
// Icons and pieces are often drawn once and used by name (<use href="#knight">,
// fill="url(#sky)"). What is used here and drawn elsewhere on the page comes too.
function bringDrawings(doc, root, make) {
  const asked = (html) => [...html.matchAll(/(?:href=["']#|url\((?:&quot;|["'])?#)([\w-]+)/g)].map((m) => m[1]);
  const has = new Set(selfAndBelow(root, '[id]').map((e) => e.getAttribute('id'))), got = [], todo = asked(root.outerHTML);
  while (todo.length && got.length < 200) {
    const id = todo.pop();
    if (has.has(id)) continue;
    has.add(id);
    const at = doc.querySelector(`[id="${id}"]`);
    if (!at || !inSVG(at)) continue;
    got.push(at.cloneNode(true)); todo.push(...asked(at.outerHTML));
  }
  if (!got.length) return;
  const host = make('span');
  host.innerHTML = '<svg aria-hidden="true" width="0" height="0" style="position: absolute"><defs></defs></svg>';
  const svg = host.firstElementChild || kids(host)[0], defs = kids(svg)[0];
  for (const e of got) { e.removeAttribute('data-marble-id'); for (const x of qsa(e, '[data-marble-id]')) x.removeAttribute('data-marble-id'); defs.appendChild(e); }
  root.appendChild(inSVG(root) ? defs : svg);
}
const cloneEmpty = (list) => { const c = list.cloneNode(false); for (const t of kids(list)) if (t.localName === 'template') c.appendChild(t.cloneNode(true)); return c; };
// The names over a table's columns, as words, for rows that leave without them.
function headOf(table, row) {
  const own = (x) => x.closest('table') === table, h = qsa(table, 'tr').find((r) => own(r) && !r.contains(row) && !isItemEl(r) && !r.closest('template') && kids(r).length > 1 && kids(r).filter((c) => c.localName === 'th').length >= kids(r).length - 1 && kids(r).every((c) => c.localName === 'th' || !c.textContent.trim()));
  if (!h || qsa(h, '[data-marble-part]').length) return null;
  const doc = table.ownerDocument, head = doc.createElement('thead'), tr = doc.createElement('tr');
  for (const c of kids(h)) {
    const x = doc.createElement(c.localName);
    for (const a of ['class', 'scope', 'colspan', 'style']) if (c.hasAttribute(a)) x.setAttribute(a, c.getAttribute(a));
    x.textContent = Array.from(c.childNodes).filter((k) => k.nodeType === 3 || (k.nodeType === 1 && !k.hasAttribute('data-marble-transient') && k.localName !== 'input' && k.localName !== 'select')).map((k) => k.textContent).join(' ').replace(/\s+/g, ' ').trim();
    tr.appendChild(x);
  }
  head.appendChild(tr);
  return head;
}
// Several unlike things, taken together: they go in a part of the kind that
// held them all, so what they said to each other there they say here.
function gather(model, els, { make, cloneOf, shell, homes, report, back, bare: none = [] }) {
  const within = (e) => { const out = []; let r = isHolderEl(e) ? null : ownerHolderEl(e); if (isHolderEl(e)) r = ownerHolderEl(e); for (; r; r = ownerHolderEl(r)) out.push(r); return out; };
  const [first, ...rest] = els.map(within);
  const common = first.find((h) => rest.every((l) => l.includes(h))) || null;
  const rec = common ? recordOf(model, common) : null;
  const root = make('div');
  const lists = new Map();
  const inner = [];
  const nodes = [];
  for (const e of els) {
    if (isItemEl(e)) {
      // Items of one list stay in that list, which came without the others.
      // Comments on two paragraphs, taken together, are one list of comments.
      const c0 = ownerContainer(e), same = (x) => x === c0 || (ownerHolderEl(x) !== common && ownerHolderEl(c0) !== common && collectionOf(model, x)?.kind === collectionOf(model, c0)?.kind && collectionOf(model, x)?.name === collectionOf(model, c0)?.name);
      const c = [...lists.keys()].find(same) || c0;
      let list = lists.get(c);
      if (!list) {
        list = c.cloneNode(false);
        scrubPage(list); back.set(list, c); lists.set(c, list);
        for (const t of kids(c).filter((x) => x.localName === 'template')) list.appendChild(t.cloneNode(true));
        const frame = shell(c, list);
        nodes.push(frame);
      }
      const n = cloneOf(e);
      n.setAttribute('data-marble-part', full(model, e));
      list.insertBefore(n, kids(list).find((x) => x.localName === 'template') || null);
      inner.push({ e, n });
    } else {
      let n = cloneOf(e);
      if (isPartEl(e)) n.setAttribute('data-marble-part', full(model, e));
      const bare = n, own = isHolderEl(e) ? null : ownerHolderEl(e);
      n = shell(e, n);
      if (own && own === common && n === bare && (n.localName === 'output' || VOID.has(n.localName) || (n.hasAttribute('data-marble-field') && !isListEl(e) && !isViewEl(e)))) { const w = make(BLOCK.has(n.localName) ? 'div' : 'span'); w.appendChild(n); n = w; }
      if (own && own !== common) { if (n === bare && (n.hasAttribute('data-marble-field') || VOID.has(n.localName))) { const w = make(BLOCK.has(n.localName) ? 'div' : 'span'); w.appendChild(n); n = w; } inner.push({ own: recordOf(model, own), n }); }
      nodes.push(n);
    }
  }
  // A list a view asks, or a button adds to, comes with nothing in it.
  for (const c of none) if (!lists.has(c) && ownerHolderEl(c) === common) { const list = cloneEmpty(c); list.setAttribute('hidden', ''); scrubPage(list); back.set(list, c); lists.set(c, list); nodes.push(list); }
  for (const n of nodes) root.appendChild(n);
  if (rec) {
    holdWhatItReads(model, root, rec, back, homes);
    // A list some of whose items were taken is that list here too.
    const d = homes[0].decl, now = cloneDecl(declOn(root) || { kind: rec.coll.kind || 'part', fields: new Map(), rules: [], acts: new Map() });
    for (const c of lists.keys()) { const name = parsePlace(c.getAttribute('data-marble-field'))?.name; if (ownerHolderEl(c) === common && d?.fields.has(name)) now.fields.set(name, d.fields.get(name)); else if (name && !now.fields.has(name)) { const l = collectionOf(model, c); if (l) now.fields.set(name, { type: 'records', list: l.kind, ...(l.kinds ? { kinds: l.kinds } : {}) }); } }
    root.setAttribute('data-marble-part', formatDecl(now));
  } else {
    root.setAttribute('data-marble-part', `pieces { ${[...lists.keys()].map((c) => { const l = collectionOf(model, c); return `${l.name}: list of ${l.kind}`; }).join('; ')} }`);
    homes.push({ root, rec: null });
  }
  for (const { own, n } of inner) if (own) holdWhatItReads(model, n, own, back, homes);
  report.carried.push(`${els.length} things, together`);
  return root;
}

// What the copy reads from around it comes along as values of its own, and
// what worked a value out goes on working it out from those: the amount of an
// ingredient is still the amount for one times how many it is for. A list that
// stays behind cannot be added up here, so what was made from it is written
// down (settleDeclared).
function bringInputs(model, box, { back, root, homes, report, styled = null }) {
  const brought = []; // { home, name, rec, settled }
  const homeOf = (el) => homes.find((h) => h.root === el);
  // Which part of the copy a value belongs on: the one that stands for the
  // thing it was read from, or else the outermost.
  const targetFor = (rec, asking) => homes.find((h) => h.rec === rec && (h.root === asking || h.root.contains(asking))) || homeOf(root) || homes[0];
  let cm = readModel(box, { me: model.me });
  const here = (el, name) => { const holder = isHolderEl(el) ? el : ownerHolderEl(el) || root; const r = recordOf(cm, holder); return !!r && !!fieldIn(chainOf(cm, r.coll), name); };
  const declare = (home, name, spec, value) => {
    const d = cloneDecl(declOn(home.root) || { kind: kindOf(home.root) || 'part', fields: new Map(), rules: [], acts: new Map() });
    // In the order the original declares them, before its lists.
    const order = [...(home.decl?.fields.keys() || [])], all = [...d.fields, [name, spec]];
    const rank = (n) => { const i = order.indexOf(n); return i < 0 ? 1e6 : i; };
    d.fields = new Map(home.decl ? all.sort((a, b) => rank(a[0]) - rank(b[0])) : all);
    home.root.setAttribute('data-marble-part', formatDecl(d));
    if (value !== null && value !== undefined) home.root.setAttribute(`data-${name}`, value);
    cm = readModel(box, { me: model.me });
  };
  // A column shows cards where stage = parent.key, and it is the board that says what
  // cards are: here it is the column that does.
  for (const n of selfAndBelow(root, '[data-marble-field]')) {
    const src = back.get(n), coll = src && isListEl(src) && !patternIn(n) ? collectionOf(model, src) : null, name = coll && parsePlace(n.getAttribute('data-marble-field'))?.name;
    if (!name || /\W/.test(name.replace(/-/g, '')) || here(n, name)) continue;
    let up = recordOf(model, ownerHolderEl(src) || src); while (up && !hasField(up, name)) up = around(model, up);
    declare(homeOf(root) || homes[0], name, up?.coll.schema.fields.get(name)?.raw?.type === 'records' ? up.coll.schema.fields.get(name).raw : { type: 'records', list: coll.kind }, null);
  }
  // Brings one name. False when it cannot be had without what stays behind.
  const bring = (name, from, asking, deep = 0) => {
    if (!from || deep > 12) return false;
    if (here(asking, name)) return true;
    let r = from;
    while (r && !hasField(r, name)) r = around(model, r);
    if (!r) return false;
    const f = r.coll.schema.fields.get(name), kind = TYPES[f.type];
    // Rows kept in a file can be asked about from anywhere: the question comes
    // along, and what it was answered last.
    if (f.from) {
      const home = targetFor(r, asking);
      if (declOn(home.root)?.fields.has(name)) return true;
      for (const x of f.from.where ? readsOf(model, parse(f.from.where), r, r.sub[name]?.schema.fields || new Map()) : []) if (x.over || !sourceAt(f.from.path)?.columns || !(x.name in sourceAt(f.from.path).columns)) bring(x.name, x.rec, asking, deep + 1);
      declare(home, name, specOf(model, r, name), null);
      const said = withAnswers(home.root, { ...answersOn(home.root), ...answersOn(r.el) }, askedAt(r.el));
      if (said) home.root.setAttribute(SEEN, said);
      brought.push({ home, name, rec: r, settled: false });
      return true;
    }
    // Some of a list, by a name of their own: it can be asked here where that list came too.
    if (f.type === 'these') {
      const home = targetFor(r, asking);
      if (declOn(home.root)?.fields.has(name)) return true;
      if (!here(home.root, f.these.name.split('.')[0])) return false;
      for (const x of f.these.ast ? readsOf(model, f.these.ast, r, f.fields || new Map()) : []) if (!x.list && !isListName(x)) bring(x.name, x.rec, home.root, deep + 1);
      declare(home, name, specOf(model, r, name), null);
      brought.push({ home, name, rec: r, settled: false });
      return true;
    }
    if (f.type === 'records' || f.type === 'referrers') return false;
    const home = targetFor(r, asking);
    if (declOn(home.root)?.fields.has(name)) return home.rec === r || brought.some((b) => b.home === home && b.name === name && b.rec === r);
    const add = (spec, value, settled = false) => { declare(home, name, spec, value); brought.push({ home, name, rec: r, settled }); if (!settled) for (const ast of [f.lockAst, f.minByAst, f.maxByAst, f.runsAst, f.stampAst, f.runs ? { k: 'name', v: `${f.name}-since` } : null]) if (ast) for (const x of readsOf(model, ast, r)) if (!x.list && !isListName(x)) bring(x.name, x.rec, home.root, deep + 1); return true; };
    if (f.calc) {
      const reads = f.ast ? readsOf(model, f.ast, r) : [];
      const fine = f.ast && !/(^|[^\w])#/.test(f.calc) && !reads.some((x) => x.up) && reads.every((x) => (x.list || isListName(x) ? (hasFile(x) ? bring(x.name, x.rec, home.root, deep + 1) : someOf(x) ? whole(someOf(x).name, x.rec) && bring(x.name, x.rec, home.root, deep + 1) : here(home.root, x.name) && whole(x.name, x.rec, x.where)) : !isListName(x) && bring(x.name, x.rec, home.root, deep + 1)));
      // What the rows of a file are is said by the list left behind, so an answer
      // in money says so itself.
      if (fine) return add({ ...specOf(model, r, name), ...(f.type === 'money' && reads.some((x) => (x.list || isListName(x)) && hasFile(x)) ? { currency: f.currency || 'USD' } : {}) }, null);
      let v = null;
      try { v = calc(model, f.ast, r); } catch { /* nothing */ }
      report.settled.push({ what: `${home.decl?.kind || kindOf(home.root) || r.coll.kind} › ${name}`, was: f.calc, now: formatWorked(v, f, model) });
      return add(settledSpec(f), written(v, f), true);
    }
    const v = stored(r, name);
    if (kind !== 'scalar') return add({ type: 'string', ...(f.raw?.label ? { label: f.raw.label } : {}) }, v ? String(v).replace(/<[^>]*>/g, '') : null);
    // left, default lasts: on its own it has what it stood at.
    return add(f.startsBy ? { ...specOf(model, r, name), default: undefined } : specOf(model, r, name), v);
  };
  const isListName = (x) => { let r = x.rec; while (r && !hasField(r, x.name)) r = around(model, r); return isList(r?.coll.schema.fields.get(x.name)); };
  // Every item of a list came along, so adding it up here says the same.
  // So does one that asks only for what a place here holds: count(clips where saved),
  // in a copy of the clips that are saved.
  const sameAsk = (a, b) => { try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; } };
  const asked = (name, rec, where) => {
    let r = rec; while (r && !hasField(r, name)) r = around(model, r);
    const l = r?.sub[name]; if (!l) return false;
    return [...back].some(([n, src]) => root.contains(n) && ((isListEl(src) && l.containers.includes(src) && sameAsk(l.where[l.containers.indexOf(src)]?.ast, where)) || model.views.some((v) => v.el === src && v.coll === l && !v.order?.keep && sameAsk(v.where?.ast, where))));
  };
  const whole = (name, rec, where = null) => { if (where && asked(name, rec, where)) return true; let r = rec; while (r && !hasField(r, name)) r = around(model, r); const l = r?.sub[name]; const mine = allCollections(cm).filter((c) => c.name === name); return !!l && mine.some((c) => c.records.length === l.records.length); };
  const hasFile = (x) => { let r = x.rec; while (r && !hasField(r, x.name)) r = around(model, r); return !!r?.coll.schema.fields.get(x.name)?.from; };
  const someOf = (x) => { let r = x.rec; while (r && !hasField(r, x.name)) r = around(model, r); const f = r?.coll.schema.fields.get(x.name); return f?.type === 'these' ? { name: f.these.name.split('.')[0] } : null; };
  const bringAll = (ast, rec, asking) => { for (const x of readsOf(model, ast, rec)) if ((someOf(x) && whole(someOf(x).name, x.rec)) || hasFile(x) || (!x.list && !isListName(x))) bring(x.name, x.rec, asking); };
  const parse = (t) => { try { return parseExpr(t); } catch { return null; } };

  // What a view asks, and what its rows read and set that is not the item's own.
  function bringView(n, src, rec) {
    const v = model.views.find((x) => x.el === src), mine = v?.coll?.schema.fields;
    if (!mine) return;
    const text = n.getAttribute('data-marble-field'), now = parsePlace(text) || { name: readAs(text).rest }; // "stages.legs" on its own is a name and no more
    const names = (ast) => { for (const x of readsOf(model, ast, rec, mine)) if (!x.list && !mine.has(x.name) && !isListName({ name: x.name, rec })) bring(x.name, rec, n); };
    if ((v.ref || v.these) && now.name === v.place.name) bring(now.name, rec, n);
    if (now.where) names(parse(now.where));
    for (const [k, , when] of now.order || []) { if (/^[\w-]+$/.test(k) && !mine.has(k)) bring(k, rec, n); if (when) names(parse(when)); }
    bringRow(n, viewRow(src), rec, mine);
  }
  // One for each day between two, or of a list: what it asks, and what its rows do.
  function bringEach(n, src, rec) {
    const v = model.eaches.find((x) => x.el === src);
    if (!v) return;
    for (const a of v.ends || []) if (a) bringAll(a, rec, n);
    if (v.set) bring(v.each.list, rec, n);
    const items = v.coll?.schema.fields;
    if (v.where && items) for (const x of readsOf(model, v.where.ast, rec, items)) if (!x.list && !items.has(x.name) && !isListName({ name: x.name, rec })) bring(x.name, rec, n);
    for (const [k] of v.each.order) if (/^[\w-]+$/.test(k) && k !== v.each.name && !isListName({ name: k, rec })) bring(k, rec, n);
    bringRow(n, viewRow(src), rec, new Map([[v.each.name, {}], ...(v.each.list ? [[v.each.list.split('.').pop(), { fields: items }]] : [])]));
  }
  function bringRow(n, row, rec, mine) {
    const own = row ? selfAndBelow(row, `[${LET}]`).flatMap(lets) : [];
    mine = new Map([...mine, ...own.map(([k]) => [k, {}])]);
    const names = (ast, own = mine) => { for (const x of readsOf(model, ast, rec, own)) if (!x.list && !mine.has(x.name) && !own.has(x.name) && !isListName({ name: x.name, rec })) bring(x.name, rec, n); };
    for (const [, c] of own) names(parse(c));
    const t = row?.parentNode;
    for (const x of t ? t.querySelectorAll(`[data-marble-field], [data-marble-when], [data-marble-do], [${PLACE}]`) : []) {
      for (const { field } of readPlace(x.getAttribute(PLACE) || '') || []) names(parse(field));
      const f = x.hasAttribute('data-marble-field') ? readAs(x.getAttribute('data-marble-field')).rest : null, w = x.getAttribute(WHEN), d = x.getAttribute('data-marble-do');
      const each = f && parseEach(f), place = each ? (each.list ? { name: each.list, where: each.where } : null) : f && parsePlace(f);
      if (each?.from) for (const e of [each.from, each.to, each.step]) if (e) names(parse(e));
      for (const s of [each ? null : f, w]) if (s) names(parse(parsePlace(s)?.name || s));
      if (place?.where) { const own = mine.get(place.name)?.fields || listFor(model, model.root.contains(rec.el) ? rec.el : n, place.name)?.schema.fields; if (own) names(parse(place.where), own); }
      for (const g of d ? stepsOf(d) : []) for (const k of [...Object.keys(g.values), ...Object.values(g.values), ...(VERBS.has(g.verb) ? g.args.slice(0, 1) : [])]) if (/^[a-z][\w-]*$/.test(k) && !mine.has(k) && g.verb !== 'add' && !isListName({ name: k, rec })) { let r = rec; while (r && !hasField(r, k)) r = around(model, r); if (r) bring(k, rec, n); }
    }
  }
  // What a line through a list asks for that is not the items' own.
  for (const n of selfAndBelow(root, '[data-marble-points]')) {
    const v = model.points.find((x) => x.el === back.get(n));
    if (!v?.rec) continue;
    const mine = v.coll.schema.fields;
    if (v.these) bring(v.place.name, v.rec, n);
    for (const ast of [v.where?.ast, ...v.at]) if (ast) for (const x of readsOf(model, ast, v.rec, mine)) if (!x.list && !mine.has(x.name) && !isListName({ name: x.name, rec: v.rec })) bring(x.name, v.rec, n);
  }
  // Where it stands: what its place is worked out from.
  for (const n of selfAndBelow(root, `[${PLACE}]`)) {
    const src = back.get(n);
    if (!src || patternIn(n)) continue;
    for (const { field } of readPlace(n.getAttribute(PLACE)) || []) { const r = holding(model, src, field); if (r) bring(field, r, n); }
  }
  // What is drawn and what is pressed.
  for (const n of selfAndBelow(root, '[data-marble-field]')) {
    const src = back.get(n);
    if (!src || patternIn(n)) continue;
    const holder = ownerHolderEl(src), rec = holder ? recordOf(model, holder) : null;
    if (!rec || isListEl(src)) continue;
    if (/^each\s/.test(n.getAttribute('data-marble-field'))) { bringEach(n, src, rec); continue; }
    if (isViewEl(src)) { bringView(n, src, rec); continue; }
    const text = readAs(n.getAttribute('data-marble-field')).rest, place = parsePlace(text);
    if (place && !place.where) { if (!isListName({ name: place.name, rec })) bring(place.name, rec, n); } else bringAll(parse(text), rec, n);
  }
  // A list kept in an order the page chooses (by sort) goes on being in it.
  for (const n of selfAndBelow(root, '[data-marble-field]')) {
    const src = back.get(n), h = src && isListEl(src) ? ownerHolderEl(src) : null, rec = h && recordOf(model, h), rows = h && collectionOf(model, src)?.schema.fields;
    for (const [k, , when] of (rec && parsePlace(n.getAttribute('data-marble-field'))?.order) || []) { if (/^[\w-]+$/.test(k) && !rows?.has(k)) bring(k, rec, n); if (when) bringAll(parse(when), rec, n); }
  }
  for (const n of selfAndBelow(root, '[data-marble-field]')) { const w = parsePlace(n.getAttribute('data-marble-field'))?.where, src = back.get(n); if (w && src && isListEl(src)) { const h = ownerHolderEl(src), rec = h && recordOf(model, h); const rows = (rec?.sub[parsePlace(n.getAttribute('data-marble-field')).name] || (rec && collectionOf(model, src)))?.schema.fields; for (const x of rows ? readsOf(model, parse(w), rec, rows) : []) if (!x.list) bring(x.name, x.rec, n); } }
  // What it is shown by. The thing that was picked is shown wherever it goes.
  for (const n of selfAndBelow(root, `[${WHEN}]`)) {
    const src = back.get(n);
    if (!src || patternIn(n)) continue;
    if (homes.some((h) => h.root === n) || n === root) { n.removeAttribute(WHEN); continue; }
    const holder = isHolderEl(src) ? src : ownerHolderEl(src), rec = holder ? recordOf(model, holder) : null;
    if (rec) bringAll(parse(n.getAttribute(WHEN)), rec, n);
  }
  for (const n of selfAndBelow(root, '[data-marble-do]')) {
    const src = back.get(n);
    if (!src || patternIn(n)) continue;
    const holder = isHolderEl(src) ? src : ownerHolderEl(src);
    let rec = holder ? recordOf(model, holder) : null;
    if (!rec) continue;
    const only = whenOf(n.getAttribute('data-marble-do'));
    if (only) bringAll(parse(only), rec, n);
    for (const g of stepsOf(n.getAttribute('data-marble-do'))) {
    if (g.many) { if (g.many.where) for (const x of readsOf(model, parse(g.many.where), rec)) if (!x.list && !isListName(x)) { let r = rec; while (r && !hasField(r, x.name)) r = around(model, r); if (r) bring(x.name, r, n); } continue; }
    // What it is given to start with, or to be: `author=myself`.
    if (g.verb === 'add' || g.verb === 'set') for (const v of Object.values(g.values)) { let ast = null; try { ast = parse(v); } catch { ast = null; } for (const x of ast ? readsOf(model, ast, rec) : []) if (!x.list && !isListName(x)) { let r = rec; while (r && !hasField(r, x.name)) r = around(model, r); if (r) bring(x.name, r, n); } }
    if (g.verb === 'set') for (const k of Object.keys(g.values)) bring(k, rec, n);
    else if (g.verb === 'toggle' || g.verb === 'cycle') { if (g.args[0]) bring(g.args[0], rec, n); } else if (!VERBS.has(g.verb)) {
      const act = rec.coll.schema.acts?.get(g.verb), home = homes.find((h) => h.rec === rec && h.inside);
      if (!act || !home) continue;
      for (const s of act.sets) { if (!s.list) bring(s.field, s.up ? around(model, rec) : rec, n); bringAll(s.ast, rec, n); for (const x of s.given || []) bringAll(x[2], rec, n); }
      bringAll(act.whenAst, rec, n);
      const d = cloneDecl(declOn(home.root));
      if (!d.acts.has(act.name)) { d.acts.set(act.name, home.decl.acts.get(act.name)); home.root.setAttribute('data-marble-part', formatDecl(d)); cm = readModel(box, { me: model.me }); }
    }
    }
  }
  // What a script that draws it asks for.
  for (const n of selfAndBelow(root, '[data-marble-kind]')) {
    const src = back.get(n), holder = src && (isHolderEl(src) ? src : ownerHolderEl(src)), rec = holder ? recordOf(model, holder) : null;
    if (!rec || patternIn(n)) continue;
    const code = (model.kinds.get(n.getAttribute('data-marble-kind')) || []).map((x) => x.textContent).join('\n');
    for (const m of code.matchAll(/(['"`])((?:(?!\1)[^\\\n]){1,200})\1/g)) { const ast = parse(m[2]); if (ast) bringAll(ast, rec, n); }
    for (const { value } of [...n.attributes].filter((x) => x.name.startsWith('data-') && !x.name.startsWith('data-marble-'))) { const ast = parse(value); if (ast) bringAll(ast, rec, n); }
    if (/\.values\s*\(/.test(code)) for (const f of rec.coll.schema.fields.values()) if (f.type !== 'records') bring(f.name, rec, n);
  }
  for (const [name, rec] of styled || []) bring(name, rec, root);
  // What its own declarations work out, allow and do.
  for (const coll of allCollections(cm)) {
    if (!coll.v2) continue;
    for (const r of coll.kinds ? coll.kinds.map((k) => coll.records.find((x) => x.kind === k)).filter(Boolean) : coll.records.slice(0, 1)) {
      if (homeOf(r.el)?.inside) continue;
      const src = back.has(r.el) && isHolderEl(back.get(r.el)) ? recordOf(model, back.get(r.el)) : null;
      if (!src) continue;
      const rewrite = (fn) => { for (const e of coll.records.map((x) => x.el).concat(coll.containers.flatMap(seedsIn)).filter((x) => kindOf(x) === r.kind)) { const d = declOn(e); if (!d) continue; const next = cloneDecl(d); fn(next); e.setAttribute('data-marble-part', formatDecl(next)); } cm = readModel(box, { me: model.me }); };
      const sc = src.coll.schema;
      for (const f of sc.fields.values()) if (f.ast && isOf(src, f)) {
        bringAll(f.byKind?.get(src.kind) || f.ast, src, r.el);
        // On its own it has nothing around it, so what it asked of its parent it asks of itself.
        if (/\bparent\./.test(f.calc) && r.el === root) rewrite((d) => { d.fields.set(f.name, { ...d.fields.get(f.name), calc: withoutParent(f.calc) }); });
      }
      // times: showings where film = parent.key and (captioned or not captioned-only): what that asks of what is around it.
      for (const f of sc.fields.values()) if (f.type === 'these' && f.these.ast && isOf(src, f)) for (const x of readsOf(model, f.these.ast, src, f.fields || new Map())) if (!x.list && !f.fields?.has(x.name) && !isListName(x)) bring(x.name, src, r.el);
      for (const f of sc.fields.values()) for (const ast of [f.lockAst, f.minByAst, f.maxByAst, f.runsAst, f.stampAst, f.runs ? { k: 'name', v: `${f.name}-since` } : null]) if (ast && isOf(src, f)) bringAll(ast, src, r.el);
      for (const x of [...sc.rules, ...(sc.locks || []), ...(sc.events || [])]) if (isOf(src, x)) bringAll(x.ast, src, r.el);
      for (const a of sc.acts?.values() || []) if (isOf(src, a)) { bringAll(a.whenAst, src, r.el); for (const s of a.sets) { bringAll(s.ast, src, r.el); for (const x of s.given || []) bringAll(x[2], src, r.el); if (s.up) bring(s.field, around(model, src), r.el); } }
    }
  }
  // The rules of the part it came from, where they are about something that
  // can be changed here.
  for (const home of homes.filter((h) => h.inside && h.decl)) {
    const settable = new Set();
    for (const n of selfAndBelow(home.root, 'input[data-marble-field], select[data-marble-field], textarea[data-marble-field]')) settable.add(n.getAttribute('data-marble-field'));
    for (const n of selfAndBelow(home.root, '[data-marble-do]')) { const g = parseDo(n.getAttribute('data-marble-do')); for (const k of [...Object.keys(g.values), ...(g.verb === 'toggle' || g.verb === 'cycle' ? g.args.slice(0, 1) : [])]) settable.add(k); }
    for (const a of declOn(home.root)?.acts.values() || []) for (const x of a.sets) settable.add(x.field);
    for (const [n, f] of declOn(home.root)?.fields || []) if (f.type === 'records') settable.add(n);
    const reach = (x, seen = new Set()) => { if (settable.has(x)) return true; if (seen.has(x)) return false; seen.add(x); const f = home.rec.coll.schema.fields.get(x); return !!f?.ast && readsOf(model, f.ast, home.rec).some((y) => reach(y.name, seen)); };
    for (const l of home.rec.coll.schema.locks || []) {
      if (!readsOf(model, l.ast, home.rec).every((x) => !x.list && !isListName(x) && bring(x.name, x.rec, home.root))) continue;
      const d = cloneDecl(declOn(home.root));
      d.locks.push({ test: l.test, says: l.says });
      home.root.setAttribute('data-marble-part', formatDecl(d));
      cm = readModel(box, { me: model.me });
    }
    for (const rule of home.rec.coll.schema.rules) {
      const reads = readsOf(model, rule.ast, home.rec);
      if (!reads.some((x) => reach(x.name))) continue;
      if (!reads.every((x) => (x.list || isListName(x) ? here(home.root, x.name) && whole(x.name, x.rec, x.where) : bring(x.name, x.rec, home.root)))) { report.settled.push({ what: `the rule "${rule.says}"`, was: rule.test, now: 'left behind: it reads what is around the original' }); continue; }
      const d = cloneDecl(declOn(home.root));
      d.rules.push(home.decl.rules.find((x) => x.test === rule.test && x.says === rule.says) || { test: rule.test, says: rule.says });
      home.root.setAttribute('data-marble-part', formatDecl(d));
      cm = readModel(box, { me: model.me });
    }
  }
  return brought;
}
const patternIn = (el) => { for (let n = el.parentElement; n; n = n.parentElement) if (n.localName === 'template') return true; return false; };

// Where each value came from, said on the copy as links nobody follows yet
// (`was`), so that following them later is changing one word. Items keep the
// name they had, which is how the two lists tell which is which.
function sayWhereFrom(model, { homes, brought, back, root, page, way, keep = null }) {
  const some = new Set(); // lists that came along for a view to show some of
  const at = (el) => el?.getAttribute('data-marble-id') || el?.getAttribute('data-marble-key') || null;
  let n = 0;
  const wholeHere = (c) => recordsIn(c).filter((x) => back.has(x) && ownerContainer(back.get(x)) === back.get(c)).length === recordsIn(back.get(c)).filter((x) => ownerContainer(x) === back.get(c)).length;
  // The whole of a part, from one place; and, in its declaration, each value
  // that is from another, or can only be followed because it is worked out there.
  const put = (el, id, values = new Map(), src = null) => {
    if (id) { el.setAttribute(LINK, sayWay({ way, page, id, field: null })); n += 1; }
    const d = declOn(el);
    if (!d) return;
    const fields = new Map([...unlinked(d).fields].map(([k, f]) => {
      const say = values.get(k), there = (say?.rec || (id && src))?.coll.schema.fields.get(k), follow = way === 'with' && !f.calc && there?.calc;
      const link = say?.own ? { way: say.own === 'some' ? 'some' : 'own' } : say || follow ? { way: follow ? 'from' : way, page, id: say ? at(say.rec.el) : id, field: k } : null;
      if (link && !f.calc) { n += 1; return [k, { ...f, link }]; }
      return [k, f];
    }));
    const text = formatDecl({ ...d, links: null, fields });
    if (text !== formatDecl(d)) el.setAttribute('data-marble-part', text);
  };
  for (const h of homes) {
    const own = h.rec && at(h.rec.el), values = new Map();
    for (const b of brought) if (b.home === h && b.rec !== h.rec && at(b.rec.el)) values.set(b.name, { rec: b.rec });
    // Part of a list is this copy's own list: each item in it says where it is from.
    if (own) for (const x of selfAndBelow(h.root, '[data-marble-field]')) if (back.has(x) && isListEl(back.get(x)) && ownerHolderEl(back.get(x)) === h.rec.el && !wholeHere(x)) { const part = recordsIn(x).filter((e) => back.has(e)); const all = keep && (part.length ? part.every((e) => keep.has(back.get(e))) : x.hasAttribute('hidden')); if (all) some.add(x); values.set(parsePlace(x.getAttribute('data-marble-field')).name, { own: all ? 'some' : true }); }
    put(h.root, own || (h.list?.el && at(h.list.el)) || null, values, h.rec);
  }
  for (const e of allEls(root)) {
    const src = back.get(e);
    if (!src || homes.some((h) => h.root === e) || patternIn(e)) continue;
    // A part inside it that holds its own values says where those are from.
    if (isPartEl(src) && declOn(e)) { if (at(src)) put(e, at(src), new Map(), recordOf(model, src)); continue; }
    if (!isItemEl(src)) continue;
    if (e.parentElement && !e.hasAttribute('data-marble-key') && at(src)) e.setAttribute('data-marble-key', at(src));
    // Some of a list's items, without the list: each one says for itself.
    const list = [...back.keys()].find((c) => back.get(c) === ownerContainer(src) && c.contains(e));
    // So does one whose list hangs on a part that did not come.
    const held = list && homes.some((h) => h.rec?.el === ownerHolderEl(ownerContainer(src)));
    if (!(held && (some.has(list) || wholeHere(list))) && at(src)) put(e, at(src), new Map(), recordOf(model, src));
  }
  return n;
}

// ------------------------------------------------------------ checking a paste
// A part pasted from somewhere else may carry code. What would run by itself
// is taken out; what runs only when allowed (a kind, a button that starts an
// agent) is kept in the file in a form that does nothing until the owner
// allows it; what loads from another site is reported.
//
//   strip   inline on… handlers, javascript: and data:text/html links, any
//           <script> that is not a kind or JSON, <iframe> <object> <embed>
//           <base> <meta> <link>, a form's action, @import and CSS
//           expressions
//   hold    a kind (type="marble/kind" becomes "marble/kind-held") and
//           data-marble-run / data-marble-on (become data-marble-held-run /
//           data-marble-held-on)
//   note    pictures, media and CSS url()s on other sites
//
// checkPart(root, { policy }) changes `root` in place when policy is 'check',
// and only reports when it is 'report'.
export const KIND_HELD = 'script[type="marble/kind-held"][data-marble-defines]';
// The last row is read one way when it is pasted and another when the file is
// opened, which is how markup that was checked turns into markup that was not.
const STRIP_TAGS = new Set(['noscript', 'noembed', 'noframes', 'xmp', 'plaintext', 'mglyph', 'malignmark', 'annotation-xml', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'base', 'meta', 'link', 'portal', 'fencedframe']);
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'data', 'poster', 'background', 'srcset', 'to', 'from', 'values', 'by', 'ping', 'codebase', 'cite', 'longdesc', 'manifest']);
const BAD_URL = /^[\s\u0000-\u001f]*(?:j\s*a\s*v\s*a\s*s\s*c\s*r\s*i\s*p\s*t|v\s*b\s*s\s*c\s*r\s*i\s*p\s*t)\s*:|^\s*data\s*:\s*(?:text\/html|application\/(?:x-)?(?:java|ecma)script|image\/svg\+xml)/i;
const LOADS = new Set(['img', 'image', 'video', 'audio', 'source', 'track', 'use', 'input', 'picture']);
const BAD_CSS = /expression\s*\(|behavior\s*:|-moz-binding|javascript\s*:/i;
// CSS may spell a letter as its number (@\69mport), so it is read with those
// spelled out.
const plainCSS = (s) => String(s).replace(/\/\*[\s\S]*?(?:\*\/|$)/g, ' ').replace(/\\([0-9a-f]{1,6})\s?/gi, (m, h) => { const n = parseInt(h, 16); return n > 31 && n < 127 ? String.fromCharCode(n) : m; }).replace(/\\([g-z])/gi, '$1');
const drawing = (el) => { for (let n = el; n; n = n.parentElement) if (n.localName === 'svg' || n.localName === 'math') return true; return false; };
const hostOf = (u) => { const m = String(u).trim().match(/^(?:https?:)?\/\/([^/?#\s]+)/i); return m ? m[1].toLowerCase() : null; };

function cssRisks(given) {
  const text = plainCSS(given);
  const out = { imports: (String(text).match(/@import\b[^;]*;?/gi) || []).length, bad: BAD_CSS.test(text), hosts: [] };
  for (const m of text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) { const h = hostOf(m[2]); if (h) out.hosts.push(h); }
  // image-set("https://…" 1x) and the like load with no url() at all.
  for (const m of text.matchAll(/(["'])\s*((?:https?:)?\/\/[^"']+)\1/gi)) { const h = hostOf(m[2]); if (h && !out.hosts.includes(h)) out.hosts.push(h); }
  return out;
}
const cutCSS = (text) => String(text).replace(/@import\b[^;]*;?/gi, '').replace(/expression\s*\([^)]*\)/gi, 'none').replace(/behavior\s*:[^;}]*/gi, '').replace(/-moz-binding\s*:[^;}]*/gi, '').replace(/url\(\s*(['"]?)\s*javascript:[^)]*\)/gi, 'none');
function cleanCSS(text) {
  const once = cutCSS(text), left = cssRisks(once);
  if (!left.imports && !left.bad) return once;
  const plain = cutCSS(plainCSS(once)), still = cssRisks(plain);
  return still.imports || still.bad ? '' : plain;
}

export function checkPart(root, { policy = 'check', origin = null } = {}) {
  const fix = policy === 'check';
  const findings = [];
  const say = (risk, severity, what) => findings.push({ risk, severity, what });
  const away = (h) => h && h !== origin;
  for (const el of allEls(root)) {
    if (!el.parentNode && el !== root) continue; // taken out with its parent
    const tag = el.localName;
    if (fix) for (const c of [...el.childNodes]) if (c.nodeType === 8 && /[<>]/.test(c.data)) c.remove ? c.remove() : el.removeChild(c);
    // Inside a drawing or a formula these hold elements, not text, until the
    // file is read somewhere they do not.
    if ((tag === 'style' || tag === 'script') && drawing(el) && (kids(el).length || el.textContent.includes('<'))) {
      say('script', 'strip', `a <${tag}> in a drawing that holds markup`);
      if (fix) el.remove();
      continue;
    }
    if (/^\s*(?:on|(?:xlink:)?href\s*$)/i.test(el.getAttribute('attributeName') || el.getAttribute('attributename') || '')) {
      say('link', 'strip', 'an animation that changes where a link goes');
      if (fix) el.remove();
      continue;
    }
    if (tag === 'script') {
      const type = (el.getAttribute('type') || '').trim().toLowerCase();
      if (type === 'marble/kind') {
        say('kind', 'hold', `a script that draws the part, "${el.getAttribute('data-marble-defines')}"`);
        if (fix) el.setAttribute('type', 'marble/kind-held');
        continue;
      }
      if (type === 'marble/kind-held') { say('kind', 'hold', `a script not yet allowed, "${el.getAttribute('data-marble-defines')}"`); continue; }
      if (type === 'application/json' || type === 'application/ld+json') continue; // data, never run
      say('script', 'strip', 'a <script> that would run when the page opens');
      if (fix) el.remove();
      continue;
    }
    if (STRIP_TAGS.has(tag)) {
      say('embed', 'strip', `an <${tag}>`);
      if (fix) el.remove();
      continue;
    }
    if (tag === 'style') {
      const r = cssRisks(el.textContent);
      if (r.imports) say('css', 'strip', 'a style that imports another stylesheet');
      if (r.bad) say('css', 'strip', 'a style that runs script');
      if (fix && (r.imports || r.bad)) el.textContent = cleanCSS(el.textContent);
      // What still loads once the check has done its work.
      for (const h of fix ? cssRisks(el.textContent).hosts : r.hosts) if (away(h)) say('loads', 'note', h);
    }
    for (const { name, value } of [...el.attributes]) {
      const n = name.toLowerCase();
      if (n === BOTH) { if (fix) el.removeAttribute(name); continue; }
      if (n.startsWith('on')) { say('handler', 'strip', `an ${n} handler`); if (fix) el.removeAttribute(name); continue; }
      if (n === 'srcdoc') { say('embed', 'strip', 'a srcdoc'); if (fix) el.removeAttribute(name); continue; }
      if ((tag === 'form' && n === 'action') || n === 'formaction') { say('form', 'strip', 'a form that sends to an address'); if (fix) el.removeAttribute(name); continue; }
      if (n === 'shadowrootmode' || n === 'shadowroot') { say('embed', 'strip', 'a shadow tree'); if (fix) el.removeAttribute(name); continue; }
      if (URL_ATTRS.has(n) && (BAD_URL.test(value) || (n === 'values' && value.split(';').some((v) => BAD_URL.test(v))))) { say('link', 'strip', `a ${n} that runs script`); if (fix) el.removeAttribute(name); continue; }
      if (n === 'style') {
        const r = cssRisks(value);
        if (r.bad || r.imports) { say('css', 'strip', 'a style that runs script'); if (fix) el.setAttribute(name, cleanCSS(value)); }
        for (const h of fix ? cssRisks(el.getAttribute(name) || '').hosts : r.hosts) if (away(h)) say('loads', 'note', h);
        continue;
      }
      if (n === 'data-marble-run' || n === 'data-marble-on') {
        say('agent', 'hold', n === 'data-marble-run' ? `a button that starts an agent ("${String(value).slice(0, 60)}")` : `a schedule ("${value}")`);
        if (fix) { el.setAttribute(n.replace('data-marble-', 'data-marble-held-'), value); el.removeAttribute(name); }
        continue;
      }
      if (n === 'data-marble-held-run' || n === 'data-marble-held-on') { say('agent', 'hold', 'a button that starts an agent, not yet allowed'); continue; }
      if ((n === 'src' || n === 'srcset' || n === 'poster' || n === 'href' || n === 'xlink:href') && LOADS.has(tag)) {
        for (const part of String(value).split(',')) { const h = hostOf(part.trim().split(/\s+/)[0]); if (away(h)) say('loads', 'note', h); }
      }
    }
  }
  const hosts = [...new Set(findings.filter((f) => f.risk === 'loads').map((f) => f.what))];
  return {
    policy,
    findings: findings.filter((f) => f.risk !== 'loads'),
    stripped: findings.filter((f) => f.severity === 'strip').length,
    held: findings.filter((f) => f.severity === 'hold').length,
    loads: hosts,
  };
}

// pasteIn(model, html, { parent, before }, { newId, idOf, trust }) → { ops, undo, id, part, kinds, safety }
// The part goes in as one insert with an id on every element. A kind the page
// already defines the same way is not added twice; one it defines differently
// is kept and reported. Unless ctx.trust is 'trust' (a copy the owner made on
// this drive, with the check left off for those), the paste is checked first.
const SHAPES = new Set(['g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'defs', 'use', 'symbol', 'marker', 'lineargradient', 'radialgradient', 'clippath', 'mask', 'pattern', 'foreignobject']);
export function pasteIn(model, html, at = {}, ctx = {}) {
  const doc = model.doc;
  const spot = typeof at.parent === 'string' ? model.root.querySelector(`[data-marble-id="${at.parent}"]`) : at.parent;
  // Read as it will be where it is going: a shape is only a shape in a drawing.
  const inside = (markup) => {
    const t = doc.createElement('template');
    const svg = spot && spot.localName !== 'foreignObject' && spot.closest('svg') && !spot.closest('foreignObject');
    t.innerHTML = svg ? `<svg>${markup}</svg>` : markup;
    return kids(svg ? kids(t.content || t)[0] : t.content || t);
  };
  let root = inside(String(html).trim())[0];
  if (!root) return { ops: [], undo: [], refused: true, says: 'there is nothing to paste' };
  if (SHAPES.has(root.localName) && !drawing(spot)) return { ops: [], undo: [], refused: true, says: 'This is a piece of a drawing, so it can only go in a drawing' };
  const kinds = { same: [], added: [], clash: [] };
  // A kind the page already runs, word for word, is the page's own code: the
  // part uses that one, so it needs no allowing.
  for (const def of selfAndBelow(root, `${KIND_DEF}, ${KIND_HELD}`)) {
    const k = def.getAttribute('data-marble-defines');
    const mine = (model.kinds.get(k) || [])[0];
    if (mine && mine.textContent === def.textContent) { def.remove(); kinds.same.push(k); }
    else if (mine) kinds.clash.push(k);
    else kinds.added.push(k);
  }
  const policy = { policy: ctx.trust === 'trust' ? 'report' : 'check', origin: ctx.origin || null };
  const safety = checkPart(root, policy);
  // Markup can read as one thing and, written down and read again, as another.
  // It is written, read and checked until it stays the same, so what goes into
  // the file is what was checked.
  if (policy.policy === 'check') {
    let steady = false;
    if (!root.parentNode) return { ops: [], undo: [], refused: true, says: 'There was nothing in that but code that runs by itself, so it was left out', safety };
    for (let i = 0; i < 6 && !steady; i++) {
      const said = root.outerHTML, all = inside(said);
      if (all.length !== 1) break;
      [root] = all;
      const more = checkPart(root, policy);
      safety.stripped += more.stripped;
      if (more.stripped) safety.findings.push(...more.findings.filter((f) => f.severity === 'strip'));
      steady = root.outerHTML === said;
    }
    if (!steady) return { ops: [], undo: [], refused: true, says: 'This was written so that it reads one way now and another way later, so it was left out', safety };
  }
  let n = 0;
  const newId = ctx.newId || (() => `p${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`);
  for (const e of allEls(root)) e.removeAttribute('data-marble-id');
  const stamp = (e) => { if (e.hasAttribute('data-marble-transient')) return; e.setAttribute('data-marble-id', newId()); for (const c of kids(e)) stamp(c); };
  stamp(root);
  const byId = (id) => (typeof id === 'string' ? model.root.querySelector(`[data-marble-id="${id}"]`) : id);
  const idOf = ctx.idOf || ((e) => e.getAttribute('data-marble-id'));
  let parent = byId(at.parent) || model.doc.body || model.root;
  let before = at.before ? byId(at.before) : null;
  const extra = { part: root.getAttribute('data-marble-part'), kinds, safety, needsRuntime: selfAndBelow(root, RUNTIME_MARKERS).length > 0 };
  if (isListEl(parent)) {
    const j = joinList(model, root, parent, before, { newId, idOf, me: ctx.me });
    if (j) return { ...extra, ...j };
    // Not one of this list's: it goes beside the list, never inside it.
    before = parent.nextElementSibling;
    while (before && !before.getAttribute('data-marble-id')) before = before.nextElementSibling;
    parent = parent.parentElement;
  }
  const id = root.getAttribute('data-marble-id');
  const out = root.outerHTML.replace(BARE, '$1');
  return {
    ops: [{ type: 'insert', parentId: idOf(parent), beforeId: before ? idOf(before) : null, html: out }],
    undo: [{ type: 'remove', id }],
    refused: false,
    id,
    part: root.getAttribute('data-marble-part'),
    kinds,
    safety,
    needsRuntime: selfAndBelow(root, RUNTIME_MARKERS).length > 0,
  };
}

// Several items copied together, or a table's row, come in a list that is there
// only to hold them. Its items, or null when the part is something itself.
export function carriedItems(root) {
  if (root.hasAttribute('data-marble-part')) {
    const d = declOn(root);
    const lists = d ? [...d.fields.values()].filter((f) => f.type === 'records') : [];
    // What its items read came with it, and is there again in a list of theirs.
    if (lists.length !== 1 || (d.fields.size > 1 && !root.hasAttribute(LINK)) || [...d.fields.values()].some((f) => f.type !== 'records' && !f.calc && TYPES[f.type] !== 'scalar') || d.rules.length || d.acts.size || kids(root).some((x) => x.localName !== 'style' && x.localName !== 'script' && !(isListEl(x) || qsa(x, '[data-marble-field]').some(isListEl)))) return null;
  }
  const lists = selfAndBelow(root, '[data-marble-field]').filter(isListEl);
  const outer = lists.filter((l) => !lists.some((o) => o !== l && o.contains(l)));
  return outer.length === 1 ? recordsIn(outer[0]).filter((x) => ownerContainer(x) === outer[0]) : null;
}
// A pasted part joining a list of its own kind. Declared the same way, it goes
// in as it is, less the look it was carrying; declared another way (a copy
// that settled a total, say), its values go into a new item of this list.
// Null when it is not this list's kind.
function joinList(model, root, listEl, before, ctx) {
  const coll = collectionOf(model, listEl);
  if (!coll || !coll.kind) return null;
  const items = takesKind(coll, kindOf(root)) ? [root] : carriedItems(root);
  if (!items?.length || items.some((x) => !takesKind(coll, kindOf(x)))) return null;
  const ops = [], undo = [], left = new Set(), ids = [];
  const at = before && isItemEl(before) && ownerContainer(before) === listEl ? before : null;
  for (const it of items) {
    for (const s of kids(it)) if (s.localName === 'style' && s.hasAttribute('data-marble-look')) s.remove();
    const mine = declOn(it);
    const theirs = coll.decls?.get(kindOf(it)) || coll.decl, same = mine && theirs && sameKind(mine, theirs);
    let g;
    if (same) g = { do: 'add', collection: coll, container: listEl, before: at ? recordOf(model, at) : null, el: it };
    else {
      if (mine && [...mine.fields.values()].some((f) => f.type === 'records')) return null;
      const values = readValues(it, mine);
      const fit = {};
      // What the copy says it can hold and leaves empty stays empty.
      for (const [k, f] of mine?.fields || []) if (!f.calc && TYPES[f.type] === 'scalar' && !(k in values) && coll.schema.fields.get(k)?.type === f.type && !coll.schema.fields.get(k).calc) fit[k] = null;
      for (const [k, v] of Object.entries(values)) {
        const f = coll.schema.fields.get(k);
        if (!f || f.calc) { if (!f) left.add(k); continue; }
        fit[k] = f.type === 'ref' ? refBack(model, coll, f, v) : v;
        if (fit[k] === null) { left.add(k); delete fit[k]; }
      }
      g = { do: 'add', collection: coll, container: listEl, before: at ? recordOf(model, at) : null, values: fit };
    }
    const p = plan(model, g, { newId: ctx.newId, idOf: ctx.idOf, me: ctx.me });
    if (p.refused) return { ops: [], undo: [], refused: true, says: p.says };
    ops.push(...p.ops); undo.unshift(...p.undo); ids.push(p.added.id);
  }
  const no = items.length > 1 ? breaksTogether(model, ops) : null;
  if (no) return { ops: [], undo: [], refused: true, says: no };
  return { ops, undo, refused: false, id: ids[0], ids, joined: coll.path || coll.name, left: [...left] };
}
function readValues(el, decl) {
  const out = {};
  for (const { name, value } of el.attributes) if (name.startsWith('data-') && !name.startsWith('data-marble-')) out[name.slice(5)] = value;
  for (const w of qsa(el, '[data-marble-field]')) {
    const n = w.getAttribute('data-marble-field');
    if (ownerHolderEl(w) !== el || isControlEl(w) || w.localName === 'output' || n in out || TYPES[decl?.fields.get(n)?.type] === 'scalar' || !/^[a-z][a-z0-9_-]*$/.test(n)) continue;
    out[n] = w.getAttribute('src') || (w.localName === 'a' ? w.getAttribute('href') : null) || w.textContent;
  }
  return out;
}
// "Ada" back to the record it names, when this list has one.
function refBack(model, coll, f, v) {
  const t = named(model, coll.scope, f.of);
  if (!t) return null;
  const hit = t.records.find((r) => r.key === v || r.id === v) || t.records.find((r) => String(display({ type: 'ref', of: f.of, scope: coll.scope }, r.key || r.id, model)).toLowerCase() === String(v).toLowerCase());
  return hit ? hit.key || hit.id : null;
}
