// Marble people layer (marble 0.5.2). Built by scripts/build-records.js from lib/records; edit those.
(() => {
if (window.marblePeople || window.marbleRecords?.people) return;
const __m_decl = (() => {

const TYPE_WORDS = {
  words: 'text', rich: 'long-text', code: 'code', string: 'string',
  number: 'number', money: 'money', percent: 'percent', rating: 'rating',
  date: 'date', time: 'time', datetime: 'datetime', month: 'month', dates: 'dates',
  'yes/no': 'toggle', tags: 'tags', person: 'person', email: 'email', url: 'url',
  color: 'color', place: 'place', image: 'image', file: 'file', duration: 'duration',
};
const WORD_OF = Object.fromEntries(Object.entries(TYPE_WORDS).map(([a, b]) => [b, a]));
const MEANT = { text: 'words', 'long-text': 'rich', markdown: 'rich', toggle: 'yes/no', boolean: 'yes/no', bool: 'yes/no', checkbox: 'yes/no', int: 'number', integer: 'number', float: 'number', currency: 'money', link: 'url', colour: 'color', length: 'duration', timer: 'duration', choice: 'to-do | doing | done', select: 'to-do | doing | done', enum: 'to-do | doing | done', list: 'list of <kind>', array: 'list of <kind>', records: 'list of <kind>' };

function readSpan(v) {
  const s = String(v ?? '').trim().toLowerCase();
  const c = s.match(/^(-)?(?:(\d+):)?(\d+):(\d{2}(?:\.\d+)?)$/);
  if (c) return (c[1] ? -1 : 1) * ((+c[2] || 0) * 3600 + +c[3] * 60 + +c[4]);
  if (/^-?\d+(\.\d+)?$/.test(s)) return +s;
  const w = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in(?:ute)?s?)?)?\s*(?:(\d+(?:\.\d+)?)\s*s(?:ec(?:ond)?s?)?)?$/);
  return w && (w[1] || w[2] || w[3]) ? (+w[1] || 0) * 3600 + (+w[2] || 0) * 60 + (+w[3] || 0) : null;
}
function saySpan(n, places = null) {
  const two = (x) => String(x).padStart(2, '0'), whole = Math.round(Math.abs(n) * 1000) / 1000, t = places === null ? whole : +whole.toFixed(places);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60), part = Math.round((t - Math.floor(t)) * 1000);
  const tail = places ? (t % 1).toFixed(places).slice(1) : part ? `.${String(part).padStart(3, '0').replace(/0+$/, '')}` : '';
  return `${n < 0 ? '-' : ''}${h ? `${h}:${two(m)}` : m}:${two(s)}${tail}`;
}

