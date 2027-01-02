// What a page works out from its own parts, written where it is shown: totals,
// labels, the value in a control. The runtime does it for the page, and the
// copy of the page that shows what a choice would come to (preview.js) for that.
import { evaluate, oneOf } from './expr.js';
import { PLACE, placeOf } from './place.js';
import { placedList, around, EACH, eachNow, headsNow, isList, broken, calc, cannot, cannotPress, display, drawsPressed, formatOutput, formatWorked, holding, inOrder, leftOut, letsOf, limitsOf, listFor, lockedNow, mayPoint, meIn, named, NUMERIC, plainOf, pointsOf, readExpr, scopeFor, ownerContainer, recordOf, ROW, rowOf, seenIn, shownNow, titleOf, TYPES, viewRow } from './core.js';
import { parseDo, readSpan, saySpan, VERBS } from './decl.js';

export function drawn(el, text) {
  // What a page works out goes in a page-only child, so the file never holds it.
  let span = [...el.children].find((c) => c.hasAttribute('data-marble-drawn'));
  if (!span) {
    // An element of its own, so a page's rules for a span are not about it.
    span = el.namespaceURI === 'http://www.w3.org/2000/svg' && el.localName !== 'foreignObject' ? el.ownerDocument.createElementNS(el.namespaceURI, 'tspan') : el.ownerDocument.createElement('marble-value');
    span.setAttribute('data-marble-transient', '');
    span.setAttribute('data-marble-drawn', '');
    el.appendChild(span);
  }
  if (span.textContent !== text) span.textContent = text;
}

export function recordsIn(model) {
  const recs = new Map(), all = [];
  const visit = (c) => { for (const r of c.records) { recs.set(r.el, r); all.push(r); for (const s of Object.values(r.sub)) visit(s); } };
  for (const c of model.list) visit(c);
  return { recs, all };
}

// A link goes where the value says: <a data-marble-field="site">Read it</a>. With words of
// its own it keeps them; without, it shows the address, short of its https://.
const GOES = /^(?:https?:\/\/|mailto:|tel:|#|\/(?!\/))\S/i, MAIL = /^[^\s@:/]+@[^\s@/]+\.[^\s@/]+$/;
function goes(el, v, f, write) {
  if (el.localName !== 'a' || !/^(?:url|email)$/.test(f?.type || '')) return write();
  const to = typeof v !== 'string' ? null : GOES.test(v.trim()) ? v.trim() : MAIL.test(v.trim()) ? `mailto:${v.trim()}` : null;
  const own = [...el.childNodes].some((n) => (n.nodeType === 1 ? !n.hasAttribute('data-marble-drawn') : n.nodeType === 3 && n.data.trim()));
  put(el, 'href', to);
  if (!own) { if (to && /^https?:/i.test(to)) drawn(el, to.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/$/, '')); else write(); }
}

const PICTURED = /^(?:img|video|audio|source)$/;
// Everything worked out, and every value shown in words.
export function drawWorked(model, root, { recs, all } = recordsIn(model)) {
  for (const v of model.points) put(v.el, v.el.localName === 'path' ? 'd' : 'points', pointsOf(model, v));
  for (const out of model.outputs) {
    if (!out.ast) continue;
    const rec = out.recEl ? recs.get(out.recEl) : null;
    let v;
    try { v = calc(model, out.ast, rec, null, out.el); } catch { v = null; }
    if (out.v2 && PICTURED.test(out.el.localName)) { put(out.el, 'src', v ? String(v) : null); continue; }
    if (out.v2) { if (!gauge(out.el, v, out.shape)) goes(out.el, v, out.shape, () => drawn(out.el, formatWorked(v, out.shape, model))); continue; }
    drawn(out.el, formatOutput(v, out.format, out.el.getAttribute('data-marble-currency') || 'USD'));
  }
  // Language 2 says every place one way (data-marble-field); core has already
  // sorted what is drawn from what sets a value.
  for (const { el, rec, f } of model.shows) {
    let v = rec.values[f.name];
    if (PICTURED.test(el.localName)) { if (f.ast) try { v = calc(model, f.ast, rec); } catch { v = null; } put(el, 'src', v ? String(v) : null); continue; }
    if (f.ast) try { v = calc(model, f.ast, rec); } catch { v = null; }
    if (gauge(el, v, f.minBy || f.maxBy ? limitsOf(model, rec, f) : f)) continue;
    goes(el, v, f, () => drawn(el, f.ast ? formatWorked(v, f, model) : f.type === 'toggle' && !f.as ? (v === null ? 'No' : 'Yes') : TYPES[f.type] === 'words' ? String(v ?? '').replace(/<[^>]*>/g, '') || f.orElse || '' : display(f, v, model)));
  }
  // The first spelling's marks, looked for in each record only where there are any.
  if (!root.querySelector('[data-marble-show]')) return;
  for (const r of all) for (const el of r.el.querySelectorAll('[data-marble-show]')) {
    if (recordOf(model, el) !== r) continue;
    const f = r.coll.schema.fields.get(el.getAttribute('data-marble-show'));
    if (!f) continue;
    let raw = r.values[f.name];
    if (f.calc) { try { raw = calc(model, f.ast, r); raw = raw === null ? null : String(raw); } catch { raw = null; } }
    drawn(el, display(f, raw, model));
  }
}

