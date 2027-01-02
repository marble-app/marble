// Changing what a part is, as a gesture.
//
// Filling in a bill is one kind of change; deciding that every bill also has a
// tip is another, and it used to be only an agent's to make. It is the same kind
// of thing in the file: a declaration is an attribute, so a new line in it is a
// setAttr on every part of that kind, filed, merged and taken back like a new
// amount. This plans that, for a person's form, a script and a command line alike.
//
//   { do: 'declare', kind | record, line: 'tip: money, min 0' }   add the line, or
//                                        change the one that has its name
//   { do: 'declare', kind | record, remove: 'tip' }               (or 'do settle',
//                                        or a whole must: line)
//   { do: 'declare', text: 'bill { … }' }                         all of it at once
//
// One step does all that the line means: the declaration on every part of the
// kind and in the template new ones come from; the values already there, in the
// form the new type has; and, for a new line, something on each part to see and
// change it with (`show: false` leaves that to the page). A line whose values
// cannot be read the new way, or that something else on the page still uses, is
// refused with the reason and nothing is changed.
import { parseDecl, splitTop, parseDo, parsePlace, labelOf, formatDecl, linksOf, saidOn, unlinked } from './decl.js';
import { readModel, validate, normalize, resolveRecord, withOps, fileHTML, titleOf, TYPES, NUMERIC } from './core.js';

const PART = 'data-marble-part', FIELD = 'data-marble-field', DO = 'data-marble-do', ID = 'data-marble-id';
const kindIn = (el) => (el.getAttribute(PART) || '').split('{')[0].trim();
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export function linesOf(text) {
  const s = String(text ?? '').trim(), i = s.indexOf('{');
  return i < 0 ? [] : splitTop(s.slice(i + 1, s.endsWith('}') ? -1 : undefined), ';').map((l) => l.replace(/\s+/g, ' ').trim());
}
// What a line is known by: the field's name, "do <act>", or the whole of a rule.
export function lineName(line) {
  const act = String(line).match(/^do\s+([^\s:]+)\s*:/);
  if (act) return `do ${act[1]}`;
  const name = String(line).slice(0, String(line).indexOf(':')).trim();
  return name === 'must' ? String(line).replace(/\s+/g, ' ').trim() : name;
}
export const partsOf = (root, kind) => [...root.querySelectorAll(`[${PART}]`)].filter((el) => kindIn(el) === kind && !el.closest('[data-marble-transient]'));
const templatesOf = (root) => [...root.querySelectorAll('template')].filter((t) => t.content && !t.closest('[data-marble-transient]'));
// Inside one part and not in a part within it.
const own = (part, sel) => [...part.querySelectorAll(sel)].filter((el) => el.closest(`[${PART}]`) === part);