const NAME = /^[a-z][a-z0-9_-]*$/;
const REASON = /^([\s\S]*\S)\s+(['"])((?:(?!\2)[\s\S])*)\2\s*$/;
const RESERVED = new Set(['must', 'do', 'parent', 'today', 'now', 'me', 'true', 'false', 'and', 'or', 'not', 'where', 'key']);

function splitTop(s, sep) {
  const out = [];
  let depth = 0, q = null, cur = '';
  for (const ch of String(s)) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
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

function readAs(text) {
  const m = String(text ?? '').match(/^([\s\S]*?)(?:^|\s+)as\s+(['"])((?:(?!\2)[\s\S])+)\2(?:\s+or\s+(['"])((?:(?!\4)[\s\S])*)\4)?\s*$/) ;
  if (m) return { rest: m[1].trim(), as: m[3], orElse: m[5] ?? null };
  const or = String(text ?? '').match(/^\s*([a-z][\w.-]*|[a-z][\w-]*\([^()]*(?:\([^()]*\)[^()]*)*\))\s+or\s+(['"])((?:(?!\2)[\s\S])*)\2\s*$/);
  if (or) return { rest: or[1], as: null, orElse: or[3] };
  return { rest: String(text ?? '').trim(), as: null, orElse: null };
}
const sayOwn = (f) => (f.as ? `as ${quote(f.as)}${f.orElse !== null && f.orElse !== undefined ? ` or ${quote(f.orElse)}` : ''}` : '');

const cache = new Map();

function parseDecl(text) {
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
  const lock = name === 'lock' && splitTop(rest, '|').length < 2 && (rest.match(REASON) || rest.match(/^([\s\S]*?)\s+(['"])([\s\S]*)\2\s*$/));
  if (lock && lock[1].trim() && lock[3].trim() && !splitTop(rest, ',')[1]) { decl.locks.push({ test: lock[1].trim(), says: lock[3].trim() }); return undefined; }
  if (!NAME.test(name)) return bad(`"${name}" is not a field's name (lowercase letters, digits and hyphens, starting with a letter)`);
  if (RESERVED.has(name)) return bad(`"${name}" has a meaning of its own in the language, so a field cannot be called that`);
  if (decl.fields.has(name)) return bad(`the field "${name}" is declared twice`);
  let [type, ...settings] = splitTop(rest, ',');
  const free = /^ref\s|\|/.test(type || '') && type.match(/^([\s\S]*?\S)\s+(or\s+none(?:\s+(['"])(?:(?!\3)[\s\S])+\3)?)$/);
  if (free) { type = free[1]; settings.unshift(free[2]); }
  if (!type) return bad(`the field "${name}" has no type`);
  const spec = readType(name, type, bad);
  if (!spec) return undefined;
  for (const s of settings) readSetting(name, s, spec, bad);
  if (spec.order && spec.from) { spec.from.by = spec.order[0]; delete spec.order; }
  if (spec.keep && spec.from) { spec.from.keep = spec.keep; delete spec.keep; }
  decl.fields.set(name, spec);
  if (spec.runs) {
    if (decl.fields.has(`${name}-since`)) return bad(`"${name}" runs by itself and keeps when it started in "${name}-since", so no field can be called that`);
    decl.fields.set(`${name}-since`, { type: 'datetime', seconds: true, clockOf: name });
  }
  return undefined;
}

function readType(name, type, bad) {
  const calc = type.match(/^calc\s*\(([\s\S]*)\)$/);
  if (calc) return calc[1].trim() ? { type: 'number', calc: calc[1].trim() } : (bad(`calc() of "${name}" is empty`), null);
  const many = type.match(/^list\s+of\s+([a-z][\w-]*(?:\s*\|\s*[a-z][\w-]*)+)$/);
  if (many) { const kinds = many[1].split('|').map((k) => k.trim()); return new Set(kinds).size === kinds.length ? { type: 'records', list: kinds.join(' | '), kinds } : (bad(`"${name}" lists one kind twice`), null); }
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
  const some = !(type in TYPE_WORDS) && !/^(?:refs?|list|any|calc)\b/.test(type) ? parsePlace(type) || (/^[a-z][\w-]*(?:\.[a-z][\w-]*)+$/.test(type) ? { name: type, where: null } : null) : null;
  if (some && (some.where || some.order || some.keep || some.name.includes('.'))) return { type: 'these', these: { name: some.name, where: some.where }, ...(some.order ? { order: some.order } : {}), ...(some.keep ? { keep: some.keep } : {}) };
  let m = (said?.rest ?? type).match(/^list\s+of\s+(\S+)$/);
  if (m) return NAME.test(m[1]) ? { type: 'records', list: m[1], ...(said.order.length ? { order: said.order } : {}), ...(said.keep ? { keep: said.keep } : {}) } : (bad(`"${m[1]}" is not a kind's name`), null);
  m = type.match(/^((?:refs?|list\s+of)\s+[a-z][\w-]*)\s+(['"])((?:(?!\2)[\s\S])+)\2$/);
  if (m) { const of = readType(name, m[1], bad); return of && { ...of, label: m[3] }; }
  m = type.match(/^(refs?)\s+(\S+)(?:\s+where\s+([\s\S]+))?$/);
  if (m) return NAME.test(m[2]) ? { type: m[1], of: m[2], ...(m[3] ? { among: m[3].trim() } : {}) } : (bad(`"${m[2]}" is not a kind's name`), null);
  if (type in TYPE_WORDS) return { type: TYPE_WORDS[type] };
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
  const link = /^(?:own$|some$|(?:with|from|was)\s+(?!['"]))/.test(s) ? readWay(s) : null;
  if (link) { if (spec.calc) bad(`"${name}" is worked out here, so it comes from nowhere else`); else spec.link = link; return; }
  if (spec.type === 'these') {
    const o = /^(?:by|keep)\b/.test(s) ? readOrder(s) : null;
    if (o && !o.rest) { if (o.order.length) spec.order = [...(spec.order || []), ...o.order]; if (o.keep) spec.keep = o.keep; return; }
    if (quoted(s) !== null) { spec.label = quoted(s); return; }
    bad(`"${s}" is not a setting of "${name}", which is some of ${spec.these.name}: say which, in what order and how many (${name}: ${spec.these.name} where not done by due, keep 5)`); return;
  }
  if (spec.type === 'records') {
    let m = s.match(/^from\s+(['"])([^'"]+)\1(?:\s+where\s+([\s\S]+))?$/);
    if (m) { spec.from = { ...spec.from, path: m[2], ...(m[3] ? { where: m[3].trim() } : {}) }; return; }
    const o = /^(?:by|keep)\b/.test(s) ? readOrder(s) : null;
    const per = s.match(/^one\s+per\s+([a-z][\w-]*(?:\s+and\s+[a-z][\w-]*)*)$/);
    if (per) { spec.per = per[1].split(/\s+and\s+/); return; }
    if (o && !o.rest) { if (o.order.length) spec.order = [...(spec.order || []), ...o.order]; if (o.keep) spec.keep = o.keep; return; }
    if (/^(from|by|keep)\b/.test(s)) { bad(`"${s}" of "${name}" does not read: ${name}: list of team, by points down, by name, keep 20 (and for rows in a file: from 'rides.csv' where fare > 10)`); return; }
  }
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
  const ends = (RANGED.has(spec.type) || spec.type === 'time' || spec.type === 'date') && s.match(/^(\S+)\s+to\s+(\S+)$/);
  if (ends) {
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
  const places = s.match(/^places\s+([0-6])$/);
  if (places || s === 'short') { if (!RANGED.has(spec.type) && !spec.calc) { bad(`"${s}" is for numbers; "${name}" is ${WORD_OF[spec.type] || spec.type}`); return; } if (places) spec.places = +places[1]; else spec.short = true; return; }
  const shut = s.match(/^locked\s+when\s+([\s\S]+)$/);
  if (shut) { spec.locked = shut[1].trim(); return; }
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
    const many2 = item.match(/^(add\s[\s\S]*?)\s+for\s+each\s+(?:in\s+)?([a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*)(?:\s+where\s+([\s\S]+))?$/);
    const more = (many2 ? many2[1] : item).match(/^add\s+([a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*)(?:\s+([a-z][\w-]*)(?=\s|$))?((?:\s+[a-z][\w-]*\s*=(?!=)[\s\S]*)?)$/);
    if (more) { sets.push({ field: more[1], list: more[1], add: true, ...(more[2] ? { kind: more[2] } : {}), given: readGiven(more[3]), expr: '', where: null, ...(many2 ? { each: { list: many2[2], where: many2[3]?.trim() || null } } : {}) }); continue; }
    if (item === 'remove') { sets.push({ field: 'remove', self: true, expr: '', where: null }); continue; }
    const many = item.match(/^(?:remove\s+([a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*)|(?!parent\.)((?:[a-z][a-z0-9_-]*\.)*[a-z][a-z0-9_-]*)\.([a-z][a-z0-9_-]*)\s*=(?!=)\s*([\s\S]+?))(?:\s+where\s+([\s\S]+))?$/);
    if (many) { const [, gone, list, at, expr, where] = many; sets.push({ field: gone || `${list}.${at}`, list: gone || list, ...(gone ? { remove: true } : { at }), expr: gone ? '' : expr.trim(), where: where?.trim() || null }); continue; }
    const m = item.match(/^((?:parent\.)*[a-z][a-z0-9_-]*)\s*=(?!=)\s*([\s\S]+)$/);
    if (!m) return bad(`"${item}" of the act "${name}" should set a field: field = value`);
    sets.push({ field: m[1], expr: m[2].trim() });
  }
  const whys = w.when ? whysOf(w.when) : null;
  if (whys) w.when = whys.map((x) => x.test).join(' and ');
  const why = whys ? null : w.when?.match(WHY), says = why && !/\b(?:and|or|not|contains)$/.test(why[1]) ? why[3] : null;
  if (says) w.when = why[1].trim();
  if (!sets.length) return bad(`the act "${name}" does nothing`);
  decl.acts.set(name, { name, sets, when: w.when, ...(whys ? { whys } : {}), ...(says ? { says } : {}), ...(once ? { once: true } : {}) });
  return undefined;
}
const WHY = /^([\s\S]*[\w)'"])\s+(['"])((?:(?!\2)[\s\S]|(?<=\w)'(?=\w))+)\2$/;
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

const VERBS = new Set(['add', 'copy', 'remove', 'set', 'toggle', 'cycle', 'up', 'down', 'move', 'undo', 'redo']);
function words(s) {
  const out = [];
  const re = /([^\s"'=]+=)?"([^"]*)"|([^\s"'=]+=)?'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(String(s)))) {
    const b = m[0].match(/^[^\s"'=]+=\(/);
    if (b) { let n = 0, i = m.index + b[0].length - 1; for (; i < String(s).length; i++) { if (s[i] === '(') n += 1; if (s[i] === ')' && --n === 0) break; } out.push(String(s).slice(m.index, i + 1)); re.lastIndex = i + 1; continue; }
    out.push(m[5] !== undefined ? m[5] : `${m[1] || m[3] || ''}${m[2] ?? m[4]}`);
  }
  return out;
}
const stepsOf = (text) => splitTop(text, ';').map(parseDo);
const askedOf = (text) => splitWhen(` ${splitTop(text, ';').pop() || ''}`).when;
function reasonsOf(text) {
  const when = askedOf(text); if (!when) return null;
  const whys = whysOf(when); if (whys) return whys;
  const m = when.match(WHY), says = m && !/\b(?:and|or|not|contains)$/.test(m[1]) ? m[3] : null;
  return [{ test: says ? m[1].trim() : when, says }];
}
const whenOf = (text) => reasonsOf(text)?.map((x) => x.test).join(' and ') ?? null;
function parseDo(text) {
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

const BY = /^([\s\S]*?)(?:^|,\s*|\s+)by\s+([a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*|(?:count|sum|avg|min|max)\([^()]*\))(?:\s+(down|up)(?:\s+when\s+((?:not\s+)?[a-z][a-z0-9_-]*(?:\s*!?=\s*[\w-]+)?))?)?$/, KEEP = /^([\s\S]*?)(?:^|,\s*|\s+)keep\s+(\d+)$/;
function readOrder(text) {
  let rest = String(text).trim(), keep = null;
  const order = [];
  const k = rest.match(KEEP);
  if (k) { keep = +k[2]; rest = k[1].trim(); }
  for (let m = rest.match(BY); m; m = rest.match(BY)) { order.unshift([m[2], m[3] === 'down', ...(m[4] ? [m[4].replace(/\s+/g, ' ')] : [])]); rest = m[1].trim(); }
  return { rest, order, keep };
}
const sayOrder = (order, keep) => [...(order || []).map(([k, down, when]) => `by ${k}${down ? ' down' : when ? ' up' : ''}${when ? ` when ${when}` : ''}`), ...(keep ? [`keep ${keep}`] : [])];

function parsePlace(text) {
  const { rest, order, keep } = readOrder(text ?? '');
  const m = rest.match(/^([a-z][a-z0-9_-]*(?:\.(?!where\b)[a-z][a-z0-9_-]*)*)(?:\s+where\s+([\s\S]+))?$/);
  return m && (!m[1].includes('.') || m[2] || order.length || keep) ? { name: m[1], where: m[2] ? m[2].trim() : null, ...(order.length ? { order } : {}), ...(keep ? { keep } : {}) } : null;
}
const sayPlace = (p) => [p.name + (p.where ? ` where ${p.where}` : ''), ...sayOrder(p.order, p.keep)].join(', ');

const quote = (s) => (String(s).includes("'") ? `"${String(s).replace(/"/g, '”')}"` : `'${s}'`);
function formatDecl({ kind, fields = new Map(), rules = [], locks = [], events = [], acts = new Map() }) {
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

const LINK = 'data-marble-link';
const PART = 'data-marble-part';
const ODD = /[;,#"{}%]/g; // what a page's name may hold and a line may not
const plainName = (s) => s.trim().replace(/%(3B|2C|23|22|7B|7D|25)/g, (m) => decodeURIComponent(m));
function readWay(text) {
  const s = String(text || '').trim();
  if (s === 'own' || s === 'some') return { way: s, page: null, id: null, field: null };
  const m = s.match(/^(with|from|was)\s+([^#'"]*(?:\w'[^#'"]*)*)#([^\s.]+)(?:\.([a-z][a-z0-9_-]*))?$/);
  if (m) return { way: m[1], page: plainName(m[2]) || null, id: m[3], field: m[4] || null };
  const gone = s.match(/^was\s+([^#'"]+)$/); // from a page, and nothing in it by name
  return gone ? { way: 'was', page: plainName(gone[1]), id: null, field: null } : null;
}
const sayWay = (l) => (l.way === 'own' || l.way === 'some' ? l.way : `${l.way} ${(l.page || '').replace(ODD, encodeURIComponent)}${l.id ? `#${l.id}${l.field ? `.${l.field}` : ''}` : ''}`);
function parseLink(text) {
  const l = readWay(text);
  if (l && !l.field) return { lines: [{ names: null, ...l }], issues: [] };
  return { lines: [], issues: [l ? `"${text}" names one value; say that in the declaration (${l.field}: …, ${sayWay(l)})` : `"${text}" is not a link: with, from or was, and where (with Home bills#rent). One value that differs says so in the declaration (spent: money, from Home#home.spent)`] };
}
const formatLink = ([l] = []) => (l ? sayWay({ ...l, field: null }) : '');
function linksOf(decl) {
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
function linkOn(el) {
  const d = saysPart(el), mine = d ? linksOf(d) : [];
  return el.hasAttribute(LINK) ? parseLink(el.getAttribute(LINK)).lines.concat(mine) : mine;
}
function lineFor(el, name) {
  const lines = linkOn(el);
  return lines.find((l) => l.names?.includes(name)) || lines.find((l) => !l.names) || null;
}
const unlinked = (d) => ({ ...d, links: null, fields: new Map([...d.fields].map(([k, f]) => [k, f.link ? { ...f, link: undefined } : f])) });
function saidOn(el, decl) {
  const d = saysPart(el);
  if (!d || ![...d.fields.values()].some((f) => f.link)) return null;
  const fields = new Map([...decl.fields].map(([k, f]) => [k, d.fields.get(k)?.link ? { ...f, link: d.fields.get(k).link } : f]));
  return formatDecl({ ...decl, fields });
}

const SEEN = 'data-marble-seen';
const WHEN_SEEN = 'as of', isAsked = (k) => k === WHEN_SEEN || k.includes('(');
const allSeen = (el) => { try { return JSON.parse(el?.getAttribute(SEEN) || '{}') || {}; } catch { return {}; } };
const some = (o, keep) => Object.fromEntries(Object.entries(o).filter(([k]) => keep(k)));
const agreedOn = (el) => some(allSeen(el), (k) => !isAsked(k));
const answersOn = (el) => some(allSeen(el), (k) => isAsked(k) && k !== WHEN_SEEN);
const askedAt = (el) => allSeen(el)[WHEN_SEEN] || null;
const itemsSeen = (el) => allSeen(el);
const write = (o) => (Object.keys(o).length ? JSON.stringify(o) : null);
const withAgreed = (el, agreed) => write({ ...agreed, ...some(allSeen(el), isAsked) });
const withAnswers = (el, answers, at) => write({ ...agreedOn(el), ...answers, ...(Object.keys(answers).length && at ? { [WHEN_SEEN]: at } : {}) });
function forgetAgreed(el) {
  if (!el.hasAttribute(SEEN)) return;
  const left = el.hasAttribute(PART) ? withAgreed(el, {}) : null;
  if (left) el.setAttribute(SEEN, left); else el.removeAttribute(SEEN);
}

return { readSpan, saySpan, splitTop, readAs, parseDecl, words, reasonsOf, parseDo, readOrder, parsePlace, formatDecl, readWay, parseLink, linksOf, linkOn, lineFor, saidOn, forgetAgreed, TYPE_WORDS, NAME, VERBS, stepsOf, whenOf, sayOrder, sayPlace, LINK, sayWay, formatLink, unlinked, SEEN, agreedOn, answersOn, askedAt, itemsSeen, withAgreed, withAnswers, labelOf };
})();

const __m_expr = (() => {

const { readSpan } = __m_decl;
const DAY = 86400000;
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}(T[\d:]+)?$/.test(s);
const dayOf = (s) => Math.floor(Date.parse(s.slice(0, 10) + 'T00:00:00Z') / DAY);
const isoOf = (d) => new Date(d * DAY).toISOString().slice(0, 10);
const todayDay = () => { const n = new Date(); return Math.floor(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / DAY); };
const minOf = (s) => { const m = String(s).match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/); return m ? dayOf(m[1]) * 1440 + +m[2] * 60 + +m[3] : null; };
const pad2 = (n) => String(n).padStart(2, '0');
const nowIso = () => { if (globalThis.__dpNow) return globalThis.__dpNow; const n = new Date(); return `${n.getFullYear()}-${pad2(n.getMonth() + 1)}-${pad2(n.getDate())}T${pad2(n.getHours())}:${pad2(n.getMinutes())}:${pad2(n.getSeconds())}`; };
const dateVal = (iso) => { const v = { day: dayOf(iso), iso }; const t = minOf(iso); if (t !== null) v.t = t + (+iso.slice(17, 19) || 0) / 60; return v; };
const CELL = /^[A-Z]{1,3}\d+$/;
const RANGE = /^[A-Z]{1,3}\d+:[A-Z]{1,3}\d+$/;

class ExprError extends Error {}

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
    const d = src.slice(i).match(/^\d{4}-\d{2}-\d{2}(T[\d:]+)?/);
    if (d) { out.push({ t: 'str', v: d[0] }); i += d[0].length; continue; }
    const at = src.slice(i).match(/^([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/);
    if (at) { out.push({ t: 'str', v: `${at[1].padStart(2, '0')}:${at[2]}` }); i += at[0].length; continue; }
    const len = src.slice(i).match(/^\d+(?::[0-5]\d){1,2}(?![\d:])/);
    if (len) { out.push({ t: 'str', v: len[0] }); i += len[0].length; continue; }
    const rg = src.slice(i).match(/^[A-Za-z]{1,3}\d+:[A-Za-z]{1,3}\d+/);
    if (rg) { out.push({ t: 'word', v: rg[0].toUpperCase() }); i += rg[0].length; continue; }
    const cl = src.slice(i).match(/^[A-Z]{1,3}\d+(?=-)/);
    if (cl) { out.push({ t: 'word', v: cl[0] }); i += cl[0].length; continue; }
    const un = src.slice(i).match(/^(\d+(?:\.\d+)?)\s*(s|sec|seconds?|min|mins|minutes?|h|hours?|days?)(?![\w(.-]|\s*\()/);
    if (un) { const secs = Math.round(un[1] * (un[2][0] === 's' ? 1 : un[2][0] === 'm' ? 60 : 3600)); out.push(un[2][0] === 'd' ? { t: 'num', v: +un[1] } : { t: 'str', v: `${Math.floor(secs / 60)}:${pad2(secs % 60)}`, len: true }); i += un[0].length; continue; }
    const n = src.slice(i).match(/^\d+(\.\d+)?/);
    if (n) { out.push({ t: 'num', v: parseFloat(n[0]) }); i += n[0].length; continue; }
    const w = src.slice(i).match(/^#?[A-Za-z_][\w-]*(\.[A-Za-z_][\w-]*)*/);
    if (w) { out.push({ t: 'word', v: w[0] }); i += w[0].length; continue; }
    const of = c === '.' && out.at(-1)?.v === ')' && out.at(-1).t === 'op' && src.slice(i).match(/^\.([A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*)*)/);
    if (of) { out.push({ t: 'of', v: of[1] }); i += of[0].length; continue; }
    throw new ExprError(`"${c}" cannot start a word here`);
  }
  return out;
}

const AGG = new Set(['sum', 'count', 'avg', 'min', 'max', 'share', 'first', 'last', 'any', 'all', 'join', 'random']);
const FN = new Set(['different', 'round', 'abs', 'if', 'streak', 'len', 'days', 'floor', 'ceil', 'has', 'month',
  'pow', 'sqrt', 'random', 'letters', 'plural', 'weekday', 'overlaps', 'rank',
  'overlap', 'contains', 'distance', 'minutes', 'initials', 'upper', 'lower',
  'initial', 'day', 'week-start', 'month-start', 'month-end', 'add-months']);

const asked = (n) => (!n || typeof n !== 'object' ? n : Array.isArray(n) ? n.map(asked) : n.k === 'name' && !n.v.startsWith('#') ? { k: 'name', v: `parent.${n.v}` } : Object.fromEntries(Object.entries(n).map(([k, v]) => [k, asked(v)])));
const spans = (n) => { if (n?.k === 'bin' && n.op === '-') n.span = true; for (const x of n ? [n.l, n.r, n.e, ...(n.args || [])] : []) if (x && typeof x === 'object') spans(x); };
function long(n) { const is = (x) => x.k === 'str' && !x.len && LENGTH.test(x.v); if (/[*/]/.test(n.op) ? true : n.op === '+' && is(n.l) && is(n.r)) for (const x of [n.l, n.r]) if (is(x)) x.len = true; return n; }
function beside(n) { if (n.r.len) spans(n.l); if (n.l.len) spans(n.r); return n; }
function parse(src) {
  const toks = lex(String(src ?? ''));
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v) => peek()?.t === 'op' && peek().v === v;
  const isWord = (v) => peek()?.t === 'word' && peek().v === v;
  const take = () => toks[p++];
  const expect = (v) => { if (!isOp(v)) throw new ExprError(`expected "${v}"`); p++; };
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
        if (t.v === 'rank') {
          const e = add(), up = isWord('up'); if (up || isWord('down')) take(); expect(')');
          return { k: 'fn', fn: 'if', args: [{ k: 'cmp', op: '!=', l: e, r: { k: 'name', v: 'none' } }, { k: 'bin', op: '+', l: { k: 'agg', fn: 'count', path: 'others', where: { k: 'cmp', op: up ? '<' : '>', l: e, r: asked(e) } }, r: { k: 'num', v: 1 } }, { k: 'name', v: 'none' }] };
        }
        const args = [];
        if (!isOp(')')) { args.push(or()); while (isOp(',')) { take(); args.push(or()); } }
        expect(')');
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

const CLOCK = /^\d{2}:\d{2}$/;
const minutesOf = (v) => (typeof v === 'string' && CLOCK.test(v) ? +v.slice(0, 2) * 60 + +v.slice(3) : null);
const sameDay = (L, R, op) => { const at = (v) => v && typeof v === 'object' && v.t !== undefined && v.iso.includes('T'); return op === '-' && at(L) && minutesOf(R) !== null ? [L.iso.slice(11, 16), R] : op === '-' && at(R) && minutesOf(L) !== null ? [L, R.iso.slice(11, 16)] : [L, R]; };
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
function asSaid(type, v) {
  if (v === null || v === undefined || v === '') return null;
  const d = typeof v === 'object' && 'day' in v, m = d ? (v.iso.includes('T') ? minutesOf(v.iso.slice(11, 16)) : null) : minutesOf(v) ?? (typeof v === 'number' ? ((Math.round(v) % 1440) + 1440) % 1440 : null);
  if (type === 'time') return m === null ? (typeof v === 'string' ? v : null) : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return d ? (v.iso.includes('T') ? dateVal(v.iso.slice(0, 10)) : v) : typeof v === 'number' ? { day: v, iso: isoOf(v) } : v;
}
const num = (v) => (v === null || v === undefined || v === '' ? null : typeof v === 'object' && 'day' in v ? v.day : typeof v === 'boolean' ? (v ? 1 : 0) : isNaN(+v) ? null : +v);
const asVal = (raw, type) => {
  if (raw === undefined) return null;
  if (raw === '' && type === undefined) return true;
  if (type === 'toggle') return raw !== null;
  if (raw === null) return null;
  if (type === 'date' || type === 'datetime' || (typeof raw === 'string' && isDate(raw) && type !== 'text')) return dateVal(raw);
  if (['number', 'money', 'range', 'rating', 'percent'].includes(type)) return raw === '' ? null : +raw;
  if (type === 'duration') return readSpan(raw);
  return raw;
};

function scopeOf(rec, { parent = null, page = () => null, calcs = null } = {}) {
  return { rec, parent, page, calcs };
}

function pointed(s, f) {
  const rec = s.rec, raw = s.calcs?.[f] ? s.calcs[f](s.page?.at?.(rec) || s) : rec.a?.[f];
  if (raw === null || raw === undefined || raw === '') return [];
  const target = s.page(rec.refOf[f]);
  return String(raw).trim().split(/\s+/).map((k) => (target?.items || []).find((r) => r.key === k || r.id === k)).filter(Boolean).map((r) => homeOf(s, r, target));
}
const homeOf = (s, r, from) => s.page?.at?.(r) || { rec: withTypes(r, from?.fields), parent: null, page: s.page, calcs: from?.calcs || null };
const ownName = (s, n) => !!s.rec && (n === 'key' || n === 'kind' || n === 'before' || n === 'after' || n === 'others' || n in (s.rec.types || {}) || n in (s.rec.sub || {}) || n in (s.rec.a || {}) || n in (s.rec.t || {}) || !!s.calcs?.[n]);
function through(s, rec, f, v, rest) {
  if (v === null || v === undefined || v === '' || !rec.refOf?.[f]) return null;
  const to = pointed(s, f)[0];
  const beside = /^(?:next|previous)$/.test(rest[0]);
  return to && (beside || ownName(to, rest[0])) ? lookup(beside && rest.length === 1 ? { ...to, sought: true } : to, rest.join('.')) : null;
}

function lookup(scope, name) {
  if (scope.sheet && /^[A-Za-z]{1,3}\d+$/.test(name)) return scope.sheet.cell(name.toUpperCase());
  if (name.startsWith('#')) {
    const [id, ...rest] = name.slice(1).split('.');
    const target = scope.page(id);
    if (!target) return null;
    if (target.value !== undefined && !rest.length) return asVal(target.value, target.type);
    if (target.sheet) return rest.length && CELL.test(rest[0]) ? target.sheet.cell(rest[0]) : null;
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
  while (parts[0] === 'parent' && parts.length > 1 && s) { s = s.parent; parts.shift(); }
  if (!s || !s.rec) return { literal: name };
  const rec = s.rec;
  const f = parts[0];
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
  if ((f === 'before' || f === 'after' || f === 'others') && rec.near && type === undefined) return { collection: rec.near(f), path: parts.slice(1), scope: s };
  if ((f === 'next' || f === 'previous') && rec.near && type === undefined && !s.calcs?.[f] && !(f in (rec.a || {})) && !(f in (rec.t || {})) && (parts.length > 1 || scope.sought)) {
    const near = rec.near(f === 'next' ? 'after' : 'before'), to = f === 'next' ? near?.items?.[0] : near?.items?.at(-1);
    return !to ? null : parts.length > 1 ? lookup(homeOf(s, to, near), parts.slice(1).join('.')) : to.key ?? to.id ?? null;
  }
  if (f === 'kind' && parts.length === 1 && rec.kind && type === undefined) return rec.kind;
  if (rec.sub && f in rec.sub) return { collection: rec.sub[f], path: parts.slice(1), scope: s };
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
  if (parts.length > 1 && rec.isa === f) return lookup(s, parts.slice(1).join('.'));
  if (s.up || s.parent) {
    const v = lookup(s.up || s.parent, parts.join('.'));
    return v && typeof v === 'object' && 'collection' in v ? { ...v, scope: s } : v && typeof v === 'object' && 'literal' in v ? { literal: name } : v;
  }
  return { literal: name };
}

function refsList(scope, where) {
  const parts = where.split('.');
  let s = scope;
  while (parts[0] === 'parent' && parts.length > 1 && s) { s = s.parent; parts.shift(); }
  for (; s; s = s.up || s.parent) {
    const t = s.rec?.types?.[parts[0]];
    const each = () => (parts.length > 1 ? null : { collection: { items: String(s.rec.a?.[parts[0]] ?? '').split(/\s+/).filter(Boolean).map((key) => ({ key, id: key, a: {}, sub: {}, types: {} })), fields: [] }, path: [], scope });
    if (t === 'refs') { const to = s.page(s.rec.refOf[parts[0]]); return to ? { collection: { ...to, items: pointed(s, parts[0]).map((x) => x.rec) }, path: parts.slice(1), scope } : each(); }
    if (t === 'tags' || t === 'dates') return each();
    if (ownName(s, parts[0])) return null;
  }
  return null;
}
function rowsAt(scope, where, asking = null) {
  const own = refsList(scope, where);
  let target = own || lookup(scope, where);
  const lists = (v) => !!v && typeof v === 'object' && 'collection' in v;
  if (!lists(target) && !/^(#|parent\.)/.test(where)) {
    for (let up = scope.up || scope.parent; up && !lists(target); up = up.up || up.parent) target = lookup(up, where);
    if (!lists(target)) target = lookup(scope, `#${where}`);
    if (lists(target)) target = { ...target, scope };
  }
  if (!lists(target)) return null;
  const col = target.collection;
  const owner = target.scope || scope;
  const asker = asking || (owner.rec ? owner : null), row = (r, from, up) => ({ r, s: { rec: withTypes(r, from.fields), parent: asker, up: up || from.upOf?.get(r) || null, page: scope.page, calcs: from.calcs || null } });
  let rows = (col.items || []).map((r) => row(r, col, null)), path = target.path.slice();
  for (;;) {
    const [n, ...rest] = path, x = rows.find(({ s }) => n && (n in (s.rec.sub || {}) || s.rec.refOf?.[n])); if (!x) break;
    if (rows.some(({ s }) => n in (s.rec.sub || {}))) rows = rows.flatMap(({ s }) => (s.rec.sub?.[n]?.items || []).map((r) => row(r, s.rec.sub[n], s)));
    else if (x.s.rec.types?.[n] === 'refs' || (rest.length && pointed(x.s, n).some((t) => rest[0] in (t.rec.sub || {})))) rows = rows.flatMap(({ s }) => pointed(s, n).map((t) => ({ r: t.rec, s: { ...t, parent: asker, up: s } })));
    else break;
    path = rest;
  }
  return { col, owner, rows, field: path.join('.') || undefined, flat: (v) => (v && typeof v === 'object' && 'collection' in v ? (v.collection.items || []).map(() => true) : [v]) };
}
function those(scope, where, test, from = scope) {
  const all = rowsAt(from, where, scope);
  if (!all || all.field) return { items: [], fields: [], calcs: null, upOf: new Map() };
  const hit = test ? all.rows.filter(({ s }) => { try { return truthy(value(s, test)); } catch { return false; } }) : all.rows;
  return { items: hit.map((h) => h.r), fields: all.col.fields, calcs: hit[0]?.s.calcs || all.col.calcs || null, upOf: new Map(hit.filter((h) => h.s.up).map((h) => [h.r, h.s.up])) };
}

const isElse = (n) => n.k === 'or' && (!!n.first || /^(?:str|num)$/.test(n.r.k) && !/^(?:cmp|not|and|bool)$/.test(n.l.k));
function firstOf(scope, n) { const v = n.k === 'or' ? firstOf(scope, n.l) : value(scope, n); return n.k === 'or' && (v === null || v === undefined || v === '' || v === false) ? value(scope, n.r) : v; }

function seriesReads(n) {
  const e = n.series, own = (x) => (!x || typeof x !== 'object' ? x : Array.isArray(x) ? x.map(own) : x.k === 'name' && (x.v === e.name || x.v === `parent.${e.name}`) ? { k: 'num', v: 0 } : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, own(v)])));
  return [e.from, e.to, e.step, own(n.where)].filter(Boolean);
}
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
      if (node.r.len || node.l.len) { if (node.r.len) R = readSpan(node.r.v); if (node.l.len) L = readSpan(node.l.v); } else if (LENGTH.test(node.r.v) && node.r.k === 'str' && (lasts(node.l, scope) || (L && typeof L === 'object' && L.t !== undefined && /[+-]/.test(node.op)))) R = readSpan(node.r.v);
      else if (LENGTH.test(node.l.v) && node.l.k === 'str' && lasts(node.r, scope)) L = readSpan(node.l.v);
      const ld = L && typeof L === 'object' && 'day' in L, rd = R && typeof R === 'object' && 'day' in R;
      if (ld && rd && node.op === '-') return node.span ? Math.round(((L.t ?? L.day * 1440) - (R.t ?? R.day * 1440)) * 60) : L.day - R.day;
      if (ld && !rd && L.t !== undefined && (node.op === '+' || node.op === '-') && (lasts(node.r, scope) || (node.r.k === 'str' && LENGTH.test(node.r.v)))) {
        const at = Date.parse(`${L.iso.length < 17 ? `${L.iso}:00` : L.iso}Z`) + (node.op === '+' ? 1000 : -1000) * (num(R) || 0);
        return Number.isFinite(at) ? dateVal(new Date(at).toISOString().slice(0, 19)) : null;
      }
      if (ld && !rd && (node.op === '+' || node.op === '-')) {
        const n = (node.op === '+' ? 1 : -1) * (num(R) || 0);
        const d = L.day + n;
        if (L.t !== undefined && Number.isInteger(n)) { const iso = isoOf(d) + L.iso.slice(10); return { day: d, iso, t: L.t + n * 1440 }; }
        return { day: d, iso: isoOf(d) };
      }
      const clock = (x) => (typeof x === 'string' && /^\d{2}:\d{2}$/.test(x) ? +x.slice(0, 2) * 60 + +x.slice(3) : null), tl = clock(L), tr = clock(R);
      if (tl !== null && tr !== null && node.op === '-') return (tl - tr) * (node.span ? 60 : 1);
      if (tr !== null && typeof L === 'number' && node.op === '-') return node.l.len || lasts(node.l, scope) ? L - tr * 60 : (L - tr) * (node.span ? 60 : 1);
      if ((tl !== null && typeof R === 'number') || (tr !== null && typeof L === 'number' && node.op === '+')) { if (node.op === '+' || node.op === '-') { const by = (n, x) => (lasts(n, scope) ? x / 60 : x), t = ((Math.round(tl !== null ? tl + (node.op === '+' ? 1 : -1) * by(node.r, R) : tr + by(node.l, L)) % 1440) + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; } }
      if (node.op === '+' && ((typeof L === 'string' && L !== '' && isNaN(+L)) || (typeof R === 'string' && R !== '' && isNaN(+R)))) {
        const w = (x) => (x === null || x === undefined ? '' : typeof x === 'object' && 'iso' in x ? x.iso : String(x));
        return w(L) + w(R);
      }
      const a = num(L), b = num(R);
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
      if (node.r.len) R = readSpan(node.r.v) / (lasts(node.l, scope) ? 1 : 60); else if (node.l.len) L = readSpan(node.l.v) / (lasts(node.r, scope) ? 1 : 60);
      else if (node.r.k === 'str' && LENGTH.test(node.r.v) && lasts(node.l, scope)) R = readSpan(node.r.v); else if (node.l.k === 'str' && LENGTH.test(node.l.v) && lasts(node.r, scope)) L = readSpan(node.l.v);
      const un = (n, v) => n.k === 'name' && n.v === 'none' && v === 'none';
      if ((node.op === '=' || node.op === '!=') && (un(node.r, R) || un(node.l, L))) { const v = un(node.r, R) ? L : R, set = !(v === null || v === undefined || v === '' || v === false || (typeof v === 'object' && 'collection' in v && !(v.collection.items || []).length)); return (node.op === '!=') === set; }
      if ((node.l.k === 'me' && L === null) || (node.r.k === 'me' && R === null)) return node.op === '!=';
      const ld = L && typeof L === 'object' && 'day' in L, rd = R && typeof R === 'object' && 'day' in R;
      let a = L, b = R;
      if (ld && rd && L.t !== undefined && R.t !== undefined) { a = L.t; b = R.t; }
      else if (ld || rd) { a = ld ? L.day : num(L); b = rd ? R.day : num(R); }
      else if (typeof L === 'number' || typeof R === 'number') { a = num(L); b = num(R); }
      else if (typeof L === 'boolean' || typeof R === 'boolean') { a = truthy(L); b = truthy(R); }
      else { a = L === null || L === undefined ? '' : String(L); b = R === null || R === undefined ? '' : String(R); }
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
      if (all.col.ask) { const v = all.col.ask(node, all.owner); if (v !== undefined) return v; }
      const { rows, field, flat } = all;
      const hit = node.where ? rows.filter(({ s }) => truthy(value(s, node.where))) : rows;
      if (node.fn === 'count') return field ? hit.flatMap(({ s }) => flat(lookup(s, field))).filter(truthy).length : hit.length;
      if (node.fn === 'any') return field ? hit.some(({ s }) => flat(lookup(s, field)).some(truthy)) : hit.length > 0;
      if (node.fn === 'all') return !rows.length ? null : field ? hit.length > 0 && hit.every(({ s }) => truthy(lookup(s, field))) : hit.length === rows.length;
      if (node.fn === 'join') {
        const few = all.col.fields?.find?.((f) => f.name === field)?.options, word = (v) => few?.find((o) => o.value === v)?.label ?? (v && typeof v === 'object' ? v.iso ?? '' : String(v ?? '').replace(/<[^>]*>/g, '').trim());
        const words = [...new Set(hit.flatMap(({ s, r }) => (field ? flat(lookup(s, field)) : [r.key])).map(word).filter(Boolean))];
        return words.length ? words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : null;
      }
      if (node.fn === 'share') return rows.length ? (hit.length / rows.length) * 100 : 0;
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
      if (node.fn === 'letters') return [...String(args[0] ?? '').replace(/<[^>]*>/g, '').trim()].length;
      if (node.fn === 'plural') { const n = num(args[0]) ?? 0, w = String(display(args[1]) ?? ''); return `${n.toLocaleString('en-US')} ${n === 1 ? w : args[2] !== undefined ? display(args[2]) : `${w}s`}`; }
      if (node.fn === 'weekday') { const v = args[0]; return v && typeof v === 'object' && 'day' in v ? ['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed'][((v.day % 7) + 7) % 7] : null; }
      if (node.fn === 'len') return args[0] === null || args[0] === undefined ? 0 : String(args[0]).trim().split(/\s+/).filter(Boolean).length;
      if (node.fn === 'random') { const a = num(args[0]) ?? 0, b = num(args[1]) ?? 1; return Number.isInteger(a) && Number.isInteger(b) && args.length > 1 ? Math.min(a, b) + Math.floor(Math.random() * (Math.abs(b - a) + 1)) : a + Math.random() * (b - a); }
      if ((node.fn === 'has' || node.fn === 'contains') && (args[1] === null || args[1] === undefined || args[1] === '') && (node.fn === 'has' || node.args[1]?.k === 'me')) return false;
      if (node.fn === 'has') { const raw = node.args[0].k === 'name' ? rawOf(scope, node.args[0].v) : args[0]; const want = args[1] && typeof args[1] === 'object' && 'iso' in args[1] ? args[1].iso : args[1]; return String(raw ?? '').toLowerCase().split(/\s+/).includes(String(want ?? '').toLowerCase()); }
      if (node.fn === 'month') { const v = args[0]; const iso = v && typeof v === 'object' && 'iso' in v ? v.iso : String(v ?? ''); return iso.slice(0, 7) || null; }
      if (node.fn === 'days') { const v = args[0]; const today = globalThis.__dpNow ? dayOf(globalThis.__dpNow) : todayDay(); return v && typeof v === 'object' && 'day' in v ? v.day - today : typeof v === 'number' ? v : null; }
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
const LENGTH = /^\d+(?::[0-5]\d){1,2}$/;
function lasts(n, scope) {
  if (n.len || n.span) return true;
  if (n.k === 'name' && /^(?!parent\.)[^.]+\.[^.]+$/.test(n.v)) { const [r, f] = n.v.split('.'); for (let s = scope; s; s = s.up || s.parent) if (s.rec?.refOf?.[r]) return s.page(s.rec.refOf[r])?.fields?.find((x) => x.name === f)?.type === 'duration'; }
  if (n.k === 'name' && scope?.calcs?.[n.v]?.said) return lasts(scope.calcs[n.v].said, scope);
  if (n.k === 'name') { const parts = n.v.split('.'), f = parts.pop(); let s = scope; while (parts[0] === 'parent' && s) { s = s.parent; parts.shift(); } for (; s; s = s.parent) if (s.rec?.types && f in s.rec.types) return s.rec.types[f] === 'duration' || (!!s.rec.spans && s.rec.spans.has(f)); return false; }
  if (n.k === 'agg') { if (n.series || n.fn === 'count' || n.fn === 'share' || !n.path.includes('.')) return false; const all = rowsAt(scope, n.path), one = all?.field && all.rows[0]?.s.rec; return !!one && (one.types?.[all.field] === 'duration' || !!one.spans?.has(all.field)); }
  return n.k === 'bin' ? (n.op === '/' && lasts(n.l, scope) && lasts(n.r, scope) ? false : lasts(n.l, scope) || lasts(n.r, scope)) : n.k === 'neg' ? lasts(n.e, scope) : n.k === 'fn' ? (n.args || []).some((a) => lasts(a, scope)) : false;
}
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
const nothing = (v) => v === null || v === undefined || v === '';
function verdict(ast, scope) {
  if (ast.k === 'not') { const v = verdict(ast.e, scope); return v === null ? null : !v; }
  if (ast.k === 'and' || ast.k === 'or') {
    const L = verdict(ast.l, scope), R = verdict(ast.r, scope), end = ast.k === 'or';
    return L === end || R === end ? end : L === null || R === null ? null : !end;
  }
  if (ast.k === 'cmp' && ast.op !== '=' && ast.op !== '!=' && (nothing(value(scope, ast.l)) || nothing(value(scope, ast.r)))) return null;
  return truthy(value(scope, ast));
}
const truthy = (v) => v !== null && v !== undefined && v !== false && v !== 0 && v !== '' && !(typeof v === 'object' && 'collection' in v && !(v.collection.items || []).length);

const oneOf = (few, v) => few?.find((o) => o.value === v || String(o.label).toLowerCase() === String(v).toLowerCase())?.value;
function evaluate(src, scope) {
  const ast = typeof src === 'string' ? parse(src) : src;
  return value(scope, ast);
}
const display = (v) => (v && typeof v === 'object' && 'day' in v ? v.iso : v);

return { parse, scopeOf, rowsAt, those, seriesReads, verdict, evaluate, todayDay, nowIso, ExprError, isElse, truthy, oneOf, display, isDate, dayOf, isoOf, minOf, CELL, RANGE };
})();

const __m_as = (() => {

const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const two = (n) => String(n).padStart(2, '0');
const DAY = 86400000;
const dayOf = (iso) => Math.floor(Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`) / DAY);
const secsOf = (iso) => { const m = String(iso).match(/T(\d\d):(\d\d)(?::(\d\d))?/); return dayOf(iso) * 86400 + (m ? +m[1] * 3600 + +m[2] * 60 + (+m[3] || 0) : 0); };
const ordinal = (n) => { const t = Math.abs(n) % 100, u = t % 10; return `${n}${t > 10 && t < 14 ? 'th' : u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th'}`; };

const TOKEN = new RegExp([
  '(?<iso>\\d{4}-\\d\\d-\\d\\d)', '(?<slash>\\d{1,2}[/.]\\d{1,2}(?:[/.](?:\\d{4}|\\d\\d))?(?!\\d))',
  '(?<clock>\\d{1,2}:\\d\\d(?::\\d\\d)?(?:\\s?[ap]m\\b)?|\\d{1,2}\\s?[ap]m\\b)', '(?<rel>\\btoday\\b)',
  `(?<wide>${DAYS.join('|')})`, `(?<wday>${DAYS.map((d) => d.slice(0, 3)).join('|')})\\b`,
  `(?<month>${LONG.filter((m) => m !== 'May').join('|')})`, `(?<mon>${LONG.map((m) => m.slice(0, 3)).join('|')})\\b`,
  '(?<year>\\d{4})', '(?<nth>\\d{1,2}(?:st|nd|rd|th))', '(?<day>\\d{1,2})',
].join('|'), 'gi');
const AGO = /^(in\s+)?\d+(\s*)(s|sec|m|min|minutes?|h|hours?|d|days?|w|weeks?)(\s+ago)?$/i;
const cache = new Map();
function pieces(text) {
  if (cache.has(text)) return cache.get(text);
  const out = [];
  let from = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > from) out.push(['', text.slice(from, m.index)]);
    out.push([Object.keys(m.groups).find((k) => m.groups[k] !== undefined), m[0]]);
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push(['', text.slice(from)]);
  cache.set(text, out);
  return out;
}
const halves = (text) => { const m = text.match(/^([\s\S]*?)\s+or\s+([\s\S]+)$/); return m && (AGO.test(m[1].trim()) || /\btoday\b/i.test(m[1])) ? [m[1], m[2]] : [text, null]; };
const near = (text) => AGO.test(halves(text)[0].trim()) || /\btoday\b/i.test(text);

function clock(sample, h, m, s) {
  const [, hh, mm, ss, gap, half] = sample.match(/^(\d{1,2})(?::(\d\d))?(?::(\d\d))?(\s?)([ap]m)?$/i);
  const hour = half ? (h % 12) || 12 : h, wide = half ? hh[0] === '0' : hh.length > 1;
  return `${wide ? two(hour) : hour}${mm || m ? `:${two(m)}` : ''}${ss ? `:${two(s)}` : ''}${half ? `${gap}${(h < 12 ? 'am' : 'pm')[half[0] === half[0].toUpperCase() ? 'toUpperCase' : 'toString']()}` : ''}`;
}
function slashed(sample, y, m, d) {
  const sep = sample.match(/[/.]/)[0], [a, b, c] = sample.split(/[/.]/), first = +a > 12 || (sep === '.' && +b <= 12), put = (x, n) => (x.length > 1 && (x[0] === '0' || +x > 9) ? two(n) : n);
  return [first ? put(a, d) : put(a, m), first ? put(b, m) : put(b, d), ...(c ? [c.length > 2 ? y : two(y % 100)] : [])].join(sep);
}
function dated(sample, raw, now) {
  const v = String(raw), has = /^\d{4}-\d\d/.test(v), [y, mo, d] = has ? v.slice(0, 10).split('-').map(Number) : [], t = v.match(/(?:^|T)(\d\d):(\d\d)(?::(\d\d))?/);
  const on = has && d ? dayOf(v) : null, off = on === null ? null : on - dayOf(now);
  const word = (s, w) => (s[0] === s[0].toUpperCase() ? w[0].toUpperCase() + w.slice(1) : w);
  const say = (text) => pieces(text).map(([k, s]) => {
    if (!k) return s;
    if (k === 'clock') return t ? clock(s, +t[1], +t[2], +t[3] || 0) : '';
    if (!has) return s;
    if (k === 'rel') return off === null ? '' : word(s, off === 0 ? 'today' : off === 1 ? 'tomorrow' : off === -1 ? 'yesterday' : say('2 Nov'));
    if (k === 'iso') return v.slice(0, 10);
    if (k === 'slash') return slashed(s, y, mo, d);
    if (k === 'year') return String(y);
    if (k === 'month') return LONG[mo - 1];
    if (k === 'mon') return LONG[mo - 1].slice(0, 3);
    if (k === 'wide' || k === 'wday') { const w = DAYS[((on % 7) + 11) % 7]; return k === 'wide' ? w : w.slice(0, 3); }
    if (k === 'nth') return ordinal(d);
    return s.length > 1 && s[0] === '0' ? two(d) : String(d);
  }).join('').replace(/\s{2,}/g, ' ').trim();
  const [first, later] = halves(sample), ago = first.trim().match(AGO);
  if (ago && has) {
    const whole = !v.includes('T'), gone = whole ? -off * 86400 : secsOf(now) - secsOf(v), n = Math.abs(gone), days = Math.round(n / 86400), worded = ago[1] || ago[4], full = ago[3].length > 3 || /^(?:days?)$/i.test(ago[3]);
    if (later && n > 7 * 86400) return say(later);
    if (whole && !gone) return worded ? 'today' : 'now';
    if (n < 45) return worded ? 'just now' : 'now';
    if (n > 56 * 86400) return say('2 Nov 2026');
    const [x, u] = n < 3570 ? [Math.round(n / 60) || 1, 'minute'] : n < 86400 ? [Math.round(n / 3600), 'hour'] : days < 14 ? [days, 'day'] : [Math.round(days / 7), 'week'];
    const unit = full ? ` ${u}${x === 1 ? '' : 's'}` : `${ago[2]}${ago[3].length > 1 ? { minute: 'min', hour: 'h', day: 'd', week: 'w' }[u] : u[0]}`;
    return !worded ? `${x}${unit}` : gone < 0 ? `in ${x}${unit}` : `${x}${unit} ago`;
  }
  if (later && off !== null && Math.abs(off) > 1) return say(later);
  return say(first);
}

const NUMBER = /([-+]?)((?:\d[\d,]*)?(?:\.\d+)?)(\s?[KMB]\b|(?:st|nd|rd|th)\b)?/;
function numbered(sample, n) {
  const marks = sample.match(/^([^\w\s])\1*([^\w\s])\2*$/u);
  if (marks && !/[\d.]/.test(sample)) { const all = [...sample].length, on = Math.max(0, Math.min(all, Math.round(n))); return marks[1].repeat(on) + marks[2].repeat(all - on); }
  const at = sample.search(/[-+]?(?:\d|\.\d)/);
  if (at < 0) return null;
  const [hit, near, digits, tail = ''] = sample.slice(at).match(NUMBER), lead = sample.slice(0, at).match(/^([-+]?)([\s\S]*)$/), sign = near || lead[1], before = lead[2], after = sample.slice(at + hit.length);
  const [whole, part = ''] = digits.split('.'), plain = whole.replace(/,/g, ''), places = part.length;
  const size = Math.abs(n), rounded = +size.toFixed(places), minus = n < 0 && rounded !== 0 ? '-' : sign === '+' && rounded !== 0 ? '+' : '';
  let text;
  if (/[KMB]/.test(tail)) text = new Intl.NumberFormat('en-US', { notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: places }).format(size);
  else if (/[a-z]/.test(tail)) text = ordinal(Math.round(size));
  else {
    text = new Intl.NumberFormat('en-US', { useGrouping: whole.includes(',') || plain.length < 4, minimumFractionDigits: places, maximumFractionDigits: places, minimumIntegerDigits: plain.length > 1 && plain[0] === '0' ? plain.length : 1 }).format(size);
    if (!whole) text = text.replace(/^0(?=\.)/, '');
  }
  return `${minus}${before}${text}${after}`;
}
function lasted(sample, secs) {
  if (/^\s*\+/.test(sample)) { const text = lasted(sample.replace('+', ''), Math.abs(secs)); return text === null ? null : `${secs < 0 ? '-' : secs > 0 ? '+' : ''}${text}`; }
  const bare = sample.trim().match(/^(\d+)(?:\.(\d+))?$/);
  if (bare) { const t = secs.toFixed((bare[2] || '').length); return /^0\d/.test(bare[1]) ? t.padStart(sample.trim().length, '0') : t; }
  const s = sample.trim(), one = s.match(/^(\d+(?:\.(\d+))?)(\s*)(s|sec|min|m|h|hours?|minutes?|days?)$/i);
  if (one) { const u = one[4][0].toLowerCase(), n = secs / (u === 's' ? 1 : u === 'h' ? 3600 : u === 'd' ? 86400 : 60), t = n.toFixed((one[2] || '').length); return `${t}${one[3]}${/^(?:hour|minute|day)/i.test(one[4]) ? `${one[4].replace(/s$/, '')}${+t === 1 ? '' : 's'}` : one[4]}`; }
  const c = s.match(/^(\d+)(?::(\d\d))?:(\d\d)(?:\.(\d+))?$/);
  if (c) { const p = (c[4] || '').length, t = +Math.abs(secs).toFixed(p), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60, end = p ? x.toFixed(p).padStart(p + 3, '0') : two(Math.floor(x)); return `${secs < 0 ? '-' : ''}${c[2] !== undefined || h ? `${c[2] !== undefined && c[1].length > 1 ? two(h) : h}:${two(m)}` : c[1].length > 1 ? two(m) : m}:${end}`; }
  const w = s.match(/^\d+(\s*)(h|hr|hours?)(\s*)\d+(\s*)(m|min|minutes?)$/i);
  if (w) { const t = Math.round(Math.abs(secs) / 60), h = Math.floor(t / 60), m = t % 60; return `${secs < 0 ? '-' : ''}${[h ? `${h}${w[1]}${w[2]}` : '', m || !h ? `${m}${w[4]}${w[5]}` : ''].filter(Boolean).join(w[3])}`; }
  return null;
}

const CLOCK = /^\s*\+?\d+(?::\d\d){1,2}(?:\.\d+)?\s*$/;
const COUNTED = new Set(['number', 'money', 'range', 'rating', 'percent']);
function sayAs(type, sample, raw, now, seconds = null) {
  if (type === 'toggle') { const [yes, no = ''] = sample.split('|').map((x) => x.trim()); return raw === null || raw === undefined || raw === false ? no : yes; }
  if (raw === null || raw === undefined || raw === '') return '';
  if (type === 'date' || type === 'datetime' || type === 'time' || type === 'month') return dated(sample, type === 'month' ? `${String(raw).slice(0, 7)}-01` : raw, now);
  if (type === 'duration') return seconds === null ? null : lasted(sample, seconds);
  if (COUNTED.has(type)) return isNaN(+raw) ? null : CLOCK.test(sample) ? lasted(sample, +raw) : numbered(sample, +raw);
  return null;
}
function badSample(type, sample) {
  if (type === 'toggle') return sample.includes('|') ? null : `says what yes and no read as: 'Open | Closed'`;
  if (type === 'date' || type === 'datetime' || type === 'month' || type === 'time') {
    const s = pieces(sample).find(([k]) => k === 'slash');
    if (s && s[1].includes('/')) { const [a, b] = s[1].split('/'); if (+a <= 12 && +b <= 12) return `may be a day and a month either way round: write a day over 12 ('31/12/2026' or '12/31/2026')`; }
    return pieces(sample).some(([k]) => k) || near(sample) ? null : `is no day or time: write one as it should look ('Fri 2 Nov', '14:05', '3 h ago')`;
  }
  if (type === 'duration') return lasted(sample, 60) === null ? `is no length of time: write one as it should look ('1 h 5 min', '0:42', '90 min')` : null;
  if (COUNTED.has(type)) return numbered(sample, 1) === null ? `holds no number: write one as it should look ('1,234.50', '$12', '45%', '2nd', '●●○')` : null;
  return 'is for numbers, days, times and yes/no';
}

return { sayAs, badSample, near };
})();

const __m_source = (() => {

const { parse: parseExpr, evaluate } = __m_expr;
const kept = new Map(); // path → { state, rows, columns, version }
const slug = (s) => String(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function parseRows(text, path = '') {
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

function keepSource(path, text) {
  if (text === null || text === undefined) { const was = kept.get(path); kept.set(path, { rows: null, version: (was?.version || 0) + 1, state: 'away' }); return kept.get(path); }
  let rows; try { rows = parseRows(text, path); } catch (e) { kept.set(path, { rows: null, version: 1, state: 'unread', says: e.message }); return kept.get(path); }
  const columns = Object.fromEntries(Object.keys(rows[0] || {}).map((n) => [n, typeOf(rows, n)]));
  const key = ['key', 'id'].find((k) => k in columns) || null;
  rows.forEach((r, i) => { Object.defineProperty(r, '__key', { value: String(key ? r[key] : `row-${i + 1}`).replace(/[^\w.-]+/g, '-') }); });
  kept.set(path, { state: 'ready', rows, columns, version: (kept.get(path)?.version || 0) + 1, answers: new Map() });
  return kept.get(path);
}
const sourceAt = (path) => kept.get(path) || null;

function said(n) {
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

function ask(from, fields, node, scope) {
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
function shown(from, fields, scope) {
  const src = kept.get(from.path);
  if (!src?.rows) return null;
  let rows = passing(src, from, scope, fields);
  if (from.by) { const [name, down] = from.by, num = src.columns[name] === 'number'; rows = [...rows].sort((a, b) => (num ? +a[name] - +b[name] : String(a[name]).localeCompare(String(b[name]))) * (down ? -1 : 1)); }
  return rows.slice(0, from.keep || 50).map((r) => ({ key: r.__key, values: r }));
}

return { parseRows, keepSource, said, ask, shown, sourceAt };
})();

const __m_core = (() => {

const { isElse, parse: parseExpr, evaluate, verdict, truthy, ExprError, isDate, those, nowIso } = __m_expr;
const { sayAs, badSample, near } = __m_as;
const { ask, said, sourceAt } = __m_source;
const { splitTop, parseDecl, parsePlace, readOrder, readAs, parseDo, stepsOf, whenOf, reasonsOf, sayOrder, formatDecl, VERBS, LINK, lineFor, parseLink, answersOn, forgetAgreed, unlinked, SEEN, readSpan, saySpan } = __m_decl;
const VERSION = '2';

const TYPES = {
  text: 'words', 'long-text': 'words', code: 'words',
  choice: 'scalar', toggle: 'scalar', person: 'scalar', date: 'scalar', datetime: 'scalar',
  time: 'scalar', month: 'scalar', number: 'scalar', money: 'scalar', range: 'scalar',
  rating: 'scalar', percent: 'scalar', url: 'scalar', email: 'scalar', tags: 'scalar', dates: 'scalar',
  color: 'scalar', ref: 'scalar', refs: 'scalar', place: 'scalar', reactions: 'scalar', anchor: 'scalar',
  string: 'scalar', duration: 'scalar',
  image: 'media', file: 'media', audio: 'media', video: 'media',
  records: 'records', these: 'worked', referrers: 'worked',
};
const isList = (f) => f?.type === 'records' || f?.type === 'these';
const LIST_TYPES = new Set(['tags', 'refs', 'dates']);
const NUMERIC = new Set(['number', 'money', 'range', 'rating', 'percent']);
const RICH_TAGS = new Set(['b', 'strong', 'i', 'em', 'a', 'code', 'br', 'u', 's', 'mark', 'sub', 'sup']);
const FIELD_NAME = /^[a-z][a-z0-9_-]*$/;
const NAME_ONLY = FIELD_NAME;

const SEL = {
  container: '[data-marble-records], dp-collection, [data-marble-field]',
  record: '[data-marble-record], dp-item, [data-marble-part]',
};
const containersIn = (el) => qsa(el, SEL.container).filter(isContainer);
const recordsIn = (el) => qsa(el, SEL.record).filter(isRecordEl);
const PART = 'data-marble-part';
const FIELD = 'data-marble-field';
const ID = 'data-marble-id';
const WHEN = 'data-marble-when';
const has = (el, name) => !!el && el.nodeType === 1 && el.hasAttribute(name);

let reading = null;
function remember(what, el, work) {
  if (!reading || !el) return work(el);
  const kept = reading[what];
  let v = kept.get(el);
  if (v === undefined) kept.set(el, v = work(el));
  return v;
}
function asOneReading(scope, fn) {
  if (reading) return fn();
  reading = { scope, list: new Map(), view: new Map(), item: new Map(), container: new Map(), holder: new Map(), patterns: null };
  try { return fn(); } finally { reading = null; }
}

const kindOf = (el) => { const t = el.getAttribute(PART) || ''; const i = t.indexOf('{'); return (i < 0 ? t : t.slice(0, i)).trim(); };
const declHere = (el) => ((el.getAttribute(PART) || '').includes('{') ? parseDecl(el.getAttribute(PART)) : null);
const SAID = new WeakMap();
const saidNear = (el) => { if (reading?.decls) return reading.decls; let top = el; while (top.parentNode) top = top.parentNode; return SAID.get(top) || SAID.get(el.ownerDocument) || null; };
const declOn = (el) => declHere(el) || (has(el, PART) && saidNear(el)?.get(kindOf(el))) || null;
const CONTROLS = new Set(['input', 'select', 'textarea']);
const isControlEl = (el) => CONTROLS.has(el.localName);
const isReaderEl = (el) => isControlEl(el) || el.localName === 'output';
const firstPart = (el) => kids(el).find((c) => has(c, PART)) || null;
const seedsIn = (el) => kids(el).filter((t) => t.localName === 'template').flatMap((t) => kids(t.content || t).filter((f) => has(f, PART)));
const seedIn = (el) => { for (const t of kids(el)) if (t.localName === 'template') { const f = kids(t.content || t)[0]; if (has(f, PART)) return f; } return null; };
const isListEl = (el) => remember('list', el, readsAsList);
const ROW = 'data-marble-of';
const EACH = 'data-marble-each';
const viewRow = (el) => { if (!has(el, FIELD) || isReaderEl(el)) return null; for (const t of kids(el)) if (t.localName === 'template' && !t.hasAttribute(EACH)) { const c = t.content || t, f = kids(c)[0]; return f && !has(f, PART) && !has(f, 'data-marble-record') && !c.querySelector(`[${PART}]`) ? f : null; } return null; };
const isViewEl = (el) => remember('view', el, (x) => !!viewRow(x));
function itemOf(row) {
  const id = row.getAttribute(ROW), was = row.__marbleItem;
  if (was && (was.getAttribute(ID) || id) === id && was.isConnected !== false) return was;
  const root = row.getRootNode?.() || row.ownerDocument;
  return root?.querySelector?.(`[${PART}][${ID}="${String(id).replace(/["\\]/g, (c) => '\\' + c)}"]`) || null;
}
const rowOf = (el) => { for (let n = el; n; n = n.parentElement) { if (n.nodeType !== 1) return null; if (n.hasAttribute(ROW)) return n; if (has(n, PART)) return null; } return null; };
function readsAsList(el) {
  if (!has(el, FIELD) || isReaderEl(el) || isViewEl(el)) return false;
  const place = parsePlace(el.getAttribute(FIELD));
  if (!place) return false;
  let near = true;
  for (let n = el.parentElement; n; n = n.parentElement) {
    if (!has(n, PART)) continue;
    const f = declOn(n)?.fields.get(place.name);
    if (f) return f.type === 'records' && (near || !!place.where || !!(firstPart(el) || seedIn(el)));
    near = false;
  }
  return !!(firstPart(el) || seedIn(el));
}
const isItemEl = (el) => remember('item', el, readsAsItem);
function readsAsItem(el) {
  if (!has(el, PART) || has(el, EACH)) return false;
  for (let n = el.parentElement; n; n = n.parentElement) { if (n.localName === 'template') return false; if (isListEl(n)) return true; if (has(n, PART)) return false; }
  return false;
}

const isContainer = (el) => el.nodeType === 1 && (el.hasAttribute('data-marble-records') || el.localName === 'dp-collection' || isListEl(el));
const isRecordEl = (el) => el.nodeType === 1 && (el.hasAttribute('data-marble-record') || el.localName === 'dp-item' || isItemEl(el));
const isPartEl = (el) => has(el, PART) && !isItemEl(el);
const isHolderEl = (el) => isRecordEl(el) || isPartEl(el);
const spellingOf = (el) => (el.localName === 'dp-collection' || el.localName === 'dp-item' ? 'dpml' : 'marble');

const attrFor = (coll, name) => (coll.spelling === 'dpml' ? name : `data-${name}`);
const wordSelector = (coll, name) => (coll.spelling === 'dpml' ? `[field="${name}"]` : `[data-marble-field="${name}"]`);
const fieldAttr = (coll) => (coll.spelling === 'dpml' ? 'field' : 'data-marble-field');

const kids = (el) => Array.from(el.children || []);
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
    n = n.hasAttribute(ROW) ? itemOf(n) : n.parentElement;
  }
  return null;
}
const ownerRecordEl = (el) => ancestor(el, isRecordEl);
const ownerContainer = (el) => remember('container', el, (x) => ancestor(x, isContainer));
const ownerHolderEl = (el) => remember('holder', el, (x) => ancestor(x, isHolderEl));
function partElOf(el) {
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (isPartEl(n)) return n;
  return null;
}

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
      if (!f) { act.sets.push({ ...s, field: s.field.replace(/^(?:parent\.)+/, ''), up: (s.field.match(/parent\./g) || []).length || true, ast: read(`"${s.field} = ${s.expr}" of "${name}"`, s.expr) }); continue; }
      if (!f) { issues.push({ level: 'error', code: 'act', msg: `${where}: the act "${name}" sets "${s.field}", which is not a field` }); continue; }
      if (f.calc || isList(f)) { issues.push({ level: 'error', code: 'act', msg: `${where}: the act "${name}" cannot set "${s.field}" (${f.calc ? 'it is worked out' : 'it is a list'})` }); continue; }
      act.sets.push({ ...s, ast: read(`"${s.field} = ${s.expr}" of "${name}"`, s.expr) });
    }
    acts.set(name, act);
  }
  return { declared: true, fields, title: null, type: null, key: false, unique: [], rules: normRules(decl.rules, issues, where), locks: normRules(decl.locks, issues, where), events: normEvents(decl.events, acts, issues, where), acts, log: null, raw: null, decl };
}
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
      (was.each ||= new Map([[[...was.only][0], sch0.get([...was.only][0]).get(name)]])).set(kind, f);
    }
    for (const [name, a] of sch.acts || []) if (!acts.has(name)) acts.set(name, { ...a, only: new Set([kind]) }); else { acts.get(name).only.add(kind); (acts.get(name).byKind ||= new Map([[[...acts.get(name).only][0], acts.get(name)]])).set(kind, a); }
    for (const r of sch.rules) rules.push({ ...r, only: new Set([kind]) });
    for (const r of sch.locks || []) locks.push({ ...r, only: new Set([kind]) });
    for (const r of sch.events || []) events.push({ ...r, only: new Set([kind]) });
  }
  return { declared: true, fields, title: null, type: null, key: false, unique: [], rules, locks, events, acts, log: null, raw: null, decl: null };
}
function normEvents(events, acts, issues, where) {
  return (events || []).map((e) => {
    if (!acts.has(e.act)) issues.push({ level: 'error', code: 'act', msg: `${where}: "on ${e.test}: ${e.act}" does "${e.act}", which is not an act here (do ${e.act}: …)` });
    try { return { ...e, ast: parseExpr(e.test) }; } catch (x) { issues.push({ level: 'error', code: 'when', msg: `${where}: the test of "on ${e.test}" does not read: ${x.message}` }); return null; }
  }).filter((e) => e && acts.has(e.act));
}
const isOf = (rec, x) => !x?.only || x.only.has(rec?.kind);
const fieldFor = (rec, f) => f?.each?.get(rec?.kind) || f;
const takesKind = (coll, kind) => (coll?.kinds ? coll.kinds.includes(kind) : !!coll && coll.kind === kind);
function setsNow(model, rec, act) {
  if (!act?.turns) return act?.sets || [];
  const i = act.turns.findIndex((ast) => !ast || holds(model, ast, rec));
  return act.sets.filter((s) => s.turn === i);
}
const actOf = (rec, name) => { const a = rec?.coll.schema.acts?.get(name); return a && isOf(rec, a) ? a.byKind?.get(rec.kind) || a : null; };
const declFor = (model, el) => (has(el, PART) ? declOn(el) || model.decls.get(kindOf(el)) || null : null);
const sameKind = (a, b) => a.source === b.source || canon(a) === canon(b);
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
  return { declared: false, fields, title: null, type: null, key: false, unique: [], rules: [], log: null, raw: null };
}

const CHOICEY = new Set(['choice', 'tags', 'toggle']);
function fieldOver(at, name, model, sc) {
  const parts = name.split('.');
  let c = at;
  while (parts[0] === 'parent' && parts.length > 1) { c = c?.up || null; parts.shift(); }
  if (parts.length > 1 && !fieldIn(c, parts[0])) { const k = ofKind(c, parts[0]); if (k) { c = k; parts.shift(); } }
  let f = fieldIn(c, parts.shift());
  while (f && parts.length) { const fields = isList(f) ? f.fields : f.of && model ? named(model, sc, f.of)?.schema.fields : null; f = fields?.get(parts.shift()) || null; }
  return f;
}
const itemsOf = (model, at, sc, name) => { const f = name.includes('.') ? fieldOver(at, name, model, sc) : fieldIn(at, name); return isList(f) ? f.fields : f?.of && model && (f.type === 'ref' || f.type === 'refs') ? named(model, sc, f.of)?.schema.fields || null : f?.of ? null : named(model, sc, name.split('.').pop())?.schema.fields || null; };
function readExpr(model, src, rec, el, coll, k) { return literalize({ k: 'cmp', op: '=', l: { k: 'name', v: k || '' }, r: parseExpr(src) }, coll?.schema.fields.has(k) ? { fields: new Map([[k, coll.schema.fields.get(k)]]), up: chainAt(model, rec, el) } : chainAt(model, rec, el), model, coll?.scope).r; }
function literalize(ast, at, model, sc = null) {
  if (!ast || typeof ast !== 'object') return ast;
  const fieldOf = (n) => (n.k === 'name' ? fieldIn(at, n.v) || (n.v.includes('.') ? fieldOver(at, n.v, model, sc) : null) : null);
  const wordOf = (n) => (n.k === 'name' || n.k === 'str' ? n.v : n.k === 'today' || n.k === 'now' || n.k === 'me' ? n.k : null);
  const optionOf = (f, n) => {
    if (!f || !CHOICEY.has(f.type) || wordOf(n) === null) return null;
    const hit = f.options.find((o) => o.value === wordOf(n)) || (n.k === 'str' ? f.options.find((o) => String(o.label).toLowerCase() === n.v.toLowerCase()) : null);
    return hit ? { k: 'str', v: hit.value } : null;
  };
  if (ast.k === 'cmp' && (ast.op === '=' || ast.op === '!=')) {
    const L = ast.l, R = ast.r, lf = fieldOf(L), rf = fieldOf(R);
    const yesNo = (f, n) => (f?.type === 'toggle' && (n.k === 'name' || n.k === 'str') && !fieldIn(at, n.v) && /^(yes|no|on|off)$/i.test(n.v) ? { k: 'bool', v: /^(yes|on)$/i.test(n.v) } : null);
    for (const [f, n] of [[lf, R], [rf, L]]) if (n.k === 'me' && (f?.type === 'ref' || f?.type === 'refs')) n.of = { of: f.of, scope: f.scope }; else if (n.k === 'me' && f?.options?.length) n.few = f.options;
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
      for (const m of ast.path.replace(/^(parent\.)+/, '').split('.').slice(1)) { const g = inner?.get(m), next = isList(g) ? g.fields : g?.type === 'refs' && model ? named(model, sc, g.of)?.schema.fields : null; if (!next) break; at = { fields: inner, up: at }; inner = next; }
    }
    if (ast.where) literalize(ast.where, { fields: inner, up: at, asked: true }, model, sc);
    return ast;
  }
  for (const key of ['l', 'r', 'e', 'where']) if (ast[key]) literalize(ast[key], at, model, sc);
  if (Array.isArray(ast.args)) for (const a of ast.args) literalize(a, at, model, sc);
  return ast;
}
function itsOwn(ast, fields) {
  let any = false;
  const walk = (n) => {
    if (!n || typeof n !== 'object') return n;
    if (Array.isArray(n)) return n.map(walk);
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
      for (const s of a.sets) if (s.list) {
        const one = (s.list.includes('.') ? fieldOver(at, s.list, model, sc) : fieldIn(at, s.list))?.type === 'ref', inner = { fields: itemsOf(model, at, sc, s.list), up: at, asked: !one };
        if (s.whereAst) literalize(s.whereAst, { ...inner, asked: true }, model, sc);
        if (s.ast) s.ast = literalize({ k: 'cmp', op: '=', l: { k: 'name', v: s.at }, r: s.ast }, inner, model, sc).r;
        if (s.ast && !one && inner.fields) { const own = itsOwn(s.ast, inner.fields); if (own) { s.own = s.ast; s.ast = own; } }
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

const PLAIN = { type: 'number' };
function typeOf(ast, at, deep = 0) {
  if (!ast || deep > 12) return PLAIN;
  const t = (n) => typeOf(n, at, deep + 1);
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
      if ((ast.fn === 'first' || ast.fn === 'last' || ast.fn === 'random') && (isList(f) || (!rest.length && !f))) { const of = f?.type === 'these' ? kindIn(f) : ast.path.replace(/^(parent\.)+/, '').split('.').pop(); return named(at.model, at.sc, of) ? { type: 'ref', of, scope: at.sc, options: [] } : PLAIN; }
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
function around(model, rec) {
  if (rec.parent) return rec.parent;
  const el = rec.coll.v2 && rec.coll.single && rec.el ? ownerHolderEl(rec.el) : null;
  return el ? recordAt(model, el) : null;
}
const collAround = (model, coll) => coll?.parentRec?.coll || (coll?.single && coll.records[0] ? around(model, coll.records[0])?.coll : null) || null;
function chainOf(model, coll) { return coll ? { fields: coll.schema.fields, coll, up: chainOf(model, collAround(model, coll)) } : null; }
function ofKind(chain, kind) { for (let c = chain; c; c = c.up) if (c.coll?.v2 && (c.coll.kinds?.includes(kind) || c.coll.kind === kind)) return c; return null; }
function fieldIn(chain, name) { for (let c = chain; c; c = c.up) if (c.fields?.has(name)) return c.fields.get(name); return null; }
const asSpan = (n) => { if (!n || typeof n !== 'object') return; if (n.k === 'bin' && n.op === '-') n.span = true; for (const x of [n.l, n.r, n.e, ...(n.args || [])]) asSpan(x); };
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
function formatWorked(v, shape, model = null) {
  if (shape?.as && !(shape.otherwise !== undefined && v === shape.otherwise)) { const told = asTold(shape, typeof v === 'number' ? Math.round(v * 1e9) / 1e9 : typeof v === 'boolean' ? (v ? '' : null) : v); if (told !== null) return told; }
  if (v === null || v === undefined || v === '' || (v === false && shape?.orElse)) return shape?.orElse ?? '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (shape?.otherwise !== undefined && v === shape.otherwise) return v;
  if (!shape || shape.type === 'toggle' || shape.type === 'string') return String(v);
  if (NUMERIC.has(shape.type) && typeof v !== 'number') return String(v);
  if (shape.type === 'duration') return typeof v === 'number' ? shape.short ? spoken(v) : saySpan(Math.round(v * 1000) / 1000, shape.places ?? null) : String(v);
  return display(shape, String(typeof v === 'number' ? Math.round(v * 1e9) / 1e9 : v), model);
}

function readModel(root, opts = {}) {
  return asOneReading(root.documentElement || root, () => { const m = readPage(root, opts); if (!opts.still) setClocks(m); return m; });
}
const stored = (rec, name) => (rec?.raws && name in rec.raws ? rec.raws[name] : rec?.values[name]);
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
    const end = f.runs.down ? (v <= (lo ?? -Infinity) ? was - lo : null) : (hi !== null && hi !== undefined && v >= readSpan(hi) ? readSpan(hi) - was : null);
    if (end !== null) rec.ended = [rec.ended, stampAt(at + Math.max(0, end) * 1000)].filter(Boolean).sort().at(-1);
    rec.values[f.name] = saySpan(v);
    rec.going = (rec.going || 0) + ((f.runs.down ? v > (lo ?? -Infinity) : hi === null || hi === undefined || v < readSpan(hi)) ? 1 : 0);
  }
  model.homes = undefined; model.worked = undefined;
}
const stampFor = (model, f, me, now) => (f.type === 'ref' || f.type === 'refs' ? (me ? meIn({ ...model, me }, f) : null) : f.type === 'string' ? me || null : defaultOf({ ...f, default: f.type === 'date' ? 'today' : 'now' }, me, now, model));
function besides(model, coll, rec, overrides, given, now, me, fresh = false, before = null) {
  const out = [], on = (ast, over) => { try { return holds(model, ast, rec, over); } catch { return false; } };
  for (const f0 of coll.schema.fields.values()) {
    if (!f0.runs && !f0.stamped) continue;
    if (!isOf(rec, f0)) continue;
    const f = fieldFor(rec, f0), ast = f.runsAst || f.stampAst;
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
function farStamps(model) {
  if (model.farStamps) return model.farStamps;
  const out = new Map();
  for (const c of allCollections(model)) if (c.v2) for (const f of c.schema.fields.values()) { const ast = f.runsAst || f.stampAst; if (ast && !f.stampOf && notOwn(ast, c)) { const k = farName(c); if (!out.has(k)) out.set(k, new Set()); out.get(k).add(f.name); } }
  return (model.farStamps = out);
}
const farName = (c) => `${c.single ? '' : c.field || c.name}|${c.kind || ''}`;
const DID = 'data-marble-did';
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
  const when = timed && r.ended, pinned = globalThis.__dpNow;
  let p; try { if (when) globalThis.__dpNow = when; p = planned(model, { do: 'act', record: r, act: e.act }, { ...ctx, idOf: id, itself: true, ...(when ? { now: when } : {}) }); } catch { return null; } finally { if (when) { if (pinned === undefined) delete globalThis.__dpNow; else globalThis.__dpNow = pinned; } }
  return p.refused || p.look ? null : { ops: p.ops.map(({ asks, mine, sum, ...op }) => (op.type === 'setAttr' ? { ...op, last: true } : op)), undo: p.undo };
}
const markDid = (r, e, on) => { const was = r.el.getAttribute(DID), now = didOf(r.el).filter((x) => x !== e.act).concat(on ? [e.act] : []).join(' ') || null, id = r.el.getAttribute('data-marble-id'); return was === now || !id ? null : { ops: [{ type: 'setAttr', id, name: DID, value: now, last: true }], undo: [{ type: 'setAttr', id, name: DID, value: was }] }; };
const join = (to, p) => { to.ops.push(...p.ops); to.undo.unshift(...p.undo); };
function happens(model, ops, ctx = {}) {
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
function due(model, ctx = {}) {
  const all = { ops: [], undo: [] };
  let still = null;
  for (const { r, e } of waiting(model)) {
    const did = didOf(r.el).includes(e.act), is = comes(model, r, e);
    if (did && !is) { const d = markDid(r, e, false); if (d) join(all, d); continue; }
    if (did || !is || !timed(model, e, r)) continue;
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
function unstarted(model) {
  const out = [];
  for (const c of allCollections(model)) if (c.v2) for (const f0 of c.schema.fields.values()) if (f0.runs) for (const r of c.records) { const f = fieldFor(r, f0), a = `${attrFor(c, f.name)}-since`; if (isOf(r, f0) && f.runsAst && !r.el.hasAttribute(a) && r.el.getAttribute('data-marble-id') && comes(model, r, { ast: f.runsAst })) out.push({ type: 'setAttr', id: r.el.getAttribute('data-marble-id'), name: a, value: nowStamp(), last: true }); }
  return out;
}
function besidesFar(model, ops, ctx = {}) {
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
  const topContainers = allContainers.filter((c) => !ownerRecordEl(c) && !(isListEl(c) && declFor(model, ownerHolderEl(c))));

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

  for (const r of recordsIn(scope)) {
    if (!ownerContainer(r)) issues.push({ level: 'error', code: 'loose-record', msg: 'a record sits outside any collection', el: r });
  }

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
  for (const el of qsa(scope, `[${WHEN}]`)) {
    const expr = el.getAttribute(WHEN).trim(), when = { el, expr, recEl: isHolderEl(el) ? el : ownerHolderEl(el), scope: scopeOf(model, el) };
    try { when.ast = parseExpr(expr); model.whens.push(when); } catch (e) { issues.push({ level: 'error', code: 'when', msg: `${WHEN}="${expr}" does not read: ${e.message}`, el }); }
  }

  for (const s of qsa(scope, KIND_DEF)) {
    const k = s.getAttribute('data-marble-defines') || '';
    if (!model.kinds.has(k)) model.kinds.set(k, []);
    model.kinds.get(k).push(s);
  }
  for (const el of qsa(scope, '[data-marble-kind]')) model.kindUses.push(el);
  model.heldKinds = new Set(qsa(scope, 'script[type="marble/kind-held"][data-marble-defines]').map((s) => s.getAttribute('data-marble-defines')));

  for (const [rec, f] of model.starts || []) { const [by, n] = f.startsBy.split('.'), g = rec.coll.schema.fields.get(by), to = g && named(model, g.scope || rec.coll.scope, g.of)?.records.find((x) => x.key === rec.values[by] || x.id === rec.values[by]); if (to && rec.values[by]) rec.values[f.name] = to.values[n] ?? null; }
  literalizeModel(model);
  typeModel(model);
  for (const coll of allCollections(model)) for (const f of coll.schema.fields.values()) {
    if (f.type === 'ref' || f.type === 'refs' || f.type === 'referrers') { const t = f.of ? named(model, coll.scope, f.of) : null; if (t) t.pointedAt = true; }
  }
  return model;
}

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
function theseNow(model, rec, f) {
  const s = scopeFor(model, rec);
  return (s.calcs?.[f.name]?.(s)?.collection.items || []).map((x) => x.__rec).filter(Boolean);
}
function theseIn(model, rec, f) {
  const first = f.these.name.split('.')[0], from = rec.coll.schema.fields.get(first) === f ? around(model, rec) : rec;
  const base = from ? listOver(model, from, f.these.name) : named(model, rec.coll.scope, f.these.name);
  return base?.records ? { ...base, name: f.name, records: theseNow(model, rec, f), containers: [], where: [], order: [], some: base } : null;
}
const kindIn = (f) => (f.these ? f.these.name.split('.').pop() : f.list);

const KIND_DEF = 'script[type="marble/kind"][data-marble-defines]';

function scopeOf(model, x) {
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
function named(model, from, name) {
  if (!name) return null;
  const n = String(name).replace(/^#/, '');
  if (n.includes('/')) return allCollections(model).find((c) => c.path === n) || null;
  for (let s = scopeOf(model, from); s; s = s.parent) {
    if (s.collections.has(n)) return s.collections.get(n);
    if (s.byKind?.has(n)) return everyList(model, n, s.byKind.get(n)[0]);
  }
  return gathered(model, n);
}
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
      const at = f || !place || place.where ? rec : holding(model, el, place.name), g = f || at?.coll.schema.fields.get(place?.name);
      if (g && !place.where && !isList(g)) model.binds.push({ el, rec: at, f: g });
      else model.lost.push({ el, text, rec, control: true });
      continue;
    }
    if (!place || (/^(?:now|today)$/.test(place.name) && !f && !place.where && !fieldIn(rec ? chainAt(model, rec, el) : null, place.name))) { work(text); continue; }
    if (f ? isList(f) : named(model, el, place.name)) { work(`count(${text})`); continue; }
    if (!f && !place.where && rec && fieldIn(chainAt(model, rec, el), place.name)) { work(text); continue; }
    if (!f || place.where) { model.lost.push({ el, text, rec }); continue; }
    if (rec.words[f.name] === el && !way.as && way.orElse === null) continue; // where the words are kept
    model.shows.push({ el, rec, f: told(f, way), way });
  }
}

const told = (f, way) => (way.as ? { ...f, as: way.as, orElse: way.orElse } : way.orElse !== null && way.orElse !== undefined ? { ...f, orElse: way.orElse } : f);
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
function parseEach(text) {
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
    const at = holding(model, el, e.list), f = at?.coll.schema.fields.get(e.list);
    if (f && SETS.has(f.type) && f.type !== 'refs' || (f?.type === 'refs' && e.name !== e.list && !named(model, f.scope, f.of)?.schema.fields.has(e.name))) { v.set = { rec: at, f }; model.eaches.push(v); return undefined; }
    if (!readWhole(model, v, el, rec, { name: e.list, where: e.where }, text, issues)) return say(`names "${e.list}", and there is no such list here`);
    v.by = groupField(v.coll, e.name);
    if (!v.by) return say(`asks for each ${e.name}, and ${v.coll.kind || 'an item'} has no "${e.name}"`);
  }
  model.eaches.push(v);
  return undefined;
}
function readWhole(model, into, el, rec, place, text, issues) {
  const was = model.views;
  model.views = []; readView(model, el, rec, place, text, issues);
  const got = model.views[0]; model.views = was;
  if (!got?.coll) return false;
  Object.assign(into, { ...got, text: into.text, order: into.order });
  return true;
}
const groupField = (coll, name) => { const fs = coll.schema.fields, f = fs.get(name); if (f && !isList(f)) return f; const many = fs.get(`${name}s`); return many && SETS.has(many.type) ? many : null; };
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
const asSpec = (f) => ({ ...(f.type === 'choice' || f.type === 'tags' && f.options.length ? { type: 'choice', options: f.options } : f.type === 'refs' || f.type === 'ref' ? { type: 'ref', of: f.of } : { type: f.type === 'tags' ? 'string' : f.type === 'dates' ? 'date' : TYPES[f.type] === 'words' ? 'string' : f.type }), ...(f.currency ? { currency: f.currency } : {}), ...(f.places !== null && f.places !== undefined ? { places: f.places } : {}), ...(f.short ? { short: true } : {}), ...(f.as ? { as: f.as, ...(f.orElse ? { orElse: f.orElse } : {}) } : {}), locked: true });
const KEPT = new Set(['duration', 'percent', 'money', 'color', 'date', 'time', 'datetime', 'month', 'ref']);
function rowDecl(model, v, spec) {
  const fields = new Map([[v.each.name, spec]]);
  const row = v.row || viewRow(v.el);
  const own = lets(row), at = own.length ? eachChain(model, v.each, v.by || v.set?.f, v.coll, chainAt(model, v.rec, v.el)) : null;
  for (const [name, calc] of own) if (!fields.has(name)) {
    let t = null; try { const ast = parseExpr(calc); t = typeOf(ast, { ...at, model, sc: v.coll?.scope || null, seen: new Set() }); at.fields.set(name, { name, ast }); } catch { /* the check says so */ }
    fields.set(name, { ...(t && KEPT.has(t.type) ? { ...asSpec(t), locked: undefined } : { type: 'number' }), calc });
  }
  if (v.by) {
    const name = v.each.list.split('.').pop(), mine = SETS.has(v.by.type) ? `has(${v.by.name}, parent.${v.each.name})` : `${v.by.name} = parent.${v.each.name}`;
    if (name !== v.each.name) fields.set(name, { type: 'these', these: { name: v.each.list, where: v.each.where ? `(${v.each.where}) and ${mine}` : mine } });
  }
  return formatDecl({ kind: `each-${v.each.name}`, fields });
}
const LET = 'data-marble-let';
const lets = (row) => splitTop(row?.getAttribute(LET) || '', ';').map((x) => { const i = x.indexOf(':'); return i > 0 ? [x.slice(0, i).trim(), x.slice(i + 1).trim()] : null; }).filter(Boolean);
const rawValue = (model, r, f) => { if (!f.ast) return r.values[f.name] ?? null; try { const w = calc(model, f.ast, r); return w === null || w === undefined || w === false || w === '' ? null : w === true ? '' : typeof w === 'number' ? String(Math.round(w * 1e9) / 1e9) : String(w); } catch { return null; } };
const MOST_ROWS = 800;
function eachNow(model, v) {
  if (v.ends) {
    const s = scopeFor(model, v.rec, null, v.el), [a, b, c] = v.ends.map((x) => { try { return x ? evaluate(x, s) : null; } catch { return null; } });
    const day = (x) => x && typeof x === 'object' && 'day' in x, mins = (x) => (typeof x === 'string' && /^\d\d:\d\d$/.test(x) ? +x.slice(0, 2) * 60 + +x.slice(3) : null), out = [];
    const walk = (from, to, by, say) => { if (by > 0) for (let n = from; n <= to + 1e-9 && out.length < MOST_ROWS; n = Math.round((n + by) * 1e9) / 1e9) out.push(say(n)); };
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
function headsNow(model, v) {
  const rows = v.kept ? null : kids(v.el).filter((c) => c.hasAttribute(ROW));
  const all = v.kept ? v.coll.records.filter((r) => ownerContainer(r.el) === v.el).map((r) => ({ el: r.el, r })) : rows.map((el) => ({ el, r: recordOf(model, el) })).filter((x) => x.r), out = v.kept ? leftOut(model) : new Set(), at = [];
  let was;
  for (const { el, r } of all) { if (out.has(el)) continue; const k = rawValue(model, r, v.by); if (at.length && k === was) continue; was = k; at.push({ value: k, before: el }); }
  return { at, decl: rowDecl(model, v, asSpec(v.by)) };
}
const POINTS = 'data-marble-points';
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
function pointsOf(model, v) {
  const on = [], shown = seenIn(model, v), all_ = exprCollection(v.coll, model), line = shown.map((r) => all_.byRec.get(r));
  for (const [i, r] of shown.entries()) {
    const s = scopeFrom(model, r, v.rec, v.el);
    if (s.rec && line[i]) s.rec = { ...s.rec, near: (which) => ({ ...all_, items: which === 'before' ? line.slice(0, i) : line.slice(i + 1) }) };
    const xy = v.at.map((a) => { try { const n = evaluate(a, s); return n === null || n === undefined || n === '' || isNaN(+n) ? null : Math.round(+n * 100) / 100; } catch { return null; } });
    if (xy[0] !== null && xy[1] !== null) on.push(xy);
  }
  const ends = v.at.length > 2 && on.length ? [[on[on.length - 1][0], on[on.length - 1][2]], [on[0][0], on[0][2]]] : [], all = [...on, ...ends];
  return v.el.localName === 'path' ? all.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('') + (ends.length ? 'Z' : '') : all.map(([x, y]) => `${x},${y}`).join(' ');
}
const hasField = (r, name) => { const f = r.coll.schema.fields.get(name); return !!f && isOf(r, f); };
function holding(model, el, name, has = (r) => hasField(r, name)) {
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
function makeList(model, coll, containers, fieldSpec, schemaEls, issues, sc) {
  coll.v2 = true;
  const els = [];
  for (const c of containers) {
    for (const r of recordsIn(c)) if (ownerContainer(r) === c) els.push(r);
    if (!coll.seed) coll.seed = seedIn(c);
  }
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
  coll.order = containers.map((c) => { const p = parsePlace(c.getAttribute(FIELD)), by = p.order || fieldSpec?.order || [], keep = p.keep || fieldSpec?.keep || null; return by.length || keep ? { by, keep } : null; });
  for (const el of els) coll.records.push(readRecord(model, coll, el, schemaEls, issues));
  return coll;
}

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
      if (kind === 'words') rec.values[f.name] = w ? (f.type === 'long-text' ? richOf(w) : w.textContent) : coll.v2 ? el.getAttribute(attrFor(coll, f.name)) : null;
      else rec.values[f.name] = w ? (w.getAttribute('src') || w.getAttribute('href') || null) : null;
    }
  }
  for (const g of coll.schema.fields.values()) { const f = isOf(rec, g) ? fieldFor(rec, g) : null; if (f?.startsBy && rec.values[f.name] === null) { if (f.startsBy.includes('.')) (model.starts ||= []).push([rec, f]); else rec.values[f.name] = rec.values[f.startsBy] ?? null; } }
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

const ownerOf = (c) => { if (!isListEl(c)) return ownerRecordEl(c); const near = ownerHolderEl(c), name = listName(c); for (let n = near; n; n = ownerHolderEl(n)) if (declOn(n)?.fields.get(name)?.type === 'records') return n; return near; };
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

function allCollections(model) {
  const out = [];
  const visit = (coll) => { out.push(coll); for (const r of coll.records) for (const s of Object.values(r.sub)) visit(s); };
  for (const c of model.list) visit(c);
  return out;
}
function allRecords(model) { return allCollections(model).flatMap((c) => c.records); }

function recordOf(model, el) {
  const r = isHolderEl(el) ? el : ownerHolderEl(el);
  if (!r) return null;
  return recordAt(model, r);
}
function recordAt(model, el) {
  if (!model.byEl) { model.byEl = new Map(); for (const r of allRecords(model)) model.byEl.set(r.el, r); }
  return model.byEl.get(el) || null;
}
function collectionOf(model, el) {
  const c = isContainer(el) ? el : ownerContainer(el);
  if (!c) return null;
  return allCollections(model).find((x) => x.containers.includes(c)) || null;
}
function findRecord(model, collName, which) {
  const coll = resolveCollection(model, collName);
  if (!coll) return null;
  return coll.records.find((r) => r.key === which || r.id === which) || null;
}

const pad = (n) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function checkValue(f, raw) {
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

function normalize(f, input) {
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

const formats = new Map();
function numberFormat(options) {
  const key = JSON.stringify(options);
  let f = formats.get(key);
  if (!f) { f = new Intl.NumberFormat('en-US', options); formats.set(key, f); }
  return f;
}

const written = (f, n) => (f.short && Math.abs(n) >= 1000 ? { notation: 'compact', maximumFractionDigits: f.places ?? 1, minimumFractionDigits: 0 } : f.places !== null && f.places !== undefined ? { minimumFractionDigits: f.places, maximumFractionDigits: f.places } : null);
const signed = (f) => (f.signed ? { signDisplay: 'exceptZero' } : {});
const spoken = (n) => { const t = Math.round(Math.abs(n) / 60), h = Math.floor(t / 60), m = t % 60; return `${n < 0 ? '-' : ''}${Math.abs(n) < 60 && n ? `${Math.round(Math.abs(n))} s` : [h ? `${h} h` : '', m || !h ? `${m} min` : ''].filter(Boolean).join(' ')}`; };
function asTold(f, raw) {
  if (!f?.as) return null;
  const empty = raw === null || raw === undefined || raw === '' || (f.orElse !== null && NUMERIC.has(f.type) && +raw === 0);
  if (f.type !== 'toggle' && empty && f.orElse !== null && f.orElse !== undefined) return f.orElse;
  return sayAs(f.type, f.as, raw, nowIso(), f.type === 'duration' && !empty ? readSpan(raw) : null);
}
const tellsTime = (f) => !!f?.as && (f.type === 'date' || f.type === 'datetime') && near(f.as);
function display(f, raw, model = null) {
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

function titleField(coll) {
  const fs = coll.schema.fields;
  if (coll.schema.title && fs.has(coll.schema.title)) return coll.schema.title;
  if (fs.has('name') && TYPES[fs.get('name').type] === 'words') return 'name';
  if (fs.has('title')) return 'title';
  if (fs.has('name')) return 'name';
  for (const f of fs.values()) if (TYPES[f.type] === 'words') return f.name;
  return null;
}
const titleOf = (rec) => { const t = titleField(rec.coll); return t ? plainText(rec.coll.schema.fields.get(t), rec.values[t]) : rec.key || rec.id || ''; };
const plainText = (f, v) => (f?.type === 'rich' ? String(v ?? '').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&') : String(v ?? '')).trim();

function fieldsArray(coll) {
  return [...coll.schema.fields.values()].map((f) => ({ name: f.name, type: f.type, a: { calc: f.calc, of: f.of ? '#' + f.of : null }, ...(f.options.length ? { options: f.options } : {}) }));
}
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
  for (const f of coll.schema.fields.values()) if (f.byKind) calcs[f.name] = (s) => { const ast = f.byKind.get(s.rec.kind); if (ast) return evaluate(ast, s); const v = s.rec.a?.[f.name]; return v === undefined ? null : NUMERIC.has(f.type) ? +v : v; }; else if (f.ast && f.only) calcs[f.name] = (s) => (s.rec.kind && !f.only.has(s.rec.kind) ? null : evaluate(f.ast, s)); else if (f.ast) calcs[f.name] = (s) => evaluate(f.ast, s);
  for (const f of coll.schema.fields.values()) if (f.type === 'these') calcs[f.name] = (s) => {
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
  const own = ownOrder(coll);
  if (own && kept.length > 1) { const by = new Map(kept.map((x) => [x.__rec, x])); kept = inOrder(model, coll, [...by.keys()], own).map((r) => by.get(r)); }
  const out = { fields, calcs, items: kept, byRec: new Map(kept.map((x) => [x.__rec, x])) };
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
    if (f?.from) sub[n] = { ...sub[n], ask: (node, scope) => { const v = ask(f.from, c.schema.fields, node, scope); (model.asked ||= []).push({ rec: r, node, v }); if (v !== undefined) return v; return answersOn(r.el)[said(node)]; } };
  }
  return { __rec: r, id: r.id, key: r.key, kind: r.kind, isa: r.coll.v2 ? r.kind || r.coll.kind || null : null, a, t, sub, types, refOf };
}
function linesOf(model, coll, ec) {
  const by = new Map(), at = new Map();
  for (const x of ec.items) { const c = ownerContainer(x.__rec.el) || null; if (!by.has(c)) by.set(c, []); by.get(c).push(x); }
  for (const [c, xs] of by) {
    const own = ownOrder(coll), o = own ? { by: own } : c && coll.order?.[coll.containers.indexOf(c)];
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

function scopeFor(model, rec = null, overrides = null, from = null) {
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
  const asker = row && recordOf(model, row.parentElement);
  if (asker) { let end = at; while (end.parent) end = end.parent; end.parent = scopeFor(model, asker, overrides, row.parentElement); }
  const said = row && !has(row, EACH) && !String(rec.kind || '').startsWith('each-') ? letsOf(row) : null;
  return said ? { ...at, calcs: { ...at.calcs, ...Object.fromEntries(said.map(([n, ast]) => [n, asSaid(ast, () => evaluate(ast, { ...at, calcs: { ...at.calcs, ...Object.fromEntries(said.filter(([m]) => m !== n).map(([m, a]) => [m, asSaid(a, (s) => evaluate(a, s))])) } }))])) } } : at;
}
const asSaid = (ast, fn) => Object.assign(fn, { said: ast });
const letAsts = new WeakMap();
function letsOf(row) {
  const text = row.getAttribute(LET); if (!text) return null;
  let a = letAsts.get(row);
  if (!a || a.text !== text) letAsts.set(row, a = { text, all: lets(row).map(([n, calc]) => { try { return [n, parseExpr(calc)]; } catch { return null; } }).filter(Boolean) });
  return a.all.length ? a.all : null;
}
function askedBy(own, from) { const join = (s) => (s ? { ...s, parent: join(s.parent) } : own.parent); return { ...own, parent: join(from) }; }
function scopeFrom(model, rec, asker, el) {
  return asker ? askedBy(scopeFor(model, rec), scopeFor(model, asker, null, el)) : scopeFor(model, rec);
}

const RANK = { toggle: (v) => (v === null || v === false ? 0 : 1) };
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
const placedList = (model, el) => { const c = model.views.find((v) => v.el === el && !v.ref)?.coll || (isContainer(el) ? collectionOf(model, el) : null), k = c && el.getAttribute('data-marble-place').match(/^\s*([a-z][\w-]*)=/)?.[1]; return k && c.schema.fields.has(k) ? c : null; };
function inOrder(model, coll, recs, by, asker = null, el = null) {
  if (!by?.length || recs.length < 2) return recs;
  const way = by.map(([, down, when]) => { if (!when) return down; const n = when.replace(/^not /, ''), at = el ? holding(model, el, n) : null; let on = at ? at.values[n] !== null && at.values[n] !== undefined : false; const f = at?.coll.schema.fields.get(n); if (f?.ast) try { on = truthy(calc(model, f.ast, at)); } catch { on = false; } return (/^not /.test(when) ? !on : on) ? down : !down; });
  const keyed = recs.map((r, i) => ({ r, i, k: by.map(([key]) => sortKey(model, coll, r, key, asker, el)) }));
  keyed.sort((a, b) => { for (let j = 0; j < by.length; j++) { const x = a.k[j], y = b.k[j]; if (x === y) continue; if (x === null) return 1; if (y === null) return -1; const c = byKey(x, y); if (c) return way[j] ? -c : c; } return a.i - b.i; });
  return keyed.map((x) => x.r);
}
function seenIn(model, view, among = view.coll?.records) {
  const { coll, ref, rec, el, where, order } = view;
  if (!coll) return [];
  let recs = view.these ? theseNow(model, view.these.rec, view.these.f) : among;
  if (ref) { const keys = String(rawValue(model, ref.rec, ref.f) ?? '').split(/\s+/).filter(Boolean); recs = keys.map((k) => coll.records.find((r) => r.key === k || r.id === k)).filter(Boolean); }
  if (where) recs = recs.filter((r) => { try { return truthy(evaluate(where.ast, scopeFrom(model, r, rec, el))); } catch { return false; } });
  recs = inOrder(model, coll, recs, order.by, rec, el);
  return order.keep ? recs.slice(0, order.keep) : recs;
}
const ordered = (coll, rec) => { const i = coll.containers?.indexOf(ownerContainer(rec.el)); return (i >= 0 && coll.order?.[i]?.by.length && coll.order[i]) || null; };
const sayKept = (coll, o) => `This list is kept in order of ${o.by.map(([k, down]) => `${(coll.schema.fields.get(k)?.label || k).toLowerCase()}${down ? ', most first' : ''}`).join(', then ')}`;

function shownNow(model, w, rec = w.recEl ? recordOf(model, w.recEl) : null) { try { return truthy(evaluate(w.ast, scopeFor(model, rec, null, w.el))); } catch { return true; } }
function asksAround(model, coll, ast) {
  if (!coll.v2) return false;
  const mine = coll.schema.fields, up = chainOf(model, coll)?.up || null;
  const word = (n) => [...mine.values()].some((f) => f.options?.some((o) => o.value === n));
  const out = (path) => { const p = path.split('.'); const told = p[0] === 'parent'; while (p[0] === 'parent') p.shift(); return p[0] !== 'key' && (told || !mine.has(p[0])) && !!fieldIn(up, p[0]) && (told || !word(p[0])); };
  const been = new Set(), through = (path) => { const f = mine.get(path.split('.')[0]); return !!f?.ast && !been.has(f) && !!been.add(f) && walk(f.ast); };
  const walk = (n) => !!n && typeof n === 'object' && (n.k === 'name' ? out(n.v) || through(n.v) : n.k === 'agg' ? false : [n.l, n.r, n.e, ...(n.args || [])].some(walk));
  return walk(ast);
}
function leftOut(model) {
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
function calc(model, expr, rec = null, overrides = null, from = null) {
  const ast = typeof expr === 'string' ? parseExpr(expr) : expr;
  const v = evaluate(ast, scopeFor(model, rec, overrides, from));
  return v && typeof v === 'object' && 'iso' in v ? v.iso : v && typeof v === 'object' && 'collection' in v ? (v.collection.items || []).length : v;
}
const holds = (model, ast, rec, overrides) => truthy(evaluate(ast, scopeFor(model, rec, overrides)));
const broken = (model, coll, ast, rec) => (coll.schema.decl ? verdict(ast, scopeFor(model, rec)) === false : !holds(model, ast, rec));
const breaks = (model, ast, rec, overrides) => { const was = verdict(ast, scopeFor(model, rec)), is = verdict(ast, scopeFor(model, rec, overrides)); return was !== false && (is === false || (is === null && was === true)); };

function validate(rootOrModel, opts = {}) {
  const model = rootOrModel.collections ? rootOrModel : readModel(rootOrModel, opts);
  const out = { errors: [], warnings: [] };
  const say = (level, code, msg, el = null) => el?.closest?.('[data-marble-transient]') || out[level === 'error' ? 'errors' : 'warnings'].push({ code, msg, id: el?.getAttribute?.('data-marble-id') || null });
  for (const i of model.issues) say(i.level, i.code, i.msg, i.el);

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
      if (coll.records.some((r) => ownerContainer(r.el) === c) || ![...c.children].some((x) => x.localName === 'template' && x.content?.querySelector?.(`[${PART}]`) || x.localName === 'template' && x.querySelector?.(`[${PART}]`))) return;
      const n = coll.records.filter((r) => holds(model, w.ast, r)).length;
      if (n) say('warning', 'shows-nothing', `${where}: the list of those where ${w.src} is empty, and ${n} of them ${n === 1 ? 'is' : 'are'} in another list. To show them here too, leave data-marble-part out of its <template>`, c);
    });
  }
  checkPlaces(model, say);
  checkNames(model, say);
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
  const lost = new Set([...model.decls.values()].flatMap((d) => [...(d.lost || d.decl?.lost || [])]));
  if (lost.size) out.errors = out.errors.filter((e) => !(/^(?:undeclared|names-nothing|act|do)$/.test(e.code) && [...e.msg.matchAll(/"(?:data-)?([a-z][\w-]*)|\bdata-([a-z][\w-]*) (?:is|on)\b|"[a-z][\w-]*\.([a-z][\w-]*)"/g)].some((m) => m.slice(1).some((n) => n && lost.has(n)))));
  return out;
}

const TAKES_VALUE = new Set(['round', 'floor', 'ceil', 'abs', 'min', 'max', 'days', 'len', 'upper', 'lower', 'initials', 'month', 'minutes', 'streak']);
const seriesSpec = (e) => ({ type: ['today', 'now'].includes(e.from.k) || (e.from.k === 'fn' && /^(?:week|month|add)-/.test(e.from.fn)) ? 'date' : 'string' });
function strayName(ast, at, model, sc) {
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
    for (const a of coll.schema.acts?.values() || []) {
      const mine = a.sets.find((x) => x.field && !x.list && /^(?:yes|true)$/.test(String(x.expr ?? '').trim()) && /^(?:mine|liked|loved|voted|upvoted|joined|going|followed|following|subscribed|recommended|my-.*|i-.*)$/.test(x.field) && new RegExp(`\\bnot ${x.field}\\b`).test(a.when || '')), n = mine && a.sets.find((x) => x.field && !x.list && String(x.expr ?? '').trim() === `${x.field} + 1`);
      if (n) say('warning', 'one-answer', `${where}: "${mine.field}" is one answer for everybody who opens this, so of two people who press "${a.name}" only the first is counted. For one each: ${mine.field}-by: tags, a button toggle ${mine.field}-by=me, count(${mine.field}-by), and ${mine.field}: calc(has(${mine.field}-by, me))`, coll.records[0]?.el);
    }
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

const HOLDS = ['fixed', 'firm', 'yield'];
const FORMS = ['full', 'compact', 'line'];
const SELECTS = ['whole', 'along x', 'along y', 'box', 'cells', 'none'];
const WORDS_FIT = ['tight', 'fill'], UNSAID_FIT = 'each';
const readFit = (text) => String(text || '').split(/[\s·,]+/).filter((w) => w && w !== UNSAID_FIT && !WORDS_FIT.includes(w)).reduce((out, w) => { if (/^\d/.test(w) && out.length) out[out.length - 1].width = w; else out.push({ form: w, width: null }); return out; }, []);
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
      if (g.list?.includes('.')) {
        const l = rec ? itemsOf(model, chainAt(model, rec, el), rec.coll.scope, g.list) : null;
        if (!l) bad(`there is no list "${g.list}" here`); else for (const k of Object.keys(g.values)) if (!l.has(k)) bad(`"${k}" is not a field of the items of "${g.list}"`);
        continue;
      }
      const coll = g.list ? listFor(model, el, g.list) : rec?.coll;
      if (!g.list && rec?.coll.single) { bad('it needs the list to add to (add tasks)'); continue; }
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
    if (!rec && (!has(el, PART) || /^\s*(?:with|from)\s/.test(el.getAttribute(LINK)))) say('error', 'link', 'a link is written on a part, whose values it speaks for', el);
  }
  for (const el of qsa(model.root, '[data-marble-select]')) if (!SELECTS.includes(el.getAttribute('data-marble-select'))) say('error', 'select', `data-marble-select="${el.getAttribute('data-marble-select')}" should be ${SELECTS.join(', ')}`, el);
  for (const el of qsa(model.root, '[data-marble-fit]')) {
    const forms = readFit(el.getAttribute('data-marble-fit'));
    const bad = forms.find((f) => !FORMS.includes(f.form)) || (forms.some((f, i) => i && FORMS.indexOf(f.form) <= FORMS.indexOf(forms[i - 1].form)) ? forms[0] : null);
    if ((!forms.length && !/\b(?:each|tight|fill)\b/.test(el.getAttribute('data-marble-fit'))) || bad) say('error', 'fit', `data-marble-fit="${el.getAttribute('data-marble-fit')}" lists the forms this can take, widest first (full compact line), or how words take their room (tight, fill). A part fits the room it is in with nothing said`, el);
  }
}
function asksTime(model) {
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
function asOne(model, all, ctx) {
  const done = [], outer = ctx.later;
  ctx = { ...ctx, gone: ctx.gone || new Set(), later: outer || all.length > 1 };
  const just = new Map();
  for (let one of all) {
    if (one.values && Object.values(one.values).includes(JUST)) one = { ...one, values: Object.fromEntries(Object.entries(one.values).map(([k, v]) => [k, v === JUST ? just.get((one.collection || one.record?.coll)?.schema.fields.get(k)?.of) ?? just.get('') ?? null : v])) };
    const p = planned(model, one, ctx); if (p.added) { const key = p.added.key || p.added.id; just.set('', key); if (one.collection?.kind) just.set(one.collection.kind, key); } if (p.refused && one.each && /is here already$|already has this/.test(p.says)) continue; if (p.refused) return p; if (!p.unchanged) done.push(p); }
  if (!done.length) return { ops: [], undo: [], refused: false, unchanged: true };
  const no = ctx.later && !outer ? breaksTogether(model, done.flatMap((p) => p.ops)) : null;
  if (no) return refused(no);
  return { ...done[0], ops: done.flatMap((p) => p.ops), undo: done.slice().reverse().flatMap((p) => p.undo), look: done.every((p) => p.look), what: done.map((p) => p.what).join('; '), changes: Object.assign({}, ...done.map((p) => p.changes)), lists: done.flatMap((p) => p.lists || []) };
}
function listBy(model, rec, path) {
  const [first, ...rest] = path.split('.');
  let at = listOver(model, rec, first), l = at?.records ? [at] : [];
  for (const n of rest) l = l.flatMap((c) => c.records).map((r) => r.sub?.[n] || pointedList(model, r, n)).filter((c) => c?.records);
  if (!l.length || !at) return null;
  return l.length === 1 ? l[0] : { ...l[0], records: l.flatMap((c) => c.records), containers: l.flatMap((c) => c.containers), where: l.flatMap((c) => c.where || []), order: l.flatMap((c) => c.order || c.containers.map(() => null)), parentRec: null, each: l };
}
function listsInto(model, from, path, el = null) {
  const at = (n) => (el ? listFor(model, el, n) : listOver(model, from, n)), i = path.lastIndexOf('.');
  if (i < 0) { const to = at(path); return to ? [{ to, of: null }] : null; }
  const holders = at(path.slice(0, i)), last = path.slice(i + 1);
  return holders?.records ? holders.records.map((r) => ({ to: r.sub?.[last], of: r })).filter((x) => x.to) : null;
}
function nowhere(model, from, path, el = null) {
  const first = path.includes('.') ? path.split('.')[0] : null, rec = first && (el ? holding(model, el, first) : (() => { for (let r = from; r; r = around(model, r)) if (r.coll.schema.fields.has(first)) return r; return null; })()), f = rec?.coll.schema.fields.get(first);
  return f?.type === 'ref' && !listsInto(model, from, path, el)?.length ? `Choose ${/^(?:a|an|the|who|what|which)\b/i.test(f.label) ? f.label.toLowerCase() : `${/^[aeiou]/i.test(f.of) ? 'an' : 'a'} ${f.of}`} first` : null;
}
const listOver = (model, rec, name) => { if (name.includes('.')) return listBy(model, rec, name); for (let r = rec; r; r = around(model, r)) { if (r.sub[name]) return r.sub[name]; const g = r.coll.schema.fields.get(name); if (g?.type === 'these') return theseIn(model, r, g); const to = pointedList(model, r, name); if (to) return to; } return named(model, rec?.coll.scope || null, name); };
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
function listFor(model, el, name) {
  if (name?.includes('.')) return listBy(model, recordOf(model, el), name);
  for (let r = recordOf(model, el); r; r = around(model, r)) { if (r.sub[name]) return r.sub[name]; const g = r.coll.schema.fields.get(name); if (g?.type === 'these') return theseIn(model, r, g); const to = pointedList(model, r, name); if (to) return to; }
  return named(model, el, name);
}

const SHOWS = ['changes', 'fields', 'people'];

const KIND_NAME = /^[a-z][a-z0-9-]*@\d+(\.\d+)*$/;
const KIND_REACH = /\b(document|window|globalThis|localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|parent\.document)\b/;

function formatOutput(v, fmt = null, currency = 'USD') {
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

const CONTRACT = [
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

function mayPoint(model, f, rec, overrides = null) {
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
function choicesFrom(model, f, recs = null) {
  if ((f.type !== 'ref' && f.type !== 'refs') || (f.among && !recs?.length)) return null;
  const t = named(model, f.scope || model.top, f.of);
  if (!t || !t.records.length) return null;
  let may = null;
  if (f.among) { may = new Set(); for (const r of recs) { for (const x of mayPoint(model, f, r)) may.add(x); const has = String(r.values[f.name] ?? '').split(/\s+/); for (const x of t.records) if (has.includes(x.key) || has.includes(x.id)) may.add(x); } }
  const some = may ? t.records.filter((r) => may.has(r)) : t.records, own = t.order?.find((o) => o?.by.length)?.by;
  if (!some.length || some.length > 60) return null;
  const all = own ? inOrder(model, t, some, own) : some;
  const list = all.map((r) => ({ value: r.key || r.id, id: r.id, label: titleOf(r).replace(/[;|{}]/g, ' ').trim() }));
  return list.every((o) => o.value && o.label && /^[A-Za-z0-9][\w.-]*$/.test(o.value)) && new Set(list.map((o) => o.value)).size === list.length ? list : null;
}
const randomKey = () => Math.random().toString(36).slice(2, 8);

const addsTo = (ast, field) => { const own = (e) => Boolean(e) && typeof e === 'object' && ((e.k === 'name' && e.v === field) || Object.values(e).some(own)); return ast?.k === 'bin' && (ast.op === '+' || ast.op === '-') && ((ast.l?.k === 'name' && ast.l.v === field && !own(ast.r)) || (ast.op === '+' && ast.r?.k === 'name' && ast.r.v === field && !own(ast.l))); };

function breaksElsewhere(model, g, p) {
  if (!p || p.refused || p.unchanged || p.look || !p.ops?.length || g?.do === 'type' || g?.link) return null;
  const far = farRules(model);
  if (!far.length) return null;
  const touched = new Set([...Object.keys(p.changes || {}), ...(p.lists || []), ...p.ops.filter((op) => op.type === 'setAttr').map((op) => op.name.replace(/^data-/, ''))]);
  return far.some((reads) => [...touched].some((n) => reads.has(n))) ? breaksBetween(model, readModel(withOps(model.root, p.ops), { me: model.me }), true)?.says || null : null;
}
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
function plan(model, g, ctx = {}) {
  const p = planned(model, g, ctx), no = ctx.together ? null : breaksElsewhere(model, g, p);
  if (no) return refused(no);
  if (ctx.together || p.refused || !p.ops.length || p.look || g.link || g.do === 'type') return p;
  return withRest(model, p, ctx);
}
function withRest(model, p, ctx = {}) {
  let out = p;
  for (const more of [besidesFar, happens]) { const far = more(model, out.ops, ctx); if (far.ops.length) out = { ...out, ops: [...out.ops, ...far.ops], undo: [...far.undo, ...out.undo] }; }
  return out;
}
function planned(model, g, ctx = {}) {
  const p = planOf(model, g, ctx);
  if (p.refused || p.look || g.link || !p.ops.length) return p;
  const can = g.do === 'act' ? actOf(resolveRecord(model, g.record), g.act) : null;
  if (!can?.whenAst && !(model.shuts ??= allCollections(model).some((c) => c.schema.locks?.length || [...c.schema.fields.values()].some((f) => f.lockAst)))) return p;
  const act = g.do === 'act' ? `${ctx.idOf ? ctx.idOf(resolveRecord(model, g.record).el) : resolveRecord(model, g.record).id} ${g.act}` : null;
  const mine = act && looksAt(model, resolveRecord(model, g.record), can, ctx.idOf || ((el) => el.getAttribute('data-marble-id')));
  return { ...p, ops: p.ops.map((op) => (act ? { ...op, asks: act, ...(mine.length ? { mine } : {}) } : op.asks ? op : { ...op, asks: true })) };
}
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
function shutNow(model, op) {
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
function goneBy(model, op) {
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

  const setOff = (r, f, v) => { setScalar(r, f, v); for (const [k, x] of besides(model, r.coll, r, { rec: r, values: { [f.name]: v } }, { [f.name]: v }, now, ctx.me ?? model.me)) setScalar(r, r.coll.schema.fields.get(k), x); placeAfter(model, r.coll, r, { rec: r, values: { [f.name]: v } }, ops, undo, idOf); };

  if (g.do === 'each') {
    const to = resolveCollection(model, g.collection), asker = g.by ? scopeFor(model, g.by) : null;
    const hit = to.records.filter((r) => { if (!g.where) return true; try { const s = scopeFor(model, r); return truthy(evaluate(g.where, asker ? { ...s, up: s.parent, parent: asker } : s)); } catch { return false; } });
    const own = (r) => { const s = scopeFor(model, r); return plainOf(evaluate(g.own.ast, { ...s, up: s.parent, parent: asker }), r.coll.schema.fields.get(g.own.field), model); };
    return asOne(model, hit.map((r) => (g.remove ? { do: 'remove', record: r } : g.toggle ? { do: 'toggle', record: r, field: g.toggle } : { do: 'set', record: r, values: g.own ? { ...g.values, [g.own.field]: own(r) } : g.values, ...(g.sums ? { sums: g.sums } : {}), ...(g.act ? { act: g.act } : {}), ...(g.of ? { of: g.of } : {}) })), ctx);
  }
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
    const ups = new Map(), upSums = new Map();
    const lists = [];
    for (const s of setsNow(model, rec, act)) {
      if (s.self) { if (coll.single) throw new Error(`the act "${act.name}" removes this part, and it is not in a list`); lists.push({ do: 'remove', record: rec }); continue; }
      if (s.add) {
        const into = listsInto(model, rec, s.list);
        if (!into || into.some(({ to }) => !to?.containers?.length)) throw new Error(`the act "${act.name}" adds to "${s.list}", and there is no such list here`);
        const at = scopeFor(model, rec), lastOf = (k, src, ast, from, to) => (src === 'added' && !knows(model, rec, 'added') ? JUST : plainOf(ast?.same ? evaluate({ k: 'name', v: k }, from) : evaluate(ast, from), to.schema.fields.get(k) || {}, model));
        if (s.each) {
          const src = listOver(model, rec, s.each.list);
          if (!src) throw new Error(`the act "${act.name}" adds one for each of "${s.each.list}", and there is no such list here`);
          for (const r of src.records) {
            const own = scopeFor(model, r), from = { ...own, up: own.parent, parent: at };
            try { if (s.each.ast && !truthy(evaluate(s.each.ast, from))) continue; } catch { continue; }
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
          const since = g.since !== undefined ? g.since : g.from;
          const priorHTML = since !== undefined ? String(since ?? '') : w.innerHTML;
          const priorText = since !== undefined ? String(since ?? '') : w.textContent;
          const rich = f.type === 'long-text' && /<[a-z]/i.test(String(value));
          const priorRich = /<[a-z]/i.test(priorHTML);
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
    placeAfter(model, coll, rec, overrides, ops, undo, idOf);
    for (const [o, f] of offs) setOff(o, f, null);
  } else if (g.do === 'add') {
    if (coll.single) throw new Error('add needs a list');
    const shut = lockedList(coll, model); if (shut) return refused(shut);
    const made = coll.kinds ? kindWanted(coll, g) : null;
    const values = { ...(g.el ? valuesOf(model, coll, g.el) : {}), ...(g.values || {}) };
    if (g.el) for (const f of coll.schema.fields.values()) if (!f.calc && TYPES[f.type] === 'scalar' && values[f.name] === undefined) values[f.name] = null;
    const container = pickContainer(model, coll, g.container, values);
    if (g.el) for (const [k, v] of Object.entries(whereValues(coll, container, ghostRecord(coll, values, null), model))) values[k] = v;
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
    if (!rec || coll.single) throw new Error('copy needs an item of a list');
    const next = ownerContainer(rec.el) && !ordered(coll, rec) ? nextRecord(coll, rec) : null;
    return planOf(model, { do: 'add', collection: coll, container: ownerContainer(rec.el), before: next, el: twinOf(rec.el), values: g.values || {} }, ctx);
  } else if (g.do === 'remove') {
    if (!rec) throw new Error('remove needs a record');
    const shut = lockedList(coll, model) || (!g.link && coll.v2 && !has(rec.el, LINK) ? follows(rec.el, '') : null); if (shut) return refused(shut);
    const refusal = rulesRefuse(model, coll, rec, { remove: rec }, null, null, null, [], false, true, ctx.later);
    if (refusal) return refused(refusal);
    const gone = (r) => [...(ctx.gone || [])].some((x) => x === r || x.el?.contains?.(r.el)), uses = coll.v2 && !g.link ? pointingAt(model, rec).filter((u) => !gone(u.r)) : [];
    (ctx = { ...ctx, gone: ctx.gone || new Set() }).gone.add(rec);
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
  const names = Object.keys(changes);
  const look = (g.do === 'set' || g.do === 'toggle') && names.length > 0 && names.every((n) => coll.schema.fields.get(n)?.look);
  const lists = /^(?:add|remove|move)$/.test(g.do) ? [coll.name, coll.field, ...Object.keys(rec?.sub || {})].filter(Boolean) : [];
  return { ops: look ? ops.map((op) => ({ ...op, look: true })) : ops, undo, look, refused: false, what, changes, lists, added: ctx.__added || null, why: ctx.why || null };
}

function fromFile(coll, name) {
  const from = coll.parentRec?.coll.schema.fields.get(coll.field)?.from;
  if (!from) return null;
  const src = sourceAt(from.path);
  return !src?.columns || name in src.columns ? (src?.columns || coll.schema.fields.get(name)?.locked ? `This comes from ${from.path.split('/').pop()}, so it is changed there` : null) : null;
}
function follows(el, name) {
  const saying = (l) => `This follows ${l.page || 'the original'}. Change it there, or let it go to change it here`;
  const l = lineFor(el, name);
  if (l) return l.way === 'from' ? saying(l) : null;
  if (!isItemEl(el)) return null;
  const list = ownerContainer(el), owner = list && ownerHolderEl(list);
  return owner ? follows(owner, parsePlace(list.getAttribute(FIELD))?.name) : null;
}
const none = (f) => (f.type === 'toggle' ? 'No' : 'empty');
const SETS = new Set(['tags', 'refs', 'dates']);
const inOrOut = (was, one) => { const l = String(was ?? '').split(/\s+/).filter(Boolean), v = String(one ?? ''); return !v ? l.join(' ') : (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]).join(' ') || null; };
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
function cannot(model, rec, name) {
  const act = actOf(rec, name);
  if (!act?.whenAst || holds(model, act.whenAst, rec)) { for (const s of setsNow(model, rec, act)) { const no = s.add && nowhere(model, rec, s.list); if (no) return no; } return null; }
  const why = act.whys?.find((w) => w.ast && !holds(model, w.ast, rec));
  if (why) return why.says || `${wordsOf(act.name)} needs ${sayWhen(why.ast, rec.coll)}`;
  return act.says || `${wordsOf(act.name)} needs ${sayWhen(act.whenAst, rec.coll)}`;
}
function cannotPress(model, el) {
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
function whereAsked(model, el, coll, text) {
  const rec = recordOf(model, el);
  return literalize(typeof text === 'string' ? parseExpr(text) : text, { fields: coll.schema.fields, up: rec ? chainAt(model, rec, el) : null, asked: true }, model, coll.scope);
}
const OPS_SAID = { '=': '', '!=': 'not ', '<': 'under ', '>': 'over ', '<=': 'at most ', '>=': 'at least ' };
function sayWhen(ast, coll) {
  const say = (n) => {
    if (n.k === 'and' || n.k === 'or') return `${say(n.l)} ${n.k} ${say(n.r)}`;
    if (n.k === 'not') return n.e.k === 'name' && coll.schema.fields.get(n.e.v)?.type === 'toggle' ? `${say(n.e)} to be no` : `no ${say(n.e)}`;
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
function lockedNow(model, rec, f, act = null, of = null) {
  if (!rec?.coll) return null;
  f = fieldFor(rec, f);
  if (f?.locked && !act && (f.locked === true || (f.lockAst && holds(model, f.lockAst, rec)))) return `${f.label} is locked`;
  if (f?.look) return null;
  for (let on = act ? around(model, rec) : rec; on; on = around(model, on)) if (on.el !== of?.el) for (const l of on.coll.schema.locks || []) if (isOf(on, l) && holds(model, l.ast, on)) return l.says;
  return null;
}
function limitsOf(model, rec, f, overrides = null) {
  f = fieldFor(rec, f);
  if (!f.minBy && !f.maxBy) return f;
  const out = { ...f };
  for (const k of ['min', 'max']) if (f[`${k}ByAst`]) { let v = null; try { v = evaluate(f[`${k}ByAst`], scopeFor(model, rec, overrides)); } catch { v = null; } if (v && typeof v === 'object' && 'iso' in v) v = f.type === 'date' ? v.iso.slice(0, 10) : f.type === 'time' ? v.iso.slice(11, 16) : null; out[k] = typeof v === 'number' || ((f.type === 'time' || f.type === 'date') && typeof v === 'string') ? v : null; }
  return out;
}
const meAt = (model, el) => el?.closest?.('[data-marble-me]')?.getAttribute('data-marble-me') || model.me;
const meIn = (model, f) => { const me = String(model.me ?? '').toLowerCase(); const r = me && named(model, f.scope, f.of)?.records.find((x) => [x.key, x.id, titleOf(x)].some((v) => String(v ?? '').toLowerCase() === me)); return r ? r.key || r.id : null; };
const plainOf = (v, f, model = null) => (v === 'none' ? null : f.type === 'ref' && model?.me && v === model.me ? meIn(model, f) : v && typeof v === 'object' ? ('iso' in v ? (f.type === 'date' ? v.iso.slice(0, 10) : f.type === 'time' ? v.iso.slice(11, 16) : v.iso) : null) : f.type === 'duration' && typeof v === 'number' ? saySpan(v) : v);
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
const unrange = (n) => { const of = n.getAttribute('data-marble-ranged'); if (of) for (const a of of.split(' ')) n.removeAttribute(a); };
const drawsPressed = (b) => has(b, 'data-marble-do') && /^\s*(?:set|toggle)\s+[\w-]+(?![\w.-])/.test(b.getAttribute('data-marble-do')) && !/=(?:across|down)\b/.test(b.getAttribute('data-marble-do'));
const DRAWN_ATTRS = ['data-marble-ranged', 'contenteditable', 'spellcheck', 'draggable', 'data-marble-broken', 'data-marble-cannot', 'data-marble-form', 'data-marble-is', 'aria-invalid'];
function fileHTML(el) {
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
  const all = allCollections(model).filter((x) => x.path === c || x.name === c);
  if (all.length > 1) throw new Error(`more than one list is called "${c}" (${[...new Set(all.map((x) => x.path))].join(', ')}); say which with its path, or "within" the record that holds it`);
  return all[0] || null;
}
function resolveRecord(model, r) {
  if (!r) return null;
  if (r.el && r.coll) return r;
  if (r.nodeType === 1) return recordOf(model, r);
  if (typeof r === 'string') r = { id: r };
  if (r.collection) return findRecord(model, resolveCollection(model, r.collection, r.within), r.key || r.id);
  const want = r.id || r.key;
  return want ? allRecords(model).find((x) => (r.id ? x.id === want : x.key === want)) || null : null;
}

function rulesRefuse(model, coll, rec, overrides, f, before, value, others, adding = false, removing = false, later = false) {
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
  let after = null;
  for (const rule of coll.schema.rules) {
    if (!rule.refuse || !isOf(rec, rule)) continue;
    try {
      if (rule.all) {
        if (!later && breaks(model, rule.ast, null, overrides)) return rule.says;
      } else if (!removing) {
        if (adding) { if (adding instanceof Set && givenAll(coll, rule.ast, rec, adding) && verdict(rule.ast, scopeFor(model, rec, overrides)) === false) after ||= rule.says; continue; }
        if (!later && breaks(model, rule.ast, rec, overrides)) return rule.says;
      }
    } catch { /* an unreadable rule is the validator's to report */ }
  }
  if (!later) for (let up = coll.parentRec; up; up = up.parent) {
    for (const rule of up.coll.schema.rules) {
      if (!rule.refuse || rule.all) continue;
      try { if (breaks(model, rule.ast, up, overrides)) return rule.says; } catch { /* */ }
    }
  }
  return after;
}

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

function withOps(from, ops) {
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
const breaksTogether = (model, ops) => breaksBetween(model, readModel(withOps(model.root, ops), { me: model.me }))?.says || null;
function breaksBetween(model, after, surely = false) {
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

const emptyList = (coll, f, rec) => ({ name: f.name, spelling: coll.spelling, containers: [], parentRec: rec, field: f.name, records: [], seed: null, schema: { declared: true, fields: f.fields || new Map(), unique: [], rules: [], log: null }, where: [], scope: coll.scope, path: f.name, v2: coll.v2, kind: f.list });
function ghostRecord(coll, values, key, kind = null) {
  const vals = {};
  for (const f of coll.schema.fields.values()) vals[f.name] = values[f.name] ?? (f.type === 'toggle' ? null : TYPES[f.type] === 'words' ? '' : null);
  const rec = { el: null, coll, kind, id: '__new', key, parent: coll.parentRec, values: vals, words: {}, sub: {} };
  if (coll.v2) for (const f of coll.schema.fields.values()) if (f.type === 'records' && isOf(rec, f)) rec.sub[f.name] = emptyList(coll, f, rec);
  return rec;
}

const onePer = (coll) => { const per = coll.parentRec?.coll.schema.fields.get(coll.field)?.raw?.per; return per ? [...coll.schema.unique, per] : coll.schema.unique; };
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

function seedFromWhere(coll, container, values, rec = null, model = null, over = null) {
  const i = coll.containers.indexOf(container);
  const w = i >= 0 ? coll.where[i] : null;
  if (!w) return;
  const own = (n) => (n.k === 'name' ? coll.schema.fields.get(n.v) : null);
  const held = (n) => !!rec && !!model && holds(model, n, rec, over);
  const give = (f, v) => { if (values[f.name] === undefined) values[f.name] = v; };
  const said = (n) => (['str', 'name', 'num', 'bool'].includes(n.k) ? n.v : n.k === 'me' ? model?.me ?? undefined : n.k === 'today' ? nowStamp().slice(0, 10) : undefined);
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
function inPlace(model, coll, ast, rec, asker = null, el = null, given = {}) {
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
function notHere(model, coll, container, rec, overrides) {
  const w = coll.where[coll.containers.indexOf(container)];
  if (!coll.v2 || !w?.ast || holds(model, w.ast, rec, overrides)) return null;
  return `This place is only for ${wordsOf(sayWhen(w.ast, coll)).toLowerCase()}`;
}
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
const nextRecord = (coll, rec) => { for (let n = rec.el.nextElementSibling; n; n = n.nextElementSibling) { const r = coll.records.find((x) => x.el === n); if (r) return r; } return null; };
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

function afterLastRecord(coll, container, idOf, except = null) {
  const recs = kids(container).filter((c) => isRecordEl(c) && c !== except?.el);
  const last = recs[recs.length - 1];
  if (!last) {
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
const RICH_ATTRS = new Set(['title', 'lang', 'dir', 'class', 'data-marble-id']);
const BLOCKS = new Set(['div', 'p', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'tr', 'table', 'section', 'article', 'header', 'footer', 'dt', 'dd']);
const SAFE_HREF = /^(?:(?:https?|mailto|tel|sms):|[#/?.]|[\w\-.%~ ]*(?:[/?#]|$))/i;
const unescapeText = (s) => s.replace(/&(lt|gt|nbsp|amp);/g, (m, n) => ({ lt: '<', gt: '>', nbsp: '\u00a0', amp: '&' })[n]);
function sanitizeRich(html) {
  let out = '', brk = false;
  const put = (s) => { if (brk && s.trim()) { if (out && !out.endsWith('<br>')) out += '<br>'; brk = false; } out += s; };
  const re = /<\!--[\s\S]*?(?:-->|$)|<(script|style|template)\b[\s\S]*?(?:<\/\1\s*>|$)|<(\/?)([a-z][a-z0-9:-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>|([^<]+)|(<)/gi;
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
  const scrub = (n) => {
    n.removeAttribute('data-marble-id');
    n.removeAttribute('data-marble-both');
    for (const c of kids(n)) scrub(c);
  };
  sweep(el);
  scrub(el);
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
  let rootId = null;
  const stamp = (n) => { if (n.hasAttribute('data-marble-transient')) return; const id = newId(); n.setAttribute('data-marble-id', id); if (!rootId) rootId = id; for (const c of kids(n)) stamp(c); };
  stamp(el);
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

function table(model) {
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

return { asOneReading, itemOf, partElOf, setsNow, readExpr, around, chainOf, fieldIn, formatWorked, readModel, happens, due, unstarted, besidesFar, scopeOf, named, parseEach, eachNow, headsNow, pointsOf, holding, allCollections, allRecords, recordOf, collectionOf, findRecord, checkValue, normalize, display, titleField, scopeFor, letsOf, scopeFrom, inOrder, seenIn, shownNow, asksAround, leftOut, calc, validate, asksTime, listsInto, nowhere, listFor, formatOutput, mayPoint, choicesFrom, breaksElsewhere, plan, withRest, shutNow, goneBy, fromFile, follows, cannot, cannotPress, whereAsked, lockedNow, limitsOf, fileHTML, resolveRecord, withOps, breaksBetween, ghostRecord, inPlace, sanitizeRich, table, VERSION, TYPES, isList, LIST_TYPES, NUMERIC, SEL, containersIn, recordsIn, WHEN, kindOf, declHere, declOn, isControlEl, seedsIn, seedIn, isListEl, ROW, EACH, viewRow, isViewEl, rowOf, isItemEl, isPartEl, attrFor, ownerRecordEl, ownerContainer, ownerHolderEl, isOf, fieldFor, takesKind, actOf, declFor, sameKind, stored, DID, KIND_DEF, LET, lets, POINTS, hasField, tellsTime, titleOf, placedList, ordered, holds, broken, HOLDS, FORMS, SELECTS, readFit, SHOWS, KIND_NAME, CONTRACT, SETS, meAt, meIn, plainOf, unrange, drawsPressed, breaksTogether, onePer, isContainer, isRecordEl, isHolderEl };
})();

const __m_place = (() => {

const { readModel, recordOf, rowOf, holding, limitsOf, named, NUMERIC } = __m_core;
const { readSpan, saySpan } = __m_decl;
const { dayOf, isoOf } = __m_expr;
const AXIS = { across: 'x', down: 'y', wider: 'x', taller: 'y', narrower: 'x', shorter: 'y' }, SIZE = new Set(['wider', 'taller', 'narrower', 'shorter']);
const WHERE = /^(?:across|down)$/;
function readDrag(text) {
  const out = [];
  for (const w of String(text || '').trim().split(/\s+/).filter(Boolean)) { const m = w.match(/^([a-z][\w-]*)=(across|down|wider|taller|narrower|shorter)$/); if (!m) return null; out.push({ field: m[1], axis: AXIS[m[2]], ...(SIZE.has(m[2]) ? { size: true } : {}), ...(/^(?:narrower|shorter)$/.test(m[2]) ? { less: true } : {}) }); }
  return out.length ? out : null;
}
const two = (n) => String(n).padStart(2, '0');
const withFew = (model, rec, f) => (f.type === 'choice' ? { ...f, few: f.options.map((o) => o.value), min: 0, max: f.options.length, step: 1 } : f.type === 'ref' ? ((few) => ({ ...f, few, min: 0, max: few.length, step: 1 }))((named(model, f.scope || rec?.coll.scope || null, f.of)?.records || []).map((r) => r.key || r.id)) : f);
const toNumber = (f, v) => (v === null || v === undefined || v === '' ? null : f.few ? (typeof v === 'number' ? v : f.few.indexOf(String(v)) < 0 ? null : f.few.indexOf(String(v))) : typeof v === 'number' ? v : f.type === 'time' ? +v.slice(0, 2) * 60 + +v.slice(3, 5) : f.type === 'duration' ? readSpan(v) : f.type === 'date' ? dayOf(String(v)) : isNaN(+v) ? null : +v);
function toValue(f, n) {
  if (f.few) return f.few[Math.max(0, Math.min(f.few.length - 1, Math.round(n)))] ?? null;
  if (f.type === 'time') { const t = Math.max(0, Math.min(1439, Math.round(n))); return `${two(Math.floor(t / 60))}:${two(t % 60)}`; }
  return f.type === 'duration' ? saySpan(Math.round(n)) : f.type === 'date' ? isoOf(Math.round(n)) : String(n);
}
const placeable = (f) => !!f && !f.calc && (NUMERIC.has(f.type) || (f.type === 'choice' && f.options.length > 1) || f.type === 'ref' || f.type === 'time' || f.type === 'duration' || (f.type === 'date' && !!(f.min || f.minBy) && !!(f.max || f.maxBy)));
function scaleOf(f, box, el, axis) {
  const size = axis === 'x' ? box.width : box.height;
  const min = toNumber(f, f.min) ?? (f.type === 'percent' || f.type === 'duration' ? 0 : null), max = toNumber(f, f.max) ?? (f.type === 'percent' ? 100 : null);
  if (min !== null && max !== null && size > 0) return { from: +min, per: (max - min) / size, min: +min, max: +max };
  const svg = el.ownerSVGElement || (el.localName === 'svg' ? el : null), m = svg?.getScreenCTM?.();
  const k = m ? (axis === 'x' ? Math.hypot(m.a, m.b) : Math.hypot(m.c, m.d)) : el.offsetWidth ? (axis === 'x' ? box.width / el.offsetWidth : box.height / el.offsetHeight) || 1 : 1;
  return { from: 0, per: 1 / k, min: min === null ? -Infinity : +min, max: max === null ? Infinity : +max };
}
const fine = (f) => { const at = NUMERIC.has(f.type) && String(f.now ?? '').match(/\.(\d+)$/); return at ? 10 ** -Math.min(2, at[1].length) : 0; };
function settle(f, s, n) {
  if (f.few) return Math.max(0, Math.min(f.few.length - 1, Math.round(n)));
  const step = +f.step || fine(f) || (f.type === 'time' ? 5 : s.max - s.min <= 2 ? 0.01 : 1), base = Number.isFinite(s.min) ? s.min : 0;
  return Math.max(s.min, Math.min(s.max, +(Math.round((n - base) / step) * step + base).toFixed(6)));
}
const boxOf = (el) => (el.ownerSVGElement ? el.ownerSVGElement : el).getBoundingClientRect();

function whereAt(model, b, values, coll, rec, at) {
  const out = { ...values };
  for (const [k, v] of Object.entries(values)) {
    if (!WHERE.test(String(v))) continue;
    const f0 = coll?.schema.fields.get(k);
    if (!placeable(f0) || !at) { delete out[k]; continue; }
    const own = rec && rec.coll === coll ? rec : coll.parentRec || coll.scope || null, f = withFew(model, rec, own ? limitsOf(model, own, f0) : f0), box = b.getBoundingClientRect(), s = (placesIn(b, k, AXIS[v]) && shareOf(model, own, f0, AXIS[v] === 'x' ? box.width : box.height)) || scaleOf(f, box, b, AXIS[v]);
    out[k] = toValue(f, settle(f, s, (f.few || s.whole ? -0.5 : 0) + s.from + (AXIS[v] === 'x' ? at.x - box.left : at.y - box.top) * s.per));
  }
  return out;
}

function spotIn(model, list, coll, rec, at) {
  const own = readPlace(list.getAttribute(PLACE)) || [...list.children, ...[...list.children].filter((x) => x.localName === 'template').flatMap((t) => [...(t.content || t).children])].map((x) => readPlace(x.getAttribute?.(PLACE))).find(Boolean);
  if (!own) return {};
  const asks = Object.fromEntries(own.filter((w) => !w.long && placeable(coll.schema.fields.get(w.field))).map((w) => [w.field, w.way]));
  let b = list; while (b.parentElement && list.ownerDocument.defaultView.getComputedStyle(b).position === 'static') b = b.parentElement;
  return whereAt(model, b, asks, coll, rec, at);
}

const PLACE = 'data-marble-place';
function readPlace(text) {
  const out = [];
  for (const w of String(text || '').trim().split(/\s+/).filter(Boolean)) { const m = w.match(/^([a-z][\w-]*)=(across|down|wide|tall)$/); if (!m) return null; out.push({ field: m[1], way: m[2], axis: /^(?:across|wide)$/.test(m[2]) ? 'x' : 'y', long: /^(?:wide|tall)$/.test(m[2]) }); }
  return out.length ? out : null;
}
function rangeOf(model, rec, f0) {
  const f = withFew(model, rec, limitsOf(model, rec, f0));
  if (f.few) return f.few.length ? { f, from: 0, all: f.few.length, each: 1 } : null;
  const day = f.type === 'date' ? 1 : 0, lo = toNumber(f, f.min) ?? (/^(?:percent|duration|time)$/.test(f.type) ? 0 : null), hi = toNumber(f, f.max) ?? (f.type === 'percent' ? 100 : f.type === 'time' ? 1440 : null);
  return lo === null || hi === null || hi + day <= lo ? null : { f, from: +lo, all: hi - lo + day, each: day };
}
const placeText = (el) => el.getAttribute(PLACE) ?? el.parentElement?.getAttribute(PLACE);
const places = (el, field, axis) => (readPlace(placeText(el)) || []).some((w) => w.field === field && w.axis === axis && !w.long);
const placesIn = (b, field, axis) => [b, ...b.querySelectorAll(`[${PLACE}]`), ...[...b.querySelectorAll('template')].flatMap((t) => [...(t.content || t).querySelectorAll(`[${PLACE}]`)])].some((x) => places(x, field, axis));
const shareOf = (model, rec, f, size) => { const r = size > 0 && rangeOf(model, rec, f); return r ? { from: r.from, per: r.all / size, min: r.from, max: r.from + r.all - r.each, whole: r.each === 1 } : null; };
const SIDE = { x: ['left', 'width', 'x', 'cx'], y: ['top', 'height', 'y', 'cy'] };
function placeOf(model, el, read, text = el.getAttribute(PLACE)) {
  const want = readPlace(text), at = {}, css = {};
  if (!want) return null;
  const pct = (n) => `${+(n * 100).toFixed(4)}%`, get = (k) => { const rec = holding(model, el, k), f = rec?.coll.schema.fields.get(k), r = f && rangeOf(model, rec, f); return rec && f ? { rec, f, r, v: toNumber(r?.f || withFew(model, rec, f), read(rec, f)) } : null; };
  for (const w of want.filter((x) => !x.long)) {
    const g = get(w.field);
    if (!g?.r || g.v === null || Number.isNaN(g.v)) return { display: 'none' };
    at[w.axis] = g;
    const [side, size, x, cx] = SIDE[w.axis], svg = el.ownerSVGElement ? (/^(?:circle|ellipse)$/.test(el.localName) ? cx : x) : side, far = pct((g.v - g.r.from) / g.r.all);
    if (el.ownerSVGElement && !/^(?:circle|ellipse|rect|image|foreignObject|svg)$/.test(el.localName)) { css.translate = w.axis === 'x' ? `${far} ${css.translate?.split(' ')[1] || '0%'}` : `${css.translate?.split(' ')[0] || '0%'} ${far}`; css['transform-box'] = 'view-box'; continue; }
    css[svg] = far;
    if (g.r.each && !want.some((y) => y.long && y.axis === w.axis)) css[`--marble-${size}`] = pct(g.r.each / g.r.all);
  }
  for (const w of want.filter((x) => x.long)) {
    const g = get(w.field), start = at[w.axis], size = SIDE[w.axis][1];
    if (!g || g.v === null || Number.isNaN(g.v)) continue;
    const secs = (f) => f.type === 'duration', clock = (f) => f.type === 'time';
    let n = null;
    if (!start) n = g.r ? (g.v - g.r.from) / g.r.all : null;
    else if (g.f.type === start.f.type && /^(?:time|date)$/.test(g.f.type)) { n = g.v - start.v + start.r.each; if (clock(g.f) && n < 0) n += 1440; n /= start.r.all; } else n = g.v * (secs(g.f) && !secs(start.f) ? 1 / (clock(start.f) ? 60 : 86400) : 1) / start.r.all;
    if (n !== null) css[size] = pct(Math.max(0, n));
  }
  if (Object.keys(at).length && !el.ownerSVGElement) css.position = 'absolute';
  return css;
}

function placer({ doc, win, me, run }) {
  let on = null;
  const read = (t) => {
    const grip = t.closest?.('[data-marble-drag]'), want = grip && !grip.closest('template') ? readDrag(grip.getAttribute('data-marble-drag')) : null;
    if (!want) return null;
    const model = readModel(doc, { me: me() }), rec = holding(model, grip, want[0].field) || recordOf(model, grip), row = rowOf(grip), el = mover(grip, row && !row.contains(rec?.el) ? row : rec?.el);
    if (!el?.parentElement) return null;
    const held = (el === grip || placeText(el) !== null && placeText(el) !== undefined) && el.offsetParent || el.parentElement, box = boxOf(held), lines = [];
    for (const { field, axis, size, less } of want) {
      const f0 = rec.coll.schema.fields.get(field);
      if (!(size ? placeable(f0) && !/^(?:date|choice|ref)$/.test(f0.type) : placeable(f0))) continue;
      const f = { ...withFew(model, rec, limitsOf(model, rec, f0)), now: rec.values[field] }, was = toNumber(f, rec.values[field]);
      if (size) {
        const bar = grip.parentElement, b = bar.getBoundingClientRect(), long = axis === 'x' ? b.width : b.height;
        if (was > 0 && long > 0) lines.push({ f, axis, bar, was, less, s: { from: 0, per: was / long, min: f.min === null ? 0 : +f.min, max: f.max === null ? Infinity : +f.max }, style: bar.getAttribute('style') });
        continue;
      }
      const s = (places(el, field, axis) && shareOf(model, rec, f0, axis === 'x' ? box.width : box.height)) || scaleOf(f, box, held, axis);
      lines.push({ f, axis, s, was: was ?? s.from });
    }
    return lines.length ? { grip, rec, el, lines } : null;
  };
  const mover = (grip, el) => (el && grip !== el && el.contains(grip) && win.getComputedStyle(grip).position === 'absolute' && win.getComputedStyle(el).position !== 'absolute' ? grip : el);
  const at = (g, dx, dy) => {
    const by = { x: dx, y: dy }, out = {};
    for (const l of g.lines.filter((x) => x.less)) { const least = Math.max(l.s.min, +l.f.step || 0) || l.was * 0.02; by[l.axis] = Math.min(by[l.axis], (l.was - least) / l.s.per); }
    for (const l of g.lines.filter((x) => !x.less)) { const n = settle(l.f, l.s, l.was + by[l.axis] * l.s.per); out[l.f.name] = toValue(l.f, n); if (!l.bar && g.lines.some((x) => x.less && x.axis === l.axis)) by[l.axis] = (n - l.was) / l.s.per; }
    for (const l of g.lines.filter((x) => x.less)) out[l.f.name] = toValue(l.f, Math.max(l.s.min, Math.min(l.s.max, +(l.was - by[l.axis] * l.s.per).toFixed(6))));
    return out;
  };
  doc.addEventListener('pointerdown', (e) => {
    if (e.button || !e.target.closest) return;
    const grip = e.target.closest('[data-marble-drag]'), inside = e.target.closest('input, select, textarea, [contenteditable]');
    if (!grip || (inside && inside !== grip && grip.contains(inside) && (!inside.isContentEditable || doc.activeElement === inside))) return;
    const g = read(e.target);
    if (g) on = { ...g, x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, style: g.el.getAttribute('style') };
    const chosen = g && win.getSelection?.();
    if (chosen && !chosen.isCollapsed) chosen.removeAllRanges();
  }, true);
  for (const kind of ['dragstart', 'selectstart']) doc.addEventListener(kind, (e) => { if (on && !e.target?.closest?.('input, textarea')) e.preventDefault(); }, true);
  const show = (dx, dy) => {
    const to = at(on, dx, dy), px = { x: 0, y: 0 };
    for (const l of on.lines) {
      const d = (toNumber(l.f, to[l.f.name]) - l.was) / l.s.per;
      if (l.bar) { const k = l.bar.offsetWidth ? l.bar.getBoundingClientRect().width / l.bar.offsetWidth || 1 : 1; l.bar.style.setProperty(l.axis === 'x' ? 'width' : 'height', `${(l.was / l.s.per + d) / k}px`); } else px[l.axis] = d;
    }
    if (on.lines.every((l) => l.bar)) return to;
    const m = on.el.getScreenCTM?.(), k = m ? Math.hypot(m.a, m.b) || 1 : (on.el.parentElement.offsetWidth ? on.el.parentElement.getBoundingClientRect().width / on.el.parentElement.offsetWidth : 1) || 1;
    on.el.style.setProperty('translate', `${px.x / k}px ${px.y / k}px`);
    return to;
  };
  const end = (e, keep) => {
    const g = on; on = null;
    if (!g?.moved) return;
    if (g.style === null) g.el.removeAttribute('style'); else g.el.setAttribute('style', g.style);
    for (const l of g.lines) if (l.bar) { if (l.style === null) l.bar.removeAttribute('style'); else l.bar.setAttribute('style', l.style); }
    try { g.grip.releasePointerCapture(g.id); } catch { /* it has gone */ }
    if (keep) { const model = readModel(doc, { me: me() }), rec = recordOf(model, g.rec.el); if (rec) run({ do: 'set', record: rec, values: at(g, e.clientX - g.x, e.clientY - g.y) }, { model, el: g.rec.el }); }
    const no = (c) => { c.preventDefault(); c.stopPropagation(); };
    win.addEventListener('click', no, { capture: true, once: true }); setTimeout(() => win.removeEventListener('click', no, true), 0);
  };
  doc.addEventListener('pointermove', (e) => {
    if (!on || e.pointerId !== on.id) return;
    const dx = e.clientX - on.x, dy = e.clientY - on.y;
    if (!on.moved) { if (Math.hypot(dx, dy) < 4) return; on.moved = true; try { on.grip.setPointerCapture(on.id); } catch { /* */ } }
    e.preventDefault(); show(dx, dy);
  }, true);
  doc.addEventListener('pointerup', (e) => { if (on && e.pointerId === on.id) end(e, true); }, true);
  doc.addEventListener('pointercancel', (e) => { if (on && e.pointerId === on.id) end(e, false); }, true);
  doc.addEventListener('keydown', (e) => {
    if (on?.moved && e.key === 'Escape') { end(e, false); return; }
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], grip = way && e.target.closest?.('[data-marble-drag]');
    if (!grip || e.target !== grip || e.altKey || e.metaKey || e.ctrlKey) return;
    const g = read(grip), values = {};
    for (const l of g?.lines || []) { const d = l.axis === 'x' ? way[0] : way[1]; if (!d) continue; const step = +l.f.step || (l.f.type === 'time' ? 15 : Number.isFinite(l.s.max - l.s.min) ? Math.max(l.s.max - l.s.min <= 2 ? 0.01 : 1, (l.s.max - l.s.min) / 100) : 8); values[l.f.name] = toValue(l.f, settle(l.f, l.s, l.was + d * step * (e.shiftKey ? 5 : 1))); }
    if (Object.keys(values).length) { e.preventDefault(); run({ do: 'set', record: g.rec, values }, { el: grip }); }
  });
}

return { readDrag, whereAt, spotIn, readPlace, rangeOf, placeOf, placer, WHERE, placeable, PLACE };
})();

const __m_shape = (() => {
const { parseDecl, splitTop, parseDo, parsePlace, labelOf, formatDecl, linksOf, saidOn, unlinked } = __m_decl;
const { readModel, validate, normalize, resolveRecord, withOps, fileHTML, titleOf, TYPES, NUMERIC } = __m_core;
const PART = 'data-marble-part', FIELD = 'data-marble-field', DO = 'data-marble-do', ID = 'data-marble-id';
const kindIn = (el) => (el.getAttribute(PART) || '').split('{')[0].trim();
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function linesOf(text) {
  const s = String(text ?? '').trim(), i = s.indexOf('{');
  return i < 0 ? [] : splitTop(s.slice(i + 1, s.endsWith('}') ? -1 : undefined), ';').map((l) => l.replace(/\s+/g, ' ').trim());
}
function lineName(line) {
  const act = String(line).match(/^do\s+([^\s:]+)\s*:/);
  if (act) return `do ${act[1]}`;
  const name = String(line).slice(0, String(line).indexOf(':')).trim();
  return name === 'must' ? String(line).replace(/\s+/g, ' ').trim() : name;
}
const partsOf = (root, kind) => [...root.querySelectorAll(`[${PART}]`)].filter((el) => kindIn(el) === kind && !el.closest('[data-marble-transient]'));
const templatesOf = (root) => [...root.querySelectorAll('template')].filter((t) => t.content && !t.closest('[data-marble-transient]'));
const own = (part, sel) => [...part.querySelectorAll(sel)].filter((el) => el.closest(`[${PART}]`) === part);

const INPUT = { number: 'number', money: 'number', percent: 'number', rating: 'number', date: 'date', time: 'time', datetime: 'datetime-local', month: 'month', color: 'color', email: 'email', url: 'url' };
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
function spotFor(part) {
  const kids = [...part.children].filter((k) => !k.hasAttribute('data-marble-transient'));
  const has = (k, sel) => k.matches(sel) || (!k.hasAttribute(PART) && !!k.querySelector(sel));
  let last = -1;
  kids.forEach((k, i) => { if (has(k, `[${FIELD}]`)) last = i; });
  return kids.slice(last + 1).find((k) => has(k, `[${DO}]`)) || null;
}
function headFor(row) {
  if (row.localName !== 'tr') return null;
  const head = [...(row.closest('table')?.querySelectorAll('tr') || [])].find((r) => !r.closest(`[${PART}]`) || r.closest(`[${PART}]`).contains(row.closest('table')));
  return head && head !== row && head.querySelector('th') && head.children.length === row.children.length ? head : null;
}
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

function planDeclare(model, g, ctx = {}) {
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
  const given = parseDecl(first.getAttribute(PART)), was = linksOf(given).length ? parseDecl(formatDecl(unlinked(given))) : given;
  const before = linesOf(was.source);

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

  for (const name of removed) {
    const user = name.startsWith('do ') || /^must\s*:/.test(name) ? null : readerOf(root, templates, kind, name, after);
    if (user) return no(`${user} reads “${name}”. Change that first.`);
  }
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
        if (NUMERIC.has(f.type) && !/^[-+]?[\d.,\s]+$/.test(raw)) throw new Error('not a number');
        attr(el, `data-${name}`, raw === '' && f.type === 'toggle' ? '' : normalize(f, raw));
      } catch { return no(`${titleOf(r) ? `“${titleOf(r)}”` : `One ${kind}`} has “${raw}” for ${f.label.toLowerCase()}, and that is not ${article(f.type)}. Change it first.`); }
    }
  }
  if (changed.length) next = readModel(withOps(root, ops), { me: model.me });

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

return { linesOf, lineName, planDeclare, partsOf };
})();

const __m_words = (() => {
const TOKEN = /[\p{L}\p{N}_’']+|\s+|[^\p{L}\p{N}_\s’']/gu;

function diffWords(a, b) {
  a = String(a ?? ''); b = String(b ?? '');
  if (a === b) return [];
  const cut = (s) => [...s.matchAll(TOKEN)].map((m) => ({ t: m[0], at: m.index, to: m.index + m[0].length }));
  let A = cut(a), B = cut(b), lo = 0;
  while (lo < A.length && lo < B.length && A[lo].t === B[lo].t) lo += 1;
  let ha = A.length, hb = B.length;
  while (ha > lo && hb > lo && A[ha - 1].t === B[hb - 1].t) { ha -= 1; hb -= 1; }
  const n = ha - lo, m = hb - lo, at = (list, i, s) => (i < list.length ? list[i].at : s.length);
  const out = [];
  const say = (i, j, k, l) => { // tokens i…j of A became k…l of B
    if (i === j && k === l) return;
    out.push([at(A, i, a), j > i ? A[j - 1].to : at(A, i, a), at(B, k, b), l > k ? B[l - 1].to : at(B, k, b)]);
  };
  if (!n || !m || n * m > 1_500_000) say(lo, ha, lo, hb);
  else {
    const w = m + 1, len = new Uint16Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) len[i * w + j] = A[lo + i].t === B[lo + j].t ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    let i = 0, j = 0, si = 0, sj = 0;
    while (i < n && j < m) {
      if (A[lo + i].t === B[lo + j].t) { say(lo + si, lo + i, lo + sj, lo + j); i += 1; j += 1; si = i; sj = j; } else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i += 1; else j += 1;
    }
    say(lo + si, ha, lo + sj, hb);
  }
  const near = [];
  for (const h of out) {
    const l = near.at(-1), mid = l ? a.slice(l[1], h[0]) : '';
    if (l && mid.length < 9 && mid.trim().split(/\s+/).length < 2 && !/[.!?\n]/.test(mid)) { l[1] = h[1]; l[3] = h[3]; } else near.push([...h]);
  }
  const kept = a.length - near.reduce((s, h) => s + h[1] - h[0], 0);
  return a.length > 24 && kept / a.length < 0.3 ? [[0, a.length, 0, b.length]] : near;
}

function bothWords(a, b) {
  let out = '', at = 0;
  for (const [as, ae, bs, be] of diffWords(a, b)) {
    out += a.slice(at, ae) + (ae > as && be > bs ? ' / ' : '') + b.slice(bs, be);
    at = ae;
  }
  return out + a.slice(at);
}

const short = (v, n = 40) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s; };

return { diffWords, bothWords, short };
})();

const __m_drawing = (() => {
const { evaluate, oneOf } = __m_expr;
const { PLACE, placeOf } = __m_place;
const { placedList, around, EACH, eachNow, headsNow, isList, broken, calc, cannot, cannotPress, display, drawsPressed, formatOutput, formatWorked, holding, inOrder, leftOut, letsOf, limitsOf, listFor, lockedNow, mayPoint, meIn, named, NUMERIC, plainOf, pointsOf, readExpr, scopeFor, ownerContainer, recordOf, ROW, rowOf, seenIn, shownNow, titleOf, TYPES, viewRow } = __m_core;
const { parseDo, readSpan, saySpan, VERBS } = __m_decl;
function drawn(el, text) {
  let span = [...el.children].find((c) => c.hasAttribute('data-marble-drawn'));
  if (!span) {
    span = el.namespaceURI === 'http://www.w3.org/2000/svg' && el.localName !== 'foreignObject' ? el.ownerDocument.createElementNS(el.namespaceURI, 'tspan') : el.ownerDocument.createElement('marble-value');
    span.setAttribute('data-marble-transient', '');
    span.setAttribute('data-marble-drawn', '');
    el.appendChild(span);
  }
  if (span.textContent !== text) span.textContent = text;
}

function recordsIn(model) {
  const recs = new Map(), all = [];
  const visit = (c) => { for (const r of c.records) { recs.set(r.el, r); all.push(r); for (const s of Object.values(r.sub)) visit(s); } };
  for (const c of model.list) visit(c);
  return { recs, all };
}

const GOES = /^(?:https?:\/\/|mailto:|tel:|#|\/(?!\/))\S/i, MAIL = /^[^\s@:/]+@[^\s@/]+\.[^\s@/]+$/;
function goes(el, v, f, write) {
  if (el.localName !== 'a' || !/^(?:url|email)$/.test(f?.type || '')) return write();
  const to = typeof v !== 'string' ? null : GOES.test(v.trim()) ? v.trim() : MAIL.test(v.trim()) ? `mailto:${v.trim()}` : null;
  const own = [...el.childNodes].some((n) => (n.nodeType === 1 ? !n.hasAttribute('data-marble-drawn') : n.nodeType === 3 && n.data.trim()));
  put(el, 'href', to);
  if (!own) { if (to && /^https?:/i.test(to)) drawn(el, to.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/$/, '')); else write(); }
}

const PICTURED = /^(?:img|video|audio|source)$/;
function drawWorked(model, root, { recs, all } = recordsIn(model)) {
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
  for (const { el, rec, f } of model.shows) {
    let v = rec.values[f.name];
    if (PICTURED.test(el.localName)) { if (f.ast) try { v = calc(model, f.ast, rec); } catch { v = null; } put(el, 'src', v ? String(v) : null); continue; }
    if (f.ast) try { v = calc(model, f.ast, rec); } catch { v = null; }
    if (gauge(el, v, f.minBy || f.maxBy ? limitsOf(model, rec, f) : f)) continue;
    goes(el, v, f, () => drawn(el, f.ast ? formatWorked(v, f, model) : f.type === 'toggle' && !f.as ? (v === null ? 'No' : 'Yes') : TYPES[f.type] === 'words' ? String(v ?? '').replace(/<[^>]*>/g, '') || f.orElse || '' : display(f, v, model)));
  }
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

const ID = 'data-marble-id';
function drawRows(model) {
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
function drawEach(model) {
  let changed = false;
  for (const v of model.eaches) {
    const made = viewRow(v.el), t = made && [...v.el.children].find((c) => c.localName === 'template' && !c.hasAttribute(EACH));
    if (!t) continue;
    const { rows, decl } = eachNow(model, v);
    if (stand(v.el, made, t, v.each.name, decl, rows.map((value) => ({ value, before: null })))) changed = true;
  }
  return changed;
}
function drawHeads(model) {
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
function drawLists(read, inOrderToo = true) {
  let model = read(), waits = false;
  const more = () => { for (let i = 0; i < 8 && (model.views.length || model.eaches.length); i++) { const a = drawRows(model), b = drawEach(model); if (!a && !b) break; model = read(); } };
  more();
  if (inOrderToo) waits = arrange(model);
  for (let i = 0; i < 4 && model.heads.length && drawHeads(model); i++) { model = read(); more(); }
  return { model, waits };
}
function put1(parent, el, before) {
  if (el.isConnected && parent.isConnected && parent.moveBefore) { try { parent.moveBefore(el, before); return; } catch { /* the plain way */ } }
  parent.insertBefore(el, before);
}
function arrange(model) {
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
function styleValues(model, root, { all }) {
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
  let bare = false;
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

function given(model, el, values, coll = null) {
  const d = new Date(), two = (n) => String(n).padStart(2, '0');
  const day = globalThis.__dpNow?.slice(0, 10) || `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const say = { today: day, now: globalThis.__dpNow || `${day}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`, me: model.me, none: null };
  const own = el ? recordOf(model, el) : null;
  const here = (k, v) => {
    const to = coll?.schema.fields.get(k);
    if (to?.options.some((o) => o.value === v)) return v;
    const called = to?.options.find((o) => String(o.label).toLowerCase() === String(v).toLowerCase());
    if (called) return called.value;
    const sum = typeof v === 'string' && /^\([\s\S]*\)$/.test(v) ? v.slice(1, -1) : null;
    if (sum) try { return plainOf(evaluate(readExpr(model, sum, own, el, coll, k), scopeFor(model, own, null, el)), to || {}, model); } catch { return null; }
    if (v === 'now' && to?.type === 'time') return say.now.slice(11, 16);
    if (v === 'now' && to?.type === 'date') return day;
    if (v === 'me' && (to?.type === 'ref' || to?.type === 'refs')) return meIn(model, to) ?? model.me;
    if (v === 'me' && to?.options.length) return oneOf(to.options, model.me) ?? model.me;
    if (v in say) return say[v];
    const way = el && to && typeof v === 'string' && v.match(/^([a-z][\w-]*)(?:\.[a-z][\w-]*)+$/);
    if (way && (way[1] === 'parent' || /^refs?$/.test(holding(model, el, way[1])?.coll.schema.fields.get(way[1])?.type))) try { return plainOf(evaluate(readExpr(model, v, own, el, coll, k), scopeFor(model, own, null, el)), to, model); } catch { return null; }
    if (!el || !/^[a-z][\w-]*$/.test(v)) return v;
    if (v === 'this') return own ? own.key || own.id : null;
    if (!to) return v;
    if (v === 'key' && !holding(model, el, 'key')) { let r = own; while (r && /^each-/.test(r.kind || r.coll.kind || '') && around(model, r)) r = around(model, r); return r ? r.key || r.id : null; }
    const r = holding(model, el, v), f = r?.coll.schema.fields.get(v);
    return !f || isList(f) || (r.coll === coll && v === k && r === own) ? v : boundValue(model, r, f) ?? (TYPES[f.type] === 'words' ? '' : null);
  };
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, here(k, v)]));
}

function bindsIn(model, root, { all } = recordsIn(model)) {
  const list = model.binds.map(({ el, rec, f }) => ({ el, rec, f }));
  if (root.querySelector('[data-marble-bind]')) for (const r of all) for (const el of r.el.querySelectorAll('[data-marble-bind]')) {
    const f = recordOf(model, el) === r ? r.coll.schema.fields.get(el.getAttribute('data-marble-bind')) : null;
    if (f) list.push({ el, rec: r, f });
  }
  return list;
}

function boundValue(model, rec, f) {
  const v = rec.values[f.name];
  if (!f.ast) return v;
  try { const w = calc(model, f.ast, rec); return w === null || w === false ? null : w === true ? '' : String(w); } catch { return null; }
}

const oneOfMany = (el, f) => el.type === 'checkbox' && el.hasAttribute('value') && /^(?:tags|refs|dates)$/.test(f?.type || '');
function showIn(el, v, f = null) {
  if (oneOfMany(el, f)) { const on = String(v ?? '').split(/\s+/).includes(el.getAttribute('value')); if (el.checked !== on) el.checked = on; }
  else if (el.type === 'checkbox') { if (el.checked !== (v !== null)) el.checked = v !== null; }
  else if (el.type === 'radio') { const on = (v ?? '') === el.value; if (el.checked !== on) el.checked = on; }
  else if (el.multiple && el.localName === 'select') { const on = new Set(String(v ?? '').split(/\s+/)); for (const o of el.options) if (o.selected !== on.has(o.value)) o.selected = on.has(o.value); }
  else { const want = f?.type === 'duration' && !/^(?:range|number)$/.test(el.type) && /^\d+(?:\.\d+)?$/.test(v ?? '') ? saySpan(+v) : v ?? ''; if (el.value !== want) el.value = want; }
}

function offer(model, el, f, rec = null) {
  if (el.localName !== 'select' || el.querySelector('option:not([data-marble-transient])')) return;
  let opts = f.options.map((o) => [o.value, o.label]);
  const target = (f.type === 'ref' || f.type === 'refs' || f.type === 'person') && f.of ? named(model, f.scope, f.of) : null;
  if (target) {
    const has = new Set(String(rec?.values[f.name] ?? '').split(/\s+/)), may = f.amongAst ? new Set(mayPoint(model, f, rec)) : null;
    opts = target.records.filter((x) => !may || may.has(x) || has.has(x.key) || has.has(x.id)).map((x) => [x.key || x.id, titleOf(x) || x.key || x.id]);
    if (!f.required && !el.multiple) opts.unshift(['', f.noneSays || '—']);
  }
  if (f.none && !target && !el.multiple) opts = [['', f.noneSays || '—'], ...opts];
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

function markBroken(model, r) {
  const says = [];
  for (const rule of r.coll.schema.rules) { if (rule.all) continue; try { if (broken(model, r.coll, rule.ast, r)) says.push(rule.says); } catch { /* reported by the check */ } }
  put(r.el, 'data-marble-broken', says.join(' · ') || null);
}
function markCannot(model, root) {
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
function shutFor(model, b, text) {
  const g = parseDo(text);
  if (g.many) return null;
  if (g.verb === 'add') { const coll = listFor(model, b, g.list), f = coll?.parentRec?.coll.schema.fields.get(coll.field); if (g.list && !coll) return `There is no list called ${g.list} here`; return f ? lockedNow(model, coll.parentRec, f) : null; }
  if (/^(?:set|toggle|cycle)$/.test(g.verb)) { for (const k of g.verb === 'set' ? Object.keys(g.values) : g.args.slice(0, 1)) { const r = holding(model, b, k), why = r && lockedNow(model, r, r.coll.schema.fields.get(k)); if (why) return why; } return null; }
  const r = recordOf(model, b), list = r?.coll.parentRec, f = list?.coll.schema.fields.get(r.coll.field);
  return f ? lockedNow(model, list, f) : null;
}
const same = (f, a, b) => { if (a === null || b === null || a === undefined || b === undefined || a === '' || b === '') return false; try { return f.type === 'duration' ? readSpan(a) === readSpan(b) : NUMERIC.has(f.type) ? +a === +b : false; } catch { return false; } };
function markPressed(model, b, text) {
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
function markUnseen(model) {
  const out = leftOut(model), at = model.root.ownerDocument?.activeElement ?? model.root.activeElement;
  for (const el of out) if (at && el.contains(at) && !el.hasAttribute('data-marble-unseen')) out.delete(el);
  for (const w of model.whens) if (!shownNow(model, w)) out.add(w.el);
  for (const el of model.root.querySelectorAll('[data-marble-unseen]')) if (!out.has(el)) el.removeAttribute('data-marble-unseen');
  for (const el of out) put(el, 'data-marble-unseen', '');
}
const put = (el, name, v) => { if (v === null) { if (el.hasAttribute(name)) el.removeAttribute(name); } else if (el.getAttribute(name) !== v) el.setAttribute(name, v); };

return { drawn, recordsIn, drawWorked, drawRows, drawEach, drawHeads, drawLists, arrange, styleValues, given, bindsIn, boundValue, showIn, offer, markBroken, markCannot, markUnseen, oneOfMany };
})();

const __m_preview = (() => {
const { calc, kindOf, NUMERIC, readModel, recordOf, KIND_DEF } = __m_core;
const { bindsIn, boundValue, drawWorked, markBroken, markCannot, markUnseen, offer, recordsIn, showIn } = __m_drawing;
const ID = 'data-marble-id', LAYER = 'data-marble-preview';
const SVG = 'http://www.w3.org/2000/svg';
const runs = (s) => { const t = (s.getAttribute('type') || '').trim().toLowerCase(); return !t || t === 'module' || /(java|ecma)script$/.test(t); };
const forCopy = (css) => String(css).replace(/:root\b/g, 'html');

const CSS = `
:host { all: initial; }
.view { position: fixed; inset: 0; overflow: hidden; pointer-events: none; }
.view > html { display: flow-root; position: relative; min-height: 100%; box-sizing: border-box; }
.view > html > head { display: none; }
.view *, .view *::before, .view *::after { animation-duration: 1ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; transition: none !important; caret-color: transparent !important; scroll-behavior: auto !important; }
`;

function previewer(kit) {
  const { doc, win } = kit;
  let host = null, shown = null;
  const LIGHT = () => (kit.colours ? kit.colours() : '');

  function root() {
    if (!host?.isConnected) {
      host = doc.createElement('div');
      host.setAttribute('data-marble-transient', '');
      host.setAttribute(LAYER, '');
      host.setAttribute('aria-hidden', 'true');
      host.inert = true;
      host.attachShadow({ mode: 'open' });
      kit.quiet(() => doc.documentElement.append(host));
    }
    return host.shadowRoot;
  }


  const cssOf = (owner, sheet) => {
    let rules = null;
    try { rules = sheet?.cssRules ?? null; } catch { return null; } // another site's
    const text = owner?.localName === 'style' ? owner.textContent : null;
    const css = text?.trim() ? text : rules ? [...rules].map((r) => r.cssText).join('\n') : text;
    return css === null || css === undefined ? null : forCopy(css);
  };
  function headCopy() {
    const head = doc.createElement('head');
    for (const n of doc.head?.querySelectorAll('style, link[rel~="stylesheet"]') ?? []) {
      if (n.sheet?.disabled) continue;
      const css = cssOf(n, n.sheet);
      let s;
      if (css === null) s = n.cloneNode(false);
      else { s = doc.createElement('style'); s.textContent = css; if (n.media) s.media = n.media; }
      if (n.id) s.id = n.id;
      if (n.hasAttribute(ID)) s.setAttribute(ID, n.getAttribute(ID));
      head.append(s);
    }
    return head;
  }
  function copyLive(from, to) {
    const a = [from, ...from.querySelectorAll('*')], b = [to, ...to.querySelectorAll('*')], after = [];
    if (a.length !== b.length) return after;
    for (let i = 0; i < a.length; i += 1) {
      const x = a[i], y = b[i];
      switch (x.localName) {
        case 'input': if (x.type !== 'file') { y.value = x.value; y.checked = x.checked; y.indeterminate = x.indeterminate; } break;
        case 'textarea': y.value = x.value; break;
        case 'select': for (let k = 0; k < x.options.length && k < y.options.length; k += 1) y.options[k].selected = x.options[k].selected; break;
        case 'canvas': try { if (x.width && x.height) y.getContext('2d')?.drawImage(x, 0, 0); } catch { /* a drawing that may not be read */ } break;
        case 'iframe': case 'object': case 'embed': after.push(() => { const box = doc.createElement('span'), r = x.getBoundingClientRect(), s = win.getComputedStyle(x); box.className = x.className; box.style.cssText = `${x.getAttribute('style') || ''};display:${s.display === 'inline' ? 'inline-block' : s.display};width:${r.width}px;height:${r.height}px;background:color-mix(in srgb, currentColor 8%, transparent)`; y.replaceWith(box); }); break;
        case 'video': case 'audio': y.removeAttribute('autoplay'); y.muted = true; break;
        case 'style': { const css = cssOf(x, x.sheet); if (css !== null) y.textContent = css; break; }
        case 'script': if (runs(x)) after.push(() => y.remove()); break;
        default:
      }
      if ((x.scrollTop || x.scrollLeft) && x !== from) { const t = x.scrollTop, l = x.scrollLeft; after.push(() => { (y.__marbleScroll = { t, l }); }); }
      if (x.hasAttribute('data-marble-panel') || x.hasAttribute('data-marble-people')) after.push(() => y.remove());
    }
    return after;
  }
  function bodyCopy() {
    const body = doc.body.cloneNode(true);
    for (const f of copyLive(doc.body, body)) f();
    return body;
  }

  class Copy {
    constructor() {
      this.view = doc.createElement('div');
      this.view.className = 'view';
      this.html = doc.createElement('html');
      for (const a of doc.documentElement.attributes) this.html.setAttribute(a.name, a.value);
      this.body = bodyCopy();
      this.html.append(headCopy(), this.body);
      this.view.append(this.html);
      this.html.style.width = `${doc.documentElement.clientWidth}px`;
      this.over = null;
      const look = win.getComputedStyle(doc.documentElement), own = win.getComputedStyle(doc.body);
      const clear = (c) => /rgba\(.*, 0\)|transparent/.test(c);
      this.view.style.colorScheme = own.colorScheme === 'normal' ? look.colorScheme : own.colorScheme;
      this.view.style.background = !clear(look.backgroundColor) ? look.backgroundColor : !clear(own.backgroundColor) ? own.backgroundColor : 'Canvas';
      this.scroll = doc.scrollingElement?.scrollTop ?? 0;
      this.changed = new Set(); // elements something was done to
    }
    q(id) { return id == null ? null : this.html.getAttribute(ID) === id ? this.html : this.html.querySelector(`[${ID}="${CSS_escape(id)}"]`); }
    run(op) {
      const el = this.q(op.id);
      const markup = (html, parent) => {
        const t = parent?.namespaceURI === SVG && parent.localName !== 'foreignObject' ? parent.cloneNode(false) : doc.createElement('template');
        t.innerHTML = html;
        const f = t.content ?? t;
        for (const n of f.querySelectorAll('script, iframe, object, embed')) if (n.localName !== 'script' || runs(n)) n.remove();
        for (const n of f.querySelectorAll('style')) n.textContent = forCopy(n.textContent);
        return [...f.childNodes];
      };
      switch (op.type) {
        case 'setAttr': if (!el) return false; if (op.value === null || op.value === undefined) el.removeAttribute(op.name); else el.setAttribute(op.name, op.value); break;
        case 'setText': if (!el) return false; el.replaceChildren(el.localName === 'style' ? forCopy(op.text) : op.text); break;
        case 'setInner': if (!el) return false; if (el.localName === 'style') el.textContent = forCopy(op.html); else el.replaceChildren(...markup(op.html, el)); break;
        case 'remove': if (!el) return false; if (el.parentElement) this.changed.add(el.parentElement); el.remove(); return true;
        case 'move': { const p = this.q(op.parentId), n = this.q(op.beforeId); if (!el || !p || el.contains(p)) return false; p.insertBefore(el, n?.parentNode === p ? n : null); break; }
        case 'insert': { const p = this.q(op.parentId), n = this.q(op.beforeId); if (!p) return false; for (const k of markup(op.html, p)) { p.insertBefore(k, n?.parentNode === p ? n : null); if (k.nodeType === 1) this.changed.add(k); } return true; }
        default: return true;
      }
      if (el) this.changed.add(el);
      return true;
    }
    runAll(ops) { for (const op of ops) { try { this.run(op); } catch { /* it has nowhere to go here either */ } } return this; }

    draw(before = null) {
      let model;
      try { model = readModel(this.html, { me: kit.me?.() ?? null }); } catch { return this; }
      this.model = model;
      const found = recordsIn(model);
      drawWorked(model, this.html, found);
      for (const { el, rec, f } of bindsIn(model, this.html, found)) { offer(model, el, f, rec); showIn(el, boundValue(model, rec, f)); }
      for (const r of found.all) markBroken(model, r);
      markCannot(model, this.html);
      markUnseen(model);
      if (before?.model) this.drawKinds(before);
      return this;
    }
    drawKinds(before) {
      const defs = new Map([...doc.querySelectorAll(KIND_DEF)].map((s) => [s.getAttribute('data-marble-defines'), s]));
      if (!defs.size) return;
      const reading = (page, el) => { const r = el && recordOf(page.model, el); if (!r) return null; const out = {}; for (const [k, f] of r.coll.schema.fields) { let v = r.values[k]; if (f.calc) { try { v = calc(page.model, f.ast, r); } catch { v = null; } } out[k] = f.type === 'toggle' ? v !== null : v === null || v === undefined ? null : NUMERIC.has(f.type) && !f.calc ? +v : v; } return out; };
      for (const el of this.html.querySelectorAll('[data-marble-kind]')) {
        const s = defs.get(el.getAttribute('data-marble-kind')), had = before.q(el.getAttribute(ID)), now = reading(this, el);
        if (!s || !now || JSON.stringify(now) === JSON.stringify(reading(before, had))) continue;
        const api = {
          root: el, get: (n) => now[n] ?? null, values: () => ({ ...now }), set: () => null, toggle: () => null,
          calc: (e) => { try { return calc(this.model, e, recordOf(this.model, el), null, el); } catch { return null; } },
          on: (fn) => { try { fn(api); } catch { /* as it was */ } return () => {}; },
          layer: (tag = 'div') => { let l = [...el.children].find((c) => c.hasAttribute('data-marble-layer')); if (!l) { l = doc.createElement(tag); l.setAttribute('data-marble-transient', ''); l.setAttribute('data-marble-layer', ''); el.append(l); } return l; },
        };
        try { new Function('part', 'root', s.textContent)(api, el); } catch { /* as it was */ }
      }
    }
    mount({ hidden = false } = {}) {
      const r = root();
      const style = doc.createElement('style');
      style.textContent = CSS + LIGHT();
      this.view.style.visibility = hidden ? 'hidden' : '';
      this.view.append(style);
      r.append(this.view);
      for (const el of this.html.querySelectorAll('*')) if (el.__marbleScroll) { el.scrollTop = el.__marbleScroll.t; el.scrollLeft = el.__marbleScroll.l; }
      if (this.changed.size) kit.fit?.(this.html, [...this.changed].filter((el) => this.html.contains(el)));
      this.view.scrollTop = this.scroll;
      return this;
    }
    rect(el) { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top + this.view.scrollTop, w: r.width, h: r.height }; }
    layer() {
      if (!this.over) { this.over = doc.createElement('div'); this.over.className = 'marble-over'; this.html.append(this.over); }
      return this.over;
    }
    bring(els, free = { top: 0, bottom: win.innerHeight }) {
      let rs = els.map((e) => e.getBoundingClientRect()).filter((r) => r.height || r.width);
      if (!rs.length) return;
      const right = free.right ?? win.innerWidth, over = Math.max(...rs.filter((r) => r.width < right * 0.9).map((r) => r.right), 0) - right + 12;
      const by = Math.min(over, Math.min(...rs.map((r) => r.left)) - 12);
      if (over > 12 && by > 0) { this.html.style.translate = `${-Math.round(by)}px 0`; rs = els.map((e) => e.getBoundingClientRect()).filter((r) => r.height || r.width); }
      const top = Math.min(...rs.map((r) => r.top)), first = rs.find((r) => r.top === top), h = free.bottom - free.top;
      if (rs.some((r) => r.top >= free.top && Math.min(r.bottom, r.top + h) <= free.bottom)) return;
      const to = this.view.scrollTop + top - free.top - Math.max(16, Math.min(h * 0.3, (h - first.height) / 2));
      const short = to - (this.view.scrollHeight - this.view.clientHeight);
      if (short > 0) this.html.style.marginBottom = `${Math.ceil(short)}px`;
      this.view.scrollTop = to;
    }
    remove() { this.view.remove(); }
  }

  const copy = () => new Copy();
  function show(page, { lit = [], free } = {}) {
    if (shown && shown !== page) shown.remove();
    shown = page;
    if (!page.view.isConnected) page.mount();
    page.view.style.visibility = '';
    if (lit.length) page.bring(lit, free);
    return page;
  }
  function hide() {
    shown?.remove(); shown = null;
    if (host) { const h = host; host = null; kit.quiet(() => h.remove()); }
  }
  return { copy, show, hide, get shown() { return shown; } };
}

const CSS_escape = (s) => String(s).replace(/["\\]/g, (c) => `\\${c}`);


function opsBetween(now, next, src) {
  const ops = [], idOf = (n) => n.getAttribute(ID);
  const kidsOf = (n) => [...n.children].filter((c) => !c.hasAttribute('data-marble-transient'));
  const loose = (n) => [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.data.trim()).join('');
  const later = [];
  const walk = (a, b) => {
    const id = idOf(a), x = src.shell(a), y = src.shell(b);
    for (const n of new Set([...x.keys(), ...y.keys()])) if (x.get(n) !== y.get(n) && n !== ID) ops.push({ type: 'setAttr', id, name: n, value: y.get(n) ?? null });
    if (src.inner(a) === src.inner(b)) return;
    const ka = kidsOf(a), kb = kidsOf(b);
    if (!kb.length && !ka.length) { ops.push({ type: 'setText', id, text: b.textContent }); return; }
    if (loose(a) !== loose(b) || loose(b) || [...ka, ...kb].some((k) => !idOf(k)) || /^(script|style)$/.test(a.localName)) { ops.push({ type: 'setInner', id, html: src.inner(b) }); return; }
    const here = new Map(ka.map((k) => [idOf(k), k])), there = new Set(kb.map(idOf));
    for (const k of ka) if (!there.has(idOf(k))) later.push({ type: 'remove', id: idOf(k) });
    const order = ka.map(idOf).filter((k) => there.has(k)), want = kb.map(idOf).filter((k) => here.has(k));
    const still = steady(order, want);
    let before = null;
    for (const k of [...kb].reverse()) {
      const kid = idOf(k);
      if (!here.has(kid)) ops.push(src.has(kid) ? { type: 'move', id: kid, parentId: id, beforeId: before } : { type: 'insert', parentId: id, beforeId: before, html: src.outer(k) });
      else if (!still.has(kid)) ops.push({ type: 'move', id: kid, parentId: id, beforeId: before });
      before = kid;
    }
    for (const k of kb) if (here.has(idOf(k))) walk(here.get(idOf(k)), k);
  };
  walk(now, next);
  return [...ops, ...later.filter((r) => !ops.some((o) => o.type === 'move' && o.id === r.id))];
}
function steady(order, want) {
  const at = new Map(want.map((k, i) => [k, i])), best = [], prev = new Map();
  for (const k of order) {
    let i = best.findIndex((x) => at.get(x) > at.get(k));
    if (i < 0) i = best.length;
    prev.set(k, best[i - 1] ?? null);
    best[i] = k;
  }
  const out = new Set();
  for (let k = best.at(-1) ?? null; k !== null; k = prev.get(k)) out.add(k);
  return out;
}
const nameOfKind = (el) => kindOf(el);

return { previewer, opsBetween, nameOfKind };
})();

const __m_diff = (() => {
const { diffWords } = __m_words;
const ID = 'data-marble-id', BOTH = 'data-marble-both';
const idOf = (el) => el?.getAttribute?.(ID) ?? null;
const words = (el) => { const c = el.cloneNode(true); for (const t of c.querySelectorAll('[data-marble-transient]')) if (!t.hasAttribute('data-marble-drawn')) t.remove(); return c.textContent; };
const topIds = (html) => { const t = document.createElement('template'); t.innerHTML = html; return [...t.content.children].map(idOf).filter(Boolean); };
const named = (el) => [...el.querySelectorAll(`[${ID}]`)];
const PLACE = /^(left|top|right|bottom|inset|translate|transform|--x|--y|--left|--top)$/, SIZE = /^(width|height|min-width|min-height|max-width|max-height|inline-size|block-size|--w|--h|--width|--height|flex|flex-basis|grid-column|grid-row|grid-area)$/;
const styleOf = (s) => new Map(String(s ?? '').split(/;(?![^(]*\))/).map((d) => { const i = d.indexOf(':'); return i < 0 ? null : [d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()]; }).filter(Boolean));
const styleDiff = (a, b) => { const x = styleOf(a), y = styleOf(b); return [...new Set([...x.keys(), ...y.keys()])].filter((k) => x.get(k) !== y.get(k)); };

function differences(A, B, ops, kept = () => true) {
  const out = [], done = new Set();
  const say = (kind, id, more = {}) => { const key = `${kind} ${id}`; if (done.has(key)) return; done.add(key); out.push({ kind, id, a: A.q(id), b: B.q(id), ...more }); };
  const under = (set, el) => { for (let n = el?.parentElement; n; n = n.parentElement) if (set.has(idOf(n))) return true; return false; };
  const came = new Set(), went = new Set();
  const inside = (id, a, b) => {
    const na = named(a).filter((e) => !e.closest('[data-marble-transient]')), nb = named(b).filter((e) => !e.closest('[data-marble-transient]'));
    const ia = new Set(na.map(idOf)), ib = new Set(nb.map(idOf)), same = nb.filter((e) => ia.has(idOf(e)));
    if (!na.length && !nb.length) { if (a.children.length + b.children.length < 3 || words(a) !== words(b)) say(rich(a) || rich(b) ? 'remade' : 'words', id); else say('remade', id); return; }
    if (same.length < Math.max(na.length, nb.length) * 0.5) { say('remade', id); return; }
    for (const e of nb) if (!ia.has(idOf(e)) && !under(came, e)) { if (A.q(idOf(e))) say('moved', idOf(e)); else { came.add(idOf(e)); say('added', idOf(e)); } }
    for (const e of na) if (!ib.has(idOf(e)) && !under(went, e) && !B.q(idOf(e))) { went.add(idOf(e)); say('removed', idOf(e)); }
    for (const e of same) {
      const x = A.q(idOf(e));
      for (const n of new Set([...x.getAttributeNames(), ...e.getAttributeNames()])) if (x.getAttribute(n) !== e.getAttribute(n)) attr(idOf(e), n);
      if (!e.querySelector(`[${ID}]`) && !x.querySelector(`[${ID}]`) && words(x) !== words(e)) say(rich(x) || rich(e) ? 'remade' : 'words', idOf(e));
    }
  };
  const rich = (el) => [...el.children].some((c) => !c.hasAttribute('data-marble-transient') && !/^(b|strong|i|em|a|span|mark|code|br|u|s|small|sub|sup)$/.test(c.localName));
  const attr = (id, name) => {
    const n = String(name).toLowerCase(), a = A.q(id), b = B.q(id);
    if (!a || !b || n === BOTH || n === ID || a.getAttribute(n) === b.getAttribute(n) || (!kept(a, n) && !kept(b, n)) || (!kept(a, n) && !b.hasAttribute(n)) || (!kept(b, n) && !a.hasAttribute(n))) return;
    if (/^(contenteditable|draggable|spellcheck|data-marble-(drawn|form|eased|column|broken|cannot|ranged))$/.test(n)) return;
    if (n === 'style') {
      const p = styleDiff(a.getAttribute('style'), b.getAttribute('style'));
      if (p.length) say(p.every((k) => PLACE.test(k) || SIZE.test(k)) ? (p.some((k) => SIZE.test(k)) ? 'resized' : 'moved') : 'restyled', id, { of: p });
    } else if (n === 'data-marble-part') say('fields', id);
    else if (n.startsWith('data-') || /^(value|checked|open|hidden)$/.test(n)) say('value', id, { of: n, was: a.getAttribute(n), is: b.getAttribute(n) });
    else say('restyled', id, { of: [n] });
  };
  for (const op of ops) {
    if (op.type === 'insert') { for (const id of topIds(op.html)) if (B.q(id) && !A.q(id) && !under(came, B.q(id))) { came.add(id); say('added', id); } continue; }
    const a = A.q(op.id), b = B.q(op.id);
    if (a && !b) { if (!under(went, a)) { went.add(op.id); say('removed', op.id); } continue; }
    if (!a && b) { if (!under(came, b)) { came.add(op.id); say('added', op.id); } continue; }
    if (!a || !b) continue;
    if (/^(style|script)$/.test(b.localName)) { say(b.localName === 'style' ? 'sheet' : 'script', op.id); continue; }
    if (op.type === 'move') { const sib = (el) => { let n = el.nextElementSibling; while (n && !idOf(n)) n = n.nextElementSibling; return idOf(n); }; if (idOf(a.parentElement) !== idOf(b.parentElement) || sib(a) !== sib(b)) say('moved', op.id, { stood: true }); }
    else if (op.type === 'setAttr') attr(op.id, op.name);
    else if (op.type === 'setText') { if (words(a) !== words(b)) say('words', op.id); }
    else if (op.type === 'setInner') inside(op.id, a, b);
  }
  const list = out.filter((d) => d.kind === 'added' || d.kind === 'removed' || !(under(came, d.b) || under(went, d.a) || came.has(d.id) || went.has(d.id)));
  const seen = follows(A, B);
  for (const d of list) if (d.kind === 'value') { const own = d.b, field = d.of.replace(/^data-/, ''); d.at = seen.filter((s) => own.contains(s.b) && s.name === field); if (!d.at.length) d.at = seen.filter((s) => own.contains(s.b) && s.near === d.id && !s.calc); for (const s of d.at) s.said = true; }
  const said = list.filter((d) => !['value', 'moved', 'resized', 'restyled', 'fields', 'sheet', 'script'].includes(d.kind)).map((d) => d.b).filter(Boolean);
  for (const s of seen) if (!s.said && !said.some((e) => e.contains(s.b))) list.push({ kind: 'follow', id: idOf(s.b.closest(`[${ID}]`)), a: s.a, b: s.b, at: [s] });
  return list;
}

function follows(A, B) {
  const read = (P) => {
    const m = new Map(), n = new Map();
    const put = (el, what, v) => { const by = el.closest(`[${ID}]`), key = `${idOf(by)} ${what}`, i = n.get(key) ?? 0; n.set(key, i + 1); m.set(`${key} ${i}`, { el, v, near: idOf(by) }); };
    for (const el of P.html.querySelectorAll('[data-marble-drawn]')) put(el, 'drawn', el.textContent);
    for (const el of P.html.querySelectorAll('input, select, textarea')) put(el, 'control', el.type === 'checkbox' || el.type === 'radio' ? (el.checked ? 'on' : 'off') : el.localName === 'select' ? [...el.selectedOptions].map((o) => o.textContent.trim()).join(', ') : el.value);
    return m;
  };
  const a = read(A), out = [];
  for (const [k, y] of read(B)) {
    const x = a.get(k);
    if (!x || x.v === y.v || y.el.closest('[data-marble-preview], .marble-over')) continue;
    const holder = y.el.hasAttribute('data-marble-drawn') ? y.el.parentElement : y.el;
    out.push({ a: x.el, b: y.el, was: x.v, is: y.v, near: y.near, control: !y.el.hasAttribute('data-marble-drawn'), calc: holder.hasAttribute('data-marble-calc') || holder.localName === 'output', name: holder.getAttribute('data-marble-field') || holder.getAttribute('data-marble-bind') || holder.getAttribute('data-marble-show') || null });
  }
  return out;
}


const DIFF_CSS = `
ins.marble-new, del.marble-old { all: unset; }
ins.marble-new { background: color-mix(in srgb, var(--marble-tone) 20%, transparent); box-shadow: 0 0 0 1px color-mix(in srgb, var(--marble-tone) 20%, transparent); border-radius: 2px; }
del.marble-old { text-decoration: line-through; opacity: .62; margin-inline-end: .3em; }
del.marble-old.marble-tight { margin-inline-end: 0; }
.marble-lit { outline: 1.5px solid var(--marble-tone) !important; outline-offset: 2px; }
.marble-came { outline: 1.5px solid var(--marble-tone) !important; outline-offset: 1px; background-color: color-mix(in srgb, var(--marble-tone) 9%, transparent) !important; }
.marble-ghost { opacity: .5 !important; outline: 1.5px dashed color-mix(in srgb, currentColor 60%, transparent) !important; outline-offset: 1px; }
.marble-gone, .marble-gone * { text-decoration: line-through !important; }
.marble-over { position: absolute; inset: 0; pointer-events: none; z-index: 2147483000; }
.marble-over i { position: absolute; box-sizing: border-box; border: 1.5px dashed color-mix(in srgb, currentColor 55%, transparent); border-radius: 3px; }
.marble-over i.gap { border: 0; background: var(--marble-tone); border-radius: 1px; }
.marble-over b { position: absolute; font: 500 11.5px/1 system-ui, sans-serif; padding: 3px 6px; border-radius: 5px; background: Canvas; color: CanvasText; border: 1px solid color-mix(in srgb, CanvasText 22%, transparent); white-space: nowrap; }
`;

const likeness = (el) => { const c = el.cloneNode(true), q = 'input, select, textarea', a = [el, ...el.querySelectorAll(q)], b = [c, ...c.querySelectorAll(q)]; a.forEach((x, i) => { if (!x.matches(q)) return; b[i].checked = x.checked; if (x.type !== 'file') b[i].value = x.value; }); return c; };
const strip = (el) => { for (const n of [el, ...el.querySelectorAll(`[${ID}]`)]) n.removeAttribute(ID); el.removeAttribute('id'); return el; };

function drawWords(el, was, is, mode) {
  const drawnIn = [...el.children].find((c) => c.hasAttribute('data-marble-drawn')), into = drawnIn ?? el;
  const doc = el.ownerDocument, lit = [], out = [];
  let at = 0;
  const parts = drawnIn && (was.length < 24 || is.length < 24) && !/\s/.test(was.trim() + is.trim()) ? [[0, was.length, 0, is.length]] : diffWords(was, is);
  const tag = (name, cls, t) => { const n = doc.createElement(name); n.className = cls; n.textContent = t; return n; };
  for (const [as, ae, bs, be] of parts) {
    out.push(is.slice(at, bs));
    if (mode === 'both' && ae > as) { const old = tag('del', `marble-old${be > bs && !/\s$/.test(was.slice(as, ae)) ? '' : ' marble-tight'}`, was.slice(as, ae)); out.push(old); lit.push(old); }
    if (be > bs) { const n = tag('ins', 'marble-new', is.slice(bs, be)); out.push(n); lit.push(n); }
    at = be;
  }
  out.push(is.slice(at));
  into.replaceChildren(...out.filter((x) => x !== ''));
  return lit;
}

function drawDiff(A, B, list, { mode = 'both', tone = 'currentColor' } = {}) {
  const lit = [], over = B.layer(), doc = B.html.ownerDocument;
  B.html.style.setProperty('--marble-tone', tone);
  const big = (r) => r.h > B.view.clientHeight * 0.7;
  const box = (r, cls = '') => { const i = doc.createElement('i'); i.className = cls; i.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`; over.append(i); return i; };
  const cap = (el, text) => {
    const r = B.rect(el), b = doc.createElement('b');
    b.textContent = text;
    over.append(b);
    const w = b.offsetWidth, inside = el.matches('input') && w + String(el.value).length * 8.5 + 11 < r.w;
    b.style.cssText = inside ? `left:${r.x + r.w - w - 5}px;top:${r.y + r.h / 2 - b.offsetHeight / 2}px` : `left:${Math.max(2, r.x)}px;top:${Math.max(2, r.y - 21)}px`;
    return b;
  };
  const ghost = (d, cls, beside = null) => {
    const up = beside?.parentElement ?? B.q(idOf(d.a.parentElement?.closest(`[${ID}]`)));
    if (!up) return null;
    const g = strip(likeness(d.a));
    g.classList.add('marble-ghost', ...cls);
    if (beside) { up.insertBefore(g, beside); return g; }
    let n = d.a.nextElementSibling;
    while (n && !(idOf(n) && B.q(idOf(n))?.parentElement === up && !list.some((x) => x.kind === 'moved' && x.id === idOf(n)))) n = n.nextElementSibling;
    up.insertBefore(g, n ? B.q(idOf(n)) : null);
    return g;
  };
  const value = (s) => {
    if (s.control) { s.b.classList.add('marble-lit'); lit.push(s.b); if (mode === 'both' && !/^(on|off)$/.test(s.was)) cap(s.b, `was ${s.was || 'empty'}`); return; }
    lit.push(...drawWords(s.b.parentElement, s.was, s.is, mode));
  };
  const last = [];
  for (const d of list) {
    if (d.kind === 'words') lit.push(...(B.html.contains(d.b) ? drawWords(d.b, words(d.a), words(d.b), mode) : []));
    else if (d.kind === 'value') { if (d.at.length) d.at.forEach(value); else if (d.b.getClientRects().length) { d.b.classList.add('marble-lit'); lit.push(d.b); } }
    else if (d.kind === 'follow') last.push(d);
    else if (d.kind === 'added') { d.b.classList.add('marble-came'); lit.push(d.b); }
    else if (d.kind === 'removed') {
      if (mode === 'both') { const g = ghost(d, ['marble-gone']); if (g) lit.push(g); } else {
        const near = (way) => { for (let n = d.a[way]; n; n = n[way]) { const e = idOf(n) && B.q(idOf(n)); if (e?.getClientRects().length) return B.rect(e); } return null; };
        const next = near('nextElementSibling'), prev = near('previousElementSibling'), was = A.rect(d.a), up = B.q(idOf(d.a.parentElement?.closest(`[${ID}]`)));
        const beside = (r) => r && Math.abs(r.y - was.y) < 4 && (r.x + r.w <= was.x + 1 || r.x >= was.x + was.w - 1);
        const r = beside(prev) ? { x: prev.x + prev.w + 4, y: prev.y, w: 2, h: prev.h } : beside(next) ? { x: next.x - 6, y: next.y, w: 2, h: next.h } : next ? { x: next.x, y: next.y - 1, w: next.w, h: 2 } : up ? (({ x, y, w, h }) => ({ x, y: y + h - 1, w, h: 2 }))(B.rect(up)) : null;
        if (r?.w && r.h) lit.push(box(r, 'gap'));
      }
    } else if (d.kind === 'moved') {
      if (mode === 'both') { const r = A.rect(d.a); if (d.stood && !big(r)) { const g = ghost(d, []); if (g) lit.push(g); } else box(r); }
      d.b.classList.add('marble-lit'); lit.unshift(d.b);
    } else if (d.kind === 'resized') {
      if (mode === 'both') { const a = A.rect(d.a), b = B.rect(d.b); box({ x: b.x + (Math.abs(a.x - b.x) < 2 ? 0 : a.x - b.x), y: b.y, w: a.w, h: a.h }); }
      d.b.classList.add('marble-lit'); lit.push(d.b);
    } else if (d.kind === 'restyled' || d.kind === 'remade' || d.kind === 'fields') {
      const r = B.rect(d.b);
      if (!r.w && !r.h) continue;
      const out = /absolute|fixed/.test(d.b.ownerDocument.defaultView.getComputedStyle(d.b).position);
      if (mode === 'both' && !big(A.rect(d.a)) && !out && d.kind !== 'fields') { const g = ghost(d, [], d.b); if (g) { lit.push(g); last.push({ kind: 'names', g, b: d.b }); } }
      d.b.classList.add('marble-lit'); lit.push(d.b);
    }
  }
  for (const d of last) if (d.kind === 'follow') value(d.at[0]);
  for (const d of last) if (d.kind === 'names') { cap(d.g, 'Before'); cap(d.b, 'After'); }
  return lit;
}

function drawBefore(A, list, { tone = 'currentColor' } = {}) {
  A.html.style.setProperty('--marble-tone', tone);
  const lit = [];
  for (const d of list) for (const el of d.kind === 'value' && d.at.length ? d.at.map((s) => (s.control ? s.a : s.a.parentElement)) : [d.a]) if (el && el.getClientRects?.().length && d.kind !== 'follow') { el.classList.add('marble-lit'); lit.push(el); }
  return lit;
}

return { differences, drawDiff, drawBefore, DIFF_CSS };
})();

const __m_marks = (() => {
const { diffWords, short } = __m_words;
const { labelOf } = __m_decl;
const ID = 'data-marble-id';
function schemeOf(doc, win) {
  const of = (el) => win.getComputedStyle(el), said = [doc.body, doc.documentElement].map((e) => of(e).colorScheme).find((c) => c && c !== 'normal');
  if (said) return /dark/.test(said) && (!/light/.test(said) || win.matchMedia?.('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  for (const e of [doc.body, doc.documentElement]) {
    const c = of(e).backgroundColor.match(/^(rgba?|color)\(\s*(?:srgb )?([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/);
    if (!c || c[5] === '0') continue;
    const [r, g, b] = c.slice(2, 5).map((n) => Number(n) / (c[1] === 'color' ? 1 : 255));
    return r * 0.21 + g * 0.72 + b * 0.07 < 0.4 ? 'dark' : 'light';
  }
  return 'light';
}
const TONE = { agent: ['#6d55d4', '#ab9bf2'], person: ['#3f6b94', '#9dc0dc'], self: ['#6b6b6b', '#a8a8a8'] };
const tones = (scheme) => Object.entries(TONE).map(([n, c]) => `--marble-${n}: ${c[scheme === 'dark' ? 1 : 0]};`).join(' ');
const toneOf = (rel) => `var(--marble-${rel === 'agent' ? 'agent' : rel === 'self' ? 'self' : 'person'})`;

const CSS = `
:host { all: initial; position: fixed; inset: 0; z-index: 2147482450; pointer-events: none; font: 13px/1.35 system-ui, sans-serif; color: CanvasText; }
* { box-sizing: border-box; }
.mk { position: absolute; inset: 0; transition: opacity .16s; }
.mk.out { opacity: 0; }
.mk[data-rel=agent] { --t: var(--marble-agent); } .mk[data-rel=person] { --t: var(--marble-person); } .mk[data-rel=self] { --t: var(--marble-self); }
.mk > i { position: absolute; }
.frame { border: 1.5px solid var(--t); border-radius: 5px; }
.frame.dash { border-style: dashed; opacity: .6; }
.frame.new { background: color-mix(in srgb, var(--t) 8%, transparent); }
.line { background: var(--t); border-radius: 2px; }
.caret { background: var(--t); width: 1.5px; }
.corner { width: 9px; height: 9px; border: 0 solid var(--t); }
.who { display: grid; place-items: center; min-width: 15px; height: 15px; padding: 0 3px; border-radius: 8px; background: var(--t); color: Canvas; font: 600 9.5px/1 system-ui, sans-serif; font-style: normal; }
.old { padding: 0 4px; border-radius: 4px; background: Canvas; color: CanvasText; border: 1px solid color-mix(in srgb, CanvasText 18%, transparent); font: 11px/13px system-ui, sans-serif; font-style: normal; white-space: nowrap; max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
.old s { opacity: .7; }
@media (prefers-reduced-motion: reduce) { .mk { transition: none; } }
`;
const LETTERS = (scheme) => Object.entries(TONE).map(([n, c]) => `::highlight(marble-${n}) { background-color: color-mix(in srgb, ${c[scheme === 'dark' ? 1 : 0]} ${n === 'self' ? 16 : scheme === 'dark' ? 34 : 24}%, transparent); }`).join('\n');
const STAY = { words: 2600, value: 2800, row: 2200, gap: 2000, moved: 1300, hand: 900, look: 2600, made: 3000, sum: 2600 };

function layerFor(kit) {
  const { doc, win } = kit;
  let host = null;
  const parts = new Set(); // whoever has something in it: the last one out takes it down
  function root() {
    if (!host?.isConnected) {
      host = doc.createElement('div');
      host.setAttribute('data-marble-transient', '');
      host.setAttribute('data-marble-people', '');
      host.attachShadow({ mode: 'open' });
      const s = doc.createElement('style');
      s.textContent = CSS + (kit.css ?? '');
      host.shadowRoot.append(s);
      L.look();
      kit.quiet(() => doc.documentElement.append(host));
    }
    return host.shadowRoot;
  }
  const L = {
    get host() { return host; },
    look() { if (!host) return; const is = schemeOf(doc, win); if (host.dataset.look === is) return; host.dataset.look = is; host.style.cssText = `color-scheme: ${is}; ${tones(is)}`; },
    add(el) { root().append(el); parts.add(el); return el; },
    drop(el) { if (!el) return; el.remove(); parts.delete(el); if (!parts.size && host) { const h = host; host = null; kit.quiet(() => h.remove()); } },
    make(tag, cls = '', text = null) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== null) e.textContent = text; return e; },
    seen(el) {
      if (!el?.isConnected) return null;
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return null;
      let top = Math.max(0, r.top), bottom = Math.min(win.innerHeight, r.bottom), left = Math.max(0, r.left), right = Math.min(win.innerWidth, r.right);
      for (let n = el.parentElement; n && n !== doc.body && n !== doc.documentElement; n = n.parentElement) {
        const s = win.getComputedStyle(n);
        if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
        const q = n.getBoundingClientRect();
        top = Math.max(top, q.top); bottom = Math.min(bottom, q.bottom); left = Math.max(left, q.left); right = Math.min(right, q.right);
      }
      if (bottom - top < Math.min(8, r.height || 1) || right - left < Math.min(8, r.width || 1)) return null;
      return { x: r.left, y: r.top, w: r.width, h: r.height, top, bottom, left, right };
    },
    taken(x, y) {
      const el = doc.elementFromPoint(x, y);
      if (!el || el === doc.documentElement || el === doc.body) return false;
      if (/^(input|button|select|textarea|img|video|canvas|summary)$/.test(el.localName) || el.namespaceURI === 'http://www.w3.org/2000/svg') return true;
      for (const n of el.childNodes) {
        if (n.nodeType !== 3 || !n.data.trim()) continue;
        const r = doc.createRange(); r.selectNodeContents(n);
        for (const q of r.getClientRects()) if (x >= q.left - 1 && x <= q.right + 1 && y >= q.top && y <= q.bottom) return true;
      }
      return false;
    },
    free(x, y, w, h, others = []) {
      if (x < 2 || y < 2 || x + w > win.innerWidth - 2 || y + h > win.innerHeight - 2) return false;
      if (others.some((o) => x < o.x + o.w && x + w > o.x && y < o.y + o.h && y + h > o.y)) return false;
      const nx = Math.max(1, Math.ceil(w / 14)), ny = Math.max(1, Math.ceil(h / 9));
      for (let i = 0; i <= nx; i += 1) for (let j = 0; j <= ny; j += 1) if (L.taken(x + (w * i) / nx, y + (h * j) / ny)) return false;
      return true;
    },
    room(t, w, h, others = [], reach = 60) {
      const asked = new Map(), hand = doc.activeElement?.matches('[contenteditable], input, textarea') ? doc.activeElement.getBoundingClientRect() : null;
      const taken = (x, y) => { const i = Math.round(x / 7), j = Math.round(y / 5), k = i * 100000 + j; if (!asked.has(k)) asked.set(k, L.taken(i * 7, j * 5)); return asked.get(k); };
      const free = (x, y) => {
        if (x < 4 || y < 2 || x + w > win.innerWidth - 4 || y + h > win.innerHeight - 2) return false;
        if (others.some((o) => x < o.x + o.w + 2 && x + w + 2 > o.x && y < o.y + o.h + 2 && y + h + 2 > o.y)) return false;
        if (hand && x < hand.right && x + w > hand.left && y < hand.bottom && y + h > hand.top) return false;
        for (let i = 0, nx = Math.ceil(w / 7); i <= nx; i += 1) for (let j = 0, ny = Math.ceil(h / 5); j <= ny; j += 1) if (taken(x + (w * i) / nx, y + (h * j) / ny)) return false;
        return true;
      };
      const mid = t.y + Math.min(t.h, 60) / 2 - h / 2, spots = [[t.x + t.w + 6, mid, 0], [t.x - w - 6, mid, 6]];
      const from = Math.max(4, t.x - 40), to = Math.min(win.innerWidth - w - 4, t.x + Math.max(t.w, 60)), step = Math.max(12, (to - from) / 40);
      for (let d = 1; d <= reach; d += 3) for (const y of [t.y + t.h + d, t.y - h - d]) {
        for (let x = from; x <= to; x += step) spots.push([x, y, 2 + d * 2 + (y < t.y ? 2 : 0) + Math.min(Math.abs(x - t.x), Math.abs(x + w - t.x - t.w)) / 24]);
        spots.push([t.x + t.w - w, y, 2 + d * 2], [t.x, y, 2.5 + d * 2]);
      }
      if (t.h > h + 4 || t.w > w * 2) for (let x = from; x <= to; x += step) spots.push([x, mid, 3 + Math.min(Math.abs(x - t.x), Math.abs(x + w - t.x - t.w)) / 24]);
      for (const [x, y, far] of spots.sort((p, q) => p[2] - q[2])) if (free(x, y)) return { x, y, w, h, far };
      return null;
    },
  };
  return L;
}

const wordsOf = (el) => { let s = ''; for (const n of textNodes(el)) s += n.data; return s; };
function* textNodes(el) {
  for (const n of el.childNodes) {
    if (n.nodeType === 3) yield n;
    else if (n.nodeType === 1 && !n.hasAttribute('data-marble-transient')) yield* textNodes(n);
  }
}
function rangeIn(el, from, to) {
  const r = el.ownerDocument.createRange();
  let at = 0, open = false;
  for (const n of textNodes(el)) {
    const end = at + n.data.length;
    if (!open && from <= end) { r.setStart(n, Math.max(0, from - at)); open = true; }
    if (open && to <= end) { r.setEnd(n, Math.max(0, to - at)); return r; }
    at = end;
  }
  return null;
}

function marker(kit, L) {
  const { doc, win } = kit;
  const marks = new Map();
  let words = [], running = false, style = null, before = null;
  const M = { level: 'all', folded: new Set(), onUnseen: null };

  const now = () => win.performance.now();
  const byId = (id) => kit.host()?.byId(id) ?? null;
  const relOf = (e) => (e.mine ? 'self' : e.by === 'person' || e.by === 'page' ? 'person' : 'agent');
  const nameOf = (e) => e.who || (/^agent:/.test(e.by ?? '') ? labelOf(e.by.slice(6)) : e.by === 'outside' ? 'Something outside this page' : e.by === 'agent' ? 'An agent' : 'Someone');
  const keyOf = (e) => `${relOf(e)} ${e.who || (relOf(e) === 'agent' ? e.by : e.client) || ''}`;
  M.nameOf = nameOf; M.relOf = relOf; M.keyOf = keyOf;
  M.letterOf = (name) => ([...String(name).trim()][0] ?? '?').toUpperCase();


  const shownIn = (el) => {
    const out = [];
    for (const n of [el, ...el.querySelectorAll('[data-marble-drawn], input, select, textarea')].slice(0, 60)) {
      if (n.hasAttribute('data-marble-drawn')) out.push({ el: n.parentElement, v: n.textContent });
      else if (/^(input|select|textarea)$/.test(n.localName)) out.push({ el: n, v: n.type === 'checkbox' || n.type === 'radio' ? (n.checked ? 'on' : 'off') : n.localName === 'select' ? n.selectedOptions[0]?.textContent.trim() ?? '' : n.value });
    }
    return out;
  };
  M.landing = (d) => {
    before = d.ops.map((op) => {
      const el = op.id ? byId(op.id) : null;
      if (!el || op.look) return null;
      if (op.type === 'setAttr' && /^(data-|value$|checked$)/.test(op.name) && !op.name.startsWith('data-marble-')) return { shown: shownIn(el), v: el.getAttribute(op.name) };
      if (op.type === 'setText') return { words: wordsOf(el) };
      if (op.type === 'setInner') return { words: wordsOf(el), named: Boolean(el.querySelector(`[${ID}]`)) };
      if (op.type === 'move') return { r: L.seen(el) };
      if (op.type === 'setAttr' && op.name === 'style') { const r = el.getBoundingClientRect(); return { r: { x: r.left, y: r.top, w: r.width, h: r.height } }; }
      if (op.type === 'remove') { let n = el.nextElementSibling; while (n && !n.hasAttribute(ID)) n = n.nextElementSibling; let p = el.previousElementSibling; while (p && !p.hasAttribute(ID)) p = p.previousElementSibling; return { r: L.seen(el), next: n, prev: p, up: el.parentElement }; }
      return null;
    });
  };
  M.landed = (d) => {
    const had = before; before = null;
    if (M.level === 'off') return;
    win.requestAnimationFrame(() => win.requestAnimationFrame(() => { for (const [i, op] of d.ops.entries()) if (!d.was || d.was[i] !== null || op.type === 'insert' || op.type === 'move') one(d, op, had?.[i] ?? null); run(); }));
  };
  function one(d, op, had) {
    if (op.look || op.type === 'assignId') return;
    const rel = relOf(d), by = keyOf(d), name = nameOf(d);
    const el = byId(op.type === 'insert' ? (op.html.match(/data-marble-id="([^"]+)"/)?.[1] ?? null) : op.id);
    if (op.type === 'setAttr' && op.name.startsWith('data-marble-') && op.name !== 'data-marble-part') return;
    if (/^(style|script|head|html|body|title|meta|link)$/.test((el ?? had?.up)?.localName ?? '') && op.type !== 'remove') { if (el?.localName === 'style') M.onUnseen?.(d); return; }
    const put = (id, form, target, more = {}) => {
      if (!target || !(form === 'gap' ? more.at : L.seen(target))) { M.onUnseen?.(d); return; }
      if (M.folded.has(by) || (M.level === 'near' && !near(target))) { M.onUnseen?.(d); return; }
      const m = marks.get(id) ?? { id, born: now(), nodes: new Map() };
      if (m.node && m.form !== form) { L.drop(m.node); m.nodes.clear(); m.node = null; }
      Object.assign(m, { form, rel, by, name, el: target, last: now(), back: Boolean(d.back), ...more });
      if (!m.node) { m.node = L.add(L.make('div', 'mk')); m.node.dataset.form = form; }
      m.node.dataset.rel = rel; m.node.classList.remove('out'); m.dying = 0;
      m.node.setAttribute('aria-hidden', 'true');
      marks.set(id, m);
    };
    if (op.type === 'setText' || (op.type === 'setInner' && !had?.named && !/data-marble-id/.test(op.html))) {
      if (!el || !had) return;
      const is = wordsOf(el), hs = diffWords(had.words, is);
      if (!hs.length) return;
      if (M.level !== 'off' && !M.folded.has(by) && L.seen(el)) for (const [, , a, b] of hs) if (b > a) {
        const l = words.at(-1);
        if (l && l.el === el && l.by === by && a <= l.b + 1 && b >= l.a && now() - l.t < 1500) { l.a = Math.min(l.a, a); l.b = Math.max(l.b, b); l.t = now(); } else words.push({ el, a, b, by, rel, t: now() });
      }
      put(`words ${by}`, 'words', el, { at: hs.at(-1)[3] });
    } else if (op.type === 'setInner') put(`made ${op.id}`, 'made', el);
    else if (op.type === 'insert') put(`row ${idOf(el)}`, 'row', el);
    else if (op.type === 'remove') { if (had?.r) put(`gap ${op.id}`, 'gap', had.up, { at: had }); else M.onUnseen?.(d); } else if (op.type === 'move') put(`moved ${op.id}`, 'moved', el, { from: had?.r ?? null });
    else if (op.type === 'setAttr' && op.name === 'style') {
      const r = el?.getBoundingClientRect(), was = had?.r, geo = r && was && (Math.abs(r.left - was.x) > 1 || Math.abs(r.top - was.y) > 1 || Math.abs(r.width - was.w) > 1 || Math.abs(r.height - was.h) > 1);
      put(`${geo ? 'hand' : 'look'} ${op.id}`, geo ? 'hand' : 'look', el);
    } else if (op.type === 'setAttr' && had?.shown) {
      const is = shownIn(el), diff = is.filter((s) => { const x = had.shown.find((y) => y.el === s.el); return x && x.v !== s.v; });
      const own = diff.filter((s) => { const f = s.el.getAttribute('data-marble-field') || s.el.getAttribute('data-marble-bind') || s.el.getAttribute('data-marble-show'); return f && `data-${f}` === op.name; });
      const at = (own.length ? own : diff)[0], id = `value ${op.id} ${op.name}`, m = marks.get(id);
      const n = Number(op.value) - Number(had.v);
      if (op.sum && Number.isFinite(n) && at) { const all = new Set([...(m?.form === 'sum' && !m.dying ? m.all : []), name]); put(id, 'sum', at.el, { all, n: (m?.form === 'sum' && !m.dying ? m.n : 0) + n }); return; }
      if (at) put(id, 'value', at.el, { was: m && !m.dying ? m.was : had.shown.find((y) => y.el === at.el).v, is: at.v }); else put(`look ${op.id}`, 'look', el);
    } else if (op.type === 'setAttr' && el) put(`look ${op.id}`, 'look', el);
  }
  const idOf = (el) => el?.getAttribute(ID) ?? null;
  function near(el) {
    const a = doc.activeElement;
    if (!a || a === doc.body) return false;
    if (a.contains(el) || el.contains(a)) return true;
    const p = a.closest('[data-marble-part], li, tr, section'), x = a.getBoundingClientRect(), y = el.getBoundingClientRect();
    return Boolean(p?.contains(el)) || (Math.abs(x.top - y.top) < 160 && Math.abs(x.left - y.left) < 400);
  }

  M.working = (who, ids) => {
    const id = `work ${keyOf(who)}`, el = ids.map(byId).find((e) => e && L.seen(e));
    if (!el || M.level !== 'all' || M.folded.has(keyOf(who)) || relOf(who) === 'self') { unmark(id); return; }
    const m = marks.get(id) ?? { id, born: now(), nodes: new Map(), node: L.add(L.make('div', 'mk')) };
    Object.assign(m, { form: 'work', rel: relOf(who), by: keyOf(who), name: nameOf(who), el, last: now(), stays: true });
    m.node.dataset.rel = m.rel; m.node.dataset.form = 'work'; marks.set(id, m); run();
  };
  M.stopped = (who) => unmark(`work ${keyOf(who)}`);
  M.fold = (key, on) => { if (on) { M.folded.add(key); for (const m of [...marks.values()]) if (m.by === key) unmark(m.id); words = words.filter((w) => w.by !== key); } else M.folded.delete(key); };
  M.clear = () => { for (const id of [...marks.keys()]) unmark(id, true); words = []; paint(); };

  function unmark(id, at_once = false) {
    const m = marks.get(id);
    if (!m) return;
    marks.delete(id);
    if (at_once) { L.drop(m.node); return; }
    m.node.classList.add('out');
    win.setTimeout(() => L.drop(m.node), 170);
  }

  function run() {
    if (running || (!marks.size && !words.length)) return;
    running = true;
    const step = () => {
      frame();
      if (marks.size || words.length) win.requestAnimationFrame(step); else { running = false; paint(); }
    };
    win.requestAnimationFrame(step);
  }
  function paint() {
    const H = win.CSS?.highlights;
    if (!H) return;
    if (!words.length) { for (const n of ['person', 'agent', 'self']) H.delete(`marble-${n}`); if (style) { const s = style; style = null; kit.quiet(() => s.remove()); } return; }
    if (!style) { style = doc.createElement('style'); style.setAttribute('data-marble-transient', ''); style.textContent = LETTERS(schemeOf(doc, win)); kit.quiet(() => doc.head.append(style)); }
    const sets = { person: [], agent: [], self: [] };
    for (const w of words) { const r = w.el.isConnected && rangeIn(w.el, w.a, Math.min(w.b, wordsOf(w.el).length)); if (r) sets[w.rel].push(r); }
    for (const [n, rs] of Object.entries(sets)) if (rs.length) H.set(`marble-${n}`, new win.Highlight(...rs)); else H.delete(`marble-${n}`);
  }
  const place = (m, name, x, y, w = null, h = null) => {
    let n = m.nodes.get(name);
    if (!n) { n = L.make('i', name.split(' ')[0]); if (name.includes(' ')) n.classList.add(...name.split(' ').slice(1)); m.nodes.set(name, n); m.node.append(n); }
    n.hidden = false; n.style.display = '';
    n.style.transform = `translate(${x}px, ${y}px)`; n.style.left = '0'; n.style.top = '0';
    if (w !== null) n.style.width = `${w}px`; if (h !== null) n.style.height = `${h}px`;
    return n;
  };
  const without = (m, name) => { const n = m.nodes.get(name); if (n) n.style.display = 'none'; };

  let tick = 0, letters = [];
  function frame() {
    const t = now();
    tick += 1;
    words = words.filter((w) => t - w.t < STAY.words && w.el.isConnected);
    paint();
    letters = [];
    const live = [], under = Boolean(kit.preview?.shown); // the page is behind what it would be
    for (const m of [...marks.values()]) {
      if (!m.stays && t - m.last > STAY[m.form]) { unmark(m.id); continue; }
      m.r = m.form === 'gap' ? gapAt(m) : L.seen(m.el);
      if (!m.r) { unmark(m.id); continue; }
      live.push(m);
    }
    const groups = new Map();
    for (const m of live) { const g = `${m.by} ${idOf(m.el.closest('[data-marble-part], li, tr')) ?? m.id}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(m); }
    const order = [...groups.values()].sort((a, b) => Number(near(b[0].el)) - Number(near(a[0].el)) || Math.max(...b.map((m) => m.born)) - Math.max(...a.map((m) => m.born)));
    order.forEach((ms, i) => { for (const m of ms) { m.node.dataset.group = i; m.node.style.visibility = i < 3 && !under ? '' : 'hidden'; if (i < 3 && !under) draw(m); } });
  }
  function gapAt(m) {
    const { next, prev, up } = m.at, n = next?.isConnected ? next.getBoundingClientRect() : null, p = prev?.isConnected ? prev.getBoundingClientRect() : null, u = up?.isConnected ? up.getBoundingClientRect() : null;
    if (!u) return null;
    const side = n && p && Math.abs(n.top - p.top) < 4 && n.left > p.right - 1; // things in a row
    if (side) return { x: (p.right + n.left) / 2 - 1, y: n.top, w: 2, h: n.height, side };
    const y = n && p ? (p.bottom + n.top) / 2 : n ? n.top - 1 : p ? p.bottom + 1 : u.top;
    const r = { x: (n ?? p ?? u).left, y: y - 1, w: (n ?? p ?? u).width, h: 2 };
    return r.y < 0 || r.y > win.innerHeight ? null : r;
  }
  function draw(m) {
    const r = m.r;
    const frame_ = (cls, pad = 3) => place(m, `frame ${cls}`.trim(), r.x - pad, r.y - pad, r.w + pad * 2, r.h + pad * 2);
    if (m.form === 'words') {
      const q = rangeIn(m.el, m.at, m.at)?.getClientRects(), c = q?.[q.length - 1] ?? rangeIn(m.el, Math.max(0, m.at - 1), m.at)?.getBoundingClientRect();
      if (c?.height && now() - m.last < 1400) place(m, 'caret', c.right, c.top, 1.5, c.height); else without(m, 'caret');
      letter(m, r, c?.height ? { x: r.x, y: c.top, w: r.w, h: c.height } : r);
      return;
    }
    if (m.form === 'gap') { place(m, 'line', r.x, r.y, r.w, r.h); letter(m, r, r); return; }
    if (m.form === 'row') frame_('new', 1);
    else if (m.form === 'moved') { frame_(''); if (m.from && now() - m.born < 700) place(m, 'frame dash', m.from.x, m.from.y, m.from.w, m.from.h); else without(m, 'frame dash'); } else if (m.form === 'value' || m.form === 'sum') {
      const text = m.form === 'sum' ? `${m.n >= 0 ? '+' : '−'}${Math.abs(m.n)}${m.all.size > 1 ? ` from ${m.all.size}` : ''}` : /^(on|off)$/.test(m.was) ? null : short(m.was || 'empty', 28);
      if (text !== null) {
        if (m.text !== text) { m.text = text; const n = place(m, 'old', -999, -999); n.replaceChildren(m.form === 'sum' ? doc.createTextNode(text) : Object.assign(doc.createElement('s'), { textContent: text })); m.w = n.offsetWidth; m.h = n.offsetHeight; m.spot = null; }
        if (!m.spot || tick % 10 === 0 || Math.abs(m.spotAt.x - r.x) + Math.abs(m.spotAt.y - r.y) > 1) { m.spot = L.room(r, m.w, m.h, letters, 40); m.spotAt = { x: r.x, y: r.y }; }
        if (m.spot) { place(m, 'old', m.spot.x, m.spot.y); letters.push(m.spot); } else without(m, 'old');
      }
      if (text === null || !m.spot) frame_('', 2); else without(m, 'frame');
    } else if (m.form === 'work') {
      const c = 9, x = r.x - 5, y = r.y - 5, w = r.w + 10, h = r.h + 10;
      for (const [n, a, b, s] of [['corner c1', x, y, '1.5px 0 0 1.5px'], ['corner c2', x + w - c, y, '1.5px 1.5px 0 0'], ['corner c3', x, y + h - c, '0 0 1.5px 1.5px'], ['corner c4', x + w - c, y + h - c, '0 1.5px 1.5px 0']]) place(m, n, a, b).style.borderWidth = s;
    } else frame_('');
    letter(m, r, r);
  }
  function letter(m, r, line) {
    if (m.rel === 'self') { without(m, 'who'); return; }
    const text = m.back ? `${M.letterOf(m.name)} ↶` : M.letterOf(m.name), w = 9 + [...text].length * 6, h = 15, mid = line.y + Math.min(line.h, 26) / 2 - h / 2;
    const same = letters.find((q) => q.who && q.who !== m.by && Math.abs(q.y - mid) < 14);
    if (same) { same.more.add(m.by); same.node.textContent = `${same.text}+${same.more.size}`; without(m, 'who'); return; }
    if (letters.some((q) => q.who === m.by && Math.abs(q.y - mid) < 14)) { without(m, 'who'); return; }
    const key = `${Math.round(r.x)} ${Math.round(r.y)} ${Math.round(r.w)} ${Math.round(line.y)}`;
    if (m.lkey !== key || tick % 12 === 0) {
      m.lkey = key;
      m.lat = [...(m.spot ? [[m.spot.x - w - 3, m.spot.y], [m.spot.x + m.spot.w + 3, m.spot.y]] : []), [r.x - w - 5, mid], [r.x + r.w + 5, mid], [r.x + r.w - w / 2, r.y - h - 3], [r.x, r.y - h - 3], [r.x + r.w - w, r.y + r.h + 3], [2, mid], [win.innerWidth - w - 2, mid]].find(([x, y]) => L.free(x, y, w, h, letters)) ?? null;
    }
    if (!m.lat) { without(m, 'who'); return; }
    const n = place(m, 'who', m.lat[0], m.lat[1]);
    if (n.textContent !== text) n.textContent = text;
    letters.push({ x: m.lat[0], y: m.lat[1], w, h, who: m.by, node: n, text, more: new Set() });
  }
  M.shown = () => [...marks.values()].filter((m) => m.node.style.visibility !== 'hidden').map(({ id, form, rel, name, was, is, back }) => ({ id, form, rel, name, ...(was !== undefined ? { was, is } : {}), ...(back ? { back } : {}) }));
  M.near = near;
  return M;
}

return { schemeOf, layerFor, rangeIn, marker, tones, toneOf, wordsOf };
})();

const __m_together = (() => {
const { ROW, breaksTogether, shutNow, display, isItemEl, isPartEl, readModel, recordOf, titleOf } = __m_core;
const { labelOf } = __m_decl;
const { bothWords, diffWords, short } = __m_words;
const { DIFF_CSS, differences, drawDiff } = __m_diff;
const { opsBetween } = __m_preview;
const { layerFor, marker, toneOf, tones, wordsOf } = __m_marks;
const ID = 'data-marble-id', BOTH = 'data-marble-both';
const EVERYONE = 'everyone';
const previewCSS = (scheme) => `:host { ${tones(scheme)} } .marble-over { color-scheme: ${scheme}; }${DIFF_CSS}`;

const LABEL_CSS = `
.lab { position: absolute; left: 0; top: 0; pointer-events: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 2px; max-width: min(460px, calc(100vw - 16px)); width: max-content; padding: 3px; border-radius: 9px; background: Canvas; color: CanvasText; border: 1px solid color-mix(in srgb, CanvasText 18%, transparent); box-shadow: 0 3px 14px rgb(0 0 0 / .13); font: 13px/1.3 system-ui, sans-serif; }
.lab > span { padding: 3px 7px; }
.lab button { all: unset; box-sizing: border-box; cursor: pointer; padding: 4px 8px; min-height: 26px; border-radius: 6px; font-weight: 500; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: manipulation; overflow-wrap: anywhere; }
.lab button:hover, .lab button.on { background: color-mix(in srgb, CanvasText 9%, transparent); }
.lab button:focus-visible { outline: 2px solid Highlight; outline-offset: -1px; }
.lab button .who { margin-inline-end: 5px; }
.lab.thin { background: none; border-color: transparent; box-shadow: none; } .lab.thin > :not(.on) { opacity: 0; } .lab.thin > .on { background: color-mix(in srgb, CanvasText 9%, Canvas); }
.lab.tiny { padding: 0 4px; border-radius: 4px; box-shadow: none; font: 11px/13px system-ui, sans-serif; pointer-events: none; } .lab.tiny > span { padding: 0; }
.lab .who { display: inline-grid; place-items: center; vertical-align: 1px; min-width: 15px; height: 15px; padding: 0 3px; border-radius: 8px; background: var(--t); color: Canvas; font: 600 9.5px/1 system-ui, sans-serif; }
.lab.tag { padding: 0; border-radius: 9px; box-shadow: none; } .lab.tag button { min-height: 18px; padding: 1px 5px; display: flex; align-items: center; gap: 3px; font: 600 10.5px/1 system-ui, sans-serif; border-radius: 9px; }
.lab.bar { position: fixed; top: auto; left: auto; right: max(12px, env(safe-area-inset-right)); bottom: max(12px, env(safe-area-inset-bottom)); }
.lab .chip .who { margin: 0; } .lab .chip { display: flex; align-items: center; gap: 4px; }
.lab .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--marble-person); }
.held { position: absolute; left: 0; top: 0; border: 1.5px dashed color-mix(in srgb, var(--t) 55%, transparent); border-radius: 7px; }
.aim { position: fixed; inset: 0; pointer-events: auto; cursor: crosshair; touch-action: none; }
.aim i { position: absolute; border: 1.5px dashed var(--marble-self); border-radius: 7px; background: color-mix(in srgb, var(--marble-self) 7%, transparent); }
.grip { position: absolute; left: 0; top: 0; pointer-events: auto; width: 44px; height: 14px; cursor: ns-resize; touch-action: none; display: grid; place-items: center; }
.grip::before { content: ''; width: 26px; height: 4px; border-radius: 3px; background: var(--marble-self); }
@media (pointer: coarse) { .lab button { min-height: 36px; padding: 7px 11px; } .lab.tag button { min-height: 26px; padding: 3px 8px; } }
`;

function together(kit) {
  const { doc, win } = kit;
  const L = layerFor({ ...kit, css: LABEL_CSS });
  const M = marker(kit, L);
  const V = kit.preview;
  const T = () => kit.host()?.together ?? null;
  const on = () => Boolean(T()?.available) && !/^(off|none)$/.test(doc.documentElement.getAttribute('data-marble-together') ?? '');
  const byId = (id) => (id ? kit.host()?.byId(id) ?? null : null);
  const quietly = (key, value) => { try { if (value === undefined) return win.localStorage.getItem(key); if (value === null) win.localStorage.removeItem(key); else win.localStorage.setItem(key, value); } catch { /* for this visit */ } return null; };
  const later = (fn, ms) => win.setTimeout(fn, ms);

  let state = { areas: [], drafts: [], own: null, who: null };
  let waiting = [], writing = [];
  const people = new Map(); // who is here, by client: { name, rel, key, ids, mode, t }
  let unseen = false;

  M.level = quietly('marble:people') || 'all';
  M.onUnseen = () => { if (!unseen) { unseen = true; bar(); } };


  const drawn = (d) => M.relOf(d) === 'agent' && doc.querySelector('meta[name="marble-version"]')?.getAttribute('data-marble-draws') === 'agents';
  const heard = (d) => {
    if (d.ops?.every((op) => op.type === 'assignId')) return; // a name for a part, given by the host: nobody did anything
    if (d.mine || drawn(d)) return;
    const key = d.client ?? d.who ?? d.by, p = people.get(key) ?? {};
    people.set(key, { ...p, client: d.client, name: M.nameOf(d), rel: M.relOf(d), key: M.keyOf(d), did: Date.now(), ids: d.ops ? [d.ops.at(-1)?.id ?? d.ops.at(-1)?.parentId].filter(Boolean) : p.ids ?? [] });
    bar();
  };
  const active = () => { const t = Date.now(), by = new Map(); for (const p of people.values()) if (p.rel !== 'self' && (t - (p.did ?? 0) < 3500 || (p.mode === 'write' && t - p.t < 60_000))) by.set(p.key, p); return [...by.values()]; };
  function start() {
    if (!on() || start.done || win.marbleTogetherBy) return; // one layer a page
    start.done = true;
    win.marbleTogetherBy = kit;
    T().shows = true;
    doc.addEventListener('marble:landing', (e) => { if (!drawn(e.detail)) M.landing(e.detail); });
    doc.addEventListener('marble:ops', (e) => { if (!drawn(e.detail)) M.landed(e.detail); if (!e.detail.back || !e.detail.mine) heard(e.detail); soon(); });
    doc.addEventListener('marble:presence', (e) => {
      const p = e.detail;
      if (p.mine) return;
      const said = { by: p.by ?? 'person', who: p.who, client: p.client };
      if (drawn(said)) return;
      if (p.gone) { people.delete(p.client); M.stopped(said); bar(); return; }
      const was = people.get(p.client);
      people.set(p.client, { ...was, client: p.client, name: M.nameOf(said), rel: M.relOf(said), key: M.keyOf(said), ids: p.ids, mode: p.mode, t: Date.now() });
      if (p.mode === 'write' && M.relOf(said) === 'agent') M.working(said, p.ids); else M.stopped(said);
      bar();
    });
    doc.addEventListener('marble:together', (e) => { state = e.detail; soon(); });
    doc.addEventListener('marble:waiting', (e) => { waiting = e.detail.waiting; writing = e.detail.writing ?? []; soon(); });
    doc.addEventListener('marble:shifted', (e) => makeRoom(e.detail));
    doc.addEventListener('marble:records', soon);
    win.addEventListener('scroll', settle, { passive: true, capture: true });
    win.addEventListener('resize', () => { tight.clear(); soon(); }, { passive: true });
    doc.addEventListener('pointerdown', (e) => { if (open.size && !(L.host && e.composedPath().includes(L.host))) { open.clear(); soon(); } }, true);
    state = T().state;
    soon();
  }
  let room = null;
  function makeRoom({ by, el }) {
    if (by <= 0) return;
    kit.quiet(() => { room ??= { was: doc.body.style.marginTop, by: 0 }; room.by += by; const at = parseFloat(win.getComputedStyle(doc.body).marginTop) || 0; doc.body.style.marginTop = `${at - by}px`; });
    const give = () => { if (!room) return; const { was } = room; room = null; kit.quiet(() => { doc.body.style.marginTop = was; if (!doc.body.getAttribute('style')) doc.body.removeAttribute('style'); }); };
    el.addEventListener('blur', give, { once: true });
  }


  let pointed = null, again = null;
  const freeBox = () => { const p = doc.querySelector('[data-marble-panel] section')?.getBoundingClientRect(); return p && p.width > win.innerWidth * 0.7 ? { top: 0, bottom: p.top } : { top: 0, bottom: win.innerHeight }; };
  const nowPage = () => ({ model: kit.model(), q: byId });
  const pageNow = () => ({ html: doc.documentElement, view: { clientHeight: win.innerHeight }, q: (id) => byId(id), rect: (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top + (doc.scrollingElement?.scrollTop ?? 0), w: r.width, h: r.height }; } });
  async function foresee(b, get, rel) {
    pointed = b;
    again = () => foresee(b, get, rel);
    let ops;
    try { ops = await get(); } catch { return; }
    if (pointed !== b || !ops) return;
    const { ops: run, not = null, since = null } = Array.isArray(ops) ? { ops } : ops;
    const B = V.copy().runAll(run);
    B.draw(nowPage()).mount();
    let A = pageNow(), about = run;
    if (not) { A = V.copy().runAll(not).draw(nowPage()).mount({ hidden: true }); about = since ?? not; }
    const lit = drawDiff(A, B, differences(A, B, about, kit.kept), { mode: 'after', tone: toneOf(rel) });
    if (not) A.remove();
    V.show(B, { lit, free: freeBox() });
    for (const x of L.host?.shadowRoot.querySelectorAll('.lab button.on') ?? []) x.classList.toggle('on', x === b);
    b.classList.add('on');
    aside(b, lit);
  }
  function aside(b, lit) {
    const lab = b.closest('.lab');
    if (!lab || lab.classList.contains('bar')) return;
    const r = lab.getBoundingClientRect();
    for (const e of lit) for (const q of e.getClientRects()) if (q.right > r.left && q.left < r.right && q.bottom > r.top + 1 && q.top < r.bottom - 1 && q.height < 120) { lab.classList.add('thin'); return; }
  }
  function unsee(b = pointed) {
    if (b !== pointed) return;
    pointed = again = null;
    V.hide();
    for (const x of L.host?.shadowRoot.querySelectorAll('.lab button.on') ?? []) x.classList.remove('on');
    for (const x of L.host?.shadowRoot.querySelectorAll('.lab.thin') ?? []) x.classList.remove('thin');
  }
  function looksAhead(b, get, rel = 'self') {
    let t = null, off = false;
    const show = () => { win.clearTimeout(t); t = null; foresee(b, get, rel); }, gone = () => { win.clearTimeout(t); t = later(() => unsee(b), 40); };
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'touch') return; win.clearTimeout(t); if (pointed) show(); else t = later(show, 70); });
    b.addEventListener('pointerleave', gone);
    b.addEventListener('pointercancel', gone);
    b.addEventListener('focus', () => { if (b.matches(':focus-visible')) show(); });
    b.addEventListener('blur', gone);
    b.addEventListener('pointerdown', (e) => { off = false; if (e.pointerType === 'touch') show(); });
    b.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch' || off) return; const r = b.getBoundingClientRect(); if (e.clientX < r.left - 8 || e.clientX > r.right + 8 || e.clientY < r.top - 8 || e.clientY > r.bottom + 8) { off = true; gone(); } });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', (e) => { win.clearTimeout(t); unsee(b); if (off) { off = false; e.stopImmediatePropagation(); } }, true);
    return b;
  }


  const readBoth = (el) => { try { const l = JSON.parse(el.getAttribute(BOTH) ?? '[]'); return Array.isArray(l) ? l.filter((x) => x && typeof x.of === 'string') : []; } catch { return []; } };
  const isMine = (e) => Boolean(e.client) && e.client === kit.host()?.client;
  const without = (el, of, only = null) => { const l = readBoth(el).filter((x) => (only ? JSON.stringify(x) !== JSON.stringify(only) : x.of !== of)); return { type: 'setAttr', id: kit.idOf(el), name: BOTH, value: l.length ? JSON.stringify(l) : null }; };
  const relOf = (e) => (e.client === EVERYONE ? 'person' : e.by === 'person' ? 'person' : 'agent');
  const nameOf = (e) => (e.client === EVERYONE ? 'Everyone' : isMine(e) ? 'You' : M.nameOf(e));
  const their = (e) => { const n = nameOf(e); return n === 'You' ? 'your' : `${n}’s`; };
  const text = (html) => { const t = doc.createElement('template'); t.innerHTML = html; return t.content.textContent; };

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const sameHand = (a, b) => (a.client || b.client ? a.client === b.client : (a.who ?? null) === (b.who ?? null));
  function pressOf(el, e) {
    const mine = readBoth(el).filter((x) => sameHand(x, e));
    if (e.says) return mine.filter((x) => x.says === e.says);
    const place = mine.find((x) => x.of === 'place' && !x.says && x.to?.parent && byId(x.to.parent) !== el.parentElement);
    const asks = (byId(place?.to.parent)?.getAttribute('data-marble-field') ?? '').split(/\bwhere\b/)[1]?.match(/[\w-]+/g) ?? [];
    const all = place ? [...mine.filter((x) => !x.says && asks.some((n) => x.of === `data-${n}`)), place] : [];
    return all.length > 1 && all.some((x) => x.of === e.of) ? all : [e];
  }
  function answer(el, e, how) {
    const all = pressOf(el, e);
    if (all.length < 2) return answerOne(el, e, how);
    const rest = readBoth(el).filter((x) => (how === 'keep' && e.says ? x.says !== e.says : !all.some((y) => y.of === x.of)));
    return [...(how === 'keep' ? [] : all.flatMap((x) => answerOne(el, x, how).filter((o) => o.name !== BOTH))), { type: 'setAttr', id: kit.idOf(el), name: BOTH, value: rest.length ? JSON.stringify(rest) : null }];
  }
  function answerOne(el, e, how) {
    const id = kit.idOf(el), done = without(el, e.of);
    if (how === 'keep') return [e.of === 'left' || e.of === 'added' ? without(el, e.of, e) : done];
    if (e.of === 'words') return [{ type: 'setText', id, text: how === 'both' ? bothWords(wordsIn(el), e.v) : e.v }, done];
    if (e.of === 'inside') return [{ type: 'setInner', id, html: e.v }, done];
    if (e.of === 'place') return [{ type: 'move', id, parentId: e.to?.parent, beforeId: byId(e.to?.before) ? e.to.before : null }, done];
    if (e.of === 'gone') return [{ type: 'remove', id }];
    if (e.of === 'added') return [{ type: 'insert', parentId: id, beforeId: byId(e.to?.before) ? e.to.before : [...el.children].find((c) => c.localName === 'template')?.getAttribute(ID) ?? null, html: e.v }, without(el, e.of, e)];
    if (e.of === 'left') {
      const into = /^(p|h[1-6]|span|a|td|th|button|label)$/.test(el.localName) ? el.parentElement : el, taken = (h) => h.replace(/data-marble-id="([^"]+)"/g, (m, x) => (byId(x) ? `${ID}="${kit.newId()}"` : m));
      const last = [...into.children].reverse().find((c) => !/^(script|style)$/.test(c.localName) && !c.hasAttribute('data-marble-transient'))?.nextElementSibling;
      return [{ type: 'insert', parentId: kit.idOf(into), beforeId: into === el ? last?.getAttribute(ID) ?? null : null, html: e.text ? `<p ${ID}="${kit.newId()}">${esc(e.v)}</p>` : /^\s*</.test(e.v) ? taken(e.v) : `<p ${ID}="${kit.newId()}">${e.v}</p>` }, without(el, e.of, e)];
    }
    return [{ type: 'setAttr', id, name: e.of, value: e.v ?? null }, ...offs(el, e), done];
  }
  function offs(el, e) {
    if (e.v === null || e.v === undefined) return [];
    try { const r = recordOf(kit.model(), el), f = r?.el === el ? r.coll.schema.fields.get(e.of.replace(/^data-/, '')) : null; return f?.type === 'toggle' && f.one ? r.coll.records.filter((x) => x !== r && x.values[f.name] !== null).map((x) => ({ type: 'setAttr', id: kit.idOf(x.el), name: e.of, value: null })) : []; } catch { return []; }
  }
  const wordsIn = (el) => kit.host()?.text(el) ?? el.textContent;

  function stillShut(el, e) { try { const id = kit.idOf(el); return shutNow(kit.model(), { asks: e.asks, ...(e.of === 'added' ? { type: 'insert', parentId: id } : { id, type: { words: 'setText', inside: 'setInner', gone: 'remove' }[e.of] || 'setAttr', name: e.of }) }); } catch { return null; } }
  function sayNew(list, el) {
    if (!el) return 'something';
    const words = el.textContent.replace(/\s+/g, ' ').trim();
    if (words) return words;
    return [...el.attributes].filter((a) => /^data-(?!marble-)/.test(a.name) && a.value && !/^\d{4}-\d\d-\d\dT/.test(a.value)).map((a) => a.value).join(', ') || 'something';
  }
  function sayValue(el, name, v) {
    const field = name.replace(/^data-/, '');
    try {
      const m = kit.model(), r = recordOf(m, el), f = r?.el === el ? r.coll.schema.fields.get(field) : null;
      if (f) return f.type === 'toggle' ? (v === null || v === undefined ? 'No' : 'Yes') : display(f, v ?? null, m) || 'empty';
    } catch { /* as it is written */ }
    if (name === 'style' || name === 'class') return null;
    return v === null || v === undefined ? 'nothing' : v === '' ? 'yes' : short(v, 30);
  }
  const partOf = (v, against) => { if (v.length < 30) return v; const hs = diffWords(against, v); return hs.length ? short(v.slice(hs[0][2], hs.at(-1)[3]).trim() || 'without it', 44) : short(v, 44); };

  function sayChoice(el, e) {
    const say = [], button = (words, how) => say.push([words, how, e]);
    const n = nameOf(e), you = n === 'You';
    if (e.asks) {
      const shut = stillShut(el, e), all = pressOf(el, e).filter((x) => x.of !== 'place'), m = doc.createElement('template');
      const what = e.of === 'gone' ? 'removed this' : e.of === 'added' ? ((m.innerHTML = e.v), `added “${short(sayNew(el, m.content.firstElementChild), 40)}”`) : e.of === 'words' ? `wrote “${short(partOf(e.v, wordsIn(el)), 40)}”` : e.of === 'inside' ? 'changed this' : `chose ${short(all.map((x) => sayValue(el, x.of, x.v)).filter(Boolean).join(', '), 44)}`;
      say.push(`${n} ${what}. ${shut || e.says}`);
      if (shut) button('Leave it', 'keep'); else { button(you ? 'Do it now' : 'Use it', 'take'); button('Leave it', 'keep'); }
      return say;
    }
    if (e.of === 'gone') {
      const user = e.for ? byId(e.for) : null;
      const what = user ? `, and ${short(titled(user), 26)} uses it` : '';
      say.push(`${n} removed this${what}`);
      button('Remove it', 'take'); button('Keep it', 'keep');
    } else if (e.of === 'left') {
      say.push(`${n} wrote ${e.text ? `“${short(e.v, 40)}”` : `“${short(text(e.v), 40)}”`} in something that was removed`);
      button('Put it back', 'take'); button('Leave it out', 'keep');
    } else if (e.of === 'words') {
      button([you ? 'Use yours' : e, `“${partOf(e.v, wordsIn(el))}”`], 'take'); button('Keep this', 'keep');
      if (e.client !== EVERYONE) button('Keep both', 'both');
    } else if (e.of === 'inside') { button(e.client === EVERYONE ? 'Use everyone’s' : `Use ${their(e)}`, 'take'); button('Keep this', 'keep'); } else if (e.of === 'place') {
      const to = byId(e.to?.parent), where = to?.getAttribute('aria-label') || to?.closest('section, [data-marble-part]')?.querySelector('h1, h2, h3, h4')?.textContent.trim();
      button(e.client === EVERYONE ? 'Put it where everyone has it' : you ? 'Put it where you did' : `Put it where ${n} did`, 'take'); button('Keep it here', 'keep');
      if (where && to !== el.parentElement) say[0][0] += `, in ${short(where, 24)}`;
    } else {
      if (e.says) say.push(e.says);
      const all = pressOf(el, e).filter((x) => x.of !== 'place');
      if (all.length > 1) { const v = all.map((x) => sayValue(el, x.of, x.v)).filter(Boolean).join(', '); button([you ? 'Use yours' : e, short(v, 44)], 'take'); button('Keep this', 'keep'); return say; }
      const v = sayValue(el, e.of, e.v), now = sayValue(el, e.of, el.getAttribute(e.of));
      if (v === null || v === now) { button(e.client === EVERYONE ? 'Use everyone’s' : `Use ${their(e)}`, 'take'); button('Keep this', 'keep'); } else { button([you ? 'Use yours' : e, v], 'take'); button(`Keep ${now}`, 'keep'); }
    }
    return say;
  }
  const titled = (el) => { try { const r = recordOf(kit.model(), el); if (r) return titleOf(r) || labelOf(r.coll.kind || ''); } catch { /* by its words */ } return wordsOf(el).replace(/\s+/g, ' ').trim(); };
  function choose(el, e, how) {
    const ops = answer(el, e, how);
    const no = e.says && how === 'take' ? breaksTogether(kit.model(), ops) : null;
    if (no) { kit.say?.(no, el); return; }
    const n = nameOf(e), whose = n === 'Everyone' ? 'everyone’s' : their(e);
    const note = { keep: e.of === 'gone' ? 'Kept something that had been removed' : 'Chose between two answers', take: e.of === 'gone' ? 'Removed something, as two people had left it open' : `Chose ${whose} of two answers`, both: 'Kept both of two answers' }[how];
    kit.file(ops, { note, el });
    open.delete(kit.idOf(el));
  }


  const labels = new Map(); // key → { node, el, sig }
  const open = new Set(); // elements whose choice somebody opened
  const tight = new Set(); // and those with no free place beside them for all of it
  const letter = (e) => { const i = L.make('i', 'who', e.client === EVERYONE ? '…' : M.letterOf(e.who || nameOf(e))); i.style.setProperty('--t', toneOf(relOf(e))); return i; };
  function buttonOf([words, how, e], el) {
    const b = L.make('button'); b.type = 'button';
    if (Array.isArray(words)) { if (typeof words[0] === 'string') b.append(`${words[0]}: `); else b.append(letter(words[0])); b.append(words[1]); b.setAttribute('aria-label', typeof words[0] === 'string' ? words.join(' ') : `Use ${their(words[0])}: ${words[1]}`); } else b.textContent = words;
    looksAhead(b, () => (how === 'keep' ? { ops: answer(el, e, how), not: answer(el, e, 'take') } : answer(el, e, how)), how === 'keep' ? 'self' : relOf(e));
    b.addEventListener('click', () => choose(el, e, how));
    return b;
  }
  function label(key, el, sig, fill, cls = 'lab') {
    let l = labels.get(key);
    if (l && l.sig === sig && l.el === el) { l.keep = true; return l; }
    const had = l?.node.contains(L.host?.shadowRoot.activeElement ?? null);
    if (l) { if (l.node.contains(pointed)) unsee(); L.drop(l.node); }
    const node = L.make('div', cls);
    node.setAttribute('role', 'group');
    fill(node);
    L.add(node);
    node.addEventListener('mousedown', (e) => { e.preventDefault(); });
    l = { key, node, el, sig, keep: true, w: node.offsetWidth, h: node.offsetHeight };
    labels.set(key, l);
    if (/^lab( tiny)?$/.test(cls)) node.style.visibility = 'hidden'; // until it has a place
    l.keys = Boolean(had); // the keys were on it: they go on, once it has a place
    return l;
  }

  const shownFor = (el) => [...doc.querySelectorAll(`[${ROW}="${kit.idOf(el)}"]`)].find((r) => L.seen(r)) ?? el;

  let queued = false;
  const soon = () => { if (queued || !on()) return; queued = true; win.requestAnimationFrame(() => { queued = false; draw(); }); };
  function draw() {
    L.look();
    for (const [k, l] of labels) l.keep = k === 'bar' || (k.startsWith('else ') && Boolean(own())); // these two see to themselves
    for (const el of doc.querySelectorAll(`[${BOTH}]`)) {
      if (el.closest('[data-marble-transient]')) continue;
      const id = kit.idOf(el), list = readBoth(el);
      if (!list.length || writing.includes(id)) continue;
      const mine = list.some(isMine) || list.some((e) => e.client === EVERYONE);
      const first = list.find((e) => !(e.of === 'place' && pressOf(el, e).length > 1)) ?? list[0], more = list.filter((e) => e.of === first.of);
      const asks = first.of === 'gone' || first.of === 'left' || first.of === 'added' || Boolean(first.asks), folded = !open.has(id) && ((!mine && !asks) || tight.has(id));
      label(`both ${id}`, el, `${el.getAttribute(BOTH)} ${el.getAttribute(first.of) ?? ''} ${first.of === 'words' ? wordsIn(el) : ''} ${folded}`, (n) => {
        if (folded) {
          n.classList.add('tag');
          const b = L.make('button'); b.type = 'button';
          b.append(...more.slice(0, 3).map(letter), asks ? (first.asks ? 'Not done' : first.of === 'gone' ? 'Removed' : 'Left over') : `${more.length + 1}`);
          b.setAttribute('aria-label', asks ? `${sayChoice(el, first)[0]}. Show what can be done.` : `${more.length + 1} answers here: this one and ${more.map((e) => their(e)).join(' and ')}. Show them.`);
          if (first.of !== 'gone') looksAhead(b, () => answer(el, first, 'take'), relOf(first));
          b.addEventListener('click', () => { open.clear(); open.add(id); soon(); });
          n.append(b);
          return;
        }
        if (open.has(id)) n.dataset.asked = '';
        n.setAttribute('aria-label', 'Two answers to one thing');
        const said = more.length > 1 && first.of !== 'gone' && first.of !== 'left' && first.of !== 'added' && !first.asks ? [...more.flatMap((e) => sayChoice(el, e).filter((x) => Array.isArray(x) && x[1] === 'take')), ...sayChoice(el, first).filter((x) => Array.isArray(x) && x[1] === 'keep')] : sayChoice(el, first);
        for (const s of said) n.append(typeof s === 'string' ? L.make('span', '', s) : buttonOf(s, el));
      }).at = () => { let at = L.seen(el) ? el : shownFor(el); if (first.asks && mine) while (at.parentElement && at.parentElement !== doc.body && !L.seen(at)) at = at.parentElement; return at; };
    }
    for (const w of waiting) {
      const el = byId(w.id);
      if (!el) continue;
      const gone = w.ops.some((o) => o.type === 'remove' && o.id === w.id), who = w.who || (/^agent:/.test(w.by ?? '') ? labelOf(w.by.slice(6)) : 'Someone'), rel = w.by === 'person' ? 'person' : 'agent';
      label(`wait ${w.id}`, el, JSON.stringify([w.ops.length, who, gone]), (n) => {
        n.setAttribute('aria-label', gone ? `${who} removed this` : `${who} has a new version of this`);
        const b = L.make('button', '', gone ? 'Let it go' : `Show ${who}’s version`); b.type = 'button';
        looksAhead(b, () => w.ops, rel);
        b.addEventListener('click', () => T().show());
        if (gone) {
          n.append(L.make('span', '', `${who} removed this`));
          const k = L.make('button', '', 'Keep it'); k.type = 'button';
          looksAhead(k, () => ({ ops: [], not: w.ops }), 'self');
          k.addEventListener('click', async () => { const vs = w.vs; await T().show(); const p = await kit.host().takeBack(vs); if (p?.refused) kit.say(p.says); kit.refresh(); byId(w.id)?.focus?.(); });
          n.append(k);
        }
        n.append(b);
      });
    }
    for (const id of writing) { const el = byId(id); if (el) label(`side ${id}`, el, 'side', (n) => { n.classList.add('small'); n.append(L.make('span', '', 'Somebody wrote something else here too. Both are kept.')); }); }
    parts();
    for (const [key, l] of labels) if (!l.keep) { if (l.node.contains(pointed)) unsee(); L.drop(l.node); labels.delete(key); }
    bar();
    settle();
    compare();
    if (pointed && again) again();
  }
  function settle() {
    if (pointed) return;
    const taken = [];
    for (const l of labels.values()) {
      if (l.fixed) continue;
      const r = L.seen(l.at?.() ?? l.el);
      l.node.style.visibility = r ? '' : 'hidden';
      if (!r) continue;
      if (l.frame) { l.node.style.cssText += `;transform:translate(${r.x - 5}px,${r.y - 5}px);width:${r.w + 10}px;height:${r.h + 10}px`; continue; }
      let p = L.room(r, l.w, l.h, taken, l.w < 200 ? 60 : 90);
      const both = l.key.startsWith('both ') ? l.key.slice(5) : null;
      if (!p && both && !l.node.classList.contains('tag') && !open.has(both)) { tight.add(both); soon(); }
      if (!p && /^(offer|wait) /.test(l.key)) p = { x: Math.max(4, (win.innerWidth - l.w) / 2), y: win.innerHeight - l.h - 12 - taken.filter((t) => t.foot).reduce((n, t) => n + t.h + 6, labels.get('bar') ? labels.get('bar').node.offsetHeight + 6 : 0), w: l.w, h: l.h, foot: true };
      p ??= { x: Math.max(4, Math.min(win.innerWidth - l.w - 4, r.x + r.w - l.w)), y: Math.max(4, Math.min(win.innerHeight - l.h - 4, r.y + Math.min(r.h, win.innerHeight) + 4)), w: l.w, h: l.h };
      l.node.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
      if (l.keys) { l.keys = false; l.node.querySelector('button')?.focus({ preventScroll: true }); }
      taken.push(p);
    }
  }


  const boxOf = (ids) => ids.map(byId).filter(Boolean);
  const span = (ids) => {
    const els = boxOf(ids);
    if (els.length < 2) return els[0] ?? null;
    const rs = els.map((e) => L.seen(e)).filter(Boolean);
    return rs.length ? { isConnected: true, parentElement: null, getBoundingClientRect: () => { const q = els.map((e) => e.getBoundingClientRect()).filter((r) => r.width || r.height), left = Math.min(...q.map((r) => r.left)), top = Math.min(...q.map((r) => r.top)), right = Math.max(...q.map((r) => r.right)), bottom = Math.max(...q.map((r) => r.bottom)); return { left, top, right, bottom, width: right - left, height: bottom - top }; } } : null;
  };
  const areaFor = (d) => state.areas.find((a) => (d.mine ? !a.mine : a.mine)) ?? null;
  function parts() {
    for (const a of state.areas) {
      const at = () => span(a.ids);
      if (!at()) continue;
      const mine = a.mine, name = a.who || (a.by === 'person' ? 'Someone' : 'An agent');
      if (!mine && M.level === 'off') continue;
      const f = label(`area ${a.id}`, byId(a.ids[0]) ?? boxOf(a.ids)[0], a.ids.join(), (n) => { n.className = 'held'; n.removeAttribute('role'); n.setAttribute('aria-hidden', 'true'); n.style.setProperty('--t', toneOf(mine ? 'self' : a.by === 'person' ? 'person' : 'agent')); }, 'held');
      f.frame = true; f.at = at;
      if (mine) { grips(a, at); continue; }
      const t = label(`whose ${a.id}`, f.el, name, (n) => { n.classList.add('tag'); const s = L.make('span', '', `${name} is working on this`); n.append(s); });
      t.at = at;
    }
    for (const d of state.drafts) {
      if (d.mine || !d.offered) continue;
      const a = areaFor(d);
      if (!a) continue;
      const name = d.who || (d.by === 'person' ? 'Someone' : 'An agent'), rel = d.by === 'person' ? 'person' : 'agent';
      const l = label(`offer ${d.id}`, boxOf(a.ids)[0], `${d.n} ${d.t}`, (n) => {
        n.append(L.make('span', '', `${name} changed ${d.n === 1 ? 'one thing' : `${d.n} things`} here`));
        const go = (words, press, ops) => { const b = L.make('button', '', words); b.type = 'button'; if (ops) looksAhead(b, ops, rel); b.addEventListener('click', press); n.append(b); };
        go('Take in', () => act(() => T().take(d.id)), async () => (await T().see(d.id)).ops);
        go('See each', () => read(d));
        go('Leave out', () => act(() => T().leave(d.id)), async () => ({ ops: [], not: (await T().see(d.id)).ops }));
      });
      l.at = () => span(a.ids);
    }
  }
  const act = async (fn) => { unsee(); try { return await fn(); } catch (e) { kit.say(`${String(e.message).replace(/\.$/, '')}.`); return null; } };

  let going = null, asking = false;
  const reach = (a) => (going?.id === a.id ? going.ids : (state.areas.find((x) => x.id === a.id) ?? a).ids);
  async function pullTo(a, set) {
    going = { id: a.id, ids: set.map(kit.idOf), set };
    if (asking) return;
    asking = true;
    try { for (let last = null; going && going !== last;) { last = going; await act(() => T().hold(last.set, { label: nameFor(last.set) })); } } finally { asking = false; going = null; soon(); }
  }
  function grips(a, at) {
    for (const end of ['top', 'bottom']) {
      const g = label(`grip ${a.id} ${end}`, boxOf(a.ids)[0], `${end} ${a.ids.join()}`, (n) => {
        n.className = 'grip'; n.setAttribute('role', 'slider'); n.setAttribute('aria-label', end === 'top' ? 'Start of your part' : 'End of your part'); n.tabIndex = 0; n.setAttribute('aria-valuenow', String(a.ids.length));
        const els = boxOf(a.ids), pull = (to, from = els) => { const set = stretch(from, end, to); if (set.length && set.map(kit.idOf).join() !== reach(a).join()) pullTo(a, set); };
        n.addEventListener('keydown', (e) => { const d = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!d) return; e.preventDefault(); const els = boxOf(reach(a)), all = siblings(els), i = all.indexOf(end === 'top' ? els[0] : els.at(-1)); pull(all[i + d] ?? null, els); });
        n.addEventListener('pointerdown', (e) => {
          n.setPointerCapture(e.pointerId);
          const move = (x) => { const over = siblings(els).filter((s) => { const r = s.getBoundingClientRect(); return end === 'top' ? r.bottom > x.clientY : r.top < x.clientY; }); g.to = end === 'top' ? over[0] : over.at(-1); const set = stretch(els, end, g.to); if (set.length) ghost(set); };
          const up = () => { n.removeEventListener('pointermove', move); ghost(null); if (g.to) pull(g.to); };
          n.addEventListener('pointermove', move); n.addEventListener('pointerup', up, { once: true }); n.addEventListener('pointercancel', () => { n.removeEventListener('pointermove', move); ghost(null); }, { once: true });
        });
      }, 'grip');
      g.fixed = true;
      const r = at()?.getBoundingClientRect?.();
      if (r) g.node.style.transform = `translate(${r.left + r.width / 2 - 22}px, ${(end === 'top' ? r.top - 5 : r.bottom + 5) - 7}px)`;
      if (g.keys) { g.keys = false; g.node.focus({ preventScroll: true }); }
    }
  }
  const siblings = (els) => [...els[0].parentElement.children].filter((c) => c.hasAttribute(ID) && !c.hasAttribute('data-marble-transient') && !/^(script|style|template)$/.test(c.localName) && (c.getClientRects().length || els.includes(c)));
  const stretch = (els, end, to) => { const all = siblings(els); if (!to || !all.includes(to)) return els; const a = all.indexOf(els[0]), b = all.indexOf(els.at(-1)), i = all.indexOf(to); return all.slice(end === 'top' ? Math.min(i, b) : a, (end === 'top' ? b : Math.max(i, a)) + 1); };


  let aiming = null, drawnAim = null;
  function ghost(els) {
    drawnAim?.remove(); drawnAim = null;
    if (!els?.length) return;
    const r = span(els.map(kit.idOf))?.getBoundingClientRect();
    if (!r) return;
    drawnAim = L.make('i'); drawnAim.style.cssText = `position:absolute;left:${r.left - 5}px;top:${r.top - 5}px;width:${r.width + 10}px;height:${r.height + 10}px;border:1.5px dashed var(--marble-self);border-radius:7px;background:color-mix(in srgb, var(--marble-self) 7%, transparent)`;
    L.add(drawnAim); const n = drawnAim, rm = n.remove.bind(n); n.remove = () => { n.remove = rm; L.drop(n); };
  }
  const solid = (el) => { for (let n = el; n && n !== doc.body && n !== doc.documentElement; n = n.parentElement) if (n.hasAttribute(ID) && !n.closest('[data-marble-transient]') && (isItemEl(n) || isPartEl(n) || /^(li|tr|section|article|figure|table|p|h[1-6]|blockquote|pre|ul|ol|details|form|fieldset|aside|svg)$/.test(n.localName) || n.parentElement === doc.body || n.parentElement?.localName === 'main')) return n; return null; };
  function under(h) { // a heading, and what it is over
    const kids = siblings([h]), i = kids.indexOf(h);
    if (i === 0 && /^(section|article|aside|div)$/.test(h.parentElement.localName) && h.parentElement.hasAttribute(ID)) return [h.parentElement];
    const out = [h];
    for (const k of kids.slice(i + 1)) { if (/^h[1-6]$/.test(k.localName) && k.localName <= h.localName) break; out.push(k); }
    return out;
  }
  function picked(x0, y0, x, y) {
    const at = (a, b) => { const l = L.host; const was = l?.style.display; if (l) l.style.display = 'none'; const e = doc.elementFromPoint(a, b); if (l) l.style.display = was; return e; };
    const one = solid(at(x0, y0));
    if (Math.hypot(x - x0, y - y0) < 7) return !one ? [] : /^h[1-6]$/.test(one.localName) ? under(one) : one.localName === 'main' ? [] : [one];
    const two = solid(at(x, y));
    if (!one || !two) return one ? [one] : two ? [two] : [];
    let a = one, b = two;
    for (let up = one.parentElement; up; up = up.parentElement) if (up.contains(two)) { const kids = siblings([up.firstElementChild ?? up]); a = kids.find((k) => k.contains(one)); b = kids.find((k) => k.contains(two)); if (one === two || !a || !b) return [one]; const i = [kids.indexOf(a), kids.indexOf(b)].sort((p, q) => p - q); return kids.slice(i[0], i[1] + 1); }
    return [one];
  }
  function aim(want = !aiming) {
    if (!want) { aiming?.node && L.drop(aiming.node); ghost(null); aiming = null; bar(); return; }
    if (!on()) { kit.say('This page has no host that keeps parts of it for one person.'); return; }
    const node = L.add(L.make('div', 'aim'));
    let from = null, set = [];
    const move = (e) => { const p = from ?? [e.clientX, e.clientY]; set = picked(p[0], p[1], e.clientX, e.clientY); ghost(set); };
    node.addEventListener('pointerdown', (e) => { e.preventDefault(); from = [e.clientX, e.clientY]; node.setPointerCapture(e.pointerId); move(e); });
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerup', (e) => { if (!from) return; move(e); from = null; const s = set; aim(false); if (s.length) hold(s); });
    node.addEventListener('wheel', (e) => { win.scrollBy(0, e.deltaY); }, { passive: true });
    aiming = { node };
    bar();
  }
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && aiming) { e.preventDefault(); aim(false); } }, true);
  const nameFor = (els) => {
    const h = els[0].matches('h1,h2,h3,h4,h5,h6') ? els[0] : els[0].querySelector('h1,h2,h3,h4,h5,h6');
    if (h) return short(h.textContent, 40);
    const one = (el) => short(titled(el), 24);
    return els.length === 1 ? one(els[0]) : els.length === 2 ? `${one(els[0])} and ${one(els[1])}` : `${one(els[0])} and ${els.length - 1} more`;
  };
  async function hold(els) { const r = await act(() => T().hold(els, { label: nameFor(els) })); if (r?.taken?.length) kit.say('Somebody is working on some of that already, so you have the rest.'); if (r && !r.area) kit.say('Somebody is working on that already. What you change there is offered to them.'); return r; }


  const own = () => state.own;
  function barSays() {
    const d = own(), mine = state.areas.find((a) => a.mine), out = [];
    const go = (words, press, ops = null, rel = 'person') => ({ words, press, ops, rel });
    if (aiming) return ['Press a thing, or sweep over several', go('Cancel', () => aim(false))];
    if (d?.kind === 'mine') out.push('Only you see your changes', go('Share', () => act(() => T().share()), async () => opsForShare(d)), go('Use everyone’s', () => act(() => T().drop()), () => opsForEveryone()));
    else if (d) {
      const a = areaFor(d), who = a?.who || (a && a.by !== 'person' ? 'the agent' : a ? 'someone' : null);
      if (d.left) out.push(`${who ?? 'They'} left your changes out`, go('Keep mine', () => act(() => T().withdraw())), go(who ? `Use ${who}’s` : 'Use everyone’s', () => act(() => T().drop()), () => opsForEveryone()));
      else if (d.offered) out.push(`Offered to ${who ?? 'them'}`, go('Withdraw', () => act(() => T().withdraw())));
      else if (d.loose) out.push('Your version', go('Share', () => act(() => T().share()), async () => opsForShare(d)), go('Use everyone’s', () => act(() => T().drop()), () => opsForEveryone()));
      else out.push(`${who ? `${who} is working on this` : 'Your version'}. Your changes are a version of your own`, go('Offer it', () => act(() => T().offer())));
    }
    if (mine) out.push(`You are working on ${mine.label ? `“${short(mine.label, 44)}”` : 'this part'}`, go('Done', () => act(() => T().letGo())));
    return out;
  }
  const parsed = async () => new win.DOMParser().parseFromString(await T().everyone(), 'text/html');
  const src = () => ({
    has: (id) => Boolean(byId(id)),
    shell: (el) => { const c = kit.host().clone(el.cloneNode(false)); return new Map([...c.attributes].filter((a) => kit.kept(el, a.name)).map((a) => [a.name, a.value])); },
    inner: (el) => kit.host().source.inner(el), outer: (el) => kit.host().source.outer(el),
  });
  const opsForEveryone = async () => { const d = await parsed(); return opsBetween(doc.body, d.body, src()); };
  async function opsForShare(d) {
    const [everyone, plan] = await Promise.all([parsed(), T().see(d.id)]), theirs = opsBetween(doc.body, everyone.body, src());
    const run = (op) => { const q = (id) => (id ? everyone.querySelector(`[${ID}="${CSS.escape(id)}"]`) : null), el = q(op.id), t = everyone.createElement('template'); if (op.html !== undefined) t.innerHTML = op.html; if (op.type === 'insert') q(op.parentId)?.insertBefore(t.content, q(op.beforeId)); else if (!el) return; else if (op.type === 'setAttr') { if (op.value === null) el.removeAttribute(op.name); else el.setAttribute(op.name, op.value); } else if (op.type === 'setText') el.textContent = op.text; else if (op.type === 'setInner') el.replaceChildren(t.content); else if (op.type === 'remove') el.remove(); else if (op.type === 'move') q(op.parentId)?.insertBefore(el, q(op.beforeId)); };
    for (const op of plan.ops) run(op);
    return { ops: opsBetween(doc.body, everyone.body, src()).filter((o) => o.name !== BOTH || o.value !== null), not: theirs, since: plan.ops };
  }

  let barKey = '';
  function bar() {
    const act_ = on() && M.level !== 'off' ? active() : [], says = on() ? barSays() : [], panelOpen = kit.panel?.() === 'people';
    const placed = doc.querySelector('[data-marble-do="show people"]');
    if (placed) { placed.setAttribute('data-marble-people-now', act_.map((p) => p.name).join(', ')); if (!act_.length) placed.removeAttribute('data-marble-people-now'); }
    const more = unseen && M.level !== 'off', chip = !placed && (act_.length || more || panelOpen);
    const key = JSON.stringify([says.map((s) => s.words ?? s), act_.map((p) => p.key), more, Boolean(chip)]);
    win.clearTimeout(bar.t);
    if (act_.length) bar.t = later(bar, 1000);
    if (key === barKey && labels.get('bar')?.node.isConnected === Boolean(says.length || chip)) { const l = labels.get('bar'); if (l) l.keep = true; return; }
    barKey = key;
    if (!says.length && !chip) { const l = labels.get('bar'); if (l) { L.drop(l.node); labels.delete('bar'); } return; }
    const l = label('bar', doc.body, key, (n) => {
      for (const s of says) {
        if (typeof s === 'string') { n.append(L.make('span', '', s)); continue; }
        const b = L.make('button', '', s.words); b.type = 'button';
        if (s.ops) looksAhead(b, s.ops, s.rel);
        b.addEventListener('click', s.press);
        n.append(b);
      }
      if (!chip) return;
      const b = L.make('button', 'chip'); b.type = 'button';
      for (const p of act_.slice(0, 3)) { const i = L.make('i', 'who', M.letterOf(p.name)); i.style.setProperty('--t', toneOf(p.rel)); b.append(i); }
      if (act_.length > 3) b.append(`and ${act_.length - 3} more`);
      if (!act_.length) { if (more) b.append(L.make('i', 'dot')); b.append(more ? 'Changes' : 'People'); }
      b.setAttribute('aria-label', act_.length ? `${act_.map((p) => p.name).join(', ')} changing this now. Show who and what.` : more ? 'Something changed that is not on the screen. Show it.' : 'Who else is changing this page');
      b.addEventListener('click', () => { unseen = false; barKey = ''; kit.people(); });
      n.append(b);
    }, 'lab bar');
    l.fixed = true;
    settle();
  }


  let compared = null;
  function compare() {
    win.clearTimeout(compared);
    if (!on() || !own()) { if (compare.shown) { compare.shown = null; for (const [k, l] of labels) if (k.startsWith('else ')) { L.drop(l.node); labels.delete(k); } } return; }
    compared = later(async () => {
      let ops;
      try { ops = await opsForEveryone(); } catch { return; }
      if (!own()) return;
      const B = V.copy().runAll(ops).draw(nowPage());
      const seen = new Set();
      for (const el of doc.querySelectorAll('[data-marble-calc] > [data-marble-drawn], output > [data-marble-drawn], [data-marble-field] > [data-marble-drawn]')) {
        const by = el.parentElement, id = by.getAttribute(ID), there = id ? [...(B.q(id)?.children ?? [])].find((c) => c.hasAttribute('data-marble-drawn')) : null;
        if (!there || there.textContent === el.textContent || by.closest(`[${BOTH}]`)?.contains(by) || !L.seen(by)) continue;
        const key = `else ${id}`; seen.add(key);
        label(key, by, there.textContent, (n) => { n.append(L.make('span', '', `Everyone sees ${there.textContent}`)); }, 'lab tiny');
      }
      for (const [k, l] of labels) if (k.startsWith('else ') && !seen.has(k)) { L.drop(l.node); labels.delete(k); }
      compare.shown = seen;
      settle();
    }, 350);
  }


  let reading = null;
  function read(d) { reading = d.id; kit.people(); }
  const el_ = (tag, props = {}, ...kids) => { const e = Object.assign(doc.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== undefined)); return e; };
  const press = (words, fn, props = {}) => { const b = el_('button', { type: 'button', textContent: words, ...props }); b.addEventListener('click', () => fn(b)); return b; };
  function toggle(words, small, is, fn) {
    const i = el_('input', { type: 'checkbox', checked: is });
    i.setAttribute('role', 'switch');
    i.addEventListener('change', () => fn(i.checked));
    return el_('label', { className: 'switch' }, el_('span', {}, words, el_('small', { textContent: small })), i);
  }
  async function panel(redraw) {
    if (!on()) return { title: 'Who is here', body: [el_('p', { className: 'hint', textContent: 'This page has no host that other people could be in.' })] };
    if (reading) {
      const d = state.drafts.find((x) => x.id === reading), seen_ = d ? await T().see(reading).catch(() => null) : null;
      if (seen_ && !seen_.gone && seen_.pieces.length) {
        const name = d.who || (d.by === 'person' ? 'Someone' : 'An agent'), rel = d.by === 'person' ? 'person' : 'agent';
        const rows = seen_.pieces.map((p) => { const li = el_('li', {}, el_('div', {}, el_('p', { textContent: p.what }))); const ops = async () => (await T().see(d.id, { pieces: [p.id] })).ops; const b = press('Take in', async () => { await act(() => T().take(d.id, { pieces: [p.id] })); redraw(); }); looksAhead(b, ops, rel); li.append(b); return li; });
        const all = press('Take in all', async () => { await act(() => T().take(d.id)); reading = null; redraw(); });
        looksAhead(all, async () => seen_.ops, rel);
        return { title: `${name}’s version`, body: [el_('ul', {}, ...rows)], foot: el_('div', { className: 'row foot' }, press('Leave the rest out', async () => { await act(() => T().leave(d.id)); reading = null; redraw(); }), all) };
      }
      reading = null;
    }
    const now_ = active(), mine = own();
    const folds = [...new Map([...people.values()].filter((p) => p.rel !== 'self').map((p) => [p.key, p])).values()];
    const line = (p, doing) => {
      const at = p.ids?.map(byId).find(Boolean);
      const b = M.folded.has(p.key) ? press('Show', () => { M.fold(p.key, false); redraw(); }) : press('Fold away', () => { M.fold(p.key, true); redraw(); });
      b.setAttribute('aria-label', `${M.folded.has(p.key) ? 'Show' : 'Fold away'} ${p.name}’s changes`);
      return el_('li', {}, el_('div', {}, el_('p', { textContent: p.name }), doing && at ? press(short(titled(at), 40) || 'Go there', () => { kit.closePanel(); at.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, { className: 'link' }) : el_('p', { className: 'when', textContent: M.folded.has(p.key) ? 'Folded away' : doing ? 'Changing this page' : 'Has this open' })), b);
    };
    const seg = el_('div', { className: 'seg' }); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Show other people’s changes');
    for (const [v, words] of [['all', 'As they happen'], ['near', 'Near me'], ['off', 'Never']]) { const b = press(words, () => { M.level = v; quietly('marble:people', v === 'all' ? null : v); if (v !== 'all') M.clear(); redraw(); soon(); }); b.setAttribute('aria-pressed', String(M.level === v)); seg.append(b); }
    const name = el_('input', { value: T().who ?? '', name: 'who', autocomplete: 'name', placeholder: 'Your name' }); name.setAttribute('aria-label', 'Your name'); name.addEventListener('change', () => T().name(name.value));
    return {
      title: now_.length ? `${now_.length === 1 ? 'One person is' : `${now_.length} people are`} changing this` : 'Who is here',
      body: [
        folds.length ? el_('ul', {}, ...now_.map((p) => line(p, true)), ...folds.filter((p) => !now_.some((x) => x.key === p.key)).map((p) => line(p, false))) : el_('p', { className: 'hint', textContent: 'Nobody else has this page open.' }),
        el_('p', { className: 'k', textContent: 'Show other people’s changes' }), seg,
        toggle('Keep my changes to myself', 'Until you share them. Everything else stays live.', mine?.kind === 'mine', (v) => act(async () => { if (v) await T().keepMine(); else await T().share(); redraw(); })),
        press(state.areas.some((a) => a.mine) ? 'Pick another part to work on' : 'Pick a part only you change', () => { kit.closePanel(); aim(true); }, { className: 'wide' }),
        el_('p', { className: 'k', textContent: 'Your changes are signed' }), name,
      ],
      foot: el_('div', { className: 'row foot' }, press('What has changed', () => kit.changes())),
    };
  }

  return {
    start, panel, soon, looksAhead, foresee, unsee, marks: M,
    aim, hold, read,
    get level() { return M.level; },
    shown: () => ({ marks: M.shown(), labels: [...labels].map(([key, l]) => ({ key, words: l.node.innerText?.trim() ?? '', seen: l.node.style.visibility !== 'hidden' })), active: active().map((p) => p.name), unseen }),
    seen: () => { unseen = false; barKey = ''; bar(); },
    opsOf: answer, readBoth, everyones: opsForEveryone,
  };
}

return { together, previewCSS, LABEL_CSS };
})();

const __m_panels = (() => {
const { parseDecl, labelOf } = __m_decl;
const { linesOf, lineName, partsOf } = __m_shape;
const { differences, drawBefore, drawDiff } = __m_diff;
const { schemeOf } = __m_marks;
const CSS = `
/* The page's own styles stop at the panel. */
[data-marble-panel][data-marble-panel], [data-marble-panel][data-marble-panel] * { all: revert; box-sizing: border-box; }
[data-marble-panel][data-marble-panel][data-marble-panel] { position: fixed; inset: 0 0 0 auto; z-index: 2147482500; width: min(360px, 100vw); display: flex; pointer-events: none; font: 14px/1.45 system-ui, sans-serif; color: CanvasText; }
[data-marble-panel][data-marble-panel] section { pointer-events: auto; margin: 12px; flex: 1; min-width: 0; display: flex; flex-direction: column; align-self: flex-start; max-height: calc(100dvh - 24px - var(--marble-shell-top, 0px)); margin-top: calc(12px + var(--marble-shell-top, 0px)); background: Canvas; border: 1px solid color-mix(in srgb, CanvasText 16%, transparent); border-radius: 14px; box-shadow: 0 12px 40px rgb(0 0 0 / .18); overflow: hidden; } [data-marble-panel][data-marble-panel] section:focus { outline: none; }
[data-marble-panel][data-marble-panel] header { display: flex; align-items: center; gap: 8px; padding: 12px 8px 8px 16px; }
[data-marble-panel][data-marble-panel] h2 { font-size: 15px; font-weight: 600; margin: 0; flex: 1; min-width: 0; overflow-wrap: anywhere; }
[data-marble-panel][data-marble-panel] .list { overflow: auto; overscroll-behavior: contain; padding: 0 16px 12px; }
[data-marble-panel][data-marble-panel] ul { list-style: none; margin: 0; padding: 0; }
[data-marble-panel][data-marble-panel] li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; align-items: start; padding: 10px 0; border-top: 1px solid color-mix(in srgb, CanvasText 10%, transparent); }
[data-marble-panel][data-marble-panel] li:first-child { border-top: 0; }
[data-marble-panel][data-marble-panel] p { margin: 0; overflow-wrap: anywhere; }
[data-marble-panel][data-marble-panel] .when, [data-marble-panel][data-marble-panel] .hint { color: color-mix(in srgb, CanvasText 66%, Canvas); font-size: 13px; }
[data-marble-panel][data-marble-panel] .done p:first-child { text-decoration: line-through; color: color-mix(in srgb, CanvasText 66%, Canvas); }
[data-marble-panel][data-marble-panel] .more { grid-column: 1 / -1; }
[data-marble-panel][data-marble-panel] button, [data-marble-panel][data-marble-panel] input, [data-marble-panel][data-marble-panel] select { font: inherit; color: inherit; }
[data-marble-panel][data-marble-panel] button { min-height: 32px; padding: 4px 12px; border-radius: 8px; border: 1px solid color-mix(in srgb, CanvasText 22%, transparent); background: transparent; cursor: pointer; white-space: nowrap; }
[data-marble-panel][data-marble-panel] button:hover { background: color-mix(in srgb, CanvasText 7%, transparent); }
[data-marble-panel][data-marble-panel] button:disabled { opacity: .5; cursor: default; }
[data-marble-panel][data-marble-panel] .plain { border-color: transparent; }
[data-marble-panel][data-marble-panel] :focus-visible { outline: 2px solid Highlight; outline-offset: 1px; }
[data-marble-panel][data-marble-panel] input, [data-marble-panel][data-marble-panel] select { width: 100%; min-height: 34px; padding: 4px 8px; border-radius: 8px; border: 1px solid color-mix(in srgb, CanvasText 26%, transparent); background: Field; color: FieldText; }
[data-marble-panel][data-marble-panel] form { display: grid; gap: 8px; padding: 12px 16px; border-top: 1px solid color-mix(in srgb, CanvasText 10%, transparent); }
[data-marble-panel][data-marble-panel] form .two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
[data-marble-panel][data-marble-panel] label { display: grid; gap: 4px; font-size: 13px; }
[data-marble-panel][data-marble-panel] .edit { grid-column: 1 / -1; padding: 0; border: 0; }
[data-marble-panel][data-marble-panel] .row { display: flex; gap: 8px; justify-content: flex-end; }
[data-marble-panel][data-marble-panel] .seg { display: flex; gap: 2px; padding: 2px; border-radius: 9px; background: color-mix(in srgb, CanvasText 7%, transparent); }
[data-marble-panel][data-marble-panel] .seg button { flex: 1; min-height: 28px; padding: 3px 8px; border: 0; border-radius: 7px; font-size: 13px; }
[data-marble-panel][data-marble-panel] .seg button[aria-pressed="true"] { background: Canvas; box-shadow: 0 1px 3px rgb(0 0 0 / .16); }
[data-marble-panel][data-marble-panel] .segs { display: grid; gap: 6px; padding: 0 16px 10px; }
[data-marble-panel][data-marble-panel] .k { margin: 14px 0 6px; font-size: 13px; color: color-mix(in srgb, CanvasText 66%, Canvas); }
[data-marble-panel][data-marble-panel] .switch { display: flex; align-items: center; gap: 12px; margin-top: 14px; font-size: 14px; cursor: pointer; }
[data-marble-panel][data-marble-panel] .switch span { flex: 1; } [data-marble-panel][data-marble-panel] .switch small { display: block; font-size: 13px; color: color-mix(in srgb, CanvasText 66%, Canvas); }
[data-marble-panel][data-marble-panel] .switch input { width: 18px; min-height: 18px; margin: 0; }
[data-marble-panel][data-marble-panel] .wide { width: 100%; margin-top: 14px; white-space: normal; }
[data-marble-panel][data-marble-panel] .link { min-height: 0; padding: 0; border: 0; font-size: 13px; text-decoration: underline; text-align: start; white-space: normal; }
[data-marble-panel][data-marble-panel] .foot { padding: 10px 16px; border-top: 1px solid color-mix(in srgb, CanvasText 10%, transparent); }
[data-marble-panel][data-marble-panel] li.on { background: color-mix(in srgb, CanvasText 6%, transparent); box-shadow: -8px 0 0 color-mix(in srgb, CanvasText 6%, transparent), 8px 0 0 color-mix(in srgb, CanvasText 6%, transparent); }
@media (max-width: 560px) {
[data-marble-panel][data-marble-panel][data-marble-panel] { inset: auto 0 0 0; width: 100vw; }
[data-marble-panel][data-marble-panel] section { margin: 0; max-height: 70dvh; border-radius: 16px 16px 0 0; border-width: 1px 0 0; padding-bottom: env(safe-area-inset-bottom); }
[data-marble-panel][data-marble-panel] button { min-height: 40px; } [data-marble-panel][data-marble-panel] input, [data-marble-panel][data-marble-panel] select { min-height: 42px; font-size: 16px; }
}
`;

const PLAIN = { text: 'words', 'long-text': 'words with styles', toggle: 'yes or no', string: 'a short text', money: 'an amount of money', number: 'a number', percent: 'a percentage', rating: 'a rating', date: 'a date', time: 'a time', datetime: 'a date and time', month: 'a month', dates: 'dates', tags: 'tags', person: 'a person', email: 'an email address', url: 'a link', color: 'a colour', place: 'a place', image: 'a picture', file: 'a file', code: 'code' };
const NEW = [['words', 'Words'], ['number', 'Number'], ['money', 'Money'], ['yes/no', 'Yes or no'], ['date', 'Date'], ['|', 'One of a few options'], ['calc', 'Worked out from the others']];
function sayLine(line, decl) {
  if (/^must\s*:/.test(line)) return { name: 'Rule', is: decl.rules.find((r) => line.includes(r.says))?.says || line.slice(5).trim() };
  const act = line.match(/^do\s+([^\s:]+)\s*:\s*([\s\S]*)$/);
  if (act) return { name: labelOf(act[1]), is: `a button: ${act[2]}` };
  const f = decl.fields.get(lineName(line)), name = f?.label || labelOf(lineName(line));
  if (!f) return { name, is: line };
  if (f.calc) return { name, is: `worked out: ${f.calc}` };
  if (f.type === 'choice') return { name, is: f.options.map((o) => o.label).join(', ') };
  if (f.type === 'these') return { name, is: `some of ${f.these.name}${f.these.where ? `: where ${f.these.where}` : ''}` };
  if (f.type === 'records') return { name, is: `a list of ${f.list}` };
  if (f.type === 'ref' || f.type === 'refs') return { name, is: f.type === 'ref' ? `one ${f.of}` : `some of ${f.of}` };
  const more = [f.min !== undefined && f.min !== null ? `at least ${f.min}` : '', f.max !== undefined && f.max !== null ? `at most ${f.max}` : '', f.required ? 'always filled in' : ''].filter(Boolean);
  return { name, is: [PLAIN[f.type] || f.type, ...more].join(', ') };
}
const nameFrom = (s) => String(s).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-$/g, '');

function panels(kit) {
  const { doc, win } = kit;
  let box = null, open = null, from = null;

  const make = (tag, props = {}, ...kids) => { const el = Object.assign(doc.createElement(tag), props); el.append(...kids.filter((k) => k !== null)); return el; };
  const button = (text, press, props = {}) => { const b = make('button', { type: 'button', textContent: text, ...props }); b.addEventListener('click', () => press(b)); return b; };
  function sheet(title, body, foot = null, top = null) {
    if (!box?.isConnected) {
      from = doc.activeElement;
      box = doc.createElement('div');
      box.setAttribute('data-marble-transient', '');
      box.setAttribute('data-marble-panel', '');
      box.style.setProperty('color-scheme', schemeOf(doc, win), 'important');
      for (const type of ['keydown', 'click', 'input', 'change', 'paste', 'copy', 'pointerdown']) box.addEventListener(type, (e) => { if (type === 'keydown') keys(e); e.stopPropagation(); });
      kit.quiet(() => doc.body.appendChild(box));
    }
    const at = box.querySelector('.list')?.scrollTop || 0;
    const list = make('div', { className: 'list' }, ...body.filter(Boolean));
    const el = make('section', {}, make('header', {}, make('h2', { textContent: title }), button('Close', close, { className: 'plain' })), ...(top ? [top] : []), list, ...(foot ? [foot] : []));
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', title); el.tabIndex = -1;
    kit.quiet(() => box.replaceChildren(make('style', { textContent: CSS }), el));
    list.scrollTop = at;
    return el;
  }
  function close() {
    if (!box) return;
    unlook(true);
    kit.quiet(() => box.remove());
    box = null; open = null;
    kit.people?.soon();
    if (from?.isConnected) from.focus?.({ preventScroll: true });
  }
  const typing = () => !!box?.contains(doc.activeElement) && doc.activeElement.matches('input, select');

  const who = (by) => (by === 'person' ? 'By hand' : by === 'page' ? 'By this page’s own script' : by === 'outside' ? 'In the file, outside this page' : by === 'restore' ? 'Restored' : `By ${labelOf(String(by).replace(/^(agent|person):/, ''))}`);
  const when = (t) => { const d = new Date(t), today = d.toDateString() === new Date().toDateString(); return new Intl.DateTimeFormat(undefined, today ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' }).format(d); };
  let limit = 40, said = new Map(), mode = 'both', only = false;

  let looking = null, pinned = null;
  const plans = new Map();
  async function planOf(c, undoer) {
    const key = `${(undoer ?? c).id} ${kit.host().status?.v}`;
    if (!plans.has(key)) plans.set(key, kit.host().takeBack(undoer ?? c, { plan: true }).catch(() => null));
    return plans.get(key);
  }
  async function look(c, undoer, li) {
    looking = c.id;
    for (const x of box?.querySelectorAll('li.on') ?? []) x.classList.remove('on');
    li?.classList.add('on');
    const p = await planOf(c, undoer);
    if (looking !== c.id || !open) return;
    if (!p?.ops?.length) { kit.preview.hide(); kit.ring(c.ids.map((id) => kit.host().byId(id)).find((e) => e?.isConnected) || null); return; }
    kit.ring(null);
    const now = kit.preview.copy(), other = kit.preview.copy().runAll(p.ops);
    other.draw({ model: kit.model(), q: (id) => kit.host().byId(id) });
    const [A, B] = undoer ? [now, other] : [other, now];
    A.mount({ hidden: mode !== 'before' }); B.mount({ hidden: mode === 'before' });
    const back = undoer ? p.ops : inverse(p.ops, p.undo), list = differences(A, B, back, kit.kept);
    const tone = kit.tone(c), lit = mode === 'before' ? drawBefore(A, list, { tone }) : drawDiff(A, B, list, { mode, tone });
    const show = mode === 'before' ? A : B;
    if (mode === 'both') B.html.dataset.marbleShows = 'both';
    kit.preview.show(show, { lit, free: free() });
    (show === A ? B : A).remove();
  }
  const inverse = (ops, undo) => (undo?.length ? undo : ops);
  const free = () => { const r = box?.querySelector('section')?.getBoundingClientRect(); return r && r.width > win.innerWidth * 0.7 ? { top: 0, bottom: r.top } : { top: 0, bottom: win.innerHeight, ...(r ? { right: r.left } : {}) }; };
  function unlook(all = false) {
    if (all) pinned = null;
    looking = null;
    kit.preview?.hide(); kit.ring(null);
    for (const x of box?.querySelectorAll('li.on') ?? []) x.classList.remove('on');
    if (pinned) { const [c, u] = pinned, li = [...(box?.querySelectorAll('li') ?? [])].find((x) => x.dataset.c === c.id); if (li) look(c, u, li); }
  }
  const segs = (list, is, set, label) => { const g = make('div', { className: 'seg' }); g.setAttribute('role', 'group'); g.setAttribute('aria-label', label); for (const [v, words] of list) { const b = button(words, () => { set(v); for (const x of g.children) x.setAttribute('aria-pressed', String(x === b)); }); b.setAttribute('aria-pressed', String(v === is)); g.append(b); } return g; };
  async function changes({ of = null } = {}) {
    const host = kit.host();
    if (!host?.changes) return kit.say('This page has no host that keeps its changes.', null);
    let list;
    try { list = await host.changes({ of, limit }); } catch (e) { return kit.say(`The changes could not be read: ${e.message}.`, null); }
    const fresh = open?.what !== 'changes';
    open = { what: 'changes', of };
    const backs = list.filter((c) => c.back);
    const rows = list.filter((c) => !c.back).map((c) => {
      const undoer = c.takenBack ? backs.find((b) => !b.takenBack && c.vs.every((v) => b.back.includes(v))) : null;
      const li = make('li', { className: c.takenBack ? 'done' : '' },
        make('div', {}, make('p', { textContent: c.note || c.what.join('. ') || 'Changed the page' }), make('p', { className: 'when', textContent: `${c.who ? (c.who === host.together?.who && c.by === 'person' ? 'You' : c.who) : who(c.by)}, ${when(c.t)}` })),
        c.takenBack ? (undoer ? button('Put back', (b) => take(undoer, b, c)) : null) : button('Take back', (b) => take(c, b, c)));
      const told = said.get(c.id);
      if (told) li.append(make('div', { className: 'more' }, make('p', { className: 'hint', textContent: told.words }), told.needs ? make('div', { className: 'row' }, button(`Take back all ${told.needs.length + c.vs.length}`, (b) => take({ vs: [...new Set([...c.vs, ...told.needs])] }, b, c))) : null));
      li.dataset.c = c.id;
      let t = null;
      const show = () => { win.clearTimeout(t); look(c, undoer, li); }, gone = () => { win.clearTimeout(t); t = win.setTimeout(() => { if (looking === c.id || pinned) unlook(); }, 40); };
      li.addEventListener('pointerenter', (e) => { if (e.pointerType === 'touch') return; win.clearTimeout(t); t = win.setTimeout(show, looking ? 0 : 70); });
      li.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch' || !pinned) gone(); });
      li.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) show(); });
      li.addEventListener('focusout', gone);
      li.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && !e.target.closest('button')) show(); });
      li.addEventListener('click', (e) => { if (e.target.closest('button')) return; const was = pinned?.[0].id === c.id; pinned = was ? null : [c, undoer]; if (was) unlook(); else show(); });
      return li;
    });
    const el = sheet(of ? 'What has changed here' : 'What has changed', [rows.length ? make('ul', {}, ...rows) : make('p', { className: 'hint', textContent: 'Nothing has changed since this page was first kept.' }), list.length >= limit ? make('div', { className: 'row' }, button('Show earlier', () => { limit += 60; changes({ of }); })) : null], null,
      rows.length && host.takeBack && kit.preview ? make('div', { className: 'segs' },
        segs([['before', 'Before'], ['both', 'Both'], ['after', 'After']], mode, (v) => { mode = v; const at = pinned ?? null; if (at) unlook(); }, 'How a change is shown'),
        host.together?.available ? segs([['all', 'Take back for everyone'], ['me', 'Only for me']], only ? 'me' : 'all', (v) => { only = v === 'me'; }, 'Who a change is taken back for') : null) : null);
    if (fresh) el.focus();
    return list;
  }
  async function take(change, b, row) {
    b.disabled = true;
    unlook(true);
    let p;
    try { if (only && kit.host().together?.available && !kit.host().together.state.own) await kit.host().together.keepMine(); p = await kit.host().takeBack(change); } catch (e) { p = { refused: true, says: `That did not work: ${e.message}.` }; }
    said = new Map();
    if (p.refused) said.set(row.id, { words: p.says, needs: p.needs?.length ? p.needs : null });
    else if (p.kept?.length) said.set(row.id, { words: `${p.kept.length === 1 ? 'One thing was' : `${p.kept.length} things were`} left, because ${p.kept.length === 1 ? 'it has' : 'they have'} been changed since.` });
    else if (!p.changed) said.set(row.id, { words: 'Nothing was left of it to take back.' });
    kit.refresh();
    await changes({ of: open?.of ?? null });
    return p;
  }

  const kindOf = (el) => (el.getAttribute('data-marble-part') || '').split('{')[0].trim();
  function kindsHere() {
    const out = new Map();
    for (const el of doc.querySelectorAll('[data-marble-part]')) if (!el.closest('[data-marble-transient]') && parseDecl(el.getAttribute('data-marble-part')).declared && !out.has(kindOf(el))) out.set(kindOf(el), el);
    return out;
  }
  let editing = null, wrong = null;
  function fields(target = null) {
    const kinds = kindsHere();
    if (!kinds.size) return kit.say('Nothing on this page says what it is made of.', null);
    let kind = typeof target === 'string' ? target : target?.closest?.('[data-marble-part]') ? kindOf(target.closest('[data-marble-part]')) : null;
    if (!kinds.has(kind)) kind = [...kinds.keys()].sort((a, b) => partsOf(doc, b).length - partsOf(doc, a).length)[0];
    const fresh = open?.what !== 'fields';
    if (fresh || open.kind !== kind) { editing = null; wrong = null; }
    open = { what: 'fields', kind };
    const n = partsOf(doc, kind).length;
    const decl = parseDecl(kinds.get(kind).getAttribute('data-marble-part'));
    const go = (g) => {
      const p = kit.run({ do: 'declare', kind, ...g }, { quiet: true });
      wrong = p.refused ? p.says : null;
      if (!p.refused) editing = null;
      fields(kind);
      return p;
    };
    const rows = linesOf(decl.source).map((line) => {
      const name = lineName(line), { name: title, is } = sayLine(line, decl);
      if (editing === name) {
        const input = make('input', { value: line, spellcheck: false, name: 'line' });
        input.setAttribute('aria-label', title);
        const f = make('form', { className: 'edit' }, input, wrong ? make('p', { className: 'hint', textContent: wrong, role: 'alert' }) : null,
          make('div', { className: 'row' }, button('Remove', () => go({ remove: name })), button('Cancel', () => { editing = null; wrong = null; fields(kind); }), make('button', { type: 'submit', textContent: 'Save' })));
        f.addEventListener('submit', (e) => { e.preventDefault(); go({ name, line: input.value }); });
        return make('li', {}, f);
      }
      const edit = button('Change', () => { editing = name; wrong = null; fields(kind); box.querySelector('.edit input').focus(); });
      edit.setAttribute('aria-label', `Change ${title}`);
      return make('li', {}, make('div', {}, make('p', { textContent: title }), make('p', { className: 'when', textContent: is })), edit);
    });
    const called = make('input', { name: 'called', required: true, autocomplete: 'off' });
    const type = make('select', { name: 'type' }, ...NEW.map(([value, text]) => make('option', { value, textContent: text })));
    const how = make('input', { name: 'how', autocomplete: 'off' });
    const words = doc.createTextNode('');
    const more = make('label', { hidden: true }, words, how);
    const ask = () => { const v = type.value; more.style.display = v === '|' || v === 'calc' ? '' : 'none'; words.data = v === '|' ? 'Options, separated by commas' : 'From, such as amount / 2'; };
    more.hidden = false; ask();
    type.addEventListener('change', ask);
    const add = make('form', {}, make('div', { className: 'two' }, make('label', {}, 'Name', called), make('label', {}, 'Kind of value', type)), more,
      wrong && editing === null ? make('p', { className: 'hint', textContent: wrong, role: 'alert' }) : null,
      make('div', { className: 'row' }, make('button', { type: 'submit', textContent: n === 1 ? 'Add' : `Add to all ${n || ''}`.trim() })));
    add.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = nameFrom(called.value), given = called.value.trim();
      const label = labelOf(name) === given.replace(/^./, (c) => c.toUpperCase()) ? '' : `, '${given.replace(/['’;]/g, '’')}'`;
      const is = type.value === '|' ? how.value.split(/[,|]/).map((o) => o.trim()).filter(Boolean).map((o) => (/^[a-z0-9][\w-]*$/.test(o) ? o : `'${o.replace(/'/g, '’')}'`)).join(' | ') : type.value === 'calc' ? `calc(${how.value.trim()})` : type.value;
      const keep = [called.value, type.value, how.value];
      if (decl.fields.has(name)) wrong = `There is already something called ${labelOf(name)}.`;
      else if (type.value === '|' && !is.includes('|')) wrong = 'Give at least two options.';
      else { const p = go({ line: `${name}: ${is}${label}` }); if (!p.refused) { box.querySelector('[name=called]').focus(); return; } }
      editing = null; fields(kind);
      const f = box.querySelector('form:not(.edit)');
      f.called.value = keep[0]; f.type.value = keep[1]; f.how.value = keep[2]; f.type.dispatchEvent(new win.Event('change'));
    });
    const pick = kinds.size > 1 ? make('select', { name: 'kind' }, ...[...kinds.keys()].map((k) => make('option', { value: k, textContent: labelOf(k), selected: k === kind }))) : null;
    pick?.setAttribute('aria-label', 'Kind of part');
    pick?.addEventListener('change', () => fields(pick.value));
    const el = sheet(n === 1 ? `What this ${kind.replace(/-/g, ' ')} has` : `What every ${kind.replace(/-/g, ' ')} has`, [pick, make('ul', {}, ...rows)], add);
    if (fresh) el.focus();
    return kind;
  }

  async function people() {
    const fresh = open?.what !== 'people';
    open = { what: 'people' };
    const { title, body, foot } = await kit.people.panel(() => { if (open?.what === 'people') people(); });
    if (open?.what !== 'people') return;
    const el = sheet(title, body, foot ?? null);
    if (fresh) el.focus();
  }

  let wait = null;
  function refresh() {
    if (!open || typing()) return;
    clearTimeout(wait);
    if (open.what === 'fields') { const s = partsOf(doc, open.kind)[0]?.getAttribute('data-marble-part'); if (s !== open.seen) { fields(open.kind); if (open) open.seen = s; } return; }
    wait = setTimeout(() => { if (looking || pinned) { refresh(); return; } if (open?.what === 'changes') changes({ of: open.of }); else if (open?.what === 'people' && !box.matches(':hover')) people(); }, 500);
  }
  function keys(e) {
    if (e.key === 'Escape' && open) { close(); return; }
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented || !/^Key[HEP]$/.test(e.code)) return;
    const a = doc.activeElement;
    if (typing() || (a && (a.isContentEditable || a.matches('input, textarea, select')))) return;
    const what = { KeyH: 'changes', KeyE: 'fields', KeyP: 'people' }[e.code];
    if ((what === 'fields' && !kindsHere().size) || (what === 'people' && !kit.host()?.together?.available)) return;
    e.preventDefault();
    if (open?.what === what) close(); else if (what === 'changes') changes(); else if (what === 'people') people(); else fields(kit.selected());
  }
  doc.addEventListener('keydown', keys);
  return { changes, fields, people, close, refresh, open: () => open?.what ?? null };
}

return { sayLine, panels };
})();

const __m_people = (() => {
const { readModel } = __m_core;
const { panels } = __m_panels;
const { previewer } = __m_preview;
const { previewCSS, together } = __m_together;
const { schemeOf, toneOf } = __m_marks;
const ID = 'data-marble-id';

function people(win = window) {
  if (win.marblePeople) return win.marblePeople;
  if (win.marbleRecords?.people) return null;
  const doc = win.document;
  let host = win.marble?.op ? win.marble : null;
  const me = () => doc.body?.getAttribute('data-marble-me') || host?.who || host?.together?.who || null;
  const idOf = (el) => {
    let id = host.id(el);
    if (!id) { (host.address || host.ensureIds)?.call(host, [el]); id = host.id(el); }
    if (!id) throw new Error('an element could not be given an id');
    return id;
  };
  const quiet = (fn) => fn();
  const kept = (el, name) => !name.startsWith('data-marble-choice');
  const put = (name, css) => {
    let box = doc.querySelector(`[${name}]`);
    if (box) return box;
    box = doc.createElement('div');
    box.setAttribute('data-marble-transient', '');
    box.setAttribute(name, '');
    box.style.cssText = css;
    (doc.body || doc.documentElement).appendChild(box);
    return box;
  };
  function say(words) {
    const box = put('data-marble-says', 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);max-width:min(92vw,420px);padding:10px 14px;border-radius:10px;background:CanvasText;color:Canvas;font:14px/1.35 system-ui,sans-serif;z-index:2147483000;pointer-events:none;transition:opacity .2s');
    box.setAttribute('role', 'status');
    box.textContent = words;
    box.style.opacity = '1';
    clearTimeout(say.t);
    say.t = setTimeout(() => { box.style.opacity = '0'; }, 3200);
  }
  function ring(el) {
    const old = doc.querySelector('[data-marble-ringed]');
    const r = el?.getBoundingClientRect();
    if (!r?.width) { old?.remove(); return; }
    const box = put('data-marble-ringed', '');
    box.style.cssText = `position:fixed;left:${r.left - 4}px;top:${r.top - 4}px;width:${r.width + 8}px;height:${r.height + 8}px;border:2px solid Highlight;border-radius:8px;box-sizing:border-box;pointer-events:none;z-index:2147482400`;
  }

  const refresh = () => { P.refresh(); W.soon(); };
  const model = () => readModel(doc, { me: me() });
  const V = previewer({ doc, win, quiet, me, colours: () => previewCSS(schemeOf(doc, win)) });
  const W = together({
    doc, win, quiet, say, idOf, newId: () => host.newId(), host: () => host, preview: V, model, refresh, kept,
    file(ops, { note }) {
      const undo = [], change = ops.length > 1 ? host.newId() : null;
      for (const op of ops) { const back = host.invert(op); if (back) undo.unshift(back); host.apply(op); }
      for (const op of ops) host.op(op, { immediate: true, ...(note ? { note } : {}), ...(change ? { change } : {}) });
      host.record({ redo: ops, undo });
      refresh();
      return { ops, undo };
    },
    panel: () => P.open(), people: () => P.people(), changes: () => P.changes(), closePanel: () => P.close(),
  });
  const P = panels({ doc, win, quiet, say, run: () => ({ refused: true }), refresh, host: () => host, preview: V, model, people: W, kept, tone: (c) => toneOf(c.by === 'person' || c.by === 'page' ? 'person' : 'agent'), ring, selected: () => null });

  const begin = (m) => {
    host = m;
    W.start();
    host.together?.tell?.();
  };
  const ready = () => { if (host) begin(host); else win.addEventListener('marble:ready', (e) => begin(e.detail || win.marble), { once: true }); };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', ready); else ready();
  for (const type of ['marble:ops', 'marble:together']) doc.addEventListener(type, () => P.refresh());

  win.marblePeople = {
    people: () => P.people(), changes: (of) => P.changes({ of: of || null }), close: () => P.close(), open: () => P.open(),
    shown: W.shown, aim: W.aim, hold: W.hold, everyones: W.everyones, readBoth: W.readBoth, opsOf: W.opsOf,
  };
  return win.marblePeople;
}

return { people };
})();
__m_people.people(window);
})();
