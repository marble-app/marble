// DPML expressions: the one small language behind `calc` (a value worked out
// from a record or the page), `when` (show a part only while it holds) and
// `where` (which records count). Both kits run this same grammar; the web kit
// inlines this file, and the Swift kit ports it and is checked against it.
//
//   status = done and owner != "Ada Kim"        comparisons, and / or / not, !field
//   qty * price                                 arithmetic on a record's numbers
//   sum(options.price where picked)             sum count avg min max over nested records
//   count(#buy where !got) = 0                  …or over a collection on the page
//   contacted < today - 14                      dates: today, date ± days, date - date = days
//   amount * parent.servings / parent.base      a nested record reads its parent's fields
//   streak(done)   round(x, 2)   if(c, a, b)    a few functions
//   who = me   opened < now                     2.3: the person using the app; the time now
//   title contains find                         is one in the other, whatever the capitals
//   overlap(tags, #recipes.open.tags)           2.3: likeness; contains, distance, minutes
//   sum(B2:B9) * C1                             2.3: in a dp-sheet, cells and ranges by A1
//
// A space means nothing but where one word ends. What an expression says is in
// its names, its signs and a few words of its own (and, or, not, where,
// contains). A bare word that is not a field is a literal. Two terms with
// nothing between them are read as joined by `and`, for the old where spelling
// (`status=done !got`); it is marked, so that a check can ask for the word.

import { readSpan } from './decl.js';

const DAY = 86400000;
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}(T[\d:]+)?$/.test(s);
const dayOf = (s) => Math.floor(Date.parse(s.slice(0, 10) + 'T00:00:00Z') / DAY);
const isoOf = (d) => new Date(d * DAY).toISOString().slice(0, 10);
export const todayDay = () => { const n = new Date(); return Math.floor(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / DAY); };
// 2.3: a datetime also knows its minute (minutes since 1970-01-01T00:00, read
// as written, with no zone), so two times on one day compare by the clock.
const minOf = (s) => { const m = String(s).match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/); return m ? dayOf(m[1]) * 1440 + +m[2] * 60 + +m[3] : null; };
const pad2 = (n) => String(n).padStart(2, '0');
// Tests pin the clock with globalThis.__dpNow = 'YYYY-MM-DDTHH:MM'.
export const nowIso = () => { if (globalThis.__dpNow) return globalThis.__dpNow; const n = new Date(); return `${n.getFullYear()}-${pad2(n.getMonth() + 1)}-${pad2(n.getDate())}T${pad2(n.getHours())}:${pad2(n.getMinutes())}:${pad2(n.getSeconds())}`; };
const dateVal = (iso) => { const v = { day: dayOf(iso), iso }; const t = minOf(iso); if (t !== null) v.t = t + (+iso.slice(17, 19) || 0) / 60; return v; };
const CELL = /^[A-Z]{1,3}\d+$/;
const RANGE = /^[A-Z]{1,3}\d+:[A-Z]{1,3}\d+$/;

export class ExprError extends Error {}