// A gauge stands at its value: <meter data-marble-field="share">.
function gauge(el, v, f) {
  if (el.localName !== 'meter' && el.localName !== 'progress') return false;
  if (f?.type === 'duration' && typeof v === 'string') v = readSpan(v);
  const n = v === null || v === '' || v === undefined || isNaN(+v) ? 0 : +v, set = (k, x) => { if (+el.getAttribute(k) !== x || !el.hasAttribute(k)) el.setAttribute(k, String(x)); };
  const mine = new Set((el.getAttribute('data-marble-ranged') || '').split(' ').filter(Boolean));
  for (const [k, x] of [['max', f?.max ?? (f?.type === 'percent' ? 100 : null)], ['min', el.localName === 'meter' ? f?.min ?? null : null], ['value', n]]) if (x !== null && (k === 'value' || mine.has(k) || !el.hasAttribute(k))) { set(k, x); mine.add(k); }
  const words = [...mine].join(' ');
  if (el.getAttribute('data-marble-ranged') !== words) el.setAttribute('data-marble-ranged', words);
  return true;
}

// ------------------------------------------------------------ views
// The rows of a view: one for each item it shows, made from its template and
// kept in step. They are the page's, so the file never holds them. True when a
// row came or went, so what is in the rows has to be read.
const ID = 'data-marble-id';
export function drawRows(model) {
  let changed = false;
  for (const view of model.views) {
    const el = view.el, made = viewRow(el);
    if (!made) continue;
    const t = [...el.children].find((c) => c.localName === 'template' && !c.hasAttribute(EACH)), from = made.outerHTML;
    const have = new Map([...el.children].filter((c) => c.hasAttribute(ROW)).map((c) => [c.getAttribute(ROW), c]));
    if (el.__marbleRow !== from) { for (const r of have.values()) r.remove(); if (have.size) changed = true; have.clear(); el.__marbleRow = from; }
    let last = t;
    for (const r of seenIn(model, view)) {
      const id = r.id || (r.el.__marbleRowId ||= `row-${Math.random().toString(36).slice(2, 9)}`);
      let row = have.get(id);
      have.delete(id);
      if (!row) {
        row = el.ownerDocument.importNode(made, true);
        for (const n of [row, ...row.querySelectorAll(`[${ID}]`)]) n.removeAttribute(ID);
        row.setAttribute('data-marble-transient', '');
        row.setAttribute(ROW, id);
        changed = true;
      }
      row.__marbleItem = r.el;
      for (const { name, value } of r.el.attributes) if (/^data-(?!marble-)/.test(name) && row.getAttribute(name) !== value) row.setAttribute(name, value);
      for (const { name } of [...row.attributes]) if (/^data-(?!marble-)/.test(name) && !r.el.hasAttribute(name) && !made.hasAttribute(name)) row.removeAttribute(name);
      let next = last.nextElementSibling;
      while (next?.hasAttribute(EACH)) next = next.nextElementSibling;
      if (next !== row) { put1(el, row, last.nextSibling); changed = true; }
      last = row;
    }
    for (const r of have.values()) { r.remove(); changed = true; }
  }
  return changed;
}
// One for each of something (each day in events), and the headings within a list.
// A row is a part of its own that only the page has, so what is in it reads, adds
// and is pressed as in any other part.
export function drawEach(model) {
  let changed = false;
  for (const v of model.eaches) {
    const made = viewRow(v.el), t = made && [...v.el.children].find((c) => c.localName === 'template' && !c.hasAttribute(EACH));
    if (!t) continue;
    const { rows, decl } = eachNow(model, v);
    if (stand(v.el, made, t, v.each.name, decl, rows.map((value) => ({ value, before: null })))) changed = true;
  }
  return changed;
}
export function drawHeads(model) {
  let changed = false;
  for (const v of model.heads) { const { at, decl } = headsNow(model, v); if (stand(v.el, v.row, v.head, v.each.name, decl, at)) changed = true; }
  return changed;
}
function stand(el, made, t, name, decl, rows) {
  let changed = false;
  const from = made.outerHTML, mine = [...el.children].filter((c) => c.__marbleEach === t), have = new Map();
  for (const r of mine) if (r.__marbleFrom !== from) { r.remove(); changed = true; } else { const k = r.getAttribute(EACH); if (!have.has(k)) have.set(k, []); have.get(k).push(r); }
  let last = t;
  for (const { value, before } of rows) {
    const k = value ?? '';
    let row = have.get(k)?.shift();
    if (!row) {
      row = el.ownerDocument.importNode(made, true);
      for (const n of [row, ...row.querySelectorAll(`[${ID}]`)]) n.removeAttribute(ID);
      row.setAttribute('data-marble-transient', '');
      row.setAttribute(EACH, k);
      row.__marbleEach = t; row.__marbleFrom = from;
      changed = true;
    }
    if (row.getAttribute('data-marble-part') !== decl) { row.setAttribute('data-marble-part', decl); changed = true; }
    if (value === null) { if (row.hasAttribute(`data-${name}`)) row.removeAttribute(`data-${name}`); } else if (row.getAttribute(`data-${name}`) !== value) row.setAttribute(`data-${name}`, value);
    if (before ? before.previousElementSibling !== row : last.nextElementSibling !== row) { put1(el, row, before || last.nextSibling); changed = true; }
    last = row;
  }
  for (const l of have.values()) for (const r of l) { r.remove(); changed = true; }
  return changed;
}
// All that a page draws of its lists, until nothing more comes of it. `read` is
// asked for the page again after each change, and the last reading is returned.
export function drawLists(read, inOrderToo = true) {
  let model = read(), waits = false;
  const more = () => { for (let i = 0; i < 8 && (model.views.length || model.eaches.length); i++) { const a = drawRows(model), b = drawEach(model); if (!a && !b) break; model = read(); } };
  more();
  if (inOrderToo) waits = arrange(model);
  for (let i = 0; i < 4 && model.heads.length && drawHeads(model); i++) { model = read(); more(); }
  return { model, waits };
}
// Moved without losing what is typed or playing in it, where a browser can.
function put1(parent, el, before) {
  if (el.isConnected && parent.isConnected && parent.moveBefore) { try { parent.moveBefore(el, before); return; } catch { /* the plain way */ } }
  parent.insertBefore(el, before);
}
// Items stand in the order their list is kept in. That is how the list is shown,
// so nothing is filed, and a list somebody is typing in waits until they leave.
export function arrange(model) {
  let waits = false;
  const visit = (coll) => {
    (coll.order || []).forEach((o, i) => {
      if (!o?.by.length) return;
      const c = coll.containers[i], mine = coll.records.filter((r) => ownerContainer(r.el) === c), parent = mine[0]?.el.parentElement;
      const here = mine.filter((r) => r.el.parentElement === parent), want = inOrder(model, coll, here, o.by, coll.parentRec, c);
      if (want.every((r, j) => r === here[j])) return;
      const at = c.ownerDocument.activeElement;
      if (at && at !== c && c.contains(at) && (at.isContentEditable || /^(?:input|textarea|select)$/.test(at.localName))) { waits = true; return; }
      const els = new Set(here.map((r) => r.el)), next = (n) => { while (n && !els.has(n)) n = n.nextElementSibling; return n; };
      let cur = here[0].el;
      for (const r of want) { if (r.el === cur) { cur = next(cur.nextElementSibling); continue; } put1(parent, r.el, cur || here[here.length - 1].el.nextSibling); }
      coll.records.sort((a, b) => (a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1));
    });
    for (const r of coll.records) for (const s of Object.values(r.sub)) visit(s);
  };
  for (const c of model.list) visit(c);
  return waits;
}

