// Declarations: what a part is, written on the part itself.
//
//   data-marble-part="expense {
//     title: words;
//     amount: money, currency EUR, min 0;
//     status: to-do | doing | done;
//     each: calc(amount / split);
//     must: amount <= 500 'Over the limit for one expense';
//     do settle: settled = yes, settled-on = today
//   }"
//
// One line per field, rule or act, separated by semicolons, the way a CSS rule
// reads. This file turns the text into the field specs core.js already keeps
// (the JSON schema's), and back into text, and knows nothing about the page.

// What a writer says, and the type core.js keeps it as.
export const TYPE_WORDS = {
  words: 'text', rich: 'long-text', code: 'code', string: 'string',
  number: 'number', money: 'money', percent: 'percent', rating: 'rating',
  date: 'date', time: 'time', datetime: 'datetime', month: 'month', dates: 'dates',
  'yes/no': 'toggle', tags: 'tags', person: 'person', email: 'email', url: 'url',
  color: 'color', place: 'place', image: 'image', file: 'file',
};
const WORD_OF = Object.fromEntries(Object.entries(TYPE_WORDS).map(([a, b]) => [b, a]));
// Words people reach for that mean one of the above.
const MEANT = { text: 'words', 'long-text': 'rich', markdown: 'rich', toggle: 'yes/no', boolean: 'yes/no', bool: 'yes/no', checkbox: 'yes/no', int: 'number', integer: 'number', float: 'number', currency: 'money', link: 'url', colour: 'color', choice: 'to-do | doing | done', select: 'to-do | doing | done', enum: 'to-do | doing | done', list: 'list of <kind>', array: 'list of <kind>', records: 'list of <kind>' };

export const NAME = /^[a-z][a-z0-9_-]*$/;
const RESERVED = new Set(['must', 'do', 'parent', 'today', 'now', 'me', 'true', 'false', 'and', 'or', 'not', 'where', 'key']);

