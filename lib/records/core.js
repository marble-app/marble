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

import { isElse, parse as parseExpr, evaluate, verdict, truthy, ExprError, isDate, those, nowIso } from './expr.js';
import { sayAs, badSample, near } from './as.js';
import { ask, said, sourceAt } from './source.js';
import { splitTop, parseDecl, parsePlace, readOrder, readAs, parseDo, stepsOf, whenOf, reasonsOf, sayOrder, formatDecl, VERBS, LINK, lineFor, parseLink, answersOn, forgetAgreed, unlinked, SEEN, readSpan, saySpan } from './decl.js';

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
  string: 'scalar', duration: 'scalar',
  image: 'media', file: 'media', audio: 'media', video: 'media',
  records: 'records', these: 'worked', referrers: 'worked',
};
// A list, or some of one by a name of their own (late: tasks where not done).
export const isList = (f) => f?.type === 'records' || f?.type === 'these';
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
const ID = 'data-marble-id';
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
  reading = { scope, list: new Map(), view: new Map(), item: new Map(), container: new Map(), holder: new Map(), patterns: null };
  try { return fn(); } finally { reading = null; }
}

// ---- language 2: what an element is, read from the element and what is
// around it, so nothing has to be kept in step with the page.
// The kind's name, and the declaration when the element carries it in full.
export const kindOf = (el) => { const t = el.getAttribute(PART) || ''; const i = t.indexOf('{'); return (i < 0 ? t : t.slice(0, i)).trim(); };
// A part may only name its kind where the file says in full, once, what that kind
// is: on the list's <template>, or on any part of it.
export const declHere = (el) => ((el.getAttribute(PART) || '').includes('{') ? parseDecl(el.getAttribute(PART)) : null);
const SAID = new WeakMap();
const saidNear = (el) => { if (reading?.decls) return reading.decls; let top = el; while (top.parentNode) top = top.parentNode; return SAID.get(top) || SAID.get(el.ownerDocument) || null; };
export const declOn = (el) => declHere(el) || (has(el, PART) && saidNear(el)?.get(kindOf(el))) || null;
const CONTROLS = new Set(['input', 'select', 'textarea']);
export const isControlEl = (el) => CONTROLS.has(el.localName);
// What a value is drawn in rather than kept in.
const isReaderEl = (el) => isControlEl(el) || el.localName === 'output';
const firstPart = (el) => kids(el).find((c) => has(c, PART)) || null;
// One template for each kind, or one holding an item of each.
export const seedsIn = (el) => kids(el).filter((t) => t.localName === 'template').flatMap((t) => kids(t.content || t).filter((f) => has(f, PART)));
export const seedIn = (el) => { for (const t of kids(el)) if (t.localName === 'template') { const f = kids(t.content || t)[0]; if (has(f, PART)) return f; } return null; };
// A list: an element whose field is declared "list of …" by the part around
// it, or, where nothing declares the field, one that holds parts.
export const isListEl = (el) => remember('list', el, readsAsList);
// A view: a place whose <template> is no part. It shows things that are kept
// somewhere else on the page (a list's items, or what a ref points at), one row
// each, drawn by the page and never written in the file.
export const ROW = 'data-marble-of';
// One row for each day, each kind, each number: what it stands for is on the row,
// which is a part of its own, and on the <template> of a heading within a list.
export const EACH = 'data-marble-each';
export const viewRow = (el) => { if (!has(el, FIELD) || isReaderEl(el)) return null; for (const t of kids(el)) if (t.localName === 'template' && !t.hasAttribute(EACH)) { const c = t.content || t, f = kids(c)[0]; return f && !has(f, PART) && !has(f, 'data-marble-record') && !c.querySelector(`[${PART}]`) ? f : null; } return null; };
export const isViewEl = (el) => remember('view', el, (x) => !!viewRow(x));
// What a row stands for: the item itself, wherever it is kept.
export function itemOf(row) {
  const id = row.getAttribute(ROW), was = row.__marbleItem;
  if (was && (was.getAttribute(ID) || id) === id && was.isConnected !== false) return was;
  const root = row.getRootNode?.() || row.ownerDocument;
  return root?.querySelector?.(`[${PART}][${ID}="${String(id).replace(/["\\]/g, (c) => '\\' + c)}"]`) || null;
}
export const rowOf = (el) => { for (let n = el; n; n = n.parentElement) { if (n.nodeType !== 1) return null; if (n.hasAttribute(ROW)) return n; if (has(n, PART)) return null; } return null; };
function readsAsList(el) {
  if (!has(el, FIELD) || isReaderEl(el) || isViewEl(el)) return false;
  const place = parsePlace(el.getAttribute(FIELD));
  if (!place) return false;
  let near = true;
  for (let n = el.parentElement; n; n = n.parentElement) {
    if (!has(n, PART)) continue;
    const f = declOn(n)?.fields.get(place.name);
    // A column holds the cards of the board it is in: cards where stage = parent.key.
    if (f) return f.type === 'records' && (near || !!place.where || !!(firstPart(el) || seedIn(el)));
    near = false;
  }
  return !!(firstPart(el) || seedIn(el));
}
// An item: a part whose nearest list comes before any other part around it.
export const isItemEl = (el) => remember('item', el, readsAsItem);
function readsAsItem(el) {
  if (!has(el, PART) || has(el, EACH)) return false;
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
  let n = has(el, ROW) ? itemOf(el) : el.parentElement;
  while (n) {
    if (test(n)) return n;
    if (isPartEl(n)) return null;
    // A row of a view belongs to the item it shows.
    n = n.hasAttribute(ROW) ? itemOf(n) : n.parentElement;
  }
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
    latest: !!spec.latest,
    locked: spec.locked || false,
    among: spec.among || null,
    signed: !!spec.signed,
    minBy: spec.minBy || null,
    maxBy: spec.maxBy || null,
    short: !!spec.short,
    runs: spec.runs || null,
    stamped: spec.stamped || null,
    clockOf: spec.clockOf || null,
    withIt: !!spec.withIt,
    places: spec.places ?? null,
    kinds: spec.kinds || null,
    default: spec.default ?? null,
    list: spec.list || null,
    from: spec.from || null,
    link: spec.link || null,
    order: spec.order || null,
    keep: spec.keep || null,
    as: spec.as || null,
    orElse: spec.orElse ?? null,
    noneSays: spec.noneSays || null,
    these: spec.these ? { ...spec.these, ast: null } : null,
    fields: null,
    raw: spec,
  };
  if (f.these?.where) { try { f.these.ast = parseExpr(f.these.where); } catch (e) { issues.push({ level: 'error', code: 'where', msg: `${where}: the "where" of "${name}" does not read: ${e.message}` }); } }
  if (!(f.type in TYPES)) issues.push({ level: 'error', code: 'unknown-type', msg: `${where}: field "${name}" has type "${f.type}", which is not a field type (${Object.keys(TYPES).join(', ')})` });
  if (!FIELD_NAME.test(name)) issues.push({ level: 'error', code: 'field-name', msg: `${where}: "${name}" is not a field name (lowercase letters, digits, hyphens and underscores, starting with a letter)` });
  if (f.type === 'choice' && !f.options.length) issues.push({ level: 'error', code: 'no-options', msg: `${where}: the choice field "${name}" lists no options` });
  if ((f.type === 'ref' || f.type === 'refs' || f.type === 'referrers') && !f.of) issues.push({ level: 'error', code: 'ref-of', msg: `${where}: the ${f.type} field "${name}" needs "of", the collection it points into` });
  if (f.calc) { try { f.ast = parseExpr(f.calc); if (spec.said === 'time' || spec.said === 'date') f.ast = { k: 'fn', fn: `${spec.said} of`, args: [f.ast] }; } catch (e) { issues.push({ level: 'error', code: 'calc', msg: `${where}: the calc of "${name}" does not read: ${e.message}` }); } }
  if (typeof f.locked === 'string') { try { f.lockAst = parseExpr(f.locked); } catch (e) { issues.push({ level: 'error', code: 'locked', msg: `${where}: the "locked when" of "${name}" does not read: ${e.message}` }); f.locked = false; } }
  for (const k of ['minBy', 'maxBy']) if (f[k]) f[`${k}Ast`] = parseExpr(f[k]);
  const changes = f.stamped?.match(/^([a-z][\w-]*(?:\s*(?:,|or)\s*[a-z][\w-]*)*)\s+changes?$/);
  f.stampOf = changes ? changes[1].split(/\s*(?:,|\bor\b)\s*/) : null;
  for (const [k, text] of [['runsAst', f.runs?.when], ['stampAst', f.stampOf ? null : f.stamped]]) if (text) { try { f[k] = parseExpr(text); } catch (e) { issues.push({ level: 'error', code: 'when', msg: `${where}: the "while" or "when" of "${name}" does not read: ${e.message}` }); } }
  if (f.among) { try { f.amongAst = parseExpr(f.among); } catch (e) { issues.push({ level: 'error', code: 'ref-of', msg: `${where}: the "where" of "${name}" does not read: ${e.message}` }); } }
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
    const rule = { test: r.test || '', says: r.says || '', refuse: !!r.refuse, soft: r.refuse === false, all: r.for === 'all' };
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
    if (f.type === 'records') { const of = (f.kinds || [f.list]).map((k) => model.decls.get(k)).filter(Boolean); f.fields = of.length && depth < 3 ? (f.kinds ? together(of.map((d) => [d.kind, schemaFromDecl(model, d, depth + 1)]), issues, where) : schemaFromDecl(model, of[0], depth + 1)).fields : new Map(); }
    fields.set(name, f);
  }
  // left: duration, default lasts: what nobody has set yet is what the other one is.
  // default service.lasts goes through a ref.
  for (const f of fields.values()) {
    const d = f.default === null ? null : String(f.default), to = d !== null && fields.get(d), far = d?.match(/^([a-z][\w-]*)\.([a-z][\w-]*)$/);
    if (far && fields.get(far[1])?.type === 'ref') { f.startsBy = d; continue; }
    if (d === null || TYPES[f.type] !== 'scalar' || ['choice', 'string', 'toggle', 'url', 'email'].includes(f.type) || SET_BY.test(d)) continue;
    const counts = (x) => NUMERIC.has(x.type), same = to && to !== f && (to.type === f.type || (counts(to) && counts(f))) && !(f.type === 'ref' && to.of !== f.of);
    if (!same) { if (NUMERIC.has(f.type) && !/^[-+\d.:,\s]|^P\d/.test(d)) issues.push({ level: 'error', code: 'default', msg: `${where}: "${f.name}" starts at "${d}", which is ${to ? `a ${to.type}` : 'neither a number nor another value here'}` }); if (NUMERIC.has(f.type) && !/^[-+\d.:,\s]|^P\d/.test(d)) f.default = null; continue; }
    if (to.calc || to.default === f.name) { issues.push({ level: 'error', code: 'default', msg: `${where}: "${f.name}" starts at "${d}", which ${to.calc ? 'is worked out; set it in the act that adds one' : 'starts at it'}` }); f.default = null; continue; }
    f.startsBy = d;
  }
  const acts = new Map();
  const read = (what, src) => { try { return parseExpr(src); } catch (e) { issues.push({ level: 'error', code: 'act', msg: `${where}: ${what} does not read: ${e.message}` }); return null; } };
  for (const [name, a] of decl.acts) {
    const act = { name, sets: [], ...(a.once ? { once: true } : {}), when: a.when, says: a.says || null, whenAst: a.when ? read(`the "when" of "${name}"`, a.when) : null, ...(a.whys ? { whys: a.whys.map((w) => ({ ...w, ast: read(`the "when" of "${name}"`, w.test) })) } : {}), ...(a.turns ? { turns: a.turns.map((w) => (w ? read(`a "when" of "${name}"`, w) : null)) } : {}) };
    for (const s of a.sets) {
      if (s.self) { act.sets.push({ ...s, ast: null, whereAst: null }); continue; }
      if (s.add) { act.sets.push({ ...s, ast: null, whereAst: null, ...(s.each ? { each: { ...s.each, ast: s.each.where ? read(`"where ${s.each.where}" of "${name}"`, s.each.where) : null } } : {}), given: s.given.map(([k, x]) => [k, x, read(`"${k}=${x}" of "${name}"`, x)]) }); continue; }
      if (s.list) { act.sets.push({ ...s, ast: s.remove ? null : read(`"${s.field} = ${s.expr}" of "${name}"`, s.expr), whereAst: s.where ? read(`"where ${s.where}" of "${name}"`, s.where) : null }); continue; }
      const f = fields.get(s.field);
      // A value of a part around this one: do choose: chosen = key.
      if (!f) { act.sets.push({ ...s, field: s.field.replace(/^(?:parent\.)+/, ''), up: (s.field.match(/parent\./g) || []).length || true, ast: read(`"${s.field} = ${s.expr}" of "${name}"`, s.expr) }); continue; }
      if (!f) { issues.push({ level: 'error', code: 'act', msg: `${where}: the act "${name}" sets "${s.field}", which is not a field` }); continue; }
      if (f.calc || isList(f)) { issues.push({ level: 'error', code: 'act', msg: `${where}: the act "${name}" cannot set "${s.field}" (${f.calc ? 'it is worked out' : 'it is a list'})` }); continue; }
      act.sets.push({ ...s, ast: read(`"${s.field} = ${s.expr}" of "${name}"`, s.expr) });
    }
    acts.set(name, act);
  }
  return { declared: true, fields, title: null, type: null, key: false, unique: [], rules: normRules(decl.rules, issues, where), locks: normRules(decl.locks, issues, where), events: normEvents(decl.events, acts, issues, where), acts, log: null, raw: null, decl };
}
// The items of a list of several kinds, as one: every field of every kind, each
// saying whose it is. A name that two kinds share means the same in both.
function together(all, issues, where) {
  const fields = new Map(), acts = new Map(), rules = [], locks = [], events = [];
  const like = (f) => [f.type, f.list, f.of, f.options.map((o) => o.value).join()].join('|');
  const sch0 = new Map(all.map(([k, x]) => [k, x.fields]));
  for (const [kind, sch] of all) {
    for (const [name, f] of sch.fields) {
      const was = fields.get(name);
      if (!was) { fields.set(name, { ...f, only: new Set([kind]) }); continue; }
      if (!f.calc && !was.calc && like(f) !== like(was)) issues.push({ level: 'error', code: 'kinds-differ', msg: `${where}: "${name}" is one thing in ${[...was.only][0]} and another in ${kind}, and a list holds both; give one of them another name` });
      was.only.add(kind);
      if (f.calc !== was.calc || was.byKind) (was.byKind ||= new Map([...was.only].filter((k) => k !== kind).map((k) => [k, was.ast]))).set(kind, f.ast);
      // Its limits, its default and what shuts it are each kind's own.
      (was.each ||= new Map([[[...was.only][0], sch0.get([...was.only][0]).get(name)]])).set(kind, f);
    }
    for (const [name, a] of sch.acts || []) if (!acts.has(name)) acts.set(name, { ...a, only: new Set([kind]) }); else { acts.get(name).only.add(kind); (acts.get(name).byKind ||= new Map([[[...acts.get(name).only][0], acts.get(name)]])).set(kind, a); }
    for (const r of sch.rules) rules.push({ ...r, only: new Set([kind]) });
    for (const r of sch.locks || []) locks.push({ ...r, only: new Set([kind]) });
    for (const r of sch.events || []) events.push({ ...r, only: new Set([kind]) });
  }
  return { declared: true, fields, title: null, type: null, key: false, unique: [], rules, locks, events, acts, log: null, raw: null, decl: null };
}
// on left = 0: finish. What is done by itself, and when.
function normEvents(events, acts, issues, where) {
  return (events || []).map((e) => {
    if (!acts.has(e.act)) issues.push({ level: 'error', code: 'act', msg: `${where}: "on ${e.test}: ${e.act}" does "${e.act}", which is not an act here (do ${e.act}: …)` });
    try { return { ...e, ast: parseExpr(e.test) }; } catch (x) { issues.push({ level: 'error', code: 'when', msg: `${where}: the test of "on ${e.test}" does not read: ${x.message}` }); return null; }
  }).filter((e) => e && acts.has(e.act));
}
// Does this item have that field, rule or act? In a list of one kind it always does.
export const isOf = (rec, x) => !x?.only || x.only.has(rec?.kind);
// The field as this item's own kind declares it.
export const fieldFor = (rec, f) => f?.each?.get(rec?.kind) || f;
// Does this list take a part of that kind?
export const takesKind = (coll, kind) => (coll?.kinds ? coll.kinds.includes(kind) : !!coll && coll.kind === kind);
// What an act does now: all it says, or the first of its turns that it can.
export function setsNow(model, rec, act) {
  if (!act?.turns) return act?.sets || [];
  const i = act.turns.findIndex((ast) => !ast || holds(model, ast, rec));
  return act.sets.filter((s) => s.turn === i);
}
export const actOf = (rec, name) => { const a = rec?.coll.schema.acts?.get(name); return a && isOf(rec, a) ? a.byKind?.get(rec.kind) || a : null; };
// The declaration an element answers to: its own, or, where it only names its
// kind, the one the file gives that kind.
export const declFor = (model, el) => (has(el, PART) ? declOn(el) || model.decls.get(kindOf(el)) || null : null);
export const sameKind = (a, b) => a.source === b.source || canon(a) === canon(b);
const canon = (decl) => formatDecl(unlinked(decl));
function gatherDecls(scope, into) {
  const look = (el) => { const d = declHere(el); if (d && !into.has(d.kind)) into.set(d.kind, d); };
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
// The value a longer name comes to: song.genre, parent.view.
function fieldOver(at, name, model, sc) {
  const parts = name.split('.');
  let c = at;
  while (parts[0] === 'parent' && parts.length > 1) { c = c?.up || null; parts.shift(); }
  if (parts.length > 1 && !fieldIn(c, parts[0])) { const k = ofKind(c, parts[0]); if (k) { c = k; parts.shift(); } }
  let f = fieldIn(c, parts.shift());
  while (f && parts.length) { const fields = isList(f) ? f.fields : f.of && model ? named(model, sc, f.of)?.schema.fields : null; f = fields?.get(parts.shift()) || null; }
  return f;
}
// What the items of a list have, by its name from here: seats, rows.seats.
const itemsOf = (model, at, sc, name) => { const f = name.includes('.') ? fieldOver(at, name, model, sc) : fieldIn(at, name); return isList(f) ? f.fields : f?.of && model && (f.type === 'ref' || f.type === 'refs') ? named(model, sc, f.of)?.schema.fields || null : f?.of ? null : named(model, sc, name.split('.').pop())?.schema.fields || null; };
// What is worked out where a button stands: add shifts end=(start + 30).
export function readExpr(model, src, rec, el, coll, k) { return literalize({ k: 'cmp', op: '=', l: { k: 'name', v: k || '' }, r: parseExpr(src) }, coll?.schema.fields.has(k) ? { fields: new Map([[k, coll.schema.fields.get(k)]]), up: chainAt(model, rec, el) } : chainAt(model, rec, el), model, coll?.scope).r; }
function literalize(ast, at, model, sc = null) {
  if (!ast || typeof ast !== 'object') return ast;
  const fieldOf = (n) => (n.k === 'name' ? fieldIn(at, n.v) || (n.v.includes('.') ? fieldOver(at, n.v, model, sc) : null) : null);
  const wordOf = (n) => (n.k === 'name' || n.k === 'str' ? n.v : n.k === 'today' || n.k === 'now' || n.k === 'me' ? n.k : null);
  // The option a word stands for: by its value, or, in quotes, by the label
  // people read.
  const optionOf = (f, n) => {
    if (!f || !CHOICEY.has(f.type) || wordOf(n) === null) return null;
    const hit = f.options.find((o) => o.value === wordOf(n)) || (n.k === 'str' ? f.options.find((o) => String(o.label).toLowerCase() === n.v.toLowerCase()) : null);
    return hit ? { k: 'str', v: hit.value } : null;
  };
  if (ast.k === 'cmp' && (ast.op === '=' || ast.op === '!=')) {
    const L = ast.l, R = ast.r, lf = fieldOf(L), rf = fieldOf(R);
    // settled = yes, settled = no: said the way the type is.
    const yesNo = (f, n) => (f?.type === 'toggle' && (n.k === 'name' || n.k === 'str') && !fieldIn(at, n.v) && /^(yes|no|on|off)$/i.test(n.v) ? { k: 'bool', v: /^(yes|on)$/i.test(n.v) } : null);
    for (const [f, n] of [[lf, R], [rf, L]]) if (n.k === 'me' && (f?.type === 'ref' || f?.type === 'refs')) n.of = { of: f.of, scope: f.scope }; else if (n.k === 'me' && f?.options?.length) n.few = f.options;
    // lights where room = key: the key of the room that asks. A light's own is never its room.
    if (at?.asked) for (const [n, f, side] of [[L, rf, 'l'], [R, lf, 'r']]) if (n.k === 'name' && n.v === 'key' && f?.type === 'ref') { ast[side] = { k: 'name', v: 'parent.key' }; return ast; }
    const right = yesNo(lf, R) || optionOf(lf, R), left = right ? null : yesNo(rf, L) || optionOf(rf, L);
    if (right) { ast.r = right; return ast; }
    if (left) { ast.l = left; return ast; }
  }
  if (ast.k === 'fn' && ast.fn === 'has' && ast.args?.length === 2 && at?.asked && ast.args[1].k === 'name' && ast.args[1].v === 'key' && fieldOf(ast.args[0])?.type === 'refs') ast.args[1] = { k: 'name', v: 'parent.key' };
  if (ast.k === 'fn' && ast.fn === 'has' && ast.args?.length === 2) { const o = optionOf(fieldOf(ast.args[0]), ast.args[1]); if (o) ast.args[1] = o; const f = fieldOf(ast.args[0]); if (ast.args[1].k === 'me' && (f?.type === 'ref' || f?.type === 'refs')) ast.args[1].of = { of: f.of, scope: f.scope }; else if (ast.args[1].k === 'me' && f?.options?.length) ast.args[1].few = f.options; }
  if (ast.k === 'agg' && ast.series) {
    const e = ast.series; for (const k of ['from', 'to', 'step']) if (e[k]) e[k] = literalize(e[k], at, model, sc) || e[k];
    const f = !e.to && e.from.k === 'name' ? (fieldIn(at, e.from.v)?.fields || named(model, sc, e.from.v)?.schema.fields)?.get?.(e.name) : null;
    if (ast.where) ast.where = literalize(ast.where, { fields: new Map([[e.name, f && !isList(f) ? { ...f, type: f.type === 'tags' ? 'choice' : f.type === 'refs' ? 'ref' : f.type } : normField(e.name, seriesSpec(e), [], '')]]), up: at }, model, sc) || ast.where;
    return ast;
  }
  if (ast.k === 'agg') {
    let inner = at?.fields;
    if (ast.path.startsWith('#')) inner = model ? named(model, sc, ast.path.slice(1).split('.')[0])?.schema.fields || null : null;
    else {
      const n = ast.path.replace(/^(parent\.)+/, '').split('.')[0];
      const f = fieldIn(at, n);
      if (isList(f)) inner = f.fields;
      else if (model) inner = named(model, sc, n)?.schema.fields || at?.fields;
      // groups.components where …: it is the components that are asked.
      for (const m of ast.path.replace(/^(parent\.)+/, '').split('.').slice(1)) { const g = inner?.get(m), next = isList(g) ? g.fields : g?.type === 'refs' && model ? named(model, sc, g.of)?.schema.fields : null; if (!next) break; at = { fields: inner, up: at }; inner = next; }
    }
    if (ast.where) literalize(ast.where, { fields: inner, up: at, asked: true }, model, sc);
    return ast;
  }
  for (const key of ['l', 'r', 'e', 'where']) if (ast[key]) literalize(ast[key], at, model, sc);
  if (Array.isArray(ast.args)) for (const a of ast.args) literalize(a, at, model, sc);
  return ast;
}
// What is left for the part that asks, of a value that reads each item's own; null when it reads none.
function itsOwn(ast, fields) {
  let any = false;
  const walk = (n) => {
    if (!n || typeof n !== 'object') return n;
    if (Array.isArray(n)) return n.map(walk);
    // at = random(1, 1000): each its own number, so the cards are shuffled.
    if (n.fn === 'random') any = true;
    if (n.k === 'name') { if (/^parent\./.test(n.v)) { any = true; return { ...n, v: n.v.slice(7) }; } const a = n.v.split('.')[0]; if (fields.has(a) || /^(?:before|after|others|key|kind)$/.test(a)) { any = true; return { k: 'num', v: 0 }; } return n; }
    if (n.k === 'agg' && !n.series) { if (/^parent\./.test(n.path)) { any = true; return { ...n, path: n.path.slice(7) }; } if (fields.has(n.path.split('.')[0]) || n.where) { any = true; return { k: 'num', v: 0 }; } return n; }
    return Object.fromEntries(Object.entries(n).map(([k, v]) => [k, walk(v)]));
  };
  const out = walk(ast);
  return any ? out : null;
}
function literalizeModel(model) {
  const visit = (coll) => {
    const fields = coll.schema.fields;
    const sc = coll.scope;
    const at = chainOf(model, coll);
    for (const w of coll.where || []) if (w?.ast) literalize(w.ast, at, model, sc);
    for (const r of coll.schema.rules || []) if (r.ast) literalize(r.ast, at, model, sc);
    for (const a of coll.schema.acts?.values() || []) {
      for (const x of [a.whenAst, ...(a.turns || []), ...(a.whys || []).map((w) => w.ast)]) if (x) literalize(x, at, model, sc);
      // "status = done" sets the option even where a field is called done.
      for (const s of a.sets) if (s.list) {
        // now-on.tries = now-on.tries + 1 is said from here; lights.level = level + 1 of each of them.
        const one = (s.list.includes('.') ? fieldOver(at, s.list, model, sc) : fieldIn(at, s.list))?.type === 'ref', inner = { fields: itemsOf(model, at, sc, s.list), up: at, asked: !one };
        if (s.whereAst) literalize(s.whereAst, { ...inner, asked: true }, model, sc);
        if (s.ast) s.ast = literalize({ k: 'cmp', op: '=', l: { k: 'name', v: s.at }, r: s.ast }, inner, model, sc).r;
        if (s.ast && !one && inner.fields) { const own = itsOwn(s.ast, inner.fields); if (own) { s.own = s.ast; s.ast = own; } }
        // What a new item is given is named from here: title=title is this one's title.
        const from = s.each ? { fields: itemsOf(model, at, sc, s.each.list), up: at } : at; if (s.each?.ast) literalize(s.each.ast, from, model, sc);
        for (const g of s.given || []) if (g[2]) { const f = inner.fields?.get(g[0]), n = g[2]; g[2] = literalize({ k: 'cmp', op: '=', l: { k: 'name', v: g[0] }, r: n }, { fields: f ? new Map([[g[0], f]]) : null, up: from }, model, sc).r; if (g[2] === n && n.k === 'name' && n.v === g[0]) g[2] = { k: 'name', v: `parent.${n.v}`, same: true }; }
      } else if (s.ast) s.ast = literalize({ k: 'cmp', op: '=', l: { k: 'name', v: s.field }, r: s.ast }, at, model, sc).r;
    }
    for (const f of fields.values()) {
      if (f.ast) literalize(f.ast, at, model, sc);
      if (f.these?.ast) literalize(f.these.ast, { fields: f.fields, up: at, asked: true }, model, sc);
      if (f.amongAst) literalize(f.amongAst, { fields: named(model, sc, f.of)?.schema.fields, up: at, asked: true }, model, sc);
      if (f.byKind) for (const a of f.byKind.values()) if (a && a !== f.ast) literalize(a, at, model, sc);
      if (f.type === 'records' && f.fields) for (const g of f.fields.values()) if (g.ast) literalize(g.ast, { fields: f.fields, up: at }, model, sc);
    }
    for (const rec of coll.records) for (const sub of Object.values(rec.sub)) if (sub.records) visit(sub);
  };
  for (const c of model.list) visit(c);
  for (const out of [...model.outputs, ...model.whens]) {
    if (!out.ast) continue;
    const rec = out.recEl ? recordAt(model, out.recEl) : null;
    literalize(out.ast, rec ? chainAt(model, rec, out.el) : null, model, out.scope);
  }
  for (const v of model.points) for (const a of v.at) literalize(a, { fields: v.coll.schema.fields, coll: v.coll, up: v.rec ? chainAt(model, v.rec, v.el) : null }, model, v.coll.scope);
  for (const v of model.eaches) for (const a of v.ends || []) if (a) literalize(a, v.rec ? chainAt(model, v.rec, v.el) : null, model, null);
  for (const v of [...model.views, ...model.points, ...model.eaches]) if (v.where && v.coll) literalize(v.where.ast, { fields: v.coll.schema.fields, coll: v.coll, up: v.rec ? chainAt(model, v.rec, v.el) : null, asked: true }, model, v.coll.scope);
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
  const within = (f, there) => (f.raw?.said ? { ...f, type: f.raw.said } : at.seen.has(f) ? PLAIN : typeOf(f.ast, { ...there, seen: new Set(at.seen).add(f) }, deep + 1));
  const field = (path) => {
    let { fields, up } = at;
    const parts = String(path).replace(/^#/, '').split('.');
    if (path.startsWith('#')) { fields = named(at.model, at.sc, parts.shift())?.schema.fields; up = null; }
    while (parts[0] === 'parent' && parts.length > 1) { fields = up?.fields; up = up?.up || null; parts.shift(); }
    if (parts.length > 1 && /^(?:before|after|others)$/.test(parts[0]) && !fields?.has(parts[0])) parts.shift();
    if (parts.length > 1 && !fieldIn({ fields, up }, parts[0])) { const c = ofKind({ fields, coll: at.coll, up }, parts[0]); if (c) { fields = c.fields; up = c.up || null; parts.shift(); } }
    while (up && !fields?.has(parts[0])) { fields = up.fields; up = up.up || null; }
    for (;;) {
      const f = fields?.get(parts.shift());
      if (!f) return null;
      if (!parts.length) return f.ast ? within(f, { ...at, fields, up }) : f;
      fields = isList(f) ? f.fields : f.of ? named(at.model, at.sc, f.of)?.schema.fields : null;
    }
  };
  switch (ast.k) {
    case 'num': case 'neg': return ast.k === 'neg' ? t(ast.e) : PLAIN;
    case 'str': return isDate(ast.v) ? { type: ast.v.includes('T') ? 'datetime' : 'date' } : { type: 'string' };
    case 'today': return { type: 'date' };
    case 'now': return { type: 'datetime' };
    case 'me': return { type: 'string' };
    // next.title or 'The end': the value, or those words.
    case 'or': { if (!isElse(ast)) return { type: 'toggle' }; const L = t(ast.l); if (ast.first) { const R = t(ast.r); return L.type === 'string' && R.type !== 'string' ? R : L; } return L.type === 'toggle' ? { type: 'string' } : ast.r.k === 'num' ? L : { ...L, otherwise: ast.r.v }; }
    case 'bool': case 'not': case 'and': case 'cmp': return { type: 'toggle' };
    case 'name': { const f = field(ast.v); return !f ? { type: 'string' } : isList(f) ? PLAIN : TYPES[f.type] === 'words' ? { type: 'string' } : f; }
    case 'agg': {
      if (ast.fn === 'count') return PLAIN;
      if (ast.fn === 'share') return { type: 'percent' };
      if (ast.fn === 'any' || ast.fn === 'all') return { type: 'toggle' };
      if (ast.fn === 'join') return { type: 'string' };
      let f = field(ast.path);
      const [first, ...rest] = ast.path.split('.');
      if (!f && rest.length) {
        for (let u = at.up; u && !f; u = u.up) { const l = u.fields?.get(first); if (isList(l)) f = l.fields?.get(rest[0]); }
        f = f || named(at.model, at.sc, first)?.schema.fields.get(rest[0]);
        for (const n of rest.slice(1)) { const over = isList(f) ? f.fields : f?.of ? named(at.model, at.sc, f.of)?.schema.fields : null; f = over?.get(n) || null; }
        if (f?.ast) f = within(f, { ...at, fields: named(at.model, at.sc, first)?.schema.fields, up: at });
      }
      if (f && (ast.fn === 'first' || ast.fn === 'last' || ast.fn === 'random') && TYPES[f.type] === 'words') return { type: 'string' };
      // Which one it is, shown by its name.
      if ((ast.fn === 'first' || ast.fn === 'last' || ast.fn === 'random') && (isList(f) || (!rest.length && !f))) { const of = f?.type === 'these' ? kindIn(f) : ast.path.replace(/^(parent\.)+/, '').split('.').pop(); return named(at.model, at.sc, of) ? { type: 'ref', of, scope: at.sc, options: [] } : PLAIN; }
      // last(climbs by route.grade).route.grade: one of its options, shown by its label.
      if (f && /^(?:first|last|min|max|random)$/.test(ast.fn) && (f.type === 'choice' || (f.type === 'ref' && f.of))) return { type: f.type, options: f.options || [], ...(f.of ? { of: f.of, scope: f.scope || at.sc } : {}) };
      return f && TYPES[f.type] === 'scalar' ? f : PLAIN;
    }
    case 'bin': {
      const L = t(ast.l), R = t(ast.r);
      const day = (x) => x.type === 'date' || x.type === 'datetime';
      if (L.type === 'time' || (R.type === 'time' && ast.op === '+')) return ast.op === '-' && R.type === 'time' ? PLAIN : L.type === 'time' ? L : R;
      if (ast.op === '-' && L.type === 'datetime' && R.type === 'time') return PLAIN;
      if (day(L)) return ast.op === '-' && day(R) ? PLAIN : L;
      if (ast.op === '+' && (L.type === 'string' || R.type === 'string')) return { type: 'string' };
      if (L.type === 'money' && R.type === 'money') return ast.op === '/' ? PLAIN : L;
      if (L.type === 'money' || (R.type === 'money' && ast.op !== '/')) return L.type === 'money' ? L : R;
      if (L.type === 'duration' || R.type === 'duration') return ast.op === '/' && L.type === R.type ? PLAIN : ast.op === '/' && R.type === 'duration' ? PLAIN : L.type === 'duration' ? L : R;
      if (L.type === 'percent' && R.type === 'percent' && (ast.op === '+' || ast.op === '-')) return L;
      return PLAIN;
    }
    case 'fn': {
      const a = ast.args || [];
      if (['round', 'abs', 'floor', 'ceil', 'min', 'max'].includes(ast.fn)) return a[0] ? t(a[0]) : PLAIN;
      if (ast.fn === 'if') { const x = a[1] ? t(a[1]) : PLAIN; return (x.type === 'number' || a[1]?.k === 'str' && !a[1].v || a[1]?.v === 'none') && a[2] ? t(a[2]) : x; }
      if (ast.fn === 'has' || ast.fn === 'contains' || ast.fn === 'different') return { type: 'toggle' };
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
// The one of a kind that a name is asked from: this one, or the nearest around it.
function ofKind(chain, kind) { for (let c = chain; c; c = c.up) if (c.coll?.v2 && (c.coll.kinds?.includes(kind) || c.coll.kind === kind)) return c; return null; }
export function fieldIn(chain, name) { for (let c = chain; c; c = c.up) if (c.fields?.has(name)) return c.fields.get(name); return null; }
// One time less another is a length of time where the value is said to be one.
const asSpan = (n) => { if (!n || typeof n !== 'object') return; if (n.k === 'bin' && n.op === '-') n.span = true; for (const x of [n.l, n.r, n.e, ...(n.args || [])]) asSpan(x); };
// What stands for a value, and not for yes or no, is the first there is: turn.next or
// first(players). Two amounts beside each other are a question, unless the value is said to be one.
function firstThere(n, at, said = null) {
  if (!n || typeof n !== 'object') return;
  if (n.k === 'or') {
    firstThere(n.l, at, said); firstThere(n.r, at, said);
    if (n.first || isElse(n)) return;
    const t = (x) => typeOf(x, { ...at, seen: new Set() }).type;
    n.first = said ? said !== 'toggle' : !/^(?:cmp|not|and|bool)$/.test(n.l.k) && !/^(?:cmp|not|and|bool)$/.test(n.r.k) && !(n.l.k === 'or' && !isElse(n.l)) && t(n.l) !== 'toggle' && t(n.r) !== 'toggle' && !NUMERIC.has(t(n.l));
    if (!n.first) delete n.first;
  } else if (n.k === 'bin') { firstThere(n.l, at); firstThere(n.r, at); } else if (n.k === 'fn' && n.fn === 'if') for (const a of n.args.slice(1)) firstThere(a, at, said);
}
function typeModel(model) {
  for (const coll of allCollections(model)) {
    if (!coll.v2) continue;
    const at = typeAt(model, coll, coll.scope);
    const found = [];
    for (const f of coll.schema.fields.values()) for (const ast of [f.ast, ...(f.byKind?.values() || [])]) if (ast) firstThere(ast, at, f.raw?.said || null);
    for (const a of coll.schema.acts?.values() || []) for (const x of a.sets) { const to = x.list ? null : coll.schema.fields.get(x.field)?.type || null; for (const ast of [x.ast, x.own]) if (ast) firstThere(ast, at, to); for (const g of x.given || []) if (g[2]) firstThere(g[2], at); }
    for (const f of coll.schema.fields.values()) if (f.ast) found.push([f, typeOf(f.ast, at)]);
    for (const [f, t] of found) { if (f.raw?.said) { f.type = f.raw.said; if (f.type === 'duration') asSpan(f.ast); continue; }
      if (t.type === 'ref' || t.type === 'refs') { f.of = t.of; f.scope = t.scope; }
      f.type = t.type === 'number' && f.raw?.currency ? 'money' : t.type; if (t.type === 'money') f.currency = f.raw?.currency || t.currency || 'USD'; if (t.options) f.options = t.options; if (t.max !== undefined && t.type === 'rating') f.max = t.max; if (t.places !== undefined && f.places === null) f.places = t.places; if (t.short && !f.short) f.short = true; if (t.otherwise !== undefined) f.otherwise = t.otherwise; if (t.as && !f.as && t.type === f.type) f.as = t.as; }
  }
  for (const out of model.outputs) {
    if (!out.v2 || !out.ast) continue;
    const rec = out.recEl ? recordAt(model, out.recEl) : null;
    const at = { model, sc: out.scope, seen: new Set(), ...((rec && chainAt(model, rec, out.el)) || { fields: null, up: null }) };
    firstThere(out.ast, at);
    out.shape = typeOf(out.ast, at);
    out.shape = told(out.shape, out.way);
  }
}
// A worked-out value as its shape says to draw it.
export function formatWorked(v, shape, model = null) {
  if (shape?.as && !(shape.otherwise !== undefined && v === shape.otherwise)) { const told = asTold(shape, typeof v === 'number' ? Math.round(v * 1e9) / 1e9 : typeof v === 'boolean' ? (v ? '' : null) : v); if (told !== null) return told; }
  if (v === null || v === undefined || v === '' || (v === false && shape?.orElse)) return shape?.orElse ?? '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (shape?.otherwise !== undefined && v === shape.otherwise) return v;
  if (!shape || shape.type === 'toggle' || shape.type === 'string') return String(v);
  if (NUMERIC.has(shape.type) && typeof v !== 'number') return String(v);
  if (shape.type === 'duration') return typeof v === 'number' ? shape.short ? spoken(v) : saySpan(Math.round(v * 1000) / 1000, shape.places ?? null) : String(v);
  return display(shape, String(typeof v === 'number' ? Math.round(v * 1e9) / 1e9 : v), model);
}

// ------------------------------------------------------------------ reading
// The model: every collection, its records and their values, read from the
// DOM as it is now. Cheap enough to read again after every change.
export function readModel(root, opts = {}) {
  return asOneReading(root.documentElement || root, () => { const m = readPage(root, opts); if (!opts.still) setClocks(m); return m; });
}
// A clock that is running says where it has got to. What is in the file is where
// it was when it started, and when that was: see stored().
export const stored = (rec, name) => (rec?.raws && name in rec.raws ? rec.raws[name] : rec?.values[name]);
function setClocks(model) {
  if (!model.running.length) return;
  const now = Date.parse(nowStamp());
  for (const [rec, f] of model.running) {
    const at = Date.parse(rec.values[`${f.name}-since`] ?? '');
    if (!Number.isFinite(at)) continue;
    const gone = Math.max(0, (now - at) / 1000), was = readSpan(rec.values[f.name]) ?? 0, lim = limitsOf(model, rec, f);
    let v = f.runs.down ? was - gone : was + gone;
    const lo = lim.min ?? (f.runs.down ? 0 : null), hi = lim.max;
    if (lo !== null && v < lo) v = Number(lo);
    if (hi !== null && hi !== undefined && v > readSpan(hi)) v = readSpan(hi);
    (rec.raws ||= {})[f.name] = rec.values[f.name];
    // When it got there, which may have been while nobody had the page open.
    const end = f.runs.down ? (v <= (lo ?? -Infinity) ? was - lo : null) : (hi !== null && hi !== undefined && v >= readSpan(hi) ? readSpan(hi) - was : null);
    if (end !== null) rec.ended = [rec.ended, stampAt(at + Math.max(0, end) * 1000)].filter(Boolean).sort().at(-1);
    rec.values[f.name] = saySpan(v);
    rec.going = (rec.going || 0) + ((f.runs.down ? v > (lo ?? -Infinity) : hi === null || hi === undefined || v < readSpan(hi)) ? 1 : 0);
  }
  // What was worked out before the clocks were read is worked out again.
  model.homes = undefined; model.worked = undefined;
}
const stampFor = (model, f, me, now) => (f.type === 'ref' || f.type === 'refs' ? (me ? meIn({ ...model, me }, f) : null) : f.type === 'string' ? me || null : defaultOf({ ...f, default: f.type === 'date' ? 'today' : 'now' }, me, now, model));
// What is written by itself beside a change: a clock starts or stops, and a
// stamp is put on or comes off, when what it waits for comes to be so or stops.
function besides(model, coll, rec, overrides, given, now, me, fresh = false, before = null) {
  const out = [], on = (ast, over) => { try { return holds(model, ast, rec, over); } catch { return false; } };
  for (const f0 of coll.schema.fields.values()) {
    if (!f0.runs && !f0.stamped) continue;
    if (!isOf(rec, f0)) continue;
    const f = fieldFor(rec, f0), ast = f.runsAst || f.stampAst;
    // stamped when letter changes: who did it last, or when.
    if (f.stampOf) { if (!before && !(f.name in given) && f.stampOf.some((n) => (fresh ? (given[n] ?? null) !== null : overrides?.values && n in overrides.values && (overrides.values[n] ?? '') !== (rec.values[n] ?? '')))) { const v = stampFor(model, f, me, now); if (v !== null) out.push([f.name, v]); } continue; }
    if (!ast || (before && !before.fields.has(f.name))) continue;
    const was = before ? before.on(ast) : !fresh && on(ast, null), is = on(ast, overrides);
    if (f.runs) {
      const since = `${f.name}-since`;
      if (since in given) continue;
      if (is && (!was || f.name in given || fresh)) out.push([since, now]);
      else if (was && !is) { if (!(f.name in given)) out.push([f.name, rec.values[f.name]]); out.push([since, null]); }
    } else if (!(f.name in given) && was !== is) {
      const v = !is ? null : stampFor(model, f, me, now);
      if (is ? v !== null : true) out.push([f.name, v]);
    }
  }
  return out;
}
// The same for what waits on something kept elsewhere: a puzzle is finished when
// every cell is right, and it is a cell that changes. Asked of the page as the
// change leaves it, and only where a page has such a thing.
function farStamps(model) {
  if (model.farStamps) return model.farStamps;
  const out = new Map();
  for (const c of allCollections(model)) if (c.v2) for (const f of c.schema.fields.values()) { const ast = f.runsAst || f.stampAst; if (ast && !f.stampOf && notOwn(ast, c)) { const k = farName(c); if (!out.has(k)) out.set(k, new Set()); out.get(k).add(f.name); } }
  return (model.farStamps = out);
}
const farName = (c) => `${c.single ? '' : c.field || c.name}|${c.kind || ''}`;
// What happens by itself (on left = 0: finish). Where somebody's change makes the
// test so, the act is part of that change, and goes back with it. Where it is
// time that does, every open page does it, each to the same end (due()).
export const DID = 'data-marble-did';
const didOf = (el) => (el.getAttribute(DID) || '').split(/\s+/).filter(Boolean);
function* waiting(model) {
  const seen = new Set();
  for (const c of allCollections(model)) if (c.schema.events?.length) for (const r of c.records) { if (seen.has(r.el)) continue; seen.add(r.el); for (const e of c.schema.events) if (isOf(r, e)) yield { r, e }; }
}
const comes = (model, r, e) => { try { return holds(model, e.ast, r); } catch { return false; } };
function byItself(model, r, e, ctx, timed) {
  const act = actOf(r, e.act);
  if (!act || cannot(model, r, act.name) || lockedNow(model, r, null, act.name)) return null;
  const id = (el) => el.getAttribute('data-marble-id') || (ctx.idOf ? ctx.idOf(el) : null);
  // It happened when the clock got there, and that is what "now" is in it.
  const when = timed && r.ended, pinned = globalThis.__dpNow;
  let p; try { if (when) globalThis.__dpNow = when; p = planned(model, { do: 'act', record: r, act: e.act }, { ...ctx, idOf: id, itself: true, ...(when ? { now: when } : {}) }); } catch { return null; } finally { if (when) { if (pinned === undefined) delete globalThis.__dpNow; else globalThis.__dpNow = pinned; } }
  return p.refused || p.look ? null : { ops: p.ops.map(({ asks, mine, sum, ...op }) => (op.type === 'setAttr' ? { ...op, last: true } : op)), undo: p.undo };
}
const markDid = (r, e, on) => { const was = r.el.getAttribute(DID), now = didOf(r.el).filter((x) => x !== e.act).concat(on ? [e.act] : []).join(' ') || null, id = r.el.getAttribute('data-marble-id'); return was === now || !id ? null : { ops: [{ type: 'setAttr', id, name: DID, value: now, last: true }], undo: [{ type: 'setAttr', id, name: DID, value: was }] }; };
const join = (to, p) => { to.ops.push(...p.ops); to.undo.unshift(...p.undo); };
export function happens(model, ops, ctx = {}) {
  const all = { ops: [], undo: [] };
  if (!ops.length || ![...waiting(model)].length) return all;
  let was = model, root = model.root, more = ops;
  for (let n = 0; n < 8 && more.length; n += 1) {
    root = withOps(root, more);
    const then = readModel(root, { me: model.me }), before = new Map(allRecords(was).map((r) => [r.id, r])), step = { ops: [], undo: [] };
    for (const { r, e } of waiting(then)) {
      const o = before.get(r.id);
      if (!o || comes(was, o, e) || !comes(then, r, e)) continue;
      const p = byItself(then, r, e, ctx, false);
      if (!p) continue;
      join(step, p);
      if (timed(then, e, r) && stays(withOps(root, p.ops), r, e, model.me)) { const d = markDid(r, e, true); if (d) join(step, d); }
    }
    join(all, step); was = then; more = step.ops;
  }
  return all;
}
const timed = (model, e, r) => reads(e.ast, (n) => n.k === 'now' || (n.k === 'name' && r.coll.schema.fields.get(n.v)?.runs) || (n.k === 'name' && r.coll.schema.fields.get(n.v)?.ast && timed(model, { ast: r.coll.schema.fields.get(n.v).ast }, r)) || (n.k === 'agg' && model.running.length > 0) || (n.k === 'name' && n.v.includes('.') && model.running.length > 0));
function reads(ast, test, depth = 0) { return !!ast && typeof ast === 'object' && depth < 20 && (test(ast) || [ast.l, ast.r, ast.e, ast.where, ast.series?.from, ast.series?.to, ...(ast.args || [])].some((x) => reads(x, test, depth + 1))); }
const stays = (root, r, e, me) => { const m = readModel(root, { me }), x = allRecords(m).find((y) => y.id === r.id); return !!x && comes(m, x, e); };
const asksNow = (e) => reads(e.ast, (n) => n.k === 'now');
// What time has made so since the file was last changed, and nobody has done yet.
export function due(model, ctx = {}) {
  const all = { ops: [], undo: [] };
  let still = null;
  for (const { r, e } of waiting(model)) {
    const did = didOf(r.el).includes(e.act), is = comes(model, r, e);
    if (did && !is) { const d = markDid(r, e, false); if (d) join(all, d); continue; }
    if (did || !is || !timed(model, e, r)) continue;
    // So in the file as it stands: that was there before, and not time's doing.
    if (!asksNow(e)) { still ||= readModel(model.root, { me: model.me, still: true }); const o = recordAt(still, r.el); if (o && comes(still, o, e)) continue; }
    const p = byItself(model, r, e, ctx, true);
    if (!p || !p.ops.length) continue;
    const then = readModel(withOps(model.root, p.ops), { me: model.me, still: !asksNow(e) }), after = allRecords(then).find((x) => x.id === r.id);
    join(all, p);
    if (after && comes(then, after, e)) { const d = markDid(r, e, true); if (d) join(all, d); }
    return all; // one at a time: the next is asked of the page as this one leaves it
  }
  return all;
}
// A clock that is on and was never started (the file came with it on) starts when
// the page is first opened.
export function unstarted(model) {
  const out = [];
  for (const c of allCollections(model)) if (c.v2) for (const f0 of c.schema.fields.values()) if (f0.runs) for (const r of c.records) { const f = fieldFor(r, f0), a = `${attrFor(c, f.name)}-since`; if (isOf(r, f0) && f.runsAst && !r.el.hasAttribute(a) && r.el.getAttribute('data-marble-id') && comes(model, r, { ast: f.runsAst })) out.push({ type: 'setAttr', id: r.el.getAttribute('data-marble-id'), name: a, value: nowStamp(), last: true }); }
  return out;
}
export function besidesFar(model, ops, ctx = {}) {
  const far = farStamps(model), add = { ops: [], undo: [] };
  if (!far.size || !ops.length) return add;
  const after = readModel(withOps(model.root, ops), { me: model.me }), was = new Map(allRecords(model).map((r) => [r.id, r])), now = ctx.now || nowStamp();
  for (const c of allCollections(after)) {
    const fields = far.get(farName(c));
    if (fields) for (const r of c.records) {
      const o = was.get(r.id);
      if (!o) continue;
      const before = { fields, on: (ast) => { try { return holds(model, ast, o); } catch { return false; } } };
      for (const [k, v] of besides(after, c, r, null, {}, now, ctx.me ?? model.me, false, before)) {
        const a = attrFor(c, k), prior = o.el.hasAttribute(a) ? o.el.getAttribute(a) : null;
        if (v === prior) continue;
        add.ops.push({ type: 'setAttr', id: r.id, name: a, value: v, ...(['ref', 'string'].includes(c.schema.fields.get(k).type) ? {} : { last: true }) });
        add.undo.unshift({ type: 'setAttr', id: r.id, name: a, value: prior });
      }
    }
  }
  return add;
}
function readPage(root, opts) {
  const doc = root.documentElement ? root : root.ownerDocument || root;
  const scope = root.documentElement ? root.documentElement : root;
  const issues = [];
  const model = { running: [], root: scope, doc, collections: new Map(), list: [], outputs: [], issues, me: opts.me ?? null, scopes: new Map(), kinds: new Map(), kindUses: [], decls: new Map(), saidDecls: new Set(), shows: [], binds: [], lost: [], whens: [], views: [], points: [], eaches: [], heads: [] };
  gatherDecls(scope, model.decls);
  let apex = scope; while (apex.parentNode) apex = apex.parentNode;
  SAID.set(apex, model.decls); if (apex.contains?.(scope) && doc.documentElement && doc.contains?.(scope)) SAID.set(doc, model.decls);
  if (reading) reading.decls = model.decls;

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
  findThese(model);
  readPlaces(model, scope, issues);
  for (const t of qsa(scope, `template[${EACH}]`)) readHead(model, t, issues);
  for (const el of qsa(scope, `[${POINTS}]`)) if (!el.closest('template')) readPoints(model, el, issues);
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

  // What starts at a value of the one it points at, now that they are all read.
  for (const [rec, f] of model.starts || []) { const [by, n] = f.startsBy.split('.'), g = rec.coll.schema.fields.get(by), to = g && named(model, g.scope || rec.coll.scope, g.of)?.records.find((x) => x.key === rec.values[by] || x.id === rec.values[by]); if (to && rec.values[by]) rec.values[f.name] = to.values[n] ?? null; }
  literalizeModel(model);
  typeModel(model);
  // Keys are minted for a collection that is pointed at.
  for (const coll of allCollections(model)) for (const f of coll.schema.fields.values()) {
    if (f.type === 'ref' || f.type === 'refs' || f.type === 'referrers') { const t = f.of ? named(model, coll.scope, f.of) : null; if (t) t.pointedAt = true; }
  }
  return model;
}

// What the items of a named list have, which is what those of the list it is some
// of have. It may itself be some of another.
function findThese(model) {
  for (const coll of allCollections(model)) for (const f of coll.schema.fields.values()) if (f.type === 'these') theseFields(model, coll, f);
}
function theseFields(model, coll, f, deep = 0) {
  if (f.fields || deep > 6) return f.fields;
  const parts = f.these.name.split('.'), own = coll.schema.fields.get(parts[0]), at = chainOf(model, coll), from = own === f ? at?.up : at;
  for (let c = from; c; c = c.up) { const g = c.fields?.get(parts[0]); if (g) { if (g.type === 'these' && !g.fields) theseFields(model, c.coll, g, deep + 1); break; } }
  f.fields = itemsOf(model, from, coll.scope, f.these.name) || null;
  return f.fields;
}
// The kept items a named list stands for, in its order, as the page is now.
function theseNow(model, rec, f) {
  const s = scopeFor(model, rec);
  return (s.calcs?.[f.name]?.(s)?.collection.items || []).map((x) => x.__rec).filter(Boolean);
}
// The list they are kept in, and only these of it: one to show, and to change.
function theseIn(model, rec, f) {
  const first = f.these.name.split('.')[0], from = rec.coll.schema.fields.get(first) === f ? around(model, rec) : rec;
  const base = from ? listOver(model, from, f.these.name) : named(model, rec.coll.scope, f.these.name);
  return base?.records ? { ...base, name: f.name, records: theseNow(model, rec, f), containers: [], where: [], order: [], some: base } : null;
}
const kindIn = (f) => (f.these ? f.these.name.split('.').pop() : f.list);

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
    if (s.byKind?.has(n)) return everyList(model, n, s.byKind.get(n)[0]);
  }
  return gathered(model, n);
}
// A ref to a song finds it in the sets and on the bench alike: every list of the
// kind, where there is more than one.
function everyList(model, kind, first) {
  if (!first.v2 || !model.byEl && !model.list.length) return first;
  const memo = (model.everyKind ||= new Map());
  if (memo.has(kind)) return memo.get(kind);
  const all = allCollections(model).filter((c) => !c.single && (c.kinds ? c.kinds.includes(kind) : c.kind === kind) && c.containers.length);
  const out = all.length < 2 || !all.includes(first) ? first : joinLists([first, ...all.filter((c) => c !== first)]);
  if (model.ready) memo.set(kind, out);
  return out;
}
const joinLists = (l) => ({ ...l[0], records: l.flatMap((c) => c.records), containers: l.flatMap((c) => c.containers), where: l.flatMap((c) => c.where || []), order: l.flatMap((c) => c.order || c.containers.map(() => null)), parentRec: null, each: l });
// A kind kept in lists inside other lists, one list for each item that holds
// some: together they are what a ref to that kind can point at.
function gathered(model, n) {
  if (!model.within) {
    model.within = new Map();
    const go = (coll) => { for (const r of coll.records) for (const [f, sub] of Object.entries(r.sub || {})) { for (const k of new Set([f, ...(sub.kinds || [sub.kind])])) if (k) { if (!model.within.has(k)) model.within.set(k, []); model.within.get(k).push(sub); } go(sub); } };
    for (const c of model.list) go(c);
    for (const [k, l] of model.within) model.within.set(k, l.length === 1 ? l[0] : { ...l[0], records: l.flatMap((c) => c.records), containers: l.flatMap((c) => c.containers), where: l.flatMap((c) => c.where || []), order: l.flatMap((c) => c.order || c.containers.map(() => null)), parentRec: null, each: l });
  }
  return model.within.get(n) || null;
}
const listName = (c) => (isListEl(c) ? parsePlace(c.getAttribute(FIELD)).name : c.getAttribute('data-marble-records') || '');
function addKind(sc, coll) { if (coll.kinds) { for (const k of coll.kinds) { if (!sc.byKind.has(k)) sc.byKind.set(k, []); sc.byKind.get(k).push(coll); } return; } if (!sc.byKind.has(coll.kind)) sc.byKind.set(coll.kind, []); sc.byKind.get(coll.kind).push(coll); }

// Language 2 writes a value's place one way, data-marble-field, and what the
// element is says how it is used there: a control sets it, words are kept in
// it, a list holds it, and anything else is drawn from it.
function readPlaces(model, scope, issues) {
  for (const el of qsa(scope, `[${FIELD}]`)) {
    const holder = has(el, PART) && has(el, EACH) ? el : ownerHolderEl(el);
    const rec = holder ? recordAt(model, holder) : null;
    if (holder && !(rec && rec.coll.v2)) continue; // the first spelling: a words field
    if (isListEl(el) || (has(el, PART) && !has(el, EACH))) continue;
    const way = readAs(el.getAttribute(FIELD)), text = way.rest;
    const place = parsePlace(text);
    if (/^each\s/.test(text)) { readEach(model, el, rec, text, issues); continue; }
    if (isViewEl(el)) { readView(model, el, rec, place, text, issues); continue; }
    const f = place && rec ? fieldFor(rec, rec.coll.schema.fields.get(place.name)) || null : null;
    const work = (expr) => {
      const out = { el, expr, recEl: holder, scope: scopeOf(model, el), format: null, v2: true, way };
      try { out.ast = parseExpr(expr); } catch (e) { issues.push({ level: 'error', code: 'calc', msg: `data-marble-field="${text}" does not read: ${e.message}`, el }); }
      model.outputs.push(out);
    };
    if (isControlEl(el)) {
      // A control sets the nearest value of that name: this part's, or one around it.
      const at = f || !place || place.where ? rec : holding(model, el, place.name), g = f || at?.coll.schema.fields.get(place?.name);
      if (g && !place.where && !isList(g)) model.binds.push({ el, rec: at, f: g });
      else model.lost.push({ el, text, rec, control: true });
      continue;
    }
    // now as '14:05', today as 'Friday': what time it is, where nothing here is called that.
    if (!place || (/^(?:now|today)$/.test(place.name) && !f && !place.where && !fieldIn(rec ? chainAt(model, rec, el) : null, place.name))) { work(text); continue; }
    // A list drawn as a value is how many it holds.
    if (f ? isList(f) : named(model, el, place.name)) { work(`count(${text})`); continue; }
    // A value of a part around this one is drawn like any expression.
    if (!f && !place.where && rec && fieldIn(chainAt(model, rec, el), place.name)) { work(text); continue; }
    if (!f || place.where) { model.lost.push({ el, text, rec }); continue; }
    if (rec.words[f.name] === el && !way.as && way.orElse === null) continue; // where the words are kept
    model.shows.push({ el, rec, f: told(f, way), way });
  }
}

const told = (f, way) => (way.as ? { ...f, as: way.as, orElse: way.orElse } : way.orElse !== null && way.orElse !== undefined ? { ...f, orElse: way.orElse } : f);
// What a view shows: the items of a list, or the ones a ref points at.
function readView(model, el, rec, place, text, issues) {
  const view = { el, rec, text, place, coll: null, ref: null, where: null };
  model.views.push(view);
  if (!place && /^[a-z][\w-]*(?:\.[a-z][\w-]*)+$/.test(text) && listBy(model, rec, text)) view.place = place = { name: text, where: null };
  if (!place) return;
  const at = holding(model, el, place.name), f = at?.coll.schema.fields.get(place.name);
  if (f && (f.type === 'ref' || f.type === 'refs')) { view.ref = { rec: at, f }; view.coll = named(model, f.scope, f.of); }
  else if (f?.type === 'these') { const l = theseIn(model, at, f); view.these = { rec: at, f }; view.coll = l ? l.some : null; }
  else view.coll = listFor(model, el, place.name);
  if (!view.coll?.v2) { view.coll = null; return; }
  const field = view.coll.parentRec?.coll.schema.fields.get(view.coll.field);
  if (place.where) { try { view.where = { src: place.where, ast: parseExpr(place.where) }; } catch (e) { issues.push({ level: 'error', code: 'where', msg: `the where "${place.where}" of "${place.name}" does not read: ${e.message}`, el }); } }
  view.order = { by: place.order || (view.ref ? null : field?.order) || [], keep: place.keep || null };
}
// One row for each of something, which is not an item of any list:
//   each day in events            one for each different day among them
//   each n in 1 to seats          one for each number, and for each day or time between two
//   each tag in tags              one for each thing in tags, refs or any of
// In the row, the name is that one, and the list only what belongs to it.
export function parseEach(text) {
  const m = String(text || '').trim().match(/^each\s+([a-z][\w-]*)\s+in\s+([\s\S]+)$/);
  if (!m) return null;
  const { rest, order, keep } = readOrder(m[2]);
  const span = /\swhere\s/.test(rest) ? null : rest.match(/^([\s\S]+?)\s+to\s+([\s\S]+?)(?:\s+step\s+([\s\S]+))?$/);
  const list = span ? null : rest.match(/^([a-z][\w-]*(?:\.[a-z][\w-]*)*)(?:\s+where\s+([\s\S]+))?$/);
  if (!span && !list) return null;
  return { name: m[1], ...(span ? { from: span[1], to: span[2], step: span[3] || null } : { list: list[1], where: list[2]?.trim() || null }), order: order || [], keep: keep || null };
}
function readEach(model, el, rec, text, issues) {
  const say = (msg) => issues.push({ level: 'error', code: 'each', msg: `data-marble-field="${text}" ${msg}`, el });
  const e = parseEach(text);
  if (!e) return say('should say one of what, and in what: each day in events, each n in 1 to 9');
  if (!viewRow(el)) return say('needs a <template> with one element in it, which is drawn once for each and is not a part');
  const v = { el, rec, text, each: e, coll: null, ref: null, where: null, order: { by: [], keep: null } };
  if (e.from) { try { v.ends = [e.from, e.to, e.step].map((x) => x && parseExpr(x)); v.long = /^0:00(?::00)?$/.test(String(e.from).trim()); } catch (x) { return say(`does not read: ${x.message}`); } } else {
    // Several things kept in one value: each tag in tags.
    const at = holding(model, el, e.list), f = at?.coll.schema.fields.get(e.list);
    if (f && SETS.has(f.type) && f.type !== 'refs' || (f?.type === 'refs' && e.name !== e.list && !named(model, f.scope, f.of)?.schema.fields.has(e.name))) { v.set = { rec: at, f }; model.eaches.push(v); return undefined; }
    if (!readWhole(model, v, el, rec, { name: e.list, where: e.where }, text, issues)) return say(`names "${e.list}", and there is no such list here`);
    v.by = groupField(v.coll, e.name);
    if (!v.by) return say(`asks for each ${e.name}, and ${v.coll.kind || 'an item'} has no "${e.name}"`);
  }
  model.eaches.push(v);
  return undefined;
}
// What a place asks for, read as a view would, without being one.
function readWhole(model, into, el, rec, place, text, issues) {
  const was = model.views;
  model.views = []; readView(model, el, rec, place, text, issues);
  const got = model.views[0]; model.views = was;
  if (!got?.coll) return false;
  Object.assign(into, { ...got, text: into.text, order: into.order });
  return true;
}
// each day in events is by their day; each tag in posts is by what is in their tags.
const groupField = (coll, name) => { const fs = coll.schema.fields, f = fs.get(name); if (f && !isList(f)) return f; const many = fs.get(`${name}s`); return many && SETS.has(many.type) ? many : null; };
// A heading over the items of a list that share something:
//   <template data-marble-each="day"><h3 data-marble-field="day"></h3></template>
function readHead(model, t, issues) {
  const el = t.parentElement, name = t.getAttribute(EACH).trim(), say = (msg) => issues.push({ level: 'error', code: 'each', msg: `<template ${EACH}="${name}"> ${msg}`, el: t });
  const row = kids(t.content || t)[0], holder = el && ownerHolderEl(el), rec = holder ? recordAt(model, holder) : null, place = el && has(el, FIELD) ? parsePlace(el.getAttribute(FIELD)) : null;
  if (!place || !(isListEl(el) || isViewEl(el))) return say('is a heading, so it goes in a list or in a place that shows one');
  if (!row || kids(t.content || t).length > 1 || has(row, PART)) return say('holds one element, which is drawn over the items that share it and is not a part');
  const v = { el, rec, text: el.getAttribute(FIELD), each: { name, list: place.name, where: place.where, order: [], keep: null }, head: t, row, kept: isListEl(el), coll: null, ref: null, where: null, order: { by: [], keep: null } };
  if (!readWhole(model, v, el, rec, { name: place.name, where: place.where }, v.text, issues)) return undefined;
  v.by = groupField(v.coll, name);
  if (!v.by || SETS.has(v.by.type)) return say(`asks for the "${name}" of each ${v.coll.kind || 'item'}, and it has no such one thing`);
  model.heads.push(v);
  return undefined;
}
// What a row says it is: the one it stands for, and the list narrowed to it.
const asSpec = (f) => ({ ...(f.type === 'choice' || f.type === 'tags' && f.options.length ? { type: 'choice', options: f.options } : f.type === 'refs' || f.type === 'ref' ? { type: 'ref', of: f.of } : { type: f.type === 'tags' ? 'string' : f.type === 'dates' ? 'date' : TYPES[f.type] === 'words' ? 'string' : f.type }), ...(f.currency ? { currency: f.currency } : {}), ...(f.places !== null && f.places !== undefined ? { places: f.places } : {}), ...(f.short ? { short: true } : {}), ...(f.as ? { as: f.as, ...(f.orElse ? { orElse: f.orElse } : {}) } : {}), locked: true });
const KEPT = new Set(['duration', 'percent', 'money', 'color', 'date', 'time', 'datetime', 'month', 'ref']);
function rowDecl(model, v, spec) {
  const fields = new Map([[v.each.name, spec]]);
  // data-marble-let="n: count(events); today: day = today": what a row is worked out to be.
  const row = v.row || viewRow(v.el);
  const own = lets(row), at = own.length ? eachChain(model, v.each, v.by || v.set?.f, v.coll, chainAt(model, v.rec, v.el)) : null;
  for (const [name, calc] of own) if (!fields.has(name)) {
    // A sum of lengths is a length, and somebody's colour a colour.
    let t = null; try { const ast = parseExpr(calc); t = typeOf(ast, { ...at, model, sc: v.coll?.scope || null, seen: new Set() }); at.fields.set(name, { name, ast }); } catch { /* the check says so */ }
    fields.set(name, { ...(t && KEPT.has(t.type) ? { ...asSpec(t), locked: undefined } : { type: 'number' }), calc });
  }
  if (v.by) {
    const name = v.each.list.split('.').pop(), mine = SETS.has(v.by.type) ? `has(${v.by.name}, parent.${v.each.name})` : `${v.by.name} = parent.${v.each.name}`;
    if (name !== v.each.name) fields.set(name, { type: 'these', these: { name: v.each.list, where: v.each.where ? `(${v.each.where}) and ${mine}` : mine } });
  }
  return formatDecl({ kind: `each-${v.each.name}`, fields });
}
export const LET = 'data-marble-let';
export const lets = (row) => splitTop(row?.getAttribute(LET) || '', ';').map((x) => { const i = x.indexOf(':'); return i > 0 ? [x.slice(0, i).trim(), x.slice(i + 1).trim()] : null; }).filter(Boolean);
const rawValue = (model, r, f) => { if (!f.ast) return r.values[f.name] ?? null; try { const w = calc(model, f.ast, r); return w === null || w === undefined || w === false || w === '' ? null : w === true ? '' : typeof w === 'number' ? String(Math.round(w * 1e9) / 1e9) : String(w); } catch { return null; } };
// The rows there are to be now: what each stands for, as it is kept, and what it says it is.
const MOST_ROWS = 800;
export function eachNow(model, v) {
  if (v.ends) {
    const s = scopeFor(model, v.rec, null, v.el), [a, b, c] = v.ends.map((x) => { try { return x ? evaluate(x, s) : null; } catch { return null; } });
    const day = (x) => x && typeof x === 'object' && 'day' in x, mins = (x) => (typeof x === 'string' && /^\d\d:\d\d$/.test(x) ? +x.slice(0, 2) * 60 + +x.slice(3) : null), out = [];
    const walk = (from, to, by, say) => { if (by > 0) for (let n = from; n <= to + 1e-9 && out.length < MOST_ROWS; n = Math.round((n + by) * 1e9) / 1e9) out.push(say(n)); };
    // 0:00 to 3:00 step 0:10 goes along a length, and 00:00 to 03:00 through the night.
    const long = (x) => (typeof x === 'string' && /^(?:\d+:)?\d+:\d\d$/.test(x) ? readSpan(x) : x === null || x === '' || isNaN(+x) ? null : +x), spans = long(a) !== null && long(b) !== null && (v.long || (mins(a) === null) !== (mins(b) === null));
    if (day(a) && day(b)) walk(a.day, b.day, c === null ? 1 : +c, (n) => new Date(n * 864e5).toISOString().slice(0, 10));
    else if (spans) walk(long(a), long(b), c === null ? 60 : long(c), (n) => saySpan(n));
    else if (mins(a) !== null && mins(b) !== null) walk(mins(a), mins(b), c === null ? 60 : mins(c) ?? +c, (n) => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`);
    else if (a !== null && a !== '' && b !== null && b !== '' && !isNaN(+a) && !isNaN(+b)) walk(+a, +b, c === null ? 1 : +c, String);
    const type = day(a) ? 'date' : spans ? 'duration' : mins(a) !== null ? 'time' : 'number', down = v.each.order[0]?.[0] === v.each.name && v.each.order[0][1];
    if (down) out.reverse();
    return { rows: v.each.keep ? out.slice(0, v.each.keep) : out, decl: rowDecl(model, v, { type, locked: true, ...(type === 'number' || spans ? out.length > 1 ? { min: spans ? long(a) : Math.min(...out.map(Number)), max: spans ? long(b) : Math.max(+b, ...out.map(Number)) } : {} : out.length ? { min: [...out].sort()[0], max: type === 'time' ? `${pad(Math.floor(mins(b) / 60))}:${pad(mins(b) % 60)}` : [...out].sort().at(-1) } : {}) }) };
  }
  const decl = rowDecl(model, v, asSpec(v.set ? v.set.f : v.by));
  if (v.set) { const all = String(rawValue(model, v.set.rec, v.set.f) ?? '').split(/\s+/).filter(Boolean); return { rows: v.each.keep ? all.slice(0, v.each.keep) : all, decl }; }
  const of = new Map(), f = v.by, first = (k) => of.get(k)?.[0];
  if (f.type === 'choice') for (const o of f.options) of.set(o.value, []);
  for (const r of seenIn(model, v)) { const raw = rawValue(model, r, f); for (const k of SETS.has(f.type) ? new Set(String(raw ?? '').split(/\s+/).filter(Boolean)) : [raw]) { if (!of.has(k)) of.set(k, []); of.get(k).push(r); } }
  let keys = [...of.keys()];
  const own = (k) => (k === null ? null : SETS.has(f.type) ? String(k).toLowerCase() : f.type === 'choice' ? f.options.findIndex((o) => o.value === k) : first(k) ? sortKey(model, v.coll, first(k), f.name) : k);
  const last = v.each.list.split('.').pop();
  const asked = (k, key) => {
    if (key === v.each.name) return own(k);
    const ec = new Map(), items = of.get(k).map((r) => { if (!ec.has(r.coll)) ec.set(r.coll, exprCollection(r.coll, model)); return ec.get(r.coll).byRec.get(r); }), one = [...ec.values()][0];
    const up = scopeFor(model, v.rec, null, v.el), s = { rec: { a: { [v.each.name]: k }, t: {}, types: { [v.each.name]: f.type }, sub: { [last]: { items, fields: one?.fields || [], calcs: one?.calcs || null } } }, parent: up, page: up.page, calcs: null };
    try { const x = evaluate(keyAst(key), s); return x && typeof x === 'object' ? x.iso ?? null : x; } catch { return null; }
  };
  const by = [...v.each.order.map(([k, down]) => [k, down]), ...(v.each.order.some(([k]) => k === v.each.name) ? [] : [[v.each.name, false]])];
  const at = new Map(keys.map((k) => [k, by.map(([key]) => asked(k, key))]));
  keys = keys.map((k, i) => [k, i]).sort(([a, i], [b, j]) => { const x = at.get(a), y = at.get(b); for (let n = 0; n < by.length; n++) { if (x[n] === y[n]) continue; if (x[n] === null || x[n] === undefined) return 1; if (y[n] === null || y[n] === undefined) return -1; const c = byKey(x[n], y[n]); if (c) return by[n][1] ? -c : c; } return i - j; }).map(([k]) => k);
  return { rows: v.each.keep ? keys.slice(0, v.each.keep) : keys, decl };
}
// Where the headings of a list go: before the first of each run that shares one.
export function headsNow(model, v) {
  const rows = v.kept ? null : kids(v.el).filter((c) => c.hasAttribute(ROW));
  const all = v.kept ? v.coll.records.filter((r) => ownerContainer(r.el) === v.el).map((r) => ({ el: r.el, r })) : rows.map((el) => ({ el, r: recordOf(model, el) })).filter((x) => x.r), out = v.kept ? leftOut(model) : new Set(), at = [];
  let was;
  for (const { el, r } of all) { if (out.has(el)) continue; const k = rawValue(model, r, v.by); if (at.length && k === was) continue; was = k; at.push({ value: k, before: el }); }
  return { at, decl: rowDecl(model, v, asSpec(v.by)) };
}
// A line through the items of a list, in a drawing:
//   <polyline data-marble-points="prices where on > since by on: place * 8, 100 - close">
// For each item, in order, where it is across and down; a third number is the
// floor an area stands on.
export const POINTS = 'data-marble-points';
function readPoints(model, el, issues) {
  const text = el.getAttribute(POINTS), i = text.indexOf(':'), rec = ownerHolderEl(el) ? recordAt(model, ownerHolderEl(el)) : null;
  const say = (msg) => issues.push({ level: 'error', code: 'points', msg: `${POINTS}="${text}" ${msg}`, el });
  const through = i > 0 && /^[a-z][\w-]*(?:\.[a-z][\w-]*)+$/.test(text.slice(0, i).trim()), place = through ? { name: text.slice(0, i).trim(), where: null } : i > 0 ? parsePlace(text.slice(0, i)) : null, at = i > 0 ? splitTop(text.slice(i + 1), ',').map((x) => x.trim()) : [];
  if (!place || at.length < 2 || at.length > 3) { say('should say a list and where each item goes: prices by on: place * 8, 100 - close'); return; }
  const view = { el, rec, text, place, coll: null, ref: null, where: null };
  const was = model.views;
  model.views = []; readView(model, el, rec, place, text, issues); Object.assign(view, model.views[0]); model.views = was;
  if (!view.coll) { say(`names "${place.name}", and there is no such list here`); return; }
  try { view.at = at.map((x) => parseExpr(x)); } catch (e) { say(`does not read: ${e.message}`); return; }
  model.points.push(view);
}
// Where they all are, as the drawing is told it.
export function pointsOf(model, v) {
  const on = [], shown = seenIn(model, v), all_ = exprCollection(v.coll, model), line = shown.map((r) => all_.byRec.get(r));
  for (const [i, r] of shown.entries()) {
    const s = scopeFrom(model, r, v.rec, v.el);
    // What is before one is what the line came from.
    if (s.rec && line[i]) s.rec = { ...s.rec, near: (which) => ({ ...all_, items: which === 'before' ? line.slice(0, i) : line.slice(i + 1) }) };
    const xy = v.at.map((a) => { try { const n = evaluate(a, s); return n === null || n === undefined || n === '' || isNaN(+n) ? null : Math.round(+n * 100) / 100; } catch { return null; } });
    if (xy[0] !== null && xy[1] !== null) on.push(xy);
  }
  const ends = v.at.length > 2 && on.length ? [[on[on.length - 1][0], on[on.length - 1][2]], [on[0][0], on[0][2]]] : [], all = [...on, ...ends];
  return v.el.localName === 'path' ? all.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('') + (ends.length ? 'Z' : '') : all.map(([x, y]) => `${x},${y}`).join(' ');
}
// The part that holds a value of this name, seen from an element: the one it is
// in, then those around it. A row of a view asks its item first, then around the view.
export const hasField = (r, name) => { const f = r.coll.schema.fields.get(name); return !!f && isOf(r, f); };
export function holding(model, el, name, has = (r) => hasField(r, name)) {
  for (const r of holdersFrom(model, el)) if (has(r)) return r;
  return null;
}
function* holdersFrom(model, el) {
  for (let at = el; at;) {
    for (let r = recordOf(model, at); r; r = around(model, r)) yield r;
    const row = rowOf(at);
    at = row?.parentElement || null;
  }
}
// The names around a record as an element inside it sees them.
function chainAt(model, rec, el) {
  const chain = rec ? chainOf(model, rec.coll) : null, row = el && rowOf(el), from = row && recordOf(model, row.parentElement);
  if (!from) return chain;
  const tail = chainAt(model, from, row.parentElement);
  const said = !String(rec?.kind || '').startsWith('each-') && letsOf(row), own = said && { fields: new Map(said.map(([n, ast]) => [n, { ...normField(n, { type: 'number', calc: '0' }, [], ''), ast }])), up: null };
  if (!chain) return own ? { ...own, up: tail } : tail;
  const join = (c) => (c ? { ...c, up: join(c.up) } : tail);
  return own ? { ...own, up: join(chain) } : join(chain);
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

function seedOfKind(model, kind) {
  if (!model.seeds) { model.seeds = new Map(); const go = (at) => { for (const t of at.querySelectorAll('template')) { const c = t.content || t; for (const f of kids(c)) if (has(f, PART) && !model.seeds.has(kindOf(f))) model.seeds.set(kindOf(f), f); if (t.content) go(c); } }; go(model.root); }
  return model.seeds.get(kind) || null;
}
// A list of parts: every item declares itself, and in one list they agree.
function makeList(model, coll, containers, fieldSpec, schemaEls, issues, sc) {
  coll.v2 = true;
  const els = [];
  for (const c of containers) {
    for (const r of recordsIn(c)) if (ownerContainer(r) === c) els.push(r);
    if (!coll.seed) coll.seed = seedIn(c);
  }
  // A list in an item of its own kind (a reply's replies) is written once: its new
  // items are made as the kind's are anywhere else on the page.
  if (!coll.seed && !fieldSpec?.kinds && fieldSpec?.list) coll.seed = seedOfKind(model, fieldSpec.list);
  const all = (coll.seed ? [coll.seed] : []).concat(els);
  if (fieldSpec?.kinds) {
    coll.kinds = fieldSpec.kinds; coll.kind = fieldSpec.list; coll.seeds = new Map();
    for (const c of containers) for (const e of seedsIn(c)) { if (!coll.seeds.has(kindOf(e))) coll.seeds.set(kindOf(e), e); }
    const decls = new Map();
    for (const e of [...coll.seeds.values(), ...els]) {
      const k = kindOf(e), d = declOn(e);
      if (!coll.kinds.includes(k)) issues.push({ level: 'error', code: 'kind-differs', msg: `"${coll.name}" is a list of ${coll.kinds.join(', ')}, and this item is a ${k}`, el: e });
      else if (d && !decls.has(k)) decls.set(k, d);
      else if (d && !sameKind(d, decls.get(k))) issues.push({ level: 'error', code: 'kind-differs', msg: `two items of "${coll.name}" declare "${k}" differently; the declaration of a kind is the same on every item of a list`, el: e });
    }
    for (const k of coll.kinds) if (!decls.has(k) && model.decls.has(k)) decls.set(k, model.decls.get(k));
    coll.schema = together([...decls].map(([k, d]) => [k, schemaFromDecl(model, d)]), issues, `the list "${coll.name}"`);
    coll.decl = null; coll.decls = decls;
  } else {
  coll.kind = fieldSpec?.list || (all[0] ? kindOf(all[0]) : null);
  const teller = all.find((e) => kindOf(e) === coll.kind && declOn(e));
  const decl = (teller && declOn(teller)) || model.decls.get(coll.kind) || null;
  coll.schema = decl ? schemaFromDecl(model, decl) : inferSchema(coll, els);
  coll.decl = decl;
  for (const e of all) {
    if (kindOf(e) !== coll.kind) issues.push({ level: 'error', code: 'kind-differs', msg: `"${coll.name}" is a list of ${coll.kind}, and this item is a ${kindOf(e)}${e.localName === 'li' && [...(model.decls.get(coll.kind)?.fields.values() || [])].some((f) => f.type === 'records' && (f.kinds || [f.list]).includes(kindOf(e))) ? `. If it belongs to the ${coll.kind} above it, put those in an <ol> or <ul> inside that one: HTML ends an <li> where the next begins` : ''}`, el: e });
    else if (declOn(e) && decl && !sameKind(declOn(e), decl)) issues.push({ level: 'error', code: 'kind-differs', msg: `two items of "${coll.name}" declare "${coll.kind}" differently; the declaration of a kind is the same on every item of a list`, el: e });
  }
  }
  for (const f of coll.schema.fields.values()) if (!f.scope) f.scope = sc;
  coll.where = containers.map((c) => {
    const w = parsePlace(c.getAttribute(FIELD)).where, at = ownerHolderEl(c);
    if (!w) return null;
    try { const ast = parseExpr(w); return { src: w, ast: at && ownerOf(c) !== at ? settledBy(at, ast, coll.schema.fields) : ast }; } catch (e) { issues.push({ level: 'error', code: 'where', msg: `the where "${w}" of "${coll.name}" does not read: ${e.message}`, el: c }); return null; }
  });
  // The order items are shown in is said where they stand, or with the list.
  coll.order = containers.map((c) => { const p = parsePlace(c.getAttribute(FIELD)), by = p.order || fieldSpec?.order || [], keep = p.keep || fieldSpec?.keep || null; return by.length || keep ? { by, keep } : null; });
  for (const el of els) coll.records.push(readRecord(model, coll, el, schemaEls, issues));
  return coll;
}

// What nobody has given a value yet stands at the one it starts from: a choice at
// its first option, anything at its default.
const SET_BY = /^(?:today|now|me|none)$/;
const startsAt = (f) => (f.calc || f.startsBy ? null : f.type !== 'choice' ? (f.default !== null && TYPES[f.type] === 'scalar' && f.type !== 'toggle' && !SET_BY.test(f.default) ? String(f.default) : null) : f.none || !f.options.length ? null : f.options.find((o) => o.value === f.default)?.value ?? f.options[0].value);
function readRecord(model, coll, el, schemaEls, issues) {
  const rec = {
    el, coll,
    id: el.getAttribute('data-marble-id') || null,
    key: el.getAttribute(coll.spelling === 'dpml' ? 'key' : 'data-marble-key') || null,
    parent: coll.parentRec,
    kind: coll.v2 ? kindOf(el) : null,
    values: {}, words: {}, sub: {},
  };
  for (const f of coll.schema.fields.values()) {
    if (!isOf(rec, f)) continue;
    const kind = TYPES[f.type];
    if (kind === 'scalar') {
      const a = attrFor(coll, f.name);
      rec.values[f.name] = el.hasAttribute(a) ? el.getAttribute(a) : coll.v2 ? startsAt(fieldFor(rec, f)) : null;
      if (f.runs && el.hasAttribute(`${a}-since`)) model.running.push([rec, f]);
    } else if (kind === 'words' || kind === 'media') {
      const w = wordEl(coll, el, f.name);
      rec.words[f.name] = w;
      // Words with no place to be read are kept on the item, as any other value is.
      if (kind === 'words') rec.values[f.name] = w ? (f.type === 'long-text' ? richOf(w) : w.textContent) : coll.v2 ? el.getAttribute(attrFor(coll, f.name)) : null;
      else rec.values[f.name] = w ? (w.getAttribute('src') || w.getAttribute('href') || null) : null;
    }
  }
  for (const g of coll.schema.fields.values()) { const f = isOf(rec, g) ? fieldFor(rec, g) : null; if (f?.startsBy && rec.values[f.name] === null) { if (f.startsBy.includes('.')) (model.starts ||= []).push([rec, f]); else rec.values[f.name] = rec.values[f.startsBy] ?? null; } }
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
  for (const f of coll.schema.fields.values()) if (f.type === 'records' && isOf(rec, f) && !rec.sub[f.name]) rec.sub[f.name] = emptyList(coll, f, rec);
  return rec;
}

// The containers each record holds, and the places each one names a value, found
// in one pass over the page rather than a search inside every record.
// A list belongs to the part that declares it: the one it is in, or one around that.
const ownerOf = (c) => { if (!isListEl(c)) return ownerRecordEl(c); const near = ownerHolderEl(c), name = listName(c); for (let n = near; n; n = ownerHolderEl(n)) if (declOn(n)?.fields.get(name)?.type === 'records') return n; return near; };
// A place that sits in another part than the one its list belongs to is that part's:
// what its "where" says of it (parent.key) is settled before any item is asked.
function settledBy(place, ast, mine) {
  const decl = declOn(place), give = (path) => {
    const p = path.split('.'), told = p[0] === 'parent' || p[0] === kindOf(place); if (told) p.shift();
    if (p.length > 1) return p[0] === 'parent' || !told ? null : { k: 'name', v: `parent.${p.join('.')}` };
    if (!told && (mine.has(p[0]) || !decl?.fields.has(p[0]))) return null;
    if (p[0] === 'key') return { k: 'str', v: place.getAttribute('data-marble-key') || place.getAttribute(ID) || '' };
    const f = decl?.fields.get(p[0]);
    if (!f) return { k: 'name', v: `parent.${p[0]}` };
    if (f.calc || f.type === 'records') return null;
    const v = WORD_TYPES.has(f.type) ? qsa(place, `[${FIELD}="${p[0]}"]`).find((w) => ownerHolderEl(w) === place)?.textContent ?? null : place.getAttribute(`data-${p[0]}`);
    return f.type === 'toggle' ? { k: 'bool', v: v !== null } : v === null ? { k: 'name', v: 'none' } : NUMERIC.has(f.type) && v !== '' && !isNaN(+v) ? { k: 'num', v: +v } : { k: 'str', v };
  };
  const walk = (n) => { if (!n || typeof n !== 'object') return n; if (n.k === 'name') return give(n.v) || n; const o = { ...n }; for (const k of ['l', 'r', 'e']) if (n[k]) o[k] = walk(n[k]); if (n.args) o.args = n.args.map(walk); return o; };
  return walk(ast);
}
const WORD_TYPES = new Set(['text', 'long-text', 'code']);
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
    return places.find((w) => w.getAttribute(FIELD) === name && !(coll.v2 && (isReaderEl(w) || has(w, PART) || rowOf(w)))) || null;
  }
  for (const w of qsa(recEl, wordSelector(coll, name))) if (ownerHolderEl(w) === recEl && !(coll.v2 && (isReaderEl(w) || has(w, PART) || rowOf(w)))) return w;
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
    case 'datetime': return (f.raw?.seconds ? /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/ : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).test(v) ? null : `a date and time written YYYY-MM-DDTHH:MM (not "${v}")`;
    case 'duration': return /^-?(?:(?:\d+:)?\d+:\d{2}|\d+)(\.\d+)?$/.test(v) ? null : `a length of time written 3:42, 1:02:03 or 222 (seconds) (not "${v}")`;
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
      const s = v instanceof Date ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}T${pad(v.getHours())}:${pad(v.getMinutes())}:${pad(v.getSeconds())}` : String(v).trim();
      const m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2})(:\d{2})?/);
      v = m ? `${m[1]}T${pad(m[2])}:${m[3]}${f.raw?.seconds ? m[4] || '' : ''}` : s;
      break;
    }
    case 'duration': { const n = readSpan(v); if (n !== null) v = saySpan(n); break; }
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

// Short (12.4K) and so many decimals, where the declaration asks.
const written = (f, n) => (f.short && Math.abs(n) >= 1000 ? { notation: 'compact', maximumFractionDigits: f.places ?? 1, minimumFractionDigits: 0 } : f.places !== null && f.places !== undefined ? { minimumFractionDigits: f.places, maximumFractionDigits: f.places } : null);
const signed = (f) => (f.signed ? { signDisplay: 'exceptZero' } : {});
// 4 h 29 min, where 4:29:00 reads as a clock.
const spoken = (n) => { const t = Math.round(Math.abs(n) / 60), h = Math.floor(t / 60), m = t % 60; return `${n < 0 ? '-' : ''}${Math.abs(n) < 60 && n ? `${Math.round(Math.abs(n))} s` : [h ? `${h} h` : '', m || !h ? `${m} min` : ''].filter(Boolean).join(' ')}`; };
// How a value is drawn for reading. The file never holds this form.
// Written as its sample is, or null where nothing says how. Nothing at all, and
// none of something, is what "or" says it is.
function asTold(f, raw) {
  if (!f?.as) return null;
  const empty = raw === null || raw === undefined || raw === '' || (f.orElse !== null && NUMERIC.has(f.type) && +raw === 0);
  if (f.type !== 'toggle' && empty && f.orElse !== null && f.orElse !== undefined) return f.orElse;
  return sayAs(f.type, f.as, raw, nowIso(), f.type === 'duration' && !empty ? readSpan(raw) : null);
}
export const tellsTime = (f) => !!f?.as && (f.type === 'date' || f.type === 'datetime') && near(f.as);
export function display(f, raw, model = null) {
  const told = asTold(f, raw);
  if (told !== null) return told;
  if (f?.noneSays && (raw === null || raw === undefined || raw === '')) return f.noneSays;
  if (raw === null || raw === undefined || raw === '') return f && f.type === 'toggle' && raw === '' ? 'Yes' : f?.orElse ?? '';
  const v = String(raw);
  switch (f?.type) {
    case 'date': { const [y, m, d] = v.split('-').map(Number); const now = new Date(); return `${MONTHS[m - 1]} ${d}${y !== now.getFullYear() ? `, ${y}` : ''}`; }
    case 'datetime': { const [date, time] = v.split('T'); return `${display({ type: 'date' }, date)}, ${String(time).slice(0, 5)}`; }
    case 'month': { const [y, m] = v.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; }
    case 'duration': { const n = readSpan(v); return n === null ? v : f.short ? spoken(n) : saySpan(n, f.places ?? null); }
    case 'money': {
      const n = +v; const cur = f.currency || 'USD';
      if (f.short || f.places !== null && f.places !== undefined) try { return numberFormat({ style: 'currency', currency: cur, ...written(f, n), ...signed(f) }).format(n); } catch { /* as below */ }
      try { return numberFormat({ style: 'currency', currency: cur, minimumFractionDigits: Number.isInteger(n) ? 0 : 2, ...signed(f) }).format(n); } catch { return `${n} ${cur}`; }
    }
    case 'number': case 'range': return numberFormat({ ...(written(f, +v) || { maximumFractionDigits: 2 }), ...signed(f) }).format(+v);
    case 'percent': return `${numberFormat({ ...(written(f, +v) || { maximumFractionDigits: 1 }), ...signed(f) }).format(+v)}%`;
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
  if (fs.has('name') && TYPES[fs.get('name').type] === 'words') return 'name';
  if (fs.has('title')) return 'title';
  if (fs.has('name')) return 'name';
  for (const f of fs.values()) if (TYPES[f.type] === 'words') return f.name;
  return null;
}
export const titleOf = (rec) => { const t = titleField(rec.coll); return t ? plainText(rec.coll.schema.fields.get(t), rec.values[t]) : rec.key || rec.id || ''; };
const plainText = (f, v) => (f?.type === 'rich' ? String(v ?? '').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&') : String(v ?? '')).trim();

// ------------------------------------------------------------------ expressions
// The model as the expression engine reads it (records { a, t, sub, types }).
function fieldsArray(coll) {
  return [...coll.schema.fields.values()].map((f) => ({ name: f.name, type: f.type, a: { calc: f.calc, of: f.of ? '#' + f.of : null }, ...(f.options.length ? { options: f.options } : {}) }));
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
  const refOf = Object.fromEntries(fields.filter((f) => f.type === 'ref' || f.type === 'refs').map((f) => [f.name, (f.a.of || '').replace(/^#/, '')]));
  const calcs = {};
  // What one kind works out is nothing on an item of another.
  for (const f of coll.schema.fields.values()) if (f.byKind) calcs[f.name] = (s) => { const ast = f.byKind.get(s.rec.kind); if (ast) return evaluate(ast, s); const v = s.rec.a?.[f.name]; return v === undefined ? null : NUMERIC.has(f.type) ? +v : v; }; else if (f.ast && f.only) calcs[f.name] = (s) => (s.rec.kind && !f.only.has(s.rec.kind) ? null : evaluate(f.ast, s)); else if (f.ast) calcs[f.name] = (s) => evaluate(f.ast, s);
  for (const f of coll.schema.fields.values()) if (f.type === 'these') calcs[f.name] = (s) => {
    // sent: issues where state = sent. Asked about itself, it is the word and not the list.
    const busy = (model.asking ||= new Set()), me = `${s.rec?.id ?? ''}|${s.rec?.isa ?? ''}|${f.name}`;
    if (busy.has(me)) return f.name;
    busy.add(me);
    try { return some(s, f); } finally { busy.delete(me); }
  };
  const some = (s, f) => {
    const own = f.these.name.split('.')[0] === f.name, got = those(s, f.these.name, f.these.ast, own ? s.up || s.parent || { rec: null, page: s.page } : s);
    if (f.order || f.keep) {
      const by = new Map(got.items.map((x) => [x.__rec, x])), first = got.items[0]?.__rec;
      let recs = first ? inOrder(model, first.coll, [...by.keys()], f.order || [], s.rec.__rec) : [];
      if (f.keep) recs = recs.slice(0, f.keep);
      got.items = recs.map((r) => by.get(r));
    }
    return { collection: got, path: [] };
  };
  for (const f of coll.schema.fields.values()) if (f.type === 'referrers') calcs[f.name] = (s) => referrersOf(model, f, s.rec);
  const items = coll.records.map((r) => exprRecord(r, model, overrides, types, refOf));
  if (overrides?.add && overrides.add.coll === coll) items.push(exprRecord(overrides.add.rec, model, null, types, refOf));
  let kept = overrides?.remove ? items.filter((x) => x.__rec !== overrides.remove) : items;
  // A list that says its own order is in that order for whoever asks (the last
  // weighing is the newest), also where one place shows it the other way round.
  const own = ownOrder(coll);
  if (own && kept.length > 1) { const by = new Map(kept.map((x) => [x.__rec, x])); kept = inOrder(model, coll, [...by.keys()], own).map((r) => by.get(r)); }
  const out = { fields, calcs, items: kept, byRec: new Map(kept.map((x) => [x.__rec, x])) };
  // What is above and below each one, where it is shown.
  if (coll.v2 && !coll.single) { let lines = null; const near = (me, which) => { lines ||= linesOf(model, coll, out); const at = lines.get(me.__rec), line = at?.line || []; if (which === 'others') return { ...out, items: kept.filter((x) => x !== me) }; return { ...out, items: !at ? (which === 'before' ? kept.filter((x) => x !== me) : []) : which === 'before' ? line.slice(0, at.i) : line.slice(at.i + 1) }; }; for (const x of kept) x.near = (which) => near(x, which); }
  return out;
}
const ownOrder = (coll) => { const o = coll.v2 && !coll.single ? coll.parentRec?.coll.schema.fields.get(coll.field)?.order : null; return o?.length && o.every(([k]) => { const f = coll.schema.fields.get(k); return f && !f.ast && !f.byKind; }) ? o : null; };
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
  return { __rec: r, id: r.id, key: r.key, kind: r.kind, isa: r.coll.v2 ? r.kind || r.coll.kind || null : null, a, t, sub, types, refOf };
}
// Each list as it stands, place by place: a running total counts down the one it is in.
function linesOf(model, coll, ec) {
  const by = new Map(), at = new Map();
  for (const x of ec.items) { const c = ownerContainer(x.__rec.el) || null; if (!by.has(c)) by.set(c, []); by.get(c).push(x); }
  for (const [c, xs] of by) {
    const own = ownOrder(coll), o = own ? { by: own } : c && coll.order?.[coll.containers.indexOf(c)];
    // An order that is itself worked out from a place has no place to start from.
    const plain = o?.by.length && !o.by.some(([k]) => /\b(?:before|after)\b/.test(coll.schema.fields.get(k)?.calc || ''));
    const line = plain ? inOrder(model, coll, xs.map((x) => x.__rec), o.by, null, c).map((r) => ec.byRec.get(r)) : xs;
    line.forEach((x, i) => at.set(x.__rec, { line, i }));
  }
  return at;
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
    if (id === '@me') return { value: meAt(model, rec?.el || from) };
    if (id?.of && id.me) return { value: meIn({ ...model, me: meAt(model, rec?.el || from) }, id.me) };
    if (cache.has(id)) return cache.get(id);
    const coll = named(model, sc, id);
    const v = coll ? exprCollection(coll, model, overrides) : null;
    cache.set(id, v);
    return v;
  };
  // An item where it stands, for a name that reaches it from somewhere else.
  const homes = overrides ? new Map() : (model.homes ||= new Map());
  page.at = (x) => { const r = x?.__rec; if (!r?.coll || !r.el) return null; if (!homes.has(r)) homes.set(r, scopeFor(model, r, overrides)); return homes.get(r); };
  const build = (r) => {
    if (!r) return { rec: null, parent: null, page, calcs: null };
    const ec = exprCollection(r.coll, model, overrides);
    const er = ec.byRec.get(r) || exprRecord(r, model, overrides, {}, {});
    const up = around(model, r);
    return { rec: er, parent: up ? build(up) : null, page, calcs: ec.calcs };
  };
  const at = build(rec), row = from && rec ? rowOf(from) : null;
  // In a view's row, the names around the view come after those around the item.
  const asker = row && recordOf(model, row.parentElement);
  if (asker) { let end = at; while (end.parent) end = end.parent; end.parent = scopeFor(model, asker, overrides, row.parentElement); }
  // What the row says it works out for itself (data-marble-let).
  const said = row && !has(row, EACH) && !String(rec.kind || '').startsWith('each-') ? letsOf(row) : null;
  return said ? { ...at, calcs: { ...at.calcs, ...Object.fromEntries(said.map(([n, ast]) => [n, asSaid(ast, () => evaluate(ast, { ...at, calcs: { ...at.calcs, ...Object.fromEntries(said.filter(([m]) => m !== n).map(([m, a]) => [m, asSaid(a, (s) => evaluate(a, s))])) } }))])) } } : at;
}
const asSaid = (ast, fn) => Object.assign(fn, { said: ast });
const letAsts = new WeakMap();
export function letsOf(row) {
  const text = row.getAttribute(LET); if (!text) return null;
  let a = letAsts.get(row);
  if (!a || a.text !== text) letAsts.set(row, a = { text, all: lets(row).map(([n, calc]) => { try { return [n, parseExpr(calc)]; } catch { return null; } }).filter(Boolean) });
  return a.all.length ? a.all : null;
}
// Its own names, then those of whoever asks, then what is around it.
function askedBy(own, from) { const join = (s) => (s ? { ...s, parent: join(s.parent) } : own.parent); return { ...own, parent: join(from) }; }
// An item asked about from somewhere else: its own names, then the asker's.
export function scopeFrom(model, rec, asker, el) {
  return asker ? askedBy(scopeFor(model, rec), scopeFor(model, asker, null, el)) : scopeFor(model, rec);
}

// ------------------------------------------------------------------ order
// Items in the order a list is kept in. What is empty comes last either way, and
// two that are level stay as they were.
// Yes is more than no, so "down", most first, puts what is on at the top.
const RANK = { toggle: (v) => (v === null || v === false ? 0 : 1) };
// by term, by round: in the order the terms and the rounds have, which is the order of
// their own list, as a choice goes in the order its words are written. by who.name is by name.
function standsAt(model, coll, f, v) {
  const to = named(model, f.scope || coll.scope, f.of);
  if (!to) return null;
  if (!model.worked) model.worked = new Map();
  if (!model.worked.has('stand')) model.worked.set('stand', new Map());
  const all = model.worked.get('stand'), own = to.order?.find((o) => o?.by.length)?.by;
  if (!all.has(to)) { all.set(to, null); all.set(to, new Map((own ? inOrder(model, to, to.records, own) : to.records).flatMap((r, i) => [[r.id, i], ...(r.key ? [[r.key, i]] : [])]))); }
  return all.get(to)?.get(v) ?? null;
}
function sortKey(model, coll, rec, key, asker, el) {
  let name = key, f = coll.schema.fields.get(key);
  // by sort, where sort is a choice on the page: the value it names.
  if (!f) { const at = el ? holding(model, el, key) : null, v = at?.values[key]; if (v && coll.schema.fields.has(v)) { name = v; f = coll.schema.fields.get(v); } }
  let v;
  if (f && !f.ast && TYPES[f.type] !== 'records') v = rec.values[name];
  else { try { v = evaluate(f?.ast || keyAst(f ? `count(${name})` : key), f?.ast ? scopeFor(model, rec) : scopeFrom(model, rec, asker, el)); } catch { v = null; } if (v && typeof v === 'object') v = 'iso' in v ? v.iso : 'collection' in v ? (v.collection.items || []).length : null; }
  if (f?.type === 'toggle' || typeof v === 'boolean') return RANK.toggle(v);
  if (v === null || v === undefined || v === '') return null;
  if (f?.type === 'choice') { const i = f.options.findIndex((o) => o.value === v); return i < 0 ? null : i; }
  if (f?.type === 'ref') return standsAt(model, coll, f, v) ?? String(display({ ...f }, v, model)).toLowerCase();
  if (typeof v === 'number') return v;
  if (f && NUMERIC.has(f.type)) return isNaN(+v) ? null : +v;
  return f && TYPES[f.type] === 'words' ? String(v).replace(/<[^>]*>/g, '').trim().toLowerCase() || null : String(v).toLowerCase();
}
const keyAsts = new Map();
const keyAst = (k) => { if (!keyAsts.has(k)) keyAsts.set(k, parseExpr(k)); return keyAsts.get(k); };
const byKey = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'en', { numeric: true }));
// data-marble-place on a list, or on a place that shows one, is where its items stand there.
export const placedList = (model, el) => { const c = model.views.find((v) => v.el === el && !v.ref)?.coll || (isContainer(el) ? collectionOf(model, el) : null), k = c && el.getAttribute('data-marble-place').match(/^\s*([a-z][\w-]*)=/)?.[1]; return k && c.schema.fields.has(k) ? c : null; };
export function inOrder(model, coll, recs, by, asker = null, el = null) {
  // Two that are equal stay as they stand.
  if (!by?.length || recs.length < 2) return recs;
  // by sort down when newest-first: a value of the page says which way.
  const way = by.map(([, down, when]) => { if (!when) return down; const n = when.replace(/^not /, ''), at = el ? holding(model, el, n) : null; let on = at ? at.values[n] !== null && at.values[n] !== undefined : false; const f = at?.coll.schema.fields.get(n); if (f?.ast) try { on = truthy(calc(model, f.ast, at)); } catch { on = false; } return (/^not /.test(when) ? !on : on) ? down : !down; });
  const keyed = recs.map((r, i) => ({ r, i, k: by.map(([key]) => sortKey(model, coll, r, key, asker, el)) }));
  keyed.sort((a, b) => { for (let j = 0; j < by.length; j++) { const x = a.k[j], y = b.k[j]; if (x === y) continue; if (x === null) return 1; if (y === null) return -1; const c = byKey(x, y); if (c) return way[j] ? -c : c; } return a.i - b.i; });
  return keyed.map((x) => x.r);
}
// The items a view shows now.
export function seenIn(model, view, among = view.coll?.records) {
  const { coll, ref, rec, el, where, order } = view;
  if (!coll) return [];
  let recs = view.these ? theseNow(model, view.these.rec, view.these.f) : among;
  if (ref) { const keys = String(rawValue(model, ref.rec, ref.f) ?? '').split(/\s+/).filter(Boolean); recs = keys.map((k) => coll.records.find((r) => r.key === k || r.id === k)).filter(Boolean); }
  if (where) recs = recs.filter((r) => { try { return truthy(evaluate(where.ast, scopeFrom(model, r, rec, el))); } catch { return false; } });
  recs = inOrder(model, coll, recs, order.by, rec, el);
  return order.keep ? recs.slice(0, order.keep) : recs;
}
// Is where an item stands in its list worked out? Then nobody moves it by hand.
export const ordered = (coll, rec) => { const i = coll.containers?.indexOf(ownerContainer(rec.el)); return (i >= 0 && coll.order?.[i]?.by.length && coll.order[i]) || null; };
const sayKept = (coll, o) => `This list is kept in order of ${o.by.map(([k, down]) => `${(coll.schema.fields.get(k)?.label || k).toLowerCase()}${down ? ', most first' : ''}`).join(', then ')}`;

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
  // A worked-out value of the item asks whatever it is worked out from.
  const been = new Set(), through = (path) => { const f = mine.get(path.split('.')[0]); return !!f?.ast && !been.has(f) && !!been.add(f) && walk(f.ast); };
  const walk = (n) => !!n && typeof n === 'object' && (n.k === 'name' ? out(n.v) || through(n.v) : n.k === 'agg' ? false : [n.l, n.r, n.e, ...(n.args || [])].some(walk));
  return walk(ast);
}
// The items a list's question leaves out now.
export function leftOut(model) {
  const out = new Set();
  for (const coll of allCollections(model)) coll.containers.forEach((c, i) => {
    const w = coll.where[i], o = coll.order?.[i];
    const asks = w?.ast && asksAround(model, coll, w.ast);
    if (!asks && !o?.keep) return;
    const left = [];
    for (const r of coll.records) { if (ownerContainer(r.el) !== c) continue; let no = false; if (asks) try { no = !holds(model, w.ast, r); } catch { /* what cannot be told is shown */ } if (no) out.add(r.el); else left.push(r); }
    if (o?.keep && left.length > o.keep) for (const r of inOrder(model, coll, left, o.by, coll.parentRec, c).slice(o.keep)) out.add(r.el);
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
  // What the page draws from a template is not in the file: the template is what is asked about.
  const say = (level, code, msg, el = null) => el?.closest?.('[data-marble-transient]') || out[level === 'error' ? 'errors' : 'warnings'].push({ code, msg, id: el?.getAttribute?.('data-marble-id') || null });
  for (const i of model.issues) say(i.level, i.code, i.msg, i.el);

  // A part that names a kind nothing here describes.
  const strays = new Set();
  if (model.decls.size) for (const el of qsa(model.root, `[${PART}]`)) {
    const kind = (el.getAttribute(PART) || '').trim();
    if (!kind || el.closest?.('[data-marble-records], [data-marble-record]') || qsa(el, 'script[data-marble-schema], [data-marble-records]').length || kind.includes('{') || model.decls.has(kind) || strays.has(kind) || recordAt(model, el)) continue;
    strays.add(kind);
    say('error', 'no-declaration', /^each\b/.test(kind) ? `data-marble-part="${kind}" draws rows, which is said as data-marble-field="${kind}" on the element around one <template>` : `data-marble-part="${kind}": nothing here says what a ${kind} is (data-marble-part="${kind} { … }", once)`, el);
  }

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
          else if (TYPES[f.type] === 'words' && coll.v2 && !f.calc) { if (r.words[f.name]) say('error', 'wrong-place', `${where}: "${fname}" is written twice, as data-${fname} and in the element with data-marble-field="${fname}"; the element is the one that is read`, el); } else if (TYPES[f.type] !== 'scalar' && !f.calc) say('error', 'wrong-place', `${where}: "${fname}" is ${f.type}, kept as an element with data-marble-field, not as an attribute`, el);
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
        if (!isOf(r, f)) { if (TYPES[f.type] === 'scalar' && el.hasAttribute(attrFor(coll, f.name))) say('error', 'undeclared', `${where}: data-${f.name} is not a field "${r.kind}" declares`, el); continue; }
        const v = r.values[f.name];
        if (f.calc || TYPES[f.type] === 'worked') {
          const written = TYPES[f.type] === 'scalar' || TYPES[f.type] === 'worked' ? el.hasAttribute(attrFor(coll, f.name)) : !!r.words[f.name];
          if (written) say('error', 'worked-written', `${where}: "${f.name}" is worked out (${f.calc ? 'calc' : 'referrers'}), so a record never holds it`, el);
          continue;
        }
        if (TYPES[f.type] === 'scalar' && v !== null) {
          const bad = checkValue(f, v);
          if (bad) say('error', 'value-form', `${where}: "${f.name}" must be ${bad}`, el);
        }
        if (f.required && (v === null || v === undefined || String(v).trim() === '')) say('warning', 'required', `${where}: "${titleOf(r) || r.id}" leaves ${f.label} empty`, el);
        if (NUMERIC.has(f.type) && v !== null && !isNaN(+v)) {
          const lim = limitsOf(model, r, f);
          if (lim.min !== null && +v < +lim.min) say('warning', 'min', `${where}: ${f.label} ${v} is under ${lim.min}`, el);
          if (lim.max !== null && +v > +lim.max) say('warning', 'max', `${where}: ${f.label} ${v} is over ${lim.max}`, el);
        }
        if ((f.type === 'ref' || f.type === 'refs') && v && named(model, coll.scope, f.of)) {
          const target = named(model, coll.scope, f.of);
          for (const k of String(v).split(/\s+/).filter(Boolean)) if (!target.records.some((x) => x.key === k || x.id === k)) say('warning', 'gone', `${where}: ${f.label} names "${k}", which is gone from "${f.of}"`, el);
        }
      }
      for (const rule of coll.schema.rules) {
        if (rule.all || !isOf(r, rule)) continue;
        try { if (!rule.soft && broken(model, coll, rule.ast, r)) say('warning', 'rule', `${where}: "${titleOf(r) || r.id}": ${rule.says}`, el); } catch { /* reported when read */ }
      }
    }
    for (const rule of coll.schema.rules) if (rule.all) { try { if (broken(model, coll, rule.ast, null)) say('warning', 'rule', `${where}: ${rule.says}`); } catch { /* */ } }
    for (const group of onePer(coll)) {
      const seen = new Map();
      for (const r of coll.records) {
        const tuple = group.map((g) => String(r.values[g] ?? '')).join('\u0000');
        if (group.every((g) => r.values[g] === null || r.values[g] === undefined || r.values[g] === '')) continue;
        if (seen.has(tuple)) say('warning', 'unique', `${where}: "${titleOf(r) || r.id}" has the same ${group.join(' and ')} as "${titleOf(seen.get(tuple)) || seen.get(tuple).id}"`, r.el);
        else seen.set(tuple, r);
      }
    }
    for (const f of coll.schema.fields.values()) {
      if (f.type === 'toggle' && f.one) { const on = coll.records.filter((r) => isOf(r, f) && r.values[f.name] !== null); if (on.length > 1) say('warning', 'one', `${where}: ${f.label} is on for ${on.length} records; it is meant for one`); }
      if (f.type === 'choice') for (const o of f.options) if (o.limit !== null && o.limit !== undefined) { const n = coll.records.filter((r) => r.values[f.name] === o.value).length; if (n > o.limit) say('warning', 'limit', `${where}: ${o.label} holds ${n}, over its limit of ${o.limit}`); }
    }
    coll.containers.forEach((c, i) => {
      const w = coll.where[i];
      if (!w || asksAround(model, coll, w.ast)) return;
      for (const r of coll.records) if (ownerContainer(r.el) === c && !holds(model, w.ast, r)) say('warning', 'misplaced', `${where}: "${titleOf(r) || r.id}" sits where ${w.src} does not hold`, r.el);
      // An item is in one list. A second one that asks for it, written as if it held its own, stays empty.
      if (coll.records.some((r) => ownerContainer(r.el) === c) || ![...c.children].some((x) => x.localName === 'template' && x.content?.querySelector?.(`[${PART}]`) || x.localName === 'template' && x.querySelector?.(`[${PART}]`))) return;
      const n = coll.records.filter((r) => holds(model, w.ast, r)).length;
      if (n) say('warning', 'shows-nothing', `${where}: the list of those where ${w.src} is empty, and ${n} of them ${n === 1 ? 'is' : 'are'} in another list. To show them here too, leave data-marble-part out of its <template>`, c);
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
  // A line that could not be read is told of once, and not again wherever its name is used.
  const lost = new Set([...model.decls.values()].flatMap((d) => [...(d.lost || d.decl?.lost || [])]));
  if (lost.size) out.errors = out.errors.filter((e) => !(/^(?:undeclared|names-nothing|act|do)$/.test(e.code) && [...e.msg.matchAll(/"(?:data-)?([a-z][\w-]*)|\bdata-([a-z][\w-]*) (?:is|on)\b|"[a-z][\w-]*\.([a-z][\w-]*)"/g)].some((m) => m.slice(1).some((n) => n && lost.has(n)))));
  return out;
}

// A name in an expression that finds nothing. A bare word may stand for itself
// ("status = done", "if(late, red, green)"), so it is only a slip where a value
// is worked with: added, measured, or asked whether it holds.
const TAKES_VALUE = new Set(['round', 'floor', 'ceil', 'abs', 'min', 'max', 'days', 'len', 'upper', 'lower', 'initials', 'month', 'minutes', 'streak']);
const seriesSpec = (e) => ({ type: ['today', 'now'].includes(e.from.k) || (e.from.k === 'fn' && /^(?:week|month|add)-/.test(e.from.fn)) ? 'date' : 'string' });
function strayName(ast, at, model, sc) {
  // maker.agee: what it points at has to have that too.
  const known = (f, parts) => { if (!f || parts.length < 2 || !/^refs?$/.test(f.type) || !f.of) return !!f; const to = named(model, f.scope || sc, f.of)?.schema; return !to?.declared || /^(?:key|kind|next|previous)$/.test(parts[1]) || to.fields.has(parts[1]); };
  const finds = (path, from) => {
    if (path.startsWith('#')) return true;
    const parts = path.split('.');
    let c = from;
    while (parts[0] === 'parent' && parts.length > 1) { parts.shift(); c = c?.up || null; if (!c) return true; }
    return parts[0] === 'key' || parts[0] === 'kind' || (/^(?:before|after|others)$/.test(parts[0]) && (parts.length < 2 || !!c?.fields?.has(parts[1]))) || known(fieldIn(c, parts[0]), parts) || (parts.length > 1 && !!ofKind(c, parts[0])) || !!named(model, sc, parts[0]);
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
    if (n.k === 'agg' && n.series) {
      const e = n.series, lost = value(e.from, from) || (e.to && value(e.to, from)) || (e.step && value(e.step, from));
      return lost || (n.where ? value(n.where, { fields: new Map([[e.name, normField(e.name, seriesSpec(e), [], '')]]), up: from }) : null);
    }
    if (n.k === 'agg') {
      if (!finds(n.path, from)) return n.path;
      if (!n.where) return null;
      const first = n.path.replace(/^#|^(parent\.)+/g, '').split('.')[0];
      const f = fieldIn(from, first), list = isList(f) ? f.fields : named(model, sc, first)?.schema.declared ? named(model, sc, first).schema.fields : null;
      let inner = { fields: list, up: from };
      for (const m of n.path.replace(/^#|^(parent\.)+/g, '').split('.').slice(1)) { const g = inner.fields?.get(m), next = isList(g) ? g.fields : g?.of ? named(model, sc, g.of)?.schema.fields : null; if (!next) break; inner = { fields: next, up: inner }; }
      return inner.fields?.size ? value(n.where, inner) : null;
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
    for (const [ast, src] of [...[...coll.schema.fields.values()].map((f) => [f.ast, `${f.name}: calc(${f.calc})`]), ...coll.schema.rules.map((r) => [r.ast, `must: ${r.test}`])]) if (ast && reads(ast, (n) => n.fn === 'random') && !tried.has(`random ${coll.kind} ${src}`)) { tried.add(`random ${coll.kind} ${src}`); say('error', 'random', `${where}: "${src}" would be another every time it is looked at. Let an act keep it: do throw: die = random(1, 6)`, coll.records[0]?.el); }
    for (const f of coll.schema.fields.values()) if (f.type === 'these') {
      const src = `${f.name}: ${f.these.name}${f.these.where ? ` where ${f.these.where}` : ''}`, key = `${coll.kind}|${src}`;
      if (tried.has(key)) continue;
      tried.add(key);
      if (!f.fields) { say('error', 'names-nothing', `${where}: "${src}" is some of "${f.these.name}", and there is no such list here`, coll.records[0].el); continue; }
      if (!f.these.ast || !f.fields.size) continue;
      joined(f.these.ast, `${where}: "${src}"`, coll.records[0].el);
      const s = strayName(f.these.ast, { fields: f.fields, up: at }, model, coll.scope);
      if (s) say('error', 'names-nothing', `${where}: "${src}" reads "${s}", which is not a value of ${kindIn(f)} or of ${coll.kind}`, coll.records[0].el);
    }
    for (const r of coll.schema.rules) look(r.ast, r.test, `"must: ${r.test}"`);
    // likes = likes + 1, liked = yes when not liked: that is one answer, and two people are here.
    for (const a of coll.schema.acts?.values() || []) {
      const mine = a.sets.find((x) => x.field && !x.list && /^(?:yes|true)$/.test(String(x.expr ?? '').trim()) && /^(?:mine|liked|loved|voted|upvoted|joined|going|followed|following|subscribed|recommended|my-.*|i-.*)$/.test(x.field) && new RegExp(`\\bnot ${x.field}\\b`).test(a.when || '')), n = mine && a.sets.find((x) => x.field && !x.list && String(x.expr ?? '').trim() === `${x.field} + 1`);
      if (n) say('warning', 'one-answer', `${where}: "${mine.field}" is one answer for everybody who opens this, so of two people who press "${a.name}" only the first is counted. For one each: ${mine.field}-by: tags, a button toggle ${mine.field}-by=me, count(${mine.field}-by), and ${mine.field}: calc(has(${mine.field}-by, me))`, coll.records[0]?.el);
    }
    // title = heading, where nothing is called heading: the word itself would be put in.
    const asWord = (a, x, f, from) => { const n = x.own || x.ast, v = n?.k === 'name' ? n.v : null; if (!v || !f || /^(?:none|added|yes|no|true|false|on|off|clock)$/.test(v) || tried.has(`${coll.kind}|word ${a.name} ${v}`) || !strayName(n, from, model, coll.scope)) return; tried.add(`${coll.kind}|word ${a.name} ${v}`); const to = f.of && named(model, f.scope || coll.scope, f.of); if (to?.records.some((r) => r.key === v || r.id === v)) return; say('warning', 'act-word', `${where}: the act "${a.name}" puts the word "${v}" in "${f.name}", as nothing here is called that. If the word is meant, put it in quotes`, coll.records[0]?.el); };
    for (const a of coll.schema.acts?.values() || []) { look(a.whenAst, a.when, `"when ${a.when}"`); for (const x of a.sets) { if (x.add) { const l = (x.kind ? model.decls.get(x.kind)?.fields : null) || itemsOf(model, at, coll.scope, x.list); if (!l) say('error', 'act', `${where}: the act "${a.name}" adds to "${x.list}", and there is no such list`, coll.records[0]?.el); else for (const [k, src, ast] of x.given) { if (!l.has(k)) say('error', 'act', `${where}: the act "${a.name}" gives "${k}", which the items of "${x.list}" do not have`, coll.records[0]?.el); if (ast && !ast.same && ast.k !== 'name') look(ast, src, `"${k}=${src}" of "${a.name}"`); } continue; } if (x.list) { const l = itemsOf(model, at, coll.scope, x.list); if (!l) say('error', 'act', `${where}: the act "${a.name}" changes "${x.list}", and there is no such list`, coll.records[0]?.el); else if (x.at && !l.has(x.at)) say('error', 'act', `${where}: the act "${a.name}" sets "${x.at}", which the items of "${x.list}" do not have`, coll.records[0]?.el); else if (x.at) asWord(a, x, l.get(x.at), { fields: l, up: at }); if (x.ast && !x.own && x.ast.k !== 'name') look(x.ast, x.expr, `"${x.list}.${x.at} = ${x.expr}"`); else if (x.own && x.own.k !== 'name') { const s = strayName(x.own, { fields: l, up: at }, model, coll.scope); if (s) say('error', 'names-nothing', `${where}: "${x.list}.${x.at} = ${x.expr}" of "${a.name}" reads "${s}", which is not a value of the items of "${x.list}" or of ${coll.kind}`, coll.records[0]?.el); } continue; } if (x.field) asWord(a, x, fieldIn(at, x.field), at); if (x.ast?.k !== 'name') look(x.ast, x.expr, `"${x.field} = ${x.expr}"`); if (x.up && !fieldIn(at, x.field)) say('error', 'act', `${where}: the act "${a.name}" sets "${x.field}", which is not a value of ${coll.kind} or of a part around it`, coll.records[0].el); } }
    for (const l of coll.schema.locks || []) look(l.ast, l.test, `"lock: ${l.test}"`);
    for (const e of coll.schema.events || []) look(e.ast, e.test, `"on ${e.test}"`);
    for (const f of coll.schema.fields.values()) {
      for (const n of f.stampOf || []) if (!coll.schema.fields.has(n)) say('error', 'names-nothing', `${where}: "stamped when ${f.stamped}" of "${f.name}" waits for "${n}", which is not a value of ${coll.kind}`, coll.records[0]?.el);
      const ast = f.runsAst || f.stampAst, src = f.runs ? `"runs while ${f.runs.when}"` : `"stamped when ${f.stamped}"`;
      if (!ast) continue;
      look(ast, f.runs?.when || f.stamped, `${src} of "${f.name}"`);
    }
    for (const f of coll.schema.fields.values()) { if (f.lockAst) look(f.lockAst, f.locked, `"locked when ${f.locked}" of "${f.name}"`); if (f.amongAst) { const to = named(model, coll.scope, f.of)?.schema.fields, s = to?.size && strayName(f.amongAst, { fields: to, up: at }, model, coll.scope); if (s) say('error', 'names-nothing', `${where}: "${f.name}: ${f.type} ${f.of} where ${f.among}" reads "${s}", which is not a value of ${f.of} or of ${coll.kind}`, coll.records[0]?.el); } for (const k of ['minBy', 'maxBy']) if (f[k]) look(f[`${k}Ast`], f[k], `"${k.slice(0, 3)} ${f[k]}" of "${f.name}"`); }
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
// The names an order is kept by, and the ones a view's row uses, are the item's or around it.
function checkOrder(model, coll, by, el, say) {
  for (const [key] of by || []) {
    if (/^[\w.-]+$/.test(key)) { const f = coll.schema.fields.get(key.split('.')[0]); if (f || holding(model, el, key)) continue; say('error', 'names-nothing', `"by ${key}" of "${coll.name}" names nothing: ${coll.kind} has no "${key}"`, el); } else try { parseExpr(key); } catch (e) { say('error', 'names-nothing', `"by ${key}" of "${coll.name}" does not read: ${e.message}`, el); }
  }
}
function checkView(model, v, say) {
  const { el, text, coll } = v, tag = `data-marble-field="${text}"`;
  if (!coll) { say('error', 'undeclared', `${tag} holds a <template> to show items with, and nothing here is a list or a ref of that name. (An item that is kept here says data-marble-part in its template.)`, el); return; }
  checkOrder(model, coll, v.order.by, el, say);
  const chain = { fields: coll.schema.fields, coll, up: chainOf(model, coll.each?.[0] || coll)?.up || null };
  const joined = (c) => (c ? { ...c, up: joined(c.up) } : v.rec ? chainAt(model, v.rec, el) : null), at = joined(chain);
  if (v.where) { const s = strayName(v.where.ast, { ...chain, up: v.rec ? chainAt(model, v.rec, el) : null }, model, coll.scope); if (s) say('error', 'names-nothing', `${tag} reads "${s}", which is not a value of ${coll.kind} or of a part around the view`, el); }
  if (v.where && !v.ref && !coll.records.length) return;
  checkRow(model, viewRow(el), at, `a view of "${coll.name}"`, coll.scope, el, say);
}
function checkEach(model, v, say) {
  const up = v.rec ? chainAt(model, v.rec, v.el) : null, tag = v.head ? `<template ${EACH}="${v.each.name}">` : `data-marble-field="${v.text}"`;
  for (const a of v.ends || []) { const s = a && strayName(a, up, model, null); if (s) say('error', 'names-nothing', `${tag} reads "${s}", which nothing here is called`, v.el); }
  if (v.where) { const s = strayName(v.where.ast, { fields: v.coll.schema.fields, coll: v.coll, up }, model, v.coll.scope); if (s) say('error', 'names-nothing', `${tag} reads "${s}", which is not a value of ${v.coll.kind} or of a part around it`, v.el); }
  checkRow(model, v.row || viewRow(v.el), eachChain(model, v.each, v.by || v.set?.f, v.coll, up), `a row of "${tag}"`, v.coll?.scope || null, v.el, say);
}
const eachChain = (model, each, f, coll, up) => ({ fields: new Map([[each.name, f ? { ...normField(each.name, { ...asSpec(f), options: f.options }, [], ''), scope: f.scope } : normField(each.name, { type: 'number' }, [], '')], ...(each.list && coll ? [[each.list.split('.').pop(), { ...normField(each.list.split('.').pop(), { type: 'these', these: { name: each.list, where: null } }, [], ''), fields: coll.schema.fields }]] : [])]), up });
// What the elements of one row read, and the rows inside it.
function checkRow(model, row, at, what, sc, el, say, deep = 0) {
  const t = row.parentNode, own = lets(row);
  if (own.length) {
    at = { ...at, fields: new Map([...(at.fields || []), ...own.map(([n, calc]) => [n, normField(n, { type: 'number', calc }, [], '')])]) };
    for (const [n, calc] of own) { let s = null; try { s = strayName(parseExpr(calc), at, model, sc); } catch (e) { say('error', 'calc', `"${n}: ${calc}" of ${LET} in ${what} does not read: ${e.message}`, el); } if (s) say('error', 'names-nothing', `"${n}: ${calc}" of ${LET} in ${what} reads "${s}", which nothing there is called`, el); }
  }
  const go = (x) => {
    if (x.localName === 'template') return;
    if (has(x, 'data-marble-place')) for (const [, k] of x.getAttribute('data-marble-place').matchAll(/([a-z][\w-]*)=/g)) if (!fieldIn(at, k)) say('error', 'names-nothing', `data-marble-place in ${what} reads "${k}", which nothing there is called`, el);
    const src = has(x, FIELD) ? readAs(x.getAttribute(FIELD)).rest : null, when = has(x, WHEN) ? x.getAttribute(WHEN).trim() : null, inner = src !== null ? viewRow(x) : null;
    const lost = (a, text, s) => say('error', 'names-nothing', `${a}="${text}" in ${what} reads "${s}", which nothing there is called`, el);
    const read = (a, text) => { const p = a === FIELD ? parsePlace(text) : null; if (p && !p.where && (fieldIn(at, p.name) || named(model, sc, p.name))) return; let s = p && !p.where ? p.name : null; if (!s) try { s = strayName(parseExpr(text), at, model, sc); } catch (e) { say('error', 'calc', `${a}="${text}" in ${what} does not read: ${e.message}`, el); return; } if (s) lost(a, text, s); };
    if (when !== null) read(WHEN, when);
    if (src !== null && inner && deep < 4) {
      const each = /^each\s/.test(src) ? parseEach(src) : null, p = each ? (each.list ? { name: each.list, where: each.where } : null) : parsePlace(src);
      const f = p && fieldOver(at, p.name, model, sc), rows = p ? (isList(f) ? f.fields : f?.of ? named(model, sc, f.of)?.schema.fields : f ? null : named(model, sc, p.name.split('.').pop())?.schema.fields) : null;
      if (p && !f && !rows) { lost(FIELD, src, p.name); return; }
      if (rows && !rows.size) return;
      const coll = rows ? { schema: { fields: rows }, kind: null } : null;
      if (p?.where && rows) { let s = null; try { s = strayName(parseExpr(p.where), { fields: rows, up: at }, model, sc); } catch (e) { say('error', 'where', `${FIELD}="${src}" in ${what} does not read: ${e.message}`, el); } if (s) lost(FIELD, src, s); }
      const by = each && coll ? groupField(coll, each.name) : null;
      if (each && coll && !by) { say('error', 'each', `${FIELD}="${src}" in ${what} asks for each ${each.name}, which they do not have`, el); return; }
      checkRow(model, inner, each ? eachChain(model, each, by || (f && SETS.has(f.type) ? f : null), coll, at) : { fields: rows, up: at }, `a row of ${FIELD}="${src}"`, sc, el, say, deep + 1);
      return;
    }
    if (src !== null && !isListEl(x)) read(FIELD, src);
    for (const c of kids(x)) go(c);
  };
  for (const c of kids(t)) go(c);
}
function checkPlaces(model, say) {
  const tried = new Set();
  for (const { el, text, rec, control } of model.lost) {
    const kind = rec ? `"${rec.coll.kind || rec.coll.name}"` : 'the page';
    say('error', 'undeclared', control ? `a control is bound to "${text}", which is not a field of ${kind} it can set` : `data-marble-field="${text}" is not a field of ${kind}`, el);
  }
  const words = (el) => Array.from(el.childNodes || []).some((c) => (c.nodeType === 3 && String(c.data ?? c.textContent).trim()) || (c.nodeType === 1 && !c.hasAttribute('data-marble-transient') && words(c)));
  for (const { el, f } of model.shows) if (words(el) && !(el.localName === 'a' && /^(?:url|email)$/.test(f.type))) say('error', 'written-twice', `"${f.name}" is drawn here from where it is kept, so this element is left empty in the file; its words would show beside the value`, el);
  for (const { el, expr, v2, shape } of model.outputs) if (v2 && words(el) && !(el.localName === 'a' && /^(?:url|email)$/.test(shape?.type))) say('error', 'written-twice', `"${expr}" is worked out here, so this element is left empty in the file`, el);
  const sampled = (f, el, where) => { const no = f.as && badSample(f.type, f.as); if (no) say('error', 'as', `${where}: '${f.as}' ${no}`, el); };
  for (const x of model.shows) if (x.way?.as) sampled(x.f, x.el, `data-marble-field="${x.el.getAttribute(FIELD)}"`);
  for (const x of model.outputs) if (x.way?.as && x.ast) sampled(x.shape || { type: 'number', as: x.way.as }, x.el, `data-marble-field="${x.el.getAttribute(FIELD)}"`);
  for (const c of allCollections(model)) if (c.v2) for (const f of c.schema.fields.values()) if (f.as && !tried.has(f.raw)) { tried.add(f.raw); sampled(f, c.records[0]?.el || c.containers[0], `"${f.name}" of ${c.kind}`); }
  for (const v of model.views) checkView(model, v, say);
  for (const v of [...model.eaches, ...model.heads]) checkEach(model, v, say);
  for (const v of model.points) {
    const at = { fields: v.coll.schema.fields, coll: v.coll, up: v.rec ? chainAt(model, v.rec, v.el) : null };
    for (const a of [v.where?.ast, ...v.at]) { const s = a && strayName(a, at, model, v.coll.scope); if (s) say('error', 'names-nothing', `${POINTS}="${v.text}" reads "${s}", which is not a value of ${v.coll.kind} or of a part around the drawing`, v.el); }
    for (const a of v.at) if (a.k === 'name' && !fieldIn(at, a.v.split('.')[0])) say('error', 'names-nothing', `${POINTS}="${v.text}" reads "${a.v}", which is not a value of ${v.coll.kind}`, v.el);
  }
  for (const el of qsa(model.root, '[data-marble-drag]')) {
    if (el.closest('template')) continue;
    if (!el.getAttribute('data-marble-drag').trim()) { const r = recordOf(model, el); if (!model.views.some((v) => v.el === el) && !isContainer(el) && (!r || r.coll.single)) say(r ? 'warning' : 'error', 'drag', 'data-marble-drag on its own lets items be picked up, so it goes on a list, a place that shows one, an item, or a handle in one', el); continue; }
    const want = String(el.getAttribute('data-marble-drag')).trim().split(/\s+/).map((w) => w.match(/^([a-z][\w-]*)=(across|down|wider|taller|narrower|shorter)$/)), bad = (msg) => say('error', 'drag', `data-marble-drag="${el.getAttribute('data-marble-drag')}" ${msg}`, el);
    if (/^add\s/.test(el.getAttribute('data-marble-drag').trim())) {
      const g = parseDo(el.getAttribute('data-marble-drag').trim()), to = g.list && listFor(model, el, g.list);
      if (!to?.containers?.length) bad(`adds to "${g.list || ''}", and there is no such list here`); else for (const k of Object.keys(g.values)) if (!to.schema.fields.has(k)) bad(`gives "${k}", which the items of "${g.list}" do not have`);
      continue;
    }
    if (want.some((m) => !m)) { bad('should say which values the place sets: x=across y=down; on an edge, length=wider (start=across length=narrower on the first one); or add clips source=key'); continue; }
    for (const [, k, way] of want) { const f = holding(model, el, k)?.coll.schema.fields.get(k); if (!f) bad(`sets "${k}", which nothing here has`); else if (f.calc || !(NUMERIC.has(f.type) || f.type === 'time' || f.type === 'duration' || f.type === 'date' || (!/er$/.test(way) && (f.type === 'choice' || f.type === 'ref')))) bad(`sets "${k}", which is not a number, a time, a duration, a date, a choice or a ref`); else if (f.type === 'date' && /er$/.test(way)) bad(`sets "${k}", a day, by how long something is: give it a length (length: number), or drag its end across`); else if (f.type === 'date' && !((f.min || f.minBy) && (f.max || f.maxBy))) bad(`sets "${k}", a date with no range: say which days the place goes over (${k}: date, opens to closes)`); }
  }
  // Where a thing stands needs the whole of what it stands on: a range, or a few.
  const checkPlace = (el, find, more = '') => {
    const text = el.getAttribute('data-marble-place'), bad = (msg) => say('error', 'place', `data-marble-place="${text}"${more} ${msg}`, el.closest('template') ? null : el), want = text.trim().split(/\s+/).map((w) => w.match(/^([a-z][\w-]*)=(across|down|wide|tall)$/));
    if (want.some((m) => !m)) { bad('should say which value is where: start=down lasts=tall day=across (or wide)'); return; }
    for (const [, k, way] of want) {
      const f = find(k), few = f && (f.type === 'choice' || f.type === 'ref');
      if (!f) { bad(`reads "${k}", which nothing here has`); continue; }
      if (!(NUMERIC.has(f.type) || few || /^(?:time|date|duration)$/.test(f.type))) { bad(`reads "${k}", which is not a number, a time, a duration, a date, a choice or a ref`); continue; }
      const open = !few && !/^(?:percent|time)$/.test(f.type) && (!(f.min !== null || f.minBy || f.type === 'duration') || !(f.max !== null || f.maxBy)), stands = want.some((m) => m && m !== way && (/^(?:across|wide)$/.test(m[2]) === /^(?:across|wide)$/.test(way)) && /^(?:across|down)$/.test(m[2]));
      if (open && (/^(?:across|down)$/.test(way) || !stands)) bad(`reads "${k}", which has no range to be part of: say what it goes from and to (${k}: ${f.type}, ${f.type === 'date' ? 'opens to closes' : f.type === 'duration' ? '0:00 to 60:00' : '0 to 100'})`);
    }
  };
  for (const el of qsa(model.root, '[data-marble-place]')) if (!el.closest('template') && !rowOf(el)) if (placedList(model, el)) { const c = placedList(model, el); checkPlace(el, (k) => c.schema.fields.get(k) || null); } else checkPlace(el, (k) => { const r = holding(model, el, k); return r ? fieldFor(r, r.coll.schema.fields.get(k)) : null; });
  for (const coll of allCollections(model)) for (const [o, el] of [...(coll.order || []).map((x, i) => [x, coll.containers[i]])]) checkOrder(model, coll, o?.by, el, say);
  for (const el of qsa(model.root, `[${PART}][${FIELD}]`)) say('error', 'part-and-field', 'one element is both a part and a field; put the field on an element inside the part, or the part inside the list', el);
  for (const el of qsa(model.root, '[data-marble-do]')) {
    const rec = recordOf(model, el), only = whenOf(el.getAttribute('data-marble-do'));
    if (only) try { parseExpr(only); } catch (e) { say('error', 'do', `data-marble-do="${el.getAttribute('data-marble-do')}": "when ${only}" does not read: ${e.message}`, el); }
    for (const g of stepsOf(el.getAttribute('data-marble-do'))) {
    if (!rec?.coll.v2 && !(rec === null && g.list)) continue; // the first spelling reads its own
    const bad = (msg) => say('error', 'do', `data-marble-do="${el.getAttribute('data-marble-do')}": ${msg}`, el);
    const fields = rec?.coll.schema.fields;
    if (g.verb === 'undo' || g.verb === 'redo') continue;
    for (const [k, v] of Object.entries(g.values || {})) {
      if (/^\([\s\S]*\)$/.test(v)) { try { parseExpr(v.slice(1, -1)); } catch (e) { bad(`"${k}=${v}" does not read: ${e.message}`); } } else if (/^[a-z][\w.-]*[+*\/]\S/.test(v) && (/^(?:today|now)\b/.test(v) || (rec && holding(model, el, v.match(/^[a-z][\w-]*/)[0])))) bad(`"${k}=${v}" is put down as it is written; to have it worked out, put it in brackets: ${k}=(${v.replace(/([+*\/])/g, ' $1 ')})`);
    }
    if (g.many) {
      const coll = (rec && listOver(model, rec, g.many.list)) || listFor(model, el, g.many.list);
      if (!coll?.records) { say('warning', 'do', `data-marble-do="${el.getAttribute('data-marble-do')}": there is no list "${g.many.list}" here, so it does nothing`, el); continue; }
      for (const k of g.many.toggle ? [g.many.toggle] : Object.keys(g.many.values || {})) if (!coll.schema.fields.has(k)) bad(`"${k}" is not a field of ${coll.kind || coll.name}`);
      if (g.many.where) try { parseExpr(g.many.where); } catch (e) { bad(`"where ${g.many.where}" does not read: ${e.message}`); }
      continue;
    }
    if (g.verb === 'add') {
      // In the one that is picked, or in each of a list: what the items there have.
      if (g.list?.includes('.')) {
        const l = rec ? itemsOf(model, chainAt(model, rec, el), rec.coll.scope, g.list) : null;
        if (!l) bad(`there is no list "${g.list}" here`); else for (const k of Object.keys(g.values)) if (!l.has(k)) bad(`"${k}" is not a field of the items of "${g.list}"`);
        continue;
      }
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
      const names = g.verb === 'set' || (g.verb === 'toggle' && !g.args.length) ? Object.keys(g.values) : g.verb === 'toggle' || g.verb === 'cycle' ? g.args.slice(0, 1) : [];
      if ((g.verb === 'set' || g.verb === 'toggle' || g.verb === 'cycle') && !names.length) bad(`it needs a field (${g.verb === 'set' ? 'set status=done' : `${g.verb} status`})`);
      for (const k of names) { const f = fields.get(k) || holding(model, el, k)?.coll.schema.fields.get(k); if (!f) bad(`"${k}" is not a field of "${rec.coll.kind || rec.coll.name}"`); else if (f.calc) bad(`"${k}" is worked out, so nothing sets it`); }
      if (g.verb === 'toggle' && !g.args.length) { for (const k of names) { const t = holding(model, el, k)?.coll.schema.fields.get(k)?.type ?? 'tags'; if (!SETS.has(t) && (t === 'toggle' || TYPES[t] !== 'scalar')) bad(`toggle ${k}=… puts one thing in and takes it out again, and "${k}" is not for that`); } continue; }
      if (g.verb === 'toggle' && (holding(model, el, g.args[0])?.coll.schema.fields.get(g.args[0])?.type ?? 'toggle') !== 'toggle') bad(`"${g.args[0]}" is not yes/no; use cycle or set`);
      continue;
    }
    if (!holding(model, el, g.verb, (r) => r.coll.schema.acts?.has(g.verb))) bad(`"${g.verb}" is neither a gesture (${[...VERBS].join(', ')}) nor an act "${rec.coll.kind || rec.coll.name}" declares`);
    }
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
// Does anything here ask what time it is? Then the page looks again by itself:
// each second where a length of time is counted, and otherwise each minute.
export function asksTime(model) {
  let every = 0;
  const asks = (n) => !!n && typeof n === 'object' && (n.k === 'now' || [n.l, n.r, n.e, n.where, ...(n.args || [])].some(asks));
  const saw = (ast, finely = false) => { if (every !== 1 && asks(ast)) every = finely ? 1 : 60; };
  for (const c of allCollections(model)) {
    if (!c.records.length) continue;
    for (const f of c.schema.fields.values()) { if (tellsTime(f) && every !== 1) every = 60; const fine = f.type === 'duration'; saw(f.ast, fine); for (const a of f.byKind?.values() || []) saw(a, fine); saw(f.lockAst); if (f.runs && c.records.some((r) => r.going)) every = 1; }
    for (const x of [...(c.schema.rules || []), ...(c.schema.locks || [])]) saw(x.ast);
    for (const e of c.schema.events || []) saw(e.ast, true);
    for (const a of c.schema.acts?.values() || []) saw(a.whenAst);
    for (const w of c.where || []) saw(w?.ast);
  }
  for (const o of [...model.shows.map((x) => x.f), ...model.outputs.map((x) => x.shape)]) if (tellsTime(o) && every !== 1) every = 60;
  for (const o of [...model.outputs, ...model.whens]) saw(o.ast, o.shape?.type === 'duration');
  for (const v of [...model.views, ...model.points, ...model.eaches]) saw(v.where?.ast);
  for (const v of model.eaches) for (const a of v.ends || []) saw(a);
  return every || (qsa(model.root, '[data-marble-do]').some((b) => /\bwhen\b[^;]*\bnow\b/.test(b.getAttribute('data-marble-do'))) ? 60 : 0);
}
const JUST = '\u0001added';
const knows = (model, rec, name) => { for (let r = rec; r; r = around(model, r)) if (r.coll.schema.fields.has(name)) return true; return false; };
// Several changes as one: all of them, or none when one is refused.
function asOne(model, all, ctx) {
  const done = [], outer = ctx.later;
  // Each step leaves what the page promises to the end: one stops singing and the next starts.
  ctx = { ...ctx, gone: ctx.gone || new Set(), later: outer || all.length > 1 };
  const just = new Map();
  for (let one of all) {
    // round=added, open = added: the one of that kind this press has just made.
    if (one.values && Object.values(one.values).includes(JUST)) one = { ...one, values: Object.fromEntries(Object.entries(one.values).map(([k, v]) => [k, v === JUST ? just.get((one.collection || one.record?.coll)?.schema.fields.get(k)?.of) ?? just.get('') ?? null : v])) };
    const p = planned(model, one, ctx); if (p.added) { const key = p.added.key || p.added.id; just.set('', key); if (one.collection?.kind) just.set(one.collection.kind, key); } if (p.refused && one.each && /is here already$|already has this/.test(p.says)) continue; if (p.refused) return p; if (!p.unchanged) done.push(p); }
  if (!done.length) return { ops: [], undo: [], refused: false, unchanged: true };
  const no = ctx.later && !outer ? breaksTogether(model, done.flatMap((p) => p.ops)) : null;
  if (no) return refused(no);
  return { ...done[0], ops: done.flatMap((p) => p.ops), undo: done.slice().reverse().flatMap((p) => p.undo), look: done.every((p) => p.look), what: done.map((p) => p.what).join('; '), changes: Object.assign({}, ...done.map((p) => p.changes)), lists: done.flatMap((p) => p.lists || []) };
}
// A list by name from a part: its own, one around it, one on the page.
// rows.seats: the seats of every row, as one list to show and to change.
function listBy(model, rec, path) {
  const [first, ...rest] = path.split('.');
  let at = listOver(model, rec, first), l = at?.records ? [at] : [];
  for (const n of rest) l = l.flatMap((c) => c.records).map((r) => r.sub?.[n] || pointedList(model, r, n)).filter((c) => c?.records);
  if (!l.length || !at) return null;
  return l.length === 1 ? l[0] : { ...l[0], records: l.flatMap((c) => c.records), containers: l.flatMap((c) => c.containers), where: l.flatMap((c) => c.where || []), order: l.flatMap((c) => c.order || c.containers.map(() => null)), parentRec: null, each: l };
}
// The lists a new one goes in: add picked.plantings goes in the one that is picked, and
// add teams.scores in each team's own.
export function listsInto(model, from, path, el = null) {
  const at = (n) => (el ? listFor(model, el, n) : listOver(model, from, n)), i = path.lastIndexOf('.');
  if (i < 0) { const to = at(path); return to ? [{ to, of: null }] : null; }
  const holders = at(path.slice(0, i)), last = path.slice(i + 1);
  return holders?.records ? holders.records.map((r) => ({ to: r.sub?.[last], of: r })).filter((x) => x.to) : null;
}
// Nothing is picked, so there is nowhere to add it.
export function nowhere(model, from, path, el = null) {
  const first = path.includes('.') ? path.split('.')[0] : null, rec = first && (el ? holding(model, el, first) : (() => { for (let r = from; r; r = around(model, r)) if (r.coll.schema.fields.has(first)) return r; return null; })()), f = rec?.coll.schema.fields.get(first);
  return f?.type === 'ref' && !listsInto(model, from, path, el)?.length ? `Choose ${/^(?:a|an|the|who|what|which)\b/i.test(f.label) ? f.label.toLowerCase() : `${/^[aeiou]/i.test(f.of) ? 'an' : 'a'} ${f.of}`} first` : null;
}
const listOver = (model, rec, name) => { if (name.includes('.')) return listBy(model, rec, name); for (let r = rec; r; r = around(model, r)) { if (r.sub[name]) return r.sub[name]; const g = r.coll.schema.fields.get(name); if (g?.type === 'these') return theseIn(model, r, g); const to = pointedList(model, r, name); if (to) return to; } return named(model, rec?.coll.scope || null, name); };
// What a ref points at, as a list of its own to change: room.state = dirty.
function pointedList(model, r, name) {
  const f = r.coll.schema.fields.get(name);
  if (!f?.of || (f.type !== 'ref' && f.type !== 'refs')) return null;
  const to = named(model, f.scope || r.coll.scope, f.of);
  if (!to) return null;
  let v = r.values[name];
  if (f.ast) try { v = calc(model, f.ast, r); } catch { v = null; }
  const keys = String(v ?? '').split(/\s+/).filter(Boolean);
  return { ...to, records: to.records.filter((x) => keys.includes(x.key) || keys.includes(x.id)), containers: [], where: [], order: [] };
}
// The list a name means from an element: the record's own, then those around it.
export function listFor(model, el, name) {
  if (name?.includes('.')) return listBy(model, recordOf(model, el), name);
  for (let r = recordOf(model, el); r; r = around(model, r)) { if (r.sub[name]) return r.sub[name]; const g = r.coll.schema.fields.get(name); if (g?.type === 'these') return theseIn(model, r, g); const to = pointedList(model, r, name); if (to) return to; }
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
  { gesture: 'copy a record', ops: 'insert the same again after it, ids on every element' },
  { gesture: 'reorder', ops: 'move' },
  { gesture: 'change what a kind of part is (declare)', ops: 'setAttr data-marble-part on every part of the kind, setInner on the template new ones come from, and an insert on each for what shows a new line, in one step' },
  { gesture: 'drag to another group', ops: 'setAttr the group field, then move' },
  { gesture: 'any change to a collection that keeps a log', ops: 'the change, then insert a record into the log, in one step' },
  { gesture: 'a change that breaks a rule that held', ops: 'nothing; the rule says why' },
];

// The names a pointer could point at, when they are few enough to write down.
// What a ref may point at, for the item it is on: batter: ref player where side = batting.
export function mayPoint(model, f, rec, overrides = null) {
  const to = named(model, f.scope || model.top, f.of);
  if (!to) return [];
  if (!f.amongAst) return to.records;
  const asker = rec ? scopeFor(model, rec, overrides) : null;
  return to.records.filter((r) => { try { const own = scopeFor(model, r); return truthy(evaluate(f.amongAst, asker ? askedBy(own, asker) : own)); } catch { return true; } });
}
function pointsAway(model, f, rec, overrides, v, was) {
  if (!f.amongAst || v === null || v === undefined) return null;
  const may = mayPoint(model, f, rec, overrides), had = new Set(String(was ?? '').split(/\s+/)), to = named(model, f.scope || model.top, f.of);
  const no = String(v).split(/\s+/).filter((k) => k && !had.has(k)).map((k) => to?.records.find((r) => r.key === k || r.id === k)).find((r) => r && !may.includes(r));
  return no ? `${titleOf(no) || 'That one'} is not one of the choices for ${f.label}` : null;
}
export function choicesFrom(model, f, recs = null) {
  if ((f.type !== 'ref' && f.type !== 'refs') || (f.among && !recs?.length)) return null;
  const t = named(model, f.scope || model.top, f.of);
  if (!t || !t.records.length) return null;
  // ref player where side = team: those each of these may point at where it is, and what it does.
  let may = null;
  if (f.among) { may = new Set(); for (const r of recs) { for (const x of mayPoint(model, f, r)) may.add(x); const has = String(r.values[f.name] ?? '').split(/\s+/); for (const x of t.records) if (has.includes(x.key) || has.includes(x.id)) may.add(x); } }
  const some = may ? t.records.filter((r) => may.has(r)) : t.records, own = t.order?.find((o) => o?.by.length)?.by;
  if (!some.length || some.length > 60) return null;
  const all = own ? inOrder(model, t, some, own) : some;
  const list = all.map((r) => ({ value: r.key || r.id, id: r.id, label: titleOf(r).replace(/[;|{}]/g, ' ').trim() }));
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

// A promise of something else that this change would break: a table of six with a
// seventh guest sat at it. Looked for only where a promise reads what has changed.
export function breaksElsewhere(model, g, p) {
  if (!p || p.refused || p.unchanged || p.look || !p.ops?.length || g?.do === 'type' || g?.link) return null;
  const far = farRules(model);
  if (!far.length) return null;
  const touched = new Set([...Object.keys(p.changes || {}), ...(p.lists || []), ...p.ops.filter((op) => op.type === 'setAttr').map((op) => op.name.replace(/^data-/, ''))]);
  return far.some((reads) => [...touched].some((n) => reads.has(n))) ? breaksBetween(model, readModel(withOps(model.root, p.ops), { me: model.me }), true)?.says || null : null;
}
// What each promise reads that is not on its own item, through what is worked out.
function farRules(model) {
  if (model.far) return model.far;
  const calcs = new Map(), rules = new Map(), names = (ast, out = new Set()) => {
    if (!ast || typeof ast !== 'object') return out;
    if (ast.k === 'name' || ast.k === 'agg') for (const w of String(ast.k === 'agg' ? ast.path : ast.v).split('.')) out.add(w);
    if (ast.k === 'agg' || (ast.k === 'name' && ast.v.includes('.'))) out.add('.');
    for (const x of [ast.l, ast.r, ast.e, ast.where, ast.series?.from, ast.series?.to, ...(ast.args || [])]) names(x, out);
    return out;
  };
  const kinds = new Set();
  for (const c of allCollections(model)) {
    const by = `${c.path || c.name}|${c.kind || ''}`;
    if (kinds.has(by)) continue;
    kinds.add(by);
    for (const f of c.schema.fields.values()) for (const ast of [f.ast, ...(f.byKind?.values() || [])]) if (ast) calcs.set(f.name, names(ast, calcs.get(f.name)));
    for (const r of c.schema.rules) if (r.refuse && r.ast && !r.all) rules.set(`${by}|${r.test}`, { c, reads: names(r.ast) });
  }
  return (model.far = [...rules.values()].map(({ c, reads }) => {
    for (const n of reads) for (const m of calcs.get(n) || []) reads.add(m); // a Set grows as it is walked
    return reads.has('.') || [...reads].some((n) => !c.schema.fields.has(n)) ? reads : null;
  }).filter(Boolean));
}
export function plan(model, g, ctx = {}) {
  const p = planned(model, g, ctx), no = ctx.together ? null : breaksElsewhere(model, g, p);
  if (no) return refused(no);
  if (ctx.together || p.refused || !p.ops.length || p.look || g.link || g.do === 'type') return p;
  return withRest(model, p, ctx);
}
// A change and all that comes of it: clocks and stamps elsewhere, and what happens by itself.
export function withRest(model, p, ctx = {}) {
  let out = p;
  for (const more of [besidesFar, happens]) { const far = more(model, out.ops, ctx); if (far.ops.length) out = { ...out, ops: [...out.ops, ...far.ops], undo: [...far.undo, ...out.undo] }; }
  return out;
}
// What a change leans on goes with it: a change somebody makes on a page where a
// lock was open and an act could be pressed may land after it has shut, and the
// host asks again there (shutNow). One taken back, or put there by a link, asks
// nothing.
function planned(model, g, ctx = {}) {
  const p = planOf(model, g, ctx);
  if (p.refused || p.look || g.link || !p.ops.length) return p;
  const can = g.do === 'act' ? actOf(resolveRecord(model, g.record), g.act) : null;
  if (!can?.whenAst && !(model.shuts ??= allCollections(model).some((c) => c.schema.locks?.length || [...c.schema.fields.values()].some((f) => f.lockAst)))) return p;
  const act = g.do === 'act' ? `${ctx.idOf ? ctx.idOf(resolveRecord(model, g.record).el) : resolveRecord(model, g.record).id} ${g.act}` : null;
  const mine = act && looksAt(model, resolveRecord(model, g.record), can, ctx.idOf || ((el) => el.getAttribute('data-marble-id')));
  return { ...p, ops: p.ops.map((op) => (act ? { ...op, asks: act, ...(mine.length ? { mine } : {}) } : op.asks ? op : { ...op, asks: true })) };
}
// What an act waits for may be something only the one who presses it sees (what
// they typed in a box of their own, which one they have open). That goes with the
// change: somebody else's box being empty by now says nothing about theirs.
function looksAt(model, rec, act, idOf) {
  const out = new Map(), been = new Set();
  const go = (ast, r, depth = 0) => reads(ast, (n) => {
    if (n.k !== 'name' || depth > 12) return false;
    let [head, next] = String(n.v).split('.'), on = r;
    if (head === 'parent') { on = around(model, r); head = next; }
    while (on && !hasField(on, head)) on = around(model, on);
    const f = on?.coll.schema.fields.get(head), key = f && `${idOf(on.el)} ${head}`;
    if (!f || been.has(key)) return false;
    been.add(key);
    if (f.look) { if (!on.words?.[head]) out.set(key, [idOf(on.el), `data-${head}`, on.el.getAttribute(`data-${head}`)]); } else if (f.ast) go(f.ast, on, depth + 1);
    return false;
  });
  for (const ast of [act.whenAst, ...(act.sets || []).map((s) => s.list && { k: 'name', v: s.list })]) if (ast) go(ast, rec);
  return [...out.values()];
}
const asSeen = (model, op) => (Array.isArray(op.mine) && op.mine.length ? readModel(withOps(model.root, op.mine.map(([id, name, value]) => ({ type: 'setAttr', id, name, value: value ?? null }))), { me: model.me }) : model);
// Why a change that could be made where it was made cannot be made here, in the
// page's own words, or null.
export function shutNow(model, op) {
  model = asSeen(model, op);
  const at = (id) => (id ? model.root.querySelector(`[data-marble-id="${id}"]`) : null);
  if (typeof op.asks === 'string') {
    const i = op.asks.lastIndexOf(' '), rec = recordOf(model, at(op.asks.slice(0, i)));
    return rec && actOf(rec, op.asks.slice(i + 1)) ? cannot(model, rec, op.asks.slice(i + 1)) || lockedNow(model, rec, null, op.asks.slice(i + 1)) : null;
  }
  if (!op.asks) return null;
  if (op.type === 'insert') { const c = collectionOf(model, at(op.parentId)); return c ? lockedList(c, model) : null; }
  const el = at(op.id), rec = el ? recordOf(model, el) : null;
  if (!rec) return null;
  if (op.type === 'remove' || op.type === 'move') return rec.el === el && !rec.coll.single ? lockedList(rec.coll, model) : null;
  const name = op.type === 'setAttr' ? (rec.el === el && /^data-(?!marble-)/.test(op.name) ? op.name.slice(5) : null) : Object.keys(rec.words).find((n) => rec.words[n] === el);
  const f = name ? rec.coll.schema.fields.get(name) : null;
  return f ? lockedNow(model, rec, f) : null;
}
// up-next.agent = me: the act was about the one that was next when it was pressed. When
// somebody has taken that one meanwhile, this press took nothing.
export function goneBy(model, op) {
  if (typeof op.asks !== 'string' || op.type !== 'setAttr') return null;
  model = asSeen(model, op);
  const at = (id) => (id ? model.root.querySelector(`[data-marble-id="${id}"]`) : null);
  const i = op.asks.lastIndexOf(' '), rec = recordOf(model, at(op.asks.slice(0, i))), act = rec && actOf(rec, op.asks.slice(i + 1)), el = act && at(op.id), to = el && recordOf(model, el);
  if (!to || to === rec) return null;
  for (const s of act.sets) {
    if (!s.list || s.list.includes('.')) continue;
    let f = null; for (let r = rec; r && !f; r = around(model, r)) { const g = r.coll.schema.fields.get(s.list); if (g?.ast && g.type === 'ref') f = { g, r }; }
    if (!f || to.coll.kind !== named(model, f.g.scope || rec.coll.scope, f.g.of)?.kind) continue;
    if (!pointedList(model, f.r, f.g.name).records.some((x) => x.el === to.el)) return 'Somebody else got there first';
  }
  return null;
}
function planOf(model, g, ctx = {}) {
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
    ops.push({ type: 'setAttr', id, name: a, value, ...(g.sums?.has(f.name) && r === rec ? { sum: true } : f.latest || f.runs || f.clockOf || (f.stamped && f.type !== 'ref' && f.type !== 'string') ? { last: true } : SETS.has(f.type) ? { set: true } : {}) });
    undo.unshift({ type: 'setAttr', id, name: a, value: prior });
  };

  // Turned off because it is on somewhere else now, and moved if its place was
  // for the ones that are on.
  const setOff = (r, f, v) => { setScalar(r, f, v); for (const [k, x] of besides(model, r.coll, r, { rec: r, values: { [f.name]: v } }, { [f.name]: v }, now, ctx.me ?? model.me)) setScalar(r, r.coll.schema.fields.get(k), x); placeAfter(model, r.coll, r, { rec: r, values: { [f.name]: v } }, ops, undo, idOf); };

  // Every item of a list that answers: set the same way, or taken out.
  if (g.do === 'each') {
    const to = resolveCollection(model, g.collection), asker = g.by ? scopeFor(model, g.by) : null;
    const hit = to.records.filter((r) => { if (!g.where) return true; try { const s = scopeFor(model, r); return truthy(evaluate(g.where, asker ? { ...s, up: s.parent, parent: asker } : s)); } catch { return false; } });
    // works.x = even: each gets its own.
    const own = (r) => { const s = scopeFor(model, r); return plainOf(evaluate(g.own.ast, { ...s, up: s.parent, parent: asker }), r.coll.schema.fields.get(g.own.field), model); };
    return asOne(model, hit.map((r) => (g.remove ? { do: 'remove', record: r } : g.toggle ? { do: 'toggle', record: r, field: g.toggle } : { do: 'set', record: r, values: g.own ? { ...g.values, [g.own.field]: own(r) } : g.values, ...(g.sums ? { sums: g.sums } : {}), ...(g.act ? { act: g.act } : {}), ...(g.of ? { of: g.of } : {}) })), ctx);
  }
  // Steps that come down to setting values.
  if (g.do === 'cycle') {
    const f = rec && coll.schema.fields.get(g.field);
    if (!f) throw new Error(`"${coll.name}" has no field "${g.field}"`);
    const steps = g.through?.length ? g.through.map(String) : f.type === 'toggle' ? [null, ''] : f.options.length ? f.options.map((o) => o.value) : NUMERIC.has(f.type) && f.min !== null && f.max !== null ? Array.from({ length: Math.min(200, Math.floor((f.max - f.min) / (f.step || 1)) + 1) }, (_, i) => String(+f.min + i * (f.step || 1))) : null;
    if (!steps) throw new Error(`"${f.name}" has no options to step through (cycle ${f.name} 1 2 3)`);
    g = { do: 'set', record: rec, field: g.field, value: steps[(steps.indexOf(rec.values[f.name]) + 1) % steps.length] };
  } else if (g.do === 'act') {
    const named = rec && actOf(rec, g.act), act = named && ctx.itself ? { ...named, once: true } : named;
    if (!act) throw new Error(`"${coll.kind || coll.name}" declares no act "${g.act}"`);
    const shut = cannot(model, rec, act.name);
    if (shut) return refused(shut);
    const values = {}, sums = new Set();
    // What it sets on a part around it goes in the same step.
    const ups = new Map(), upSums = new Map();
    const lists = [];
    for (const s of setsNow(model, rec, act)) {
      if (s.self) { if (coll.single) throw new Error(`the act "${act.name}" removes this part, and it is not in a list`); lists.push({ do: 'remove', record: rec }); continue; }
      if (s.add) {
        const into = listsInto(model, rec, s.list);
        if (!into || into.some(({ to }) => !to?.containers?.length)) throw new Error(`the act "${act.name}" adds to "${s.list}", and there is no such list here`);
        const at = scopeFor(model, rec), lastOf = (k, src, ast, from, to) => (src === 'added' && !knows(model, rec, 'added') ? JUST : plainOf(ast?.same ? evaluate({ k: 'name', v: k }, from) : evaluate(ast, from), to.schema.fields.get(k) || {}, model));
        // add shopping what=title for each ingredients where missing: one for each of them.
        if (s.each) {
          const src = listOver(model, rec, s.each.list);
          if (!src) throw new Error(`the act "${act.name}" adds one for each of "${s.each.list}", and there is no such list here`);
          for (const r of src.records) {
            const own = scopeFor(model, r), from = { ...own, up: own.parent, parent: at };
            try { if (s.each.ast && !truthy(evaluate(s.each.ast, from))) continue; } catch { continue; }
            // add teams.scores for each teams: in the scores of that team.
            for (const { to } of s.list.startsWith(`${s.each.list}.`) ? into.filter((x) => x.of?.el === r.el) : into) lists.push({ do: 'add', collection: to, act: act.name, each: true, once: act.once ? `${act.name} ${rec.id ?? ''} ${r.id ?? ''}` : null, ...(s.kind ? { kind: s.kind } : {}), values: Object.fromEntries(s.given.map(([k, x, ast]) => [k, lastOf(k, x, ast, from, to)])) });
          }
          continue;
        }
        for (const { to, of } of into) lists.push({ do: 'add', collection: to, act: act.name, ...(into.length > 1 ? { each: true } : {}), ...(act.once ? { once: `${act.name} ${rec.id ?? ''}` } : {}), ...(s.kind ? { kind: s.kind } : {}), values: Object.fromEntries(s.given.map(([k, x, ast]) => [k, lastOf(k, x, ast, at, to)])) });
        continue;
      }
      if (s.list) {
        const to = listOver(model, rec, s.list);
        if (!to) throw new Error(`the act "${act.name}" changes "${s.list}", and there is no such list here`);
        const v = s.ast && !s.own ? plainOf(evaluate(s.ast, scopeFor(model, rec)), to.schema.fields.get(s.at), model) : null, f = to.schema.fields.get(s.at);
        lists.push({ do: 'each', collection: to, act: act.name, where: s.whereAst, by: rec, of: rec, ...(s.remove ? { remove: true } : { values: { [s.at]: v } }), ...(s.own ? { own: { field: s.at, ast: s.own } } : {}), ...(f && !act.once && NUMERIC.has(f.type) && (addsTo(s.own, s.at) || (!s.own && addsTo(s.ast, `${s.list}.${s.at}`))) ? { sums: new Set([s.at]) } : {}) });
        continue;
      }
      if (s.up) {
        let on = around(model, rec);
        for (let n = s.up === true ? 0 : s.up - 1; on && n > 0; n -= 1) on = around(model, on);
        while (on && !(on.coll.schema.fields.has(s.field) && isOf(on, on.coll.schema.fields.get(s.field)))) on = around(model, on);
        if (!on && coll.schema.fields.has(s.field)) on = rec;
        if (!on) throw new Error(`the act "${act.name}" sets "${s.field}", and nothing around it has that value`);
        if (!ups.has(on)) ups.set(on, {});
        if (!act.once && [s.field, `parent.${s.field}`].some((n) => addsTo(s.ast, n)) && NUMERIC.has(on.coll.schema.fields.get(s.field).type)) { if (!upSums.has(on)) upSums.set(on, new Set()); upSums.get(on).add(s.field); }
        ups.get(on)[s.field] = s.expr === 'added' && act.sets.some((x) => x.add) && !knows(model, rec, 'added') ? JUST : plainOf(s.ast ? evaluate(s.ast, scopeFor(model, rec)) : null, on.coll.schema.fields.get(s.field), model);
        continue;
      }
      if (!act.once && addsTo(s.ast, s.field) && NUMERIC.has(coll.schema.fields.get(s.field).type)) sums.add(s.field);
      const v = s.ast ? evaluate(s.ast, scopeFor(model, rec)) : null;
      values[s.field] = s.expr === 'added' && act.sets.some((x) => x.add) && !knows(model, rec, 'added') ? JUST : plainOf(v, coll.schema.fields.get(s.field), model);
    }
    if (ups.size || lists.length) return asOne(model, [...lists.filter((l) => l.do === 'add'), ...(Object.keys(values).length ? [{ do: 'set', record: rec, values, act: act.name, sums }] : []), ...[...ups].map(([on, v]) => ({ do: 'set', record: on, values: v, act: act.name, ...(upSums.has(on) ? { sums: upSums.get(on) } : {}) })), ...lists.filter((l) => l.do !== 'add')], ctx);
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
      if (fieldFor(rec, f).calc || TYPES[f.type] === 'worked') return refused(`${f.label} is worked out, so nobody sets it`);
      if (!isOf(rec, f)) throw new Error(`a ${rec.kind} has no field "${name}"`);
      if (!g.link) { const shut = lockedNow(model, rec, f, g.act, g.of); if (shut) return refused(shut); }
      if (!g.link) { const says = follows(rec.el, f.name) || fromFile(coll, f.name); if (says) return refused(says); }
      if (TYPES[f.type] === 'records') throw new Error(`set cannot change ${f.type} field "${f.name}"`);
      if (g.do === 'toggle' && SETS.has(f.type) && g.value === null) return refused('This page does not know who you are, so there is nobody to add');
      let value;
      try { value = g.do === 'toggle' && g.value !== undefined && SETS.has(f.type) ? normalize(f, inOrOut(rec.values[f.name], g.value)) : g.do === 'toggle' && g.value !== undefined && f.type !== 'toggle' ? (String(rec.values[f.name] ?? '') === String(normalize(f, g.value) ?? '') ? null : normalize(f, g.value)) : g.do === 'toggle' ? (rec.values[f.name] === null ? '' : null) : normalize(f, given); }
      catch (e) { return refused(e.message); }
      const before = g.from !== undefined && TYPES[f.type] === 'words' ? g.from : rec.values[f.name];
      const lim = coll.v2 ? limitsOf(model, rec, f, overrides) : f, out = coll.v2 ? outOfRange(lim, value) : null;
      if (out && !outOfRange(lim, before)) return refused(out);
      if (before === value || (TYPES[f.type] === 'words' && (before ?? '') === (value ?? ''))) continue;
      overrides.values[f.name] = value;
      const away = g.link ? null : pointsAway(model, f, rec, overrides, value, before);
      if (away) return refused(away);
      steps.push({ f, before, value });
    }
    if (!steps.length) return { ops: [], undo: [], refused: false, unchanged: true };
    for (const step of steps) {
      const { f, before, value } = step;
      // `one`: turning it on here turns it off where it was.
      step.others = f.type === 'toggle' && f.one && value !== null ? coll.records.filter((x) => x !== rec && x.values[f.name] !== null) : [];
      const refusal = rulesRefuse(model, coll, rec, overrides, f, before, value, step.others, false, false, ctx.later);
      if (refusal) return refused(refusal);
    }
    const said = [], offs = [];
    for (const { f, before, value, others } of steps) {
      if (TYPES[f.type] === 'words') {
        const w = rec.words[f.name];
        if (!w && coll.v2) setScalar(rec, f, value === '' ? null : value);
        else if (!w) {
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
    if (coll.v2) for (const [k, v] of besides(model, coll, rec, overrides, { ...overrides.values, ...(g.values || {}) }, now, ctx.me ?? model.me)) { const f = coll.schema.fields.get(k); if (!f.clockOf && !f.runs) changes[k] = [rec.values[k], v]; overrides.values[k] = v; if (TYPES[f.type] === 'words') { const w = rec.words[k]; if (w) { const id = idOf(w); ops.push({ type: 'setText', id, text: v ?? '' }); undo.unshift({ type: 'setText', id, text: w.textContent }); } } else setScalar(rec, f, v); }
    what = said.join('; ');
    // Where the record sits can follow its values.
    placeAfter(model, coll, rec, overrides, ops, undo, idOf);
    for (const [o, f] of offs) setOff(o, f, null);
  } else if (g.do === 'add') {
    if (coll.single) throw new Error('add needs a list');
    const shut = lockedList(coll, model); if (shut) return refused(shut);
    const made = coll.kinds ? kindWanted(coll, g) : null;
    // A part made elsewhere joining the list (a paste) brings its own values.
    const values = { ...(g.el ? valuesOf(model, coll, g.el) : {}), ...(g.values || {}) };
    // What it left empty stays empty: a copy says the same as the original.
    if (g.el) for (const f of coll.schema.fields.values()) if (!f.calc && TYPES[f.type] === 'scalar' && values[f.name] === undefined) values[f.name] = null;
    const container = pickContainer(model, coll, g.container, values);
    if (g.el) for (const [k, v] of Object.entries(whereValues(coll, container, ghostRecord(coll, values, null), model))) values[k] = v;
    // Defaults: what the gesture gives, the container's where, the first option.
    seedFromWhere(coll, container, values, null, model);
    for (const g0 of coll.schema.fields.values()) {
      const f = fieldFor({ kind: made }, g0);
      if (values[f.name] !== undefined || f.calc || !isOf({ kind: made }, g0)) continue;
      if (f.startsBy) continue;
      if (f.default !== null) { const v = defaultOf(f, ctx.me ?? model.me, now, model); if (v !== null) values[f.name] = v; continue; }
      if (f.type === 'choice' && f.options.length && !f.none) values[f.name] = f.options[0].value;
    }
    const normalized = {};
    try { for (const [k, v] of Object.entries(values)) { const f = coll.schema.fields.get(k); if (!f || !isOf({ kind: made }, f)) { if (f) continue; throw new Error(`"${coll.name}" has no field "${k}"`); } if (f.calc) throw new Error(`${f.label} is worked out, so nobody sets it`); normalized[k] = normalize(f, v); } }
    catch (e) { return refused(e.message); }
    if (coll.v2) for (const [k, v] of Object.entries(normalized)) { const f = fieldFor({ kind: made }, coll.schema.fields.get(k)), out = outOfRange(f.minBy || f.maxBy ? limitsOf(model, ghostRecord(coll, normalized, null, made), f) : f, v); if (out) return refused(out); }
    // One of each, or an act that is done once: its name comes from what it is.
    const per = g.el ? null : onePer(coll).find((group) => !coll.schema.unique.includes(group) && group.every((n) => String(normalized[n] ?? '') !== '')), list = container ? idOf(container) : null;
    const name = list && (per ? sameName(list, ...per.flatMap((n) => [n, normalized[n]])) : g.once ? sameName(list, g.once, coll.records.length, coll.records.at(-1)?.id) : null), once = Boolean(name) && !model.root.querySelector?.(`[data-marble-id^="${name}"]`);
    let nth = 0; const mint = once ? () => `${name}-${(nth += 1)}` : newId;
    const key = coll.schema.key || coll.pointedAt ? mintKey(coll, g.key || g.el?.getAttribute('data-marble-key') || (once ? name : null)) : null;
    if (!g.el && coll.v2) { const like = ghostRecord(coll, normalized, key, made); for (const [k, v] of besides(model, coll, like, { add: { coll, rec: like } }, normalized, now, ctx.me ?? model.me, true)) if (v !== null) normalized[k] = v; }
    const ghost = ghostRecord(coll, normalized, key, made);
    if (!g.el) for (const [k, v] of Object.entries(normalized)) { const away = pointsAway(model, fieldFor({ kind: made }, coll.schema.fields.get(k)), ghost, { add: { coll, rec: ghost } }, v, null); if (away) return refused(away); }
    const refusal = rulesRefuse(model, coll, ghost, { add: { coll, rec: ghost } }, null, null, null, [], new Set(Object.keys(g.values || {})), false, ctx.later);
    if (refusal) return refused(refusal);
    const shutOut = g.container && notHere(model, coll, container, ghost, { add: { coll, rec: ghost } });
    if (shutOut && g.el) return refused(shutOut);
    const built = g.el ? joined(coll, g.el, normalized, key, newId) : buildRecordHTML(model, coll, normalized, key, mint, made);
    const before = g.before ? resolveRecord(model, g.before) : null;
    const parentId = idOf(container);
    const beforeId = before ? idOf(before.el) : afterLastRecord(coll, container, idOf);
    ops.push({ type: 'insert', parentId, beforeId, html: built.html, ...(once ? { once: true } : {}) });
    undo.unshift({ type: 'remove', id: built.id });
    onlyHere(coll, null, normalized, setOff);
    what = 'Added';
    ctx.__added = { id: built.id, key };
  } else if (g.do === 'copy') {
    // The same again, beside it: its words, its values and its lists, under names of their own.
    if (!rec || coll.single) throw new Error('copy needs an item of a list');
    const next = ownerContainer(rec.el) && !ordered(coll, rec) ? nextRecord(coll, rec) : null;
    return planOf(model, { do: 'add', collection: coll, container: ownerContainer(rec.el), before: next, el: twinOf(rec.el), values: g.values || {} }, ctx);
  } else if (g.do === 'remove') {
    if (!rec) throw new Error('remove needs a record');
    const shut = lockedList(coll, model) || (!g.link && coll.v2 && !has(rec.el, LINK) ? follows(rec.el, '') : null); if (shut) return refused(shut);
    const refusal = rulesRefuse(model, coll, rec, { remove: rec }, null, null, null, [], false, true, ctx.later);
    if (refusal) return refused(refusal);
    // What points at it points at nothing now, or is why it cannot go.
    const gone = (r) => [...(ctx.gone || [])].some((x) => x === r || x.el?.contains?.(r.el)), uses = coll.v2 && !g.link ? pointingAt(model, rec).filter((u) => !gone(u.r)) : [];
    (ctx = { ...ctx, gone: ctx.gone || new Set() }).gone.add(rec);
    // What only makes sense with it goes with it: spot: ref spot, removed with it.
    for (const u of uses.filter((x) => x.f.withIt)) {
      if (gone(u.r)) continue;
      const p = planOf(model, { do: 'remove', record: u.r }, { ...ctx, idOf });
      if (p.refused) return p;
      ops.push(...p.ops); undo.unshift(...p.undo);
    }
    for (let i = uses.length - 1; i >= 0; i -= 1) if (uses[i].f.withIt) uses.splice(i, 1);
    const must = uses.filter((u) => u.f.required);
    if (must.length) return refused(`${titleOf(rec) || 'This'} is used by ${sayCount(must)}`);
    for (const u of uses) setScalar(u.r, u.f, String(u.r.values[u.f.name]).split(/\s+/).filter((k) => k !== rec.key && k !== rec.id).join(' ') || null);
    const id = idOf(rec.el);
    const parentId = idOf(rec.el.parentElement);
    const next = nextAddressed(rec.el);
    ops.push({ type: 'remove', id });
    undo.unshift({ type: 'insert', parentId, beforeId: next ? next.getAttribute('data-marble-id') : null, html: fileHTML(rec.el) });
    what = 'Removed';
  } else if (g.do === 'move') {
    if (!rec) throw new Error('move needs a record');
    if (coll.single) throw new Error('a part on its own has no list to move in');
    const shut = lockedList(coll, model); if (shut) return refused(shut);
    // Another list that takes this kind: a card in another column's own cards.
    const other = g.container && typeof g.container !== 'string' && !coll.containers.includes(g.container) ? collectionOf(model, g.container) : null;
    if (other) {
      if (!takesKind(other, rec.kind)) throw new Error(`"${other.name}" does not hold ${rec.kind || 'this'}`);
      const no = lockedList(other, model); if (no) return refused(no);
      const at = other.containers.indexOf(g.container), set = { ...(other.where[at]?.ast ? inPlace(model, other, other.where[at].ast, rec, other.parentRec, g.container) || {} : {}), ...(g.set || {}) };
      const p = Object.keys(set).length ? planOf(model, { do: 'set', record: rec, values: set }, { ...ctx, idOf }) : null;
      if (p?.refused) return p;
      const mine = p ? p.ops.filter((o) => o.type !== 'move') : [], back = p ? p.undo.filter((o) => o.type !== 'move') : [];
      const before = g.before ? resolveRecord(model, g.before) : null, id = idOf(rec.el), next = nextAddressed(rec.el);
      const ends = [...mine, { type: 'move', id, parentId: idOf(g.container), beforeId: before ? idOf(before.el) : afterLastRecord(other, g.container, idOf) }];
      const broke = breaksTogether(model, ends);
      if (broke) return refused(broke);
      return { ops: ends, undo: [{ type: 'move', id, parentId: idOf(rec.el.parentElement), beforeId: next ? next.getAttribute('data-marble-id') : null }, ...back], look: false, refused: false, what: 'Moved', changes: p?.changes || {}, lists: [coll.name, other.name], added: null, why: ctx.why || null };
    }
    const fixed = ordered(coll, rec), into = g.container && typeof g.container !== 'string' ? g.container : rec.el.parentElement;
    if (fixed && !g.set && into === ownerContainer(rec.el)) return refused(sayKept(coll, fixed));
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
      const still = lockedNow(model, rec, f); if (still) return refused(still);
      const refusal = rulesRefuse(model, coll, rec, overrides, f, rec.values[k], v, [], false, false, ctx.later);
      if (refusal) return refused(refusal);
    }
    const shutOut = ti >= 0 && ownerContainer(rec.el) !== target ? notHere(model, coll, target, rec, overrides) : null;
    if (shutOut) return refused(shutOut);
    for (const [k, v] of Object.entries(overrides.values)) { const f = coll.schema.fields.get(k); if (rec.values[k] === v) continue; changes[k] = [rec.values[k], v]; setScalar(rec, f, v); }
    if (coll.v2 && Object.keys(overrides.values).length) for (const [k, v] of besides(model, coll, rec, overrides, overrides.values, now, ctx.me ?? model.me)) { const f = coll.schema.fields.get(k); if (TYPES[f.type] === 'scalar') setScalar(rec, f, v); }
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
  const lists = /^(?:add|remove|move)$/.test(g.do) ? [coll.name, coll.field, ...Object.keys(rec?.sub || {})].filter(Boolean) : [];
  return { ops: look ? ops.map((op) => ({ ...op, look: true })) : ops, undo, look, refused: false, what, changes, lists, added: ctx.__added || null, why: ctx.why || null };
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
// toggle liked-by=me: put in where it was not, and taken out where it was.
export const SETS = new Set(['tags', 'refs', 'dates']);
const inOrOut = (was, one) => { const l = String(was ?? '').split(/\s+/).filter(Boolean), v = String(one ?? ''); return !v ? l.join(' ') : (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]).join(' ') || null; };
// The first name a test reads that is not a value kept on the part itself.
function notOwn(ast, coll, seen = new Set()) {
  if (!ast || typeof ast !== 'object') return null;
  if (ast.k === 'agg') return ast.path;
  if (ast.k === 'name') {
    const f = coll.schema.fields.get(ast.v);
    if (!f) return ast.v.includes('.') || !coll.schema.fields.size ? ast.v : f === undefined && !/^(yes|no|none)$/.test(ast.v) && ![...coll.schema.fields.values()].some((x) => x.options?.some((o) => o.value === ast.v)) ? ast.v : null;
    if (!f.ast || seen.has(f.name)) return isList(f) ? f.name : null;
    seen.add(f.name);
    return notOwn(f.ast, coll, seen);
  }
  for (const x of [ast.l, ast.r, ast.e, ast.where, ...(ast.args || [])]) { const o = notOwn(x, coll, seen); if (o) return o; }
  return null;
}
function outOfRange(f, v) {
  if (f.type === 'duration' && v !== null && v !== undefined) { const n = readSpan(v); return f.min !== null && n < +f.min ? `${f.label} is at least ${saySpan(+f.min)}` : f.max !== null && n > +f.max ? `${f.label} is at most ${saySpan(+f.max)}` : null; }
  if (f.type === 'time' && v) { const lo = f.min && v < f.min, hi = f.max && v > f.max; return !lo && !hi ? null : f.min && f.max ? `${f.label} goes from ${f.min} to ${f.max}` : lo ? `${f.label} is at the earliest ${f.min}` : `${f.label} is at the latest ${f.max}`; }
  if (f.type === 'date' && v) { const lo = f.min && v < f.min, hi = f.max && v > f.max, d = (x) => display({ type: 'date' }, x); return !lo && !hi ? null : f.min && f.max ? `${f.label} goes from ${d(f.min)} to ${d(f.max)}` : lo ? `${f.label} is at the earliest ${d(f.min)}` : `${f.label} is at the latest ${d(f.max)}`; }
  if (!NUMERIC.has(f.type) || v === null || v === undefined) return null;
  if ((f.min === null || +v >= +f.min) && (f.max === null || +v <= +f.max)) return null;
  const d = (n) => display(f.type === 'rating' ? { type: 'number' } : f, String(n));
  return f.min !== null && f.max !== null ? `${f.label} goes from ${d(f.min)} to ${d(f.max)}` : f.min !== null ? `${f.label} is at least ${d(f.min)}` : `${f.label} is at most ${d(f.max)}`;
}
const wordsOf = (name) => String(name).replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase());
// Why an act cannot be done to this part now, in words, or null when it can.
export function cannot(model, rec, name) {
  const act = actOf(rec, name);
  if (!act?.whenAst || holds(model, act.whenAst, rec)) { for (const s of setsNow(model, rec, act)) { const no = s.add && nowhere(model, rec, s.list); if (no) return no; } return null; }
  // Each condition has its own words, and the first that does not hold says them.
  const why = act.whys?.find((w) => w.ast && !holds(model, w.ast, rec));
  if (why) return why.says || `${wordsOf(act.name)} needs ${sayWhen(why.ast, rec.coll)}`;
  return act.says || `${wordsOf(act.name)} needs ${sayWhen(act.whenAst, rec.coll)}`;
}
// The same for a button that says itself when it can be pressed.
export function cannotPress(model, el) {
  const rec = recordOf(model, el);
  let no = null;
  for (const { test, says } of reasonsOf(el.getAttribute('data-marble-do') || '') || []) {
    let ast; try { ast = literalize(parseExpr(test), rec ? chainAt(model, rec, el) : null, model, rec?.coll.scope || null); } catch { continue; }
    if (!truthy(evaluate(ast, scopeFor(model, rec, null, el)))) { no = { ast, says }; break; }
  }
  if (!no) return null;
  if (no.says) return no.says;
  const { ast } = no;
  const coll = { schema: { fields: { get: (n) => holding(model, el, n)?.coll.schema.fields.get(n) } } };
  return `This needs ${sayWhen(ast, coll)}`;
}
// A "where" a button writes, ready to ask of the items of a list.
export function whereAsked(model, el, coll, text) {
  const rec = recordOf(model, el);
  return literalize(typeof text === 'string' ? parseExpr(text) : text, { fields: coll.schema.fields, up: rec ? chainAt(model, rec, el) : null, asked: true }, model, coll.scope);
}
// What an act waits for, in words: "Settle needs Amount over 0".
const OPS_SAID = { '=': '', '!=': 'not ', '<': 'under ', '>': 'over ', '<=': 'at most ', '>=': 'at least ' };
function sayWhen(ast, coll) {
  const say = (n) => {
    if (n.k === 'and' || n.k === 'or') return `${say(n.l)} ${n.k} ${say(n.r)}`;
    if (n.k === 'not') return n.e.k === 'name' && coll.schema.fields.get(n.e.v)?.type === 'toggle' ? `${say(n.e)} to be no` : `no ${say(n.e)}`;
    // note != none: "Join needs Note to be filled in".
    if (n.k === 'cmp' && (n.op === '!=' || n.op === '=') && n.r.k === 'name' && n.r.v === 'none') { const f = n.l.k === 'name' ? coll.schema.fields.get(n.l.v) : null; return `${say(n.l)} to be ${n.op === '=' ? 'empty' : f && (/^(?:choice|ref|refs)$/.test(f.type)) ? 'chosen' : 'filled in'}`; }
    if (n.k === 'cmp') { const f = n.l.k === 'name' ? coll.schema.fields.get(n.l.v) : null; return `${say(n.l)} ${n.op === '=' ? 'to be ' : ''}${OPS_SAID[n.op]}${(n.r.k === 'str' || n.r.k === 'num') && f ? display(f, String(n.r.v)) || n.r.v : say(n.r)}`; }
    if (n.k === 'name') return coll.schema.fields.get(n.v)?.label || n.v;
    if (n.k === 'agg' && (n.fn === 'any' || n.fn === 'all')) return `${n.fn === 'any' ? 'some' : 'all'} ${n.path.split('.')[0]}${n.where ? ` ${say(n.where)}` : ''}`;
    if (n.k === 'agg') return `${n.fn === 'count' ? 'the number of' : `the ${n.fn} of`} ${n.path.replace(/\./g, ' ')}`;
    if (n.k === 'bin') return `${say(n.l)} ${n.op} ${say(n.r)}`;
    return n.k === 'today' || n.k === 'now' ? n.k : String(n.v ?? n.k);
  };
  return say(ast);
}
function lockedList(coll, model) {
  const f = coll.parentRec?.coll.schema.fields.get(coll.field);
  return f && model ? lockedNow(model, coll.parentRec, f) : f?.locked ? `${f.label} is locked` : null;
}
// Is this value shut now? In words, or null. `locked` always is, `locked when`
// while that holds, and `lock: sent '…'` shuts all of a part and what is in it.
// A part's own acts get past its own locks; that is what they are for.
export function lockedNow(model, rec, f, act = null, of = null) {
  if (!rec?.coll) return null;
  f = fieldFor(rec, f);
  if (f?.locked && !act && (f.locked === true || (f.lockAst && holds(model, f.lockAst, rec)))) return `${f.label} is locked`;
  if (f?.look) return null;
  for (let on = act ? around(model, rec) : rec; on; on = around(model, on)) if (on.el !== of?.el) for (const l of on.coll.schema.locks || []) if (isOf(on, l) && holds(model, l.ast, on)) return l.says;
  return null;
}
// A limit that is another value, as it is now.
export function limitsOf(model, rec, f, overrides = null) {
  f = fieldFor(rec, f);
  if (!f.minBy && !f.maxBy) return f;
  const out = { ...f };
  for (const k of ['min', 'max']) if (f[`${k}ByAst`]) { let v = null; try { v = evaluate(f[`${k}ByAst`], scopeFor(model, rec, overrides)); } catch { v = null; } if (v && typeof v === 'object' && 'iso' in v) v = f.type === 'date' ? v.iso.slice(0, 10) : f.type === 'time' ? v.iso.slice(11, 16) : null; out[k] = typeof v === 'number' || ((f.type === 'time' || f.type === 'date') && typeof v === 'string') ? v : null; }
  return out;
}
// The item that stands for whoever is here, in a list of people.
// Who is looking; in a copy that follows, who it was of: my basket stays mine in
// somebody else's chat.
export const meAt = (model, el) => el?.closest?.('[data-marble-me]')?.getAttribute('data-marble-me') || model.me;
export const meIn = (model, f) => { const me = String(model.me ?? '').toLowerCase(); const r = me && named(model, f.scope, f.of)?.records.find((x) => [x.key, x.id, titleOf(x)].some((v) => String(v ?? '').toLowerCase() === me)); return r ? r.key || r.id : null; };
export const plainOf = (v, f, model = null) => (v === 'none' ? null : f.type === 'ref' && model?.me && v === model.me ? meIn(model, f) : v && typeof v === 'object' ? ('iso' in v ? (f.type === 'date' ? v.iso.slice(0, 10) : f.type === 'time' ? v.iso.slice(11, 16) : v.iso) : null) : f.type === 'duration' && typeof v === 'number' ? saySpan(v) : v);
const kindWanted = (coll, g) => { const k = g.el ? kindOf(g.el) : g.kind || g.values?.kind || coll.kinds[0]; if (g.values && 'kind' in g.values && !coll.schema.fields.has('kind')) { g.values = { ...g.values }; delete g.values.kind; } if (!coll.kinds.includes(k)) throw new Error(`"${coll.name}" holds ${coll.kinds.join(', ')}, not ${k}`); return k; };
function pointingAt(model, rec) {
  const out = [], mine = new Set([rec.key, rec.id].filter(Boolean));
  for (const c of allCollections(model)) for (const f of c.schema.fields.values()) {
    if ((f.type !== 'ref' && f.type !== 'refs') || !c.v2 || named(model, c.scope, f.of) !== rec.coll) continue;
    for (const r of c.records) if (r.el !== rec.el && !rec.el.contains(r.el) && String(r.values[f.name] ?? '').split(/\s+/).some((k) => mine.has(k))) out.push({ r, f });
  }
  return out;
}
const sayCount = (uses) => { const by = new Map(); for (const u of uses) { const k = u.r.coll.single ? u.r.kind : u.r.kind || u.r.coll.name; by.set(k, (by.get(k) || 0) + 1); } return [...by].map(([k, n]) => `${n} ${k.replace(/-/g, ' ')}${n > 1 ? 's' : ''}`).join(' and '); };
function defaultOf(f, me, now, model = null) {
  const d = String(f.default);
  if (d === 'today' && (f.type === 'date' || f.type === 'datetime')) return f.type === 'date' ? now.slice(0, 10) : now;
  if (d === 'now') return f.type === 'time' ? now.slice(11, 16) : now;
  if (d === 'me') return (model && f.type === 'ref' && me ? meIn({ ...model, me }, f) : me) || null;
  return d;
}
// An element as the file holds it: without what only the page draws.
// A control the page gave a range to (min, max, step from the declaration) says
// which of them are the page's.
export const unrange = (n) => { const of = n.getAttribute('data-marble-ranged'); if (of) for (const a of of.split(' ')) n.removeAttribute(a); };
// A button that sets a value, or turns one on, shows whether it is so.
export const drawsPressed = (b) => has(b, 'data-marble-do') && /^\s*(?:set|toggle)\s+[\w-]+(?![\w.-])/.test(b.getAttribute('data-marble-do')) && !/=(?:across|down)\b/.test(b.getAttribute('data-marble-do'));
const DRAWN_ATTRS = ['data-marble-ranged', 'contenteditable', 'spellcheck', 'draggable', 'data-marble-broken', 'data-marble-cannot', 'data-marble-form', 'data-marble-is', 'aria-invalid'];
export function fileHTML(el) {
  const c = el.cloneNode(true);
  sweep(c);
  return c.outerHTML;
}
function sweep(el) {
  for (const t of qsa(el, '[data-marble-transient]')) t.remove();
  for (const n of [el].concat(qsa(el, DRAWN_ATTRS.map((a) => `[${a}]`).join(', ')))) { unrange(n); for (const a of DRAWN_ATTRS) n.removeAttribute(a); }
  for (const b of [el].concat(qsa(el, '[data-marble-do]'))) if (drawsPressed(b)) { b.removeAttribute('aria-pressed'); b.removeAttribute('aria-selected'); }
  for (const n of [el].concat(qsa(el, '[class*="marble-"]'))) {
    const was = n.getAttribute('class');
    if (!was) continue;
    const kept = was.split(/\s+/).filter((c) => c && !c.startsWith('marble-')).join(' ');
    if (kept === was) continue;
    if (kept) n.setAttribute('class', kept); else n.removeAttribute('class');
  }
  for (const n of [el].concat(qsa(el, `[${POINTS}]`))) if (has(n, POINTS)) { n.removeAttribute('points'); n.removeAttribute('d'); }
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
function rulesRefuse(model, coll, rec, overrides, f, before, value, others, adding = false, removing = false, later = false) {
  // Options: limit, to, when.
  if (f && f.type === 'choice' && value !== null) {
    const opt = f.options.find((o) => o.value === value);
    if (opt && !later && opt.limit !== null && opt.limit !== undefined) {
      const n = coll.records.filter((r) => r !== rec && r.values[f.name] === value).length;
      if (n + 1 > opt.limit && n <= opt.limit) return `${opt.label} holds at most ${opt.limit}`;
    }
    const from = f.options.find((o) => o.value === before);
    if (from && from.to && !from.to.includes(value)) return `${from.label} can only go to ${from.to.map((v) => f.options.find((o) => o.value === v)?.label ?? v).join(' or ')}`;
    if (opt && opt.when) { try { if (!holds(model, parseExpr(opt.when), rec, overrides)) return `${opt.label} is not offered while ${opt.when}`; } catch { /* */ } }
  }
  if (adding && !later && coll.schema.fields) {
    for (const ff of coll.schema.fields.values()) if (ff.type === 'choice') {
      const v = rec.values[ff.name]; const opt = ff.options.find((o) => o.value === v);
      if (opt && opt.limit !== null && opt.limit !== undefined) { const n = coll.records.filter((r) => r.values[ff.name] === v).length; if (n + 1 > opt.limit && n <= opt.limit) return `${opt.label} holds at most ${opt.limit}`; }
    }
  }
  // unique
  if (!removing && (adding || !later)) for (const group of onePer(coll)) {
    const tupleOf = (r, vals) => group.map((g) => String((vals && g in vals ? vals[g] : r.values[g]) ?? '')).join('\u0000');
    const touched = adding || (f && group.includes(f.name)) || (overrides?.values && Object.keys(overrides.values).some((k) => group.includes(k)));
    if (!touched) continue;
    const mine = tupleOf(rec, overrides?.values);
    if (group.every((g) => !(overrides?.values && g in overrides.values ? overrides.values[g] : rec.values[g]))) continue;
    const clash = coll.records.find((r) => r !== rec && tupleOf(r) === mine);
    const clashedBefore = !adding && coll.records.some((r) => r !== rec && tupleOf(r) === tupleOf(rec));
    if (clash && !clashedBefore && !coll.schema.unique.includes(group)) return `${titleOf(clash) || 'That'} is here already`;
    if (clash && !clashedBefore) return `"${titleOf(clash) || clash.id}" already has this ${group.join(' and ')}`;
  }
  // Rules with refuse. What is around a new item answers before the item does.
  let after = null;
  for (const rule of coll.schema.rules) {
    if (!rule.refuse || !isOf(rec, rule)) continue;
    try {
      if (rule.all) {
        if (!later && breaks(model, rule.ast, null, overrides)) return rule.says;
      } else if (!removing) {
        // A new record starts empty, to type into: per-record rules mark it
        // rather than keep it from being made. One that is given all a rule
        // asks about, and breaks it, is refused as a change to it would be.
        if (adding) { if (adding instanceof Set && givenAll(coll, rule.ast, rec, adding) && verdict(rule.ast, scopeFor(model, rec, overrides)) === false) after ||= rule.says; continue; }
        if (!later && breaks(model, rule.ast, rec, overrides)) return rule.says;
      }
    } catch { /* an unreadable rule is the validator's to report */ }
  }
  // A rule on the parent (a nested record changing a parent's total).
  if (!later) for (let up = coll.parentRec; up; up = up.parent) {
    for (const rule of up.coll.schema.rules) {
      if (!rule.refuse || rule.all) continue;
      try { if (breaks(model, rule.ast, up, overrides)) return rule.says; } catch { /* */ }
    }
  }
  return after;
}

// Has a new item been given what this asks about: something of it by whoever adds
// it, and nothing of it left empty?
function givenAll(coll, ast, rec, given) {
  const own = new Set(), seen = new Set();
  const walk = (n, inside) => {
    if (!n || typeof n !== 'object') return;
    const name = n.k === 'name' ? (inside ? n.v.match(/^parent\.(.+)$/)?.[1] : n.v)?.split('.')[0] : null, f = name && coll.schema.fields.get(name);
    if (f?.ast) { if (!seen.has(name)) { seen.add(name); walk(f.ast, false); } } else if (f) own.add(f);
    for (const x of [n.l, n.r, n.e, ...(n.args || [])]) walk(x, inside);
    walk(n.where, true);
  };
  walk(ast, false);
  return [...own].some((f) => given.has(f.name)) && [...own].every((f) => f.type === 'toggle' || f.type === 'records' || (rec.values[f.name] !== null && rec.values[f.name] !== undefined && rec.values[f.name] !== ''));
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
export const breaksTogether = (model, ops) => breaksBetween(model, readModel(withOps(model.root, ops), { me: model.me }))?.says || null;
// The same between two readings of a page: the words, and for "only one" the
// field and the items it is on for.
export function breaksBetween(model, after, surely = false) {
  const name = (c) => `${c.parentRec?.id || ''}|${c.path || c.name}`;
  const was = new Map(allCollections(model).map((c) => [name(c), c]));
  const recs = new Map(allRecords(model).map((r) => [r.id, r]));
  const worse = (a, b) => a !== false && (b === false || (!surely && b === null && a === true));
  const judge = (m, rule, r) => { try { return verdict(rule.ast, scopeFor(m, r)); } catch { return null; } };
  for (const c of allCollections(after)) {
    const old = was.get(name(c));
    if (!old) continue;
    for (const [i, rule] of c.schema.rules.entries()) {
      const then = old.schema.rules[i];
      if (!rule.refuse || !then) continue;
      if (rule.all) { if (worse(judge(model, then, null), judge(after, rule, null))) return { says: rule.says }; continue; }
      for (const r of c.records) { const o = recs.get(r.id); if (o && isOf(r, rule) && worse(judge(model, then, o), judge(after, rule, r))) return { says: rule.says }; }
    }
    for (const f of c.schema.fields.values()) {
      const on = (x, v) => x.records.filter((r) => (v === undefined ? r.values[f.name] !== null : r.values[f.name] === v)).length;
      if (f.type === 'toggle' && f.one && on(c) > 1 && on(old) <= 1) return { says: `${f.label} is for one at a time`, one: f, on: c.records.filter((r) => r.values[f.name] !== null) };
      if (f.type === 'choice') for (const o of f.options) if (o.limit !== null && o.limit !== undefined && on(c, o.value) > o.limit && on(old, o.value) <= o.limit) return { says: `${o.label} holds at most ${o.limit}` };
    }
    for (const group of c.schema.unique) {
      const twice = (x) => { const seen = new Set(); return x.records.some((r) => { if (group.every((g) => !r.values[g])) return false; const t = group.map((g) => String(r.values[g] ?? '')).join('\u0000'); return seen.has(t) || !seen.add(t); }); };
      if (twice(c) && !twice(old)) return { says: `Two of them would have the same ${group.join(' and ')}` };
    }
  }
  return null;
}

// A list of an item that has none of its own on the page.
const emptyList = (coll, f, rec) => ({ name: f.name, spelling: coll.spelling, containers: [], parentRec: rec, field: f.name, records: [], seed: null, schema: { declared: true, fields: f.fields || new Map(), unique: [], rules: [], log: null }, where: [], scope: coll.scope, path: f.name, v2: coll.v2, kind: f.list });
export function ghostRecord(coll, values, key, kind = null) {
  const vals = {};
  for (const f of coll.schema.fields.values()) vals[f.name] = values[f.name] ?? (f.type === 'toggle' ? null : TYPES[f.type] === 'words' ? '' : null);
  const rec = { el: null, coll, kind, id: '__new', key, parent: coll.parentRec, values: vals, words: {}, sub: {} };
  // What it has of its own is none yet, whatever else on the page has that name.
  if (coll.v2) for (const f of coll.schema.fields.values()) if (f.type === 'records' && isOf(rec, f)) rec.sub[f.name] = emptyList(coll, f, rec);
  return rec;
}

// What there is one of in a list: stops: list of stop, one per place.
export const onePer = (coll) => { const per = coll.parentRec?.coll.schema.fields.get(coll.field)?.raw?.per; return per ? [...coll.schema.unique, per] : coll.schema.unique; };
// The same name for the same thing wherever it is made, so that two people who
// add it before hearing of each other have added one.
function sameName(...bits) {
  const text = bits.map((b) => String(b ?? '')).join('\u0001');
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) { a = Math.imul(a ^ text.charCodeAt(i), 0x01000193); b = Math.imul(b ^ text.charCodeAt(i), 0x85ebca6b) + i | 0; }
  return `o${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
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
    if (f) { if (f.calc) return; if (f.type === 'toggle') give(f, want); else if (!want && TYPES[f.type] === 'scalar') give(f, null); return; }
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
// What an item has to be given to stand in a place whose "where" is this, asked
// by whoever the place belongs to: day = key, in a day, is that day. Null where
// nothing it could be given would do.
export function inPlace(model, coll, ast, rec, asker = null, el = null, given = {}) {
  const own = (n) => (n.k === 'name' ? coll.schema.fields.get(n.v) : null), out = { ...given };
  const now = () => { const s = scopeFor(model, rec, { rec, values: out }); return asker ? askedBy(s, scopeFor(model, asker, null, el)) : s; };
  const held = (n) => { try { return truthy(evaluate(n, now())); } catch { return false; } };
  const said = (n, f) => { if (n.k === 'name' && f.options.some((o) => o.value === n.v)) return n.v; try { const v = plainOf(evaluate(n, now()), f, model); return v === undefined ? null : v === null ? null : String(v); } catch { return null; } };
  const may = (f) => f && !f.calc && !isList(f);
  const walk = (n, want) => {
    if (held(n) === want) return;
    if (n.k === 'not') { walk(n.e, !want); return; }
    if (n.k === 'and' || n.k === 'or') { if ((n.k === 'and') === want) { walk(n.l, want); walk(n.r, want); } else walk(n.l, want); return; }
    const f = own(n);
    if (f) { if (may(f)) out[f.name] = f.type === 'toggle' ? (want ? '' : null) : want ? undefined : null; return; }
    // has(tags, this one)
    if (n.k === 'fn' && n.fn === 'has' && may(own(n.args[0]))) { const g = own(n.args[0]), v = said(n.args[1], { type: 'string', options: [] }), is = String(out[g.name] ?? rec.values[g.name] ?? '').split(/\s+/).filter((x) => x && x !== v); if (v) out[g.name] = [...is, ...(want ? [v] : [])].join(' ') || null; return; }
    if (n.k !== 'cmp') return;
    const g = own(n.l) || own(n.r), to = own(n.l) ? n.r : n.l;
    if (!may(g)) return;
    const v = said(to, g);
    if (n.op === '=' || n.op === '!=') {
      if ((n.op === '=') === want) out[g.name] = g.type === 'toggle' ? (v === null || /^(?:no|false)$/.test(v) ? null : '') : v;
      else if (g.type === 'choice') { const o = g.options.find((x) => x.value !== v); if (o) out[g.name] = o.value; } else if (!g.required) out[g.name] = null;
    } else if (NUMERIC.has(g.type) || g.type === 'date' || g.type === 'time') out[g.name] = v; // at the edge of it, where that is in it
  };
  if (ast) walk(ast, true);
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return !ast || held(ast) ? out : null;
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
    if (f.calc || f.type === 'records' || TYPES[f.type] === 'worked') continue;
    if (TYPES[f.type] === 'scalar') { if (el.hasAttribute(attrFor(coll, f.name))) out[f.name] = el.getAttribute(attrFor(coll, f.name)); } else {
      const w = qsa(el, `[${FIELD}="${f.name}"]`).find((x) => !isReaderEl(x) && ownerHolderEl(x) === el);
      if (w) out[f.name] = TYPES[f.type] === 'media' ? w.getAttribute('src') || w.getAttribute('href') : f.type === 'long-text' ? richOf(w) : w.textContent;
    }
  }
  return out;
}
// A part as it is, made an item of a list: the values the place gives it, a
// key of its own, and ids it never had.
const nextRecord = (coll, rec) => { for (let n = rec.el.nextElementSibling; n; n = n.nextElementSibling) { const r = coll.records.find((x) => x.el === n); if (r) return r; } return null; };
// A copy of an item, as the file has it. What is in it keeps pointing at what is
// in it: a block that comes after another comes after the copy of that other.
function twinOf(el) {
  const box = el.ownerDocument.createElement('div'); box.innerHTML = fileHTML(el);
  const twin = kids(box)[0] || el.cloneNode(true), names = new Map();
  for (const n of qsa(twin, '[data-marble-key]')) { const k = n.getAttribute('data-marble-key'), to = randomKey(); names.set(k, to); n.setAttribute('data-marble-key', to); }
  if (names.size) for (const n of qsa(twin, '*')) for (const a of [...n.attributes]) if (/^data-(?!marble-)/.test(a.name) && a.value && a.value.split(/\s+/).some((w) => names.has(w))) n.setAttribute(a.name, a.value.split(/\s+/).map((w) => names.get(w) || w).join(' '));
  return twin;
}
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
  // A new one is what it starts as, wherever it is made: waiting, not in the first list of the page.
  const starts = {};
  if (!rec && coll.v2) for (const f of coll.schema.fields.values()) if (values[f.name] === undefined && !f.calc && !f.startsBy) { const v = f.default !== null ? defaultOf(f, model.me, nowStamp(), model) : f.type === 'choice' && f.options.length && !f.none ? f.options[0].value : null; if (v !== null && v !== undefined) starts[f.name] = v; }
  const ghost = ghostRecord(coll, { ...starts, ...values }, null);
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
function buildRecordHTML(model, coll, values, key, newId, made = null) {
  const proto = (made && (coll.seeds.get(made) || [...coll.records].reverse().find((x) => x.kind === made)?.el)) || coll.seed || coll.records[coll.records.length - 1]?.el || null;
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
  // What a template's own lists are written with is what a new one starts with.
  if (!(coll.v2 && coll.seed && proto === coll.seed)) for (const c of recordsIn(el)) c.remove();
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
    if (f.calc || (made && !isOf({ kind: made }, f))) continue;
    if (kind === 'scalar') {
      if (v !== null && v !== undefined) el.setAttribute(attrFor(coll, f.name), v);
    } else if (kind === 'words') {
      let w = fieldsEls.find((x) => x.getAttribute(fieldAttr(coll)) === f.name);
      if (!w && v && coll.v2) el.setAttribute(attrFor(coll, f.name), v);
      else if (!w && v) { w = model.doc.createElement('span'); w.setAttribute(fieldAttr(coll), f.name); el.appendChild(w); }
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

const stampAt = (t) => { const d = new Date(t); return sayStamp(d); };
function nowStamp() {
  return globalThis.__dpNow || sayStamp(new Date());
}
function sayStamp(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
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
      for (const any of coll.schema.fields.values()) {
        const f = fieldFor(r, any);
        if (f.type === 'records') { values[f.name] = r.sub[f.name] ? one(r.sub[f.name]).records : []; continue; }
        if (TYPES[f.type] === 'worked') { const s = scopeFor(model, r); const v = s.calcs?.[f.name]?.(s); values[f.name] = (v?.collection?.items || []).map((x) => x.key ?? x.id); continue; }
        if (f.calc) { try { values[f.name] = calc(model, f.ast, r); } catch { values[f.name] = null; } continue; }
        if (f.type === 'toggle') { values[f.name] = r.values[f.name] !== null; continue; }
        values[f.name] = r.values[f.name] ?? null;
      }
      return { id: r.id, ...(r.key ? { key: r.key } : {}), ...values };
    }),
  });
  return Object.fromEntries(model.list.map((c) => [c.path || c.name, one(c)]));
}