// ---------------------------------------------------------------- reading
function lex(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    const two = src.slice(i, i + 2);
    if (['!=', '<=', '>=', '=='].includes(two)) { out.push({ t: 'op', v: two === '==' ? '=' : two }); i += 2; continue; }
    if ('=<>+-*/%(),!'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j++;
      if (j >= src.length) throw new ExprError('a quote is not closed');
      out.push({ t: 'str', v: src.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    // A date written plainly is one word, not a subtraction.
    const d = src.slice(i).match(/^\d{4}-\d{2}-\d{2}(T[\d:]+)?/);
    if (d) { out.push({ t: 'str', v: d[0] }); i += d[0].length; continue; }
    // So is a time of day: start >= 18:00.
    const at = src.slice(i).match(/^([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/);
    if (at) { out.push({ t: 'str', v: `${at[1].padStart(2, '0')}:${at[2]}` }); i += at[0].length; continue; }
    // And a length of time: left = 25:00, total > 1:30:00.
    const len = src.slice(i).match(/^\d+(?::[0-5]\d){1,2}(?![\d:])/);
    if (len) { out.push({ t: 'str', v: len[0] }); i += len[0].length; continue; }
    // A range of cells (B2:B9) is one word.
    const rg = src.slice(i).match(/^[A-Za-z]{1,3}\d+:[A-Za-z]{1,3}\d+/);
    if (rg) { out.push({ t: 'word', v: rg[0].toUpperCase() }); i += rg[0].length; continue; }
    // A cell before a minus is a cell, not the start of a hyphenated word: B2-C2.
    const cl = src.slice(i).match(/^[A-Z]{1,3}\d+(?=-)/);
    if (cl) { out.push({ t: 'word', v: cl[0] }); i += cl[0].length; continue; }
    // 30 min, 2 h, 3 days: said with its unit, it is that long whatever it is beside.
    const un = src.slice(i).match(/^(\d+(?:\.\d+)?)\s*(s|sec|seconds?|min|mins|minutes?|h|hours?|days?)(?![\w(.-]|\s*\()/);
    if (un) { const secs = Math.round(un[1] * (un[2][0] === 's' ? 1 : un[2][0] === 'm' ? 60 : 3600)); out.push(un[2][0] === 'd' ? { t: 'num', v: +un[1] } : { t: 'str', v: `${Math.floor(secs / 60)}:${pad2(secs % 60)}`, len: true }); i += un[0].length; continue; }
    const n = src.slice(i).match(/^\d+(\.\d+)?/);
    if (n) { out.push({ t: 'num', v: parseFloat(n[0]) }); i += n[0].length; continue; }
    const w = src.slice(i).match(/^#?[A-Za-z_][\w-]*(\.[A-Za-z_][\w-]*)*/);
    if (w) { out.push({ t: 'word', v: w[0] }); i += w[0].length; continue; }
    // first(queue where wants = type).who: a value of the one that was found.
    const of = c === '.' && out.at(-1)?.v === ')' && out.at(-1).t === 'op' && src.slice(i).match(/^\.([A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*)*)/);
    if (of) { out.push({ t: 'of', v: of[1] }); i += of[0].length; continue; }
    throw new ExprError(`"${c}" cannot start a word here`);
  }
  return out;
}

const AGG = new Set(['sum', 'count', 'avg', 'min', 'max', 'share', 'first', 'last', 'any', 'all', 'join', 'random']);
const FN = new Set(['different', 'round', 'abs', 'if', 'streak', 'len', 'days', 'floor', 'ceil', 'has', 'month',
  // 2.3
  'pow', 'sqrt', 'random', 'letters', 'plural', 'weekday', 'overlaps', 'rank',
  'overlap', 'contains', 'distance', 'minutes', 'initials', 'upper', 'lower',
  'initial', 'day', 'week-start', 'month-start', 'month-end', 'add-months']);

// The same, of the one that asks.
const asked = (n) => (!n || typeof n !== 'object' ? n : Array.isArray(n) ? n.map(asked) : n.k === 'name' && !n.v.startsWith('#') ? { k: 'name', v: `parent.${n.v}` } : Object.fromEntries(Object.entries(n).map(([k, v]) => [k, asked(v)])));
// What a length with its unit is set beside counts in seconds too: end - start > 30 min.
const spans = (n) => { if (n?.k === 'bin' && n.op === '-') n.span = true; for (const x of n ? [n.l, n.r, n.e, ...(n.args || [])] : []) if (x && typeof x === 'object') spans(x); };
// count(queue) * 5:00 and 5:00 + 10:00: a length of time, as times of day are neither
// multiplied nor added.
function long(n) { const is = (x) => x.k === 'str' && !x.len && LENGTH.test(x.v); if (/[*/]/.test(n.op) ? true : n.op === '+' && is(n.l) && is(n.r)) for (const x of [n.l, n.r]) if (is(x)) x.len = true; return n; }
function beside(n) { if (n.r.len) spans(n.l); if (n.l.len) spans(n.r); return n; }
export function parse(src) {
  const toks = lex(String(src ?? ''));
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v) => peek()?.t === 'op' && peek().v === v;
  const isWord = (v) => peek()?.t === 'word' && peek().v === v;
  const take = () => toks[p++];
  const expect = (v) => { if (!isOp(v)) throw new ExprError(`expected "${v}"`); p++; };
  // Terms side by side with no operator between them are joined by and, so
  // `status=done !got` reads as it always did.
  // In count(each day in first to last where …) and last(turns by at) some words end a term.
  let ends = false;
  const byNext = () => isWord('by') && toks[p + 1]?.t === 'word' && !(toks[p + 2]?.t === 'op' && /^(?:!?=|[<>]=?)$/.test(toks[p + 2].v));
  const startsTerm = () => { const t = peek(); if (t && ((ends && t.t === 'word' && /^(?:to|step)$/.test(t.v)) || byNext())) return false; return t && (t.t !== 'op' || t.v === '(' || t.v === '!' || t.v === '-') && !(t.t === 'word' && ['and', 'or', 'where'].includes(t.v)); };
  function or() { let l = and(); while (isWord('or')) { take(); l = { k: 'or', l, r: and() }; } return l; }
  function and() {
    let l = not();
    for (;;) {
      if (isWord('and')) { take(); l = { k: 'and', l, r: not() }; continue; }
      if (startsTerm()) { const at = toks[p - 1].v, next = peek().v; l = { k: 'and', l, r: not(), unsaid: [at, next] }; continue; }
      return l;
    }
  }
  function not() { if (isWord('not') || isOp('!')) { take(); return { k: 'not', e: not() }; } return cmp(); }
  function cmp() {
    const l = add();
    const t = peek();
    if (t?.t === 'op' && ['=', '!=', '<', '>', '<=', '>='].includes(t.v)) { take(); return beside({ k: 'cmp', op: t.v, l, r: add() }); }
    // contains(a, b) is the same said as a function, which starts a term.
    if (isWord('contains') && !(toks[p + 1]?.t === 'op' && toks[p + 1].v === '(')) { take(); return { k: 'fn', fn: 'contains', args: [l, add()] }; }
    return l;
  }
  function add() { let l = mul(); while (isOp('+') || isOp('-')) { const op = take().v; l = beside(long({ k: 'bin', op, l, r: mul() })); } return l; }
  function mul() { let l = unary(); while (isOp('*') || isOp('/') || isOp('%')) { const op = take().v; l = long({ k: 'bin', op, l, r: unary() }); } return l; }
  function unary() { if (isOp('-')) { take(); return { k: 'neg', e: unary() }; } return primary(); }
  function primary() {
    const t = take();
    if (!t) throw new ExprError('the expression ends too soon');
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === 'str') return { k: 'str', v: t.v, ...(t.len ? { len: true } : {}) };
    if (t.t === 'op' && t.v === '(') { const e = or(); expect(')'); return e; }
    if (t.t === 'word') {
      if (t.v === 'today') return { k: 'today' };
      if (t.v === 'now') return { k: 'now' };
      if (t.v === 'me') return { k: 'me' };
      if (t.v === 'true' || t.v === 'false') return { k: 'bool', v: t.v === 'true' };
      if (isOp('(') && !AGG.has(t.v) && !FN.has(t.v)) throw new ExprError(`there is no function called ${t.v}`);
      if (isOp('(') && (AGG.has(t.v) || FN.has(t.v))) {
        take();
        // min and max of two or more values, max(people - sober, 1), are plain
        // functions; min(items.price) and max(items where done) over records
        // stay aggregates.
        const scalar = (t.v === 'min' || t.v === 'max' || t.v === 'random') && !(peek()?.t === 'word' && ((toks[p + 1]?.t === 'op' && toks[p + 1].v === ')') || (toks[p + 1]?.t === 'word' && toks[p + 1].v === 'where')));
        if (AGG.has(t.v) && !scalar) {
          if (isWord('each') && toks[p + 1]?.t === 'word' && toks[p + 2]?.v === 'in') {
            take(); const name = take().v; take();
            const was = ends; ends = true;
            const from = add(), e = { name, from };
            if (isWord('to')) { take(); e.to = add(); if (isWord('step')) { take(); e.step = add(); } }
            ends = was;
            let where = null; if (isWord('where')) { take(); where = or(); }
            expect(')');
            return { k: 'agg', fn: t.v, path: `each ${name}`, series: e, where };
          }
          const path = take();
          if (!path || path.t !== 'word') throw new ExprError(`${t.v}( needs a collection or nested records`);
          let where = null;
          if (isWord('where')) { take(); where = or(); }
          const order = []; while (isWord('by')) { take(); const n = take(); if (n?.t !== 'word') throw new ExprError('by needs the name of a value'); const down = isWord('down'); if (down || isWord('up')) take(); order.push([n.v, down]); if (isOp(',') && toks[p + 1]?.v === 'by') take(); }
          expect(')');
          if (peek()?.t === 'of') { if (!/^(?:first|last|random)$/.test(t.v)) throw new ExprError(`${t.v}( ) does not come to one item, so nothing can be read of it`); path.v += `.${take().v}`; }
          return { k: 'agg', fn: t.v, path: path.v, where, ...(order.length ? { order } : {}) };
        }
        // rank(points), rank(time up): 1 for the one with the most, or the least, of its own list.
        if (t.v === 'rank') {
          const e = add(), up = isWord('up'); if (up || isWord('down')) take(); expect(')');
          return { k: 'fn', fn: 'if', args: [{ k: 'cmp', op: '!=', l: e, r: { k: 'name', v: 'none' } }, { k: 'bin', op: '+', l: { k: 'agg', fn: 'count', path: 'others', where: { k: 'cmp', op: up ? '<' : '>', l: e, r: asked(e) } }, r: { k: 'num', v: 1 } }, { k: 'name', v: 'none' }] };
        }
        const args = [];
        if (!isOp(')')) { args.push(or()); while (isOp(',')) { take(); args.push(or()); } }
        expect(')');
        // count(others where room = parent.room and overlaps(start, end)): is there a time
        // that both are in, this one and the one that asks?
        if (t.v === 'overlaps') {
          if (args.length !== 2) throw new ExprError('overlaps( needs where each starts and where it ends: overlaps(start, end)');
          return { k: 'and', l: { k: 'cmp', op: '<', l: args[0], r: asked(args[1]) }, r: { k: 'cmp', op: '>', l: args[1], r: asked(args[0]) } };
        }
        return { k: 'fn', fn: t.v, args };
      }
      return { k: 'name', v: t.v };
    }
    throw new ExprError(`"${t.v}" is out of place`);
  }
  const e = or();
  if (p < toks.length) throw new ExprError(`"${toks[p].v}" is out of place`);
  return e;
}

// ---------------------------------------------------------------- working out
// A scope answers names. `rec` is a record ({ a, t, sub, fields }); `parent`
// its parent's scope; `page(id)` finds a collection ({ items, fields }) or a
// form value by id; `fields(rec)` gives a record's schema.
const CLOCK = /^\d{2}:\d{2}$/;
const minutesOf = (v) => (typeof v === 'string' && CLOCK.test(v) ? +v.slice(0, 2) * 60 + +v.slice(3) : null);
// now beside a time of day is the time of day it is now.
const sameDay = (L, R, op) => { const at = (v) => v && typeof v === 'object' && v.t !== undefined && v.iso.includes('T'); return op === '-' && at(L) && minutesOf(R) !== null ? [L.iso.slice(11, 16), R] : op === '-' && at(R) && minutesOf(L) !== null ? [L, R.iso.slice(11, 16)] : [L, R]; };
// The least or the most of some values, as what it is: the latest date is a date
// and the next time a time, not a count of days.
function best(fn, vals) {
  let at = null, top = null, plain = true;
  for (const v of vals) {
    const d = v && typeof v === 'object' && 'day' in v, c = minutesOf(v), m = typeof v === 'string' && /^\d{4}-\d{2}$/.test(v) ? v.slice(0, 4) * 12 + +v.slice(5) : null, n = d ? v.t ?? v.day * 1440 : c ?? m ?? num(v);
    if (d || c !== null || m !== null) plain = false;
    if (n === null) continue;
    if (top === null || (fn === 'min' ? n < top : n > top)) { top = n; at = v; }
  }
  return plain ? top : at;
}
// What is said to be a time of day, or a day, is that, whatever it was worked out from.
function asSaid(type, v) {
  if (v === null || v === undefined || v === '') return null;
  const d = typeof v === 'object' && 'day' in v, m = d ? (v.iso.includes('T') ? minutesOf(v.iso.slice(11, 16)) : null) : minutesOf(v) ?? (typeof v === 'number' ? ((Math.round(v) % 1440) + 1440) % 1440 : null);
  if (type === 'time') return m === null ? (typeof v === 'string' ? v : null) : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return d ? (v.iso.includes('T') ? dateVal(v.iso.slice(0, 10)) : v) : typeof v === 'number' ? { day: v, iso: isoOf(v) } : v;
}
const num = (v) => (v === null || v === undefined || v === '' ? null : typeof v === 'object' && 'day' in v ? v.day : typeof v === 'boolean' ? (v ? 1 : 0) : isNaN(+v) ? null : +v);
const asVal = (raw, type) => {
  if (raw === undefined) return null;
  // An attribute that is present and empty, with no type to say otherwise,
  // is a flag that is on.
  if (raw === '' && type === undefined) return true;
  if (type === 'toggle') return raw !== null;
  if (raw === null) return null;
  if (type === 'date' || type === 'datetime' || (typeof raw === 'string' && isDate(raw) && type !== 'text')) return dateVal(raw);
  if (['number', 'money', 'range', 'rating', 'percent'].includes(type)) return raw === '' ? null : +raw;
  // A length of time counts in seconds.
  if (type === 'duration') return readSpan(raw);
  return raw;
};

export function scopeOf(rec, { parent = null, page = () => null, calcs = null } = {}) {
  return { rec, parent, page, calcs };
}

// What a ref on this item points at, as scopes of their own: one, or several.
function pointed(s, f) {
  const rec = s.rec, raw = s.calcs?.[f] ? s.calcs[f](s.page?.at?.(rec) || s) : rec.a?.[f];
  if (raw === null || raw === undefined || raw === '') return [];
  const target = s.page(rec.refOf[f]);
  return String(raw).trim().split(/\s+/).map((k) => (target?.items || []).find((r) => r.key === k || r.id === k)).filter(Boolean).map((r) => homeOf(s, r, target));
}
// An item where it stands: the names around it are those around its own list.
const homeOf = (s, r, from) => s.page?.at?.(r) || { rec: withTypes(r, from?.fields), parent: null, page: s.page, calcs: from?.calcs || null };
const ownName = (s, n) => !!s.rec && (n === 'key' || n === 'kind' || n === 'before' || n === 'after' || n === 'others' || n in (s.rec.types || {}) || n in (s.rec.sub || {}) || n in (s.rec.a || {}) || n in (s.rec.t || {}) || !!s.calcs?.[n]);
// winner.name, where which one won is itself worked out.
function through(s, rec, f, v, rest) {
  if (v === null || v === undefined || v === '' || !rec.refOf?.[f]) return null;
  const to = pointed(s, f)[0];
  const beside = /^(?:next|previous)$/.test(rest[0]);
  return to && (beside || ownName(to, rest[0])) ? lookup(beside && rest.length === 1 ? { ...to, sought: true } : to, rest.join('.')) : null;
}

function lookup(scope, name) {
  // In a dp-sheet, B2 is a cell's value.
  if (scope.sheet && /^[A-Za-z]{1,3}\d+$/.test(name)) return scope.sheet.cell(name.toUpperCase());
  if (name.startsWith('#')) {
    const [id, ...rest] = name.slice(1).split('.');
    const target = scope.page(id);
    if (!target) return null;
    if (target.value !== undefined && !rest.length) return asVal(target.value, target.type);
    // #budget.B9 is a cell of the sheet with that id.
    if (target.sheet) return rest.length && CELL.test(rest[0]) ? target.sheet.cell(rest[0]) : null;
    // #files.open is the record open in that collection's detail; its fields
    // read as #files.open.key, #files.open.title.
    if (rest[0] === 'open') {
      const rec = (target.items || []).find((r) => r.id && r.id === target.open) || null;
      if (!rec) return null;
      const s2 = { rec: withTypes(rec, target.fields), parent: null, page: scope.page, calcs: target.calcs || null };
      return rest.length > 1 ? lookup(s2, rest.slice(1).join('.')) : (rec.key ?? rec.id);
    }
    return { collection: target, path: rest };
  }
  const parts = name.split('.');
  let s = scope;
  // parent.x reads the parent record; a field may itself be called parent.
  while (parts[0] === 'parent' && parts.length > 1 && s) { s = s.parent; parts.shift(); }
  if (!s || !s.rec) return { literal: name };
  const rec = s.rec;
  const f = parts[0];
  // 2.3: a ref reads the record it names: payer.title, book.author.
  if (parts.length > 1 && rec.refOf && rec.refOf[f]) {
    const to = pointed(s, f)[0];
    if (!to) return null;
    const name2 = parts.slice(1).join('.');
    if (!ownName(to, parts[1]) && !/^(?:next|previous)$/.test(parts[1])) return null;
    const v = lookup(/^(?:next|previous)$/.test(name2) ? { ...to, sought: true } : to, name2);
    return v && typeof v === 'object' && 'collection' in v ? { ...v, scope: s } : v;
  }
  if (f === 'key' && parts.length === 1 && !(rec.types && 'key' in rec.types)) return /^each-/.test(rec.isa || '') && (s.up || s.parent) ? lookup(s.up || s.parent, 'key') : rec.key ?? rec.id ?? null;
  const type = rec.types?.[f];
  // The items above and below this one in its list, as they stand there.
  if ((f === 'before' || f === 'after' || f === 'others') && rec.near && type === undefined) return { collection: rec.near(f), path: parts.slice(1), scope: s };
  // now-on.next.title, next.start: the one below it in its list, and the one above.
  if ((f === 'next' || f === 'previous') && rec.near && type === undefined && !s.calcs?.[f] && !(f in (rec.a || {})) && !(f in (rec.t || {})) && (parts.length > 1 || scope.sought)) {
    const near = rec.near(f === 'next' ? 'after' : 'before'), to = f === 'next' ? near?.items?.[0] : near?.items?.at(-1);
    return !to ? null : parts.length > 1 ? lookup(homeOf(s, to, near), parts.slice(1).join('.')) : to.key ?? to.id ?? null;
  }
  // Which kind this item is, in a list of several.
  if (f === 'kind' && parts.length === 1 && rec.kind && type === undefined) return rec.kind;
  if (rec.sub && f in rec.sub) return { collection: rec.sub[f], path: parts.slice(1), scope: s };
  // A worked-out value reads what is around the item it is on, whoever asks.
  if (s.calcs && s.calcs[f]) {
    const v = s.calcs[f](s.page?.at?.(rec) || s);
    if (v && typeof v === 'object' && 'collection' in v && parts.length > 1) return { ...v, path: parts.slice(1), scope: s };
    return parts.length > 1 && !(v && typeof v === 'object') ? through(s, rec, f, v, parts.slice(1)) : v;
  }
  if (type !== undefined || f in (rec.a || {}) || f in (rec.t || {})) {
    if (type === 'toggle') return f in (rec.a || {});
    if (f in (rec.a || {})) return asVal(rec.a[f], type);
    if (rec.t && f in rec.t) return rec.t[f].text;
    return null;
  }
  // person.key: the person this is in, or this one, said by its kind.
  if (parts.length > 1 && rec.isa === f) return lookup(s, parts.slice(1).join('.'));
  // Not this part's own, so a part around it may have it.
  if (s.up || s.parent) {
    const v = lookup(s.up || s.parent, parts.join('.'));
    // Whoever asks is still the one its rows call parent.
    return v && typeof v === 'object' && 'collection' in v ? { ...v, scope: s } : v && typeof v === 'object' && 'literal' in v ? { literal: name } : v;
  }
  return { literal: name };
}

// extras: refs extra, on this item or around it: the ones it points at are a list too.
function refsList(scope, where) {
  const parts = where.split('.');
  let s = scope;
  while (parts[0] === 'parent' && parts.length > 1 && s) { s = s.parent; parts.shift(); }
  for (; s; s = s.up || s.parent) {
    const t = s.rec?.types?.[parts[0]];
    // liked-by: tags, and refs into a list that is not here: as many as there are in it.
    const each = () => (parts.length > 1 ? null : { collection: { items: String(s.rec.a?.[parts[0]] ?? '').split(/\s+/).filter(Boolean).map((key) => ({ key, id: key, a: {}, sub: {}, types: {} })), fields: [] }, path: [], scope });
    if (t === 'refs') { const to = s.page(s.rec.refOf[parts[0]]); return to ? { collection: { ...to, items: pointed(s, parts[0]).map((x) => x.rec) }, path: parts.slice(1), scope } : each(); }
    if (t === 'tags' || t === 'dates') return each();
    if (ownName(s, parts[0])) return null;
  }
  return null;
}
// The items a path comes to from here, each with the names it reads: tasks,
// orders.lines, room.guests. What is left of the path is what is asked of them.
export function rowsAt(scope, where, asking = null) {
  const own = refsList(scope, where);
  let target = own || lookup(scope, where);
  const lists = (v) => !!v && typeof v === 'object' && 'collection' in v;
  // A list that is not this record's own is looked for around it, then on
  // the page: count(tasks) in a task counts the tasks it is one of.
  if (!lists(target) && !/^(#|parent\.)/.test(where)) {
    for (let up = scope.up || scope.parent; up && !lists(target); up = up.up || up.parent) target = lookup(up, where);
    if (!lists(target)) target = lookup(scope, `#${where}`);
    // The record asking is still the parent of each row it counts.
    if (lists(target)) target = { ...target, scope };
  }
  if (!lists(target)) return null;
  const col = target.collection;
  const owner = target.scope || scope;
  // Inside the aggregate, parent is the record the value is worked out for
  // (the one holding nested records, or the row asking about a collection).
  const asker = asking || (owner.rec ? owner : null), row = (r, from, up) => ({ r, s: { rec: withTypes(r, from.fields), parent: asker, up: up || from.upOf?.get(r) || null, page: scope.page, calcs: from.calcs || null } });
  let rows = (col.items || []).map((r) => row(r, col, null)), path = target.path.slice();
  // orders.lines.amount goes through every line of every order, and through
  // a ref to what it points at. "where" then asks the last list named.
  for (;;) {
    const [n, ...rest] = path, x = rows.find(({ s }) => n && (n in (s.rec.sub || {}) || s.rec.refOf?.[n])); if (!x) break;
    if (rows.some(({ s }) => n in (s.rec.sub || {}))) rows = rows.flatMap(({ s }) => (s.rec.sub?.[n]?.items || []).map((r) => row(r, s.rec.sub[n], s)));
    else if (x.s.rec.types?.[n] === 'refs' || (rest.length && pointed(x.s, n).some((t) => rest[0] in (t.rec.sub || {})))) rows = rows.flatMap(({ s }) => pointed(s, n).map((t) => ({ r: t.rec, s: { ...t, parent: asker, up: s } })));
    else break;
    path = rest;
  }
  return { col, owner, rows, field: path.join('.') || undefined, flat: (v) => (v && typeof v === 'object' && 'collection' in v ? (v.collection.items || []).map(() => true) : [v]) };
}
// Those of them a test holds for, as a list of its own to ask about.
export function those(scope, where, test, from = scope) {
  const all = rowsAt(from, where, scope);
  if (!all || all.field) return { items: [], fields: [], calcs: null, upOf: new Map() };
  const hit = test ? all.rows.filter(({ s }) => { try { return truthy(value(s, test)); } catch { return false; } }) : all.rows;
  return { items: hit.map((h) => h.r), fields: all.col.fields, calcs: hit[0]?.s.calcs || all.col.calcs || null, upOf: new Map(hit.filter((h) => h.s.up).map((h) => [h.r, h.s.up])) };
}

// nickname or name or 'No name': the first of them there is.
// turn.next or first(players): the first there is too, which only the types can tell (core.js says so).
export const isElse = (n) => n.k === 'or' && (!!n.first || /^(?:str|num)$/.test(n.r.k) && !/^(?:cmp|not|and|bool)$/.test(n.l.k));
function firstOf(scope, n) { const v = n.k === 'or' ? firstOf(scope, n.l) : value(scope, n); return n.k === 'or' && (v === null || v === undefined || v === '' || v === false) ? value(scope, n.r) : v; }

// What a count over days or numbers reads of the page: its ends, and what it asks, with
// the day itself left out.
export function seriesReads(n) {
  const e = n.series, own = (x) => (!x || typeof x !== 'object' ? x : Array.isArray(x) ? x.map(own) : x.k === 'name' && (x.v === e.name || x.v === `parent.${e.name}`) ? { k: 'num', v: 0 } : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, own(v)])));
  return [e.from, e.to, e.step, own(n.where)].filter(Boolean);
}
// count(each day in monday to sunday where …): a row for every day, hour or number
// there is, and where a list is named, for every one its items have.
function seriesOf(scope, e) {
  const from = value(scope, e.from), vals = [];
  let type = 'number';
  if (e.to) {
    const to = value(scope, e.to), step = Math.abs(num(e.step ? value(scope, e.step) : null) || 0);
    if (from && typeof from === 'object' && 'day' in from) { type = 'date'; if (to && typeof to === 'object' && 'day' in to) for (let d = from.day; d <= to.day && vals.length < 4000; d += Math.max(1, Math.round(step) || 1)) vals.push(isoOf(d)); }
    else if (typeof from === 'string' && /^\d\d:\d\d$/.test(from)) { type = 'time'; const m = (s) => +s.slice(0, 2) * 60 + +s.slice(3); if (/^\d\d:\d\d$/.test(to ?? '')) for (let t = m(from); t <= m(to) && vals.length < 4000; t += step || 60) vals.push(`${pad2(Math.floor(t / 60))}:${pad2(t % 60)}`); }
    else { const a = num(from), b = num(to); if (a !== null && b !== null) for (let n = a; n <= b && vals.length < 4000; n += step || 1) vals.push(String(+n.toFixed(6))); }
  } else {
    const all = e.from.k === 'name' ? rowsAt(scope, e.from.v) : null, f = all?.col.fields?.find?.((x) => x.name === e.name);
    if (!all) return null;
    type = f?.type || 'string';
    const set = /^(?:tags|refs|dates)$/.test(type), has = new Set();
    for (const { s } of all.rows) { const raw = rawOf(s, e.name) ?? lookup(s, e.name), v = raw && typeof raw === 'object' ? raw.iso ?? null : raw; for (const x of set ? String(v ?? '').split(/\s+/) : [v]) if (x !== null && x !== undefined && x !== '') has.add(String(x)); }
    vals.push(...has); if (type === 'refs') type = 'ref'; if (type === 'tags') type = 'string'; if (type === 'dates') type = 'date';
  }
  return { rows: vals.map((v) => { const r = { id: v, key: v, isa: `each-${e.name}`, a: { [e.name]: v }, t: {}, sub: {}, types: { [e.name]: type }, refOf: {} }; return { r, s: { rec: r, parent: scope, up: scope, page: scope.page, calcs: null } }; }), field: null, flat: (x) => [x], col: {} };
}
// last(turns by at): in that order, and not the one they are kept in.
// One that has none of it is neither the first nor the last.
function inTurn(all, order, last = false) {
  if (!all) return all;
  const key = (row, n) => { const v = lookup(row.s, n); return v && typeof v === 'object' ? ('iso' in v ? v.t ?? v.day * 1440 : 'literal' in v ? null : null) : typeof v === 'boolean' ? +v : num(v) ?? v ?? null; };
  const none = last ? -1 : 1, cmp = (a, b) => (a === b ? 0 : a === null ? none : b === null ? -none : typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b)));
  return { ...all, rows: all.rows.map((row, i) => [row, i, order.map(([n]) => key(row, n))]).sort((a, b) => { for (let i = 0; i < order.length; i += 1) { const [x, y] = [a[2][i], b[2][i]], c = cmp(x, y); if (c) return order[i][1] && x !== null && y !== null ? -c : c; } return a[1] - b[1]; }).map(([row]) => row) };
}

function value(scope, node) {
  switch (node.k) {
    case 'num': return node.v;
    case 'bool': return node.v;
    case 'str': return isDate(node.v) ? dateVal(node.v) : node.v;
    case 'today': { if (globalThis.__dpNow) return { day: dayOf(globalThis.__dpNow), iso: globalThis.__dpNow.slice(0, 10) }; const d = todayDay(); return { day: d, iso: isoOf(d) }; }
    case 'now': return dateVal(nowIso());
    case 'me': { const m = scope.page ? scope.page(node.of ? { of: true, me: node.of } : '@me') : null; const v = m && m.value ? m.value : null; return (v && oneOf(node.few, v)) || v; }
    case 'name': {
      const v = lookup(scope, node.v);
      if (v && typeof v === 'object' && 'literal' in v) return v.literal;
      if (v && typeof v === 'object' && 'collection' in v) return v;
      return v;
    }
    case 'neg': { const v = num(value(scope, node.e)); return v === null ? null : -v; }
    case 'not': return !truthy(value(scope, node.e));
    case 'and': return truthy(value(scope, node.l)) && truthy(value(scope, node.r));
    case 'or': if (isElse(node)) return firstOf(scope, node); return truthy(value(scope, node.l)) || truthy(value(scope, node.r));
    case 'bin': {
      let [L, R] = sameDay(value(scope, node.l), value(scope, node.r), node.op);
      // 5:00 beside a length of time is one too, and not five in the morning.
      if (node.r.len || node.l.len) { if (node.r.len) R = readSpan(node.r.v); if (node.l.len) L = readSpan(node.l.v); } else if (LENGTH.test(node.r.v) && node.r.k === 'str' && (lasts(node.l, scope) || (L && typeof L === 'object' && L.t !== undefined && /[+-]/.test(node.op)))) R = readSpan(node.r.v);
      else if (LENGTH.test(node.l.v) && node.l.k === 'str' && lasts(node.r, scope)) L = readSpan(node.l.v);
      const ld = L && typeof L === 'object' && 'day' in L, rd = R && typeof R === 'object' && 'day' in R;
      if (ld && rd && node.op === '-') return node.span ? Math.round(((L.t ?? L.day * 1440) - (R.t ?? R.day * 1440)) * 60) : L.day - R.day;
      // now + left: that many seconds on.
      if (ld && !rd && L.t !== undefined && (node.op === '+' || node.op === '-') && (lasts(node.r, scope) || (node.r.k === 'str' && LENGTH.test(node.r.v)))) {
        const at = Date.parse(`${L.iso.length < 17 ? `${L.iso}:00` : L.iso}Z`) + (node.op === '+' ? 1000 : -1000) * (num(R) || 0);
        return Number.isFinite(at) ? dateVal(new Date(at).toISOString().slice(0, 19)) : null;
      }
      if (ld && !rd && (node.op === '+' || node.op === '-')) {
        const n = (node.op === '+' ? 1 : -1) * (num(R) || 0);
        const d = L.day + n;
        // A datetime keeps its time of day; whole days only move the date.
        if (L.t !== undefined && Number.isInteger(n)) { const iso = isoOf(d) + L.iso.slice(10); return { day: d, iso, t: L.t + n * 1440 }; }
        return { day: d, iso: isoOf(d) };
      }
      // A time and some minutes: start + 90 is a time, end - start is minutes.
      const clock = (x) => (typeof x === 'string' && /^\d{2}:\d{2}$/.test(x) ? +x.slice(0, 2) * 60 + +x.slice(3) : null), tl = clock(L), tr = clock(R);
      if (tl !== null && tr !== null && node.op === '-') return (tl - tr) * (node.span ? 60 : 1);
      // 24 h - bed: how long until midnight, a length as 24 h is. 1440 - bed is in minutes.
      if (tr !== null && typeof L === 'number' && node.op === '-') return node.l.len || lasts(node.l, scope) ? L - tr * 60 : (L - tr) * (node.span ? 60 : 1);
      if ((tl !== null && typeof R === 'number') || (tr !== null && typeof L === 'number' && node.op === '+')) { if (node.op === '+' || node.op === '-') { const by = (n, x) => (lasts(n, scope) ? x / 60 : x), t = ((Math.round(tl !== null ? tl + (node.op === '+' ? 1 : -1) * by(node.r, R) : tr + by(node.l, L)) % 1440) + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; } }
      // 2.3: + joins words when either side is words.
      if (node.op === '+' && ((typeof L === 'string' && L !== '' && isNaN(+L)) || (typeof R === 'string' && R !== '' && isNaN(+R)))) {
        const w = (x) => (x === null || x === undefined ? '' : typeof x === 'object' && 'iso' in x ? x.iso : String(x));
        return w(L) + w(R);
      }
      const a = num(L), b = num(R);
      // What is empty adds nothing: a price, and more for a size when one is chosen.
      // Half an hour after no time at all is no time.
      if (node.op === '+' && (a === null) !== (b === null)) return dated(a === null ? node.l : node.r, scope) ? null : a ?? b;
      if (a === null || b === null) return null;
      if (node.op === '+') return a + b;
      if (node.op === '-') return a - b;
      if (node.op === '*') return a * b;
      if (node.op === '/') return b === 0 ? null : a / b;
      if (node.op === '%') return b === 0 ? null : ((a % b) + b) % b; // never below zero: two days before Monday is Saturday
      return null;
    }
    case 'cmp': {
      let [L, R] = sameDay(value(scope, node.l), value(scope, node.r), '-');
      // A plain number beside 30 min is a number of minutes.
      if (node.r.len) R = readSpan(node.r.v) / (lasts(node.l, scope) ? 1 : 60); else if (node.l.len) L = readSpan(node.l.v) / (lasts(node.r, scope) ? 1 : 60);
      else if (node.r.k === 'str' && LENGTH.test(node.r.v) && lasts(node.l, scope)) R = readSpan(node.r.v); else if (node.l.k === 'str' && LENGTH.test(node.l.v) && lasts(node.r, scope)) L = readSpan(node.l.v);
      // song != none: whether there is one.
      const un = (n, v) => n.k === 'name' && n.v === 'none' && v === 'none';
      if ((node.op === '=' || node.op === '!=') && (un(node.r, R) || un(node.l, L))) { const v = un(node.r, R) ? L : R, set = !(v === null || v === undefined || v === '' || v === false || (typeof v === 'object' && 'collection' in v && !(v.collection.items || []).length)); return (node.op === '!=') === set; }
      // 2.3: while nobody has said who they are, nothing is theirs.
      if ((node.l.k === 'me' && L === null) || (node.r.k === 'me' && R === null)) return node.op === '!=';
      const ld = L && typeof L === 'object' && 'day' in L, rd = R && typeof R === 'object' && 'day' in R;
      let a = L, b = R;
      if (ld && rd && L.t !== undefined && R.t !== undefined) { a = L.t; b = R.t; }
      else if (ld || rd) { a = ld ? L.day : num(L); b = rd ? R.day : num(R); }
      else if (typeof L === 'number' || typeof R === 'number') { a = num(L); b = num(R); }
      else if (typeof L === 'boolean' || typeof R === 'boolean') { a = truthy(L); b = truthy(R); }
      else { a = L === null || L === undefined ? '' : String(L); b = R === null || R === undefined ? '' : String(R); }
      // Fri is fri, whoever wrote it.
      if (typeof a === 'string' && typeof b === 'string' && a.length === b.length && /^!?=$/.test(node.op)) { a = a.toLowerCase(); b = b.toLowerCase(); }
      if (node.op === '=') return a === b;
      if (node.op === '!=') return a !== b;
      if (a === null || b === null) return false;
      if (node.op === '<') return a < b;
      if (node.op === '>') return a > b;
      if (node.op === '<=') return a <= b;
      if (node.op === '>=') return a >= b;
      return false;
    }
    case 'agg': {
      // In a dp-sheet, an aggregate takes a cell or a range.
      if (scope.sheet && (RANGE.test(node.path) || /^[A-Za-z]{1,3}\d+$/.test(node.path))) {
        const vals = scope.sheet.range(node.path.toUpperCase());
        const nums = vals.map(num).filter((n) => n !== null);
        if (node.fn === 'count') return vals.filter((v) => v !== null && v !== '').length;
        if (node.fn === 'sum') return nums.reduce((t, n) => t + n, 0);
        if (!nums.length) return null;
        if (node.fn === 'avg') return nums.reduce((t, n) => t + n, 0) / nums.length;
        if (node.fn === 'min') return Math.min(...nums);
        if (node.fn === 'max') return Math.max(...nums);
        return null;
      }
      const all = node.series ? seriesOf(scope, node.series) : node.order ? inTurn(rowsAt(scope, node.path), node.order, node.fn === 'last') : rowsAt(scope, node.path);
      if (!all) return node.fn === 'count' || node.fn === 'sum' ? 0 : null;
      // Rows kept somewhere else are asked about where they are.
      if (all.col.ask) { const v = all.col.ask(node, all.owner); if (v !== undefined) return v; }
      const { rows, field, flat } = all;
      const hit = node.where ? rows.filter(({ s }) => truthy(value(s, node.where))) : rows;
      if (node.fn === 'count') return field ? hit.flatMap(({ s }) => flat(lookup(s, field))).filter(truthy).length : hit.length;
      if (node.fn === 'any') return field ? hit.some(({ s }) => flat(lookup(s, field)).some(truthy)) : hit.length > 0;
      // All of them, where there are any: a list with nothing in it is not all done.
      if (node.fn === 'all') return !rows.length ? null : field ? hit.length > 0 && hit.every(({ s }) => truthy(lookup(s, field))) : hit.length === rows.length;
      // Ann, Ben and Cal.
      if (node.fn === 'join') {
        const few = all.col.fields?.find?.((f) => f.name === field)?.options, word = (v) => few?.find((o) => o.value === v)?.label ?? (v && typeof v === 'object' ? v.iso ?? '' : String(v ?? '').replace(/<[^>]*>/g, '').trim());
        const words = [...new Set(hit.flatMap(({ s, r }) => (field ? flat(lookup(s, field)) : [r.key])).map(word).filter(Boolean))];
        return words.length ? words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : null;
      }
      if (node.fn === 'share') return rows.length ? (hit.length / rows.length) * 100 : 0;
      // What the first or the last of them says, whatever it is.
      if (node.fn === 'first' || node.fn === 'last' || node.fn === 'random') { const at = node.fn === 'random' ? hit[Math.floor(Math.random() * hit.length)] : node.fn === 'first' ? hit[0] : hit[hit.length - 1]; if (!at) return null; const v = field ? lookup(at.s, field) : at.r.key ?? at.r.id; return v && typeof v === 'object' && 'literal' in v ? null : v; }
      if (node.fn === 'min' || node.fn === 'max') return field ? best(node.fn, hit.flatMap(({ s }) => flat(lookup(s, field)))) : null;
      const nums = (field ? hit.flatMap(({ s }) => flat(lookup(s, field))) : []).map(num).filter((n) => n !== null);
      if (node.fn === 'sum') return nums.reduce((t, n) => t + n, 0);
      if (!nums.length) return null;
      if (node.fn === 'avg') return nums.reduce((t, n) => t + n, 0) / nums.length;
      if (node.fn === 'min') return Math.min(...nums);
      if (node.fn === 'max') return Math.max(...nums);
      return null;
    }
    case 'fn': {
      const args = node.args.map((a) => value(scope, a));
      if (/^(?:if|min|max)$/.test(node.fn) && lasts(node, scope)) node.args.forEach((n, i) => { if (n.k === 'str' && LENGTH.test(n.v)) args[i] = readSpan(n.v); });
      // different(home, away): no two of them the same. What is empty is not counted.
      if (node.fn === 'different') { const all = args.map((a) => (a && typeof a === 'object' ? a.iso ?? null : a)).filter((a) => a !== null && a !== undefined && a !== ''); return new Set(all).size === all.length; }
      if (node.fn === 'if') { const i = truthy(args[0]) ? 1 : 2, n = node.args[i]; return n?.k === 'name' && n.v === 'none' && args[i] === 'none' ? null : args[i]; }
      if (node.fn === 'min' || node.fn === 'max') return best(node.fn, args);
      if (node.fn === 'time of' || node.fn === 'date of') return asSaid(node.fn.slice(0, 4), args[0]);
      if (node.fn === 'round') { const x = num(args[0]); const n = num(args[1]) || 0; return x === null ? null : Math.round(x * 10 ** n) / 10 ** n; }
      if (node.fn === 'floor') { const x = num(args[0]); return x === null ? null : Math.floor(x); }
      if (node.fn === 'ceil') { const x = num(args[0]); return x === null ? null : Math.ceil(x); }
      if (node.fn === 'abs') { const x = num(args[0]); return x === null ? null : Math.abs(x); }
      if (node.fn === 'sqrt') { const x = num(args[0]); return x === null || x < 0 ? null : Math.sqrt(x); }
      if (node.fn === 'pow') { const x = num(args[0]), y = num(args[1]), n = x === null || y === null ? NaN : x ** y; return Number.isFinite(n) ? n : null; }
      // How many letters, signs and spaces there are; len counts the words.
      if (node.fn === 'letters') return [...String(args[0] ?? '').replace(/<[^>]*>/g, '').trim()].length;
      // plural(n, 'guest') is 1 guest, 2 guests; plural(n, 'child', 'children') says its own.
      if (node.fn === 'plural') { const n = num(args[0]) ?? 0, w = String(display(args[1]) ?? ''); return `${n.toLocaleString('en-US')} ${n === 1 ? w : args[2] !== undefined ? display(args[2]) : `${w}s`}`; }
      if (node.fn === 'weekday') { const v = args[0]; return v && typeof v === 'object' && 'day' in v ? ['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed'][((v.day % 7) + 7) % 7] : null; }
      if (node.fn === 'len') return args[0] === null || args[0] === undefined ? 0 : String(args[0]).trim().split(/\s+/).filter(Boolean).length;
      // has(tags, value): a tags, refs or dates field holds that value.
      // random(1, 6): a throw of a die, whole between two whole numbers.
      if (node.fn === 'random') { const a = num(args[0]) ?? 0, b = num(args[1]) ?? 1; return Number.isInteger(a) && Number.isInteger(b) && args.length > 1 ? Math.min(a, b) + Math.floor(Math.random() * (Math.abs(b - a) + 1)) : a + Math.random() * (b - a); }
      // Who this is may not be known yet, and then nothing is theirs.
      if ((node.fn === 'has' || node.fn === 'contains') && (args[1] === null || args[1] === undefined || args[1] === '') && (node.fn === 'has' || node.args[1]?.k === 'me')) return false;
      if (node.fn === 'has') { const raw = node.args[0].k === 'name' ? rawOf(scope, node.args[0].v) : args[0]; const want = args[1] && typeof args[1] === 'object' && 'iso' in args[1] ? args[1].iso : args[1]; return String(raw ?? '').toLowerCase().split(/\s+/).includes(String(want ?? '').toLowerCase()); }
      // month(date): the date's month as YYYY-MM, to compare with a month field.
      if (node.fn === 'month') { const v = args[0]; const iso = v && typeof v === 'object' && 'iso' in v ? v.iso : String(v ?? ''); return iso.slice(0, 7) || null; }
      if (node.fn === 'days') { const v = args[0]; const today = globalThis.__dpNow ? dayOf(globalThis.__dpNow) : todayDay(); return v && typeof v === 'object' && 'day' in v ? v.day - today : typeof v === 'number' ? v : null; }
      // 2.3
      if (node.fn === 'overlap') {
        const list = (i) => { const raw = node.args[i].k === 'name' && !node.args[i].v.startsWith('#') ? rawOf(scope, node.args[i].v) ?? args[i] : args[i]; const v = raw && typeof raw === 'object' && 'iso' in raw ? raw.iso : raw; return String(v ?? '').toLowerCase().split(/\s+/).filter(Boolean); };
        const b = new Set(list(1));
        return [...new Set(list(0))].filter((x) => b.has(x)).length;
      }
      if (node.fn === 'contains') return String(args[0] ?? '').toLowerCase().includes(String(args[1] ?? '').toLowerCase());
      if (node.fn === 'distance') {
        const pt = (v) => { const m = String(v ?? '').split(',').map((x) => +x); return m.length === 2 && m.every((x) => !isNaN(x)) ? m : null; };
        const a = pt(args[0]), b = pt(args[1]);
        if (!a || !b) return null;
        const r = Math.PI / 180;
        const h = Math.sin(((b[0] - a[0]) * r) / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(((b[1] - a[1]) * r) / 2) ** 2;
        return Math.round(2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h))) * 1000) / 1000;
      }
      if (node.fn === 'minutes') {
        const v = args[0];
        if (v && typeof v === 'object' && 't' in v) return v.t;
        const m = String(v && typeof v === 'object' && 'iso' in v ? v.iso : v ?? '').match(/^(\d{2}):(\d{2})/);
        return m ? +m[1] * 60 + +m[2] : null;
      }
      if (node.fn === 'initial') return [...String(args[0] ?? '').replace(/<[^>]*>/g, '').trim()][0]?.toUpperCase() ?? null;
      // The days of a calendar: which of the month it is, and where its week and its month start and end.
      if (/^(?:day|week-start|month-start|month-end|add-months)$/.test(node.fn)) {
        const v = args[0] && typeof args[0] === 'object' && 'day' in args[0] ? args[0] : /^\d{4}-\d\d$/.test(String(args[0] ?? '')) ? dateVal(`${args[0]}-01`) : null;
        if (!v) return null;
        const [y, m, d] = v.iso.slice(0, 10).split('-').map(Number), on = (yy, mm, dd) => dateVal(new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10));
        if (node.fn === 'day') return d;
        if (node.fn === 'week-start') { const back = (v.day + 3) % 7; return dateVal(isoOf(v.day - (((back % 7) + 7) % 7))); }
        if (node.fn === 'month-start') return on(y, m, 1);
        if (node.fn === 'month-end') return on(y, m + 1, 0);
        const n = Math.trunc(num(args[1]) ?? 1), last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
        return on(y, m + n, Math.min(d, last));
      }
      if (node.fn === 'initials') return String(args[0] ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('');
      if (node.fn === 'upper') return String(args[0] ?? '').toUpperCase();
      if (node.fn === 'lower') return String(args[0] ?? '').toLowerCase();
      if (node.fn === 'streak') {
        // A dates field: the run of consecutive days ending today (or
        // yesterday, so a streak is not lost before today is ticked).
        const set = new Set(String((node.args[0].k === 'name' ? rawOf(scope, node.args[0].v) : args[0]) || '').split(/\s+/).filter(isDate).map(dayOf));
        let d = todayDay(); if (!set.has(d)) d -= 1;
        let n = 0; while (set.has(d)) { n++; d--; }
        return n;
      }
      return null;
    }
  }
  return null;
}
// Is this a length of time (seconds), and not a count of minutes?
const LENGTH = /^\d+(?::[0-5]\d){1,2}$/;
function lasts(n, scope) {
  if (n.len || n.span) return true;
  if (n.k === 'name' && /^(?!parent\.)[^.]+\.[^.]+$/.test(n.v)) { const [r, f] = n.v.split('.'); for (let s = scope; s; s = s.up || s.parent) if (s.rec?.refOf?.[r]) return s.page(s.rec.refOf[r])?.fields?.find((x) => x.name === f)?.type === 'duration'; }
  if (n.k === 'name' && scope?.calcs?.[n.v]?.said) return lasts(scope.calcs[n.v].said, scope);
  if (n.k === 'name') { const parts = n.v.split('.'), f = parts.pop(); let s = scope; while (parts[0] === 'parent' && s) { s = s.parent; parts.shift(); } for (; s; s = s.parent) if (s.rec?.types && f in s.rec.types) return s.rec.types[f] === 'duration' || (!!s.rec.spans && s.rec.spans.has(f)); return false; }
  // sum(before.length), max(rooms.stays.nights): by what the items it comes to say it is.
  if (n.k === 'agg') { if (n.series || n.fn === 'count' || n.fn === 'share' || !n.path.includes('.')) return false; const all = rowsAt(scope, n.path), one = all?.field && all.rows[0]?.s.rec; return !!one && (one.types?.[all.field] === 'duration' || !!one.spans?.has(all.field)); }
  return n.k === 'bin' ? (n.op === '/' && lasts(n.l, scope) && lasts(n.r, scope) ? false : lasts(n.l, scope) || lasts(n.r, scope)) : n.k === 'neg' ? lasts(n.e, scope) : n.k === 'fn' ? (n.args || []).some((a) => lasts(a, scope)) : false;
}
// Is this a day or a time of day, whether or not there is one now?
function dated(n, scope) {
  const is = (t) => t === 'date' || t === 'time' || t === 'datetime' || t === 'month';
  if (n.k === 'bin') return /[+-]/.test(n.op) && dated(n.l, scope);
  if (n.k === 'agg') { if (n.series || !/^(?:min|max|first|last)$/.test(n.fn)) return false; const all = rowsAt(scope, n.path); return !!all?.field && is(all.col?.fields?.find?.((f) => f.name === all.field)?.type); }
  if (n.k !== 'name' || n.v.includes('.')) return false;
  for (let s = scope; s; s = s.parent) if (s.rec?.types && n.v in s.rec.types) return is(s.rec.types[n.v]);
  return false;
}
function rawOf(scope, name) {
  if (name.includes('.')) { const v = lookup(scope, name); return v && typeof v === 'object' ? v.iso ?? null : v; }
  for (let s = scope; s; s = s.up || s.parent) { if (s.rec?.a && name in s.rec.a) return s.rec.a[name]; if (s.rec?.types && name in s.rec.types) return null; }
  return null;
}
function withTypes(r, fields) {
  if (r.types || !fields) return r;
  const types = {};
  const refOf = {};
  for (const f of fields) { types[f.name] = f.type; if (f.type === 'ref' || f.type === 'refs') refOf[f.name] = String(f.a?.of || '').replace(/^#/, ''); }
  return { ...r, types, refOf };
}
// Whether a rule holds: true, false, or null while a value it measures is
// still empty (nobody can say yet that an amount is over the limit).
const nothing = (v) => v === null || v === undefined || v === '';
export function verdict(ast, scope) {
  if (ast.k === 'not') { const v = verdict(ast.e, scope); return v === null ? null : !v; }
  if (ast.k === 'and' || ast.k === 'or') {
    const L = verdict(ast.l, scope), R = verdict(ast.r, scope), end = ast.k === 'or';
    return L === end || R === end ? end : L === null || R === null ? null : !end;
  }
  if (ast.k === 'cmp' && ast.op !== '=' && ast.op !== '!=' && (nothing(value(scope, ast.l)) || nothing(value(scope, ast.r)))) return null;
  return truthy(value(scope, ast));
}
export const truthy = (v) => v !== null && v !== undefined && v !== false && v !== 0 && v !== '' && !(typeof v === 'object' && 'collection' in v && !(v.collection.items || []).length);

// Whoever is here, among a few that are written down: by the value, or by the name people read.
export const oneOf = (few, v) => few?.find((o) => o.value === v || String(o.label).toLowerCase() === String(v).toLowerCase())?.value;
export function evaluate(src, scope) {
  const ast = typeof src === 'string' ? parse(src) : src;
  return value(scope, ast);
}
export const display = (v) => (v && typeof v === 'object' && 'day' in v ? v.iso : v);
export { isDate, dayOf, isoOf, minOf, CELL, RANGE };