const INPUT = { number: 'number', money: 'number', percent: 'number', rating: 'number', date: 'date', time: 'time', datetime: 'datetime-local', month: 'month', color: 'color', email: 'email', url: 'url' };
// Something to see and change a new line with, in the plainest form that works.
// In a table it is a cell, and where the table has headings (`headed`) the
// column's own heading says what it is.
function shownAs(line, decl, cell, headed, id) {
  const act = line.match(/^do\s+([^\s:]+)\s*:/)?.[1];
  const named = () => { const x = id(); return x ? ` ${ID}="${x}"` : ''; };
  const wrap = (html) => (cell ? `<td${named()}>${html}</td>` : html);
  if (act) return wrap(`<button${named()} type="button" ${DO}="${act}">${esc(labelOf(act))}</button>`);
  const name = lineName(line), f = decl.fields.get(name);
  if (!f || f.type === 'records' || f.type === 'these' || f.type === 'image' || f.type === 'file') return null;
  const label = headed ? '' : esc(f.label || labelOf(name));
  const gap = cell ? '' : ' style="margin-inline-end: .5em"';
  const says = headed ? ` aria-label="${esc(f.label || labelOf(name))}"` : '';
  if (headed && f.calc) return wrap(`<output${named()} ${FIELD}="${name}"></output>`);
  if (headed && TYPES[f.type] === 'words') return `<td${named()} ${FIELD}="${name}"></td>`;
  if (headed) return wrap(f.type === 'choice' || f.type === 'ref' ? `<select${named()} ${FIELD}="${name}"${says}></select>` : `<input${named()} type="${f.type === 'toggle' ? 'checkbox' : INPUT[f.type] || 'text'}" ${FIELD}="${name}"${says}>`);
  if (f.calc) return wrap(`<span${named()}${gap}>${label} <output${named()} ${FIELD}="${name}"></output></span>`);
  if (TYPES[f.type] === 'words') return wrap(`<span${named()}${gap}>${label} <span${named()} ${FIELD}="${name}" style="display: inline-block; min-width: 6em; border-bottom: 1px solid"></span></span>`);
  if (f.type === 'toggle') return wrap(`<label${named()}${gap}><input${named()} type="checkbox" ${FIELD}="${name}"> ${label}</label>`);
  if (f.type === 'choice' || f.type === 'ref') return wrap(`<label${named()}${gap}>${label} <select${named()} ${FIELD}="${name}"></select></label>`);
  return wrap(`<label${named()}${gap}>${label} <input${named()} type="${INPUT[f.type] || 'text'}" ${FIELD}="${name}"></label>`);
}
// Where it goes: with the other values, before the buttons that come after them.
function spotFor(part) {
  const kids = [...part.children].filter((k) => !k.hasAttribute('data-marble-transient'));
  const has = (k, sel) => k.matches(sel) || (!k.hasAttribute(PART) && !!k.querySelector(sel));
  let last = -1;
  kids.forEach((k, i) => { if (has(k, `[${FIELD}]`)) last = i; });
  return kids.slice(last + 1).find((k) => has(k, `[${DO}]`)) || null;
}
// The headings of the table a row part is in, when they stand one to a cell.
function headFor(row) {
  if (row.localName !== 'tr') return null;
  const head = [...(row.closest('table')?.querySelectorAll('tr') || [])].find((r) => !r.closest(`[${PART}]`) || r.closest(`[${PART}]`).contains(row.closest('table')));
  return head && head !== row && head.querySelector('th') && head.children.length === row.children.length ? head : null;
}
// What on a part is there only for a line that goes: its value's element, its
// control, its button, and the label around it when it holds nothing else.
function shownFor(part, name) {
  const act = name.match(/^do (.+)$/)?.[1];
  const hits = act ? own(part, `[${DO}]`).filter((b) => parseDo(b.getAttribute(DO)).verb === act)
    : [...own(part, `[${FIELD}]`).filter((el) => parsePlace(el.getAttribute(FIELD))?.name === name),
      ...own(part, `[${DO}]`).filter((b) => { const g = parseDo(b.getAttribute(DO)); return (g.verb === 'toggle' || g.verb === 'cycle') && g.args[0] === name; })];
  return [...new Set(hits.map((el) => {
    let up = el;
    while (up.parentElement && up.parentElement !== part && /^(label|span|td)$/.test(up.parentElement.localName) && up.parentElement.querySelectorAll('*').length === up.querySelectorAll('*').length + 1) up = up.parentElement;
    return up;
  }))];
}

