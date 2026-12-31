// Marble records: the meaning of an app's state, declared on the elements that
// draw it, and the one set of ops each change files.
//
// This file is the whole layer as a pure function of a DOM: it reads records,
// checks them, and plans the ops for a gesture. The page's runtime, a Node
// client, an agent and a phone all call the same `plan`, so a change is the same
// ops whoever makes it. It never touches the page or the host: callers apply and
// file what it returns.
//
// Two spellings read into one model. Marble's own puts records on any element:
//
//   <ul data-marble-records="tasks">
//     <li data-marble-record data-status="todo" data-due="2026-12-09">
//       <span data-marble-field="title">Book flights</span>
//     </li>
//   </ul>
//   <script type="application/json" data-marble-schema="tasks">
//     {"fields": {"title": "text", "status": {"type": "choice", "options": ["todo", "done"]}, "due": "date"}}
//   </script>
//
// Since 0.4 a part says what it is on itself (language 2, docs/LANGUAGE.md), and
// a list is a field that holds parts of one kind:
//
//   <section data-marble-part="project { tasks: list of task; done: calc(count(tasks where status = done)) }">
//     <ul data-marble-field="tasks">
//       <li data-marble-part="task { title: words; status: to-do | done }" data-status="to-do">
//         <span data-marble-field="title">Book flights</span>
//       </li>
//     </ul>
//   </section>
//
// DPML 2.x's (dp-collection, dp-field, dp-item, fields as bare attributes) is
// read as the same records, so every DPML file is a Marble records file.
// All three read into one model, and everything below the reading is shared.

import { parse as parseExpr, evaluate, verdict, truthy, ExprError, isDate } from './expr.js';
import { ask, said, sourceAt } from './source.js';
import { parseDecl, parsePlace, parseDo, formatDecl, VERBS, LINK, lineFor, parseLink, answersOn, forgetAgreed, unlinked, SEEN } from './decl.js';

export const VERSION = '2';

// ------------------------------------------------------------------ fields
// Where each type is kept. Words are elements, so two people typing in two
// fields never meet; every other value is one attribute on the record.
export const TYPES = {
  text: 'words', 'long-text': 'words', code: 'words',
  choice: 'scalar', toggle: 'scalar', person: 'scalar', date: 'scalar', datetime: 'scalar',
  time: 'scalar', month: 'scalar', number: 'scalar', money: 'scalar', range: 'scalar',
  rating: 'scalar', percent: 'scalar', url: 'scalar', email: 'scalar', tags: 'scalar', dates: 'scalar',
  color: 'scalar', ref: 'scalar', refs: 'scalar', place: 'scalar', reactions: 'scalar', anchor: 'scalar',
  string: 'scalar',
  image: 'media', file: 'media', audio: 'media', video: 'media',
  records: 'records', referrers: 'worked',
};
export const LIST_TYPES = new Set(['tags', 'refs', 'dates']);
export const NUMERIC = new Set(['number', 'money', 'range', 'rating', 'percent']);
const RICH_TAGS = new Set(['b', 'strong', 'i', 'em', 'a', 'code', 'br', 'u', 's', 'mark', 'sub', 'sup']);
const FIELD_NAME = /^[a-z][a-z0-9_-]*$/;
const NAME_ONLY = FIELD_NAME;

// Selectors for both spellings.
export const SEL = {
  container: '[data-marble-records], dp-collection, [data-marble-field]',
  record: '[data-marble-record], dp-item, [data-marble-part]',
};
// The selectors only narrow the search: a field is a container only when it is
// a list, and a part a record only when it is an item.
export const containersIn = (el) => qsa(el, SEL.container).filter(isContainer);
export const recordsIn = (el) => qsa(el, SEL.record).filter(isRecordEl);
const PART = 'data-marble-part';
const FIELD = 'data-marble-field';
export const WHEN = 'data-marble-when';
const has = (el, name) => !!el && el.nodeType === 1 && el.hasAttribute(name);

// What an element is depends on what is around it, and one reading of the page
// asks the same of the same elements many times over. The page holds still
// while it is read, so each answer is kept until that reading ends, and no
// longer: nothing here can go stale.
let reading = null;
function remember(what, el, work) {
  if (!reading || !el) return work(el);
  const kept = reading[what];
  let v = kept.get(el);
  if (v === undefined) kept.set(el, v = work(el));
  return v;
}
// Runs `fn` as one reading. A reading inside another shares what it knows.
// `fn` must not change the page.
export function asOneReading(scope, fn) {
  if (reading) return fn();
  reading = { scope, list: new Map(), item: new Map(), container: new Map(), holder: new Map(), patterns: null };
  try { return fn(); } finally { reading = null; }
}

// ---- language 2: what an element is, read from the element and what is
// around it, so nothing has to be kept in step with the page.
// The kind's name, and the declaration when the element carries it in full.
export const kindOf = (el) => { const t = el.getAttribute(PART) || ''; const i = t.indexOf('{'); return (i < 0 ? t : t.slice(0, i)).trim(); };
export const declOn = (el) => ((el.getAttribute(PART) || '').includes('{') ? parseDecl(el.getAttribute(PART)) : null);
const CONTROLS = new Set(['input', 'select', 'textarea']);
export const isControlEl = (el) => CONTROLS.has(el.localName);
// What a value is drawn in rather than kept in.
const isReaderEl = (el) => isControlEl(el) || el.localName === 'output';
const firstPart = (el) => kids(el).find((c) => has(c, PART)) || null;
export const seedIn = (el) => { for (const t of kids(el)) if (t.localName === 'template') { const f = kids(t.content || t)[0]; if (has(f, PART)) return f; } return null; };
// A list: an element whose field is declared "list of …" by the part around
// it, or, where nothing declares the field, one that holds parts.
export const isListEl = (el) => remember('list', el, readsAsList);
function readsAsList(el) {
  if (!has(el, FIELD) || isReaderEl(el)) return false;
  const place = parsePlace(el.getAttribute(FIELD));
  if (!place) return false;
  for (let n = el.parentElement; n; n = n.parentElement) {
    if (!has(n, PART)) continue;
    const f = declOn(n)?.fields.get(place.name);
    if (f) return f.type === 'records';
    break;
  }
  return !!(firstPart(el) || seedIn(el));
}
// An item: a part whose nearest list comes before any other part around it.
export const isItemEl = (el) => remember('item', el, readsAsItem);
function readsAsItem(el) {
  if (!has(el, PART)) return false;
  for (let n = el.parentElement; n; n = n.parentElement) { if (n.localName === 'template') return false; if (isListEl(n)) return true; if (has(n, PART)) return false; }
  return false;
}

const isContainer = (el) => el.nodeType === 1 && (el.hasAttribute('data-marble-records') || el.localName === 'dp-collection' || isListEl(el));
const isRecordEl = (el) => el.nodeType === 1 && (el.hasAttribute('data-marble-record') || el.localName === 'dp-item' || isItemEl(el));
// A part is any element with data-marble-part: a piece of the page that can be
// copied out whole. Standing on its own it is a wall: nothing inside it belongs
// to a record or a collection outside it, and names inside it are looked up
// inside it first. An item in a list is a record of that list instead.
export const isPartEl = (el) => has(el, PART) && !isItemEl(el);
// What holds values: a record, or a part (which may keep values of its own).
const isHolderEl = (el) => isRecordEl(el) || isPartEl(el);
const spellingOf = (el) => (el.localName === 'dp-collection' || el.localName === 'dp-item' ? 'dpml' : 'marble');

// The attribute a scalar field is kept in, and the selector for a words field.
export const attrFor = (coll, name) => (coll.spelling === 'dpml' ? name : `data-${name}`);
const wordSelector = (coll, name) => (coll.spelling === 'dpml' ? `[field="${name}"]` : `[data-marble-field="${name}"]`);
const fieldAttr = (coll) => (coll.spelling === 'dpml' ? 'field' : 'data-marble-field');

const kids = (el) => Array.from(el.children || []);
// In a drawing (SVG) a <template> is an element like any other, so what is in
// it is on the page as far as a selector can tell. It is still a pattern.
const patterned = (el) => { for (let n = el.parentElement; n; n = n.parentElement) if (n.localName === 'template') return true; return false; };
function mayHoldPatterns(el) {
  if (!onPage(el)) return !!el.querySelector('svg template');
  reading.patterns ??= !!reading.scope.querySelector('svg template');
  return reading.patterns && !!el.querySelector('svg template');
}
const qsa = (el, sel) => { const all = Array.from(el.querySelectorAll(sel)); return all.length && mayHoldPatterns(el) ? all.filter((e) => !patterned(e)) : all; };

function ancestor(el, test) {
  for (let n = el.parentElement; n; n = n.parentElement) { if (test(n)) return n; if (isPartEl(n)) return null; }
  return null;
}
export const ownerRecordEl = (el) => ancestor(el, isRecordEl);
export const ownerContainer = (el) => remember('container', el, (x) => ancestor(x, isContainer));
// The record or part whose values an element reads: the nearest one around it.
export const ownerHolderEl = (el) => remember('holder', el, (x) => ancestor(x, isHolderEl));
// The part an element sits in, counting itself; null for the page.
export function partElOf(el) {
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (isPartEl(n)) return n;
  return null;
}
export { isContainer, isRecordEl, isHolderEl };

// ------------------------------------------------------------------ schema
function normOptions(list) {
  if (!Array.isArray(list)) return [];
  return list.map((o) => (typeof o === 'string' || typeof o === 'number'
    ? { value: String(o), label: String(o) }
    : { value: String(o.value ?? o.label ?? ''), label: String(o.label ?? o.value ?? ''), limit: o.limit ?? null, to: o.to ? [].concat(o.to).map(String) : null, when: o.when ?? null }));
}

function normField(name, raw, issues, where) {
  const spec = typeof raw === 'string' ? { type: raw } : { ...(raw || {}) };
  const f = {
    name,
    type: spec.type || (spec.calc ? 'number' : 'text'),
    label: spec.label || name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()),
    options: normOptions(spec.options || spec.enum),
    calc: spec.calc || null,
    of: spec.of ? String(spec.of).replace(/^#/, '') : null,
    by: spec.by || null,
    where: spec.where || null,
    min: spec.min ?? spec.minimum ?? null,
    max: spec.max ?? spec.maximum ?? null,
    step: spec.step ?? null,
    pattern: spec.pattern ?? null,
    required: !!spec.required,
    currency: spec.currency || (spec.type === 'money' ? 'USD' : null),
    one: !!spec.one,
    none: !!spec.none,
    look: !!spec.look,
    locked: !!spec.locked,
    default: spec.default ?? null,
    list: spec.list || null,
    from: spec.from || null,
    link: spec.link || null,
    fields: null,
    raw: spec,
  };
  if (!(f.type in TYPES)) issues.push({ level: 'error', code: 'unknown-type', msg: `${where}: field "${name}" has type "${f.type}", which is not a field type (${Object.keys(TYPES).join(', ')})` });
  if (!FIELD_NAME.test(name)) issues.push({ level: 'error', code: 'field-name', msg: `${where}: "${name}" is not a field name (lowercase letters, digits, hyphens and underscores, starting with a letter)` });
  if (f.type === 'choice' && !f.options.length) issues.push({ level: 'error', code: 'no-options', msg: `${where}: the choice field "${name}" lists no options` });
  if ((f.type === 'ref' || f.type === 'refs' || f.type === 'referrers') && !f.of) issues.push({ level: 'error', code: 'ref-of', msg: `${where}: the ${f.type} field "${name}" needs "of", the collection it points into` });
  if (f.calc) { try { f.ast = parseExpr(f.calc); } catch (e) { issues.push({ level: 'error', code: 'calc', msg: `${where}: the calc of "${name}" does not read: ${e.message}` }); } }
  if (f.type === 'records' && !f.list) f.fields = readFieldMap(spec.fields || {}, issues, `${where}.${name}`);
  return f;
}

function readFieldMap(obj, issues, where) {
  const map = new Map();
  for (const [name, raw] of Object.entries(obj || {})) map.set(name, normField(name, raw, issues, where));
  return map;
}

function normRules(list, issues, where) {
  const out = [];
  for (const r of Array.isArray(list) ? list : []) {
    const rule = { test: r.test || '', says: r.says || '', refuse: !!r.refuse, all: r.for === 'all' };
    if (!rule.test || !rule.says) { issues.push({ level: 'error', code: 'rule', msg: `${where}: a rule needs both "test" and "says"` }); continue; }
    try { rule.ast = parseExpr(rule.test); } catch (e) { issues.push({ level: 'error', code: 'rule', msg: `${where}: the rule "${rule.says}" does not read: ${e.message}` }); continue; }
    out.push(rule);
  }
  return out;
}

function normUnique(u) {
  if (!u) return [];
  if (typeof u === 'string') return [u.trim().split(/\s+/)];
  if (Array.isArray(u)) return u.map((g) => (Array.isArray(g) ? g : String(g).trim().split(/\s+/)));
  return [];
}