// ------------------------------------------------------------ values for the look
// A style sheet may ask for a number or a colour by name, var(--marble-share),
// and for what holds, [data-marble-is~="late"] or [data-marble-is~="tab=notes"].
// Only what the page's styles ask for is written, and never in the file.
const asks = new WeakMap();
const FOUND = /--marble-([a-z][a-z0-9_-]*)/g;
function askedFor(root) {
  const names = new Set();
  let is = false;
  const read = (holder, text) => { let a = asks.get(holder); if (!a || a.text !== text) asks.set(holder, a = { text, names: [...text.matchAll(FOUND)].map((m) => m[1]), is: text.includes('data-marble-is') }); for (const n of a.names) names.add(n); is ||= a.is; };
  for (const s of root.querySelectorAll('style:not([data-marble-values])')) read(s, s.textContent);
  for (const e of root.querySelectorAll('[style*="--marble-"]')) read(e, e.getAttribute('style'));
  return { names, is };
}
const MINUTES = (v) => { const m = String(v).match(/(?:^|T)(\d{2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
export function styleValues(model, root, { all }) {
  const { names, is } = askedFor(root), doc = root.ownerDocument || root;
  const rules = [], rows = new Map();
  if (names.size || is) for (const r of root.querySelectorAll(`[${ROW}]`)) { const rec = recordOf(model, r); if (!rec) continue; if (!rows.has(rec)) rows.set(rec, []); rows.get(rec).push(r); }
  if (names.size || is || root.querySelector('[data-marble-is]')) for (const r of all) {
    if (!r.coll.v2) continue;
    const vars = [], on = [];
    let own = null;
    for (const f of r.coll.schema.fields.values()) {
      const wants = names.has(f.name);
      if (!wants && !is) continue;
      const said = f.type === 'toggle' || f.type === 'choice';
      if (!wants && !said) continue;
      const v = boundValue(model, r, f);
      if (is && v !== null && v !== undefined) { if (f.type === 'toggle') on.push(f.name); else if (f.type === 'choice') on.push(`${f.name}=${v}`); }
      if (!wants) continue;
      const css = f.type === 'toggle' ? (v === null ? 0 : 1) : v === null || v === undefined || v === '' ? null : NUMERIC.has(f.type) ? (isNaN(+v) ? null : +v) : f.type === 'duration' ? readSpan(v) : f.type === 'time' || f.type === 'datetime' ? MINUTES(v)  : f.type === 'choice' ? f.options.findIndex((o) => o.value === v) + 1 || null : f.type === 'ref' ? (named(model, f.scope || r.coll.scope, f.of)?.records || []).findIndex((x) => x.key === v || x.id === v) + 1 || null : f.type === 'color' ? (/^#[0-9a-f]{3,8}$/i.test(v) ? v : null) : null;
      if (css !== null) vars.push([`--marble-${f.name}`, String(css)]);
    }
    const word = on.join(' ') || null;
    put(r.el, 'data-marble-is', word);
    if (vars.length && r.id) rules.push(`[${ID}="${r.id.replace(/["\\]/g, (c) => '\\' + c)}"]{${vars.map(([k, v]) => `${k}:${v}`).join(';')}}`);
    for (const row of rows.get(r) || []) for (const [n, ast] of letsOf(row) || []) {
      let v = null; try { v = evaluate(ast, scopeFor(model, r, null, row)); } catch { /* the check says so */ }
      if (names.has(n)) { const css = typeof v === 'boolean' ? +v : typeof v === 'number' ? v : typeof v === 'string' ? (/^#[0-9a-f]{3,8}$/i.test(v) ? v : null) ?? MINUTES(v) ?? (v === '' || isNaN(+v) ? null : +v) : null; const k = `--marble-${n}`; if (css === null) row.style.removeProperty(k); else if (row.style.getPropertyValue(k) !== String(css)) row.style.setProperty(k, String(css)); }
      if (is && v === true) (own ||= new Map()).set(row, [...(own.get(row) || []), n]);
    }
    if (vars.length && !r.id && r.el.hasAttribute(EACH)) for (const [k, v] of vars) if (r.el.style.getPropertyValue(k) !== v) r.el.style.setProperty(k, v);
    for (const row of rows.get(r) || []) { put(row, 'data-marble-is', [word, ...(own?.get(row) || [])].filter(Boolean).join(' ') || null); for (const [k, v] of vars) if (row.style.getPropertyValue(k) !== v) row.style.setProperty(k, v); }
  }
  // data-marble-place: where its values say it stands.
  let bare = false;
  // What a day, a choice or a ref is wide by itself gives way to a width in the page's own CSS.
  const soft = /^--marble-(width|height)$/;
  for (const on of root.querySelectorAll(`[${PLACE}]`)) for (const el of placedList(model, on) ? [...on.children].filter((x) => x.localName !== 'template' && !x.hasAttribute(PLACE)) : [on]) {
    const css = placeOf(model, el, (r, f) => boundValue(model, r, f), on.getAttribute(PLACE));
    if (!css) continue;
    const id = el.getAttribute(ID), drawn = !id || el.closest(`[${ROW}]`);
    if (drawn) { for (const [k, v] of Object.entries(css)) if (el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v); if (!css.display && el.style.display === 'none') el.style.removeProperty('display'); if (Object.keys(css).some((k) => soft.test(k))) bare = true; } else {
      const at = `[${ID}="${id.replace(/["\\]/g, (c) => '\\' + c)}"]`, own = Object.entries(css).filter(([k]) => soft.test(k));
      rules.push(`${at}{${Object.entries(css).filter(([k]) => !soft.test(k)).map(([k, v]) => `${k}:${v}`).join(';')}}`);
      if (own.length) rules.push(`:where(${at}){${own.map(([k, v]) => `${k.match(soft)[1]}:${v}`).join(';')}}`);
    }
  }
  if (bare) for (const k of ['width', 'height']) rules.push(`:where([style*="--marble-${k}:"]){${k}:var(--marble-${k})}`);
  const text = rules.join('\n');
  let sheet = (root.head || root).querySelector('style[data-marble-values]');
  if (!sheet && !text) return;
  if (!sheet) { sheet = doc.createElement('style'); sheet.setAttribute('data-marble-transient', ''); sheet.setAttribute('data-marble-values', ''); (doc.head || doc.documentElement).appendChild(sheet); }
  if (sheet.textContent !== text) sheet.textContent = text;
}

// What a button gives a value: a word as it is, `this` for the part the button is
// in, or the value something of that name has here.
// The item that stands for whoever is here, in a list of people.
export function given(model, el, values, coll = null) {
  const d = new Date(), two = (n) => String(n).padStart(2, '0');
  const day = globalThis.__dpNow?.slice(0, 10) || `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const say = { today: day, now: globalThis.__dpNow || `${day}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`, me: model.me, none: null };
  const own = el ? recordOf(model, el) : null;
  const here = (k, v) => {
    const to = coll?.schema.fields.get(k);
    if (to?.options.some((o) => o.value === v)) return v;
    const called = to?.options.find((o) => String(o.label).toLowerCase() === String(v).toLowerCase());
    if (called) return called.value;
    // end=(start + 30): worked out where the button is.
    const sum = typeof v === 'string' && /^\([\s\S]*\)$/.test(v) ? v.slice(1, -1) : null;
    if (sum) try { return plainOf(evaluate(readExpr(model, sum, own, el, coll, k), scopeFor(model, own, null, el)), to || {}, model); } catch { return null; }
    if (v === 'now' && to?.type === 'time') return say.now.slice(11, 16);
    if (v === 'now' && to?.type === 'date') return day;
    if (v === 'me' && (to?.type === 'ref' || to?.type === 'refs')) return meIn(model, to) ?? model.me;
    if (v === 'me' && to?.options.length) return oneOf(to.options, model.me) ?? model.me;
    if (v in say) return say[v];
    // who=parent.key, film=now-on.next: a value of the part around it, or of what a ref points at.
    const way = el && to && typeof v === 'string' && v.match(/^([a-z][\w-]*)(?:\.[a-z][\w-]*)+$/);
    if (way && (way[1] === 'parent' || /^refs?$/.test(holding(model, el, way[1])?.coll.schema.fields.get(way[1])?.type))) try { return plainOf(evaluate(readExpr(model, v, own, el, coll, k), scopeFor(model, own, null, el)), to, model); } catch { return null; }
    if (!el || !/^[a-z][\w-]*$/.test(v)) return v;
    if (v === 'this') return own ? own.key || own.id : null;
    if (!to) return v;
    // A row that stands for a day has no key of its own: the key is that of the part it is in.
    if (v === 'key' && !holding(model, el, 'key')) { let r = own; while (r && /^each-/.test(r.kind || r.coll.kind || '') && around(model, r)) r = around(model, r); return r ? r.key || r.id : null; }
    const r = holding(model, el, v), f = r?.coll.schema.fields.get(v);
    return !f || isList(f) || (r.coll === coll && v === k && r === own) ? v : boundValue(model, r, f) ?? (TYPES[f.type] === 'words' ? '' : null);
  };
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, here(k, v)]));
}

// Every bound control and the field it stands for, whichever way it says so.
export function bindsIn(model, root, { all } = recordsIn(model)) {
  const list = model.binds.map(({ el, rec, f }) => ({ el, rec, f }));
  if (root.querySelector('[data-marble-bind]')) for (const r of all) for (const el of r.el.querySelectorAll('[data-marble-bind]')) {
    const f = recordOf(model, el) === r ? r.coll.schema.fields.get(el.getAttribute('data-marble-bind')) : null;
    if (f) list.push({ el, rec: r, f });
  }
  return list;
}

export function boundValue(model, rec, f) {
  const v = rec.values[f.name];
  if (!f.ast) return v;
  try { const w = calc(model, f.ast, rec); return w === null || w === false ? null : w === true ? '' : String(w); } catch { return null; }
}

// A checkbox with a value of its own stands for one of several: days: any of mon | tue.
export const oneOfMany = (el, f) => el.type === 'checkbox' && el.hasAttribute('value') && /^(?:tags|refs|dates)$/.test(f?.type || '');
export function showIn(el, v, f = null) {
  if (oneOfMany(el, f)) { const on = String(v ?? '').split(/\s+/).includes(el.getAttribute('value')); if (el.checked !== on) el.checked = on; }
  else if (el.type === 'checkbox') { if (el.checked !== (v !== null)) el.checked = v !== null; }
  // A radio button stands for one value: which is on follows the file, what it
  // stands for does not.
  else if (el.type === 'radio') { const on = (v ?? '') === el.value; if (el.checked !== on) el.checked = on; }
  else if (el.multiple && el.localName === 'select') { const on = new Set(String(v ?? '').split(/\s+/)); for (const o of el.options) if (o.selected !== on.has(o.value)) o.selected = on.has(o.value); }
  else { const want = f?.type === 'duration' && !/^(?:range|number)$/.test(el.type) && /^\d+(?:\.\d+)?$/.test(v ?? '') ? saySpan(+v) : v ?? ''; if (el.value !== want) el.value = want; }
}

// A select with no options of its own offers the field's: a choice's options, or
// the records a ref points into (by key, shown by title).
export function offer(model, el, f, rec = null) {
  if (el.localName !== 'select' || el.querySelector('option:not([data-marble-transient])')) return;
  let opts = f.options.map((o) => [o.value, o.label]);
  const target = (f.type === 'ref' || f.type === 'refs' || f.type === 'person') && f.of ? named(model, f.scope, f.of) : null;
  if (target) {
    // What it points at now stays among them, though it is no longer one to choose.
    const has = new Set(String(rec?.values[f.name] ?? '').split(/\s+/)), may = f.amongAst ? new Set(mayPoint(model, f, rec)) : null;
    opts = target.records.filter((x) => !may || may.has(x) || has.has(x.key) || has.has(x.id)).map((x) => [x.key || x.id, titleOf(x) || x.key || x.id]);
    if (!f.required && !el.multiple) opts.unshift(['', f.noneSays || '—']);
  }
  if (f.none && !target && !el.multiple) opts = [['', f.noneSays || '—'], ...opts];
  // Words with no list to choose from are still what it stands at.
  const at = rec?.values[f.name];
  if (!opts.length && !target && !f.options.length && at) opts = [[at, at]];
  const want = opts.map(([v, l]) => `${v}\u0001${l}`).join('\u0002');
  if (el.__marbleOpts === want) return;
  for (const o of [...el.querySelectorAll('option[data-marble-transient]')]) o.remove();
  for (const [v, l] of opts) {
    const opt = el.ownerDocument.createElement('option');
    opt.value = v; opt.textContent = l;
    opt.setAttribute('data-marble-transient', '');
    el.appendChild(opt);
  }
  el.__marbleOpts = want;
}

// A rule a record breaks is marked; nothing is repaired.
export function markBroken(model, r) {
  const says = [];
  for (const rule of r.coll.schema.rules) { if (rule.all) continue; try { if (broken(model, r.coll, rule.ast, r)) says.push(rule.says); } catch { /* reported by the check */ } }
  put(r.el, 'data-marble-broken', says.join(' · ') || null);
}
// A button whose act cannot be done now is dimmed, and says why when pressed.
export function markCannot(model, root) {
  for (const b of root.querySelectorAll('[data-marble-do]')) {
    const verb = b.getAttribute('data-marble-do').trim();
    let why = null;
    if (/^[a-z][\w-]*$/.test(verb) && !VERBS.has(verb)) { try { why = cannot(model, holding(model, b, verb, (r) => r.coll.schema.acts?.has(verb)) || recordOf(model, b), verb); } catch { /* it says so when pressed */ } }
    if (!why) { try { why = cannotPress(model, b); } catch { /* it says so when pressed */ } }
    if (!why && /^(?:add|remove|set|toggle|cycle|up|down|move)\b/.test(verb)) why = shutFor(model, b, verb);
    put(b, 'data-marble-cannot', why || null);
    if (drawsPressed(b)) markPressed(model, b, verb);
  }
}
// Nothing is added to, taken from or set in a part that is locked now.
function shutFor(model, b, text) {
  const g = parseDo(text);
  if (g.many) return null;
  if (g.verb === 'add') { const coll = listFor(model, b, g.list), f = coll?.parentRec?.coll.schema.fields.get(coll.field); if (g.list && !coll) return `There is no list called ${g.list} here`; return f ? lockedNow(model, coll.parentRec, f) : null; }
  if (/^(?:set|toggle|cycle)$/.test(g.verb)) { for (const k of g.verb === 'set' ? Object.keys(g.values) : g.args.slice(0, 1)) { const r = holding(model, b, k), why = r && lockedNow(model, r, r.coll.schema.fields.get(k)); if (why) return why; } return null; }
  const r = recordOf(model, b), list = r?.coll.parentRec, f = list?.coll.schema.fields.get(r.coll.field);
  return f ? lockedNow(model, list, f) : null;
}
// 15:00 and 900 are one length of time, however the file has it.
const same = (f, a, b) => { if (a === null || b === null || a === undefined || b === undefined || a === '' || b === '') return false; try { return f.type === 'duration' ? readSpan(a) === readSpan(b) : NUMERIC.has(f.type) ? +a === +b : false; } catch { return false; } };
// A button that sets what is set already, or turns on what is on, shows it.
function markPressed(model, b, text) {
  // What lights a button that does several things is the first of them.
  const g = parseDo(text); if (!g.verb || g.many) return;
  const names = g.verb === 'set' || (g.verb === 'toggle' && !g.args.length) ? Object.keys(g.values) : g.args.slice(0, 1);
  const on = names.length > 0 && names.every((k) => {
    const r = holding(model, b, k), f = r?.coll.schema.fields.get(k);
    if (!f || isList(f)) return false;
    if (g.verb === 'toggle' && k in g.values) { const one = given(model, b, { [k]: g.values[k] }, r.coll)[k]; return !!one && String(r.values[k] ?? '').split(/\s+/).includes(String(one)); }
    if (g.verb === 'toggle') return r.values[k] !== null;
    const want = given(model, b, { [k]: g.values[k] }, r.coll)[k];
    return f.type === 'toggle' ? (r.values[k] !== null) === !/^(?:no|false|off)$/.test(String(want ?? 'no')) : String(r.values[k] ?? '') === String(want ?? '') || same(f, r.values[k], want);
  });
  put(b, /^(?:tab|option)$/.test(b.getAttribute('role') || '') ? 'aria-selected' : 'aria-pressed', String(on));
}
// A panel is there only while what it says holds (data-marble-when), and an item
// while it answers what its list asks. One being typed in stays until it is left.
export function markUnseen(model) {
  const out = leftOut(model), at = model.root.ownerDocument?.activeElement ?? model.root.activeElement;
  for (const el of out) if (at && el.contains(at) && !el.hasAttribute('data-marble-unseen')) out.delete(el);
  for (const w of model.whens) if (!shownNow(model, w)) out.add(w.el);
  for (const el of model.root.querySelectorAll('[data-marble-unseen]')) if (!out.has(el)) el.removeAttribute('data-marble-unseen');
  for (const el of out) put(el, 'data-marble-unseen', '');
}
const put = (el, name, v) => { if (v === null) { if (el.hasAttribute(name)) el.removeAttribute(name); } else if (el.getAttribute(name) !== v) el.setAttribute(name, v); };