// Split on a character outside quotes and brackets.
export function splitTop(s, sep) {
  const out = [];
  let depth = 0, q = null, cur = '';
  for (const ch of String(s)) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    // An apostrophe inside a word (Ada's) is a letter, not a quote.
    if (ch === '"' || (ch === "'" && !/[\w]$/.test(cur))) { q = ch; cur += ch; continue; }
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === sep && depth <= 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}
const quoted = (s) => { const m = String(s).trim().match(/^(['"])([\s\S]*)\1$/); return m ? m[2] : null; };
const labelOf = (v) => String(v).replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase());
const slug = (s) => String(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const cache = new Map();

// parseDecl(text) → { kind, declared, fields: Map name → spec, rules, acts: Map, source, issues }
export function parseDecl(text) {
  const src = String(text ?? '').trim();
  if (cache.has(src)) return cache.get(src);
  const issues = [];
  const bad = (msg) => issues.push(msg);
  const open = src.indexOf('{');
  const kind = (open < 0 ? src : src.slice(0, open)).trim();
  const decl = { kind, declared: open >= 0, fields: new Map(), rules: [], acts: new Map(), source: src.replace(/\s+/g, ' '), issues };
  if (open >= 0) {
    if (!NAME.test(kind)) bad(`"${kind}" is not a kind's name (lowercase letters, digits and hyphens, starting with a letter)`);
    if (!src.endsWith('}')) bad(`the declaration of "${kind}" does not end with "}"`);
    for (const line of splitTop(src.slice(open + 1, src.endsWith('}') ? -1 : undefined), ';')) readLine(line, decl, bad);
  }
  if (cache.size > 2000) cache.clear();
  cache.set(src, decl);
  return decl;
}

function readLine(line, decl, bad) {
  const act = line.match(/^do\s+([^\s:]+)\s*:\s*([\s\S]*)$/);
  if (act) return readAct(act[1], act[2], decl, bad);
  const i = line.indexOf(':');
  if (i < 0) return bad(`"${line}" is not a line of a declaration (name: type)`);
  const name = line.slice(0, i).trim();
  const rest = line.slice(i + 1).trim();
  if (name === 'must') {
    const m = rest.match(/^([\s\S]*?)\s*(['"])([^'"]*(?:'[^'"]+)*)\2\s*$/) || rest.match(/^([\s\S]*?)\s+(['"])([\s\S]*)\2\s*$/);
    if (!m || !m[1].trim() || !m[3].trim()) return bad(`must needs a test and the words to say when it fails: must: amount <= 500 'Over the limit' (not "${rest}")`);
    decl.rules.push({ test: m[1].trim(), says: m[3].trim(), refuse: true });
    return undefined;
  }
  if (!NAME.test(name)) return bad(`"${name}" is not a field's name (lowercase letters, digits and hyphens, starting with a letter)`);
  if (RESERVED.has(name)) return bad(`"${name}" has a meaning of its own in the language, so a field cannot be called that`);
  if (decl.fields.has(name)) return bad(`the field "${name}" is declared twice`);
  const [type, ...settings] = splitTop(rest, ',');
  if (!type) return bad(`the field "${name}" has no type`);
  const spec = readType(name, type, bad);
  if (!spec) return undefined;
  for (const s of settings) readSetting(name, s, spec, bad);
  decl.fields.set(name, spec);
  return undefined;
}

function readType(name, type, bad) {
  const calc = type.match(/^calc\s*\(([\s\S]*)\)$/);
  if (calc) return calc[1].trim() ? { type: 'number', calc: calc[1].trim() } : (bad(`calc() of "${name}" is empty`), null);
  const options = splitTop(type, '|');
  if (options.length > 1) {
    const list = options.map((o) => { const q = quoted(o); if (q !== null) return { value: slug(q), label: q }; const named = o.match(/^(\S+)\s+(['"])([\s\S]+)\2$/); return named ? { value: named[1], label: named[3] } : { value: o, label: labelOf(o) }; });
    const wrong = list.find((o) => !/^[A-Za-z0-9][\w.-]*$/.test(o.value));
    if (wrong) { bad(`"${wrong.label}" is not an option of "${name}": write one word, or quote it ('In review')`); return null; }
    if (new Set(list.map((o) => o.value)).size !== list.length) { bad(`"${name}" lists one option twice`); return null; }
    return { type: 'choice', options: list };
  }
  let m = type.match(/^list\s+of\s+(\S+)$/);
  if (m) return NAME.test(m[1]) ? { type: 'records', list: m[1] } : (bad(`"${m[1]}" is not a kind's name`), null);
  m = type.match(/^(refs?)\s+(\S+)$/);
  if (m) return NAME.test(m[2]) ? { type: m[1], of: m[2] } : (bad(`"${m[2]}" is not a kind's name`), null);
  if (type in TYPE_WORDS) return { type: TYPE_WORDS[type] };
  if (/^refs?$/.test(type)) { bad(`"${name}: ${type}" needs the kind it points at (ref person)`); return null; }
  bad(`"${type}" is not a type${MEANT[type] ? `; write "${MEANT[type]}"` : ` (${Object.keys(TYPE_WORDS).join(', ')}, calc(…), ref <kind>, refs <kind>, list of <kind>, or options: a | b | c)`}`);
  return null;
}

const NUMBER = /^-?\d+(\.\d+)?$/;
const RANGED = new Set(['number', 'money', 'percent', 'rating']);
function readSetting(name, s, spec, bad) {
  // Where this one value comes from, when that is not where the part's do.
  const link = /^(?:own$|(?:with|from|was)\s+(?!['"]))/.test(s) ? readWay(s) : null;
  if (link) { if (spec.calc) bad(`"${name}" is worked out here, so it comes from nowhere else`); else spec.link = link; return; }
  // Where a list's rows come from, which of them, and in what order.
  if (spec.type === 'records') {
    let m = s.match(/^from\s+(['"])([^'"]+)\1(?:\s+where\s+([\s\S]+))?$/);
    if (m) { spec.from = { ...spec.from, path: m[2], ...(m[3] ? { where: m[3].trim() } : {}) }; return; }
    m = s.match(/^by\s+([a-z][a-z0-9_-]*)(\s+down)?$/);
    if (m && spec.from) { spec.from.by = [m[1], !!m[2]]; return; }
    m = s.match(/^keep\s+(\d+)$/);
    if (m && spec.from) { spec.from.keep = +m[1]; return; }
    if (/^(from|by|keep)\b/.test(s)) { bad(`"${s}" of "${name}" does not read: ${name}: list of ride, from 'rides.csv' where fare > 10, by fare down, keep 20`); return; }
  }
  const label = quoted(s);
  if (label !== null) { spec.label = label; return; }
  const span = s.match(/^(-?\d+(?:\.\d+)?)\s+to\s+(-?\d+(?:\.\d+)?)$/);
  const m = s.match(/^(min|max|step)\s+(\S+)$/);
  if (span || m) {
    if (!RANGED.has(spec.type)) { bad(`"${s}" is for numbers; "${name}" is ${WORD_OF[spec.type] || spec.type}`); return; }
    if (span) { spec.min = +span[1]; spec.max = +span[2]; return; }
    if (!NUMBER.test(m[2])) { bad(`"${s}" of "${name}" needs a number`); return; }
    spec[m[1]] = +m[2];
    return;
  }
  const cur = s.match(/^currency\s+([A-Z]{3})$/);
  if (cur) { if (spec.type === 'money' || spec.calc) spec.currency = cur[1]; else bad(`"${s}" is for money`); return; }
  const def = s.match(/^default\s+([\s\S]+)$/);
  if (def) { spec.default = quoted(def[1]) ?? def[1].trim(); return; }
  if (s === 'required' || s === 'locked' || s === 'look') { spec[s] = true; return; }
  if (s === 'only one') { if (spec.type === 'toggle') spec.one = true; else bad(`"only one" is for yes/no fields`); return; }
  if (s === 'or none') { if (spec.type === 'choice') spec.none = true; else bad(`"or none" is for a choice between options; "${name}" may be empty already`); return; }
  bad(`"${s}" is not a setting of "${name}" (min, max, step, 1 to 5, currency EUR, default, required, locked, only one, or none, look, a label in quotes, or where it comes from: with, from or was Home#rent.amount, or own)`);
}

function readAct(name, body, decl, bad) {
  if (!NAME.test(name)) return bad(`"${name}" is not an act's name`);
  if (VERBS.has(name)) return bad(`"${name}" is a gesture of the language already; call the act something else`);
  if (decl.acts.has(name)) return bad(`the act "${name}" is declared twice`);
  const w = splitWhen(body);
  const sets = [];
  for (const item of splitTop(w.sets, ',')) {
    const m = item.match(/^([a-z][a-z0-9_-]*)\s*=(?!=)\s*([\s\S]+)$/);
    if (!m) return bad(`"${item}" of the act "${name}" should set a field: field = value`);
    sets.push({ field: m[1], expr: m[2].trim() });
  }
  if (!sets.length) return bad(`the act "${name}" does nothing`);
  decl.acts.set(name, { name, sets, when: w.when });
  return undefined;
}
// "a = 1, b = today when a = 0": the guard is the last bare `when`.
function splitWhen(body) {
  let depth = 0, q = null, at = -1;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || (c === "'" && !/\w/.test(body[i - 1] || ''))) { q = c; continue; }
    if (c === '(') depth += 1;
    if (c === ')') depth -= 1;
    if (!depth && /^\swhen\s/.test(body.slice(i, i + 6))) at = i;
  }
  return at < 0 ? { sets: body, when: null } : { sets: body.slice(0, at), when: body.slice(at + 6).trim() };
}

// ------------------------------------------------------------------ gestures
// The words a button can hold (data-marble-do).
export const VERBS = new Set(['add', 'remove', 'set', 'toggle', 'cycle', 'up', 'down', 'move', 'undo', 'redo']);
export function words(s) {
  const out = [];
  const re = /([^\s"'=]+=)?"([^"]*)"|([^\s"'=]+=)?'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(String(s)))) out.push(m[5] !== undefined ? m[5] : `${m[1] || m[3] || ''}${m[2] ?? m[4]}`);
  return out;
}
// parseDo("add tasks status=doing") → { verb: 'add', list: 'tasks', values: { status: 'doing' }, args: [] }
export function parseDo(text) {
  const [verb = '', ...rest] = words(String(text).trim());
  const values = {}, args = [];
  for (const w of rest) { const i = w.indexOf('='); if (i > 0) values[w.slice(0, i)] = w.slice(i + 1); else args.push(w); }
  return { verb, args, values, list: verb === 'add' ? args[0] || null : null };
}

// data-marble-field="tasks where status = doing" → { name: 'tasks', where: 'status = doing' }
export function parsePlace(text) {
  const m = String(text ?? '').trim().match(/^([a-z][a-z0-9_-]*)(?:\s+where\s+([\s\S]+))?$/);
  return m ? { name: m[1], where: m[2] ? m[2].trim() : null } : null;
}

// ------------------------------------------------------------------ writing one
// The text for a declaration, from what parseDecl returns (or the same shape),
// for a copy that has to settle a field.
const quote = (s) => (String(s).includes("'") ? `"${String(s).replace(/"/g, '”')}"` : `'${s}'`);
export function formatDecl({ kind, fields = new Map(), rules = [], acts = new Map() }) {
  const lines = [];
  for (const [name, f] of fields) {
    let t;
    if (f.calc) t = `calc(${f.calc})`;
    else if (f.type === 'choice') t = f.options.map((o) => { const v = String(o.value ?? o), l = o.label ?? labelOf(v); return l === labelOf(v) ? v : slug(l) !== v ? `${v} ${quote(l)}` : quote(l); }).join(' | ');
    else if (f.type === 'records') t = `list of ${f.list}`;
    else if (f.type === 'ref' || f.type === 'refs') t = `${f.type} ${f.of}`;
    else t = WORD_OF[f.type] || 'string';
    const set = [];
    if (f.from) { set.push(`from '${f.from.path}'${f.from.where ? ` where ${f.from.where}` : ''}`); if (f.from.by) set.push(`by ${f.from.by[0]}${f.from.by[1] ? ' down' : ''}`); if (f.from.keep) set.push(`keep ${f.from.keep}`); }
    if (f.link) set.push(sayWay(f.link));
    if (f.currency && (f.type === 'money' || f.calc)) set.push(`currency ${f.currency}`);
    const both = [f.min, f.max].every((n) => n !== undefined && n !== null);
    if (both) set.push(`${f.min} to ${f.max}`);
    for (const k of both ? ['step'] : ['min', 'max', 'step']) if (f[k] !== undefined && f[k] !== null) set.push(`${k} ${f[k]}`);
    if (f.default !== undefined && f.default !== null) set.push(`default ${/^[\w.-]+$/.test(f.default) ? f.default : quote(f.default)}`);
    for (const k of ['required', 'locked', 'look']) if (f[k]) set.push(k);
    if (f.one) set.push('only one');
    if (f.none) set.push('or none');
    if (f.label && f.label !== labelOf(name)) set.push(quote(f.label));
    lines.push(`${name}: ${[t, ...set].join(', ')}`);
  }
  for (const r of rules) lines.push(`must: ${r.test} ${quote(r.says)}`);
  for (const a of acts.values()) lines.push(`do ${a.name}: ${a.sets.map((s) => `${s.field} = ${s.expr}`).join(', ')}${a.when ? ` when ${a.when}` : ''}`);
  return lines.length ? `${kind} { ${lines.join('; ')} }` : `${kind} { }`;
}
export { labelOf };

// ------------------------------------------------------------------ links
// Where values come from (link.js says what following one means). It is said
// in two places, in the same words:
//
//   data-marble-link="with Home bills#rent"      on a part, for every value of
//                                                its own that is there too
//   spent: money, from Home#home.spent           in the declaration, for one
//   note: words, own                             and this one is only here
//
//   with   the same in both places   from   follows the other side
//   was    came from there once      own    kept here
export const LINK = 'data-marble-link';
const PART = 'data-marble-part';
const ODD = /[;,#"{}%]/g; // what a page's name may hold and a line may not
const plainName = (s) => s.trim().replace(/%(3B|2C|23|22|7B|7D|25)/g, (m) => decodeURIComponent(m));
export function readWay(text) {
  const s = String(text || '').trim();
  if (s === 'own') return { way: 'own', page: null, id: null, field: null };
  const m = s.match(/^(with|from|was)\s+([^#'"]*(?:\w'[^#'"]*)*)#([^\s.]+)(?:\.([a-z][a-z0-9_-]*))?$/);
  if (m) return { way: m[1], page: plainName(m[2]) || null, id: m[3], field: m[4] || null };
  const gone = s.match(/^was\s+([^#'"]+)$/); // from a page, and nothing in it by name
  return gone ? { way: 'was', page: plainName(gone[1]), id: null, field: null } : null;
}
export const sayWay = (l) => (l.way === 'own' ? 'own' : `${l.way} ${(l.page || '').replace(ODD, encodeURIComponent)}${l.id ? `#${l.id}${l.field ? `.${l.field}` : ''}` : ''}`);
export function parseLink(text) {
  const l = readWay(text);
  if (l && !l.field) return { lines: [{ names: null, ...l }], issues: [] };
  return { lines: [], issues: [l ? `"${text}" names one value; say that in the declaration (${l.field}: …, ${sayWay(l)})` : `"${text}" is not a link: with, from or was, and where (with Home bills#rent). One value that differs says so in the declaration (spent: money, from Home#home.spent)`] };
}
export const formatLink = ([l] = []) => (l ? sayWay({ ...l, field: null }) : '');
// What a declaration says about where its own values come from: one line for
// each other place, naming the values.
export function linksOf(decl) {
  if (!decl.links) {
    const by = new Map();
    for (const [name, f] of decl.fields) {
      if (!f.link) continue;
      const l = f.link.field === name ? { ...f.link, field: null } : f.link, key = `${sayWay(l)}|${l.field ? name : ''}`;
      if (by.has(key)) by.get(key).names.push(name); else by.set(key, { names: [name], ...l });
    }
    decl.links = [...by.values()];
  }
  return decl.links;
}
const saysPart = (el) => { const t = el.getAttribute(PART); return t && t.includes('{') ? parseDecl(t) : null; };
export function linkOn(el) {
  const d = saysPart(el), mine = d ? linksOf(d) : [];
  return el.hasAttribute(LINK) ? parseLink(el.getAttribute(LINK)).lines.concat(mine) : mine;
}
// The line that speaks for one value of a part, or null.
export function lineFor(el, name) {
  const lines = linkOn(el);
  return lines.find((l) => l.names?.includes(name)) || lines.find((l) => !l.names) || null;
}
// Two items of one list are the same kind of thing wherever their values are from.
export const unlinked = (d) => ({ ...d, links: null, fields: new Map([...d.fields].map(([k, f]) => [k, f.link ? { ...f, link: undefined } : f])) });
// A declaration as it is said on one part: what is new about the kind, and
// where that part's own values were from already.
export function saidOn(el, decl) {
  const d = saysPart(el);
  if (!d || !linksOf(d).length) return null;
  const fields = new Map([...decl.fields].map(([k, f]) => [k, d.fields.get(k)?.link ? { ...f, link: d.fields.get(k).link } : f]));
  return formatDecl({ ...decl, fields });
}

// ------------------------------------------------------------------ what a page last saw
// The one note a page keeps for itself about somewhere else, on the part it is
// about. It is never written by hand.
//
//   data-marble-seen='{"amount":"1850","avg(rides.fare)":26,"as of":"2026-12-31T09:20"}'
//
// A name is what both sides of a link last said, so a change can be told from a
// difference. A question is what a file last answered, and when, so the page says
// the same with the file out of reach. On a list, each item has a short mark.
export const SEEN = 'data-marble-seen';
const WHEN_SEEN = 'as of', isAsked = (k) => k === WHEN_SEEN || k.includes('(');
const allSeen = (el) => { try { return JSON.parse(el?.getAttribute(SEEN) || '{}') || {}; } catch { return {}; } };
const some = (o, keep) => Object.fromEntries(Object.entries(o).filter(([k]) => keep(k)));
export const agreedOn = (el) => some(allSeen(el), (k) => !isAsked(k));
export const answersOn = (el) => some(allSeen(el), (k) => isAsked(k) && k !== WHEN_SEEN);
export const askedAt = (el) => allSeen(el)[WHEN_SEEN] || null;
export const itemsSeen = (el) => allSeen(el);
const write = (o) => (Object.keys(o).length ? JSON.stringify(o) : null);
export const withAgreed = (el, agreed) => write({ ...agreed, ...some(allSeen(el), isAsked) });
export const withAnswers = (el, answers, at) => write({ ...agreedOn(el), ...answers, ...(Object.keys(answers).length && at ? { [WHEN_SEEN]: at } : {}) });
// What the two sides agreed on is not a copy's; what a file said is.
export function forgetAgreed(el) {
  if (!el.hasAttribute(SEEN)) return;
  const left = el.hasAttribute(PART) ? withAgreed(el, {}) : null;
  if (left) el.setAttribute(SEEN, left); else el.removeAttribute(SEEN);
}