function schemaFromJSON(text, name, issues) {
  let obj;
  try { obj = JSON.parse(text); } catch (e) {
    issues.push({ level: 'error', code: 'schema-json', msg: `the schema of "${name}" is not JSON: ${e.message}` });
    return null;
  }
  const where = `schema "${name}"`;
  return {
    declared: true,
    fields: readFieldMap(obj.fields || {}, issues, where),
    title: obj.title || null,
    type: obj.type || null,
    key: !!obj.key,
    unique: normUnique(obj.unique),
    rules: normRules(obj.rules, issues, where),
    log: obj.log ? String(obj.log).replace(/^#/, '') : null,
    raw: obj,
  };
}

// The schema a declaration gives. A declaration is written on every part of its
// kind, so what is wrong with it is said once.
function schemaFromDecl(model, decl, depth = 0) {
  const where = `the declaration of "${decl.kind}"`;
  const first = depth === 0 && !model.saidDecls.has(decl.source);
  if (first) model.saidDecls.add(decl.source);
  const issues = first ? model.issues : [];
  for (const msg of decl.issues) issues.push({ level: 'error', code: 'declaration', msg: `${where}: ${msg}` });
  const fields = new Map();
  for (const [name, spec] of decl.fields) {
    const f = normField(name, spec, issues, where);
    if (f.type === 'records') { const of = model.decls.get(f.list); f.fields = of && depth < 3 ? schemaFromDecl(model, of, depth + 1).fields : new Map(); }
    fields.set(name, f);
  }
  const acts = new Map();
  const read = (what, src) => { try { return parseExpr(src); } catch (e) { issues.push({ level: 'error', code: 'act', msg: `${where}: ${what} does not read: ${e.message}` }); return null; } };
  for (const [name, a] of decl.acts) {
    const act = { name, sets: [], when: a.when, whenAst: a.when ? read(`the "when" of "${name}"`, a.when) : null };
    for (const s of a.sets) {
      const f = fields.get(s.field);
      if (!f) { issues.push({ level: 'error', code: 'act', msg: `${where}: the act "${name}" sets "${s.field}", which is not a field` }); continue; }
      if (f.calc || f.type === 'records') { issues.push({ level: 'error', code: 'act', msg: `${where}: the act "${name}" cannot set "${s.field}" (${f.calc ? 'it is worked out' : 'it is a list'})` }); continue; }
      act.sets.push({ ...s, ast: read(`"${s.field} = ${s.expr}" of "${name}"`, s.expr) });
    }
    acts.set(name, act);
  }
  return { declared: true, fields, title: null, type: null, key: false, unique: [], rules: normRules(decl.rules, issues, where), acts, log: null, raw: null, decl };
}
// The declaration an element answers to: its own, or, where it only names its
// kind, the one the file gives that kind.
export const declFor = (model, el) => (has(el, PART) ? declOn(el) || model.decls.get(kindOf(el)) || null : null);
export const sameKind = (a, b) => a.source === b.source || canon(a) === canon(b);
const canon = (decl) => formatDecl(unlinked(decl));
function gatherDecls(scope, into) {
  const look = (el) => { const d = declOn(el); if (d && !into.has(d.kind)) into.set(d.kind, d); };
  if (has(scope, PART)) look(scope);
  for (const el of qsa(scope, `[${PART}]`)) look(el);
  for (const t of qsa(scope, 'template')) if (t.content) gatherDecls(t.content, into);
}

function schemaFromDPML(el, issues) {
  const where = `dp-collection "${el.getAttribute('id') || el.getAttribute('field') || ''}"`;
  const fields = new Map();
  const readFields = (host, into, w) => {
    for (const f of kids(host).filter((c) => c.localName === 'dp-field')) {
      const name = f.getAttribute('name');
      if (!name) continue;
      const spec = { type: f.getAttribute('type') || 'text' };
      for (const a of ['label', 'calc', 'of', 'by', 'where', 'min', 'max', 'step', 'pattern', 'currency']) if (f.hasAttribute(a)) spec[a] = f.getAttribute(a);
      for (const a of ['min', 'max', 'step']) if (spec[a] !== undefined && spec[a] !== '' && !isNaN(+spec[a])) spec[a] = +spec[a];
      if (f.hasAttribute('required')) spec.required = true;
      if (f.hasAttribute('one')) spec.one = true;
      const opts = kids(f).filter((c) => c.localName === 'option');
      if (opts.length) spec.options = opts.map((o) => ({ value: o.getAttribute('value') ?? o.textContent.trim(), label: o.textContent.trim() || o.getAttribute('value'), limit: o.hasAttribute('limit') ? +o.getAttribute('limit') : null, to: o.hasAttribute('to') ? o.getAttribute('to').split(/[\s,]+/).filter(Boolean) : null, when: o.getAttribute('when') }));
      if (spec.type === 'records') { spec.fields = {}; }
      const nf = normField(name, spec, issues, w);
      if (spec.type === 'records') { nf.fields = new Map(); readFields(f, nf.fields, `${w}.${name}`); }
      into.set(name, nf);
    }
  };
  readFields(el, fields, where);
  const rules = kids(el).filter((c) => c.localName === 'dp-rule').map((r) => ({ test: r.getAttribute('test'), says: r.getAttribute('says'), refuse: r.hasAttribute('refuse'), for: r.getAttribute('for') }));
  return {
    declared: true,
    fields,
    title: null,
    type: null,
    key: false,
    unique: normUnique(el.getAttribute('unique')),
    rules: normRules(rules, issues, where),
    log: el.getAttribute('log') ? el.getAttribute('log').replace(/^#/, '') : null,
    raw: null,
  };
}

// A collection with no schema still has records: its fields are whatever its
// records hold. Nothing can be checked, so the validator says so once.
function inferSchema(coll, recordEls) {
  const fields = new Map();
  for (const el of recordEls) {
    for (const { name } of el.attributes) {
      if (coll.spelling === 'marble' && name.startsWith('data-') && !name.startsWith('data-marble-')) {
        const f = name.slice(5);
        if (!fields.has(f)) fields.set(f, normField(f, { type: 'string' }, [], 'inferred'));
      }
    }
    for (const w of qsa(el, `[${fieldAttr(coll)}]`)) {
      if (ownerHolderEl(w) !== el) continue;
      const f = w.getAttribute(fieldAttr(coll));
      if (coll.v2 && (isReaderEl(w) || isListEl(w) || !NAME_ONLY.test(f))) continue;
      if (!fields.has(f)) fields.set(f, normField(f, { type: 'text' }, [], 'inferred'));
    }
  }
  // Inferred scalars are plain strings, so nothing is refused for a schema
  // nobody wrote.
  return { declared: false, fields, title: null, type: null, key: false, unique: [], rules: [], log: null, raw: null };
}

// ------------------------------------------------------------------ names in expressions
// A bare word in an expression is a field when one has that name, else a
// literal. That reads `status = finished` wrongly in a collection that also
// has a `finished` date. So where a choice or tags field is compared with one
// of its own options, the option wins: the word is read as that value.
const CHOICEY = new Set(['choice', 'tags', 'toggle']);
function literalize(ast, at, model, sc = null) {
  if (!ast || typeof ast !== 'object') return ast;
  const fieldOf = (n) => (n.k === 'name' ? fieldIn(at, n.v) : null);
  // The option a word stands for: by its value, or, in quotes, by the label
  // people read.
  const optionOf = (f, n) => {
    if (!f || !CHOICEY.has(f.type) || (n.k !== 'name' && n.k !== 'str')) return null;
    const hit = f.options.find((o) => o.value === n.v) || (n.k === 'str' ? f.options.find((o) => String(o.label).toLowerCase() === n.v.toLowerCase()) : null);
    return hit ? { k: 'str', v: hit.value } : null;
  };
  if (ast.k === 'cmp' && (ast.op === '=' || ast.op === '!=')) {
    const L = ast.l, R = ast.r, lf = fieldOf(L), rf = fieldOf(R);
    // settled = yes, settled = no: said the way the type is.
    const yesNo = (f, n) => (f?.type === 'toggle' && (n.k === 'name' || n.k === 'str') && !fieldIn(at, n.v) && /^(yes|no|on|off)$/i.test(n.v) ? { k: 'bool', v: /^(yes|on)$/i.test(n.v) } : null);
    const right = yesNo(lf, R) || optionOf(lf, R), left = right ? null : yesNo(rf, L) || optionOf(rf, L);
    if (right) { ast.r = right; return ast; }
    if (left) { ast.l = left; return ast; }
  }
  if (ast.k === 'fn' && ast.fn === 'has' && ast.args?.length === 2) { const o = optionOf(fieldOf(ast.args[0]), ast.args[1]); if (o) ast.args[1] = o; }
  if (ast.k === 'agg') {
    let inner = at?.fields;
    if (ast.path.startsWith('#')) inner = model ? named(model, sc, ast.path.slice(1).split('.')[0])?.schema.fields || null : null;
    else {
      const n = ast.path.replace(/^(parent\.)+/, '').split('.')[0];
      const f = fieldIn(at, n);
      if (f?.type === 'records') inner = f.fields;
      else if (model) inner = named(model, sc, n)?.schema.fields || at?.fields;
    }
    if (ast.where) literalize(ast.where, { fields: inner, up: at }, model, sc);
    return ast;
  }
  for (const key of ['l', 'r', 'e', 'where']) if (ast[key]) literalize(ast[key], at, model, sc);
  if (Array.isArray(ast.args)) for (const a of ast.args) literalize(a, at, model, sc);
  return ast;
}
function literalizeModel(model) {
  const visit = (coll) => {
    const fields = coll.schema.fields;
    const sc = coll.scope;
    const at = chainOf(model, coll);
    for (const w of coll.where || []) if (w?.ast) literalize(w.ast, at, model, sc);
    for (const r of coll.schema.rules || []) if (r.ast) literalize(r.ast, at, model, sc);
    for (const a of coll.schema.acts?.values() || []) {
      if (a.whenAst) literalize(a.whenAst, at, model, sc);
      // "status = done" sets the option even where a field is called done.
      for (const s of a.sets) if (s.ast) s.ast = literalize({ k: 'cmp', op: '=', l: { k: 'name', v: s.field }, r: s.ast }, at, model, sc).r;
    }
    for (const f of fields.values()) {
      if (f.ast) literalize(f.ast, at, model, sc);
      if (f.type === 'records' && f.fields) for (const g of f.fields.values()) if (g.ast) literalize(g.ast, { fields: f.fields, up: at }, model, sc);
    }
    for (const rec of coll.records) for (const sub of Object.values(rec.sub)) if (sub.records) visit(sub);
  };
  for (const c of model.list) visit(c);
  for (const out of [...model.outputs, ...model.whens]) {
    if (!out.ast) continue;
    const rec = out.recEl ? recordAt(model, out.recEl) : null;
    literalize(out.ast, rec ? chainOf(model, rec.coll) : null, model, out.scope);
  }
}

// ------------------------------------------------------------------ what a worked-out value is
// amount / split of an amount in euros is an amount in euros, and today - due
// is a number of days: a value drawn on the page is written the way its parts
// are, so nobody says it twice.
const PLAIN = { type: 'number' };
function typeOf(ast, at, deep = 0) {
  if (!ast || deep > 12) return PLAIN;
  const t = (n) => typeOf(n, at, deep + 1);
  // A total of totals asks for its own type on the way to it; once is enough.
  const within = (f, there) => (at.seen.has(f) ? PLAIN : typeOf(f.ast, { ...there, seen: new Set(at.seen).add(f) }, deep + 1));
  const field = (path) => {
    let { fields, up } = at;
    const parts = String(path).replace(/^#/, '').split('.');
    if (path.startsWith('#')) { fields = named(at.model, at.sc, parts.shift())?.schema.fields; up = null; }
    while (parts[0] === 'parent' && parts.length > 1) { fields = up?.fields; up = up?.up || null; parts.shift(); }
    while (up && !fields?.has(parts[0])) { fields = up.fields; up = up.up || null; }
    for (;;) {
      const f = fields?.get(parts.shift());
      if (!f) return null;
      if (!parts.length) return f.ast ? within(f, { ...at, fields, up }) : f;
      fields = f.type === 'records' ? f.fields : f.of ? named(at.model, at.sc, f.of)?.schema.fields : null;
    }
  };
  switch (ast.k) {
    case 'num': case 'neg': return ast.k === 'neg' ? t(ast.e) : PLAIN;
    case 'str': return isDate(ast.v) ? { type: ast.v.includes('T') ? 'datetime' : 'date' } : { type: 'string' };
    case 'today': return { type: 'date' };
    case 'now': return { type: 'datetime' };
    case 'me': return { type: 'string' };
    case 'bool': case 'not': case 'and': case 'or': case 'cmp': return { type: 'toggle' };
    case 'name': { const f = field(ast.v); return !f ? { type: 'string' } : f.type === 'records' ? PLAIN : TYPES[f.type] === 'words' ? { type: 'string' } : f; }
    case 'agg': {
      if (ast.fn === 'count') return PLAIN;
      if (ast.fn === 'share') return { type: 'percent' };
      let f = field(ast.path);
      const [first, ...rest] = ast.path.split('.');
      if (!f && rest.length) {
        for (let u = at.up; u && !f; u = u.up) { const l = u.fields?.get(first); if (l?.type === 'records') f = l.fields?.get(rest[0]); }
        f = f || named(at.model, at.sc, first)?.schema.fields.get(rest[0]);
        if (f?.ast) f = within(f, { ...at, fields: named(at.model, at.sc, first)?.schema.fields, up: at });
      }
      return f && TYPES[f.type] === 'scalar' ? f : PLAIN;
    }
    case 'bin': {
      const L = t(ast.l), R = t(ast.r);
      const day = (x) => x.type === 'date' || x.type === 'datetime';
      if (day(L)) return ast.op === '-' && day(R) ? PLAIN : L;
      if (ast.op === '+' && (L.type === 'string' || R.type === 'string')) return { type: 'string' };
      if (L.type === 'money' && R.type === 'money') return ast.op === '/' ? PLAIN : L;
      if (L.type === 'money' || (R.type === 'money' && ast.op !== '/')) return L.type === 'money' ? L : R;
      if (L.type === 'percent' && R.type === 'percent' && (ast.op === '+' || ast.op === '-')) return L;
      return PLAIN;
    }
    case 'fn': {
      const a = ast.args || [];
      if (['round', 'abs', 'floor', 'ceil', 'min', 'max'].includes(ast.fn)) return a[0] ? t(a[0]) : PLAIN;
      if (ast.fn === 'if') { const x = a[1] ? t(a[1]) : PLAIN; return x.type === 'number' && a[2] ? t(a[2]) : x; }
      if (ast.fn === 'has' || ast.fn === 'contains') return { type: 'toggle' };
      if (ast.fn === 'month') return { type: 'month' };
      if (['initials', 'upper', 'lower'].includes(ast.fn)) return { type: 'string' };
      return PLAIN;
    }
    default: return PLAIN;
  }
}
const typeAt = (model, coll, sc) => ({ model, sc, seen: new Set(), ...(chainOf(model, coll) || { fields: null, up: null }) });
// The record around one: the item that holds its list, or, for a part that
// stands alone, whatever it stands in.
export function around(model, rec) {
  if (rec.parent) return rec.parent;
  const el = rec.coll.v2 && rec.coll.single && rec.el ? ownerHolderEl(rec.el) : null;
  return el ? recordAt(model, el) : null;
}
const collAround = (model, coll) => coll?.parentRec?.coll || (coll?.single && coll.records[0] ? around(model, coll.records[0])?.coll : null) || null;
// Its fields, and those of what is around it: where a plain name is looked for.
export function chainOf(model, coll) { return coll ? { fields: coll.schema.fields, coll, up: chainOf(model, collAround(model, coll)) } : null; }
export function fieldIn(chain, name) { for (let c = chain; c; c = c.up) if (c.fields?.has(name)) return c.fields.get(name); return null; }
function typeModel(model) {
  for (const coll of allCollections(model)) {
    if (!coll.v2) continue;
    const at = typeAt(model, coll, coll.scope);
    const found = [];
    for (const f of coll.schema.fields.values()) if (f.ast) found.push([f, typeOf(f.ast, at)]);
    for (const [f, t] of found) { f.type = t.type === 'number' && f.raw?.currency ? 'money' : t.type; if (t.type === 'money') f.currency = f.raw?.currency || t.currency || 'USD'; if (t.options) f.options = t.options; if (t.max !== undefined && t.type === 'rating') f.max = t.max; }
  }
  for (const out of model.outputs) {
    if (!out.v2 || !out.ast) continue;
    const rec = out.recEl ? recordAt(model, out.recEl) : null;
    out.shape = typeOf(out.ast, typeAt(model, rec?.coll || null, out.scope));
  }
}
// A worked-out value as its shape says to draw it.
export function formatWorked(v, shape, model = null) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (!shape || shape.type === 'toggle' || shape.type === 'string') return String(v);
  if (NUMERIC.has(shape.type) && typeof v !== 'number') return String(v);
  return display(shape, String(typeof v === 'number' ? Math.round(v * 1e9) / 1e9 : v), model);
}

// ------------------------------------------------------------------ reading
// The model: every collection, its records and their values, read from the
// DOM as it is now. Cheap enough to read again after every change.
export function readModel(root, opts = {}) {
  return asOneReading(root.documentElement || root, () => readPage(root, opts));
}
function readPage(root, opts) {
  const doc = root.documentElement ? root : root.ownerDocument || root;
  const scope = root.documentElement ? root.documentElement : root;
  const issues = [];
  const model = { root: scope, doc, collections: new Map(), list: [], outputs: [], issues, me: opts.me ?? null, scopes: new Map(), kinds: new Map(), kindUses: [], decls: new Map(), saidDecls: new Set(), shows: [], binds: [], lost: [], whens: [] };
  gatherDecls(scope, model.decls);

  // Scopes: the page, and one for each part. A name is looked up in the part
  // it is written in, then in the parts around it, then on the page.
  const top = { el: null, name: null, path: '', parent: null, collections: model.collections, schemas: new Map(), byKind: new Map(), own: null, state: null, kids: [] };
  model.scopes.set(null, top);
  model.top = top;
  for (const el of (isPartEl(scope) ? [scope] : []).concat(qsa(scope, '[data-marble-part]'))) {
    if (!isPartEl(el)) continue;
    const up = el.parentElement ? partElOf(el.parentElement) : null;
    const parent = model.scopes.get(up) || top;
    const sc = { el, name: kindOf(el) || el.localName, path: '', parent, collections: new Map(), schemas: new Map(), byKind: new Map(), own: null, state: null, kids: [] };
    parent.kids.push(sc);
    model.scopes.set(el, sc);
  }
  // A part's path names it from the page down; two parts of one name side by
  // side (one copy pasted twice) are told apart by their ids.
  const label = (sc) => {
    const twins = sc.parent.kids.filter((k) => k.name === sc.name);
    if (twins.length < 2) return sc.name;
    return `${sc.name}@${sc.el.getAttribute('data-marble-id') || twins.indexOf(sc) + 1}`;
  };
  const paths = (sc) => { for (const k of sc.kids) { k.path = (sc.path ? sc.path + '/' : '') + label(k); paths(k); } };
  paths(top);

  for (const s of qsa(scope, 'script[data-marble-schema]')) {
    const n = s.getAttribute('data-marble-schema');
    const sc = scopeOf(model, s);
    if (!n) {
      // Unnamed, inside a part: the fields the part itself keeps.
      if (!sc.el) issues.push({ level: 'error', code: 'schema-unnamed', msg: 'a schema needs a name (data-marble-schema="…"), unless it sits in a part, where it describes the part\'s own fields', el: s });
      else if (sc.own) issues.push({ level: 'error', code: 'schema-twice', msg: `the part "${sc.path}" has two schemas for its own fields`, el: s });
      else sc.own = s;
      continue;
    }
    if (sc.schemas.has(n)) issues.push({ level: 'error', code: 'schema-twice', msg: `two schemas are named "${n}"${sc.el ? ` in the part "${sc.path}"` : ''}` });
    else sc.schemas.set(n, s);
  }
  for (const sc of model.scopes.values()) {
    sc.schemaView = {
      has: (n) => !!schemaNamed(sc, n),
      get: (n) => schemaNamed(sc, n),
    };
  }

  const allContainers = containersIn(scope);
  // A list that a part declares is that part's own; it is read with the part.
  const topContainers = allContainers.filter((c) => !ownerRecordEl(c) && !(isListEl(c) && declFor(model, ownerHolderEl(c))));

  // Top-level collections, by part and name: several containers with one name
  // in one part are one collection whose records are placed by value (a
  // board's columns). The same name in two parts is two collections.
  const byScope = new Map();
  for (const c of topContainers) {
    const name = c.localName === 'dp-collection' ? c.getAttribute('id') || '' : listName(c);
    if (!name) { issues.push({ level: 'error', code: 'no-name', msg: 'a collection has no name (data-marble-records="…")', el: c }); continue; }
    const sc = scopeOf(model, c);
    if (!byScope.has(sc)) byScope.set(sc, new Map());
    const byName = byScope.get(sc);
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(c);
  }
  for (const [sc, byName] of byScope) {
    for (const [name, containers] of byName) {
      const coll = makeCollection(model, name, containers, null, null, sc.schemaView, issues, sc);
      sc.collections.set(name, coll);
      if (coll.kind) addKind(sc, coll);
      model.list.push(coll);
    }
  }

  // What a part keeps of its own: data-* on the part element, typed by the
  // unnamed schema inside it. It reads, checks and changes like one record.
  for (const sc of model.scopes.values()) {
    if (!sc.el) continue;
    const hasData = [...sc.el.attributes].some(({ name }) => name.startsWith('data-') && !name.startsWith('data-marble-'));
    const decl = declFor(model, sc.el);
    if (!sc.own && !hasData && !decl) continue;
    const coll = {
      name: sc.name, path: sc.path, spelling: 'marble', containers: [], parentRec: null, field: null,
      records: [], seed: null, schema: null, pointedAt: false, where: [], scope: sc, single: true, schemaEl: sc.own,
    };
    if (decl) { coll.v2 = true; coll.kind = decl.kind; coll.schema = schemaFromDecl(model, decl); }
    else coll.schema = sc.own ? schemaFromJSON(sc.own.textContent, `the part "${sc.path}"`, issues) : null;
    if (!coll.schema) coll.schema = inferSchema(coll, [sc.el]);
    for (const f of coll.schema.fields.values()) if (!f.scope) f.scope = sc;
    coll.records.push(readRecord(model, coll, sc.el, sc.schemaView, issues));
    sc.state = coll;
    model.list.push(coll);
  }

  // Records outside any collection are an author's slip.
  for (const r of recordsIn(scope)) {
    if (!ownerContainer(r)) issues.push({ level: 'error', code: 'loose-record', msg: 'a record sits outside any collection', el: r });
  }

  // Values worked out on the page: <output data-marble-calc="…">.
  for (const el of qsa(scope, '[data-marble-calc]')) {
    const expr = el.getAttribute('data-marble-calc');
    const recEl = isHolderEl(el) ? el : ownerHolderEl(el);
    const out = { el, expr, recEl, scope: scopeOf(model, el), format: el.getAttribute('data-marble-format') || null };
    try { out.ast = parseExpr(expr); } catch (e) { issues.push({ level: 'error', code: 'calc', msg: `data-marble-calc="${expr}" does not read: ${e.message}`, el }); }
    model.outputs.push(out);
  }
  readPlaces(model, scope, issues);
  // Shown only while something holds: a view, an empty list, a step.
  for (const el of qsa(scope, `[${WHEN}]`)) {
    const expr = el.getAttribute(WHEN).trim(), when = { el, expr, recEl: isHolderEl(el) ? el : ownerHolderEl(el), scope: scopeOf(model, el) };
    try { when.ast = parseExpr(expr); model.whens.push(when); } catch (e) { issues.push({ level: 'error', code: 'when', msg: `${WHEN}="${expr}" does not read: ${e.message}`, el }); }
  }

  // Kinds: scripts that draw a part, kept by name and version
  // (<script type="marble/kind" data-marble-defines="loop@1">) and used by
  // data-marble-kind="loop@1".
  for (const s of qsa(scope, KIND_DEF)) {
    const k = s.getAttribute('data-marble-defines') || '';
    if (!model.kinds.has(k)) model.kinds.set(k, []);
    model.kinds.get(k).push(s);
  }
  for (const el of qsa(scope, '[data-marble-kind]')) model.kindUses.push(el);
  model.heldKinds = new Set(qsa(scope, 'script[type="marble/kind-held"][data-marble-defines]').map((s) => s.getAttribute('data-marble-defines')));

  literalizeModel(model);
  typeModel(model);
  // Keys are minted for a collection that is pointed at.
  for (const coll of allCollections(model)) for (const f of coll.schema.fields.values()) {
    if (f.type === 'ref' || f.type === 'refs' || f.type === 'referrers') { const t = f.of ? named(model, coll.scope, f.of) : null; if (t) t.pointedAt = true; }
  }
  return model;
}

export const KIND_DEF = 'script[type="marble/kind"][data-marble-defines]';

// The scope an element's names are looked up in.
export function scopeOf(model, x) {
  if (!x) return model.top;
  if (x.collections && x.schemas) return x; // already a scope
  const el = x.nodeType === 1 ? x : null;
  if (!el) return model.top;
  return model.scopes.get(partElOf(el)) || model.top;
}
function schemaNamed(sc, n) {
  for (let s = sc; s; s = s.parent) if (s.schemas.has(n)) return s.schemas.get(n);
  return null;
}
// A collection by name, seen from a scope, an element or the page: the part
// it is asked from first, then the parts around it. "a/b/tasks" names one by
// its path from the page.
export function named(model, from, name) {
  if (!name) return null;
  const n = String(name).replace(/^#/, '');
  if (n.includes('/')) return allCollections(model).find((c) => c.path === n) || null;
  for (let s = scopeOf(model, from); s; s = s.parent) {
    if (s.collections.has(n)) return s.collections.get(n);
    // "ref person" names a kind: the list that holds that kind.
    if (s.byKind?.has(n)) return s.byKind.get(n)[0];
  }
  return null;
}
const listName = (c) => (isListEl(c) ? parsePlace(c.getAttribute(FIELD)).name : c.getAttribute('data-marble-records') || '');
function addKind(sc, coll) { if (!sc.byKind.has(coll.kind)) sc.byKind.set(coll.kind, []); sc.byKind.get(coll.kind).push(coll); }

// Language 2 writes a value's place one way, data-marble-field, and what the
// element is says how it is used there: a control sets it, words are kept in
// it, a list holds it, and anything else is drawn from it.
function readPlaces(model, scope, issues) {
  for (const el of qsa(scope, `[${FIELD}]`)) {
    const holder = ownerHolderEl(el);
    const rec = holder ? recordAt(model, holder) : null;
    if (holder && !(rec && rec.coll.v2)) continue; // the first spelling: a words field
    if (isListEl(el) || has(el, PART)) continue;
    const text = el.getAttribute(FIELD).trim();
    const place = parsePlace(text);
    const f = place && rec ? rec.coll.schema.fields.get(place.name) : null;
    const work = (expr) => {
      const out = { el, expr, recEl: holder, scope: scopeOf(model, el), format: null, v2: true };
      try { out.ast = parseExpr(expr); } catch (e) { issues.push({ level: 'error', code: 'calc', msg: `data-marble-field="${text}" does not read: ${e.message}`, el }); }
      model.outputs.push(out);
    };
    if (isControlEl(el)) {
      if (f && !place.where && f.type !== 'records') model.binds.push({ el, rec, f });
      else model.lost.push({ el, text, rec, control: true });
      continue;
    }
    if (!place) { work(text); continue; }
    // A list drawn as a value is how many it holds.
    if (f ? f.type === 'records' : named(model, el, place.name)) { work(`count(${text})`); continue; }
    // A value of a part around this one is drawn like any expression.
    if (!f && !place.where && rec && fieldIn(chainOf(model, rec.coll), place.name)) { work(text); continue; }
    if (!f || place.where) { model.lost.push({ el, text, rec }); continue; }
    if (rec.words[f.name] === el) continue; // where the words are kept
    model.shows.push({ el, rec, f });
  }
}

function makeCollection(model, name, containers, parentRec, fieldSpec, schemaEls, issues, scope = null) {
  const spelling = spellingOf(containers[0]);
  const sc = scope || parentRec?.coll.scope || model.top;
  const coll = {
    name, spelling, containers, parentRec, field: fieldSpec ? fieldSpec.name : null,
    records: [], seed: null, schema: null, pointedAt: false,
    scope: sc, path: parentRec && !(isListEl(containers[0]) && parentRec.coll.single) ? name : (sc.el ? `${sc.path}/${name}` : name), schemaEl: null,
  };
  if (isListEl(containers[0])) return makeList(model, coll, containers, fieldSpec, schemaEls, issues, sc);
  if (fieldSpec) coll.schema = { declared: true, fields: fieldSpec.fields || new Map(), title: null, type: null, key: false, unique: normUnique(fieldSpec.raw?.unique), rules: normRules(fieldSpec.raw?.rules, issues, name), log: null, raw: fieldSpec.raw };
  else if (spelling === 'dpml') coll.schema = schemaFromDPML(containers[0], issues);
  else if (schemaEls.has(name)) { coll.schemaEl = schemaEls.get(name); coll.schema = schemaFromJSON(coll.schemaEl.textContent, name, issues); }
  const recordEls = [];
  for (const c of containers) {
    for (const r of recordsIn(c)) if (ownerContainer(r) === c) recordEls.push(r);
    // The seed a new record is made from: a <template> holding one record.
    for (const t of kids(c).filter((x) => x.localName === 'template')) {
      const first = kids(t.content || t)[0];
      if (first && isRecordEl(first) && !coll.seed) coll.seed = first;
    }
  }
  if (!coll.seed && spelling === 'marble') {
    const t = model.root.querySelector(`template[data-marble-seed="${name}"]`);
    if (t) coll.seed = kids(t.content || t)[0] || null;
  }
  if (!coll.schema) coll.schema = inferSchema(coll, recordEls);
  for (const f of coll.schema.fields.values()) if (!f.scope) f.scope = sc;
  coll.where = containers.map((c) => {
    const w = c.getAttribute(spelling === 'dpml' ? 'where' : 'data-marble-where');
    if (!w) return null;
    try { return { src: w, ast: parseExpr(w) }; } catch (e) { issues.push({ level: 'error', code: 'where', msg: `the where "${w}" of "${name}" does not read: ${e.message}`, el: c }); return null; }
  });
  for (const el of recordEls) coll.records.push(readRecord(model, coll, el, schemaEls, issues));
  return coll;
}

// A list of parts: every item declares itself, and in one list they agree.
function makeList(model, coll, containers, fieldSpec, schemaEls, issues, sc) {
  coll.v2 = true;
  const els = [];
  for (const c of containers) {
    for (const r of recordsIn(c)) if (ownerContainer(r) === c) els.push(r);
    if (!coll.seed) coll.seed = seedIn(c);
  }
  const all = (coll.seed ? [coll.seed] : []).concat(els);
  coll.kind = fieldSpec?.list || (all[0] ? kindOf(all[0]) : null);
  const teller = all.find((e) => kindOf(e) === coll.kind && declOn(e));
  const decl = (teller && declOn(teller)) || model.decls.get(coll.kind) || null;
  coll.schema = decl ? schemaFromDecl(model, decl) : inferSchema(coll, els);
  coll.decl = decl;
  for (const e of all) {
    if (kindOf(e) !== coll.kind) issues.push({ level: 'error', code: 'kind-differs', msg: `"${coll.name}" is a list of ${coll.kind}, and this item is a ${kindOf(e)}`, el: e });
    else if (declOn(e) && decl && !sameKind(declOn(e), decl)) issues.push({ level: 'error', code: 'kind-differs', msg: `two items of "${coll.name}" declare "${coll.kind}" differently; the declaration of a kind is the same on every item of a list`, el: e });
  }
  for (const f of coll.schema.fields.values()) if (!f.scope) f.scope = sc;
  coll.where = containers.map((c) => {
    const w = parsePlace(c.getAttribute(FIELD)).where;
    if (!w) return null;
    try { return { src: w, ast: parseExpr(w) }; } catch (e) { issues.push({ level: 'error', code: 'where', msg: `the where "${w}" of "${coll.name}" does not read: ${e.message}`, el: c }); return null; }
  });
  for (const el of els) coll.records.push(readRecord(model, coll, el, schemaEls, issues));
  return coll;
}

function readRecord(model, coll, el, schemaEls, issues) {
  const rec = {
    el, coll,
    id: el.getAttribute('data-marble-id') || null,
    key: el.getAttribute(coll.spelling === 'dpml' ? 'key' : 'data-marble-key') || null,
    parent: coll.parentRec,
    values: {}, words: {}, sub: {},
  };
  for (const f of coll.schema.fields.values()) {
    const kind = TYPES[f.type];
    if (kind === 'scalar') {
      const a = attrFor(coll, f.name);
      rec.values[f.name] = el.hasAttribute(a) ? el.getAttribute(a) : null;
    } else if (kind === 'words' || kind === 'media') {
      const w = wordEl(coll, el, f.name);
      rec.words[f.name] = w;
      if (kind === 'words') rec.values[f.name] = w ? (f.type === 'long-text' ? richOf(w) : w.textContent) : null;
      else rec.values[f.name] = w ? (w.getAttribute('src') || w.getAttribute('href') || null) : null;
    }
  }
  // Nested records: a container inside this record, named for a records field.
  const nested = containersUnder(el).filter((c) => !isListEl(c) || coll.v2);
  const groups = new Map();
  for (const c of nested) {
    const n = c.localName === 'dp-collection' ? c.getAttribute('field') || '' : listName(c);
    if (!groups.has(n)) groups.set(n, []);
    groups.get(n).push(c);
  }
  for (const [n, cs] of groups) {
    const spec = coll.schema.fields.get(n);
    if (coll.schema.declared && (!spec || spec.type !== 'records')) issues.push({ level: 'error', code: 'nested-undeclared', msg: coll.v2 ? `the list "${n}" is not declared by "${coll.kind}" (${n}: list of …)` : `"${n}" inside a record of "${coll.name}" is not a records field`, el: cs[0] });
    rec.sub[n] = makeCollection(model, n, cs, rec, spec && spec.type === 'records' ? spec : null, schemaEls, issues);
    if (coll.v2 && coll.single) { coll.scope.collections.set(n, rec.sub[n]); if (rec.sub[n].kind) addKind(coll.scope, rec.sub[n]); }
  }
  for (const f of coll.schema.fields.values()) if (f.type === 'records' && !rec.sub[f.name]) rec.sub[f.name] = { name: f.name, spelling: coll.spelling, containers: [], parentRec: rec, field: f.name, records: [], seed: null, schema: { declared: true, fields: f.fields || new Map(), unique: [], rules: [], log: null }, where: [], scope: coll.scope, path: f.name, v2: coll.v2, kind: f.list };
  return rec;
}

// The containers each record holds, and the places each one names a value, found
// in one pass over the page rather than a search inside every record.
const ownerOf = (c) => (isListEl(c) ? ownerHolderEl(c) : ownerRecordEl(c));
function byOwner(what, find, owner) {
  if (!reading[what]) {
    const all = (reading[what] = new Map());
    for (const c of find(reading.scope)) { const o = owner(c); if (!all.has(o)) all.set(o, []); all.get(o).push(c); }
  }
  return reading[what];
}
const onPage = (el) => !!reading && !!reading.scope.contains?.(el);
const containersUnder = (el) => (onPage(el) ? byOwner('containers', containersIn, ownerOf).get(el) || [] : containersIn(el).filter((c) => ownerOf(c) === el));
function wordEl(coll, recEl, name) {
  if (coll.spelling !== 'dpml' && onPage(recEl)) {
    const places = byOwner('places', (scope) => qsa(scope, `[${FIELD}]`), ownerHolderEl).get(recEl) || [];
    return places.find((w) => w.getAttribute(FIELD) === name && !(coll.v2 && (isReaderEl(w) || has(w, PART)))) || null;
  }
  for (const w of qsa(recEl, wordSelector(coll, name))) if (ownerHolderEl(w) === recEl && !(coll.v2 && (isReaderEl(w) || has(w, PART)))) return w;
  return null;
}
function richOf(el) {
  const html = el.innerHTML;
  return /<[a-z]/i.test(html) ? html : el.textContent;
}

export function allCollections(model) {
  const out = [];
  const visit = (coll) => { out.push(coll); for (const r of coll.records) for (const s of Object.values(r.sub)) visit(s); };
  for (const c of model.list) visit(c);
  return out;
}
export function allRecords(model) { return allCollections(model).flatMap((c) => c.records); }

// The record an element belongs to (the element itself, or the nearest one around it).
export function recordOf(model, el) {
  const r = isHolderEl(el) ? el : ownerHolderEl(el);
  if (!r) return null;
  return recordAt(model, r);
}
// The record drawn by exactly this element.
function recordAt(model, el) {
  if (!model.byEl) { model.byEl = new Map(); for (const r of allRecords(model)) model.byEl.set(r.el, r); }
  return model.byEl.get(el) || null;
}
export function collectionOf(model, el) {
  const c = isContainer(el) ? el : ownerContainer(el);
  if (!c) return null;
  return allCollections(model).find((x) => x.containers.includes(c)) || null;
}
export function findRecord(model, collName, which) {
  const coll = resolveCollection(model, collName);
  if (!coll) return null;
  return coll.records.find((r) => r.key === which || r.id === which) || null;
}

// ------------------------------------------------------------------ values, written one way
const pad = (n) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// What a value must look like in the file; null when it is right.
export function checkValue(f, raw) {
  if (raw === null || raw === undefined) return null;
  const v = String(raw);
  switch (f.type) {
    case 'number': case 'money': case 'range': case 'rating': case 'percent':
      return /^-?\d+(\.\d+)?$/.test(v) ? null : `a number written as digits with a "." (not "${v}")`;
    case 'date': return /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) ? null : `a date written YYYY-MM-DD (not "${v}")`;
    case 'datetime': return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? null : `a date and time written YYYY-MM-DDTHH:MM (not "${v}")`;
    case 'time': return /^\d{2}:\d{2}$/.test(v) ? null : `a time written HH:MM (not "${v}")`;
    case 'month': return /^\d{4}-\d{2}$/.test(v) ? null : `a month written YYYY-MM (not "${v}")`;
    case 'dates': return v.split(/\s+/).filter(Boolean).every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) ? null : `dates written YYYY-MM-DD, separated by spaces (not "${v}")`;
    case 'toggle': return v === '' ? null : `a toggle is the attribute present and empty, or absent (not "${v}")`;
    case 'choice': return f.options.some((o) => o.value === v) ? null : `one of ${f.options.map((o) => o.value).join(', ')} (not "${v}")`;
    case 'tags': return !f.options.length || v.split(/\s+/).filter(Boolean).every((t) => f.options.some((o) => o.value === t)) ? null : `tags from ${f.options.map((o) => o.value).join(', ')} (not "${v}")`;
    case 'color': return /^#[0-9a-f]{6}$/.test(v) ? null : `a colour written #rrggbb in lowercase (not "${v}")`;
    case 'place': return /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(v) ? null : `a place written lat,lng (not "${v}")`;
    case 'ref': return /\s/.test(v.trim()) ? `one key (not "${v}")` : null;
    case 'email': return /^[^\s@]+@[^\s@]+$/.test(v) ? null : `an email address (not "${v}")`;
    default: return null;
  }
}

// Whatever a person, a control or an agent gave, in the one form the file keeps.
// Throws with the words a person would need when it cannot be read.
export function normalize(f, input) {
  if (input === undefined) input = null;
  if (f.type === 'toggle') return input === null || input === false || input === 0 || /^(false|no|off)$/i.test(String(input)) ? null : '';
  if (input === null || input === '') return LIST_TYPES.has(f.type) || TYPES[f.type] === 'words' ? (input === '' ? '' : null) : null;
  if (TYPES[f.type] === 'words') return String(input);
  if (LIST_TYPES.has(f.type)) {
    const items = (Array.isArray(input) ? input : String(input).split(/[\s,]+/)).map((x) => String(x).trim()).filter(Boolean);
    const uniq = [...new Set(f.type === 'dates' ? items.map((d) => normalize({ type: 'date' }, d)) : items)];
    const out = uniq.join(' ');
    const bad = checkValue(f, out);
    if (bad) throw new Error(`${f.label || f.name} needs ${bad}`);
    return out || null;
  }
  let v = input;
  switch (f.type) {
    case 'number': case 'money': case 'range': case 'rating': case 'percent': {
      const s = typeof v === 'number' ? String(v) : String(v).replace(/[\s,]/g, '').replace(/^[^\d.-]+/, '').replace(/[^\d.]+$/, '');
      const n = +s;
      if (s === '' || isNaN(n)) throw new Error(`${f.label || f.name} needs a number`);
      v = String(Math.round(n * 1e9) / 1e9);
      break;
    }
    case 'date': {
      const d = v instanceof Date ? v : null;
      if (d) v = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      else { const s = String(v).trim(); const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); v = m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : s; }
      break;
    }
    case 'datetime': {
      const s = v instanceof Date ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}T${pad(v.getHours())}:${pad(v.getMinutes())}` : String(v).trim();
      const m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2})/);
      v = m ? `${m[1]}T${pad(m[2])}:${m[3]}` : s;
      break;
    }
    case 'time': {
      const m = String(v).trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
      if (m) { let h = +m[1]; if (m[3]) { if (/pm/i.test(m[3]) && h < 12) h += 12; if (/am/i.test(m[3]) && h === 12) h = 0; } v = `${pad(h)}:${m[2]}`; }
      break;
    }
    case 'month': { const m = String(v).match(/^(\d{4})-(\d{1,2})/); if (m) v = `${m[1]}-${pad(m[2])}`; break; }
    case 'choice': {
      const s = String(v);
      const o = f.options.find((x) => x.value === s) || f.options.find((x) => x.label.toLowerCase() === s.toLowerCase());
      v = o ? o.value : s;
      break;
    }
    case 'color': {
      let s = String(v).trim().toLowerCase();
      if (/^#[0-9a-f]{3}$/.test(s)) s = '#' + s.slice(1).split('').map((c) => c + c).join('');
      v = s;
      break;
    }
    case 'place': v = String(v).replace(/\s+/g, ''); break;
    default: v = String(v).trim();
  }
  const bad = checkValue(f, v);
  if (bad) throw new Error(`${f.label || f.name} needs ${bad}`);
  return v;
}

// Making a number format is far dearer than using one, and a list draws the
// same few over and over.
const formats = new Map();
function numberFormat(options) {
  const key = JSON.stringify(options);
  let f = formats.get(key);
  if (!f) { f = new Intl.NumberFormat('en-US', options); formats.set(key, f); }
  return f;
}

// How a value is drawn for reading. The file never holds this form.
export function display(f, raw, model = null) {
  if (raw === null || raw === undefined || raw === '') return f && f.type === 'toggle' && raw === '' ? 'Yes' : '';
  const v = String(raw);
  switch (f?.type) {
    case 'date': { const [y, m, d] = v.split('-').map(Number); const now = new Date(); return `${MONTHS[m - 1]} ${d}${y !== now.getFullYear() ? `, ${y}` : ''}`; }
    case 'datetime': { const [date, time] = v.split('T'); return `${display({ type: 'date' }, date)}, ${time}`; }
    case 'month': { const [y, m] = v.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; }
    case 'money': {
      const n = +v; const cur = f.currency || 'USD';
      try { return numberFormat({ style: 'currency', currency: cur, minimumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n); } catch { return `${n} ${cur}`; }
    }
    case 'number': case 'range': return numberFormat({ maximumFractionDigits: 2 }).format(+v);
    case 'percent': return `${numberFormat({ maximumFractionDigits: 1 }).format(+v)}%`;
    case 'rating': return `${+v} of ${f.max ?? 5}`;
    case 'choice': return f.options.find((o) => o.value === v)?.label ?? v;
    case 'tags': return v.split(/\s+/).map((t) => f.options.find((o) => o.value === t)?.label ?? t).join(', ');
    case 'dates': return v.split(/\s+/).map((d) => display({ type: 'date' }, d)).join(', ');
    case 'ref': case 'refs': {
      if (!model || !f.of) return v;
      const target = named(model, f.scope, f.of);
      return v.split(/\s+/).map((k) => { const r = target?.records.find((x) => x.key === k || x.id === k); return r ? titleOf(r) : k; }).join(', ');
    }
    default: return v;
  }
}

export function titleField(coll) {
  const fs = coll.schema.fields;
  if (coll.schema.title && fs.has(coll.schema.title)) return coll.schema.title;
  if (fs.has('title')) return 'title';
  if (fs.has('name')) return 'name';
  for (const f of fs.values()) if (TYPES[f.type] === 'words') return f.name;
  return null;
}
export const titleOf = (rec) => { const t = titleField(rec.coll); return t ? String(rec.values[t] ?? '').trim() : rec.key || rec.id || ''; };

// ------------------------------------------------------------------ expressions
// The model as the expression engine reads it (records { a, t, sub, types }).
function fieldsArray(coll) {
  return [...coll.schema.fields.values()].map((f) => ({ name: f.name, type: f.type, a: { calc: f.calc, of: f.of ? '#' + f.of : null } }));
}
// With nothing overridden a collection reads the same until the page changes,
// and a changed page is a new model, so one reading serves every value drawn.
function exprCollection(coll, model, overrides = null) {
  if (overrides) return workCollection(coll, model, overrides);
  if (!model.worked) model.worked = new Map();
  let ec = model.worked.get(coll);
  if (!ec) { ec = workCollection(coll, model, null); model.worked.set(coll, ec); }
  return ec;
}
function workCollection(coll, model, overrides) {
  const fields = fieldsArray(coll);
  const types = Object.fromEntries(fields.map((f) => [f.name, f.type]));
  const refOf = Object.fromEntries(fields.filter((f) => f.type === 'ref' || f.type === 'refs').map((f) => [f.name, f.a.of.replace(/^#/, '')]));
  const calcs = {};
  for (const f of coll.schema.fields.values()) if (f.ast) calcs[f.name] = (s) => evaluate(f.ast, s);
  for (const f of coll.schema.fields.values()) if (f.type === 'referrers') calcs[f.name] = (s) => referrersOf(model, f, s.rec);
  const items = coll.records.map((r) => exprRecord(r, model, overrides, types, refOf));
  if (overrides?.add && overrides.add.coll === coll) items.push(exprRecord(overrides.add.rec, model, null, types, refOf));
  return { fields, calcs, items: overrides?.remove ? items.filter((x) => x.__rec !== overrides.remove) : items };
}
function exprRecord(r, model, overrides, types, refOf) {
  const vals = overrides && overrides.rec === r ? { ...r.values, ...overrides.values } : r.values;
  const a = {}, t = {};
  for (const f of r.coll.schema.fields.values()) {
    const kind = TYPES[f.type];
    const v = vals[f.name];
    if (kind === 'scalar') { if (v !== null && v !== undefined) a[f.name] = v; }
    else if (kind === 'words') t[f.name] = { text: v ?? '' };
    else if (kind === 'media' && v) a[f.name] = v;
  }
  const sub = {};
  for (const [n, c] of Object.entries(r.sub || {})) {
    sub[n] = exprCollection(c, model, overrides);
    const f = r.coll.schema.fields.get(n);
    // Asked of every row there is, or answered as it was when it was last read.
    if (f?.from) sub[n] = { ...sub[n], ask: (node, scope) => { const v = ask(f.from, c.schema.fields, node, scope); (model.asked ||= []).push({ rec: r, node, v }); if (v !== undefined) return v; return answersOn(r.el)[said(node)]; } };
  }
  return { __rec: r, id: r.id, key: r.key, a, t, sub, types, refOf };
}
function referrersOf(model, f, erec) {
  const other = named(model, f.scope, f.of);
  if (!other) return { collection: { items: [] }, path: [] };
  const me = erec.key ?? erec.id;
  const items = exprCollection(other, model).items.filter((x) => String(x.a[f.by] ?? '').split(/\s+/).includes(me));
  return { collection: { items, fields: fieldsArray(other) }, path: [] };
}

// A scope for an expression: inside a record, its fields; elsewhere, the page.
export function scopeFor(model, rec = null, overrides = null, from = null) {
  const cache = new Map();
  const sc = rec ? rec.coll.scope : scopeOf(model, from);
  const page = (id) => {
    if (id === '@me') return { value: model.me };
    if (cache.has(id)) return cache.get(id);
    const coll = named(model, sc, id);
    const v = coll ? exprCollection(coll, model, overrides) : null;
    cache.set(id, v);
    return v;
  };
  const build = (r) => {
    if (!r) return { rec: null, parent: null, page, calcs: null };
    const ec = exprCollection(r.coll, model, overrides);
    const er = ec.items.find((x) => x.__rec === r) || exprRecord(r, model, overrides, {}, {});
    const up = around(model, r);
    return { rec: er, parent: up ? build(up) : null, page, calcs: ec.calcs };
  };
  return build(rec);
}

// Is this to be seen now? What cannot be told is shown.
export function shownNow(model, w, rec = w.recEl ? recordOf(model, w.recEl) : null) { try { return truthy(evaluate(w.ast, scopeFor(model, rec, null, w.el))); } catch { return true; } }
// Does a list's "where" ask about the page around it (what is typed in a search
// box, a chosen month)? Then it is a question, and items that do not answer it
// are out of sight. One that reads only the item says where the item belongs.
export function asksAround(model, coll, ast) {
  if (!coll.v2) return false;
  const mine = coll.schema.fields, up = chainOf(model, coll)?.up || null;
  const word = (n) => [...mine.values()].some((f) => f.options?.some((o) => o.value === n));
  const out = (path) => { const p = path.split('.'); const told = p[0] === 'parent'; while (p[0] === 'parent') p.shift(); return p[0] !== 'key' && (told || !mine.has(p[0])) && !!fieldIn(up, p[0]) && (told || !word(p[0])); };
  const walk = (n) => !!n && typeof n === 'object' && (n.k === 'name' ? out(n.v) : n.k === 'agg' ? false : [n.l, n.r, n.e, ...(n.args || [])].some(walk));
  return walk(ast);
}
// The items a list's question leaves out now.
export function leftOut(model) {
  const out = new Set();
  for (const coll of allCollections(model)) coll.containers.forEach((c, i) => {
    const w = coll.where[i];
    if (!w?.ast || !asksAround(model, coll, w.ast)) return;
    for (const r of coll.records) { if (ownerContainer(r.el) !== c) continue; try { if (!holds(model, w.ast, r)) out.add(r.el); } catch { /* what cannot be told is shown */ } }
  });
  return out;
}
export function calc(model, expr, rec = null, overrides = null, from = null) {
  const ast = typeof expr === 'string' ? parseExpr(expr) : expr;
  const v = evaluate(ast, scopeFor(model, rec, overrides, from));
  return v && typeof v === 'object' && 'iso' in v ? v.iso : v && typeof v === 'object' && 'collection' in v ? (v.collection.items || []).length : v;
}
export const holds = (model, ast, rec, overrides) => truthy(evaluate(ast, scopeFor(model, rec, overrides)));
// A change breaks a rule when it held, or could not be told yet, and now does
// not; or when it held and a value it measures has been emptied.
// Whether a rule is broken as things stand. A value nobody has given yet neither
// keeps a declared rule nor breaks it; a 0.3 rule is read as it always was.
export const broken = (model, coll, ast, rec) => (coll.schema.decl ? verdict(ast, scopeFor(model, rec)) === false : !holds(model, ast, rec));
const breaks = (model, ast, rec, overrides) => { const was = verdict(ast, scopeFor(model, rec)), is = verdict(ast, scopeFor(model, rec, overrides)); return was !== false && (is === false || (is === null && was === true)); };

// ------------------------------------------------------------------ checking
// What a validator says. Errors are what only an author writes wrong; warnings
// are what a file can come to hold through use (two writers' merged edits), so
// a page marks them and repairs nothing.
export function validate(rootOrModel, opts = {}) {
  const model = rootOrModel.collections ? rootOrModel : readModel(rootOrModel, opts);
  const out = { errors: [], warnings: [] };
  const say = (level, code, msg, el = null) => out[level === 'error' ? 'errors' : 'warnings'].push({ code, msg, id: el?.getAttribute?.('data-marble-id') || null });
  for (const i of model.issues) say(i.level, i.code, i.msg, i.el);

  for (const coll of allCollections(model)) {
    const where = coll.single ? `the part "${coll.path}"` : coll.parentRec ? `"${coll.parentRec.coll.name}" › ${coll.name}` : `"${coll.path || coll.name}"`;
    if (coll.v2 && !coll.schema.declared) say('warning', 'no-declaration', `${where} holds parts that do not say what they are (data-marble-part="${coll.kind || 'kind'} { … }"), so their values cannot be checked`);
    else if (!coll.schema.declared && coll.spelling === 'marble' && !coll.parentRec) say('warning', 'no-schema', coll.single
      ? `${where} keeps data-* values but has no schema of its own (<script type="application/json" data-marble-schema> inside it), so they cannot be checked`
      : `${where} has no schema (<script type="application/json" data-marble-schema="${coll.name}">), so its values cannot be checked`);
    if (coll.schema.log) {
      const log = named(model, coll.scope, coll.schema.log);
      if (!log) say('error', 'log', `${where} keeps its history in "${coll.schema.log}", which is not a collection`);
      else if (!log.schema.fields.has('what') || !log.schema.fields.has('at')) say('error', 'log', `the history "${coll.schema.log}" needs a "what" (text) and an "at" (datetime) field`);
    }
    for (const f of coll.schema.fields.values()) {
      if ((f.type === 'ref' || f.type === 'refs' || f.type === 'referrers') && f.of) {
        if (!named(model, coll.scope, f.of)) say('error', 'ref-of', coll.v2 ? `${where}: "${f.name}" points at a ${f.of}, and no list here holds that kind` : `${where}: "${f.name}" points into "${f.of}", which is not a collection`);
        else if (coll.v2) {
          let s = scopeOf(model, coll.scope); while (s && !s.collections.has(f.of) && !s.byKind.has(f.of)) s = s.parent;
          if (s && !s.collections.has(f.of) && s.byKind.get(f.of).length > 1) say('error', 'ref-unclear', `${where}: "${f.name}" points at a ${f.of}, and more than one list holds that kind; name the list (ref ${s.byKind.get(f.of)[0].name})`);
        }
      }
    }
    const keys = new Map();
    for (const r of coll.records) {
      const el = r.el;
      if (r.key) { if (keys.has(r.key)) say('error', 'key-twice', `${where}: two records have the key "${r.key}"`, el); keys.set(r.key, r); }
      // Every data-* on a record is a field, so the file says each fact one way.
      if (coll.schema.declared) {
        for (const { name } of el.attributes) {
          const fname = coll.spelling === 'marble' ? (name.startsWith('data-') && !name.startsWith('data-marble-') ? name.slice(5) : null) : null;
          if (fname === null) continue;
          const f = coll.schema.fields.get(fname);
          if (!f) say('error', 'undeclared', coll.v2 ? `${where}: data-${fname} is not a field "${coll.kind}" declares` : `${where}: data-${fname} on a record is not a field of the schema`, el);
          else if (TYPES[f.type] !== 'scalar' && !f.calc) say('error', 'wrong-place', `${where}: "${fname}" is ${f.type}, kept as an element with data-marble-field, not as an attribute`, el);
        }
        for (const w of qsa(el, `[${fieldAttr(coll)}]`)) {
          if (ownerHolderEl(w) !== el || (coll.v2 && r.words[w.getAttribute(FIELD)] !== w)) continue;
          const fname = w.getAttribute(fieldAttr(coll));
          const f = coll.schema.fields.get(fname);
          if (!f) say('error', 'undeclared', `${where}: data-marble-field="${fname}" is not a field of the schema`, w);
          else if (TYPES[f.type] === 'scalar') say('error', 'wrong-place', `${where}: "${fname}" is ${f.type}, kept as the attribute ${attrFor(coll, fname)} on the record, not as an element`, w);
          if (w.hasAttribute('data-marble-editable')) say('warning', 'double-wired', `${where}: "${fname}" carries data-marble-editable too; the records runtime already takes typing in a field`, w);
          if (f && f.type === 'long-text') for (const t of qsa(w, '*')) if (!RICH_TAGS.has(t.localName)) { say('error', 'rich', `${where}: "${fname}" may hold b, i, a, code and the like, not <${t.localName}>`, w); break; }
        }
      }
      for (const f of coll.schema.fields.values()) {
        const v = r.values[f.name];
        if (f.calc || f.type === 'referrers') {
          const written = TYPES[f.type] === 'scalar' || f.type === 'referrers' ? el.hasAttribute(attrFor(coll, f.name)) : !!r.words[f.name];
          if (written) say('error', 'worked-written', `${where}: "${f.name}" is worked out (${f.calc ? 'calc' : 'referrers'}), so a record never holds it`, el);
          continue;
        }
        if (TYPES[f.type] === 'scalar' && v !== null) {
          const bad = checkValue(f, v);
          if (bad) say('error', 'value-form', `${where}: "${f.name}" must be ${bad}`, el);
        }
        if (f.required && (v === null || v === undefined || String(v).trim() === '')) say('warning', 'required', `${where}: "${titleOf(r) || r.id}" leaves ${f.label} empty`, el);
        if (NUMERIC.has(f.type) && v !== null && !isNaN(+v)) {
          if (f.min !== null && +v < +f.min) say('warning', 'min', `${where}: ${f.label} ${v} is under ${f.min}`, el);
          if (f.max !== null && +v > +f.max) say('warning', 'max', `${where}: ${f.label} ${v} is over ${f.max}`, el);
        }
        if ((f.type === 'ref' || f.type === 'refs') && v && named(model, coll.scope, f.of)) {
          const target = named(model, coll.scope, f.of);
          for (const k of String(v).split(/\s+/).filter(Boolean)) if (!target.records.some((x) => x.key === k || x.id === k)) say('warning', 'gone', `${where}: ${f.label} names "${k}", which is gone from "${f.of}"`, el);
        }
      }
      for (const rule of coll.schema.rules) {
        if (rule.all) continue;
        try { if (broken(model, coll, rule.ast, r)) say('warning', 'rule', `${where}: "${titleOf(r) || r.id}": ${rule.says}`, el); } catch { /* reported when read */ }
      }
    }
    for (const rule of coll.schema.rules) if (rule.all) { try { if (broken(model, coll, rule.ast, null)) say('warning', 'rule', `${where}: ${rule.says}`); } catch { /* */ } }
    for (const group of coll.schema.unique) {
      const seen = new Map();
      for (const r of coll.records) {
        const tuple = group.map((g) => String(r.values[g] ?? '')).join('\u0000');
        if (group.every((g) => r.values[g] === null || r.values[g] === undefined || r.values[g] === '')) continue;
        if (seen.has(tuple)) say('warning', 'unique', `${where}: "${titleOf(r) || r.id}" has the same ${group.join(' and ')} as "${titleOf(seen.get(tuple)) || seen.get(tuple).id}"`, r.el);
        else seen.set(tuple, r);
      }
    }
    for (const f of coll.schema.fields.values()) {
      if (f.type === 'toggle' && f.one) { const on = coll.records.filter((r) => r.values[f.name] !== null); if (on.length > 1) say('warning', 'one', `${where}: ${f.label} is on for ${on.length} records; it is meant for one`); }
      if (f.type === 'choice') for (const o of f.options) if (o.limit !== null && o.limit !== undefined) { const n = coll.records.filter((r) => r.values[f.name] === o.value).length; if (n > o.limit) say('warning', 'limit', `${where}: ${o.label} holds ${n}, over its limit of ${o.limit}`); }
    }
    coll.containers.forEach((c, i) => {
      const w = coll.where[i];
      if (!w || asksAround(model, coll, w.ast)) return;
      for (const r of coll.records) if (ownerContainer(r.el) === c && !holds(model, w.ast, r)) say('warning', 'misplaced', `${where}: "${titleOf(r) || r.id}" sits where ${w.src} does not hold`, r.el);
    });
  }
  checkPlaces(model, say);
  checkNames(model, say);
  // Kinds: one script per name and version, used by name, working inside the
  // element it is handed.
  for (const [k, defs] of model.kinds) {
    if (!KIND_NAME.test(k)) say('error', 'kind-name', `a kind is named with a version, like "loop@1" (not "${k}")`, defs[0]);
    if (new Set(defs.map((d) => d.textContent)).size > 1) say('error', 'kind-clash', `two scripts define the kind "${k}" differently; a new version needs a new number`, defs[1]);
    const reach = String(defs[0].textContent).match(KIND_REACH);
    if (reach) say('warning', 'kind-reaches', `the kind "${k}" uses ${reach[0]}; a kind works only inside the element it is handed (root) and keeps its state on it (part.set), so a copy of it still works`, defs[0]);
  }
  for (const el of model.kindUses) {
    const k = el.getAttribute('data-marble-kind');
    if (!model.kinds.has(k) && model.heldKinds?.has(k)) say('warning', 'kind-held', `this element is drawn by the kind "${k}", which came with a paste and has not been allowed, so it shows its words and nothing moves`, el);
    else if (!model.kinds.has(k)) say('warning', 'kind-missing', `this element is drawn by the kind "${k}", which the file does not define, so it shows its words and nothing moves`, el);
  }
  return out;
}

// A name in an expression that finds nothing. A bare word may stand for itself
// ("status = done", "if(late, red, green)"), so it is only a slip where a value
// is worked with: added, measured, or asked whether it holds.
const TAKES_VALUE = new Set(['round', 'floor', 'ceil', 'abs', 'min', 'max', 'days', 'len', 'upper', 'lower', 'initials', 'month', 'minutes', 'streak']);
function strayName(ast, at, model, sc) {
  const finds = (path, from) => {
    if (path.startsWith('#')) return true;
    const parts = path.split('.');
    let c = from;
    while (parts[0] === 'parent' && parts.length > 1) { parts.shift(); c = c?.up || null; if (!c) return true; }
    return parts[0] === 'key' || !!fieldIn(c, parts[0]) || !!named(model, sc, parts[0]);
  };
  const value = (n, from) => (n.k === 'name' ? (finds(n.v, from) ? null : n.v) : walk(n, from));
  const walk = (n, from) => {
    if (!n || typeof n !== 'object') return null;
    if (n.k === 'bin') return value(n.l, from) || value(n.r, from);
    if (n.k === 'neg' || n.k === 'not') return value(n.e, from);
    if (n.k === 'and' || n.k === 'or') return value(n.l, from) || value(n.r, from);
    if (n.k === 'cmp') {
      if (n.op !== '=' && n.op !== '!=') return value(n.l, from) || value(n.r, from);
      const lost = (x) => x.k === 'name' && !finds(x.v, from);
      if (lost(n.l) && (lost(n.r) || !['name', 'agg', 'fn', 'bin', 'me', 'today', 'now'].includes(n.r.k))) return n.l.v;
      return walk(n.l, from) || walk(n.r, from);
    }
    if (n.k === 'agg') {
      if (!finds(n.path, from)) return n.path;
      if (!n.where) return null;
      const first = n.path.replace(/^#|^(parent\.)+/g, '').split('.')[0];
      const f = fieldIn(from, first), list = f?.type === 'records' ? f.fields : named(model, sc, first)?.schema.declared ? named(model, sc, first).schema.fields : null;
      return list?.size ? value(n.where, { fields: list, up: from }) : null;
    }
    if (n.k === 'fn') {
      const a = n.args || [];
      if (n.fn === 'if') return value(a[0], from) || walk(a[1], from) || walk(a[2], from);
      if (n.fn === 'has' || n.fn === 'contains') return value(a[0], from) || walk(a[1], from);
      for (const x of a) { const s = TAKES_VALUE.has(n.fn) ? value(x, from) : walk(x, from); if (s) return s; }
    }
    return null;
  };
  return value(ast, at);
}
function checkNames(model, say) {
  const tried = new Set();
  // Two words side by side: read as both holding, which is seldom what was meant.
  const unsaid = (ast) => { if (!ast || typeof ast !== 'object') return null; if (ast.unsaid) return ast.unsaid; for (const k of ['l', 'r', 'e', 'where']) { const u = unsaid(ast[k]); if (u) return u; } for (const a of ast.args || []) { const u = unsaid(a); if (u) return u; } return null; };
  const joined = (ast, what, el) => { const u = unsaid(ast); if (u) say('warning', 'nothing-between', `${what} has nothing between "${u[0]}" and "${u[1]}", so it holds when both do. Say "and" if that is meant; if not, say how they compare (=, <, contains), and put words with a space in them in quotes`, el); };
  for (const coll of allCollections(model)) {
    if (!coll.v2 || !coll.schema.declared || !coll.records.length) continue;
    const at = chainOf(model, coll);
    const where = coll.single ? `the part "${coll.path}"` : `"${coll.path || coll.name}"`;
    const look = (ast, src, what) => {
      const s = ast && strayName(ast, at, model, coll.scope);
      const key = `${coll.kind}|${src}`;
      if (tried.has(key)) return;
      if (ast) joined(ast, `${where}: ${what}`, coll.records[0].el);
      if (s || unsaid(ast)) tried.add(key);
      if (!s) return;
      say('error', 'names-nothing', `${where}: ${what} reads "${s}", which is not a value of ${coll.kind} or of a part around it`, coll.records[0].el);
    };
    for (const f of coll.schema.fields.values()) look(f.ast, f.calc, `"${f.name}: calc(${f.calc})"`);
    for (const r of coll.schema.rules) look(r.ast, r.test, `"must: ${r.test}"`);
    for (const a of coll.schema.acts?.values() || []) { look(a.whenAst, a.when, `"when ${a.when}"`); for (const x of a.sets) if (x.ast?.k !== 'name') look(x.ast, x.expr, `"${x.field} = ${x.expr}"`); }
    for (const w of coll.where) if (w?.ast) look(w.ast, w.src, `"where ${w.src}"`);
  }
  for (const out of model.outputs) {
    if (!out.v2 || !out.ast) continue;
    const rec = out.recEl ? recordAt(model, out.recEl) : null;
    if (rec && !rec.coll.schema.declared) continue;
    const s = strayName(out.ast, rec ? chainOf(model, rec.coll) : null, model, out.scope);
    joined(out.ast, `data-marble-field="${out.expr}"`, out.el);
    if (s) say('error', 'names-nothing', `data-marble-field="${out.expr}" reads "${s}", which nothing here is called`, out.el);
  }
  for (const w of model.whens) {
    const rec = w.recEl ? recordAt(model, w.recEl) : null;
    joined(w.ast, `${WHEN}="${w.expr}"`, w.el);
    if (rec && !rec.coll.schema.declared) continue;
    const s = strayName(w.ast, rec ? chainOf(model, rec.coll) : null, model, w.scope);
    if (s) say('error', 'names-nothing', `${WHEN}="${w.expr}" reads "${s}", which nothing here is called`, w.el);
  }
}

// Language 2's own slips: places that name nothing, buttons that could not do
// what they say, and words of the language with a value they do not take.
export const HOLDS = ['fixed', 'firm', 'yield'];
export const FORMS = ['full', 'compact', 'line'];
export const SELECTS = ['whole', 'along x', 'along y', 'box', 'cells', 'none'];
// Beside them, how words take the room they have (type.js). `each` was how a part
// asked to be fitted in 0.5, and says nothing now: every part is.
const WORDS_FIT = ['tight', 'fill'], UNSAID_FIT = 'each';
export const readFit = (text) => String(text || '').split(/[\s·,]+/).filter((w) => w && w !== UNSAID_FIT && !WORDS_FIT.includes(w)).reduce((out, w) => { if (/^\d/.test(w) && out.length) out[out.length - 1].width = w; else out.push({ form: w, width: null }); return out; }, []);
function checkPlaces(model, say) {
  for (const { el, text, rec, control } of model.lost) {
    const kind = rec ? `"${rec.coll.kind || rec.coll.name}"` : 'the page';
    say('error', 'undeclared', control ? `a control is bound to "${text}", which is not a field of ${kind} it can set` : `data-marble-field="${text}" is not a field of ${kind}`, el);
  }
  const words = (el) => Array.from(el.childNodes || []).some((c) => (c.nodeType === 3 && String(c.data ?? c.textContent).trim()) || (c.nodeType === 1 && !c.hasAttribute('data-marble-transient') && words(c)));
  for (const { el, f } of model.shows) if (words(el)) say('error', 'written-twice', `"${f.name}" is drawn here from where it is kept, so this element is left empty in the file; its words would show beside the value`, el);
  for (const { el, expr, v2 } of model.outputs) if (v2 && words(el)) say('error', 'written-twice', `"${expr}" is worked out here, so this element is left empty in the file`, el);
  for (const el of qsa(model.root, `[${PART}][${FIELD}]`)) say('error', 'part-and-field', 'one element is both a part and a field; put the field on an element inside the part, or the part inside the list', el);
  for (const coll of allCollections(model)) {
    if (!coll.v2 || !coll.schema.declared) continue;
    const where = coll.single ? `the part "${coll.path}"` : `"${coll.path || coll.name}"`;
    for (const f of coll.schema.fields.values()) {
      if (TYPES[f.type] !== 'words' || f.calc || f.type === 'records') continue;
      const lacking = coll.records.filter((r) => !r.words[f.name]);
      if (lacking.length) say('warning', 'no-place', `${where}: the words of "${f.name}" have no element to be kept in (data-marble-field="${f.name}")`, lacking[0].el);
    }
  }
  for (const el of qsa(model.root, '[data-marble-do]')) {
    const rec = recordOf(model, el);
    const g = parseDo(el.getAttribute('data-marble-do'));
    if (!rec?.coll.v2 && !(rec === null && g.list)) continue; // the first spelling reads its own
    const bad = (msg) => say('error', 'do', `data-marble-do="${el.getAttribute('data-marble-do')}": ${msg}`, el);
    const fields = rec?.coll.schema.fields;
    if (g.verb === 'undo' || g.verb === 'redo') continue;
    if (g.verb === 'add') {
      const coll = g.list ? listFor(model, el, g.list) : rec?.coll;
      if (!g.list && rec?.coll.single) { bad('it needs the list to add to (add tasks)'); continue; }
      // A copy may stand where its list is not; the button works again beside one.
      if (!coll?.records) { say('warning', 'do', `data-marble-do="${el.getAttribute('data-marble-do')}": there is no list "${g.list}" here, so it does nothing`, el); continue; }
      if (!coll.containers.length) bad(`the list "${coll.name}" has no element`);
      else if (!coll.seed) say('warning', 'no-seed', `"${coll.name}" has no <template> holding one empty ${coll.kind || 'item'}, so a new one copies the last`, coll.containers[0]);
      for (const k of Object.keys(g.values)) if (!coll.schema.fields.has(k)) bad(`"${k}" is not a field of ${coll.kind || coll.name}`);
      continue;
    }
    if (g.verb === 'show' && SHOWS.includes(g.args[0]) && !rec?.coll.schema.acts?.has('show')) continue;
    if (!rec) { bad('it needs to sit inside a part'); continue; }
    if (VERBS.has(g.verb)) {
      const names = g.verb === 'set' ? Object.keys(g.values) : g.verb === 'toggle' || g.verb === 'cycle' ? g.args.slice(0, 1) : [];
      if ((g.verb === 'set' || g.verb === 'toggle' || g.verb === 'cycle') && !names.length) bad(`it needs a field (${g.verb === 'set' ? 'set status=done' : `${g.verb} status`})`);
      for (const k of names) { const f = fields.get(k); if (!f) bad(`"${k}" is not a field of "${rec.coll.kind || rec.coll.name}"`); else if (f.calc) bad(`"${k}" is worked out, so nothing sets it`); }
      if (g.verb === 'toggle' && fields.get(g.args[0]) && fields.get(g.args[0]).type !== 'toggle') bad(`"${g.args[0]}" is not yes/no; use cycle or set`);
      continue;
    }
    if (!rec.coll.schema.acts?.has(g.verb)) bad(`"${g.verb}" is neither a gesture (${[...VERBS].join(', ')}) nor an act "${rec.coll.kind || rec.coll.name}" declares`);
  }
  for (const el of qsa(model.root, '[data-marble-hold]')) if (!HOLDS.includes(el.getAttribute('data-marble-hold'))) say('error', 'hold', `data-marble-hold="${el.getAttribute('data-marble-hold')}" should be ${HOLDS.join(', ')}`, el);
  for (const el of qsa(model.root, '[data-marble-link]')) {
    const { issues } = parseLink(el.getAttribute(LINK));
    for (const i of issues) say('error', 'link', i, el);
    const rec = isHolderEl(el) ? recordOf(model, el) : null;
    // Where a thing came from can be said of anything; following is for a part's values.
    if (!rec && (!has(el, PART) || /^\s*(?:with|from)\s/.test(el.getAttribute(LINK)))) say('error', 'link', 'a link is written on a part, whose values it speaks for', el);
  }
  for (const el of qsa(model.root, '[data-marble-select]')) if (!SELECTS.includes(el.getAttribute('data-marble-select'))) say('error', 'select', `data-marble-select="${el.getAttribute('data-marble-select')}" should be ${SELECTS.join(', ')}`, el);
  for (const el of qsa(model.root, '[data-marble-fit]')) {
    const forms = readFit(el.getAttribute('data-marble-fit'));
    const bad = forms.find((f) => !FORMS.includes(f.form)) || (forms.some((f, i) => i && FORMS.indexOf(f.form) <= FORMS.indexOf(forms[i - 1].form)) ? forms[0] : null);
    if ((!forms.length && !/\b(?:each|tight|fill)\b/.test(el.getAttribute('data-marble-fit'))) || bad) say('error', 'fit', `data-marble-fit="${el.getAttribute('data-marble-fit')}" lists the forms this can take, widest first (full compact line), or how words take their room (tight, fill). A part fits the room it is in with nothing said`, el);
  }
}
// The list a name means from an element: the record's own, then those around it.
export function listFor(model, el, name) {
  for (let r = recordOf(model, el); r; r = r.parent) if (r.sub[name]) return r.sub[name];
  return named(model, el, name);
}

// What a button may open: the list of what has changed, or what this part is.
export const SHOWS = ['changes', 'fields', 'people'];

export const KIND_NAME = /^[a-z][a-z0-9-]*@\d+(\.\d+)*$/;
const KIND_REACH = /\b(document|window|globalThis|localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|parent\.document)\b/;

// A worked-out value as the page draws it, so a copy that settles it shows
// the same words.
export function formatOutput(v, fmt = null, currency = 'USD') {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    if (fmt === 'percent') return `${Math.round(v)}%`;
    const n = String(Math.round(v * 100) / 100);
    return fmt ? display({ type: fmt === 'money' ? 'money' : 'number', currency }, n) : n;
  }
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (fmt === 'date') return display({ type: 'date' }, v);
  return String(v);
}

// ------------------------------------------------------------------ the gesture contract
// Each gesture, and the ops it files. The same table holds for every client:
// the page's runtime, a phone, an agent and a command line. `plan` is it.
export const CONTRACT = [
  { gesture: 'type in a words field', ops: 'setText on the field element (setInner when it holds b, i, a or code)' },
  { gesture: 'set a value (a choice, a date, a number…)', ops: 'setAttr data-<field> on the record, in its one form' },
  { gesture: 'set several values at once', ops: 'one setAttr or setText for each, in one step' },
  { gesture: 'an act the part declares (do settle: …)', ops: 'one op for each field it sets, in one step; nothing while its "when" does not hold' },
  { gesture: 'step to the next option (cycle)', ops: 'setAttr data-<field> to the option after this one' },
  { gesture: 'tick a toggle', ops: 'setAttr data-<field> "" (on) or null (off)' },
  { gesture: 'turn on a toggle marked one', ops: 'setAttr on, and setAttr null on the record that had it, in one step' },
  { gesture: 'add or take out a tag, ref or date', ops: 'setAttr the whole list' },
  { gesture: 'set a value that decides where the record sits', ops: 'setAttr, then move into the container whose data-marble-where holds' },
  { gesture: 'add a record', ops: 'insert the seed with its values filled, ids on every element' },
  { gesture: 'remove a record', ops: 'remove' },
  { gesture: 'reorder', ops: 'move' },
  { gesture: 'change what a kind of part is (declare)', ops: 'setAttr data-marble-part on every part of the kind, setInner on the template new ones come from, and an insert on each for what shows a new line, in one step' },
  { gesture: 'drag to another group', ops: 'setAttr the group field, then move' },
  { gesture: 'any change to a collection that keeps a log', ops: 'the change, then insert a record into the log, in one step' },
  { gesture: 'a change that breaks a rule that held', ops: 'nothing; the rule says why' },
];

// The names a pointer could point at, when they are few enough to write down.
export function choicesFrom(model, f) {
  if (f.type !== 'ref') return null;
  const t = named(model, f.scope || model.top, f.of);
  if (!t || !t.records.length || t.records.length > 60) return null;
  const list = t.records.map((r) => ({ value: r.key || r.id, id: r.id, label: titleOf(r).replace(/[;|{}]/g, ' ').trim() }));
  return list.every((o) => o.value && o.label && /^[A-Za-z0-9][\w.-]*$/.test(o.value)) && new Set(list.map((o) => o.value)).size === list.length ? list : null;
}
const randomKey = () => Math.random().toString(36).slice(2, 8);

// plan(model, gesture, ctx) → { ops, undo, why, changed } or { refused: true, says }.
//
//   { do: 'set', record, field, value }
//   { do: 'set', record, values }          several fields, one step
//   { do: 'toggle', record, field }
//   { do: 'cycle', record, field, through }
//   { do: 'act', record, act }             an act the part declares
//   { do: 'up' | 'down', record }
//   { do: 'add', collection, values, before, container }
//   { do: 'remove', record }
//   { do: 'move', record, before, container, set }
//
// `record` is a record from the model (or { collection, key|id }), `collection`
// a name or a collection; `within` says which record's list a name means. ctx: { idOf(el), newId(), now, me, why }.
// `votes = votes + 1` adds to what is there. Two people pressing it at once are
// two votes, which only the one who adds them up can know: the op says so.
const addsTo = (ast, field) => { const own = (e) => Boolean(e) && typeof e === 'object' && ((e.k === 'name' && e.v === field) || Object.values(e).some(own)); return ast?.k === 'bin' && (ast.op === '+' || ast.op === '-') && ((ast.l?.k === 'name' && ast.l.v === field && !own(ast.r)) || (ast.op === '+' && ast.r?.k === 'name' && ast.r.v === field && !own(ast.l))); };

export function plan(model, g, ctx = {}) {
  const idOf = ctx.idOf || ((el) => {
    const id = el.getAttribute('data-marble-id');
    if (!id) throw new Error(`<${el.localName}> has no data-marble-id to address`);
    return id;
  });
  let n = 0;
  const newId = ctx.newId || (() => `r${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`);
  const now = ctx.now || nowStamp();
  const rec = resolveRecord(model, g.record);
  const coll = rec ? rec.coll : resolveCollection(model, g.collection, g.within);
  if (g.record && !rec) throw new Error('that record is not on the page');
  if (!coll) throw new Error(`there is no collection "${g.collection}"`);
  const ops = [], undo = [];
  const changes = {}; // field -> [before, after]
  let what = null;

  const setScalar = (r, f, value) => {
    const a = attrFor(r.coll, f.name);
    const prior = r.el.hasAttribute(a) ? r.el.getAttribute(a) : null;
    if (prior === value) return;
    const id = idOf(r.el);
    ops.push({ type: 'setAttr', id, name: a, value, ...(g.sums?.has(f.name) && r === rec ? { sum: true } : {}) });
    undo.unshift({ type: 'setAttr', id, name: a, value: prior });
  };

  // Turned off because it is on somewhere else now, and moved if its place was
  // for the ones that are on.
  const setOff = (r, f, v) => { setScalar(r, f, v); placeAfter(model, r.coll, r, { rec: r, values: { [f.name]: v } }, ops, undo, idOf); };

  // Steps that come down to setting values.
  if (g.do === 'cycle') {
    const f = rec && coll.schema.fields.get(g.field);
    if (!f) throw new Error(`"${coll.name}" has no field "${g.field}"`);
    const steps = g.through?.length ? g.through.map(String) : f.type === 'toggle' ? [null, ''] : f.options.length ? f.options.map((o) => o.value) : NUMERIC.has(f.type) && f.min !== null && f.max !== null ? Array.from({ length: Math.min(200, Math.floor((f.max - f.min) / (f.step || 1)) + 1) }, (_, i) => String(+f.min + i * (f.step || 1))) : null;
    if (!steps) throw new Error(`"${f.name}" has no options to step through (cycle ${f.name} 1 2 3)`);
    g = { do: 'set', record: rec, field: g.field, value: steps[(steps.indexOf(rec.values[f.name]) + 1) % steps.length] };
  } else if (g.do === 'act') {
    const act = rec && coll.schema.acts?.get(g.act);
    if (!act) throw new Error(`"${coll.kind || coll.name}" declares no act "${g.act}"`);
    const shut = cannot(model, rec, act.name);
    if (shut) return refused(shut);
    const values = {}, sums = new Set();
    for (const s of act.sets) {
      if (addsTo(s.ast, s.field) && NUMERIC.has(coll.schema.fields.get(s.field).type)) sums.add(s.field);
      const v = s.ast ? evaluate(s.ast, scopeFor(model, rec)) : null;
      values[s.field] = v === 'none' ? null : v && typeof v === 'object' ? ('iso' in v ? (coll.schema.fields.get(s.field).type === 'date' ? v.iso.slice(0, 10) : v.iso) : null) : v;
    }
    g = { do: 'set', record: rec, values, act: act.name, sums };
  } else if (g.do === 'up' || g.do === 'down') {
    if (!rec) throw new Error(`${g.do} needs a record`);
    if (coll.single) return { ops: [], undo: [], refused: false, unchanged: true };
    const sibs = coll.records.filter((x) => x.el.parentElement === rec.el.parentElement);
    const i = sibs.indexOf(rec);
    if (g.do === 'up' ? i <= 0 : i >= sibs.length - 1) return { ops: [], undo: [], refused: false, unchanged: true };
    g = { do: 'move', record: rec, before: g.do === 'up' ? sibs[i - 1] : sibs[i + 2] || null, container: rec.el.parentElement };
  }

  if (g.do === 'set' || g.do === 'toggle' || g.do === 'type') {
    if (!rec) throw new Error('set needs a record');
    const wanted = g.values ? Object.entries(g.values) : [[g.field, g.value ?? g.text ?? null]];
    const steps = [];
    const overrides = { rec, values: {} };
    for (const [name, given] of wanted) {
      const f = coll.schema.fields.get(name);
      if (!f) throw new Error(`"${coll.name}" has no field "${name}"`);
      if (f.calc || f.type === 'referrers') return refused(`${f.label} is worked out, so nobody sets it`);
      if (f.locked && !g.act && !g.link) return refused(`${f.label} is locked`);
      if (!g.link) { const says = follows(rec.el, f.name) || fromFile(coll, f.name); if (says) return refused(says); }
      if (TYPES[f.type] === 'records') throw new Error(`set cannot change ${f.type} field "${f.name}"`);
      let value;
      try { value = g.do === 'toggle' ? (rec.values[f.name] === null ? '' : null) : normalize(f, given); }
      catch (e) { return refused(e.message); }
      const before = g.from !== undefined && TYPES[f.type] === 'words' ? g.from : rec.values[f.name];
      const out = coll.v2 ? outOfRange(f, value) : null;
      if (out && !outOfRange(f, before)) return refused(out);
      if (before === value || (TYPES[f.type] === 'words' && (before ?? '') === (value ?? ''))) continue;
      overrides.values[f.name] = value;
      steps.push({ f, before, value });
    }
    if (!steps.length) return { ops: [], undo: [], refused: false, unchanged: true };
    for (const step of steps) {
      const { f, before, value } = step;
      // `one`: turning it on here turns it off where it was.
      step.others = f.type === 'toggle' && f.one && value !== null ? coll.records.filter((x) => x !== rec && x.values[f.name] !== null) : [];
      const refusal = rulesRefuse(model, coll, rec, overrides, f, before, value, step.others);
      if (refusal) return refused(refusal);
    }
    const said = [], offs = [];
    for (const { f, before, value, others } of steps) {
      if (TYPES[f.type] === 'words') {
        const w = rec.words[f.name];
        if (!w) {
          const html = wordElementHTML(coll, f, value, newId);
          const id = idOf(rec.el);
          const nid = html.id;
          ops.push({ type: 'insert', parentId: id, beforeId: null, html: html.html });
          undo.unshift({ type: 'remove', id: nid });
        } else {
          const id = idOf(w);
          // Typed words are on the page before they are filed; the gesture says
          // what the field held when typing began (`from`), so undo goes there.
          const since = g.since !== undefined ? g.since : g.from;
          const priorHTML = since !== undefined ? String(since ?? '') : w.innerHTML;
          const priorText = since !== undefined ? String(since ?? '') : w.textContent;
          const rich = f.type === 'long-text' && /<[a-z]/i.test(String(value));
          const priorRich = /<[a-z]/i.test(priorHTML);
          // `markup`: the words were read off the page as markup, where "&" is
          // "&amp;" and a second space is "&nbsp;", bold in them or not.
          const plain = (v) => (g.markup ? unescapeText(String(v ?? '')) : v ?? '');
          if (rich || priorRich) { ops.push({ type: 'setInner', id, html: rich ? sanitizeRich(value) : escapeText(plain(value)) }); undo.unshift({ type: 'setInner', id, html: priorHTML }); }
          else { ops.push({ type: 'setText', id, text: plain(value) }); undo.unshift({ type: 'setText', id, text: since !== undefined ? plain(priorText) : priorText }); }
        }
      } else if (TYPES[f.type] === 'media') {
        const w = rec.words[f.name];
        if (!w) throw new Error(`"${f.name}" has no element to be kept in`);
        const a = w.localName === 'a' ? 'href' : 'src';
        if (value !== null && /^[\s\u0000-\u001f]*(?:javascript|vbscript|data\s*:\s*text\/html)/i.test(value)) return refused(`${f.label} needs a picture or a file`);
        const id = idOf(w);
        const prior = w.hasAttribute(a) ? w.getAttribute(a) : null;
        ops.push({ type: 'setAttr', id, name: a, value });
        undo.unshift({ type: 'setAttr', id, name: a, value: prior });
      } else {
        setScalar(rec, f, value);
        offs.push(...others.map((o) => [o, f]));
      }
      changes[f.name] = [before, value];
      said.push(TYPES[f.type] === 'words' ? `${f.label} changed` : `${f.label}: ${display(f, before, model) || none(f)} → ${display(f, value, model) || none(f)}`);
    }
    what = said.join('; ');
    // Where the record sits can follow its values.
    placeAfter(model, coll, rec, overrides, ops, undo, idOf);
    for (const [o, f] of offs) setOff(o, f, null);
  } else if (g.do === 'add') {
    if (coll.single) throw new Error('add needs a list');
    const shut = lockedList(coll); if (shut) return refused(shut);
    // A part made elsewhere joining the list (a paste) brings its own values.
    const values = { ...(g.el ? valuesOf(model, coll, g.el) : {}), ...(g.values || {}) };
    // What it left empty stays empty: a copy says the same as the original.
    if (g.el) for (const f of coll.schema.fields.values()) if (!f.calc && TYPES[f.type] === 'scalar' && values[f.name] === undefined) values[f.name] = null;
    const container = pickContainer(model, coll, g.container, values);
    if (g.el) for (const [k, v] of Object.entries(whereValues(coll, container, ghostRecord(coll, values, null), model))) values[k] = v;
    // Defaults: what the gesture gives, the container's where, the first option.
    seedFromWhere(coll, container, values, null, model);
    for (const f of coll.schema.fields.values()) {
      if (values[f.name] !== undefined || f.calc) continue;
      if (f.default !== null) { const v = defaultOf(f, ctx.me ?? model.me, now); if (v !== null) values[f.name] = v; continue; }
      if (f.type === 'choice' && f.options.length && !f.none) values[f.name] = f.options[0].value;
    }
    const normalized = {};
    try { for (const [k, v] of Object.entries(values)) { const f = coll.schema.fields.get(k); if (!f) throw new Error(`"${coll.name}" has no field "${k}"`); if (f.calc) throw new Error(`${f.label} is worked out, so nobody sets it`); normalized[k] = normalize(f, v); } }
    catch (e) { return refused(e.message); }
    if (coll.v2) for (const [k, v] of Object.entries(normalized)) { const out = outOfRange(coll.schema.fields.get(k), v); if (out) return refused(out); }
    const key = coll.schema.key || coll.pointedAt ? mintKey(coll, g.key || g.el?.getAttribute('data-marble-key')) : null;
    const ghost = ghostRecord(coll, normalized, key);
    const refusal = rulesRefuse(model, coll, ghost, { add: { coll, rec: ghost } }, null, null, null, [], true);
    if (refusal) return refused(refusal);
    const shutOut = g.container && notHere(model, coll, container, ghost, { add: { coll, rec: ghost } });
    if (shutOut && g.el) return refused(shutOut);
    const built = g.el ? joined(coll, g.el, normalized, key, newId) : buildRecordHTML(model, coll, normalized, key, newId);
    const before = g.before ? resolveRecord(model, g.before) : null;
    const parentId = idOf(container);
    const beforeId = before ? idOf(before.el) : afterLastRecord(coll, container, idOf);
    ops.push({ type: 'insert', parentId, beforeId, html: built.html });
    undo.unshift({ type: 'remove', id: built.id });
    onlyHere(coll, null, normalized, setOff);
    what = 'Added';
    ctx.__added = { id: built.id, key };
  } else if (g.do === 'remove') {
    if (!rec) throw new Error('remove needs a record');
    const shut = lockedList(coll) || (!g.link && coll.v2 && !has(rec.el, LINK) ? follows(rec.el, '') : null); if (shut) return refused(shut);
    const refusal = rulesRefuse(model, coll, rec, { remove: rec }, null, null, null, [], false, true);
    if (refusal) return refused(refusal);
    const id = idOf(rec.el);
    const parentId = idOf(rec.el.parentElement);
    const next = nextAddressed(rec.el);
    ops.push({ type: 'remove', id });
    undo.unshift({ type: 'insert', parentId, beforeId: next ? next.getAttribute('data-marble-id') : null, html: fileHTML(rec.el) });
    what = 'Removed';
  } else if (g.do === 'move') {
    if (!rec) throw new Error('move needs a record');
    if (coll.single) throw new Error('a part on its own has no list to move in');
    const shut = lockedList(coll); if (shut) return refused(shut);
    const set = { ...(g.set || {}) };
    // Dropped into a group: the group's values come with it.
    const target = g.container ? (typeof g.container === 'string' ? model.root.querySelector(`[data-marble-id="${g.container}"]`) : g.container) : null;
    const ti = target ? coll.containers.indexOf(target) : -1;
    if (ti >= 0 && coll.where[ti] && !holds(model, coll.where[ti].ast, rec)) seedFromWhere(coll, target, set, rec, model);
    const overrides = { rec, values: {} };
    try { for (const [k, v] of Object.entries(set)) { const f = coll.schema.fields.get(k); if (!f) throw new Error(`"${coll.name}" has no field "${k}"`); overrides.values[k] = normalize(f, v); } }
    catch (e) { return refused(e.message); }
    for (const [k, v] of Object.entries(overrides.values)) {
      const f = coll.schema.fields.get(k);
      if (f.locked) return refused(`${f.label} is locked`);
      const refusal = rulesRefuse(model, coll, rec, overrides, f, rec.values[k], v, []);
      if (refusal) return refused(refusal);
    }
    const shutOut = ti >= 0 && ownerContainer(rec.el) !== target ? notHere(model, coll, target, rec, overrides) : null;
    if (shutOut) return refused(shutOut);
    for (const [k, v] of Object.entries(overrides.values)) { const f = coll.schema.fields.get(k); if (rec.values[k] === v) continue; changes[k] = [rec.values[k], v]; setScalar(rec, f, v); }
    const container = target || pickContainer(model, coll, null, { ...rec.values, ...overrides.values }, rec);
    const before = g.before ? resolveRecord(model, g.before) : null;
    const id = idOf(rec.el);
    const parentId = idOf(container);
    const beforeId = before ? idOf(before.el) : afterLastRecord(coll, container, idOf, rec);
    const curParent = rec.el.parentElement;
    const curNext = nextAddressed(rec.el);
    if (!(curParent === container && (curNext ? curNext.getAttribute('data-marble-id') : null) === beforeId)) {
      ops.push({ type: 'move', id, parentId, beforeId });
      undo.unshift({ type: 'move', id, parentId: idOf(curParent), beforeId: curNext ? curNext.getAttribute('data-marble-id') : null });
    }
    onlyHere(coll, rec, overrides.values, setOff);
    what = Object.keys(changes).length ? Object.entries(changes).map(([k, [b, a]]) => { const f = coll.schema.fields.get(k); return `${f.label}: ${display(f, b, model) || 'empty'} → ${display(f, a, model) || 'empty'}`; }).join('; ') : 'Moved';
  } else {
    throw new Error(`there is no gesture "${g.do}"`);
  }

  if (!ops.length) return { ops: [], undo: [], refused: false, unchanged: true };
  // A collection that keeps a log gets its record in the same step.
  const logName = (coll.parentRec ? null : coll.schema.log);
  const log = logName ? named(model, coll.scope, logName) : null;
  if (log && log !== coll) {
    const values = { what, at: now };
    if (log.schema.fields.has('who') && (ctx.me ?? model.me)) values.who = ctx.me ?? model.me;
    if (log.schema.fields.has('why') && ctx.why) values.why = ctx.why;
    const target = rec || null;
    if (log.schema.fields.has('record')) values.record = target ? (target.key || target.id) : ctx.__added?.key || ctx.__added?.id || null;
    const norm = {};
    for (const [k, v] of Object.entries(values)) { const f = log.schema.fields.get(k); if (f && v !== null && v !== undefined) norm[k] = normalize(f, v); }
    const built = buildRecordHTML(model, log, norm, log.schema.key || log.pointedAt ? mintKey(log) : null, newId);
    const container = log.containers[0];
    ops.push({ type: 'insert', parentId: idOf(container), beforeId: afterLastRecord(log, container, idOf), html: built.html });
    undo.unshift({ type: 'remove', id: built.id });
  }
  // Where somebody is looking is kept, and is not a change to take back.
  const names = Object.keys(changes);
  const look = (g.do === 'set' || g.do === 'toggle') && names.length > 0 && names.every((n) => coll.schema.fields.get(n)?.look);
  return { ops: look ? ops.map((op) => ({ ...op, look: true })) : ops, undo, look, refused: false, what, changes, added: ctx.__added || null, why: ctx.why || null };
}

// A column of the file a row came from is the file's.
export function fromFile(coll, name) {
  const from = coll.parentRec?.coll.schema.fields.get(coll.field)?.from;
  if (!from) return null;
  const src = sourceAt(from.path);
  return !src?.columns || name in src.columns ? (src?.columns || coll.schema.fields.get(name)?.locked ? `This comes from ${from.path.split('/').pop()}, so it is changed there` : null) : null;
}
// Is this value followed here, and so not for changing? In words, or null.
// An item of a list that is followed is followed with it.
export function follows(el, name) {
  const saying = (l) => `This follows ${l.page || 'the original'}. Change it there, or let it go to change it here`;
  const l = lineFor(el, name);
  if (l) return l.way === 'from' ? saying(l) : null;
  if (!isItemEl(el)) return null;
  const list = ownerContainer(el), owner = list && ownerHolderEl(list);
  return owner ? follows(owner, parsePlace(list.getAttribute(FIELD))?.name) : null;
}
const none = (f) => (f.type === 'toggle' ? 'No' : 'empty');
// A declared range is a rule like any other: a change may not break it.
function outOfRange(f, v) {
  if (!NUMERIC.has(f.type) || v === null || v === undefined) return null;
  if ((f.min === null || +v >= +f.min) && (f.max === null || +v <= +f.max)) return null;
  const d = (n) => display(f.type === 'rating' ? { type: 'number' } : f, String(n));
  return f.min !== null && f.max !== null ? `${f.label} goes from ${d(f.min)} to ${d(f.max)}` : f.min !== null ? `${f.label} is at least ${d(f.min)}` : `${f.label} is at most ${d(f.max)}`;
}
const wordsOf = (name) => String(name).replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase());
// Why an act cannot be done to this part now, in words, or null when it can.
export function cannot(model, rec, name) {
  const act = rec?.coll.schema.acts?.get(name);
  return act?.whenAst && !holds(model, act.whenAst, rec) ? `${wordsOf(act.name)} needs ${sayWhen(act.whenAst, rec.coll)}` : null;
}
// What an act waits for, in words: "Settle needs Amount over 0".
const OPS_SAID = { '=': '', '!=': 'not ', '<': 'under ', '>': 'over ', '<=': 'at most ', '>=': 'at least ' };
function sayWhen(ast, coll) {
  const say = (n) => {
    if (n.k === 'and' || n.k === 'or') return `${say(n.l)} ${n.k} ${say(n.r)}`;
    if (n.k === 'not') return n.e.k === 'name' && coll.schema.fields.get(n.e.v)?.type === 'toggle' ? `${say(n.e)} to be no` : `no ${say(n.e)}`;
    if (n.k === 'cmp') { const f = n.l.k === 'name' ? coll.schema.fields.get(n.l.v) : null; return `${say(n.l)} ${n.op === '=' ? 'to be ' : ''}${OPS_SAID[n.op]}${(n.r.k === 'str' || n.r.k === 'num') && f ? display(f, String(n.r.v)) || n.r.v : say(n.r)}`; }
    if (n.k === 'name') return coll.schema.fields.get(n.v)?.label || n.v;
    if (n.k === 'agg') return `${n.fn === 'count' ? 'the number of' : `the ${n.fn} of`} ${n.path.replace(/\./g, ' ')}`;
    if (n.k === 'bin') return `${say(n.l)} ${n.op} ${say(n.r)}`;
    return n.k === 'today' || n.k === 'now' ? n.k : String(n.v ?? n.k);
  };
  return say(ast);
}
function lockedList(coll) {
  const f = coll.parentRec?.coll.schema.fields.get(coll.field);
  return f?.locked ? `${f.label} is locked` : null;
}
function defaultOf(f, me, now) {
  const d = String(f.default);
  if (d === 'today' && (f.type === 'date' || f.type === 'datetime')) return f.type === 'date' ? now.slice(0, 10) : now;
  if (d === 'now') return f.type === 'time' ? now.slice(11, 16) : now;
  if (d === 'me') return me || null;
  return d;
}
// An element as the file holds it: without what only the page draws.
// A control the page gave a range to (min, max, step from the declaration) says
// which of them are the page's.
export const unrange = (n) => { const of = n.getAttribute('data-marble-ranged'); if (of) for (const a of of.split(' ')) n.removeAttribute(a); };
const DRAWN_ATTRS = ['data-marble-ranged', 'contenteditable', 'spellcheck', 'draggable', 'data-marble-broken', 'data-marble-cannot', 'data-marble-form', 'aria-invalid'];
export function fileHTML(el) {
  const c = el.cloneNode(true);
  sweep(c);
  return c.outerHTML;
}
function sweep(el) {
  for (const t of qsa(el, '[data-marble-transient]')) t.remove();
  for (const n of [el].concat(qsa(el, DRAWN_ATTRS.map((a) => `[${a}]`).join(', ')))) { unrange(n); for (const a of DRAWN_ATTRS) n.removeAttribute(a); }
  for (const n of [el].concat(qsa(el, '[class*="marble-"]'))) {
    const was = n.getAttribute('class');
    if (!was) continue;
    const kept = was.split(/\s+/).filter((c) => c && !c.startsWith('marble-')).join(' ');
    if (kept === was) continue;
    if (kept) n.setAttribute('class', kept); else n.removeAttribute('class');
  }
}

function refused(says) { return { ops: [], undo: [], refused: true, says }; }

function resolveCollection(model, c, within = null) {
  if (!c) return null;
  if (typeof c === 'object' && c.records) return c;
  if (within) { for (let r = resolveRecord(model, within); r; r = r.parent) if (r.sub[c]) return r.sub[c]; }
  const hit = named(model, null, c);
  if (hit) return hit;
  // A list inside a part or a record, where only one goes by that name.
  const all = allCollections(model).filter((x) => x.path === c || x.name === c);
  if (all.length > 1) throw new Error(`more than one list is called "${c}" (${[...new Set(all.map((x) => x.path))].join(', ')}); say which with its path, or "within" the record that holds it`);
  return all[0] || null;
}
export function resolveRecord(model, r) {
  if (!r) return null;
  if (r.el && r.coll) return r;
  if (r.nodeType === 1) return recordOf(model, r);
  if (typeof r === 'string') r = { id: r };
  if (r.collection) return findRecord(model, resolveCollection(model, r.collection, r.within), r.key || r.id);
  const want = r.id || r.key;
  return want ? allRecords(model).find((x) => (r.id ? x.id === want : x.key === want)) || null : null;
}

// A refusal is only for a rule that held before the change and breaks after it.
function rulesRefuse(model, coll, rec, overrides, f, before, value, others, adding = false, removing = false) {
  // Options: limit, to, when.
  if (f && f.type === 'choice' && value !== null) {
    const opt = f.options.find((o) => o.value === value);
    if (opt && opt.limit !== null && opt.limit !== undefined) {
      const n = coll.records.filter((r) => r !== rec && r.values[f.name] === value).length;
      if (n + 1 > opt.limit && n <= opt.limit) return `${opt.label} holds at most ${opt.limit}`;
    }
    const from = f.options.find((o) => o.value === before);
    if (from && from.to && !from.to.includes(value)) return `${from.label} can only go to ${from.to.map((v) => f.options.find((o) => o.value === v)?.label ?? v).join(' or ')}`;
    if (opt && opt.when) { try { if (!holds(model, parseExpr(opt.when), rec, overrides)) return `${opt.label} is not offered while ${opt.when}`; } catch { /* */ } }
  }
  if (adding && coll.schema.fields) {
    for (const ff of coll.schema.fields.values()) if (ff.type === 'choice') {
      const v = rec.values[ff.name]; const opt = ff.options.find((o) => o.value === v);
      if (opt && opt.limit !== null && opt.limit !== undefined) { const n = coll.records.filter((r) => r.values[ff.name] === v).length; if (n + 1 > opt.limit && n <= opt.limit) return `${opt.label} holds at most ${opt.limit}`; }
    }
  }
  // unique
  if (!removing) for (const group of coll.schema.unique) {
    const tupleOf = (r, vals) => group.map((g) => String((vals && g in vals ? vals[g] : r.values[g]) ?? '')).join('\u0000');
    const touched = adding || (f && group.includes(f.name)) || (overrides?.values && Object.keys(overrides.values).some((k) => group.includes(k)));
    if (!touched) continue;
    const mine = tupleOf(rec, overrides?.values);
    if (group.every((g) => !(overrides?.values && g in overrides.values ? overrides.values[g] : rec.values[g]))) continue;
    const clash = coll.records.find((r) => r !== rec && tupleOf(r) === mine);
    const clashedBefore = !adding && coll.records.some((r) => r !== rec && tupleOf(r) === tupleOf(rec));
    if (clash && !clashedBefore) return `"${titleOf(clash) || clash.id}" already has this ${group.join(' and ')}`;
  }
  // Rules with refuse.
  for (const rule of coll.schema.rules) {
    if (!rule.refuse) continue;
    try {
      if (rule.all) {
        if (breaks(model, rule.ast, null, overrides)) return rule.says;
      } else if (!removing) {
        // A new record starts empty, to type into: per-record rules mark it
        // rather than keep it from being made.
        if (adding) continue;
        if (breaks(model, rule.ast, rec, overrides)) return rule.says;
      }
    } catch { /* an unreadable rule is the validator's to report */ }
  }
  // A rule on the parent (a nested record changing a parent's total).
  for (let up = coll.parentRec; up; up = up.parent) {
    for (const rule of up.coll.schema.rules) {
      if (!rule.refuse || rule.all) continue;
      try { if (breaks(model, rule.ast, up, overrides)) return rule.says; } catch { /* */ }
    }
  }
  return null;
}

// The page with these ops on it, as a copy to read.
export function withOps(from, ops) {
  const root = from.cloneNode(true);
  const at = (id) => (root.getAttribute('data-marble-id') === id ? root : root.querySelector(`[data-marble-id="${id}"]`));
  for (const op of ops) {
    const el = op.type === 'insert' ? at(op.parentId) : at(op.id);
    if (!el) continue;
    if (op.type === 'setAttr') { if (op.value === null) el.removeAttribute(op.name); else el.setAttribute(op.name, op.value); } else if (op.type === 'setText') el.textContent = op.text;
    else if (op.type === 'setInner') el.innerHTML = op.html;
    else if (op.type === 'remove') el.remove();
    else if (op.type === 'move') at(op.parentId)?.insertBefore(el, op.beforeId ? at(op.beforeId) : null);
    else if (op.type === 'insert') { const t = el.cloneNode(false); t.innerHTML = op.html; for (const n of kids(t)) el.insertBefore(n, op.beforeId ? at(op.beforeId) : null); }
  }
  return root;
}
// Several changes filed as one step are each planned against the page as it is,
// so what they come to together is checked here: the page with all of them on
// it, against every promise that held before. The words of the first one
// broken, or null.
export function breaksTogether(model, ops) {
  const after = readModel(withOps(model.root, ops), { me: model.me });
  const name = (c) => `${c.parentRec?.id || ''}|${c.path || c.name}`;
  const was = new Map(allCollections(model).map((c) => [name(c), c]));
  const recs = new Map(allRecords(model).map((r) => [r.id, r]));
  const worse = (a, b) => a !== false && (b === false || (b === null && a === true));
  const judge = (m, rule, r) => { try { return verdict(rule.ast, scopeFor(m, r)); } catch { return null; } };
  for (const c of allCollections(after)) {
    const old = was.get(name(c));
    if (!old) continue;
    for (const [i, rule] of c.schema.rules.entries()) {
      const then = old.schema.rules[i];
      if (!rule.refuse || !then) continue;
      if (rule.all) { if (worse(judge(model, then, null), judge(after, rule, null))) return rule.says; continue; }
      for (const r of c.records) { const o = recs.get(r.id); if (o && worse(judge(model, then, o), judge(after, rule, r))) return rule.says; }
    }
    for (const f of c.schema.fields.values()) {
      const on = (x, v) => x.records.filter((r) => (v === undefined ? r.values[f.name] !== null : r.values[f.name] === v)).length;
      if (f.type === 'toggle' && f.one && on(c) > 1 && on(old) <= 1) return `${f.label} is for one at a time`;
      if (f.type === 'choice') for (const o of f.options) if (o.limit !== null && o.limit !== undefined && on(c, o.value) > o.limit && on(old, o.value) <= o.limit) return `${o.label} holds at most ${o.limit}`;
    }
    for (const group of c.schema.unique) {
      const twice = (x) => { const seen = new Set(); return x.records.some((r) => { if (group.every((g) => !r.values[g])) return false; const t = group.map((g) => String(r.values[g] ?? '')).join('\u0000'); return seen.has(t) || !seen.add(t); }); };
      if (twice(c) && !twice(old)) return `Two of them would have the same ${group.join(' and ')}`;
    }
  }
  return null;
}

function ghostRecord(coll, values, key) {
  const vals = {};
  for (const f of coll.schema.fields.values()) vals[f.name] = values[f.name] ?? (f.type === 'toggle' ? null : TYPES[f.type] === 'words' ? '' : null);
  return { el: null, coll, id: '__new', key, parent: coll.parentRec, values: vals, words: {}, sub: {} };
}

function mintKey(coll, wanted) {
  const taken = new Set(coll.records.map((r) => r.key).filter(Boolean));
  if (wanted && !taken.has(wanted)) return wanted;
  for (;;) { const k = randomKey(); if (!taken.has(k)) return k; }
}

// What a place's filter asks of an item, where it can be given: the values
// that make "status = doing", "not done" or "status != done" hold. `rec` is
// the item as it is, so a side of the filter that holds already asks nothing.
function seedFromWhere(coll, container, values, rec = null, model = null, over = null) {
  const i = coll.containers.indexOf(container);
  const w = i >= 0 ? coll.where[i] : null;
  if (!w) return;
  const own = (n) => (n.k === 'name' ? coll.schema.fields.get(n.v) : null);
  const held = (n) => !!rec && !!model && holds(model, n, rec, over);
  const give = (f, v) => { if (values[f.name] === undefined) values[f.name] = v; };
  const said = (n) => (['str', 'name', 'num', 'bool'].includes(n.k) ? n.v : n.k === 'me' ? model?.me ?? undefined : n.k === 'today' ? nowStamp().slice(0, 10) : undefined);
  // want: what the filter has to come out as, so `not` turns it round.
  const walk = (n, want) => {
    if (!n || (want ? held(n) : rec && !held(n))) return;
    if (n.k === 'not') { walk(n.e, !want); return; }
    if (n.k === 'and' || n.k === 'or') {
      if ((n.k === 'and') === want) { walk(n.l, want); walk(n.r, want); } else walk(n.l, want);
      return;
    }
    const f = own(n);
    if (f) { if (f.type === 'toggle') give(f, want); else if (!want && TYPES[f.type] === 'scalar') give(f, null); return; }
    if (n.k !== 'cmp' || (n.op !== '=' && n.op !== '!=')) return;
    const g = own(n.l);
    if (!g || g.calc) return;
    const v = said(n.r);
    if ((n.op === '=') === want) { if (v !== undefined) give(g, v === 'none' && !g.options.some((o) => o.value === 'none') ? null : v); return; }
    if (g.type === 'toggle') give(g, !v);
    else if (g.type === 'choice') { const o = g.options.find((x) => x.value !== String(v)); if (o) give(g, o.value); } else if (!g.required) give(g, null);
  };
  walk(w.ast, true);
}
// Why an item cannot stand in a place, when nothing it could be given would
// make the place's filter hold ("amount > 100").
function notHere(model, coll, container, rec, overrides) {
  const w = coll.where[coll.containers.indexOf(container)];
  if (!coll.v2 || !w?.ast || holds(model, w.ast, rec, overrides)) return null;
  return `This place is only for ${wordsOf(sayWhen(w.ast, coll)).toLowerCase()}`;
}
// `only one`: on here is off everywhere else in the list.
function onlyHere(coll, rec, values, off) {
  for (const f of coll.schema.fields.values()) {
    if (f.type !== 'toggle' || !f.one || values[f.name] === undefined || values[f.name] === null) continue;
    for (const r of coll.records) if (r !== rec && r.values[f.name] !== null) off(r, f, null);
  }
}

const whereValues = (coll, container, rec, model) => { const v = {}; seedFromWhere(coll, container, v, rec, model, { add: { coll, rec } }); return v; };
function valuesOf(model, coll, el) {
  const out = {};
  for (const f of coll.schema.fields.values()) {
    if (f.calc || f.type === 'records' || f.type === 'referrers') continue;
    if (TYPES[f.type] === 'scalar') { if (el.hasAttribute(attrFor(coll, f.name))) out[f.name] = el.getAttribute(attrFor(coll, f.name)); } else {
      const w = qsa(el, `[${FIELD}="${f.name}"]`).find((x) => !isReaderEl(x) && ownerHolderEl(x) === el);
      if (w) out[f.name] = TYPES[f.type] === 'media' ? w.getAttribute('src') || w.getAttribute('href') : f.type === 'long-text' ? richOf(w) : w.textContent;
    }
  }
  return out;
}
// A part as it is, made an item of a list: the values the place gives it, a
// key of its own, and ids it never had.
function joined(coll, source, values, key, newId) {
  const el = source.cloneNode(true);
  for (const n of [el, ...qsa(el, '[data-marble-both]')]) n.removeAttribute('data-marble-both');
  for (const f of coll.schema.fields.values()) if (!f.calc && TYPES[f.type] === 'scalar') {
    const v = values[f.name];
    if (v !== null && v !== undefined) el.setAttribute(attrFor(coll, f.name), v); else el.removeAttribute(attrFor(coll, f.name));
  }
  if (key) el.setAttribute('data-marble-key', key); else el.removeAttribute('data-marble-key');
  for (const a of ['data-marble-copied-from', LINK]) el.removeAttribute(a);
  forgetAgreed(el);
  // What was said about where its values came from was about the other place.
  if (declOn(el)) el.setAttribute(PART, coll.seed && declOn(coll.seed) ? declOn(coll.seed).source : formatDecl(unlinked(declOn(el))));
  const stamp = (n) => { n.setAttribute('data-marble-id', newId()); for (const c of kids(n)) stamp(c); };
  stamp(el);
  return { id: el.getAttribute('data-marble-id'), html: el.outerHTML };
}

function pickContainer(model, coll, wanted, values, rec = null) {
  if (wanted) return typeof wanted === 'string' ? model.root.querySelector(`[data-marble-id="${wanted}"]`) || coll.containers[0] : wanted;
  if (coll.containers.length === 1 || !coll.where.some(Boolean)) {
    if (rec) return rec.el.parentElement && coll.containers.includes(ownerContainer(rec.el)) ? ownerContainer(rec.el) : coll.containers[0];
    return coll.containers[0];
  }
  const ghost = ghostRecord(coll, values, null);
  const overrides = rec ? { rec, values } : { add: { coll, rec: ghost } };
  const subject = rec || ghost;
  const hit = coll.containers.find((c, i) => coll.where[i] && holds(model, coll.where[i].ast, subject, overrides));
  return hit || coll.containers.find((c, i) => !coll.where[i]) || coll.containers[0];
}

function placeAfter(model, coll, rec, overrides, ops, undo, idOf) {
  if (coll.containers.length < 2 || !coll.where.some(Boolean)) return;
  const cur = ownerContainer(rec.el);
  const i = coll.containers.indexOf(cur);
  if (i >= 0 && coll.where[i] && holds(model, coll.where[i].ast, rec, overrides)) return;
  // In a place with no filter it was put by hand, and leaves only for a place
  // whose filter this change has just made hold.
  if (i >= 0 && !coll.where[i] && !coll.v2) return;
  const fits = (c, j) => coll.where[j] && holds(model, coll.where[j].ast, rec, overrides);
  const target = i >= 0 && !coll.where[i] ? coll.containers.find((c, j) => fits(c, j) && !holds(model, coll.where[j].ast, rec))
    : coll.containers.find(fits) || (coll.v2 ? coll.containers.find((c, j) => !coll.where[j]) : null);
  if (!target || target === cur) return;
  const next = nextAddressed(rec.el);
  const beforeId = afterLastRecord(coll, target, idOf, rec);
  ops.push({ type: 'move', id: idOf(rec.el), parentId: idOf(target), beforeId });
  undo.unshift({ type: 'move', id: idOf(rec.el), parentId: idOf(rec.el.parentElement), beforeId: next ? next.getAttribute('data-marble-id') : null });
}

// After the last record in the container: before whatever follows it.
function afterLastRecord(coll, container, idOf, except = null) {
  const recs = kids(container).filter((c) => isRecordEl(c) && c !== except?.el);
  const last = recs[recs.length - 1];
  if (!last) {
    // Before the first non-record element that carries an id after a template, else at the end.
    return null;
  }
  const next = nextAddressed(last, except?.el);
  return next ? next.getAttribute('data-marble-id') : null;
}
function nextAddressed(el, skip = null) {
  for (let n = el.nextElementSibling; n; n = n.nextElementSibling) {
    if (n === skip) continue;
    if (n.hasAttribute('data-marble-transient')) continue;
    if (n.hasAttribute('data-marble-id')) return n;
  }
  return null;
}

const escapeText = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
// Rich words keep the tags that mark words and a link's address, and nothing
// else: what is not on the list is left out, and its words stay. A block (what
// a browser makes of Enter, or of a paste) becomes a line break.
const RICH_ATTRS = new Set(['title', 'lang', 'dir', 'class', 'data-marble-id']);
const BLOCKS = new Set(['div', 'p', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'tr', 'table', 'section', 'article', 'header', 'footer', 'dt', 'dd']);
const SAFE_HREF = /^(?:(?:https?|mailto|tel|sms):|[#/?.]|[\w\-.%~ ]*(?:[/?#]|$))/i;
const unescapeText = (s) => s.replace(/&(lt|gt|nbsp|amp);/g, (m, n) => ({ lt: '<', gt: '>', nbsp: '\u00a0', amp: '&' })[n]);
export function sanitizeRich(html) {
  let out = '', brk = false;
  const put = (s) => { if (brk && s.trim()) { if (out && !out.endsWith('<br>')) out += '<br>'; brk = false; } out += s; };
  const re = /<!--[\s\S]*?(?:-->|$)|<(script|style|template)\b[\s\S]*?(?:<\/\1\s*>|$)|<(\/?)([a-z][a-z0-9:-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>|([^<]+)|(<)/gi;
  for (const m of String(html).matchAll(re)) {
    if (m[5]) { put(m[5].replace(/>/g, '&gt;')); continue; }
    if (m[6]) { put('&lt;'); continue; }
    if (!m[3]) continue;
    const tag = m[3].toLowerCase();
    if (BLOCKS.has(tag)) { brk = true; continue; }
    if (!RICH_TAGS.has(tag)) continue;
    if (m[2]) { if (tag !== 'br') out += `</${tag}>`; continue; }
    let attrs = '';
    const seen = new Set();
    for (const a of m[4].matchAll(/([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
      const n = a[1].toLowerCase(), v = a[2] ?? a[3] ?? a[4] ?? '';
      if (seen.has(n)) continue;
      seen.add(n);
      if (RICH_ATTRS.has(n) || (tag === 'a' && (n === 'target' || n === 'rel' || (n === 'href' && SAFE_HREF.test(v.trim()))))) attrs += ` ${n}="${v.replace(/"/g, '&quot;').replace(/</g, '&lt;')}"`;
    }
    put(`<${tag}${attrs}>`);
  }
  return out;
}

