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
  color: 'color', place: 'place', image: 'image', file: 'file', duration: 'duration',
};
const WORD_OF = Object.fromEntries(Object.entries(TYPE_WORDS).map(([a, b]) => [b, a]));
// Words people reach for that mean one of the above.
const MEANT = { text: 'words', 'long-text': 'rich', markdown: 'rich', toggle: 'yes/no', boolean: 'yes/no', bool: 'yes/no', checkbox: 'yes/no', int: 'number', integer: 'number', float: 'number', currency: 'money', link: 'url', colour: 'color', length: 'duration', timer: 'duration', choice: 'to-do | doing | done', select: 'to-do | doing | done', enum: 'to-do | doing | done', list: 'list of <kind>', array: 'list of <kind>', records: 'list of <kind>' };

// A length of time as it is written (3:42, 1:02:03, 1:21.345, 90, 1 h 20 min), in
// seconds, and back again.
export function readSpan(v) {
  const s = String(v ?? '').trim().toLowerCase();
  const c = s.match(/^(-)?(?:(\d+):)?(\d+):(\d{2}(?:\.\d+)?)$/);
  if (c) return (c[1] ? -1 : 1) * ((+c[2] || 0) * 3600 + +c[3] * 60 + +c[4]);
  if (/^-?\d+(\.\d+)?$/.test(s)) return +s;
  const w = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in(?:ute)?s?)?)?\s*(?:(\d+(?:\.\d+)?)\s*s(?:ec(?:ond)?s?)?)?$/);
  return w && (w[1] || w[2] || w[3]) ? (+w[1] || 0) * 3600 + (+w[2] || 0) * 60 + (+w[3] || 0) : null;
}
export function saySpan(n, places = null) {
  const two = (x) => String(x).padStart(2, '0'), whole = Math.round(Math.abs(n) * 1000) / 1000, t = places === null ? whole : +whole.toFixed(places);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60), part = Math.round((t - Math.floor(t)) * 1000);
  const tail = places ? (t % 1).toFixed(places).slice(1) : part ? `.${String(part).padStart(3, '0').replace(/0+$/, '')}` : '';
  return `${n < 0 ? '-' : ''}${h ? `${h}:${two(m)}` : m}:${two(s)}${tail}`;
}

