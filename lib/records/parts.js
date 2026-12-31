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
// and a paste mints new ones. Where it came from is kept in data-marble-copied-from.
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
  breaksTogether, chainOf, fieldIn, unrange,
} from './core.js';
import { formatDecl, parsePlace, parseDo } from './decl.js';

// Attributes the runtime sets for the page alone.
// A choice between two people's answers is this document's to make: a copy takes
// what is in effect, and brings nobody's name with it.
const BOTH = 'data-marble-both';
export const PAGE_ONLY_ATTRS = ['data-marble-ranged', 'contenteditable', 'data-marble-broken', 'data-marble-cannot', 'data-marble-drawn', 'data-marble-form', 'data-marble-eased', 'data-marble-column', 'draggable', 'aria-invalid', 'spellcheck'];
// Markers the records runtime answers; a part holding any of them needs it.
export const RUNTIME_MARKERS = '[data-marble-records],[data-marble-record],[data-marble-field],[data-marble-bind],[data-marble-do],[data-marble-calc],[data-marble-show],[data-marble-kind],[data-marble-part],dp-collection';
// What easing writes to draw by is in a style beside the author's own.
const dropDrawnStyle = (n) => {
  const was = n.getAttribute('style');
  if (!was || !was.includes('--marble-')) return;
  const now = was.replace(/--marble-(?:cols|least|wide):[^;]*;?\s*/g, '').trim();
  if (now) n.setAttribute('style', now); else n.removeAttribute('style');
};
const READS = '[data-marble-field],[data-marble-show],[data-marble-bind],[data-marble-do],[data-marble-calc],[data-marble-kind]';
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
          const v = holder.values[f.name];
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
  let cm = readModel(box);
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
  if (changed) cm = readModel(box);
  // A log left behind: the copy's changes are not logged.
  for (const coll of allCollections(cm)) {
    if (!coll.schemaEl || !coll.schema.log || named(cm, coll.scope, coll.schema.log)) continue;
    editSchema(coll.schemaEl, (o) => { delete o.log; });
    report.settled.push({ what: `${coll.path} › its log`, now: `"${coll.schema.log}" stays behind, so changes to the copy are not logged` });
    changed = true;
  }
  if (changed) cm = readModel(box);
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

  cm = readModel(box);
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
  for (const n of allEls(root)) n.removeAttribute('data-marble-id');
  const from = opts.from ? `${opts.from}${srcId ? `#${srcId}` : ''}` : srcId ? `#${srcId}` : null;
  if (from) root.setAttribute('data-marble-copied-from', from);
  report.from = from;

  report.check = validate(readModel(box));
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
    if (n.k === 'name' || n.k === 'agg') {
      const path = n.k === 'name' ? n.v : n.path;
      const parts = path.split('.');
      let at = c, from = s;
      if (path.startsWith('#')) { if (!named(cm, coll.scope, parts[0])) return true; } else {
        while (parts[0] === 'parent' && parts.length > 1) { parts.shift(); at = at?.parentRec?.coll || null; from = from?.parentRec?.coll || null; if (!at) return true; }
        if (!at.schema.fields.has(parts[0])) {
          if (n.k === 'name') { if (!fieldIn(chainOf(cm, at), parts[0]) && fieldIn(chainOf(model, from), parts[0])) return true; } else {
            let up = at.parentRec?.coll;
            while (up && !up.schema.fields.has(parts[0])) up = up.parentRec?.coll;
            if (!up && !named(cm, coll.scope, parts[0])) return true;
          }
        }
      }
      // Rows are read against their own fields; only what they ask of this one matters here.
      if (n.k !== 'agg' || !n.where) return false;
      const list = fieldIn(chainOf(cm, at), parts[0]);
      return whereLeans(n.where, at, list?.type === 'records' ? list.fields : named(cm, coll.scope, parts[0])?.schema.fields);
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
const cloneDecl = (d) => ({ kind: d.kind, fields: new Map(d.fields), rules: [...d.rules], acts: new Map(d.acts) });
const written = (v) => (v === null || v === undefined || v === false ? null : v === true ? '' : typeof v === 'number' ? String(Math.round(v * 1e9) / 1e9) : typeof v === 'object' ? v.iso ?? null : String(v));
// The declaration of a value written down where it used to be worked out.
const settledSpec = (f) => { const type = ['toggle', 'date', 'datetime', 'month', 'money', 'percent', 'number', 'rating'].includes(f.type) ? f.type : TYPES[f.type] === 'scalar' && f.type !== 'ref' && f.type !== 'refs' ? f.type : 'string'; return { type, ...(type === 'money' ? { currency: f.currency } : {}), ...(type === 'choice' || type === 'tags' ? { options: f.options } : {}), ...(f.raw?.label ? { label: f.raw.label } : {}) }; };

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
    }
    if (names.length) report.wrapped = names[0];
    return out;
  };

  let root, stateFrom = null, listed = null;
  const holderRec = (e) => recordOf(model, e);
  const items = els.every(isItemEl);
  if (els.length > 1 && !(items && els.every((e) => holderRec(e).coll === holderRec(el).coll))) throw new Error('several things copy together when they are items of one list');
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
      const src = stateFrom.coll;
      const decl = src.single ? declFor(model, stateFrom.el) : src.decl;
      if (decl) {
        const next = { kind: decl.kind, fields: new Map(), rules: [...decl.rules], acts: new Map(decl.acts) };
        const places = selfAndBelow(root, '[data-marble-field]').filter((x) => back.has(x) && ownerHolderEl(back.get(x)) === stateFrom.el);
        const names = new Set(places.map((x) => parsePlace(x.getAttribute('data-marble-field'))?.name).filter(Boolean));
        for (const [name, spec] of decl.fields) {
          const f = src.schema.fields.get(name);
          if (spec.type === 'records') { if (places.some((x) => isListEl(back.get(x)) && parsePlace(x.getAttribute('data-marble-field')).name === name)) next.fields.set(name, spec); continue; }
          if (!spec.calc && TYPES[spec.type] !== 'scalar') {
            if (!names.has(name)) continue;
            const home = places.some((x) => stateFrom.words[name] === back.get(x));
            if (home) { next.fields.set(name, spec); continue; }
            // Only a reader of the words came along: the words become a value.
            next.fields.set(name, { type: 'string', ...(spec.label ? { label: spec.label } : {}) });
            const v = stateFrom.values[name];
            if (v) root.setAttribute(`data-${name}`, String(v).replace(/<[^>]*>/g, ''));
            continue;
          }
          next.fields.set(name, spec);
          const v = stateFrom.values[name];
          if (!f.calc && v !== null && v !== undefined) root.setAttribute(`data-${name}`, v);
        }
        root.setAttribute('data-marble-part', formatDecl(next));
      } else root.setAttribute('data-marble-part', src.kind || 'part');
      report.carried.push(`the values of ${src.single ? `the part "${src.path}"` : `${/^[aeiou]/.test(src.kind) ? 'an' : 'a'} ${src.kind} of "${src.name}"`}`);
    }
  }
  if (listed) {
    // A list is held by a part that says so.
    const list = root;
    for (const t of kids(list)) if (t.localName === 'template') for (const s of kids(t.content || t)) if (s.hasAttribute('data-marble-part') && !declOn(s) && listed.decl) s.setAttribute('data-marble-part', listed.decl.source);
    root = shell(listed.containers[0], root);
    if (root === list) { root = make(inlineTag(list) ? 'span' : 'div'); root.appendChild(list); report.wrapped = 'list'; }
    root.setAttribute('data-marble-part', `${listed.name} { ${listed.name}: list of ${listed.kind} }`);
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

  const box = make('div');
  box.appendChild(root);
  settleDeclared(model, box, { back, stateFrom, root, report });

  if (opts.history === false) for (const t of qsa(root, 'template[data-marble-versions]')) t.remove();
  const srcId = (listed && els.length > 1 ? ownerContainer(el) : el).getAttribute('data-marble-id');
  for (const n of allEls(root)) n.removeAttribute('data-marble-id');
  const from = opts.from ? `${opts.from}${srcId ? `#${srcId}` : ''}` : srcId ? `#${srcId}` : null;
  if (from) root.setAttribute('data-marble-copied-from', from);
  report.from = from;
  report.part = kindOf(root);
  report.check = validate(readModel(box));
  box.removeChild ? box.removeChild(root) : root.remove();
  return { html: root.outerHTML.replace(BARE, '$1'), root, sources: back, ...report };
}
const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'section', 'article', 'aside', 'figure', 'blockquote', 'pre', 'ul', 'ol', 'dl', 'table', 'header', 'footer', 'form', 'fieldset', 'details', 'main', 'nav', 'hr', 'li']);
const full = (model, el) => { const d = declFor(model, el); return declOn(el) || !d ? el.getAttribute('data-marble-part') : d.source; };
const inlineTag = (el) => el.localName === 'span';
function scrubPage(root, extra = []) {
  const names = new Set([...PAGE_ONLY_ATTRS, ...(extra || [])]);
  const walk = (n) => {
    for (const c of kids(n)) { if (c.hasAttribute('data-marble-transient')) { c.remove(); continue; } walk(c); }
    unrange(n);
    dropDrawnStyle(n);
    for (const a of names) n.removeAttribute(a);
    n.removeAttribute(BOTH);
    const was = n.getAttribute('class');
    if (was) { const kept = was.split(/\s+/).filter((c) => c && !c.startsWith('marble-')).join(' '); if (kept !== was) { if (kept) n.setAttribute('class', kept); else n.removeAttribute('class'); } }
  };
  walk(root);
}