function wordElementHTML(coll, f, value, newId) {
  const id = newId();
  const tag = 'span';
  return { id, html: `<${tag} ${fieldAttr(coll)}="${f.name}" data-marble-id="${id}">${f.type === 'long-text' ? sanitizeRich(value ?? '') : escapeText(value ?? '')}</${tag}>` };
}

// A new record as HTML: the seed (or the shape of the last record) with the
// values filled in and an id on every element, so each part can be addressed.
function buildRecordHTML(model, coll, values, key, newId) {
  const proto = coll.seed || coll.records[coll.records.length - 1]?.el || null;
  let el;
  if (proto) el = proto.cloneNode(true);
  else {
    const doc = model.doc;
    const tag = coll.containers[0]?.localName === 'ul' || coll.containers[0]?.localName === 'ol' ? 'li' : coll.containers[0]?.localName === 'tbody' || coll.containers[0]?.localName === 'table' ? 'tr' : 'div';
    el = doc.createElement(coll.spelling === 'dpml' ? 'dp-item' : tag);
    if (coll.spelling === 'marble') { if (coll.v2) el.setAttribute(PART, coll.decl ? coll.decl.source : coll.kind || coll.name); else el.setAttribute('data-marble-record', ''); }
  }
  // Strip what belongs to the record it was copied from.
  const scrub = (n) => {
    n.removeAttribute('data-marble-id');
    n.removeAttribute('data-marble-both');
    for (const c of kids(n)) scrub(c);
  };
  sweep(el);
  scrub(el);
  // Nested records of the prototype are not the new record's. The prototype
  // stands alone here, so its own lists tell its items from its own parts.
  for (const c of recordsIn(el)) c.remove();
  for (const a of ['data-marble-copied-from', LINK, SEEN]) el.removeAttribute(a);
  if (!coll.seed && declOn(el)) el.setAttribute(PART, formatDecl(unlinked(declOn(el))));
  if (!coll.seed && coll.v2) el.removeAttribute('style');
  for (const { name } of [...el.attributes]) {
    if (coll.spelling === 'marble' && name.startsWith('data-') && !name.startsWith('data-marble-')) el.removeAttribute(name);
    if (coll.spelling === 'dpml' && coll.schema.fields.has(name)) el.removeAttribute(name);
  }
  el.removeAttribute(coll.spelling === 'dpml' ? 'key' : 'data-marble-key');
  if (key) el.setAttribute(coll.spelling === 'dpml' ? 'key' : 'data-marble-key', key);
  const fieldsEls = qsa(el, `[${fieldAttr(coll)}]`).filter((w) => (coll.v2 ? ownerHolderEl(w) === el && !isReaderEl(w) && !isListEl(w) : ownerRecordEl(w) === el || ownerRecordEl(w) === null));
  for (const f of coll.schema.fields.values()) {
    const kind = TYPES[f.type];
    const v = values[f.name];
    if (f.calc) continue;
    if (kind === 'scalar') {
      if (v !== null && v !== undefined) el.setAttribute(attrFor(coll, f.name), v);
    } else if (kind === 'words') {
      let w = fieldsEls.find((x) => x.getAttribute(fieldAttr(coll)) === f.name);
      if (!w && v) { w = model.doc.createElement('span'); w.setAttribute(fieldAttr(coll), f.name); el.appendChild(w); }
      if (w) { if (f.type === 'long-text' && v && /<[a-z]/i.test(v)) w.innerHTML = sanitizeRich(v); else w.textContent = v ?? ''; }
    } else if (kind === 'media') {
      const w = fieldsEls.find((x) => x.getAttribute(fieldAttr(coll)) === f.name);
      if (w && v) w.setAttribute(w.localName === 'a' ? 'href' : 'src', v);
    }
  }
  // Ids on every element, so the record and its fields can be addressed at once.
  let rootId = null;
  const stamp = (n) => { if (n.hasAttribute('data-marble-transient')) return; const id = newId(); n.setAttribute('data-marble-id', id); if (!rootId) rootId = id; for (const c of kids(n)) stamp(c); };
  stamp(el);
  // The id first, as Marble writes it.
  const html = el.outerHTML;
  return { id: rootId, html };
}