export const NAME = /^[a-z][a-z0-9_-]*$/;
// stage = 'Picture lock' 'The picture is locked': what it says is the last of them.
const REASON = /^([\s\S]*\S)\s+(['"])((?:(?!\2)[\s\S])*)\2\s*$/;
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

// due as 'Fri 2 Nov' or 'No date': a value, how it is written, and what is said
// where there is none.
export function readAs(text) {
  const m = String(text ?? '').match(/^([\s\S]*?)(?:^|\s+)as\s+(['"])((?:(?!\2)[\s\S])+)\2(?:\s+or\s+(['"])((?:(?!\4)[\s\S])*)\4)?\s*$/) ;
  if (m) return { rest: m[1].trim(), as: m[3], orElse: m[5] ?? null };
  // now-on.next.title or 'That is the end': the value as it is always written, or words.
  const or = String(text ?? '').match(/^\s*([a-z][\w.-]*|[a-z][\w-]*\([^()]*(?:\([^()]*\)[^()]*)*\))\s+or\s+(['"])((?:(?!\2)[\s\S])*)\2\s*$/);
  if (or) return { rest: or[1], as: null, orElse: or[3] };
  return { rest: String(text ?? '').trim(), as: null, orElse: null };
}
const sayOwn = (f) => (f.as ? `as ${quote(f.as)}${f.orElse !== null && f.orElse !== undefined ? ` or ${quote(f.orElse)}` : ''}` : '');

const cache = new Map();

// parseDecl(text) → { kind, declared, fields: Map name → spec, rules, acts: Map, source, issues }
export function parseDecl(text) {
  const src = String(text ?? '').trim();
  if (cache.has(src)) return cache.get(src);
  const issues = [];
  const bad = (msg) => issues.push(msg);
  const open = src.indexOf('{');
  const kind = (open < 0 ? src : src.slice(0, open)).trim();
  const decl = { kind, declared: open >= 0, fields: new Map(), rules: [], locks: [], events: [], acts: new Map(), source: src.replace(/\s+/g, ' '), issues, lost: new Set() };
  if (open >= 0) {
    if (!NAME.test(kind)) bad(`"${kind}" is not a kind's name (lowercase letters, digits and hyphens, starting with a letter)`);
    if (!src.endsWith('}')) bad(`the declaration of "${kind}" does not end with "}"`);
    for (const line of splitTop(src.slice(open + 1, src.endsWith('}') ? -1 : undefined), ';')) {
      const n = issues.length; readLine(line, decl, bad);
      // What a line that does not read was about: what else is said of it only follows.
      const about = issues.length > n && line.match(/^(?:do\s+|on\s+)?([a-z][\w-]*)/)?.[1]; if (about && !decl.fields.has(about)) decl.lost.add(about);
    }
  }
  if (cache.size > 2000) cache.clear();
  cache.set(src, decl);
  return decl;
}

function readLine(line, decl, bad) {
  const act = line.match(/^do\s+([^\s:]+)(\s+once)?\s*:\s*([\s\S]*)$/);
  if (act) return readAct(act[1], act[3], decl, bad, Boolean(act[2]));
  // on left = 0: finish: an act done by itself when a test comes to be so.
  const on = line.match(/^on\s+([^:\s][\s\S]*?)\s*:\s*([a-z][a-z0-9_-]*)$/);
  if (on) { decl.events.push({ test: on[1].trim(), act: on[2] }); return undefined; }
  if (/^on\s+[^:\s]/.test(line)) return bad(`"${line}" should name an act of this part to do: on left = 0: finish, and do finish: state = done`);
  const i = line.indexOf(':');
  if (i < 0) return bad(`"${line}" is not a line of a declaration (name: type)`);
  const name = line.slice(0, i).trim();
  const rest = line.slice(i + 1).trim();
  if (name === 'must' || (name === 'should' && /['"]\s*$/.test(rest))) {
    const m = rest.match(/^([\s\S]*?)\s*(['"])([^'"]*(?:'[^'"]+)*)\2\s*$/) || rest.match(/^([\s\S]*?)\s+(['"])([\s\S]*)\2\s*$/);
    if (!m || !m[1].trim() || !m[3].trim()) return bad(`${name} needs a test and the words to say when it fails: ${name}: amount <= 500 'Over the limit' (not "${rest}")`);
    decl.rules.push({ test: m[1].trim(), says: m[3].trim(), refuse: name === 'must' });
    return undefined;
  }
  // When the whole part stops changing: lock: sent 'It has been sent'.
  const lock = name === 'lock' && splitTop(rest, '|').length < 2 && (rest.match(REASON) || rest.match(/^([\s\S]*?)\s+(['"])([\s\S]*)\2\s*$/));
  if (lock && lock[1].trim() && lock[3].trim() && !splitTop(rest, ',')[1]) { decl.locks.push({ test: lock[1].trim(), says: lock[3].trim() }); return undefined; }
  if (!NAME.test(name)) return bad(`"${name}" is not a field's name (lowercase letters, digits and hyphens, starting with a letter)`);
  if (RESERVED.has(name)) return bad(`"${name}" has a meaning of its own in the language, so a field cannot be called that`);
  if (decl.fields.has(name)) return bad(`the field "${name}" is declared twice`);
  let [type, ...settings] = splitTop(rest, ',');
  // ref person or none 'Everyone', a | b or none: with the comma left out.
  const free = /^ref\s|\|/.test(type || '') && type.match(/^([\s\S]*?\S)\s+(or\s+none(?:\s+(['"])(?:(?!\3)[\s\S])+\3)?)$/);
  if (free) { type = free[1]; settings.unshift(free[2]); }
  if (!type) return bad(`the field "${name}" has no type`);
  const spec = readType(name, type, bad);
  if (!spec) return undefined;
  for (const s of settings) readSetting(name, s, spec, bad);
  // Kept in an order of its own, and only so many of them shown.
  if (spec.order && spec.from) { spec.from.by = spec.order[0]; delete spec.order; }
  if (spec.keep && spec.from) { spec.from.keep = spec.keep; delete spec.keep; }
  decl.fields.set(name, spec);
  // A clock keeps when it was started beside how far it was.
  if (spec.runs) {
    if (decl.fields.has(`${name}-since`)) return bad(`"${name}" runs by itself and keeps when it started in "${name}-since", so no field can be called that`);
    decl.fields.set(`${name}-since`, { type: 'datetime', seconds: true, clockOf: name });
  }
  return undefined;
}

function readType(name, type, bad) {
  const calc = type.match(/^calc\s*\(([\s\S]*)\)$/);
  if (calc) return calc[1].trim() ? { type: 'number', calc: calc[1].trim() } : (bad(`calc() of "${name}" is empty`), null);
  // Items of several kinds in one list: blocks: list of para | checklist | table.
  const many = type.match(/^list\s+of\s+([a-z][\w-]*(?:\s*\|\s*[a-z][\w-]*)+)$/);
  if (many) { const kinds = many[1].split('|').map((k) => k.trim()); return new Set(kinds).size === kinds.length ? { type: 'records', list: kinds.join(' | '), kinds } : (bad(`"${name}" lists one kind twice`), null); }
  // Several of a few: days: any of mon | tue | wed.
  const any = type.match(/^any\s+of\s+([\s\S]+)$/), options = splitTop(any ? any[1] : type, '|');
  if (any && options.length < 2) { bad(`"${name}" needs the few it may be any of: ${name}: any of mon | tue | wed`); return null; }
  if (options.length > 1) {
    const list = options.map((o) => { const q = quoted(o); if (q !== null) return { value: slug(q), label: q }; const named = o.match(/^(\S+)\s+(['"])([\s\S]+)\2$/); return named ? { value: named[1], label: named[3] } : { value: o, label: labelOf(o) }; });
    const wrong = list.find((o) => !/^[A-Za-z0-9][\w.-]*$/.test(o.value));
    if (wrong) { bad(`"${wrong.label}" is not an option of "${name}": write one word, or quote it ('In review')`); return null; }
    if (new Set(list.map((o) => o.value)).size !== list.length) { bad(`"${name}" lists one option twice`); return null; }
    return { type: any ? 'tags' : 'choice', options: list };
  }
  const said = /^list\s+of\s/.test(type) ? readOrder(type) : null;
  // Some of a list, by a name of their own: late: tasks where not done by due.
  const some = !(type in TYPE_WORDS) && !/^(?:refs?|list|any|calc)\b/.test(type) ? parsePlace(type) || (/^[a-z][\w-]*(?:\.[a-z][\w-]*)+$/.test(type) ? { name: type, where: null } : null) : null;
  if (some && (some.where || some.order || some.keep || some.name.includes('.'))) return { type: 'these', these: { name: some.name, where: some.where }, ...(some.order ? { order: some.order } : {}), ...(some.keep ? { keep: some.keep } : {}) };
  let m = (said?.rest ?? type).match(/^list\s+of\s+(\S+)$/);
  if (m) return NAME.test(m[1]) ? { type: 'records', list: m[1], ...(said.order.length ? { order: said.order } : {}), ...(said.keep ? { keep: said.keep } : {}) } : (bad(`"${m[1]}" is not a kind's name`), null);
  // holder: ref person 'Who has the phone', jobs: list of job 'To do'.
  m = type.match(/^((?:refs?|list\s+of)\s+[a-z][\w-]*)\s+(['"])((?:(?!\2)[\s\S])+)\2$/);
  if (m) { const of = readType(name, m[1], bad); return of && { ...of, label: m[3] }; }
  m = type.match(/^(refs?)\s+(\S+)(?:\s+where\s+([\s\S]+))?$/);
  if (m) return NAME.test(m[2]) ? { type: m[1], of: m[2], ...(m[3] ? { among: m[3].trim() } : {}) } : (bad(`"${m[2]}" is not a kind's name`), null);
  if (type in TYPE_WORDS) return { type: TYPE_WORDS[type] };
  // goal: number 'Minutes a day': what it is called, with the comma left out.
  m = type.match(/^(\S[\s\S]*?)\s+(['"])((?:(?!\2)[\s\S])+)\2$/);
  if (m && m[1] in TYPE_WORDS) return { type: TYPE_WORDS[m[1]], label: m[3] };
  if (/^refs?$/.test(type)) { bad(`"${name}: ${type}" needs the kind it points at (ref person)`); return null; }
  bad(`"${type}" is not a type${MEANT[type] ? `; write "${MEANT[type]}"` : ` (${Object.keys(TYPE_WORDS).join(', ')}, calc(…), ref <kind>, refs <kind>, list of <kind>, or options: a | b | c)`}`);
  return null;
}

const NUMBER = /^-?\d+(\.\d+)?$/;
const WORKED = new Set(['choice', 'ref', 'text', 'duration', 'number', 'money', 'percent', 'rating', 'date', 'time', 'datetime', 'month', 'string', 'toggle', 'color']);
const RANGED = new Set(['number', 'money', 'percent', 'rating', 'duration']);
const OTHER = '[a-z][a-z0-9_-]*(?:\\.[a-z][a-z0-9_-]*)*', ENDS = new RegExp(`^${OTHER}(?!.)`);
function readSetting(name, s, spec, bad) {
  // Where this one value comes from, when that is not where the part's do.
  const link = /^(?:own$|some$|(?:with|from|was)\s+(?!['"]))/.test(s) ? readWay(s) : null;
  if (link) { if (spec.calc) bad(`"${name}" is worked out here, so it comes from nowhere else`); else spec.link = link; return; }
  if (spec.type === 'these') {
    const o = /^(?:by|keep)\b/.test(s) ? readOrder(s) : null;
    if (o && !o.rest) { if (o.order.length) spec.order = [...(spec.order || []), ...o.order]; if (o.keep) spec.keep = o.keep; return; }
    if (quoted(s) !== null) { spec.label = quoted(s); return; }
    bad(`"${s}" is not a setting of "${name}", which is some of ${spec.these.name}: say which, in what order and how many (${name}: ${spec.these.name} where not done by due, keep 5)`); return;
  }
  // Where a list's rows come from, which of them, and in what order.
  if (spec.type === 'records') {
    let m = s.match(/^from\s+(['"])([^'"]+)\1(?:\s+where\s+([\s\S]+))?$/);
    if (m) { spec.from = { ...spec.from, path: m[2], ...(m[3] ? { where: m[3].trim() } : {}) }; return; }
    const o = /^(?:by|keep)\b/.test(s) ? readOrder(s) : null;
    // stops: list of stop, one per place: the same one added twice is one.
    const per = s.match(/^one\s+per\s+([a-z][\w-]*(?:\s+and\s+[a-z][\w-]*)*)$/);
    if (per) { spec.per = per[1].split(/\s+and\s+/); return; }
    if (o && !o.rest) { if (o.order.length) spec.order = [...(spec.order || []), ...o.order]; if (o.keep) spec.keep = o.keep; return; }
    if (/^(from|by|keep)\b/.test(s)) { bad(`"${s}" of "${name}" does not read: ${name}: list of team, by points down, by name, keep 20 (and for rows in a file: from 'rides.csv' where fare > 10)`); return; }
  }
  // Worked out, and what it comes to: share: percent, calc(...).
  const worked = s.match(/^calc\s*\(([\s\S]*)\)$/);
  if (worked) {
    if (!WORKED.has(spec.type)) { bad(`"${name}" is ${WORD_OF[spec.type] || spec.type}, which is not worked out`); return; }
    if (spec.calc || !worked[1].trim()) { bad(`"${name}" has ${spec.calc ? 'two calcs' : 'an empty calc()'}`); return; }
    spec.calc = worked[1].trim(); if (spec.type === 'text') spec.type = 'string'; spec.said = spec.type; return;
  }
  const way = /^as\b/.test(s) ? readAs(s) : null;
  if (way && !way.as) { bad(`"${s}" of "${name}" should show how it is written: as 'Fri 2 Nov', as '$1,234', as '2nd'`); return; }
  if (way) { spec.as = way.as; if (way.orElse !== null) spec.orElse = way.orElse; return; }
  const label = quoted(s);
  if (label !== null) { spec.label = label; return; }
  // The ends of what it can be, in two other values: start: date, opens to closes.
  const ends = (RANGED.has(spec.type) || spec.type === 'time' || spec.type === 'date') && s.match(/^(\S+)\s+to\s+(\S+)$/);
  if (ends) {
    // Either end is a value written out (0, 30:00, 08:30) or another value's name.
    const at = ends.slice(1).map((x) => (ENDS.test(x) ? { by: x } : spec.type === 'time' ? (/^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/.test(x) ? { is: x } : null) : spec.type === 'date' ? (/^\d{4}-\d\d-\d\d$/.test(x) ? { is: x } : null) : NUMBER.test(x) ? { is: +x } : spec.type === 'duration' && readSpan(x) !== null ? { is: readSpan(x) } : null));
    if (at[0] && at[1]) { ['min', 'max'].forEach((k, i) => { if (at[i].by) spec[`${k}By`] = at[i].by; else spec[k] = at[i].is; }); return; }
  }
  if (spec.type === 'date') {
    const day = /^\d{4}-\d\d-\d\d$/, r = s.match(/^(\S+)\s+to\s+(\S+)$/), o = s.match(/^(min|max)\s+(\S+)$/), st = s.match(/^step\s+(\d+)$/);
    if (r && day.test(r[1]) && day.test(r[2])) { spec.min = r[1]; spec.max = r[2]; return; }
    if (o && day.test(o[2])) { spec[o[1]] = o[2]; return; }
    if (o && new RegExp(`^${OTHER}(?!.)`).test(o[2])) { spec[`${o[1]}By`] = o[2]; return; }
    if (st) { spec.step = +st[1]; return; }
    if (r || o) { bad(`"${s}" of "${name}" is not a date, or the name of a value (2027-01-04 to 2027-03-28, opens to closes)`); return; }
  }
  if (spec.type === 'time') {
    const ok = (t) => /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/.test(t), r = s.match(/^(\d\d:\d\d)\s+to\s+(\d\d:\d\d)$/), o = s.match(/^(min|max)\s+(\d\d:\d\d)$/), st = s.match(/^step\s+(\d+)$/);
    if ((r && !(ok(r[1]) && ok(r[2]))) || (o && !ok(o[2]))) { bad(`"${s}" of "${name}" is not a time of day (08:30 to 17:30)`); return; }
    if (r) { spec.min = r[1]; spec.max = r[2]; return; }
    if (o) { spec[o[1]] = o[2]; return; }
    if (st) { spec.step = +st[1]; return; }
  }
  const span = s.match(/^(-?\d+(?:\.\d+)?)\s+to\s+(-?\d+(?:\.\d+)?)$/);
  const m = s.match(/^(min|max|step)\s+(\S+)$/);
  if (span || m) {
    if (!RANGED.has(spec.type)) { bad(`"${s}" is for numbers; "${name}" is ${WORD_OF[spec.type] || spec.type}`); return; }
    if (span) { spec.min = +span[1]; spec.max = +span[2]; return; }
    // A limit that is another value: qty: number, min 0, max stock.
    if (m[1] !== 'step' && /^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*$/.test(m[2])) { spec[`${m[1]}By`] = m[2]; return; }
    if (spec.type === 'duration' && readSpan(m[2]) !== null) { spec[m[1]] = readSpan(m[2]); return; }
    if (!NUMBER.test(m[2])) { bad(`"${s}" of "${name}" needs a number, or the name of a value`); return; }
    spec[m[1]] = +m[2];
    return;
  }
  const cur = s.match(/^currency\s+([A-Z]{3})$/);
  if (cur) { if (spec.type === 'money' || spec.calc) spec.currency = cur[1]; else bad(`"${s}" is for money`); return; }
  const def = s.match(/^default\s+([\s\S]+)$/);
  if (def) { spec.default = quoted(def[1]) ?? def[1].trim(); return; }
  // How a number is written: 12.4K, or always with so many decimals.
  const places = s.match(/^places\s+([0-6])$/);
  if (places || s === 'short') { if (!RANGED.has(spec.type) && !spec.calc) { bad(`"${s}" is for numbers; "${name}" is ${WORD_OF[spec.type] || spec.type}`); return; } if (places) spec.places = +places[1]; else spec.short = true; return; }
  const shut = s.match(/^locked\s+when\s+([\s\S]+)$/);
  if (shut) { spec.locked = shut[1].trim(); return; }
  // A clock: at: duration, runs while playing, max length. And what is written by
  // itself when something comes to be so: finished: datetime, stamped when done.
  if (s === 'removed with it') { if (spec.type === 'ref') spec.withIt = true; else bad(`"removed with it" is for a ref: when what it points at is removed, so is this`); return; }
  const runs = s.match(/^runs(\s+down)?\s+while\s+([\s\S]+)$/);
  if (runs) { if (spec.type === 'duration') spec.runs = { down: Boolean(runs[1]), when: runs[2].trim() }; else bad(`"${s}" is for a duration; "${name}" is ${WORD_OF[spec.type] || spec.type}`); return; }
  const stamp = s.match(/^stamped\s+when\s+([\s\S]+)$/);
  if (stamp) { if (['datetime', 'date', 'time', 'ref', 'refs', 'string', 'url'].includes(spec.type)) spec.stamped = stamp[1].trim(); else bad(`"${s}" writes the time or who it was, so it is for a datetime, a date, a time, a ref or a string; "${name}" is ${WORD_OF[spec.type] || spec.type}`); return; }
  if (s === 'signed') { if (RANGED.has(spec.type) || spec.calc) spec.signed = true; else bad(`"signed" is for numbers; "${name}" is ${WORD_OF[spec.type] || spec.type}`); return; }
  if (s === 'required' || s === 'locked' || s === 'look' || s === 'latest') { spec[s] = true; return; }
  if (s === 'to the second') { if (spec.type === 'datetime') spec.seconds = true; else bad(`"to the second" is for a datetime`); return; }
  if (s === 'only one') { if (spec.type === 'toggle') spec.one = true; else bad(`"only one" is for yes/no fields`); return; }
  const none = s.match(/^or\s+none(?:\s+(['"])([\s\S]+)\1)?$/);
  if (none) { if (spec.type === 'choice' || spec.type === 'ref') { if (spec.type === 'choice' || none[2]) spec.none = true; if (none[2]) spec.noneSays = none[2]; } else bad(`"or none" is for a choice between options; "${name}" may be empty already`); return; }
  bad(`"${s}" is not a setting of "${name}" (min, max, step, 1 to 5, currency EUR, short, places 1, default, required, locked, locked when sent, stamped when sent, runs while playing, only one, or none, look, a label in quotes, or where it comes from: with, from or was Home#rent.amount, or own)`);
}

function readAct(name, body, decl, bad, once = false) {
  if (!NAME.test(name)) return bad(`"${name}" is not an act's name`);
  if (VERBS.has(name)) return bad(`"${name}" is a gesture of the language already; call the act something else`);
  if (decl.acts.has(name)) return bad(`the act "${name}" is declared twice`);
  // do tap: state = paused when state = playing else state = playing: one press that
  // does the first of them that it can.
  const turns = splitElse(body);
  if (turns.length > 1) {
    const all = turns.map((text) => { const d = { acts: new Map() }; readAct(name, text, d, bad, once); return d.acts.get(name); });
    if (all.some((a) => !a)) return undefined;
    const early = all.slice(0, -1).findIndex((a) => !a.when);
    if (early >= 0) return bad(`what comes after "else" of the act "${name}" is never done: what is before it has no "when"`);
    decl.acts.set(name, { name, sets: all.flatMap((a, i) => a.sets.map((s) => ({ ...s, turn: i }))), turns: all.map((a) => a.when), ...(all.at(-1).whys ? { whys: all.at(-1).whys } : all.findLast((a) => a.says) ? { says: all.findLast((a) => a.says).says } : {}), when: all.every((a) => a.when) ? all.map((a) => `(${a.when})`).join(' or ') : null, ...(once ? { once: true } : {}) });
    return undefined;
  }
  const w = splitWhen(body);
  const sets = [];
  for (const item of splitTop(w.sets, ',')) {
    // add bids by=paddle amount=next at=now: a new item, with what it starts with.
    const many2 = item.match(/^(add\s[\s\S]*?)\s+for\s+each\s+(?:in\s+)?([a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*)(?:\s+where\s+([\s\S]+))?$/);
    const more = (many2 ? many2[1] : item).match(/^add\s+([a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*)(?:\s+([a-z][\w-]*)(?=\s|$))?((?:\s+[a-z][\w-]*\s*=(?!=)[\s\S]*)?)$/);
    if (more) { sets.push({ field: more[1], list: more[1], add: true, ...(more[2] ? { kind: more[2] } : {}), given: readGiven(more[3]), expr: '', where: null, ...(many2 ? { each: { list: many2[2], where: many2[3]?.trim() || null } } : {}) }); continue; }
    // remove: this one.
    if (item === 'remove') { sets.push({ field: 'remove', self: true, expr: '', where: null }); continue; }
    // lights.on = no where room = hall, remove tasks where done: many items at once.
    const many = item.match(/^(?:remove\s+([a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*)|(?!parent\.)((?:[a-z][a-z0-9_-]*\.)*[a-z][a-z0-9_-]*)\.([a-z][a-z0-9_-]*)\s*=(?!=)\s*([\s\S]+?))(?:\s+where\s+([\s\S]+))?$/);
    if (many) { const [, gone, list, at, expr, where] = many; sets.push({ field: gone || `${list}.${at}`, list: gone || list, ...(gone ? { remove: true } : { at }), expr: gone ? '' : expr.trim(), where: where?.trim() || null }); continue; }
    const m = item.match(/^((?:parent\.)*[a-z][a-z0-9_-]*)\s*=(?!=)\s*([\s\S]+)$/);
    if (!m) return bad(`"${item}" of the act "${name}" should set a field: field = value`);
    sets.push({ field: m[1], expr: m[2].trim() });
  }
  // when paid 'Pay first' and seats > 0 'No seats left': each part says why not.
  const whys = w.when ? whysOf(w.when) : null;
  if (whys) w.when = whys.map((x) => x.test).join(' and ');
  // when owner = none 'Somebody has this already': why not, in the page's own words.
  const why = whys ? null : w.when?.match(WHY), says = why && !/\b(?:and|or|not|contains)$/.test(why[1]) ? why[3] : null;
  if (says) w.when = why[1].trim();
  if (!sets.length) return bad(`the act "${name}" does nothing`);
  decl.acts.set(name, { name, sets, when: w.when, ...(whys ? { whys } : {}), ...(says ? { says } : {}), ...(once ? { once: true } : {}) });
  return undefined;
}
const WHY = /^([\s\S]*[\w)'"])\s+(['"])((?:(?!\2)[\s\S]|(?<=\w)'(?=\w))+)\2$/;
// The parts of a "when" that say why not, each with what comes before it. None where
// only the last does, which is the reason for all of it, or where an "or" joins them.
function whysOf(text) {
  const parts = []; let depth = 0, q = null, from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === q && !(c === "'" && /\w/.test(text[i - 1]) && /\w/.test(text[i + 1] || ''))) q = null; continue; }
    if (c === '"' || (c === "'" && !/\w/.test(text[i - 1] || ''))) { q = c; continue; }
    if (c === '(') depth += 1; if (c === ')') depth -= 1;
    if (depth) continue;
    if (/^\sor\s/.test(text.slice(i, i + 4))) return null;
    if (/^\sand\s/.test(text.slice(i, i + 5))) { parts.push(text.slice(from, i).trim()); from = i + 5; i += 4; }
  }
  parts.push(text.slice(from).trim());
  const out = []; let held = [];
  for (const p of parts) { const m = p.match(WHY), says = m && !/\b(?:and|or|not|contains)$/.test(m[1]) ? m[3] : null; held.push(says ? m[1].trim() : p); if (says) { out.push({ test: held.join(' and '), says }); held = []; } }
  if (!out.length || (out.length === 1 && !held.length)) return null;
  return held.length ? [...out, { test: held.join(' and '), says: null }] : out;
}
// by=paddle amount=next + 5 at=now → each name and what it is worked out from.
function readGiven(text) {
  const out = [], marks = [];
  let depth = 0, q = null;
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === q) q = null; continue; } if (c === '"' || (c === "'" && !/\w/.test(text[i - 1] || ''))) { q = c; continue; } if (c === '(') depth += 1; if (c === ')') depth -= 1; const m = !depth && /\s/.test(c) && text.slice(i).match(/^\s+([a-z][\w-]*)\s*=(?!=)/); if (m) { marks.push({ at: i, name: m[1], from: i + m[0].length }); i += m[0].length - 1; } }
  marks.forEach((m, i) => out.push([m.name, text.slice(m.from, marks[i + 1]?.at ?? text.length).trim()]));
  return out;
}
function splitElse(body) {
  const out = []; let depth = 0, q = null, from = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || (c === "'" && !/\w/.test(body[i - 1] || ''))) { q = c; continue; }
    if (c === '(') depth += 1;
    if (c === ')') depth -= 1;
    if (!depth && /^\selse\s/.test(body.slice(i, i + 6))) { out.push(body.slice(from, i).trim()); from = i + 6; i += 5; }
  }
  return [...out, body.slice(from).trim()];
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
export const VERBS = new Set(['add', 'copy', 'remove', 'set', 'toggle', 'cycle', 'up', 'down', 'move', 'undo', 'redo']);
export function words(s) {
  const out = [];
  const re = /([^\s"'=]+=)?"([^"]*)"|([^\s"'=]+=)?'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(String(s)))) {
    // end=(start + 30) is one word, to the bracket that closes it.
    const b = m[0].match(/^[^\s"'=]+=\(/);
    if (b) { let n = 0, i = m.index + b[0].length - 1; for (; i < String(s).length; i++) { if (s[i] === '(') n += 1; if (s[i] === ')' && --n === 0) break; } out.push(String(s).slice(m.index, i + 1)); re.lastIndex = i + 1; continue; }
    out.push(m[5] !== undefined ? m[5] : `${m[1] || m[3] || ''}${m[2] ?? m[4]}`);
  }
  return out;
}
// parseDo("add tasks status=doing") → { verb: 'add', list: 'tasks', values: { status: 'doing' }, args: [] }
// Several in one press are kept apart by semicolons: "add messages text=draft; set draft=none".
export const stepsOf = (text) => splitTop(text, ';').map(parseDo);
// Ending in "when draft", it can be pressed only while that holds. And a list
// changed as a whole: "remove tasks where done", "set lights.on=no where room = hall".
const askedOf = (text) => splitWhen(` ${splitTop(text, ';').pop() || ''}`).when;
// add heats when count(heats) < 6 'The day is full': what it waits for, and why not, each on its own.
export function reasonsOf(text) {
  const when = askedOf(text); if (!when) return null;
  const whys = whysOf(when); if (whys) return whys;
  const m = when.match(WHY), says = m && !/\b(?:and|or|not|contains)$/.test(m[1]) ? m[3] : null;
  return [{ test: says ? m[1].trim() : when, says }];
}
export const whenOf = (text) => reasonsOf(text)?.map((x) => x.test).join(' and ') ?? null;
export function parseDo(text) {
  let said = ` ${(splitTop(text, ';')[0] || '').trim()}`, where = null;
  said = splitWhen(said).sets.trim();
  const many = said.match(/^(?:remove\s+[a-z][\w.-]*|(?:set|toggle)\s+(?!parent\.)[a-z][\w-]*\.[\s\S]*?)(?=\s+where\s+|$)/);
  if (many) { const w = said.slice(many[0].length).match(/^\s+where\s+([\s\S]+)$/); where = w ? w[1].trim() : null; said = many[0]; }
  const [verb = '', ...rest] = words(said);
  if (many) {
    const bits = rest.map((w) => { const i = w.indexOf('='), n = i > 0 ? w.slice(0, i) : w; const d = verb === 'remove' ? -1 : n.lastIndexOf('.'); return { list: d < 0 ? n : n.slice(0, d), at: d < 0 ? null : n.slice(d + 1), v: i > 0 ? w.slice(i + 1) : null }; });
    return { verb, args: [], values: {}, list: null, many: { list: bits[0].list, where, ...(verb === 'remove' ? { remove: true } : verb === 'toggle' ? { toggle: bits[0].at } : { values: Object.fromEntries(bits.map((b) => [b.at, b.v])) }) } };
  }
  const values = {}, args = [];
  for (const w of rest) { const i = w.indexOf('='); if (i > 0) values[w.slice(0, i)] = w.slice(i + 1); else args.push(w); }
  return { verb, args, values, list: verb === 'add' ? args[0] || null : null, ...(verb === 'add' && args[1] ? { kind: args[1] } : {}) };
}

// The order a list is kept in, said after it: by points down, by name, keep 5.
// It is read from the end, so a field called "by" in what comes before is safe.
const BY = /^([\s\S]*?)(?:^|,\s*|\s+)by\s+([a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*|(?:count|sum|avg|min|max)\([^()]*\))(?:\s+(down|up)(?:\s+when\s+((?:not\s+)?[a-z][a-z0-9_-]*(?:\s*!?=\s*[\w-]+)?))?)?$/, KEEP = /^([\s\S]*?)(?:^|,\s*|\s+)keep\s+(\d+)$/;
export function readOrder(text) {
  let rest = String(text).trim(), keep = null;
  const order = [];
  const k = rest.match(KEEP);
  if (k) { keep = +k[2]; rest = k[1].trim(); }
  for (let m = rest.match(BY); m; m = rest.match(BY)) { order.unshift([m[2], m[3] === 'down', ...(m[4] ? [m[4].replace(/\s+/g, ' ')] : [])]); rest = m[1].trim(); }
  return { rest, order, keep };
}
export const sayOrder = (order, keep) => [...(order || []).map(([k, down, when]) => `by ${k}${down ? ' down' : when ? ' up' : ''}${when ? ` when ${when}` : ''}`), ...(keep ? [`keep ${keep}`] : [])];

// data-marble-field="tasks where status = doing by due, keep 5"
//   → { name: 'tasks', where: 'status = doing', order: [['due', false]], keep: 5 }
export function parsePlace(text) {
  const { rest, order, keep } = readOrder(text ?? '');
  const m = rest.match(/^([a-z][a-z0-9_-]*(?:\.(?!where\b)[a-z][a-z0-9_-]*)*)(?:\s+where\s+([\s\S]+))?$/);
  return m && (!m[1].includes('.') || m[2] || order.length || keep) ? { name: m[1], where: m[2] ? m[2].trim() : null, ...(order.length ? { order } : {}), ...(keep ? { keep } : {}) } : null;
}
export const sayPlace = (p) => [p.name + (p.where ? ` where ${p.where}` : ''), ...sayOrder(p.order, p.keep)].join(', ');

// ------------------------------------------------------------------ writing one
// The text for a declaration, from what parseDecl returns (or the same shape),
// for a copy that has to settle a field.
const quote = (s) => (String(s).includes("'") ? `"${String(s).replace(/"/g, '”')}"` : `'${s}'`);
export function formatDecl({ kind, fields = new Map(), rules = [], locks = [], events = [], acts = new Map() }) {
  const lines = [], optionsOf = (f) => f.options.map((o) => { const v = String(o.value ?? o), l = o.label ?? labelOf(v); return l === labelOf(v) ? v : slug(l) !== v ? `${v} ${quote(l)}` : quote(l); }).join(' | ');
  for (const [name, f] of fields) {
    if (f.clockOf) continue; // said by the clock it belongs to
    let t;
    if (f.calc) t = f.said && f.said === f.type ? `${f.type === 'choice' ? optionsOf(f) : f.type === 'ref' ? `ref ${f.of}` : WORD_OF[f.type]}, calc(${f.calc})` : `calc(${f.calc})`;
    else if (f.type === 'choice') t = optionsOf(f);
    else if (f.type === 'tags' && f.options?.length > 1) t = `any of ${optionsOf(f)}`;
    else if (f.type === 'records') t = `list of ${f.list}`;
    else if (f.type === 'these') t = `${f.these.name}${f.these.where ? ` where ${f.these.where}` : ''}`;
    else if (f.type === 'ref' || f.type === 'refs') t = `${f.type} ${f.of}${f.among ? ` where ${f.among}` : ''}`;
    else t = WORD_OF[f.type] || 'string';
    const set = [];
    if (f.from) { set.push(`from '${f.from.path}'${f.from.where ? ` where ${f.from.where}` : ''}`); if (f.from.by) set.push(`by ${f.from.by[0]}${f.from.by[1] ? ' down' : ''}`); if (f.from.keep) set.push(`keep ${f.from.keep}`); }
    set.push(...sayOrder(f.order, f.keep));
    if (f.per) set.push(`one per ${f.per.join(' and ')}`);
    if (f.link) set.push(sayWay(f.link));
    if (f.currency && (f.type === 'money' || f.calc)) set.push(`currency ${f.currency}`);
    const both = [f.min, f.max].every((n) => n !== undefined && n !== null);
    if (both) set.push(`${f.min} to ${f.max}`);
    for (const k of both ? ['step'] : ['min', 'max', 'step']) if (f[k] !== undefined && f[k] !== null) set.push(`${k} ${f[k]}`);
    if (f.default !== undefined && f.default !== null) set.push(`default ${/^[\w.-]+$/.test(f.default) ? f.default : quote(f.default)}`);
    for (const k of ['min', 'max']) if (f[`${k}By`]) set.push(`${k} ${f[`${k}By`]}`);
    if (f.short) set.push('short');
    if (f.places !== undefined && f.places !== null) set.push(`places ${f.places}`);
    for (const k of ['signed', 'required', 'locked', 'look', 'latest']) if (f[k]) set.push(k === 'locked' && typeof f.locked === 'string' ? `locked when ${f.locked}` : k);
    if (f.runs) set.push(`runs${f.runs.down ? ' down' : ''} while ${f.runs.when}`);
    if (f.withIt) set.push('removed with it');
    if (f.stamped) set.push(`stamped when ${f.stamped}`);
    if (f.seconds) set.push('to the second');
    if (f.one) set.push('only one');
    if (f.none) set.push(`or none${f.noneSays ? ` ${quote(f.noneSays)}` : ''}`);
    if (f.as) set.push(sayOwn(f));
    if (f.label && f.label !== labelOf(name)) set.push(quote(f.label));
    lines.push(`${name}: ${[t, ...set].join(', ')}`);
  }
  for (const r of rules) lines.push(`${r.refuse === false ? 'should' : 'must'}: ${r.test} ${quote(r.says)}`);
  for (const l of locks || []) lines.push(`lock: ${l.test} ${quote(l.says)}`);
  const does = (sets, when, says, whys = null) => `${sets.map((s) => (s.self ? 'remove' : s.add ? `add ${s.list}${s.kind ? ` ${s.kind}` : ''}${s.given.map(([k, v]) => ` ${k}=${v}`).join('')}${s.each ? ` for each ${s.each.list}${s.each.where ? ` where ${s.each.where}` : ''}` : ''}` : `${s.remove ? `remove ${s.list}` : `${s.field} = ${s.expr}`}${s.where ? ` where ${s.where}` : ''}`)).join(', ')}${when ? ` when ${whys ? whys.map((w) => `${w.test}${w.says ? ` ${quote(w.says)}` : ''}`).join(' and ') : `${when}${says ? ` ${quote(says)}` : ''}`}` : ''}`;
  for (const a of acts.values()) lines.push(`do ${a.name}${a.once ? ' once' : ''}: ${a.turns ? a.turns.map((w, i) => does(a.sets.filter((s) => s.turn === i), w, i === a.turns.findLastIndex(Boolean) ? a.says : null, i === a.turns.length - 1 ? a.whys : null)).join(' else ') : does(a.sets, a.when, a.says, a.whys)}`);
  for (const e of events || []) lines.push(`on ${e.test}: ${e.act}`);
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
//   some   a list that holds some of the items there: those its views show
export const LINK = 'data-marble-link';
const PART = 'data-marble-part';
const ODD = /[;,#"{}%]/g; // what a page's name may hold and a line may not
const plainName = (s) => s.trim().replace(/%(3B|2C|23|22|7B|7D|25)/g, (m) => decodeURIComponent(m));
export function readWay(text) {
  const s = String(text || '').trim();
  if (s === 'own' || s === 'some') return { way: s, page: null, id: null, field: null };
  const m = s.match(/^(with|from|was)\s+([^#'"]*(?:\w'[^#'"]*)*)#([^\s.]+)(?:\.([a-z][a-z0-9_-]*))?$/);
  if (m) return { way: m[1], page: plainName(m[2]) || null, id: m[3], field: m[4] || null };
  const gone = s.match(/^was\s+([^#'"]+)$/); // from a page, and nothing in it by name
  return gone ? { way: 'was', page: plainName(gone[1]), id: null, field: null } : null;
}
export const sayWay = (l) => (l.way === 'own' || l.way === 'some' ? l.way : `${l.way} ${(l.page || '').replace(ODD, encodeURIComponent)}${l.id ? `#${l.id}${l.field ? `.${l.field}` : ''}` : ''}`);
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
      if (!f.link || f.link.way === 'some') continue;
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
  if (!d || ![...d.fields.values()].some((f) => f.link)) return null;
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