// What a copy still reads that stayed behind is written into it as it read
// when it was copied, in its declaration and on its elements.
function settleDeclared(model, box, { back, stateFrom, root, report }) {
  const sourceOf = (r) => (r.el === root && stateFrom ? stateFrom : back.has(r.el) ? recordOf(model, back.get(r.el)) : null);
  const rewrite = (coll, fn) => {
    const els = coll.records.map((r) => r.el).concat(coll.containers.map(seedIn).filter(Boolean));
    const was = els.map(declOn).find(Boolean);
    if (!was) return;
    const next = cloneDecl(was);
    fn(next);
    const text = formatDecl(next);
    for (const e of els) e.setAttribute('data-marble-part', text);
  };
  let cm = readModel(box);
  const place = (coll) => (coll.single ? coll.kind : `${coll.name}`);
  // Refs into a list left behind read as the title they showed.
  let changed = false;
  for (const coll of allCollections(cm)) {
    if (!coll.v2) continue;
    for (const f of [...coll.schema.fields.values()]) {
      if (f.type !== 'ref' && f.type !== 'refs') continue;
      const target = named(cm, coll.scope, f.of);
      const keyed = (r) => String(r.values[f.name] || '').split(/\s+/).filter(Boolean);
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
  if (changed) cm = readModel(box);
  // Worked-out fields, then rules and acts, that read outside.
  for (const coll of allCollections(cm)) {
    if (!coll.v2) continue;
    const srcs = coll.records.map(sourceOf);
    const srcColl = srcs.find(Boolean)?.coll || null;
    for (const f of [...coll.schema.fields.values()]) {
      if (!f.calc || !f.ast) continue;
      const pairs = coll.records.map((r, i) => {
        let a = null, b;
        try { a = srcs[i] ? calc(model, srcs[i].coll.schema.fields.get(f.name)?.ast || f.ast, srcs[i]) : null; } catch { a = null; }
        try { b = calc(cm, f.ast, r); } catch { b = Symbol('unread'); }
        return [r, a, b];
      });
      if (!leansOut(f.ast, coll, srcColl, cm, model) && pairs.every(([, a, b]) => typeof b !== 'symbol' && sameValue(a, b))) continue;
      const sf = srcColl?.schema.fields.get(f.name) || f;
      for (const [r, a] of pairs) { const v = written(a); if (v === null) r.el.removeAttribute(`data-${f.name}`); else r.el.setAttribute(`data-${f.name}`, v); }
      rewrite(coll, (d) => { d.fields.set(f.name, settledSpec(sf)); });
      report.settled.push({ what: `${place(coll)} › ${f.name}`, was: f.calc, now: pairs.length === 1 ? formatWorked(pairs[0][1], sf, model) : 'the values they had' });
    }
    const lean = (ast) => ast && leansOut(ast, coll, srcColl, cm, model);
    const lostRules = coll.schema.rules.filter((r) => lean(r.ast));
    const lostActs = [...(coll.schema.acts?.values() || [])].filter((a) => lean(a.whenAst) || a.sets.some((s) => lean(s.ast)));
    const kindDecl = coll.records[0] && declOn(coll.records[0].el);
    const missing = kindDecl ? [...kindDecl.acts.values()].filter((a) => a.sets.some((s) => !kindDecl.fields.has(s.field))) : [];
    if (lostRules.length || lostActs.length || missing.length) {
      const gone = new Set([...lostActs, ...missing].map((a) => a.name));
      rewrite(coll, (d) => { d.rules = d.rules.filter((r) => !lostRules.some((x) => x.test === r.test && x.says === r.says)); for (const n of gone) d.acts.delete(n); });
      for (const r of lostRules) report.settled.push({ what: `the rule "${r.says}"`, was: r.test, now: 'left behind: it reads what is around the original' });
      for (const n of gone) report.settled.push({ what: `the act "${n}"`, now: 'left behind: it reads or sets what is not in the copy' });
      for (const r of coll.records) for (const b of qsa(r.el, '[data-marble-do]')) if (ownerHolderEl(b) === r.el && gone.has(parseDo(b.getAttribute('data-marble-do')).verb)) { b.removeAttribute('data-marble-do'); b.setAttribute('disabled', ''); }
    }
  }
  cm = readModel(box);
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
  for (const out of cm.outputs) {
    const src = outOf.get(back.get(out.el));
    if (!src || !src.ast || !out.ast || !out.v2) continue;
    let a, b;
    try { a = calc(model, src.ast, at(src), null, src.el); } catch { a = null; }
    try { b = calc(cm, out.ast, out.recEl ? recordOf(cm, out.recEl) : null, null, out.el); } catch { b = Symbol('unread'); }
    if (typeof b !== 'symbol' && sameValue(a, b)) continue;
    settle(out.el, formatWorked(a, src.shape, model), out.expr);
  }
  for (const { el: e, text, control } of cm.lost) {
    const from = back.get(e);
    if (!from) continue;
    if (control) { e.removeAttribute('data-marble-field'); e.setAttribute('disabled', ''); report.dangling.push(`a control for "${text}"`); continue; }
    const src = outOf.get(from), show = showOf.get(from);
    if (src?.ast) { let a = null; try { a = calc(model, src.ast, at(src), null, src.el); } catch { /* */ } settle(e, formatWorked(a, src.shape, model), text); } else if (show) settle(e, display(show.f, show.rec.values[show.f.name], model), text);
  }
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
    if (!d || d.fields.size !== 1 || [...d.fields.values()][0].type !== 'records' || d.rules.length || d.acts.size) return null;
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
  const items = kindOf(root) === coll.kind ? [root] : carriedItems(root);
  if (!items?.length || items.some((x) => kindOf(x) !== coll.kind)) return null;
  const want = coll.decl ? formatDecl(coll.decl) : null;
  const ops = [], undo = [], left = new Set(), ids = [];
  const at = before && isItemEl(before) && ownerContainer(before) === listEl ? before : null;
  for (const it of items) {
    for (const s of kids(it)) if (s.localName === 'style' && s.hasAttribute('data-marble-look')) s.remove();
    const mine = declOn(it);
    const same = mine && want && formatDecl(mine) === want;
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