function nowStamp() {
  if (globalThis.__dpNow) return globalThis.__dpNow;
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ------------------------------------------------------------------ a plain view
// Every collection as plain data: what a generic client, an agent or a phone
// reads, whatever the app looks like.
export function table(model) {
  const one = (coll) => ({
    name: coll.name,
    fields: Object.fromEntries([...coll.schema.fields.values()].map((f) => [f.name, f.type])),
    records: coll.records.map((r) => {
      const values = {};
      for (const f of coll.schema.fields.values()) {
        if (f.type === 'records') { values[f.name] = one(r.sub[f.name]).records; continue; }
        if (f.type === 'referrers') { const s = scopeFor(model, r); const v = s.calcs?.[f.name]?.(s); values[f.name] = (v?.collection?.items || []).map((x) => x.key ?? x.id); continue; }
        if (f.calc) { try { values[f.name] = calc(model, f.ast, r); } catch { values[f.name] = null; } continue; }
        if (f.type === 'toggle') { values[f.name] = r.values[f.name] !== null; continue; }
        values[f.name] = r.values[f.name] ?? null;
      }
      return { id: r.id, ...(r.key ? { key: r.key } : {}), ...values };
    }),
  });
  return Object.fromEntries(model.list.map((c) => [c.path || c.name, one(c)]));
}