// The line, on this kind or another, that reads a field of this kind.
function readerOf(root, templates, kind, name, after) {
  const word = (s) => ` ${s.replace(/'[^']*'|"[^"]*"/g, ' ')} `;
  const bare = new RegExp(`[^\\w.-]${name}(?![\\w-])`), dotted = new RegExp(`([a-z][\\w-]*)\\.${name}(?![\\w-])`, 'g');
  const decls = new Map();
  const visit = (r) => { for (const el of r.querySelectorAll(`[${PART}]`)) { const d = parseDecl(el.getAttribute(PART)); if (d.declared) decls.set(d.kind, d); } };
  visit(root); for (const t of templates) visit(t.content);
  const leads = new Set(['parent']);
  for (const d of decls.values()) for (const [n, f] of d.fields) if (f.list === kind || f.of === kind) leads.add(n);
  const reads = (s, mine) => (mine && bare.test(word(s))) || [...word(s).matchAll(dotted)].some((m) => leads.has(m[1]));
  for (const d of decls.values()) {
    for (const line of d.kind === kind ? after : linesOf(d.source)) {
      const i = line.indexOf(':'), n = lineName(line), says = /^must\s*:/.test(line) ? 'A rule' : `“${labelOf(n.replace(/^do /, ''))}”`;
      if (!/^(must\s*:|do\s)/.test(line) && !/calc\s*\(/.test(line)) continue;
      if (reads(line.slice(i + 1), d.kind === kind)) return `${says} of ${d.kind === kind ? `every ${kind}` : `the ${d.kind}`}`;
    }
  }
  for (const el of root.querySelectorAll(`[${FIELD}], [data-marble-calc]`)) {
    const s = `${el.getAttribute(FIELD) || ''} ${el.getAttribute('data-marble-calc') || ''}`.trim();
    if (NAMED.test(s)) continue;
    const part = el.closest(`[${PART}]`), list = parsePlace(s)?.name;
    if (reads(s, (part && kindIn(part) === kind) || leads.has(list))) return 'Something on this page';
  }
  return null;
}
const NAMED = /^[a-z][a-z0-9_-]*$/;

export function planDeclare(model, g, ctx = {}) {
  const no = (says) => ({ ops: [], undo: [], refused: true, says });
  const idOf = ctx.idOf || ((el) => { const id = el.getAttribute(ID); if (!id) throw new Error(`<${el.localName}> has no data-marble-id to address`); return id; });
  let n = 0;
  const newId = ctx.newId || (() => `d${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`);
  const root = model.root;
  const rec = g.record ? resolveRecord(model, g.record) : null;
  if (g.record && !rec) throw new Error('that record is not on the page');
  const whole = g.text ? parseDecl(g.text) : null;
  if (whole && (whole.issues.length || !whole.declared)) return no(whole.issues[0] || `"${g.text}" is not a declaration (task { title: words; … })`);
  const kind = whole?.kind ?? g.kind ?? (rec ? kindIn(rec.el) : null);
  const live = partsOf(root, kind);
  const templates = templatesOf(root).filter((t) => holds(t.content, kind));
  const first = rec?.el ?? live[0] ?? (templates[0] && find(templates[0].content, kind));
  if (!kind || !first) return no(`Nothing here is a ${kind || 'part'}.`);
  // Where one part's values come from is that part's to say, not its kind's.
  const given = parseDecl(first.getAttribute(PART)), was = linksOf(given).length ? parseDecl(formatDecl(unlinked(given))) : given;
  const before = linesOf(was.source);

  // The lines it will have.
  let after;
  if (whole) after = linesOf(whole.source);
  else if (g.remove !== undefined) {
    const name = lineName(String(g.remove).includes(':') ? g.remove : `${g.remove}:`);
    after = before.filter((l) => lineName(l) !== name);
    if (after.length === before.length) return no(`A ${kind} has no “${g.remove}”.`);
  } else {
    const line = String(g.line ?? '').replace(/\s+/g, ' ').replace(/;\s*$/, '').trim();
    if (splitTop(line, ';').length !== 1) return no('One line at a time.');
    const at = before.findIndex((l) => lineName(l) === (g.name ?? lineName(line)));
    after = [...before];
    // Values before the rules and acts, the way a declaration is read.
    if (at >= 0) after[at] = line; else if (/^(must|do\s)/.test(line)) after.push(line); else { const i = after.findIndex((l) => /^(must\s*:|do\s)/.test(l)); after.splice(i < 0 ? after.length : i, 0, line); }
  }
  const text = `${kind} { ${after.join('; ')} }`;
  const decl = parseDecl(text);
  if (decl.issues.length) return no(said(decl.issues[0]));
  if (text.replace(/\s+/g, ' ') === was.source && live.every((el) => (linksOf(parseDecl(el.getAttribute(PART))).length ? saidOn(el, was) === formatDecl(parseDecl(el.getAttribute(PART))) : parseDecl(el.getAttribute(PART)).source === was.source))) return { ops: [], undo: [], refused: false, unchanged: true, kind, changed: 0 };
  const had = new Map(before.map((l) => [lineName(l), l])), has = new Map(after.map((l) => [lineName(l), l]));
  const added = after.filter((l) => !had.has(lineName(l)) && !/^must\s*:/.test(l));
  const removed = before.map(lineName).filter((x) => !has.has(x));
  const changed = after.filter((l) => had.has(lineName(l)) && had.get(lineName(l)) !== l).map(lineName);

  // A worked-out value that lost what it reads would quietly say something else.
  for (const name of removed) {
    const user = name.startsWith('do ') || /^must\s*:/.test(name) ? null : readerOf(root, templates, kind, name, after);
    if (user) return no(`${user} reads “${name}”. Change that first.`);
  }
  // A value sits in an attribute and words sit in an element, so one cannot turn into the other.
  for (const name of changed) {
    const a = was.fields.get(name), b = decl.fields.get(name);
    if (a && b && !a.calc && !b.calc && (TYPES[a.type] === 'words') !== (TYPES[b.type] === 'words')) return no(`“${a.label || labelOf(name)}” is kept as ${TYPES[a.type] === 'words' ? 'words' : 'a value'}, so it cannot become ${TYPES[b.type] === 'words' ? 'words' : 'a value'}. Add a new one, then remove this.`);
  }

  const ops = [], undo = [];
  const put = (op, back) => { ops.push(op); undo.unshift(back); };
  const nextOf = (el) => { let x = el.nextElementSibling; while (x && (x.hasAttribute('data-marble-transient') || !x.getAttribute(ID))) x = x.nextElementSibling; return x ? x.getAttribute(ID) : null; };
  const attr = (el, name, value) => { const prior = el.getAttribute(name); if (prior !== value) put({ type: 'setAttr', id: idOf(el), name, value }, { type: 'setAttr', id: idOf(el), name, value: prior }); };
  const lines = g.show === false ? [] : added;
  let count = 0;
  const heads = new Set();
  const headOnce = (el, line, fn) => { const head = headFor(el); if (head && !heads.has(`${idOf(head)} ${line}`)) { heads.add(`${idOf(head)} ${line}`); fn(head); } };
  for (const el of live) {
    count += 1;
    attr(el, PART, saidOn(el, decl) || text);
    for (const name of removed) {
      if (!name.startsWith('do ') && el.hasAttribute(`data-${name}`)) attr(el, `data-${name}`, null);
      if (g.show !== false) for (const x of shownFor(el, name)) {
        if (x.localName === 'td') headOnce(el, name, (head) => { const th = head.children[[...el.children].indexOf(x)]; put({ type: 'remove', id: idOf(th) }, { type: 'insert', parentId: idOf(head), beforeId: nextOf(th), html: fileHTML(th) }); });
        const id = idOf(x), parentId = idOf(x.parentElement), beforeId = nextOf(x); put({ type: 'remove', id }, { type: 'insert', parentId, beforeId, html: fileHTML(x) });
      }
    }
    for (const line of lines) {
      if (el.closest('svg') || own(el, `[${FIELD}="${lineName(line)}"]`).length) continue;
      let top = null;
      const spot = spotFor(el);
      headOnce(el, line, (head) => { const at = spot ? head.children[[...el.children].indexOf(spot)] : null, id = newId(), n2 = lineName(line).replace(/^do /, ''); put({ type: 'insert', parentId: idOf(head), beforeId: at ? idOf(at) : null, html: `<th ${ID}="${id}">${esc(decl.fields.get(n2)?.label || labelOf(n2))}</th>` }, { type: 'remove', id }); });
      const html = shownAs(line, decl, el.localName === 'tr', !!headFor(el), () => { const x = newId(); top ??= x; return x; });
      if (!html) continue;
      put({ type: 'insert', parentId: idOf(el), beforeId: spot ? idOf(spot) : null, html }, { type: 'remove', id: top });
    }
  }
  for (const t of templates) {
    const copy = t.cloneNode(true);
    const headed = (el) => el.localName === 'tr' && !!t.closest('table')?.querySelector('th');
    const fix = (frag) => {
      for (const el of [...frag.querySelectorAll(`[${PART}]`)].filter((x) => kindIn(x) === kind)) {
        el.setAttribute(PART, saidOn(el, decl) || text);
        for (const name of removed) { if (!name.startsWith('do ')) el.removeAttribute(`data-${name}`); if (g.show !== false) for (const x of shownFor(el, name)) x.remove(); }
        for (const line of lines) {
          if (own(el, `[${FIELD}="${lineName(line)}"]`).length) continue;
          const html = shownAs(line, decl, el.localName === 'tr', headed(el), () => null);
          if (!html) continue;
          const holder = el.cloneNode(false); holder.innerHTML = html;
          const spot = spotFor(el);
          for (const k of [...holder.children]) el.insertBefore(k, spot);
        }
      }
      for (const inner of frag.querySelectorAll('template')) if (inner.content) fix(inner.content);
    };
    fix(copy.content);
    if (copy.innerHTML !== t.innerHTML) put({ type: 'setInner', id: idOf(t), html: copy.innerHTML }, { type: 'setInner', id: idOf(t), html: t.innerHTML });
  }

  // The values already there, in the form their new type has.
  let next = readModel(withOps(root, ops), { me: model.me });
  const ofKind = (m) => { const out = []; const visit = (c) => { for (const r of c.records) { if (kindIn(r.el) === kind) out.push(r); for (const s of Object.values(r.sub)) visit(s); } }; for (const c of m.list) visit(c); return out; };
  for (const r of changed.length ? ofKind(next) : []) {
    const el = live.find((x) => x.getAttribute(ID) === r.id);
    for (const name of changed) {
      const f = r.coll.schema.fields.get(name);
      if (!el || !f || f.calc || TYPES[f.type] !== 'scalar') continue;
      const raw = el.getAttribute(`data-${name}`);
      if (raw === null) continue;
      try {
        // A typed “A7 euros” may be read as 7; a value already kept is not reinterpreted.
        if (NUMERIC.has(f.type) && !/^[-+]?[\d.,\s]+$/.test(raw)) throw new Error('not a number');
        attr(el, `data-${name}`, raw === '' && f.type === 'toggle' ? '' : normalize(f, raw));
      } catch { return no(`${titleOf(r) ? `“${titleOf(r)}”` : `One ${kind}`} has “${raw}” for ${f.label.toLowerCase()}, and that is not ${article(f.type)}. Change it first.`); }
    }
  }
  if (changed.length) next = readModel(withOps(root, ops), { me: model.me });

  // Nothing that read well before may stop reading.
  const wrong = (m) => new Set(validate(m).errors.map((e) => `${e.id ?? ''} ${e.msg}`));
  const old = wrong(model);
  const fresh = [...validate(next).errors].filter((e) => !old.has(`${e.id ?? ''} ${e.msg}`));
  if (fresh.length) return no(removed.length ? `Something here still uses ${removed.map((x) => `“${x.replace(/^do /, '')}”`).join(', ')}: ${said(fresh[0].msg)}` : said(fresh[0].msg));

  const what = [
    ...added.map((l) => `Added ${labelOf(lineName(l).replace(/^do /, '')).toLowerCase()} to every ${kind}`),
    ...changed.map((x) => `Changed ${labelOf(x.replace(/^do /, '')).toLowerCase()} on every ${kind}`),
    ...removed.map((x) => `Removed ${/^must\s*:/.test(x) ? 'a rule' : labelOf(x.replace(/^do /, '')).toLowerCase()} from every ${kind}`),
    ...after.filter((l) => /^must\s*:/.test(l) && !had.has(lineName(l))).map(() => `Added a rule to every ${kind}`),
  ];
  return { ops, undo, refused: false, kind, changed: count + templates.length, what: what.join('; ') || `Changed what every ${kind} has`, changes: {}, added: null, look: false };
}
const said = (s) => { const t = String(s).trim().replace(/^the declaration of "[^"]*": /, '').replace(/^./, (c) => c.toUpperCase()); return /[.!?]$/.test(t) ? t : `${t}.`; };
const NAMES = { toggle: 'yes or no', choice: 'one of its options', date: 'a date', time: 'a time', datetime: 'a date and time', month: 'a month', email: 'an email address', color: 'a colour', url: 'a link' };
const article = (type) => NAMES[type] || 'a number';
const find = (frag, kind) => [...frag.querySelectorAll(`[${PART}]`)].find((el) => kindIn(el) === kind) || [...frag.querySelectorAll('template')].map((t) => t.content && find(t.content, kind)).find(Boolean) || null;
const holds = (frag, kind) => !!find(frag, kind);
