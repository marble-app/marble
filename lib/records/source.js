// Rows kept somewhere else: a file too large for a page, or one that other
// things use too. The list says where its rows come from and which to show.
//
//   rides: list of ride, from 'data/rides.csv' where borough = queens, by fare down, keep 20
//
// What is worked out about the list (count(rides), avg(rides.fare)) is worked
// out over every row that passes, not the few that are shown. The rows shown are
// items in the page like any other, and the answers are kept beside them with
// the time they were read, so the page opens the same with the file out of reach.
//
//   data-marble-seen='{"count(rides)":48210,"as of":"2026-12-31T09:20"}'
//
// A row's columns are the file's, so they are not changed here. A field the file
// does not have (a note, a star) is the page's own, and stays with its row.

import { parse as parseExpr, evaluate } from './expr.js';

const kept = new Map(); // path → { state, rows, columns, version }
const slug = (s) => String(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Quoted cells, commas and line breaks inside them, and either line ending.
export function parseRows(text, path = '') {
  const s = String(text).replace(/^\uFEFF/, '');
  if (/\.json$/i.test(path) || /^\s*[[{]/.test(s)) {
    let j = JSON.parse(s);
    if (!Array.isArray(j)) j = Object.values(j).find(Array.isArray) || [];
    return j.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [slug(k), v === null || typeof v === 'object' ? null : String(v)])));
  }
  const sep = /\.tsv$/i.test(path) || (s.split('\n', 1)[0].includes('\t') && !s.split('\n', 1)[0].includes(',')) ? '\t' : ',';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; continue; }
    if (c === '"' && !cur) { q = true; continue; }
    if (c === sep) { row.push(cur); cur = ''; continue; }
    if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.length > 1 || row[0]) rows.push(row); row = []; continue; }
    cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const names = (rows.shift() || []).map(slug);
  return rows.map((r) => Object.fromEntries(names.map((n, i) => [n, r[i] ?? null])));
}
const typeOf = (rows, name) => { let n = 0; for (const r of rows.slice(0, 40)) { const v = r[name]; if (v === null || v === '') continue; if (isNaN(+v)) return /^\d{4}-\d\d-\d\d/.test(v) ? 'date' : 'string'; n++; } return n ? 'number' : 'string'; };

export function keepSource(path, text) {
  if (text === null || text === undefined) { const was = kept.get(path); kept.set(path, { rows: null, version: (was?.version || 0) + 1, state: 'away' }); return kept.get(path); }
  let rows; try { rows = parseRows(text, path); } catch (e) { kept.set(path, { rows: null, version: 1, state: 'unread', says: e.message }); return kept.get(path); }
  const columns = Object.fromEntries(Object.keys(rows[0] || {}).map((n) => [n, typeOf(rows, n)]));
  const key = ['key', 'id'].find((k) => k in columns) || null;
  rows.forEach((r, i) => { Object.defineProperty(r, '__key', { value: String(key ? r[key] : `row-${i + 1}`).replace(/[^\w.-]+/g, '-') }); });
  kept.set(path, { state: 'ready', rows, columns, version: (kept.get(path)?.version || 0) + 1, answers: new Map() });
  return kept.get(path);
}
export const sourceAt = (path) => kept.get(path) || null;

// ---- an expression written out again, for naming an answer
export function said(n) {
  if (!n) return '';
  switch (n.k) {
    case 'num': return String(n.v);
    case 'str': return `'${n.v}'`;
    case 'name': return n.v;
    case 'bool': return String(n.v);
    case 'cmp': case 'bin': return `${said(n.l)} ${n.op} ${said(n.r)}`;
    case 'and': case 'or': return `${said(n.l)} ${n.k} ${said(n.r)}`;
    case 'not': return `not ${said(n.e)}`;
    case 'neg': return `-${said(n.e)}`;
    case 'agg': return `${n.fn}(${n.path}${n.series ? ` in ${said(n.series.from)}${n.series.to ? ` to ${said(n.series.to)}` : ''}${n.series.step ? ` step ${said(n.series.step)}` : ''}` : ''}${n.where ? ` where ${said(n.where)}` : ''}${(n.order || []).map(([k, down]) => ` by ${k}${down ? ' down' : ''}`).join('')})`;
    case 'fn': return `${n.fn}(${(n.args || []).map(said).join(', ')})`;
    default: return n.k;
  }
}
const namesIn = (n, out = new Set()) => { if (!n || typeof n !== 'object') return out; if (n.k === 'name') out.add(n.v); for (const k of ['l', 'r', 'e']) namesIn(n[k], out); for (const a of n.args || []) namesIn(a, out); return out; };
const parsed = new Map();
const ast = (t) => { if (!parsed.has(t)) { let a = null; try { a = parseExpr(t); } catch { /* the check says so */ } parsed.set(t, a); } return parsed.get(t); };

// Every row that passes, once for each set of outside values it was asked with.
function passing(src, from, scope, fields) {
  const w = from.where ? ast(from.where) : null;
  if (!w) return src.rows;
  const outside = [...namesIn(w)].filter((x) => !(x.split('.')[0] in src.columns)).map((x) => [x, plain(evaluate({ k: 'name', v: x.replace(/^parent\./, '') }, scope))]);
  const key = `rows ${from.where} ${JSON.stringify(outside)}`;
  if (!src.answers.has(key)) src.answers.set(key, filter(src, src.rows, w, scope, fields));
  return src.answers.get(key);
}
const plain = (v) => (v && typeof v === 'object' ? v.iso ?? null : v ?? null);
const rowScope = (src, scope, fields) => { const types = { ...src.columns }; for (const [n, f] of fields || []) if (n in types && f.type !== 'text') types[n] = f.type; const rec = { a: null, t: {}, sub: {}, types, refOf: {} }; return { rec, parent: scope, page: scope.page, calcs: null }; };
function filter(src, rows, w, scope, fields) {
  const s = rowScope(src, scope, fields), out = [];
  for (const r of rows) { s.rec.a = r; if (truthyOf(evaluate(w, s))) out.push(r); }
  return out;
}
const truthyOf = (v) => !(v === null || v === undefined || v === false || v === 0 || v === '');

// ask(from, fields, node, scope) → the answer over every row, or undefined
// when the rows are not here.
export function ask(from, fields, node, scope) {
  const src = kept.get(from.path);
  if (!src?.rows) return undefined;
  const outside = [...namesIn(node.where), ...namesIn(from.where ? ast(from.where) : null)].filter((x) => !(x.split('.')[0] in src.columns)).map((x) => [x, plain(evaluate({ k: 'name', v: x.replace(/^parent\./, '') }, scope))]);
  const key = `${said(node)} ${from.where || ''} ${JSON.stringify(outside)}`;
  if (src.answers.has(key)) return src.answers.get(key);
  const all = passing(src, from, scope, fields), hit = node.where ? filter(src, all, node.where, scope, fields) : all;
  const field = node.path.split('.')[1];
  let v = null;
  if (node.fn === 'count') v = field ? hit.filter((r) => r[field]).length : hit.length;
  else if (node.fn === 'share') v = all.length ? (hit.length / all.length) * 100 : 0;
  else {
    let n = 0, sum = 0, lo = Infinity, hi = -Infinity;
    for (const r of hit) { const x = r[field]; if (x === null || x === undefined || x === '' || isNaN(+x)) continue; n++; sum += +x; if (+x < lo) lo = +x; if (+x > hi) hi = +x; }
    v = node.fn === 'sum' ? sum : !n ? null : node.fn === 'avg' ? sum / n : node.fn === 'min' ? lo : node.fn === 'max' ? hi : null;
  }
  src.answers.set(key, v);
  return v;
}
// The rows to show: those that pass, in the order asked for, and no more of them
// than are kept.
export function shown(from, fields, scope) {
  const src = kept.get(from.path);
  if (!src?.rows) return null;
  let rows = passing(src, from, scope, fields);
  if (from.by) { const [name, down] = from.by, num = src.columns[name] === 'number'; rows = [...rows].sort((a, b) => (num ? +a[name] - +b[name] : String(a[name]).localeCompare(String(b[name]))) * (down ? -1 : 1)); }
  return rows.slice(0, from.keep || 50).map((r) => ({ key: r.__key, values: r }));
}
