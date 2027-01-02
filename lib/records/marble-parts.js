// Marble parts tools (marble 0.5.2). Built by scripts/build-records.js from lib/records; edit those.
(() => {
if (window.marbleParts) return;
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

const __m_link = (() => {

const { setsNow, stored, formatWorked, recordOf, collectionOf, TYPES, isListEl, ownerHolderEl, calc, titleOf, named, display, declOn, choicesFrom, seenIn, fieldFor, isOf, cannot, lockedNow, meAt } = __m_core;
const { parsePlace, parseLink, formatDecl, formatLink, linkOn, saidOn, LINK, SEEN, agreedOn, withAgreed, itemsSeen } = __m_decl;
const BOTH = 'data-marble-both';
const json = (s) => { try { return JSON.parse(s || 'null'); } catch { return null; } };
function mark(str) { let h = 5381; for (const c of String(str)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); }
const readBoth = (el) => { const l = json(el?.getAttribute(BOTH)); return Array.isArray(l) ? l : []; };
const writeBoth = (l) => (l.length ? JSON.stringify(l) : null);
const nameOfItem = (el) => el.getAttribute('data-marble-key') || el.getAttribute('data-marble-id');
const findAt = (root, id) => root.querySelector(`[data-marble-id="${id}"]`) || root.querySelector(`[data-marble-key="${id}"]`);

function mergeWords(base, a, b) {
  if (base === undefined || base === null) return null;
  const span = (x) => { let i = 0; while (i < base.length && i < x.length && base[i] === x[i]) i++; let j = 0; while (j < base.length - i && j < x.length - i && base[base.length - 1 - j] === x[x.length - 1 - j]) j++; return { from: i, to: base.length - j, put: x.slice(i, x.length - j) }; };
  const p = span(a), q = span(b);
  const [one, two] = p.from <= q.from ? [p, q] : [q, p];
  if (one.to > two.from || (one.from === two.from && one.to === two.to)) return null;
  return base.slice(0, one.from) + one.put + base.slice(one.to, two.from) + two.put + base.slice(two.to);
}

const plain = (v) => (v === null || v === undefined ? null : String(v));
const worked = (v) => (v === null || v === undefined || v === false ? null : v === true ? '' : typeof v === 'number' ? String(Math.round(v * 1e9) / 1e9) : typeof v === 'object' ? v.iso ?? null : String(v));
const unnamed = (v) => (typeof v === 'string' ? v.replace(/ data-marble-id="[^"]*"/g, '') : v);
function valueAt(model, rec, f) {
  f = fieldFor(rec, f);
  if (f.calc || f.ast) { try { return worked(calc(model, f.ast, rec)); } catch { return null; } }
  const v = plain(stored(rec, f.name));
  return f.type === 'rich' ? unnamed(v) : v;
}
const listsOf = (rec, name) => rec.sub?.[name]?.containers || [];
const whereOf = (c) => parsePlace(c.getAttribute('data-marble-field'))?.where || '';
function across(from, value, fromF, toF, model, rec) {
  if (value === null || fromF.type === toF.type) return value;
  if (fromF.type === 'refs' && toF.type === 'string') return display(fromF, value, model) || value;
  if (fromF.type === 'ref' && toF.type === 'string') return display(fromF, value, model) || value;
  if (fromF.type === 'string' && toF.type === 'ref') { const t = named(from, rec.coll.scope, toF.of); const hit = t?.records.find((r) => titleOf(r) === value); return hit ? hit.key || hit.id : value; }
  return value;
}

function markOf(model, rec, other = null) {
  const out = [], kept = (f) => f && !f.calc && !f.ast && TYPES[f.type] !== 'records' && f.type !== 'these';
  for (const f of rec.coll.schema.fields.values()) {
    const g = other?.schema.fields.get(f.name);
    if (!kept(f) || (other && (!kept(g) || (f.type === 'string') !== (g.type === 'string')))) continue;
    out.push(`${f.name}=${stored(rec, f.name) ?? ''}`);
  }
  return mark(out.sort().join('|'));
}

const now = (side, el) => (side.fresh && el ? side.fresh(el) || el : el);
function keepInStep(here, there, el, line, { who = null } = {}) {
  const did = { here: 0, there: 0, both: [], refused: [], gone: false };
  el = now(here, el);
  const target = findAt(there.model().root, line.id);
  if (!target) { did.gone = true; return did; }
  const others = linkOn(el).filter((l) => l !== line && !(l.id === line.id && l.way === line.way && String(l.names) === String(line.names)));
  const skip = new Set(others.flatMap((l) => l.names || []));
  const wants = (n) => (line.names ? line.names.includes(n) : !skip.has(n));
  const ctx = { here, there, did, who, way: line.way };
  if (isListEl(target)) {
    const rec = recordOf(here.model(), el);
    const names = line.names || [...rec.coll.schema.fields.values()].filter((f) => f.type === 'records').map((f) => f.name);
    for (const n of names) for (const c of listsOf(recordOf(here.model(), now(here, el)), n)) stepList(ctx, c, target);
    return did;
  }
  stepPart(ctx, el, target, wants, line.field);
  return did;
}

function stepPart(ctx, a, b, wants = () => true, as = null) {
  const { here, there, did, way } = ctx;
  a = now(here, a); b = now(there, b);
  let ma = here.model(), mb = there.model();
  const ra = recordOf(ma, a), rb = recordOf(mb, b);
  if (!ra || !rb || ra.el !== a) return;
  const agreed = agreedOn(a);
  const next = { ...agreed };
  const toHere = {}, toThere = {}, pairs = [], shut = [];
  for (const f0 of ra.coll.schema.fields.values()) {
    const fa = fieldFor(ra, f0);
    if (!isOf(ra, f0) || !wants(fa.name) || fa.calc || fa.ast) continue;
    const fb = fieldFor(rb, rb.coll.schema.fields.get(as || fa.name));
    if (!fb || !isOf(rb, rb.coll.schema.fields.get(as || fa.name))) continue;
    if (fa.type === 'records') { if (fb.type === 'records') pairs.push([fa.name, fb.name]); continue; }
    if (fb.type === 'records' || fa.type === 'these' || fb.type === 'these') continue;
    if (fa.type === 'choice' && fb.type === 'ref' && sameChoices(here, there, a, fa, fb)) { did.here += 1; a = now(here, a); ma = here.model(); }
    const mine = valueAt(ma, ra, fa), theirs = across(mb, valueAt(mb, rb, fb), fb, fa, mb, rb);
    const shutThere = !!fb.locked && !!lockedNow(mb, rb, fb), follow = way === 'from' || !!fb.calc || !!fb.ast || shutThere || (fb.type === 'refs' && fa.type === 'string');
    const known = fa.name in agreed, was = known ? (fa.type === 'rich' ? unnamed(agreed[fa.name]) : agreed[fa.name]) : undefined;
    if (shutThere && way === 'with') shut.push({ fa, fb, mine, theirs, was, known });
    if (mine === theirs) { next[fa.name] = mine; dropBoth(ctx, a, b, ra, rb, fa, fb, mine); continue; }
    if (follow || (known && mine === was)) { toHere[fa.name] = theirs; next[fa.name] = theirs; continue; }
    if (known && theirs === was) { toThere[fb.name] = { v: across(ma, mine, fa, fb, mb, rb), from: fa.name, mine, theirs }; next[fa.name] = mine; continue; }
    const joined = TYPES[fa.type] === 'words' && known ? mergeWords(was, mine ?? '', theirs ?? '') : null;
    if (joined !== null) { toHere[fa.name] = joined; toThere[fb.name] = { v: joined, from: fa.name, mine, theirs }; next[fa.name] = joined; continue; }
    toHere[fa.name] = theirs; next[fa.name] = theirs;
    if (!fa.latest) keepBoth(ctx, a, b, ra, rb, fa, fb, mine);
  }
  sendAct(ctx, { a, b, ra, rb, shut, toHere, toThere, next });
  a = now(here, a); b = now(there, b);
  if (Object.keys(toThere).length) {
    const send = (values) => there.do({ do: 'set', record: b, values, link: true });
    const p = send(Object.fromEntries(Object.entries(toThere).map(([k, x]) => [k, x.v])));
    if (p?.refused) {
      for (const [k, x] of Object.entries(toThere)) {
        const q = Object.keys(toThere).length > 1 ? send({ [k]: x.v }) : p;
        if (!q?.refused) { did.there += 1; continue; }
        did.refused.push({ field: x.from, value: x.mine, says: q.says });
        toHere[x.from] = x.theirs; next[x.from] = x.theirs;
        keepBoth(ctx, a, null, ra, null, ra.coll.schema.fields.get(x.from), null, x.mine, q.says);
      }
    } else did.there += Object.keys(toThere).length;
  }
  if (Object.keys(toHere).length) {
    const p = here.do({ do: 'set', record: a, values: toHere, link: true });
    if (p?.refused) did.refused.push({ says: p.says }); else did.here += Object.keys(toHere).length;
  }
  a = now(here, a); b = now(there, b);
  const text = withAgreed(a, next);
  if (text !== a.getAttribute(SEEN)) here.attr(a, SEEN, text);
  stepSettled(ctx, a, b);
  for (const [na, nb] of pairs) {
    a = now(here, a); b = now(there, b);
    const ca = listsOf(recordOf(here.model(), a), na), cb = listsOf(recordOf(there.model(), b), nb);
    for (const c of ca) { const d = cb.find((x) => whereOf(x) === whereOf(c)) || (cb.length === 1 && ca.length === 1 ? cb[0] : null); if (d) stepList(ctx, c, d, declOn(a)?.fields.get(na)?.link?.way === 'some'); }
  }
}

function sendAct(ctx, { a, b, ra, rb, shut, toHere, toThere, next }) {
  const { here, there, did } = ctx, changed = shut.filter((x) => x.known && x.mine !== x.was && x.theirs === x.was && x.fa.locked && x.mine !== x.theirs);
  if (!changed.length) return;
  const model = there.model(), says = (act) => changed.every((x) => { const s = setsNow(model, rb, act).find((y) => !y.up && !y.list && y.field === x.fb.name); if (!s) return false; try { return worked(s.ast ? calc(model, s.ast, rb) : null) === x.mine || /\b(now|today)\b/.test(s.expr || ''); } catch { return false; } });
  const act = [...(rb.coll.schema.acts?.values() || [])].find((x) => isOf(rb, x) && says(x.byKind?.get(rb.kind) || x));
  if (!act) return;
  const no = cannot(model, rb, act.name), p = no ? { refused: true, says: no } : there.do({ do: 'act', record: b, act: act.name });
  if (p?.refused) { for (const x of changed) did.refused.push({ field: x.fa.name, value: x.mine, says: p.says }); return; }
  did.there += 1;
  const after = recordOf(there.model(), now(there, b));
  for (const s of setsNow(model, rb, act)) { const fb = !s.up && !s.list && rb.coll.schema.fields.get(s.field), fa = fb && ra.coll.schema.fields.get(s.field); if (!fa || fa.calc || fa.ast) continue; delete toThere[fb.name]; const v = across(there.model(), valueAt(there.model(), after, fb), fb, fa, there.model(), after); toHere[fa.name] = v; next[fa.name] = v; }
}

const SETTLED = 'data-marble-settled';
function stepSettled(ctx, a, b) {
  const { here, there, did } = ctx;
  const list = here.text ? [...a.querySelectorAll(`[${SETTLED}]`)].filter((e) => ownerHolderEl(e) === a) : [];
  if (!list.length) return;
  const mb = there.model(), rb = recordOf(mb, b);
  for (const e of list) {
    const said = e.getAttribute(SETTLED), out = mb.outputs.find((o) => o.recEl === rb.el && o.expr === said), f = rb.coll.schema.fields.get(said);
    let text = null;
    try { text = out?.ast ? formatWorked(calc(mb, out.ast, rb, null, out.el), out.shape, mb) : f ? (f.ast ? formatWorked(calc(mb, f.ast, rb), f, mb) : display(f, rb.values[said], mb)) : null; } catch { text = null; }
    if (text !== null && text !== e.textContent) { here.text(now(here, e), text); did.here += 1; }
  }
}

function sameChoices(here, there, a, fa, fb) {
  const list = choicesFrom(there.model(), fb);
  if (!list || JSON.stringify(list.map((o) => [o.value, o.label])) === JSON.stringify(fa.options.map((o) => [o.value, o.label]))) return false;
  const rec = recordOf(here.model(), a), els = rec.coll.single ? [a] : rec.coll.records.map((r) => r.el);
  const said = els.map(declOn).find(Boolean);
  if (!said?.fields.has(fa.name)) return false;
  const text = formatDecl({ ...said, fields: new Map([...said.fields].map(([k, f]) => [k, k === fa.name ? { ...f, options: list.map(({ value, label }) => ({ value, label })) } : f])) });
  const was = els.filter(declOn).map((e) => [e, e.getAttribute('data-marble-part')]);
  const said1 = { ...said, fields: new Map([...said.fields].map(([k, f]) => [k, k === fa.name ? { ...f, options: list.map(({ value, label }) => ({ value, label })) } : f])) };
  for (const [e] of was) here.attr(now(here, e), 'data-marble-part', saidOn(now(here, e), said1) || text);
  for (const c of rec.coll.containers || []) for (const t of now(here, c).children) if (t.localName === 'template' && t.getAttribute('data-marble-id')) here.inner?.(t, t.innerHTML.split(escaped(was[0][1])).join(escaped(text)));
  return true;
}
const escaped = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

const spotOf = (rec, f) => (TYPES[f.type] === 'words' ? rec.words[f.name] || rec.el : rec.el);
const ofName = (f, rec) => (TYPES[f.type] === 'words' && (!rec || rec.words[f.name]) ? 'words' : `data-${f.name}`);
function keepBoth(ctx, a, b, ra, rb, fa, fb, mine, says = null) {
  const entry = (f, rec) => ({ of: ofName(f, rec), v: mine, by: 'person', ...(ctx.who ? { who: ctx.who } : {}), ...(says ? { says } : {}) });
  const put = (side, rec, f) => { const e = rec && now(side, spotOf(rec, f)); if (!e) return; const l = readBoth(e).filter((x) => !(x.of === ofName(f, rec) && x.v === mine)); side.attr(e, BOTH, writeBoth([...l, entry(f, rec)])); };
  put(ctx.here, ra, fa);
  if (rb && ctx.way === 'with') put(ctx.there, rb, fb);
  ctx.did.both.push(fa.name);
}
function dropBoth(ctx, a, b, ra, rb, fa, fb, value) {
  const ea = spotOf(ra, fa), eb = spotOf(rb, fb);
  if (!ea || !eb || (!ea.hasAttribute(BOTH) && !eb.hasAttribute(BOTH))) return;
  const la = readBoth(ea), lb = readBoth(eb), A = la.filter((x) => x.of === ofName(fa, ra) && !x.says), B = lb.filter((x) => x.of === ofName(fb, rb));
  const settled = A.some((x) => x.v === value) || B.some((x) => x.v === value) || A.length !== B.length;
  if (!settled) return;
  const ka = la.filter((x) => x.of !== ofName(fa, ra)), kb = lb.filter((x) => x.of !== ofName(fb, rb));
  if (ka.length !== la.length) ctx.here.attr(ea, BOTH, writeBoth(ka));
  if (kb.length !== lb.length) ctx.there.attr(eb, BOTH, writeBoth(kb));
}

const itemsIn = (model, c) => { const coll = collectionOf(model, c); return coll ? coll.records.filter((r) => ownerOfList(r.el) === c) : []; };
const ownerOfList = (el) => { for (let n = el.parentElement; n; n = n.parentElement) if (isListEl(n)) return n; return null; };

function wanted(here, a, there, b) {
  const ma = here.model(), coll = collectionOf(ma, a), asks = [...ma.views, ...ma.points].filter((v) => v.coll === coll && !v.ref), all = collectionOf(there.model(), b)?.records || [];
  return new Set(asks.flatMap((v) => seenIn({ ...ma, me: meAt(ma, v.el) }, v.order ? v : { ...v, order: { by: [] } }, all)).map((r) => nameOfItem(r.el)));
}
function pointsAway(here, a, there, r) {
  const ma = here.model(), coll = collectionOf(ma, a);
  return [...coll.schema.fields.values()].some((f) => { const g = f.type === 'ref' && !f.ast && r.coll.schema.fields.get(f.name); const v = g && !g.ast ? r.values[f.name] : null, t = v && named(ma, coll.scope, f.of); return !!t && !t.records.some((x) => x.key === v || x.id === v || nameOfItem(x.el) === v); });
}

function stepList(ctx, a, b, some = false) {
  const { here, there, did, way } = ctx;
  const known = itemsSeen(a);
  const seen = { ...known };
  const cur = (side, c) => { const e = now(side, c); if (c === a) a = e; if (c === b) b = e; return e; };
  a = now(here, a); b = now(there, b);
  const at = (side, c) => new Map(itemsIn(side.model(), cur(side, c)).map((r) => [nameOfItem(r.el), r]));
  let A = at(here, a), B = at(there, b);
  const orderA = [...A.keys()], orderB = [...B.keys()], order0 = Object.keys(known);
  const add = (side, from, c, r, key, before) => {
    c = now(side, c); before = before && now(side, before);
    const coll = collectionOf(side.model(), c), values = {};
    const srcModel = from.model(), src = recordOf(srcModel, now(from, r.el));
    for (const f of coll.schema.fields.values()) {
      if (f.calc || f.ast || f.type === 'records' || f.type === 'these') continue;
      const g = src.coll.schema.fields.get(f.name);
      const v = g ? across(srcModel, valueAt(srcModel, src, g), g, f, srcModel, src) : null;
      if (v !== null) values[f.name] = v; else if (TYPES[f.type] === 'scalar') values[f.name] = null;
    }
    const p = side.do({ do: 'add', collection: coll, container: c, values, key, before, link: true });
    if (p?.refused) { did.refused.push({ says: p.says, item: key }); return null; }
    const el = findAt(side.model().root, p.added?.id || p.ops?.[0]?.html?.match(/data-marble-id="([^"]+)"/)?.[1]);
    if (el && nameOfItem(el) !== key) side.attr(el, 'data-marble-key', key);
    return el;
  };
  const nextIn = (order, key, map) => { for (const k of order.slice(order.indexOf(key) + 1)) if (map.has(k)) return map.get(k).el; return null; };
  const gone = (side, was) => { const el = now(side, was); side.attr(el, BOTH, writeBoth([...readBoth(el).filter((x) => x.of !== 'gone'), { of: 'gone', by: 'person', ...(ctx.who ? { who: ctx.who } : {}) }])); };
  const elsewhere = (side, c, k) => collectionOf(side.model(), cur(side, c))?.records.find((r) => nameOfItem(r.el) === k) || null;
  for (const [k, r0] of [...A]) {
    const r = A.get(k) || r0;
    if (B.has(k)) continue;
    const moved = elsewhere(there, b, k);
    if (moved) {
      stepPart(ctx, r.el, moved.el);
      A = at(here, a); B = at(there, b);
      if (A.has(k) && !B.has(k) && elsewhere(there, b, k)) { const p = here.do({ do: 'remove', record: A.get(k).el, link: true }); if (!p?.refused) { delete seen[k]; A = at(here, a); did.here += 1; } }
      continue;
    }
    const changed = k in known && markOf(here.model(), r, collectionOf(there.model(), now(there, b))) !== known[k];
    if (k in known && (!changed || way === 'from')) { const p = here.do({ do: 'remove', record: r.el, link: true }); if (!p?.refused) { delete seen[k]; A.delete(k); did.here += 1; } continue; }
    if (way === 'from') continue; // its own addition to a list it follows
    const el = add(there, here, b, r, k, nextIn(orderA, k, B));
    if (el) { did.there += 1; B = at(there, b); A = at(here, a); if (changed) gone(there, el); }
  }
  for (const [k, r0] of [...B]) {
    const r = B.get(k) || r0;
    if (A.has(k)) continue;
    const moved = elsewhere(here, a, k);
    if (moved) { stepPart(ctx, moved.el, r.el); A = at(here, a); B = at(there, b); continue; }
    if (some && !(k in known) && !wanted(here, now(here, a), there, now(there, b)).has(k)) continue;
    const changed = k in known && markOf(there.model(), r, collectionOf(here.model(), now(here, a))) !== known[k];
    if (k in known && !changed && way !== 'from') { const p = there.do({ do: 'remove', record: r.el, link: true }); if (!p?.refused) { delete seen[k]; B.delete(k); did.there += 1; } else { const el = add(here, there, a, r, k, nextIn(orderB, k, A)); if (el) { did.refused.push({ says: p.says, item: k }); A = at(here, a); } } continue; }
    const el = add(here, there, a, r, k, nextIn(orderB, k, A));
    if (el) { did.here += 1; A = at(here, a); B = at(there, b); if (changed) gone(here, el); }
  }
  if (some) for (const [k, r] of at(here, a)) { const t = at(there, b).get(k); if (t && pointsAway(here, now(here, a), there, t) && !pointsAway(here, now(here, a), here, r)) { const p = here.do({ do: 'remove', record: r.el, link: true }); if (!p?.refused) { delete seen[k]; did.here += 1; } } }
  A = at(here, a); B = at(there, b);
  a = now(here, a); b = now(there, b);
  for (const [k, r] of A) if (B.has(k)) stepPart(ctx, r.el, B.get(k).el);
  A = at(here, a); B = at(there, b);
  const both = (o, m) => o.filter((k) => m.has(k)), nowA = both([...A.keys()], B), nowB = both([...B.keys()], A);
  if (nowA.join() !== nowB.join()) {
    const base = both(order0, A).filter((k) => B.has(k)), sameSet = (o) => o.filter((k) => base.includes(k)).join() === base.join();
    const toThere = base.length && sameSet(nowB) && !sameSet(nowA) && way !== 'from';
    const [side, want, map] = toThere ? [there, nowA, () => at(there, b)] : [here, nowB, () => at(here, a)];
    for (let i = want.length - 1; i >= 0; i--) {
      const m = map(), is = both([...m.keys()], new Map(want.map((k) => [k, 1])));
      const next = want[i + 1] ? m.get(want[i + 1]).el : null, j = is.indexOf(want[i]);
      if ((is[j + 1] || null) === (want[i + 1] || null)) continue;
      side.do({ do: 'move', record: m.get(want[i]).el, container: cur(side, toThere ? b : a), before: next, link: true });
      did[toThere ? 'there' : 'here'] += 1;
    }
  }
  A = at(here, a); a = now(here, a);
  const collB = collectionOf(there.model(), now(there, b));
  const text = JSON.stringify(Object.fromEntries([...A].filter(([k]) => B.has(k)).map(([k, r]) => [k, markOf(here.model(), r, collB)])));
  if (text !== a.getAttribute(SEEN)) here.attr(a, SEEN, text === '{}' && !a.hasAttribute(SEEN) ? null : text);
}

function agreeNow(copied, source) {
  const say = { refused: true, ops: [], undo: [] };
  const here = { model: () => copied, do: () => say, attr: (el, name, value) => { if (name === SEEN && value !== null) el.setAttribute(name, value); } };
  const there = { model: () => source, do: () => say, attr() {} };
  for (const { el, line } of linksIn(copied.root)) keepInStep(here, there, el, line);
}

const MAY = `[${LINK}], [data-marble-part*="#"]`;
function linksIn(root) {
  const out = [];
  for (const el of (root.matches?.(MAY) ? [root] : []).concat([...root.querySelectorAll(MAY)])) {
    if (el.closest?.('template')) continue;
    for (const line of linkOn(el)) if (line.way === 'with' || line.way === 'from') out.push({ el, line });
  }
  return out;
}
function relink(el, way, names = null) {
  const out = {}, [at] = parseLink(el.getAttribute(LINK) || '').lines, d = declOn(el);
  const again = (fn) => { if (!d) return; const fields = new Map([...d.fields].map(([k, f]) => [k, { ...f, link: fn(k, f) }])); const text = formatDecl({ ...d, links: null, fields }); if (text !== formatDecl(d)) out['data-marble-part'] = text; };
  if (!names) {
    if (at) { const text = formatLink([at.way === 'own' ? at : { ...at, way }]); if (text !== el.getAttribute(LINK)) out[LINK] = text; }
    again((k, f) => (f.link && f.link.way !== 'own' && f.link.way !== 'some' ? { ...f.link, way } : f.link));
    return out;
  }
  again((k, f) => {
    if (!names.includes(k)) return f.link;
    if (way === 'own') return at ? { way: 'own' } : undefined;
    if (f.link?.id) return { ...f.link, way };
    return !at?.id || at.way === way ? undefined : { way, page: at.page, id: at.id, field: k };
  });
  return out;
}

return { mark, mergeWords, keepInStep, agreeNow, linksIn, relink, BOTH, readBoth, nameOfItem, findAt };
})();

const __m_parts = (() => {

const { readModel, recordOf, collectionOf, named, allCollections, validate, calc, formatOutput, display, isPartEl, isContainer, isRecordEl, isHolderEl, ownerHolderEl, ownerContainer, ownerRecordEl, TYPES, SEL, KIND_DEF, plan, declOn, declFor, kindOf, isListEl, isItemEl, isControlEl, seedIn, recordsIn, formatWorked, breaksTogether, stored, chainOf, fieldIn, unrange, around, choicesFrom, sameKind, shownNow, WHEN, isViewEl, viewRow, rowOf, seenIn, ROW, takesKind, isOf, fieldFor, hasField, seedsIn, meAt, listFor, isList, declHere, EACH, parseEach, holding, scopeFrom, whereAsked, LET, lets } = __m_core;
const { sourceAt } = __m_source;
const { agreeNow } = __m_link;
const { PLACE, readPlace } = __m_place;
const { readAs, saySpan, whenOf, formatDecl, parsePlace, parseDo, stepsOf, VERBS, LINK, SEEN, sayWay, saidOn, unlinked, answersOn, askedAt, withAnswers, forgetAgreed } = __m_decl;
const { seriesReads, parse: parseExpr, evaluate, truthy } = __m_expr;
const BOTH = 'data-marble-both';
const PAGE_ONLY_ATTRS = ['data-marble-ranged', 'contenteditable', 'data-marble-broken', 'data-marble-cannot', 'data-marble-is', 'data-marble-drawn', 'data-marble-form', 'data-marble-eased', 'data-marble-column', 'data-marble-boxed', 'data-marble-left-out', 'data-marble-words-laid', 'data-marble-unseen', 'draggable', 'aria-invalid', 'spellcheck'];
const RUNTIME_MARKERS = '[data-marble-points],[data-marble-place],[data-marble-drag],[data-marble-records],[data-marble-record],[data-marble-field],[data-marble-bind],[data-marble-do],[data-marble-calc],[data-marble-show],[data-marble-kind],[data-marble-part],dp-collection';
const dropDrawnStyle = (n) => {
  const was = n.getAttribute('style');
  if (!was || !was.includes('--marble-')) return;
  const now = was.replace(/--marble-(?:cols|least|wide|type|small|pad|box|words-[a-z]):[^;]*;?\s*/g, '').trim();
  if (now) n.setAttribute('style', now); else n.removeAttribute('style');
};
const READS = '[data-marble-points],[data-marble-place],[data-marble-drag],[data-marble-field],[data-marble-show],[data-marble-bind],[data-marble-do],[data-marble-calc],[data-marble-kind],[data-marble-when]';
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'select', 'textarea', 'option']);
const BARE = /(data-marble-[a-z][a-z-]*)=""/g;

const kids = (el) => Array.from(el.children || []);
const qsa = (el, sel) => Array.from(el.querySelectorAll(sel));
const selfAndBelow = (el, sel) => (el.matches(sel) ? [el] : []).concat(qsa(el, sel));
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

function copyOut(model, el, opts = {}) {
  const seen = opts.seen ? null : whatViewsShow(model, [].concat(el), opts.link === 'with');
  if (seen) return copyDeclared(model, seen.els, { ...opts, seen });
  if (Array.isArray(el)) { if (el.length === 1) return copyOut(model, el[0], opts); return copyDeclared(model, el, opts); }
  if (isDeclared(model, el)) return copyDeclared(model, [el], opts);
  const doc = opts.doc || model.doc;
  const make = (tag) => doc.createElement(tag);
  const report = { part: null, from: null, carried: [], settled: [], kinds: [], dangling: [], wrapped: null };

  const clone = el.cloneNode(true);
  const back = new Map();
  const pair = (a, b) => { back.set(b, a); const ka = kids(a), kb = kids(b); for (let i = 0; i < ka.length && i < kb.length; i++) pair(ka[i], kb[i]); };
  pair(el, clone);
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

  const rec = isRecordEl(el) ? recordOf(model, el) : null;
  if (rec) {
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
      if (VOID.has(root.localName) || root.hasAttribute('data-marble-field') || root.hasAttribute('field')) { const w = make('span'); w.appendChild(root); root = w; report.wrapped = 'span'; }
      const coll = holder.coll;
      const spec = { fields: {} };
      const dpml = coll.spelling === 'dpml';
      for (const f of coll.schema.fields.values()) {
        const kind = TYPES[f.type];
        if (kind === 'records' || f.type === 'referrers') continue;
        if (kind === 'scalar' || f.calc) {
          spec.fields[f.name] = f.raw || { type: f.type };
          const v = stored(holder, f.name);
          if (kind === 'scalar' && !f.calc && v !== null && v !== undefined) root.setAttribute(`data-${f.name}`, v);
        } else if (kind === 'words' || kind === 'media') {
          const sel = dpml ? `[field="${f.name}"]` : `[data-marble-field="${f.name}"]`;
          const inside = selfAndBelow(root, sel);
          if (!inside.length) continue;
          spec.fields[f.name] = f.raw || { type: f.type };
          if (dpml) for (const w of inside) { w.setAttribute('data-marble-field', f.name); w.removeAttribute('field'); }
        }
      }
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

  const usedKinds = new Set(selfAndBelow(root, '[data-marble-kind]').map((x) => x.getAttribute('data-marble-kind')));
  for (const k of usedKinds) {
    const defs = model.kinds.get(k) || [];
    report.kinds.push(k);
    if (!defs.length || defs.some((d) => el.contains(d))) continue;
    root.appendChild(defs[0].cloneNode(true));
    report.carried.push(`the kind "${k}"`);
  }

  if (!isPartEl(root)) {
    const cls = (el.getAttribute('class') || '').split(/\s+/).filter((c) => c && !c.startsWith('marble-'))[0];
    const name = opts.name || el.getAttribute('data-marble-part') || (rec ? rec.coll.name : isContainer(el) ? collectionOf(model, el)?.name : null) || stateFrom?.coll.name || el.getAttribute('id') || cls || el.localName;
    root.setAttribute('data-marble-part', name);
  }
  report.part = root.getAttribute('data-marble-part');

  const box = make('div');
  box.appendChild(root);
  let cm = readModel(box, { me: model.me });
  const sourceOf = (r) => {
    if (r.el === root && stateFrom) return stateFrom;
    const s = back.get(r.el);
    return s ? recordOf(model, s) : null;
  };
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
  if (changed) cm = readModel(box, { me: model.me });
  for (const coll of allCollections(cm)) {
    if (!coll.schemaEl || !coll.schema.log || named(cm, coll.scope, coll.schema.log)) continue;
    editSchema(coll.schemaEl, (o) => { delete o.log; });
    report.settled.push({ what: `${coll.path} › its log`, now: `"${coll.schema.log}" stays behind, so changes to the copy are not logged` });
    changed = true;
  }
  if (changed) cm = readModel(box, { me: model.me });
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

  cm = readModel(box, { me: model.me });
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
  if (opts.history === false) for (const t of qsa(root, 'template[data-marble-versions]')) t.remove();

  const srcId = el.getAttribute('data-marble-id');
  if (opts.link !== false) sayWhereFrom(model, { homes: [], brought: [], back, root, page: opts.from || null, way: opts.link || 'was' });
  for (const n of allEls(root)) n.removeAttribute('data-marble-id');
  const from = opts.from ? `${opts.from}${srcId ? `#${srcId}` : ''}` : srcId ? `#${srcId}` : null;
  if (from && !root.hasAttribute(LINK)) root.setAttribute(LINK, sayWay({ way: 'was', page: opts.from || null, id: srcId, field: null }));
  report.from = from;

  report.check = validate(readModel(box, { me: model.me }));
  box.removeChild ? box.removeChild(root) : root.remove();
  return { html: root.outerHTML.replace(BARE, '$1'), root, sources: back, ...report };
}


const isV2 = (model, el) => { const r = isHolderEl(el) ? el : ownerHolderEl(el); return !!r && !!recordOf(model, r)?.coll.v2; };
function isDeclared(model, el) {
  if (isListEl(el)) return true;
  if (isHolderEl(el)) return isV2(model, el);
  return isV2(model, el) && (selfAndBelow(el, READS).some((x) => x === el || ownerHolderEl(x) === ownerHolderEl(el)) || recordsIn(el).some((x) => !el.contains(ownerContainer(x))));
}
const FRAME = { tr: ['table', 'tbody'], td: ['table', 'tbody', 'tr'], th: ['table', 'tbody', 'tr'], tbody: ['table'], thead: ['table'], tfoot: ['table'], caption: ['table'] };
const SVG_NS = 'http://www.w3.org/2000/svg';
const inSVG = (el) => el.localName !== 'svg' && (el.namespaceURI === SVG_NS ? true : !!el.parentElement?.closest?.('svg'));

function leansOut(ast, coll, src, cm, model) {
  const seen = (n, c, s) => {
    if (!n || typeof n !== 'object') return false;
    if (n.series) return seriesReads(n).some((x) => seen(x, c, s));
    if (n.k === 'name' || n.k === 'agg') {
      const path = n.k === 'name' ? n.v : n.path;
      const parts = path.split('.');
      let at = c, from = s;
      if (path.startsWith('#')) { if (!named(cm, coll.scope, parts[0])) return true; } else {
        while (parts[0] === 'parent' && parts.length > 1) { parts.shift(); at = at?.parentRec?.coll || null; from = from?.parentRec?.coll || null; if (!at) return true; }
        if (/^(?:before|after|others)$/.test(parts[0]) && !at.schema.fields.has(parts[0])) return n.k === 'agg' && n.where ? whereLeans(n.where, at, at.schema.fields) : false;
        if (!at.schema.fields.has(parts[0])) {
          if (n.k === 'name') { if (!fieldIn(chainOf(cm, at), parts[0]) && fieldIn(chainOf(model, from), parts[0])) return true; } else {
            let up = at.parentRec?.coll;
            while (up && !up.schema.fields.has(parts[0])) up = up.parentRec?.coll;
            if (!up && !named(cm, coll.scope, parts[0])) return true;
          }
        }
      }
      { const some = fieldIn(chainOf(cm, at), parts[0]); if (some?.type === 'these' && !some.fields) return true; }
      if (n.k !== 'agg' || !n.where) return false;
      const list = fieldIn(chainOf(cm, at), parts[0]);
      return whereLeans(n.where, at, isList(list) ? list.fields : named(cm, coll.scope, parts[0])?.schema.fields);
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
const whereReads = (n, test) => !!n && typeof n === 'object' && ((n.k === 'name' && test(n.v)) || n.k === 'agg' || [n.l, n.r, n.e, ...(n.args || [])].some((x) => whereReads(x, test)));
function whatViewsShow(model, els, both = false) {
  const only = new Map(), taken = [];
  for (const e of els) {
    const row = rowOf(e), view = row && row.parentElement, rec = row && recordOf(model, row);
    if (!rec) { taken.push(e); continue; }
    if (!only.has(view)) { only.set(view, []); taken.push(view); }
    if (only.get(view) && !only.get(view).includes(rec)) only.get(view).push(rec);
  }
  const keep = new Set();
  let some = only.size > 0;
  const bare = new Set();
  for (const v of [...model.views, ...model.points, ...model.eaches]) {
    if (!v.coll || rowOf(v.el) || !taken.some((e) => e === v.el || e.contains(v.el))) continue;
    some = true;
    const shows = only.get(v.el) || seenIn(model, v);
    if (!shows.length && !v.ref && v.coll.containers[0] && !taken.some((e) => e.contains(v.coll.containers[0]))) bare.add(v.coll.containers[0]);
    const path = v.these?.f?.these?.name || v.place?.name || v.each?.list || '', first = path.includes('.') && !only.get(v.el) ? listFor(model, v.el, path.split('.')[0]) : null; // or by a name of its own: way: stages.legs
    for (const r of first?.records || shows) if (!taken.some((e) => e === r.el || e.contains(r.el))) keep.add(r.el);
  }
  if (both) for (const b of taken.flatMap((e) => selfAndBelow(e, '[data-marble-do]'))) for (const g of stepsOf(b.getAttribute('data-marble-do'))) {
    const h = ownerHolderEl(b), r = h && recordOf(model, h), act = r?.coll.schema.acts?.get(g.verb);
    for (const n of g.verb === 'add' ? g.args.slice(0, 1) : (act?.sets || []).filter((s) => s.add).map((s) => s.list)) { const c = listFor(model, b, n)?.containers[0]; if (c && !taken.some((e) => e === c || e.contains(c) || c.contains(e))) { bare.add(c); some = true; } }
  }
  for (const v of model.views) {
    if (!v.coll || rowOf(v.el) || !taken.some((e) => e === v.el || e.contains(v.el))) continue;
    const row = viewRow(v.el), said = row ? selfAndBelow(row, '[data-marble-field], [data-marble-when]').map((x) => `${x.getAttribute('data-marble-field') || ''} ${x.getAttribute(WHEN) || ''}`).join(' ').replace(/'[^']*'/g, '') : '';
    for (const f of v.coll.schema.fields.values()) {
      if (f.type !== 'ref' || f.ast || !new RegExp(`(^|[^\\w.-])${f.name}[.]\\w`).test(said)) continue;
      const to = named(model, v.coll.scope, f.of);
      for (const r of only.get(v.el) || seenIn(model, v)) { const at = r.values[f.name], t = at && to?.records.find((x) => x.key === at || x.id === at); if (t && !taken.some((e) => e === t.el || e.contains(t.el))) { keep.add(t.el); some = true; } }
    }
  }
  for (const v of model.views) {
    if (!v.coll || rowOf(v.el) || !taken.some((e) => e === v.el || e.contains(v.el))) continue;
    const row = viewRow(v.el);
    for (const x of row ? selfAndBelow(row, '[data-marble-field]') : []) {
      const p = parsePlace(readAs(x.getAttribute('data-marble-field')).rest), c = p && !p.name.includes('.') && !v.coll.schema.fields.has(p.name) ? listFor(model, v.el, p.name) : null;
      if (!c?.containers?.[0] || c === v.coll || taken.some((e) => e.contains(c.containers[0]))) continue;
      let asks = null; try { asks = p.where ? whereAsked(model, v.el, c, p.where) : null; } catch { continue; }
      const on = only.get(v.el) || seenIn(model, v), hit = c.records.filter((r) => !asks || on.some((o) => { try { return truthy(evaluate(asks, scopeFrom(model, r, o, v.el))); } catch { return false; } }));
      some = true; bare.add(c.containers[0]);
      for (const r of hit) if (!taken.some((e) => e === r.el || e.contains(r.el))) keep.add(r.el);
    }
  }
  for (const v of [...model.eaches, ...model.views]) {
    if (!v.rec || rowOf(v.el) || !taken.some((e) => e === v.el || e.contains(v.el))) continue;
    const row = viewRow(v.el), mine = new Map([...(v.coll?.schema.fields || []), ...(v.each ? [[v.each.name, {}]] : []), ...lets(row).map(([n]) => [n, {}])]);
    const counts = (x) => [...lets(x).map(([, c]) => c), x.hasAttribute('data-marble-field') && !isListEl(x) ? readAs(x.getAttribute('data-marble-field')).rest : null, x.getAttribute(WHEN)].filter(Boolean);
    for (const text of row ? selfAndBelow(row, `[data-marble-field], [${WHEN}], [${LET}]`).flatMap(counts) : []) {
      let ast = null; try { ast = parseExpr(text); } catch { continue; }
      for (const x of readsOf(model, ast, v.rec, mine)) {
        const c = x.list && !mine.has(x.name) ? listFor(model, v.el, x.name) : null, box = c?.containers?.[0];
        if (!box || c.from || taken.some((e) => e.contains(box))) continue;
        const own = (n) => (n.k === 'and' ? own(n.l).concat(own(n.r)) : [n]).filter((n) => !whereReads(n, (k) => !c.schema.fields.has(k.split('.')[0])));
        let asks = []; try { asks = x.where ? own(whereAsked(model, v.el, c, x.where)) : []; } catch { /* all of them, then */ }
        some = true; bare.add(box);
        for (const r of c.records) { let no = false; try { no = asks.some((a) => !truthy(evaluate(a, scopeFrom(model, r, v.rec, v.el)))); } catch { /* what cannot be told comes */ } if (!no && !taken.some((e) => e === r.el || e.contains(r.el))) keep.add(r.el); }
      }
    }
  }
  for (const x of workedFromHere(model, taken)) { some = true; keep.add(x); }
  for (const e of [...keep]) if ([...keep].some((o) => o !== e && o.contains(e))) keep.delete(e); // a stage brings its own legs
  return some ? { els: [...taken, ...keep], keep, only, bare } : null;
}
function workedFromHere(model, taken) {
  const out = new Set(), set = new Map(); // holder → the names a control here sets
  const all = (sel) => taken.flatMap((e) => selfAndBelow(e, sel)).filter((x) => !patternIn(x) && !rowOf(x));
  const ownerOf = (r, name) => { while (r && !hasField(r, name)) r = around(model, r); return r; };
  for (const x of all('input[data-marble-field], select[data-marble-field], textarea[data-marble-field]')) {
    const h = ownerHolderEl(x), n = x.getAttribute('data-marble-field'), r = h && ownerOf(recordOf(model, h), n);
    if (r) set.set(r.el, (set.get(r.el) || new Set()).add(n));
  }
  if (!set.size) return out;
  const rests = (r, name, seen = new Set()) => {
    const on = ownerOf(r, name), f = on?.coll.schema.fields.get(name), id = on && `${on.key ?? ''} ${name}`;
    if (!on || seen.has(id)) return false;
    if (set.get(on.el)?.has(name)) return true;
    seen.add(id);
    return !!f.ast && readsOf(model, f.ast, on).some((x) => !x.list && rests(x.rec, x.name, seen));
  };
  const look = (x, text) => {
    const h = ownerHolderEl(x), rec = h && recordOf(model, h);
    for (const m of rec && text ? text.replace(/'[^']*'/g, '').matchAll(/(?:^|[^\w.-])([a-z][\w-]*)\.([a-z][\w-]*)(?![\w.-])/g) : []) {
      const on = ownerOf(rec, m[1]), f = on?.coll.schema.fields.get(m[1]), to = f?.type === 'ref' && on.values[m[1]] ? named(model, on.coll.scope, f.of)?.records.find((t) => String(t.key) === String(on.values[m[1]])) : null;
      if (to?.coll.schema.fields.get(m[2])?.ast && !taken.some((e) => e === to.el || e.contains(to.el)) && rests(to, m[2])) out.add(to.el);
    }
  };
  for (const x of all('[data-marble-field]')) if (!isListEl(x) && !isViewEl(x)) look(x, readAs(x.getAttribute('data-marble-field')).rest);
  for (const x of all(`[${WHEN}]`)) look(x, x.getAttribute(WHEN));
  return out;
}
const cloneDecl = (d) => ({ kind: d.kind, fields: new Map(d.fields), rules: [...d.rules], locks: [...(d.locks || [])], events: [...(d.events || [])], acts: new Map(d.acts) });
const written = (v, f = null) => (f?.type === 'duration' && typeof v === 'number' ? saySpan(Math.round(v * 1000) / 1000) : v === null || v === undefined || v === false ? null : v === true ? '' : typeof v === 'number' ? String(Math.round(v * 1e9) / 1e9) : typeof v === 'object' ? v.iso ?? null : String(v));
const settledSpec = (f) => { const type = ['toggle', 'date', 'datetime', 'month', 'money', 'percent', 'number', 'rating'].includes(f.type) ? f.type : TYPES[f.type] === 'scalar' && f.type !== 'ref' && f.type !== 'refs' ? f.type : 'string'; return { type, ...(type === 'money' && f.currency && f.currency !== 'USD' ? { currency: f.currency } : {}), ...(type === 'choice' || type === 'tags' ? { options: f.options } : {}), ...(f.places !== null && f.places !== undefined ? { places: f.places } : {}), ...(f.as ? { as: f.as, ...(f.orElse !== null ? { orElse: f.orElse } : {}) } : {}), ...(f.short ? { short: true } : {}), ...(f.raw?.label ? { label: f.raw.label } : {}) }; };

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
    if (c.hasAttribute(EACH) && e.hasAttribute('data-marble-transient')) for (const a of [EACH, 'data-marble-transient']) c.removeAttribute(a);
    for (const n of allEls(c)) if (n.hasAttribute('data-marble-part') && !declHere(n)) { const d = model.decls.get(kindOf(n)); if (d) n.setAttribute('data-marble-part', d.source); }
    return c;
  };
  const shell = (e, inner) => {
    const names = FRAME[e.localName] || (inSVG(e) ? ['svg'] : []);
    let out = inner;
    for (const n of [...names].reverse()) {
      const was = e.parentElement?.closest?.(n);
      const f = was ? was.cloneNode(false) : make(n);
      if (was) { back.set(f, was); scrubPage(f, opts.pageOnly); }
      for (const a of ['data-marble-part', 'data-marble-field', 'data-marble-key']) f.removeAttribute(a);
      for (const { name } of [...f.attributes]) if (name.startsWith('data-') && !name.startsWith('data-marble-')) f.removeAttribute(name);
      f.appendChild(out); out = f;
      if (n === 'table' && was) { const names = headOf(was, e); if (names) { f.insertBefore(names, f.firstChild); report.carried.push('the names of its columns'); } }
    }
    if (names.length) report.wrapped = names[0];
    return out;
  };

  let root, stateFrom = null, listed = null;
  const holderRec = (e) => recordOf(model, e);
  const items = els.every(isItemEl);
  const homes = [];
  const bares = [...(opts.seen?.bare || [])], beside = els.length === 1 && items && bares.some((c) => ownerHolderEl(c) === ownerHolderEl(el));
  const together = beside || els.length > 1 && !(items && els.every((e) => holderRec(e).coll === holderRec(el).coll));
  if (together) {
    root = gather(model, els, { make, cloneOf, shell, homes, report, back, bare: bares });
    stateFrom = homes[0]?.rec || null;
    for (const [c, src] of [...back]) if (opts.seen && isListEl(src) && [...opts.seen.keep].some((e) => ownerContainer(e) === src) && ![...opts.seen.els].some((e) => !opts.seen.keep.has(e) && ownerContainer(e) === src)) { let n = c; while (n.parentElement && n.parentElement !== root) n = n.parentElement; if (n.parentElement === root) n.setAttribute('hidden', ''); }
  } else
  if (items && els.length === 1 && !FRAME[el.localName] && !inSVG(el)) {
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
      listed = recordOf(model, row).coll;
      root = cloneOf(el);
      root.setAttribute('data-marble-field', listed.name);
      const seed = kids(ownerContainer(row)).find((x) => x.localName === 'template');
      if (seed) root.appendChild(seed.cloneNode(true));
    } else {
      stateFrom = holderRec(el);
      let c = cloneOf(el);
      if (c.hasAttribute('data-marble-field') || VOID.has(c.localName) || FRAME[c.localName] || inSVG(el)) {
        c = shell(el, c);
        if (c.hasAttribute('data-marble-field') || VOID.has(c.localName)) { const w = make(BLOCK.has(c.localName) ? 'div' : 'span'); w.appendChild(c); c = w; report.wrapped = 'span'; }
      }
      root = c;
      for (const from of opts.seen?.bare || []) if (ownerHolderEl(from) === stateFrom.el) { const list = cloneEmpty(from); list.setAttribute('hidden', ''); scrubPage(list, opts.pageOnly); back.set(list, from); root.appendChild(list); }
      holdWhatItReads(model, root, stateFrom, back, homes);
      const src = stateFrom.coll;
      report.carried.push(`the values of ${src.single ? `the part "${src.path}"` : `${/^[aeiou]/.test(src.kind) ? 'an' : 'a'} ${src.kind} of "${src.name}"`}`);
    }
  }
  if (listed) {
    const list = root;
    for (const t of kids(list)) if (t.localName === 'template') for (const s of kids(t.content || t)) if (s.hasAttribute('data-marble-part') && !declOn(s) && listed.decl) s.setAttribute('data-marble-part', listed.decl.source);
    root = shell(listed.containers[0], root);
    if (root === list) { root = make(inlineTag(list) ? 'span' : 'div'); root.appendChild(list); report.wrapped = 'list'; }
    const kept = listed.parentRec?.coll.schema.fields.get(listed.field)?.raw;
    root.setAttribute('data-marble-part', formatDecl({ kind: listed.name, fields: new Map([[listed.name, { type: 'records', list: listed.kind, ...(kept?.order ? { order: kept.order } : {}), ...(kept?.keep ? { keep: kept.keep } : {}) }]]) }));
  }
  if (listed) for (const n of selfAndBelow(root, '[data-marble-field]')) {
    const text = n.getAttribute('data-marble-field'), w = back.has(n) && isListEl(back.get(n)) && collectionOf(model, back.get(n)) === listed ? parsePlace(text)?.where : null;
    if (!w || !/\bparent\./.test(w)) continue;
    const all = andsOf(w);
    if (!all) continue;
    const stay = all.filter((x) => !/\bparent\./.test(x));
    n.setAttribute('data-marble-field', text.replace(stay.length ? w : ` where ${w}`, () => stay.join(' and ')));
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

  const blank = new Set(allEls(root).filter((x) => x.localName === 'template').flatMap((t) => seedsIn({ children: [t] })).map(kindOf));
  for (const n of selfAndBelow(root, '[data-marble-field]')) {
    const src = back.get(n), from = src && isListEl(src) ? collectionOf(model, src) : null, seed = from?.v2 && from.seed;
    if (!seed || from.records.some((r) => r.el === seed) || src.contains(seed) || from.kinds?.length > 1 || blank.has(kindOf(seed))) continue;
    blank.add(kindOf(seed));
    const box = make('div'), c = seed.cloneNode(true); box.innerHTML = '<template></template>'; const t = kids(box)[0]; // read, so it has its insides wherever this runs
    scrubPage(c, opts.pageOnly); for (const x of selfAndBelow(c, '[data-marble-id]')) x.removeAttribute('data-marble-id');
    c.setAttribute('data-marble-part', full(model, seed)); (t.content || t).appendChild(c); n.appendChild(t);
  }
  bringDrawings(model.doc || doc, root, make);
  for (const [view, recs] of opts.seen?.only || []) {
    const c = [...back.keys()].find((x) => back.get(x) === view);
    if (!c) continue;
    for (const r of recs) { const n = [...back.keys()].find((x) => back.get(x) === r.el); if (n && !n.hasAttribute('data-marble-key')) n.setAttribute('data-marble-key', r.id); }
    c.setAttribute('data-marble-field', `${recs[0].coll.name} where ${recs.map((r) => `key = '${r.key || r.id}'`).join(' or ')}`);
  }
  const box = make('div');
  box.appendChild(root);
  if (!homes.length) homes.push({ root, rec: !listed && back.has(root) && isHolderEl(back.get(root)) ? holderRec(back.get(root)) : null, list: listed ? { name: listed.name, el: listed.containers.find((x) => els.length === 1 ? x === el : false) || null } : null });
  const brought = bringInputs(model, box, { back, root, homes, report, styled: opts.styled });
  settleDeclared(model, box, { back, stateFrom: stateFrom || listed?.parentRec || null, root, report, homes });

  if (opts.history === false) for (const t of qsa(root, 'template[data-marble-versions]')) t.remove();
  const srcId = (listed && els.length > 1 ? ownerContainer(el) : el).getAttribute('data-marble-id');
  const linked = opts.link === false ? 0 : sayWhereFrom(model, { homes, brought, back, root, keep: opts.seen?.keep, page: opts.from || null, way: opts.link || 'was' });
  if (linked && (opts.link === 'with' || opts.link === 'from')) agreeNow(readModel(box, { me: model.me }), model);
  const whose = opts.link === 'from' && meAt(model, el);
  if (whose && allEls(root).some((n) => ['data-marble-part', 'data-marble-field', 'data-marble-when'].some((a) => /\bme\b/.test(n.getAttribute(a) || '')))) root.setAttribute('data-marble-me', whose);
  for (const n of allEls(root)) n.removeAttribute('data-marble-id');
  const from = opts.from ? `${opts.from}${srcId ? `#${srcId}` : ''}` : srcId ? `#${srcId}` : null;
  if (from && !root.hasAttribute(LINK) && !linked) root.setAttribute(LINK, sayWay({ way: 'was', page: opts.from || null, id: srcId, field: null }));
  report.together = together ? kids(root).filter((x) => x.localName !== 'script') : null;
  report.from = from;
  report.part = kindOf(root);
  report.check = validate(readModel(box, { me: model.me }));
  box.removeChild ? box.removeChild(root) : root.remove();
  const showRows = () => {
    const put = [];
    for (const [c, src] of [...back]) {
      if (!root.contains(c) || !isViewEl(src)) continue;
      const mine = opts.seen?.only.get(src)?.map((r) => r.id);
      for (const row of kids(src).filter((x) => x.hasAttribute(ROW) && (!mine || mine.includes(x.getAttribute(ROW)))).slice(0, 12)) {
        const n = row.cloneNode(true), pair = (a, b) => { back.set(b, a); const ka = kids(a), kb = kids(b); for (let i = 0; i < ka.length && i < kb.length; i++) pair(ka[i], kb[i]); };
        pair(row, n);
        for (const x of qsa(n, '[data-marble-drawn], [data-marble-layer]')) x.remove();
        c.appendChild(n); put.push(n);
      }
    }
    return () => { for (const n of put) n.remove(); };
  };
  return { html: root.outerHTML.replace(BARE, '$1'), root, sources: back, showRows, ...report };
}
const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'section', 'article', 'aside', 'figure', 'blockquote', 'pre', 'ul', 'ol', 'dl', 'table', 'header', 'footer', 'form', 'fieldset', 'details', 'main', 'nav', 'hr', 'li']);
const full = (model, el) => { const d = declFor(model, el); return declHere(el) || !d ? el.getAttribute('data-marble-part') : d.source; };
const inlineTag = (el) => el.localName === 'span';
function scrubPage(root, extra = []) {
  const names = new Set([...PAGE_ONLY_ATTRS, ...(extra || [])]);
  const walk = (n) => {
    for (const c of kids(n)) { if (c.hasAttribute('data-marble-transient')) { c.remove(); continue; } walk(c); }
    unrange(n);
    dropDrawnStyle(n);
    for (const a of names) n.removeAttribute(a);
    n.removeAttribute(BOTH);
    if (n.hasAttribute('data-marble-points')) { n.removeAttribute('points'); n.removeAttribute('d'); }
    forgetAgreed(n);
    const was = n.getAttribute('class');
    if (was) { const kept = was.split(/\s+/).filter((c) => c && !c.startsWith('marble-')).join(' '); if (kept !== was) { if (kept) n.setAttribute('class', kept); else n.removeAttribute('class'); } }
  };
  walk(root);
}

function withoutParent(text) {
  const open = [];
  let out = '';
  for (const t of text.match(/'[^']*'|"[^"]*"|(?:parent\.)+|[\w-]+|\s+|./g) || []) {
    if (t === '(') open.push(0); else if (t === ')') open.pop(); else if (t === 'where' && open.length) open[open.length - 1] = 1;
    const ups = /^(?:parent\.)+$/.test(t) ? t.length / 7 : 0, deep = open.reduce((n, x) => n + x, 0);
    out += ups > deep ? 'parent.'.repeat(ups - 1) : t;
  }
  return out;
}
function andsOf(text) {
  const out = ['']; let deep = 0;
  for (const t of text.match(/'[^']*'|"[^"]*"|[\w-]+|\s+|./g) || []) {
    if (t === '(') deep += 1; else if (t === ')') deep -= 1;
    if (!deep && t === 'or') return null;
    if (!deep && t === 'and') out.push(''); else out[out.length - 1] += t;
  }
  return out.map((x) => x.trim()).filter(Boolean);
}
function saidIn(root) {
  const out = [], go = (n) => { for (const x of selfAndBelow(n, '[data-marble-field], [data-marble-when], template')) { out.push(x.getAttribute('data-marble-field') || '', x.getAttribute(WHEN) || ''); if (x.content) for (const c of kids(x.content)) go(c); } };
  go(root);
  return out.join(' ; ').replace(/'[^']*'/g, '');
}

function settleDeclared(model, box, { back, stateFrom, root, report, homes = [] }) {
  const sourceOf = (r) => homes.find((h) => h.root === r.el && h.rec)?.rec || (r.el === root && stateFrom ? stateFrom : back.has(r.el) && isHolderEl(back.get(r.el)) ? recordOf(model, back.get(r.el)) : null);
  const rewrite = (coll, fn, only = null) => {
    const seeds = coll.containers.flatMap(seedsIn), every = coll.records.map((r) => r.el).concat(seeds);
    const inSeeds = (el) => { for (const t of qsa(el, 'template')) for (const e of qsa(t.content || t, '[data-marble-part]')) { if (kindOf(e) === coll.kind && !every.includes(e)) every.push(e); if (t.content) inSeeds(e); } };
    for (const e of seeds) inSeeds(e);
    inSeeds(root);
    for (const kind of coll.kinds || [null]) {
    if (only && kind && kind !== only) continue;
    const els = kind ? every.filter((e) => kindOf(e) === kind) : every;
    const was = els.map(declOn).find(Boolean);
    if (!was) continue;
    const next = cloneDecl(was);
    fn(next);
    if (kind) for (const n of [...next.fields.keys()]) if (!was.fields.has(n)) next.fields.delete(n);
    const text = formatDecl(next);
    for (const e of els) e.setAttribute('data-marble-part', saidOn(e, next) || text);
    }
  };
  const kindAt = (kind) => { const go = (l) => { for (const c of l) { if (c.v2 && (c.kind === kind || c.kinds?.includes(kind))) return c; for (const r of c.records) { const q = go(Object.values(r.sub)); if (q) return q; } } return null; }; return kind ? go(model.list) : null; };
  let cm = readModel(box, { me: model.me });
  const place = (coll) => (coll.single ? coll.kind : `${coll.name}`);
  let changed = false;
  for (const coll of allCollections(cm)) {
    if (!coll.v2) continue;
    for (const f of [...coll.schema.fields.values()]) {
      if (f.type !== 'ref' && f.type !== 'refs') continue;
      let target = named(cm, coll.scope, f.of);
      if (f.calc) continue; // worked out: here still, or written down below as the name it read
      const keyed = (r) => String(r.values[f.name] || '').split(/\s+/).filter(Boolean);
      if (target && coll.records.some((r) => keyed(r).some((k) => !target.records.some((x) => x.key === k || x.id === k)))) { const s = coll.records.map((r) => sourceOf(r)?.coll.schema.fields.get(f.name)).find(Boolean); if (s && choicesFrom(model, s)) target = null; else if (f.look) { for (const r of coll.records) { const on = keyed(r).filter((k) => target.records.some((x) => x.key === k || x.id === k)); if (on.length) r.el.setAttribute(`data-${f.name}`, on.join(' ')); else { r.el.removeAttribute(`data-${f.name}`); r.values[f.name] = null; } } } else target = null; }
      if (target && !target.records.some((r) => !back.has(r.el))) {
        const s = coll.records.map((r) => sourceOf(r)?.coll.schema.fields.get(f.name)).find(Boolean), all = s && choicesFrom(model, s, coll.records.map(sourceOf).filter(Boolean));
        const through = new RegExp(`(^|[^\\w.-])${f.name}\\.`), reads = allCollections(cm).some((c) => [...c.schema.fields.values()].some((g) => g.calc && through.test(g.calc))) || cm.outputs.some((o) => through.test(o.expr || '')) || cm.views.some((v) => v.ref?.f.name === f.name) || through.test(saidIn(root));
        if (all && all.length > target.records.length && !reads) target = null;
      }
      if (target) {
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
      const bare = !coll.records.length && kindAt(coll.kind);
      const srcf = coll.records.map((r) => sourceOf(r)?.coll.schema.fields.get(f.name)).find(Boolean) || (bare && bare.schema?.fields.get(f.name)) || f;
      const names = choicesFrom(model, srcf, coll.records.map(sourceOf).filter(Boolean));
      if (names?.length > 1) { // one name is no choice: it is said in words
        for (const r of coll.records) { const v = r.values[f.name], hit = v && String(v).split(/\s+/).map((x) => names.find((o) => o.value === x || o.id === x)?.value).filter(Boolean); if (hit?.length) r.el.setAttribute(`data-${f.name}`, hit.join(' ')); }
        report.settled.push({ what: `${place(coll)} › ${f.name}`, was: `ref ${f.of}`, now: `one of ${names.length} names` });
        rewrite(coll, (d) => { if (!d.fields.has(f.name)) return; const { of, type, withIt, ...rest } = d.fields.get(f.name); d.fields.set(f.name, { ...rest, ...(f.required || srcf.type === 'refs' ? {} : { none: true }), type: srcf.type === 'refs' ? 'tags' : 'choice', options: names.map(({ value, label }) => ({ value, label })) }); });
        changed = true;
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
  if (changed) cm = readModel(box, { me: model.me });
  const whence = (coll) => { const srcs = coll.records.map(sourceOf); return { srcs, srcColl: srcs.find(Boolean)?.coll || (!coll.records.length && back.get(coll.containers?.[0]) && collectionOf(model, back.get(coll.containers[0]))) || null }; };
  const cutBy = (coll, srcColl) => { const cut = srcColl ? [...srcColl.schema.fields.values()].filter((g) => g.type === 'ref' && coll.schema.fields.has(g.name) && coll.schema.fields.get(g.name).type !== 'ref').map((g) => new RegExp(`(^|[^\\w.-])${g.name}\\.`)) : []; return (t) => cut.some((re) => re.test(t || '')); };
  let own = false;
  for (const coll of allCollections(cm)) {
    if (!coll.v2) continue;
    const { srcs, srcColl } = whence(coll);
    for (const f of srcColl?.schema.fields.values() || []) {
      const by = f.startsBy?.includes('.') ? f.startsBy.split('.')[0] : null, to = by && coll.schema.fields.get(by);
      if (!by || (to?.type === 'ref' && named(cm, coll.scope, to.of))) continue;
      coll.records.forEach((r, i) => { const v = srcs[i]?.values[f.name]; if (v !== null && v !== undefined && !r.el.hasAttribute(`data-${f.name}`)) r.el.setAttribute(`data-${f.name}`, v); });
      rewrite(coll, (d) => { const g = d.fields.get(f.name); if (g) { const { default: _, ...rest } = g; d.fields.set(f.name, rest); } }); own = true;
    }
  }
  if (own) cm = readModel(box, { me: model.me });
  for (let round = 0; round < 9; round += 1) {
    const read = [], sayKind = (x) => `${x.kind || x.coll.kind} ${x.f.name} ${x.f.calc}`;
    for (const coll of allCollections(cm)) {
      if (!coll.v2) continue;
      const { srcs, srcColl } = whence(coll);
      const through = cutBy(coll, srcColl);
      for (const [f, kind] of [...coll.schema.fields.values()].flatMap((f) => (f.each ? [...f.each].map(([k, own]) => [own, k]) : [[f, f.only && f.only.size === 1 ? [...f.only][0] : null]]))) {
        if (!f.calc || !f.ast) continue;
        const pairs = coll.records.map((r, i) => [r, i]).filter(([r]) => (kind ? r.kind === kind : isOf(r, f))).map(([r, i]) => {
          let a = null, b;
          try { a = srcs[i] ? calc(model, fieldFor(srcs[i], srcs[i].coll.schema.fields.get(f.name))?.ast || f.ast, srcs[i]) : null; } catch { a = null; }
          try { b = calc(cm, f.ast, r); } catch { b = Symbol('unread'); }
          return [r, a, b];
        });
        const out = leansOut(f.ast, coll, srcColl, cm, model) || through(f.calc) || (f.type === 'ref' && !named(cm, coll.scope, f.of));
        read.push({ coll, f, kind, pairs, srcColl, lost: out || !pairs.every(([, a, b]) => typeof b !== 'symbol' && sameValue(a, b)) });
      }
    }
    const gone = new Set(read.filter((x) => x.lost).map(sayKind)), lost = read.filter((x) => gone.has(sayKind(x)));
    if (!lost.length) break;
    const first = lost.filter((x) => !lost.some((y) => y.f.name !== x.f.name && new RegExp(`(^|[^\\w-])${y.f.name}(?![\\w-])`).test(x.f.calc)));
    for (const { coll, f, kind, pairs, srcColl } of first.length ? first : lost) {
      const sf = (kind && srcColl ? fieldFor({ kind }, srcColl.schema.fields.get(f.name)) : srcColl?.schema.fields.get(f.name)) || f;
      for (const [r, a] of pairs) { const v = sf.type === 'ref' && a !== null && a !== undefined ? display(sf, typeof a === 'object' ? a.key ?? a.id ?? null : String(a), model) || null : written(a, sf); if (v === null) r.el.removeAttribute(`data-${f.name}`); else r.el.setAttribute(`data-${f.name}`, v); }
      const s = settledSpec(sf), none = f.ast?.k === 'agg' && /^(?:count|sum)$/.test(f.ast.fn) && (s.type === 'string' ? !sf.type || sf.type === 'string' : /^(?:number|money|duration)$/.test(s.type));
      rewrite(coll, (d) => { d.fields.set(f.name, none ? { ...s, type: s.type === 'string' ? 'number' : s.type, default: '0' } : s); }, kind);
      report.settled.push({ what: `${place(coll)} › ${f.name}`, was: f.calc, now: pairs.length === 1 ? formatWorked(pairs[0][1], sf, model) : 'the values they had' });
    }
    cm = readModel(box, { me: model.me });
  }
  for (const coll of allCollections(cm)) {
    if (!coll.v2) continue;
    const { srcColl } = whence(coll);
    const lean = (ast) => ast && leansOut(ast, coll, srcColl, cm, model);
    const through = cutBy(coll, srcColl);
    const lostRules = coll.schema.rules.filter((r) => lean(r.ast) || through(r.test));
    const lostActs = [...(coll.schema.acts?.values() || [])].filter((a) => lean(a.whenAst) || through(a.when) || a.sets.some((s) => lean(s.ast) || through(s.expr) || (s.given || []).some(([, , x]) => lean(x))));
    const first = coll.records[0]?.el || (srcColl && seedsIn(coll.containers?.[0])[0]), kindDecl = first && declOn(first);
    const held = (f) => isList(f) && !(f.type === 'these' && !f.fields); // some of a list that is not here is no list
    const nowhere = (s) => { const up = chainOf(cm, coll); return s.self ? false : s.list ? !(held(fieldIn(up, s.list.split('.')[0])) || named(cm, coll.scope, s.list.split('.').pop())) : through(s.field) || (!kindDecl.fields.has(s.field) && !fieldIn(up, s.field.replace(/^(?:parent\.)+/, ''))); };
    const missing = kindDecl ? [...kindDecl.acts.values()].filter((a) => a.sets.some(nowhere)) : [];
    const trimmed = new Map();
    for (const a of missing) {
      const read = coll.schema.acts?.get(a.name), rest = a.sets.filter((s) => !nowhere(s));
      if (!read || (a.turns?.length || 1) > 1 || !rest.some((s) => !s.list) || lean(read.whenAst) || through(a.when)) continue;
      const reads = read.sets.filter((s, i) => !nowhere(a.sets[i] || s));
      if (reads.some((s) => lean(s.ast) || through(s.expr) || (s.given || []).some(([, , x]) => lean(x)))) continue;
      trimmed.set(a.name, { ...a, sets: rest });
    }
    if (lostRules.length || lostActs.length || missing.length) {
      const gone = new Set([...lostActs, ...missing].map((a) => a.name).filter((n) => !trimmed.has(n)));
      rewrite(coll, (d) => { d.rules = d.rules.filter((r) => !lostRules.some((x) => x.test === r.test && x.says === r.says)); for (const n of gone) d.acts.delete(n); for (const [n, a] of trimmed) if (d.acts.has(n)) d.acts.set(n, a); d.events = (d.events || []).filter((e) => !gone.has(e.act)); });
      for (const r of lostRules) report.settled.push({ what: `the rule "${r.says}"`, was: r.test, now: 'left behind: it reads what is around the original' });
      for (const n of trimmed.keys()) report.settled.push({ what: `the act "${n}"`, now: 'changes only what is in the copy' });
      for (const n of gone) report.settled.push({ what: `the act "${n}"`, now: 'left behind: it reads or sets what is not in the copy' });
      for (const r of coll.records) for (const b of qsa(r.el, '[data-marble-do]')) if (ownerHolderEl(b) === r.el && gone.has(parseDo(b.getAttribute('data-marble-do')).verb)) { b.removeAttribute('data-marble-do'); b.setAttribute('disabled', ''); }
      for (const v of srcColl && gone.size ? model.views : []) if (v.coll === srcColl) for (const n of selfAndBelow(root, '[data-marble-field]')) {
        const row = back.get(n) === v.el ? viewRow(n) : null;
        for (const b of row ? selfAndBelow(row, '[data-marble-do]') : []) if (gone.has(parseDo(b.getAttribute('data-marble-do')).verb)) { b.removeAttribute('data-marble-do'); b.setAttribute('disabled', ''); }
      }
    }
  }
  cm = readModel(box, { me: model.me });
  const settle = (e, text, was) => {
    e.textContent = text;
    e.removeAttribute('data-marble-field');
    e.setAttribute('data-marble-settled', was);
    report.settled.push({ what: was, now: text });
  };
  const outOf = new Map(model.outputs.map((o) => [o.el, o]));
  const showOf = new Map(model.shows.map((s) => [s.el, s]));
  const at = (o) => (o.recEl ? recordOf(model, o.recEl) : null);
  const known = (f) => !!f && !(f.type === 'these' && !f.fields);
  for (const out of cm.outputs) {
    const src = outOf.get(back.get(out.el));
    if (!src || !src.ast || !out.ast || !out.v2) continue;
    let a, b;
    try { a = calc(model, src.ast, at(src), null, src.el); } catch { a = null; }
    try { b = calc(cm, out.ast, out.recEl ? recordOf(cm, out.recEl) : null, null, out.el); } catch { b = Symbol('unread'); }
    const on = out.recEl && recordOf(cm, out.recEl), missing = (n) => !!n && typeof n === 'object' && ((n.k === 'agg' && !n.series && !/^(#|parent\.)/.test(n.path) && !/^(before|after)\b/.test(n.path) && !known(fieldIn(on ? chainOf(cm, on.coll) : null, n.path.split('.')[0])) && !named(cm, out.scope || null, n.path.split('.')[0])) || [n.l, n.r, n.e, ...(n.args || [])].some(missing));
    if (typeof b !== 'symbol' && sameValue(a, b) && !missing(out.ast)) continue;
    settle(out.el, formatWorked(a, src.shape, model), out.expr);
  }
  const whenOf = new Map(model.whens.map((w) => [w.el, w]));
  for (const w of cm.whens) {
    const src = whenOf.get(back.get(w.el));
    if (!src) continue;
    const was = shownNow(model, src), rec = w.recEl ? recordOf(cm, w.recEl) : null;
    if (!(rec && leansOut(w.ast, rec.coll, src.recEl ? recordOf(model, src.recEl)?.coll : null, cm, model)) && shownNow(cm, w) === was) continue;
    if (was) w.el.removeAttribute(WHEN); else w.el.remove();
  }
  for (const coll of allCollections(cm)) for (const f of coll.v2 ? coll.schema.fields.values() : []) if (f.type === 'these' && !f.fields) rewrite(coll, (d) => { d.fields.delete(f.name); });
  for (const { el: e, text, control } of cm.lost) {
    const from = back.get(e);
    if (!from) continue;
    if (control) { e.removeAttribute('data-marble-field'); e.setAttribute('disabled', ''); report.dangling.push(`a control for "${text}"`); continue; }
    const src = outOf.get(from), show = showOf.get(from);
    if (src?.ast) { let a = null; try { a = calc(model, src.ast, at(src), null, src.el); } catch { /* */ } settle(e, formatWorked(a, src.shape, model), text); } else if (show) settle(e, display(show.f, show.rec.values[show.f.name], model), text);
  }
}

function readsOf(model, ast, rec, rows = null, out = []) {
  if (!ast || typeof ast !== 'object') return out;
  if (ast.series) { for (const x of seriesReads(ast)) { if (x.k === 'name' && !ast.series.to && x === ast.series.from) readsOf(model, { k: 'agg', fn: 'count', path: x.v, where: null }, rec, rows, out); else readsOf(model, x, rec, rows, out); } return out; }
  if (ast.k === 'name' || ast.k === 'agg') {
    const path = ast.k === 'name' ? ast.v : ast.path;
    if (!path.startsWith('#')) {
      const bits = path.split('.');
      let from = rec, up = false;
      while (bits[0] === 'parent' && bits.length > 1) { bits.shift(); up = true; if (!rows) from = from && around(model, from); }
      if (up || !rows?.has(bits[0])) out.push({ name: bits[0], rec: from, ...(ast.k === 'agg' && ast.where && bits.length < 3 ? { where: ast.where } : {}), list: ast.k === 'agg', up: up && !rows, over: up });
      if (ast.k === 'agg' && ast.where) {
        let r = from, f = null;
        while (r && !(f = r.coll.schema.fields.get(bits[0]))) r = around(model, r);
        readsOf(model, ast.where, rec, f?.fields || (f?.type === 'records' && r.sub[bits[0]]?.schema.fields) || named(model, rec?.coll.scope || null, bits[0])?.schema.fields || new Map(), out);
      }
    }
  }
  for (const k of ['l', 'r', 'e']) readsOf(model, ast[k], rec, rows, out);
  for (const a of ast.args || []) readsOf(model, a, rec, rows, out);
  return out;
}
const specOf = (model, rec, name) => (rec.coll.single ? declFor(model, rec.el) : rec.coll.decls?.get(rec.kind) || rec.coll.decl)?.fields.get(name) || rec.coll.schema.fields.get(name)?.raw || { type: rec.coll.schema.fields.get(name)?.type || 'string' };
function holdWhatItReads(model, root, rec, back, homes) {
  const src = rec.coll, decl = src.single ? declFor(model, rec.el) : src.decls?.get(rec.kind) || src.decl;
  const next = { kind: decl?.kind || src.kind || 'part', fields: new Map(), rules: [], acts: new Map() };
  const places = selfAndBelow(root, '[data-marble-field]').filter((x) => back.has(x) && ownerHolderEl(back.get(x)) === rec.el);
  for (const [name, spec] of decl?.fields || []) {
    if (spec.type === 'records') { if (places.some((x) => isListEl(back.get(x)) && parsePlace(x.getAttribute('data-marble-field'))?.name === name)) next.fields.set(name, spec); }
    else if (!spec.calc && TYPES[spec.type] !== 'scalar' && places.some((x) => rec.words[name] === back.get(x))) next.fields.set(name, spec);
  }
  root.setAttribute('data-marble-part', decl ? formatDecl(next) : next.kind);
  homes.push({ root, rec, inside: true, decl });
}
function bringDrawings(doc, root, make) {
  const asked = (html) => [...html.matchAll(/(?:href=["']#|url\((?:&quot;|["'])?#)([\w-]+)/g)].map((m) => m[1]);
  const has = new Set(selfAndBelow(root, '[id]').map((e) => e.getAttribute('id'))), got = [], todo = asked(root.outerHTML);
  while (todo.length && got.length < 200) {
    const id = todo.pop();
    if (has.has(id)) continue;
    has.add(id);
    const at = doc.querySelector(`[id="${id}"]`);
    if (!at || !inSVG(at)) continue;
    got.push(at.cloneNode(true)); todo.push(...asked(at.outerHTML));
  }
  if (!got.length) return;
  const host = make('span');
  host.innerHTML = '<svg aria-hidden="true" width="0" height="0" style="position: absolute"><defs></defs></svg>';
  const svg = host.firstElementChild || kids(host)[0], defs = kids(svg)[0];
  for (const e of got) { e.removeAttribute('data-marble-id'); for (const x of qsa(e, '[data-marble-id]')) x.removeAttribute('data-marble-id'); defs.appendChild(e); }
  root.appendChild(inSVG(root) ? defs : svg);
}
const cloneEmpty = (list) => { const c = list.cloneNode(false); for (const t of kids(list)) if (t.localName === 'template') c.appendChild(t.cloneNode(true)); return c; };
function headOf(table, row) {
  const own = (x) => x.closest('table') === table, h = qsa(table, 'tr').find((r) => own(r) && !r.contains(row) && !isItemEl(r) && !r.closest('template') && kids(r).length > 1 && kids(r).filter((c) => c.localName === 'th').length >= kids(r).length - 1 && kids(r).every((c) => c.localName === 'th' || !c.textContent.trim()));
  if (!h || qsa(h, '[data-marble-part]').length) return null;
  const doc = table.ownerDocument, head = doc.createElement('thead'), tr = doc.createElement('tr');
  for (const c of kids(h)) {
    const x = doc.createElement(c.localName);
    for (const a of ['class', 'scope', 'colspan', 'style']) if (c.hasAttribute(a)) x.setAttribute(a, c.getAttribute(a));
    x.textContent = Array.from(c.childNodes).filter((k) => k.nodeType === 3 || (k.nodeType === 1 && !k.hasAttribute('data-marble-transient') && k.localName !== 'input' && k.localName !== 'select')).map((k) => k.textContent).join(' ').replace(/\s+/g, ' ').trim();
    tr.appendChild(x);
  }
  head.appendChild(tr);
  return head;
}
function gather(model, els, { make, cloneOf, shell, homes, report, back, bare: none = [] }) {
  const within = (e) => { const out = []; let r = isHolderEl(e) ? null : ownerHolderEl(e); if (isHolderEl(e)) r = ownerHolderEl(e); for (; r; r = ownerHolderEl(r)) out.push(r); return out; };
  const [first, ...rest] = els.map(within);
  const common = first.find((h) => rest.every((l) => l.includes(h))) || null;
  const rec = common ? recordOf(model, common) : null;
  const root = make('div');
  const lists = new Map();
  const inner = [];
  const nodes = [];
  for (const e of els) {
    if (isItemEl(e)) {
      const c0 = ownerContainer(e), same = (x) => x === c0 || (ownerHolderEl(x) !== common && ownerHolderEl(c0) !== common && collectionOf(model, x)?.kind === collectionOf(model, c0)?.kind && collectionOf(model, x)?.name === collectionOf(model, c0)?.name);
      const c = [...lists.keys()].find(same) || c0;
      let list = lists.get(c);
      if (!list) {
        list = c.cloneNode(false);
        scrubPage(list); back.set(list, c); lists.set(c, list);
        for (const t of kids(c).filter((x) => x.localName === 'template')) list.appendChild(t.cloneNode(true));
        const frame = shell(c, list);
        nodes.push(frame);
      }
      const n = cloneOf(e);
      n.setAttribute('data-marble-part', full(model, e));
      list.insertBefore(n, kids(list).find((x) => x.localName === 'template') || null);
      inner.push({ e, n });
    } else {
      let n = cloneOf(e);
      if (isPartEl(e)) n.setAttribute('data-marble-part', full(model, e));
      const bare = n, own = isHolderEl(e) ? null : ownerHolderEl(e);
      n = shell(e, n);
      if (own && own === common && n === bare && (n.localName === 'output' || VOID.has(n.localName) || (n.hasAttribute('data-marble-field') && !isListEl(e) && !isViewEl(e)))) { const w = make(BLOCK.has(n.localName) ? 'div' : 'span'); w.appendChild(n); n = w; }
      if (own && own !== common) { if (n === bare && (n.hasAttribute('data-marble-field') || VOID.has(n.localName))) { const w = make(BLOCK.has(n.localName) ? 'div' : 'span'); w.appendChild(n); n = w; } inner.push({ own: recordOf(model, own), n }); }
      nodes.push(n);
    }
  }
  for (const c of none) if (!lists.has(c) && ownerHolderEl(c) === common) { const list = cloneEmpty(c); list.setAttribute('hidden', ''); scrubPage(list); back.set(list, c); lists.set(c, list); nodes.push(list); }
  for (const n of nodes) root.appendChild(n);
  if (rec) {
    holdWhatItReads(model, root, rec, back, homes);
    const d = homes[0].decl, now = cloneDecl(declOn(root) || { kind: rec.coll.kind || 'part', fields: new Map(), rules: [], acts: new Map() });
    for (const c of lists.keys()) { const name = parsePlace(c.getAttribute('data-marble-field'))?.name; if (ownerHolderEl(c) === common && d?.fields.has(name)) now.fields.set(name, d.fields.get(name)); else if (name && !now.fields.has(name)) { const l = collectionOf(model, c); if (l) now.fields.set(name, { type: 'records', list: l.kind, ...(l.kinds ? { kinds: l.kinds } : {}) }); } }
    root.setAttribute('data-marble-part', formatDecl(now));
  } else {
    root.setAttribute('data-marble-part', `pieces { ${[...lists.keys()].map((c) => { const l = collectionOf(model, c); return `${l.name}: list of ${l.kind}`; }).join('; ')} }`);
    homes.push({ root, rec: null });
  }
  for (const { own, n } of inner) if (own) holdWhatItReads(model, n, own, back, homes);
  report.carried.push(`${els.length} things, together`);
  return root;
}

function bringInputs(model, box, { back, root, homes, report, styled = null }) {
  const brought = []; // { home, name, rec, settled }
  const homeOf = (el) => homes.find((h) => h.root === el);
  const targetFor = (rec, asking) => homes.find((h) => h.rec === rec && (h.root === asking || h.root.contains(asking))) || homeOf(root) || homes[0];
  let cm = readModel(box, { me: model.me });
  const here = (el, name) => { const holder = isHolderEl(el) ? el : ownerHolderEl(el) || root; const r = recordOf(cm, holder); return !!r && !!fieldIn(chainOf(cm, r.coll), name); };
  const declare = (home, name, spec, value) => {
    const d = cloneDecl(declOn(home.root) || { kind: kindOf(home.root) || 'part', fields: new Map(), rules: [], acts: new Map() });
    const order = [...(home.decl?.fields.keys() || [])], all = [...d.fields, [name, spec]];
    const rank = (n) => { const i = order.indexOf(n); return i < 0 ? 1e6 : i; };
    d.fields = new Map(home.decl ? all.sort((a, b) => rank(a[0]) - rank(b[0])) : all);
    home.root.setAttribute('data-marble-part', formatDecl(d));
    if (value !== null && value !== undefined) home.root.setAttribute(`data-${name}`, value);
    cm = readModel(box, { me: model.me });
  };
  for (const n of selfAndBelow(root, '[data-marble-field]')) {
    const src = back.get(n), coll = src && isListEl(src) && !patternIn(n) ? collectionOf(model, src) : null, name = coll && parsePlace(n.getAttribute('data-marble-field'))?.name;
    if (!name || /\W/.test(name.replace(/-/g, '')) || here(n, name)) continue;
    let up = recordOf(model, ownerHolderEl(src) || src); while (up && !hasField(up, name)) up = around(model, up);
    declare(homeOf(root) || homes[0], name, up?.coll.schema.fields.get(name)?.raw?.type === 'records' ? up.coll.schema.fields.get(name).raw : { type: 'records', list: coll.kind }, null);
  }
  const bring = (name, from, asking, deep = 0) => {
    if (!from || deep > 12) return false;
    if (here(asking, name)) return true;
    let r = from;
    while (r && !hasField(r, name)) r = around(model, r);
    if (!r) return false;
    const f = r.coll.schema.fields.get(name), kind = TYPES[f.type];
    if (f.from) {
      const home = targetFor(r, asking);
      if (declOn(home.root)?.fields.has(name)) return true;
      for (const x of f.from.where ? readsOf(model, parse(f.from.where), r, r.sub[name]?.schema.fields || new Map()) : []) if (x.over || !sourceAt(f.from.path)?.columns || !(x.name in sourceAt(f.from.path).columns)) bring(x.name, x.rec, asking, deep + 1);
      declare(home, name, specOf(model, r, name), null);
      const said = withAnswers(home.root, { ...answersOn(home.root), ...answersOn(r.el) }, askedAt(r.el));
      if (said) home.root.setAttribute(SEEN, said);
      brought.push({ home, name, rec: r, settled: false });
      return true;
    }
    if (f.type === 'these') {
      const home = targetFor(r, asking);
      if (declOn(home.root)?.fields.has(name)) return true;
      if (!here(home.root, f.these.name.split('.')[0])) return false;
      for (const x of f.these.ast ? readsOf(model, f.these.ast, r, f.fields || new Map()) : []) if (!x.list && !isListName(x)) bring(x.name, x.rec, home.root, deep + 1);
      declare(home, name, specOf(model, r, name), null);
      brought.push({ home, name, rec: r, settled: false });
      return true;
    }
    if (f.type === 'records' || f.type === 'referrers') return false;
    const home = targetFor(r, asking);
    if (declOn(home.root)?.fields.has(name)) return home.rec === r || brought.some((b) => b.home === home && b.name === name && b.rec === r);
    const add = (spec, value, settled = false) => { declare(home, name, spec, value); brought.push({ home, name, rec: r, settled }); if (!settled) for (const ast of [f.lockAst, f.minByAst, f.maxByAst, f.runsAst, f.stampAst, f.runs ? { k: 'name', v: `${f.name}-since` } : null]) if (ast) for (const x of readsOf(model, ast, r)) if (!x.list && !isListName(x)) bring(x.name, x.rec, home.root, deep + 1); return true; };
    if (f.calc) {
      const reads = f.ast ? readsOf(model, f.ast, r) : [];
      const fine = f.ast && !/(^|[^\w])#/.test(f.calc) && !reads.some((x) => x.up) && reads.every((x) => (x.list || isListName(x) ? (hasFile(x) ? bring(x.name, x.rec, home.root, deep + 1) : someOf(x) ? whole(someOf(x).name, x.rec) && bring(x.name, x.rec, home.root, deep + 1) : here(home.root, x.name) && whole(x.name, x.rec, x.where)) : !isListName(x) && bring(x.name, x.rec, home.root, deep + 1)));
      if (fine) return add({ ...specOf(model, r, name), ...(f.type === 'money' && reads.some((x) => (x.list || isListName(x)) && hasFile(x)) ? { currency: f.currency || 'USD' } : {}) }, null);
      let v = null;
      try { v = calc(model, f.ast, r); } catch { /* nothing */ }
      report.settled.push({ what: `${home.decl?.kind || kindOf(home.root) || r.coll.kind} › ${name}`, was: f.calc, now: formatWorked(v, f, model) });
      return add(settledSpec(f), written(v, f), true);
    }
    const v = stored(r, name);
    if (kind !== 'scalar') return add({ type: 'string', ...(f.raw?.label ? { label: f.raw.label } : {}) }, v ? String(v).replace(/<[^>]*>/g, '') : null);
    return add(f.startsBy ? { ...specOf(model, r, name), default: undefined } : specOf(model, r, name), v);
  };
  const isListName = (x) => { let r = x.rec; while (r && !hasField(r, x.name)) r = around(model, r); return isList(r?.coll.schema.fields.get(x.name)); };
  const sameAsk = (a, b) => { try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; } };
  const asked = (name, rec, where) => {
    let r = rec; while (r && !hasField(r, name)) r = around(model, r);
    const l = r?.sub[name]; if (!l) return false;
    return [...back].some(([n, src]) => root.contains(n) && ((isListEl(src) && l.containers.includes(src) && sameAsk(l.where[l.containers.indexOf(src)]?.ast, where)) || model.views.some((v) => v.el === src && v.coll === l && !v.order?.keep && sameAsk(v.where?.ast, where))));
  };
  const whole = (name, rec, where = null) => { if (where && asked(name, rec, where)) return true; let r = rec; while (r && !hasField(r, name)) r = around(model, r); const l = r?.sub[name]; const mine = allCollections(cm).filter((c) => c.name === name); return !!l && mine.some((c) => c.records.length === l.records.length); };
  const hasFile = (x) => { let r = x.rec; while (r && !hasField(r, x.name)) r = around(model, r); return !!r?.coll.schema.fields.get(x.name)?.from; };
  const someOf = (x) => { let r = x.rec; while (r && !hasField(r, x.name)) r = around(model, r); const f = r?.coll.schema.fields.get(x.name); return f?.type === 'these' ? { name: f.these.name.split('.')[0] } : null; };
  const bringAll = (ast, rec, asking) => { for (const x of readsOf(model, ast, rec)) if ((someOf(x) && whole(someOf(x).name, x.rec)) || hasFile(x) || (!x.list && !isListName(x))) bring(x.name, x.rec, asking); };
  const parse = (t) => { try { return parseExpr(t); } catch { return null; } };

  function bringView(n, src, rec) {
    const v = model.views.find((x) => x.el === src), mine = v?.coll?.schema.fields;
    if (!mine) return;
    const text = n.getAttribute('data-marble-field'), now = parsePlace(text) || { name: readAs(text).rest }; // "stages.legs" on its own is a name and no more
    const names = (ast) => { for (const x of readsOf(model, ast, rec, mine)) if (!x.list && !mine.has(x.name) && !isListName({ name: x.name, rec })) bring(x.name, rec, n); };
    if ((v.ref || v.these) && now.name === v.place.name) bring(now.name, rec, n);
    if (now.where) names(parse(now.where));
    for (const [k, , when] of now.order || []) { if (/^[\w-]+$/.test(k) && !mine.has(k)) bring(k, rec, n); if (when) names(parse(when)); }
    bringRow(n, viewRow(src), rec, mine);
  }
  function bringEach(n, src, rec) {
    const v = model.eaches.find((x) => x.el === src);
    if (!v) return;
    for (const a of v.ends || []) if (a) bringAll(a, rec, n);
    if (v.set) bring(v.each.list, rec, n);
    const items = v.coll?.schema.fields;
    if (v.where && items) for (const x of readsOf(model, v.where.ast, rec, items)) if (!x.list && !items.has(x.name) && !isListName({ name: x.name, rec })) bring(x.name, rec, n);
    for (const [k] of v.each.order) if (/^[\w-]+$/.test(k) && k !== v.each.name && !isListName({ name: k, rec })) bring(k, rec, n);
    bringRow(n, viewRow(src), rec, new Map([[v.each.name, {}], ...(v.each.list ? [[v.each.list.split('.').pop(), { fields: items }]] : [])]));
  }
  function bringRow(n, row, rec, mine) {
    const own = row ? selfAndBelow(row, `[${LET}]`).flatMap(lets) : [];
    mine = new Map([...mine, ...own.map(([k]) => [k, {}])]);
    const names = (ast, own = mine) => { for (const x of readsOf(model, ast, rec, own)) if (!x.list && !mine.has(x.name) && !own.has(x.name) && !isListName({ name: x.name, rec })) bring(x.name, rec, n); };
    for (const [, c] of own) names(parse(c));
    const t = row?.parentNode;
    for (const x of t ? t.querySelectorAll(`[data-marble-field], [data-marble-when], [data-marble-do], [${PLACE}]`) : []) {
      for (const { field } of readPlace(x.getAttribute(PLACE) || '') || []) names(parse(field));
      const f = x.hasAttribute('data-marble-field') ? readAs(x.getAttribute('data-marble-field')).rest : null, w = x.getAttribute(WHEN), d = x.getAttribute('data-marble-do');
      const each = f && parseEach(f), place = each ? (each.list ? { name: each.list, where: each.where } : null) : f && parsePlace(f);
      if (each?.from) for (const e of [each.from, each.to, each.step]) if (e) names(parse(e));
      for (const s of [each ? null : f, w]) if (s) names(parse(parsePlace(s)?.name || s));
      if (place?.where) { const own = mine.get(place.name)?.fields || listFor(model, model.root.contains(rec.el) ? rec.el : n, place.name)?.schema.fields; if (own) names(parse(place.where), own); }
      for (const g of d ? stepsOf(d) : []) for (const k of [...Object.keys(g.values), ...Object.values(g.values), ...(VERBS.has(g.verb) ? g.args.slice(0, 1) : [])]) if (/^[a-z][\w-]*$/.test(k) && !mine.has(k) && g.verb !== 'add' && !isListName({ name: k, rec })) { let r = rec; while (r && !hasField(r, k)) r = around(model, r); if (r) bring(k, rec, n); }
    }
  }
  for (const n of selfAndBelow(root, '[data-marble-points]')) {
    const v = model.points.find((x) => x.el === back.get(n));
    if (!v?.rec) continue;
    const mine = v.coll.schema.fields;
    if (v.these) bring(v.place.name, v.rec, n);
    for (const ast of [v.where?.ast, ...v.at]) if (ast) for (const x of readsOf(model, ast, v.rec, mine)) if (!x.list && !mine.has(x.name) && !isListName({ name: x.name, rec: v.rec })) bring(x.name, v.rec, n);
  }
  for (const n of selfAndBelow(root, `[${PLACE}]`)) {
    const src = back.get(n);
    if (!src || patternIn(n)) continue;
    for (const { field } of readPlace(n.getAttribute(PLACE)) || []) { const r = holding(model, src, field); if (r) bring(field, r, n); }
  }
  for (const n of selfAndBelow(root, '[data-marble-field]')) {
    const src = back.get(n);
    if (!src || patternIn(n)) continue;
    const holder = ownerHolderEl(src), rec = holder ? recordOf(model, holder) : null;
    if (!rec || isListEl(src)) continue;
    if (/^each\s/.test(n.getAttribute('data-marble-field'))) { bringEach(n, src, rec); continue; }
    if (isViewEl(src)) { bringView(n, src, rec); continue; }
    const text = readAs(n.getAttribute('data-marble-field')).rest, place = parsePlace(text);
    if (place && !place.where) { if (!isListName({ name: place.name, rec })) bring(place.name, rec, n); } else bringAll(parse(text), rec, n);
  }
  for (const n of selfAndBelow(root, '[data-marble-field]')) {
    const src = back.get(n), h = src && isListEl(src) ? ownerHolderEl(src) : null, rec = h && recordOf(model, h), rows = h && collectionOf(model, src)?.schema.fields;
    for (const [k, , when] of (rec && parsePlace(n.getAttribute('data-marble-field'))?.order) || []) { if (/^[\w-]+$/.test(k) && !rows?.has(k)) bring(k, rec, n); if (when) bringAll(parse(when), rec, n); }
  }
  for (const n of selfAndBelow(root, '[data-marble-field]')) { const w = parsePlace(n.getAttribute('data-marble-field'))?.where, src = back.get(n); if (w && src && isListEl(src)) { const h = ownerHolderEl(src), rec = h && recordOf(model, h); const rows = (rec?.sub[parsePlace(n.getAttribute('data-marble-field')).name] || (rec && collectionOf(model, src)))?.schema.fields; for (const x of rows ? readsOf(model, parse(w), rec, rows) : []) if (!x.list) bring(x.name, x.rec, n); } }
  for (const n of selfAndBelow(root, `[${WHEN}]`)) {
    const src = back.get(n);
    if (!src || patternIn(n)) continue;
    if (homes.some((h) => h.root === n) || n === root) { n.removeAttribute(WHEN); continue; }
    const holder = isHolderEl(src) ? src : ownerHolderEl(src), rec = holder ? recordOf(model, holder) : null;
    if (rec) bringAll(parse(n.getAttribute(WHEN)), rec, n);
  }
  for (const n of selfAndBelow(root, '[data-marble-do]')) {
    const src = back.get(n);
    if (!src || patternIn(n)) continue;
    const holder = isHolderEl(src) ? src : ownerHolderEl(src);
    let rec = holder ? recordOf(model, holder) : null;
    if (!rec) continue;
    const only = whenOf(n.getAttribute('data-marble-do'));
    if (only) bringAll(parse(only), rec, n);
    for (const g of stepsOf(n.getAttribute('data-marble-do'))) {
    if (g.many) { if (g.many.where) for (const x of readsOf(model, parse(g.many.where), rec)) if (!x.list && !isListName(x)) { let r = rec; while (r && !hasField(r, x.name)) r = around(model, r); if (r) bring(x.name, r, n); } continue; }
    if (g.verb === 'add' || g.verb === 'set') for (const v of Object.values(g.values)) { let ast = null; try { ast = parse(v); } catch { ast = null; } for (const x of ast ? readsOf(model, ast, rec) : []) if (!x.list && !isListName(x)) { let r = rec; while (r && !hasField(r, x.name)) r = around(model, r); if (r) bring(x.name, r, n); } }
    if (g.verb === 'set') for (const k of Object.keys(g.values)) bring(k, rec, n);
    else if (g.verb === 'toggle' || g.verb === 'cycle') { if (g.args[0]) bring(g.args[0], rec, n); } else if (!VERBS.has(g.verb)) {
      const act = rec.coll.schema.acts?.get(g.verb), home = homes.find((h) => h.rec === rec && h.inside);
      if (!act || !home) continue;
      for (const s of act.sets) { if (!s.list) bring(s.field, s.up ? around(model, rec) : rec, n); bringAll(s.ast, rec, n); for (const x of s.given || []) bringAll(x[2], rec, n); }
      bringAll(act.whenAst, rec, n);
      const d = cloneDecl(declOn(home.root));
      if (!d.acts.has(act.name)) { d.acts.set(act.name, home.decl.acts.get(act.name)); home.root.setAttribute('data-marble-part', formatDecl(d)); cm = readModel(box, { me: model.me }); }
    }
    }
  }
  for (const n of selfAndBelow(root, '[data-marble-kind]')) {
    const src = back.get(n), holder = src && (isHolderEl(src) ? src : ownerHolderEl(src)), rec = holder ? recordOf(model, holder) : null;
    if (!rec || patternIn(n)) continue;
    const code = (model.kinds.get(n.getAttribute('data-marble-kind')) || []).map((x) => x.textContent).join('\n');
    for (const m of code.matchAll(/(['"`])((?:(?!\1)[^\\\n]){1,200})\1/g)) { const ast = parse(m[2]); if (ast) bringAll(ast, rec, n); }
    for (const { value } of [...n.attributes].filter((x) => x.name.startsWith('data-') && !x.name.startsWith('data-marble-'))) { const ast = parse(value); if (ast) bringAll(ast, rec, n); }
    if (/\.values\s*\(/.test(code)) for (const f of rec.coll.schema.fields.values()) if (f.type !== 'records') bring(f.name, rec, n);
  }
  for (const [name, rec] of styled || []) bring(name, rec, root);
  for (const coll of allCollections(cm)) {
    if (!coll.v2) continue;
    for (const r of coll.kinds ? coll.kinds.map((k) => coll.records.find((x) => x.kind === k)).filter(Boolean) : coll.records.slice(0, 1)) {
      if (homeOf(r.el)?.inside) continue;
      const src = back.has(r.el) && isHolderEl(back.get(r.el)) ? recordOf(model, back.get(r.el)) : null;
      if (!src) continue;
      const rewrite = (fn) => { for (const e of coll.records.map((x) => x.el).concat(coll.containers.flatMap(seedsIn)).filter((x) => kindOf(x) === r.kind)) { const d = declOn(e); if (!d) continue; const next = cloneDecl(d); fn(next); e.setAttribute('data-marble-part', formatDecl(next)); } cm = readModel(box, { me: model.me }); };
      const sc = src.coll.schema;
      for (const f of sc.fields.values()) if (f.ast && isOf(src, f)) {
        bringAll(f.byKind?.get(src.kind) || f.ast, src, r.el);
        if (/\bparent\./.test(f.calc) && r.el === root) rewrite((d) => { d.fields.set(f.name, { ...d.fields.get(f.name), calc: withoutParent(f.calc) }); });
      }
      for (const f of sc.fields.values()) if (f.type === 'these' && f.these.ast && isOf(src, f)) for (const x of readsOf(model, f.these.ast, src, f.fields || new Map())) if (!x.list && !f.fields?.has(x.name) && !isListName(x)) bring(x.name, src, r.el);
      for (const f of sc.fields.values()) for (const ast of [f.lockAst, f.minByAst, f.maxByAst, f.runsAst, f.stampAst, f.runs ? { k: 'name', v: `${f.name}-since` } : null]) if (ast && isOf(src, f)) bringAll(ast, src, r.el);
      for (const x of [...sc.rules, ...(sc.locks || []), ...(sc.events || [])]) if (isOf(src, x)) bringAll(x.ast, src, r.el);
      for (const a of sc.acts?.values() || []) if (isOf(src, a)) { bringAll(a.whenAst, src, r.el); for (const s of a.sets) { bringAll(s.ast, src, r.el); for (const x of s.given || []) bringAll(x[2], src, r.el); if (s.up) bring(s.field, around(model, src), r.el); } }
    }
  }
  for (const home of homes.filter((h) => h.inside && h.decl)) {
    const settable = new Set();
    for (const n of selfAndBelow(home.root, 'input[data-marble-field], select[data-marble-field], textarea[data-marble-field]')) settable.add(n.getAttribute('data-marble-field'));
    for (const n of selfAndBelow(home.root, '[data-marble-do]')) { const g = parseDo(n.getAttribute('data-marble-do')); for (const k of [...Object.keys(g.values), ...(g.verb === 'toggle' || g.verb === 'cycle' ? g.args.slice(0, 1) : [])]) settable.add(k); }
    for (const a of declOn(home.root)?.acts.values() || []) for (const x of a.sets) settable.add(x.field);
    for (const [n, f] of declOn(home.root)?.fields || []) if (f.type === 'records') settable.add(n);
    const reach = (x, seen = new Set()) => { if (settable.has(x)) return true; if (seen.has(x)) return false; seen.add(x); const f = home.rec.coll.schema.fields.get(x); return !!f?.ast && readsOf(model, f.ast, home.rec).some((y) => reach(y.name, seen)); };
    for (const l of home.rec.coll.schema.locks || []) {
      if (!readsOf(model, l.ast, home.rec).every((x) => !x.list && !isListName(x) && bring(x.name, x.rec, home.root))) continue;
      const d = cloneDecl(declOn(home.root));
      d.locks.push({ test: l.test, says: l.says });
      home.root.setAttribute('data-marble-part', formatDecl(d));
      cm = readModel(box, { me: model.me });
    }
    for (const rule of home.rec.coll.schema.rules) {
      const reads = readsOf(model, rule.ast, home.rec);
      if (!reads.some((x) => reach(x.name))) continue;
      if (!reads.every((x) => (x.list || isListName(x) ? here(home.root, x.name) && whole(x.name, x.rec, x.where) : bring(x.name, x.rec, home.root)))) { report.settled.push({ what: `the rule "${rule.says}"`, was: rule.test, now: 'left behind: it reads what is around the original' }); continue; }
      const d = cloneDecl(declOn(home.root));
      d.rules.push(home.decl.rules.find((x) => x.test === rule.test && x.says === rule.says) || { test: rule.test, says: rule.says });
      home.root.setAttribute('data-marble-part', formatDecl(d));
      cm = readModel(box, { me: model.me });
    }
  }
  return brought;
}
const patternIn = (el) => { for (let n = el.parentElement; n; n = n.parentElement) if (n.localName === 'template') return true; return false; };

function sayWhereFrom(model, { homes, brought, back, root, page, way, keep = null }) {
  const some = new Set(); // lists that came along for a view to show some of
  const at = (el) => el?.getAttribute('data-marble-id') || el?.getAttribute('data-marble-key') || null;
  let n = 0;
  const wholeHere = (c) => recordsIn(c).filter((x) => back.has(x) && ownerContainer(back.get(x)) === back.get(c)).length === recordsIn(back.get(c)).filter((x) => ownerContainer(x) === back.get(c)).length;
  const put = (el, id, values = new Map(), src = null) => {
    if (id) { el.setAttribute(LINK, sayWay({ way, page, id, field: null })); n += 1; }
    const d = declOn(el);
    if (!d) return;
    const fields = new Map([...unlinked(d).fields].map(([k, f]) => {
      const say = values.get(k), there = (say?.rec || (id && src))?.coll.schema.fields.get(k), follow = way === 'with' && !f.calc && there?.calc;
      const link = say?.own ? { way: say.own === 'some' ? 'some' : 'own' } : say || follow ? { way: follow ? 'from' : way, page, id: say ? at(say.rec.el) : id, field: k } : null;
      if (link && !f.calc) { n += 1; return [k, { ...f, link }]; }
      return [k, f];
    }));
    const text = formatDecl({ ...d, links: null, fields });
    if (text !== formatDecl(d)) el.setAttribute('data-marble-part', text);
  };
  for (const h of homes) {
    const own = h.rec && at(h.rec.el), values = new Map();
    for (const b of brought) if (b.home === h && b.rec !== h.rec && at(b.rec.el)) values.set(b.name, { rec: b.rec });
    if (own) for (const x of selfAndBelow(h.root, '[data-marble-field]')) if (back.has(x) && isListEl(back.get(x)) && ownerHolderEl(back.get(x)) === h.rec.el && !wholeHere(x)) { const part = recordsIn(x).filter((e) => back.has(e)); const all = keep && (part.length ? part.every((e) => keep.has(back.get(e))) : x.hasAttribute('hidden')); if (all) some.add(x); values.set(parsePlace(x.getAttribute('data-marble-field')).name, { own: all ? 'some' : true }); }
    put(h.root, own || (h.list?.el && at(h.list.el)) || null, values, h.rec);
  }
  for (const e of allEls(root)) {
    const src = back.get(e);
    if (!src || homes.some((h) => h.root === e) || patternIn(e)) continue;
    if (isPartEl(src) && declOn(e)) { if (at(src)) put(e, at(src), new Map(), recordOf(model, src)); continue; }
    if (!isItemEl(src)) continue;
    if (e.parentElement && !e.hasAttribute('data-marble-key') && at(src)) e.setAttribute('data-marble-key', at(src));
    const list = [...back.keys()].find((c) => back.get(c) === ownerContainer(src) && c.contains(e));
    const held = list && homes.some((h) => h.rec?.el === ownerHolderEl(ownerContainer(src)));
    if (!(held && (some.has(list) || wholeHere(list))) && at(src)) put(e, at(src), new Map(), recordOf(model, src));
  }
  return n;
}

const KIND_HELD = 'script[type="marble/kind-held"][data-marble-defines]';
const STRIP_TAGS = new Set(['noscript', 'noembed', 'noframes', 'xmp', 'plaintext', 'mglyph', 'malignmark', 'annotation-xml', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'base', 'meta', 'link', 'portal', 'fencedframe']);
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'data', 'poster', 'background', 'srcset', 'to', 'from', 'values', 'by', 'ping', 'codebase', 'cite', 'longdesc', 'manifest']);
const BAD_URL = /^[\s\u0000-\u001f]*(?:j\s*a\s*v\s*a\s*s\s*c\s*r\s*i\s*p\s*t|v\s*b\s*s\s*c\s*r\s*i\s*p\s*t)\s*:|^\s*data\s*:\s*(?:text\/html|application\/(?:x-)?(?:java|ecma)script|image\/svg\+xml)/i;
const LOADS = new Set(['img', 'image', 'video', 'audio', 'source', 'track', 'use', 'input', 'picture']);
const BAD_CSS = /expression\s*\(|behavior\s*:|-moz-binding|javascript\s*:/i;
const plainCSS = (s) => String(s).replace(/\/\*[\s\S]*?(?:\*\/|$)/g, ' ').replace(/\\([0-9a-f]{1,6})\s?/gi, (m, h) => { const n = parseInt(h, 16); return n > 31 && n < 127 ? String.fromCharCode(n) : m; }).replace(/\\([g-z])/gi, '$1');
const drawing = (el) => { for (let n = el; n; n = n.parentElement) if (n.localName === 'svg' || n.localName === 'math') return true; return false; };
const hostOf = (u) => { const m = String(u).trim().match(/^(?:https?:)?\/\/([^/?#\s]+)/i); return m ? m[1].toLowerCase() : null; };

function cssRisks(given) {
  const text = plainCSS(given);
  const out = { imports: (String(text).match(/@import\b[^;]*;?/gi) || []).length, bad: BAD_CSS.test(text), hosts: [] };
  for (const m of text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) { const h = hostOf(m[2]); if (h) out.hosts.push(h); }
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

function checkPart(root, { policy = 'check', origin = null } = {}) {
  const fix = policy === 'check';
  const findings = [];
  const say = (risk, severity, what) => findings.push({ risk, severity, what });
  const away = (h) => h && h !== origin;
  for (const el of allEls(root)) {
    if (!el.parentNode && el !== root) continue; // taken out with its parent
    const tag = el.localName;
    if (fix) for (const c of [...el.childNodes]) if (c.nodeType === 8 && /[<>]/.test(c.data)) c.remove ? c.remove() : el.removeChild(c);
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

const SHAPES = new Set(['g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'defs', 'use', 'symbol', 'marker', 'lineargradient', 'radialgradient', 'clippath', 'mask', 'pattern', 'foreignobject']);
function pasteIn(model, html, at = {}, ctx = {}) {
  const doc = model.doc;
  const spot = typeof at.parent === 'string' ? model.root.querySelector(`[data-marble-id="${at.parent}"]`) : at.parent;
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
  for (const def of selfAndBelow(root, `${KIND_DEF}, ${KIND_HELD}`)) {
    const k = def.getAttribute('data-marble-defines');
    const mine = (model.kinds.get(k) || [])[0];
    if (mine && mine.textContent === def.textContent) { def.remove(); kinds.same.push(k); }
    else if (mine) kinds.clash.push(k);
    else kinds.added.push(k);
  }
  const policy = { policy: ctx.trust === 'trust' ? 'report' : 'check', origin: ctx.origin || null };
  const safety = checkPart(root, policy);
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

function carriedItems(root) {
  if (root.hasAttribute('data-marble-part')) {
    const d = declOn(root);
    const lists = d ? [...d.fields.values()].filter((f) => f.type === 'records') : [];
    if (lists.length !== 1 || (d.fields.size > 1 && !root.hasAttribute(LINK)) || [...d.fields.values()].some((f) => f.type !== 'records' && !f.calc && TYPES[f.type] !== 'scalar') || d.rules.length || d.acts.size || kids(root).some((x) => x.localName !== 'style' && x.localName !== 'script' && !(isListEl(x) || qsa(x, '[data-marble-field]').some(isListEl)))) return null;
  }
  const lists = selfAndBelow(root, '[data-marble-field]').filter(isListEl);
  const outer = lists.filter((l) => !lists.some((o) => o !== l && o.contains(l)));
  return outer.length === 1 ? recordsIn(outer[0]).filter((x) => ownerContainer(x) === outer[0]) : null;
}
function joinList(model, root, listEl, before, ctx) {
  const coll = collectionOf(model, listEl);
  if (!coll || !coll.kind) return null;
  const items = takesKind(coll, kindOf(root)) ? [root] : carriedItems(root);
  if (!items?.length || items.some((x) => !takesKind(coll, kindOf(x)))) return null;
  const ops = [], undo = [], left = new Set(), ids = [];
  const at = before && isItemEl(before) && ownerContainer(before) === listEl ? before : null;
  for (const it of items) {
    for (const s of kids(it)) if (s.localName === 'style' && s.hasAttribute('data-marble-look')) s.remove();
    const mine = declOn(it);
    const theirs = coll.decls?.get(kindOf(it)) || coll.decl, same = mine && theirs && sameKind(mine, theirs);
    let g;
    if (same) g = { do: 'add', collection: coll, container: listEl, before: at ? recordOf(model, at) : null, el: it };
    else {
      if (mine && [...mine.fields.values()].some((f) => f.type === 'records')) return null;
      const values = readValues(it, mine);
      const fit = {};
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
function refBack(model, coll, f, v) {
  const t = named(model, coll.scope, f.of);
  if (!t) return null;
  const hit = t.records.find((r) => r.key === v || r.id === v) || t.records.find((r) => String(display({ type: 'ref', of: f.of, scope: coll.scope }, r.key || r.id, model)).toLowerCase() === String(v).toLowerCase());
  return hit ? hit.key || hit.id : null;
}

return { copyOut, checkPart, pasteIn, carriedItems, PAGE_ONLY_ATTRS, RUNTIME_MARKERS, KIND_HELD };
})();

const __m_look = (() => {

const INHERITED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-transform', 'white-space', 'font-variant-numeric', 'font-feature-settings', 'direction', 'hyphens', 'text-wrap'];
const DYNAMIC = /::?(?:before|after|marker|placeholder|selection|first-line|first-letter|backdrop|file-selector-button|-webkit-[\w-]+|-moz-[\w-]+)(?:\([^)]*\))?|:(?:hover|focus-visible|focus-within|focus|active|visited|link|any-link|target|checked|placeholder-shown|autofill|user-invalid|user-valid|popover-open|open)\b/g;

const ABOUT = String.raw`\[(?:data-marble-is|aria-[\w-]+|data-(?!marble-)[\w-]+)\s*(?:[~|^$*]?=\s*(?:"[^"]*"|'[^']*'|[^\]"']*))?(?:\s+[is])?\]`;
const STATE = new RegExp(String.raw`:(?:not|is|where|has)\((?:[^()]|\([^()]*\))*?${ABOUT}(?:[^()]|\([^()]*\))*\)|${ABOUT}`, 'g');
function still(sel) {
  let s = sel.replace(DYNAMIC, '');
  for (let was = null; was !== s;) { was = s; s = s.replace(/([(,])\s*,/g, '$1').replace(/,\s*\)/g, ')').replace(/:(?:has|is|where|not)\(\s*(?:[>+~]\s*)?\)/g, ''); }
  return s.trim() || '*';
}
const ANY = (c) => c.replace(STATE, '') || '*';
const nowOf = (c) => [...(c.match(STATE) || []), ...(c.match(DYNAMIC) || [])].join('');
function splitTop(s, test) {
  const out = []; let cur = '', depth = 0, q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === q && s[i - 1] !== '\\') q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth--;
    if (depth === 0 && test(c)) { out.push(cur); out.push(c); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}
function parts(sel) {
  const toks = splitTop(sel.trim(), (c) => c === ' ' || c === '>' || c === '+' || c === '~' || c === '\n' || c === '\t');
  const compounds = [], combs = [];
  let pending = null;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (i % 2 === 1) { if (t === ' ' || t === '\n' || t === '\t') pending = pending || ' '; else pending = t; continue; }
    if (!t.trim()) continue;
    if (compounds.length) combs.push(pending || ' ');
    compounds.push(t.trim());
    pending = null;
  }
  return { compounds, combs };
}
function join({ compounds, combs }, from) {
  let s = compounds[from];
  for (let i = from + 1; i < compounds.length; i++) s += (combs[i - 1] === ' ' ? ' ' : ` ${combs[i - 1]} `) + compounds[i];
  return s;
}

function specificity(sel) {
  let s = sel.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '');
  let a = 0, b = 0, c = 0;
  s = s.replace(/:(?:is|not|has)\(((?:[^()]|\([^()]*\))*)\)/g, (_, inner) => {
    const best = inner.split(',').map(specificity).sort((x, y) => (y[0] - x[0]) || (y[1] - x[1]) || (y[2] - x[2]))[0] || [0, 0, 0];
    a += best[0]; b += best[1]; c += best[2];
    return ' ';
  });
  s = s.replace(/\[[^\]]*\]/g, () => { b++; return ' '; });
  s = s.replace(/"[^"]*"|'[^']*'/g, ' ');
  a += (s.match(/#[\w-]+/g) || []).length;
  b += (s.match(/\.[\w-]+/g) || []).length;
  b += (s.match(/(^|[^:]):(?!:)[\w-]+/g) || []).length;
  c += (s.match(/::[\w-]+/g) || []).length;
  c += (s.match(/(^|[\s>+~(,])[a-zA-Z][\w-]*/g) || []).length;
  return [a, b, c];
}
function pad(sel, want, have) {
  let extra = '';
  for (let i = have[0]; i < want[0]; i++) extra += ':not(#marble-none)';
  for (let i = have[1]; i < want[1]; i++) extra += ':not(.marble-none)';
  for (let i = have[2]; i < want[2]; i++) extra += ':not(marble-none)';
  if (!extra) return sel;
  const m = sel.match(/::?(?:before|after|marker|placeholder|selection|first-line|first-letter|backdrop|file-selector-button)(?:\([^)]*\))?$/);
  return m ? sel.slice(0, m.index) + extra + m[0] : sel + extra;
}

function scoped(sel) {
  const p = parts(sel);
  const first = p.compounds[0];
  const at = first.indexOf('::');
  const onRoot = { compounds: [at >= 0 ? `${first.slice(0, at)}:where(:scope)${first.slice(at)}` : `${first}:where(:scope)`, ...p.compounds.slice(1)], combs: p.combs };
  return `${join(onRoot, 0)}, :where(:scope) ${sel}`;
}

const WIDTH = /^\(\s*(?:(?:min-|max-)?(?:width|inline-size)\s*:\s*[^()]+|[^()]*\b(?:width|inline-size)\b[^()]*[<>=][^()]*)\)$/;
function widthOnly(cond) {
  const m = /^@media\s+(.*)$/s.exec(cond);
  if (!m) return null;
  const terms = m[1].replace(/^(?:only\s+)?(?:screen|all)\s+and\s+/i, '').split(/\s+and\s+/i).map((t) => t.trim());
  return terms.length && terms.every((t) => WIDTH.test(t)) ? terms.map((t) => t.replace(/device-width/g, 'width')).join(' and ') : null;
}

function safeMatches(el, sel) { try { return el.matches(sel); } catch { return false; } }
function safeAll(root, sel) { try { return [...root.querySelectorAll(sel)]; } catch { return null; } }

function* rulesOf(list, conds = []) {
  for (const r of list) {
    if (r.type === 1 /* style */) { yield { rule: r, conds }; continue; }
    if (r.type === 4 /* media */) { yield* rulesOf(r.cssRules, [...conds, `@media ${r.conditionText || r.media.mediaText}`]); continue; }
    if (r.type === 12 /* supports */) { yield* rulesOf(r.cssRules, [...conds, `@supports ${r.conditionText}`]); continue; }
    if (r.constructor?.name === 'CSSContainerRule') { yield* rulesOf(r.cssRules, [...conds, `@container ${r.containerName ? r.containerName + ' ' : ''}${r.containerQuery || r.conditionText}`]); continue; }
    if (r.constructor?.name === 'CSSLayerBlockRule' || r.constructor?.name === 'CSSScopeRule') { if (r.cssRules) yield* rulesOf(r.cssRules, conds); continue; }
    if (r.type === 7 /* keyframes */ || r.type === 5 /* font-face */) yield { rule: r, conds, global: true };
  }
}

const PLACE = /:(?:first|last|only|nth|nth-last)-child/;
const THINGS = ':where(:not([data-marble-look]))';
const FONTS = ['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'font-variant-numeric'];
function sizeIn(style) {
  const own = style.getPropertyValue('font-size');
  if (own) return own;
  const all = style.getPropertyValue('font');
  return all ? (/(?:^|\s)((?:[\d.]+(?:px|r?em|%|pt|vw|cqi)|calc\([^)]*\)|max\([^)]*\)|clamp\([^)]*\)))(?=[\s/])/.exec(all)?.[1] ?? all) : null;
}
function whole(style, text, first, view) {
  if (!/:\s*(?:;|$|!)/.test(text) || !first) return text;
  const cs = view.getComputedStyle(first.el, first.piece);
  return text.replace(/([\w-]+):\s*(!important)?\s*(?=;|$);?/g, (m, name, weight) => {
    const v = name.startsWith('--') || /^font-(?!size$|family$|weight$|style$|stretch$)/.test(name) ? '' : cs.getPropertyValue(name);
    return v ? `${name}: ${v}${weight ? ' !important' : ''};` : '';
  });
}
function carryTokens(css, values) {
  let out = '', at = 0;
  const re = /var\(\s*(--[\w-]+)\s*/g;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    let i = re.lastIndex, depth = 1;
    while (i < css.length && depth) { if (css[i] === '(') depth++; else if (css[i] === ')') depth--; i++; }
    const rest = css.slice(re.lastIndex, i - 1);
    out += css.slice(at, m.index) + (values.has(m[1]) ? `var(${m[1]}, ${values.get(m[1])})` : `var(${m[1]}${rest ? carryTokens(rest, values) : ''})`);
    at = re.lastIndex = i;
  }
  return out + css.slice(at);
}
const UNSAID = /^(?:inherit|unset|currentcolor)$/i;
const SHARE = /[\d.](?:em|ex|ch|lh|%|[sld]?v(?:w|h|min|max|i|b)|cq(?:w|h|i|b|min|max))\b|[\d.]%|^(?:larger|smaller|bolder|lighter|initial|revert|revert-layer)$/;
function settle(text, el, view) {
  const cs = view.getComputedStyle(el);
  let was = null;
  for (let i = 0; i < 6 && was !== text; i++) { was = text; text = text.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g, (m, name, or) => cs.getPropertyValue(name).trim() || or || ''); }
  return text;
}

function lookOf(pairs, copyRoot, doc = document) {
  const box = doc.createElement('div');
  const parent = copyRoot.parentNode;
  const next = copyRoot.nextSibling;
  box.appendChild(copyRoot);
  const copyEls = [copyRoot, ...copyRoot.querySelectorAll('*')].filter((e) => pairs.has(e));
  const srcSet = new Set(copyEls.map((e) => pairs.get(e)));
  const toCopy = new Map(copyEls.map((e) => [pairs.get(e), e]));
  const out = [];
  const globals = [];
  const vars = new Set();
  const animations = new Set();
  const fonts = new Set();
  const notes = { rules: 0, kept: 0, lost: 0 };
  const view = doc.defaultView;
  const srcRoot = pairs.get(copyRoot);
  const near = srcRoot || pairs.get(copyEls[0]);
  const roomy = !!srcRoot && !/^(?:inline|contents|table|ruby)/.test(view.getComputedStyle(srcRoot).display) && srcRoot.namespaceURI !== 'http://www.w3.org/2000/svg' && !srcRoot.matches('button, input, select, textarea, img, video, canvas, summary');
  let asked = false; // something in it asks how wide it is
  const rooms = new Set(['marble-part']);
  const ownWidths = [];
  const seen = new Map();
  let ownSize = null; // the root's own font-size, where it is a share of what was around it
  const setOnRoot = new Set();

  const sheets = [...doc.styleSheets].filter((s) => {
    if (s.ownerNode?.closest?.('[data-marble-transient]')) return false;
    try { return !!s.cssRules; } catch { return false; }
  });
  const all = [];
  for (const sheet of sheets) for (const item of rulesOf(sheet.cssRules)) all.push(item);

  const noteDecls = (text) => {
    for (const m of text.matchAll(/var\(\s*(--[\w-]+)/g)) vars.add(m[1]);
    for (const m of text.matchAll(/animation(?:-name)?\s*:\s*([^;]+)/g)) for (const w of m[1].split(/[\s,]+/)) animations.add(w);
    for (const m of text.matchAll(/font-family\s*:\s*([^;]+)/g)) for (const w of m[1].split(',')) fonts.add(w.trim().replace(/^["']|["']$/g, ''));
  };

  const FONT = new Set(FONTS);
  const leading = (a) => {
    const of = (e) => { const c = view.getComputedStyle(e); return [parseFloat(c.lineHeight), parseFloat(c.fontSize)]; };
    const [high, size] = of(a);
    if (!(high > 0)) return view.getComputedStyle(a).lineHeight;
    const times = high / size;
    for (const e of [...srcSet].slice(0, 400)) {
      const [h, s] = of(e);
      if (Math.abs(s - size) < 0.5) continue;
      if (Math.abs(h - s * times) < 0.1) break;
      if (Math.abs(h - high) < 0.1) return `${high}px`;
    }
    return String(Math.round(times * 1000) / 1000);
  };
  const cameTo = (a, prop) => (prop === 'line-height' ? leading(a) : view.getComputedStyle(a).getPropertyValue(prop));
  let ancestors = null;
  function around(prop) {
    if (!near?.parentElement) return null;
    if (!ancestors) {
      const plain = all.filter(({ rule, conds, global }) => !global && !conds.length && rule.style && (rule.style.getPropertyValue('font') || INHERITED.some((p) => rule.style.getPropertyValue(p) || [...rule.style].includes(p))));
      const weight = (a, text) => splitTop(text, (c) => c === ',').map((x) => x.trim()).filter((sel) => sel && sel !== ',' && !/::|:(?:before|after|first-line|first-letter)\b/.test(sel) && safeMatches(a, sel)).map(specificity).sort((x, y) => y[0] - x[0] || y[1] - x[1] || y[2] - x[2])[0];
      ancestors = [];
      for (let a = near.parentElement; a && a.nodeType === 1; a = a.parentElement) {
        ancestors.push({ a, rules: plain.map(({ rule }) => ({ rule, w: weight(a, rule.selectorText) })).filter((x) => x.w).sort((x, y) => x.w[0] - y.w[0] || x.w[1] - y.w[1] || x.w[2] - y.w[2]) });
      }
    }
    for (const { a, rules } of ancestors) {
      let v = null, strong = false;
      const says = (value, important, font = false) => { if (value && (important || !strong)) { v = { value, font }; strong = important; } };
      const read = (style) => {
        const own = style.getPropertyValue(prop), all = FONT.has(prop) ? style.getPropertyValue('font') : '';
        if (own) says(own, style.getPropertyPriority(prop) === 'important');
        else if (all) says(all, style.getPropertyPriority('font') === 'important', true);
        else if (FONT.has(prop) && [...style].includes(prop)) says(cameTo(a, prop), style.getPropertyPriority(prop) === 'important');
      };
      for (const { rule } of rules) read(rule.style);
      if (a.style) read(a.style);
      if (!v) continue;
      const plainly = settle(v.value, a, view).trim();
      if (UNSAID.test(plainly)) continue;
      if (v.font) return { font: v.value, value: prop === 'font-size' && SHARE.test(sizeIn({ getPropertyValue: (n) => (n === 'font' ? plainly : '') }) || '') ? view.getComputedStyle(a).fontSize : null, at: a };
      return { value: (prop !== 'line-height' || !/^[\d.]+$/.test(plainly)) && !/^(?:color|font-family)$/.test(prop) && SHARE.test(plainly) ? view.getComputedStyle(a).getPropertyValue(prop) : v.value, at: a };
    }
    return null;
  }

  for (const { rule, conds, global } of all) {
    if (global) { globals.push(rule); continue; }
    let decls = rule.style?.cssText;
    if (!decls) continue;
    const sels = splitTop(rule.selectorText, (c) => c === ',').filter((_, i) => i % 2 === 0).map((s) => s.trim()).filter(Boolean);
    const kept = [], onRoot = [], handed = [];
    let first = null; // an element it reaches, and which piece of it
    const conditions = !roomy ? conds : conds.map((c) => {
      const w = widthOnly(c);
      if (w) return `@container marble-part ${w}`;
      return c;
    });
    const turned = conditions.some((c, i) => c !== conds[i]);
    const outside = roomy && conds.some((c) => c.startsWith('@container'));
    for (const sel of sels) {
      const test = still(sel);
      const p = parts(sel), ptest = parts(test), last = ptest.compounds.length - 1;
      const turns = sel.search(STATE) >= 0 && p.compounds.length === ptest.compounds.length;
      const found = (t) => { const q = t.replace(/[>+~]\s*$/, '').trim() || '*'; if (!seen.has(q)) seen.set(q, (safeAll(doc, q) || []).filter((h) => srcSet.has(h))); return seen.get(q); };
      let mine = [], want = new Set(), chosen = null;
      for (let k = 0; k <= last && k < p.compounds.length; k++) {
        const inside = turns ? { compounds: ptest.compounds.map((c, n) => (n < k ? c : ANY(c))), combs: ptest.combs } : ptest;
        if (turns && k < last && inside.compounds[k] === '*' && ptest.compounds[k] !== '*') {
          const names = [...ptest.compounds[k].matchAll(/\[\s*([\w-]+)/g)].map((m) => m[1]);
          if (!names.some((n) => [...srcSet].some((e) => e.hasAttribute(n)))) continue;
        }
        if (turns || !k) { mine = found(turns ? join(inside, 0) : test); want = new Set(mine.map((h) => toCopy.get(h))); }
        if (!mine.length) { if (turns) continue; break; }
        const inCopy = safeAll(box, join(inside, k));
        if (!inCopy) continue;
        const reach = inCopy.filter((e) => pairs.has(e));
        if (reach.length === want.size && reach.every((e) => want.has(e))) { chosen = join(p, k); break; }
      }
      if (!mine.length) continue;
      notes.rules++;
      first ||= { el: mine[0], piece: /::?(before|after|marker|placeholder|first-line|first-letter)\b/.exec(sel)?.[0].replace(/^:?/, ':') ?? null };
      if (!chosen && want.size === 1 && want.has(copyRoot)) {
        const tail = p.compounds[p.compounds.length - 1];
        chosen = `:scope${nowOf(tail)}`;
      }
      if (!chosen) { notes.lost++; continue; }
      if (PLACE.test(chosen)) {
        if (want.has(copyRoot)) {
          const tail = p.compounds[p.compounds.length - 1];
          if (want.size === 1) chosen = `:scope${nowOf(tail)}`;
          else { const own = pad(`:scope${nowOf(tail)}`, specificity(sel), specificity(':scope')); (turned ? onRoot : kept).push(own); }
        }
        if ([...want].some((e) => e.parentElement === copyRoot)) chosen = chosen.replace(/:first-child/g, `:nth-child(1 of ${THINGS})`).replace(/:only-child/g, `:nth-child(1 of ${THINGS}):last-child`).replace(/:nth-child\(((?:(?! of )[^()])*)\)/g, `:nth-child($1 of ${THINGS})`);
      }
      const padded = pad(chosen, specificity(sel), specificity(chosen));
      const text = chosen.startsWith(':scope') ? padded : scoped(padded);
      const plain = !/::?(?:before|after|marker|placeholder|selection|first-|backdrop|file-)/.test(sel) && test === sel && !turns;
      if (want.has(copyRoot)) {
        if (plain && !conds.length) {
          const says = (name) => { const v = rule.style.getPropertyValue(name); return v && !UNSAID.test(v); };
          const mine = specificity(sel);
          if (mine[0] || mine[1]) for (const name of INHERITED) {
            if (!UNSAID.test(rule.style.getPropertyValue(name)) || !around(name)) continue;
            const { value, at } = around(name);
            if (value) noteDecls(`${name}: ${value};`);
            handed.push(`${pad(':scope', mine, specificity(':scope'))} { ${name}: ${value ?? cameTo(at, name)} }`);
          }
          for (const name of rule.style) if (says(name)) setOnRoot.add(name);
          if (says('font')) for (const name of FONTS) setOnRoot.add(name);
          const w = rule.style.getPropertyValue('width');
          if (w) ownWidths.push(w);
        }
        const size = plain && conds.every((c) => !c.startsWith('@media') || view.matchMedia(c.slice(7)).matches) ? sizeIn(rule.style) : null;
        if (size !== null) ownSize = size;
      }
      (turned && want.has(copyRoot) ? onRoot : kept).push(text);
      if (turned && want.has(copyRoot) && want.size > 1) kept.push(text);
    }
    if (!kept.length && !onRoot.length) continue;
    decls = whole(rule.style, decls, first, view);
    notes.kept++;
    noteDecls(decls);
    const wrap = (sel, under) => { let text = `${sel.join(', ')} { ${decls} }`; for (let i = under.length - 1; i >= 0; i--) text = `${under[i]} { ${text} }`; return text; };
    if (onRoot.length) out.push(wrap(onRoot, conds));
    if (kept.length) {
      out.push(wrap(kept, conditions));
      out.push(...handed);
      if (turned) asked = true;
      if (outside) { asked = true; for (const c of conds) { const m = /^@container\s+([a-zA-Z_][\w-]*)\s+\(/.exec(c); if (m && !/^(?:not|style|scroll-state)$/.test(m[1])) rooms.add(m[1]); } }
    }
  }

  const inherited = [];
  if (near?.parentElement) {
    let shorthand = null;
    const longhands = [];
    for (const prop of INHERITED) {
      if (setOnRoot.has(prop) || srcRoot?.style?.getPropertyValue(prop)) continue;
      if (srcRoot && !prop.startsWith('--') && view.getComputedStyle(srcRoot).getPropertyValue(prop) !== view.getComputedStyle(srcRoot.parentElement).getPropertyValue(prop)) continue;
      const said = around(prop);
      if (said?.font) shorthand = shorthand || said.font;
      if (said?.value) longhands.push(`${prop}: ${said.value}`);
    }
    if (shorthand && [...FONT].some((p) => setOnRoot.has(p))) {
      const probe = doc.createElement('span');
      probe.style.font = settle(shorthand, near.parentElement, view);
      for (const p of FONT) { const v = probe.style.getPropertyValue(p); if (v && !setOnRoot.has(p) && !longhands.some((l) => l.startsWith(`${p}:`))) inherited.push(`${p}: ${v}`); }
    } else if (shorthand) { inherited.push(`font: ${shorthand}`); noteDecls(`font: ${shorthand};`); }
    for (const d of longhands) { inherited.push(d); noteDecls(`${d};`); }
  }
  if (inherited.length) out.unshift(`:scope { ${inherited.join('; ')} }`);
  if (srcRoot) {
    const cs = view.getComputedStyle(srcRoot), placed = [];
    if (ownSize && /em\b|%/.test(ownSize.replace(/rem\b/g, ''))) placed.push(`font-size: ${cs.fontSize}`);
    const held = srcRoot.parentElement && view.getComputedStyle(srcRoot.parentElement).display;
    if (/flex|grid/.test(held) && cs.display === 'block' && /^(?:a|abbr|b|cite|code|em|i|kbd|label|mark|output|q|s|small|span|strong|sub|sup|time|u)$/.test(srcRoot.localName)) placed.push('display: block');
    if (cs.display !== 'inline' && cs.display !== 'contents') {
      const px = (v) => Math.abs(parseFloat(v) || 0);
      if (cs.float !== 'none') placed.push('float: none', 'clear: none');
      const share = /^([\d.]+)%$/.exec(cs.maxWidth), holds = srcRoot.parentElement && view.getComputedStyle(srcRoot.parentElement);
      if (share && holds) placed.push(`max-width: ${Math.round((srcRoot.parentElement.clientWidth - parseFloat(holds.paddingLeft) - parseFloat(holds.paddingRight)) * share[1] / 100)}px`);
      if (px(cs.marginLeft) > 0.5 || px(cs.marginRight) > 0.5) placed.push('margin-inline: 0');
      if (/^(?:absolute|fixed|sticky)$/.test(cs.position)) placed.push('position: relative', 'inset: auto', ...(cs.translate && cs.translate !== 'none' ? ['translate: none'] : []), ...(/^matrix\(1, 0, 0, 1, /.test(cs.transform) ? ['transform: none'] : []));
      if (cs.gridColumnStart !== 'auto' || cs.gridRowStart !== 'auto') placed.push('grid-area: auto');
      if (cs.float !== 'none' || ownWidths.some((w) => /^(?!100%)[\d.]+%$/.test(w.trim()) || /calc\(.*%/.test(w))) placed.push('width: auto');
      if (/flex|grid/.test(held) && !srcRoot.children.length && !srcRoot.textContent.trim() && !/^(?:img|video|audio|canvas|iframe|input|textarea|select|hr|progress|meter)$/.test(srcRoot.localName)) { const b = srcRoot.getBoundingClientRect(); placed.push(`min-width: ${Math.round(b.width)}px`, `min-height: ${Math.round(b.height)}px`); }
    }
    for (const [axis, from, gap, pad] of [['Columns', 'left', 'columnGap', 'paddingLeft'], ['Rows', 'top', 'rowGap', 'paddingTop']]) {
      if (!/^subgrid/.test(cs[`gridTemplate${axis}`]) || !srcRoot.parentElement) continue;
      let grid = srcRoot.parentElement; while (grid.parentElement && /^subgrid/.test(view.getComputedStyle(grid)[`gridTemplate${axis}`])) grid = grid.parentElement;
      const over = view.getComputedStyle(grid), box = srcRoot.getBoundingClientRect(), end = from === 'left' ? 'right' : 'bottom';
      let at = grid.getBoundingClientRect()[from] + (parseFloat(over[`border${from === 'left' ? 'Left' : 'Top'}Width`]) || 0) + (parseFloat(over[pad]) || 0);
      const tracks = [];
      for (const n of over[`gridTemplate${axis}`].split(' ').map(parseFloat)) {
        if (!(n >= 0)) continue;
        if (at + n / 2 > box[from] && at + n / 2 < box[end]) tracks.push(n);
        at += n + (parseFloat(over[gap]) || 0);
      }
      if (!tracks.length) continue;
      const most = Math.max(...tracks);
      if (axis === 'Columns') placed.push(`grid-template-columns: ${tracks.map((n) => (n >= most * 0.5 ? `minmax(0, ${+(n / most).toFixed(2)}fr)` : 'max-content')).join(' ')}`);
      else placed.push(`grid-template-rows: ${tracks.map((n) => `minmax(${Math.round(n)}px, auto)`).join(' ')}`);
      if (cs[gap] === 'normal' && parseFloat(over[gap])) placed.push(`${gap === 'rowGap' ? 'row-gap' : 'column-gap'}: ${over[gap]}`);
    }
    if (asked && roomy) placed.push(`container: ${[...rooms].join(' ')} / inline-size`, `min-width: min(100%, ${Math.min(320, Math.round(srcRoot.getBoundingClientRect().width)) || 160}px)`);
    if (placed.length) out.push(`:scope:not(#marble-none) { ${placed.map((d) => `${d} !important`).join('; ')} }`);
  }

  if (parent) parent.insertBefore(copyRoot, next); else box.removeChild(copyRoot);
  if (!out.length) return { css: '', notes };

  const rootStyle = doc.defaultView.getComputedStyle(near || doc.documentElement);
  const fallbacks = new Map();
  for (const v of vars) { const val = rootStyle.getPropertyValue(v).trim(); if (val) fallbacks.set(v, val); }
  let body = out.join('\n');
  body = carryTokens(body, fallbacks);
  const tops = [];
  for (const r of globals) {
    if (r.type === 7 && animations.has(r.name)) tops.push(r.cssText);
    if (r.type === 5) { const fam = (r.style.getPropertyValue('font-family') || '').replace(/^["']|["']$/g, ''); if (fonts.has(fam)) tops.push(r.cssText); }
  }
  return { css: `${tops.join('\n')}${tops.length ? '\n' : ''}@scope {\n${body}\n}`, notes };
}

return { widthOnly, lookOf };
})();

const __m_tools = (() => {

const { readModel } = __m_core;
const { copyOut, pasteIn, checkPart, PAGE_ONLY_ATTRS } = __m_parts;
const { lookOf } = __m_look;
const HOLDS_NOTHING = /^(?:img|input|select|textarea|hr|video|audio|canvas|progress|meter)$/;
const BARE = /(data-marble-[a-z][a-z-]*)=""/g;
const RUNTIME_MARK = 'records@2';
const runtimeIn = (text) => String(text || '').slice(0, 200).match(/^\s*\/\/ Marble records runtime (\d+)/)?.[1] ?? null;
const RUNTIME_SCRIPT = 'script[data-marble-runtime], script[data-marble-records-runtime]';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^\w*])\*([^*\s][^*]*)\*(?!\w)/g, '$1<em>$2</em>').replace(/\[([^\]]+)\]\((https?:\/\/[^\s)"]+)\)/g, '<a href="$2">$1</a>');
function proseHTML(text) {
  const out = [];
  for (const b of String(text).split(/\n\s*\n/)) {
    const lines = b.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
    if (!lines.length) continue;
    const h = lines[0].match(/^#{1,4}\s+(.*)$/);
    if (h) { out.push(`<h3>${inline(h[1])}</h3>`); lines.shift(); if (!lines.length) continue; }
    const mark = lines.every((l) => /^\s*[-*]\s+/.test(l)) ? 'ul' : lines.every((l) => /^\s*\d+[.)]\s+/.test(l)) ? 'ol' : null;
    if (mark) out.push(`<${mark}>${lines.map((l) => `<li>${inline(l.replace(/^\s*([-*]|\d+[.)])\s+/, ''))}</li>`).join('')}</${mark}>`);
    else out.push(`<p>${inline(lines.join(' '))}</p>`);
  }
  return out.join('\n');
}
const VOID_TAG = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
function elementEnd(src, at) {
  const re = /<\!--[\s\S]*?-->|<(script|style|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/?([a-z][\w-]*)(?:"[^"]*"|'[^']*'|[^"'>])*>/gi;
  re.lastIndex = at;
  let depth = 0, m;
  while ((m = re.exec(src))) {
    if (!m[2] || VOID_TAG.test(m[2]) || /\/>$/.test(m[0])) { if (!depth && m[1]) return re.lastIndex; continue; }
    depth += m[0][1] === '/' ? -1 : 1;
    if (depth <= 0) return re.lastIndex;
  }
  return -1;
}
function splitReply(text) {
  const src = String(text).replace(/^```(?:marble|html)\s*\n([\s\S]*?)\n```\s*$/gm, (all, body) => (isPartMarkup(body) ? `\n\n${body}\n\n` : all));
  const blocks = [];
  const words = (s) => { if (s.trim()) blocks.push({ words: s.trim() }); };
  const open = /^[ \t]*<[a-z][\w-]*\b(?:"[^"]*"|'[^']*'|[^"'>])*\sdata-marble-part=/gim;
  let from = 0, m;
  while ((m = open.exec(src))) {
    const start = m.index + m[0].indexOf('<');
    const end = elementEnd(src, start);
    if (end < 0) { blocks.push({ words: src.slice(from).trim(), broken: true }); return blocks; }
    words(src.slice(from, start));
    blocks.push({ part: src.slice(start, end) });
    from = end;
    open.lastIndex = end;
  }
  words(src.slice(from));
  return blocks;
}
function replyHTML(text, { from = 'agent', at = null } = {}) {
  const blocks = splitReply(text);
  const now = at || (() => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; })();
  return `<article data-marble-part="reply { from: string; at: datetime }" data-from="${esc(from).replace(/"/g, '&quot;')}" data-at="${now}">\n${blocks.map((b) => b.part || proseHTML(b.words)).join('\n')}\n</article>`;
}
const isPartMarkup = (s) => /^\s*<[a-z][\w-]*\b[^>]*\sdata-marble-part[\s=>]/i.test(s || '');

const OWN = 'marble:own-copies';
const POLICY = 'marble:paste-own';
function hash(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36) + str.length.toString(36);
}

function partsTools(win = window, opts = {}) {
  const doc = win.document;
  const host = opts.host || (() => win.marble || null);
  const store = () => { try { return win.localStorage; } catch { return null; } };
  const me = () => doc.body?.getAttribute('data-marble-me') || host()?.who || host()?.together?.who || null;

  function rememberCopy(html) {
    const ls = store(); if (!ls) return;
    let list = []; try { list = JSON.parse(ls.getItem(OWN) || '[]'); } catch { /* */ }
    const week = Date.now() - 7 * 864e5;
    list = list.filter((x) => x.at > week).slice(-299);
    list.push({ h: hash(String(html).trim()), at: Date.now() });
    try { ls.setItem(OWN, JSON.stringify(list)); } catch { /* full: forget */ }
  }
  function isOwnCopy(html) {
    const ls = store(); if (!ls) return false;
    try { const h = hash(String(html).trim()); return JSON.parse(ls.getItem(OWN) || '[]').some((x) => x.h === h); } catch { return false; }
  }
  function ownPolicy(set) {
    if (set === 'trust' || set === 'check') { try { store()?.setItem(POLICY, set); } catch { /* */ } }
    return host()?.settings?.paste?.own || store()?.getItem(POLICY) || 'trust';
  }

  function copy(el, o = {}) {
    const m = readModel(doc, { me: me() });
    const out = copyOut(m, el, { from: o.from ?? (host()?.app || doc.title || null), pageOnly: [...PAGE_ONLY_ATTRS, ...(o.pageOnly || [])], history: o.history, name: o.name, link: o.link, doc });
    whereFilesAre(out.root);
    if (o.look !== false) {
      if (HOLDS_NOTHING.test(out.root.localName)) {
        const box = doc.createElement('span');
        const was = out.root, flows = win.getComputedStyle(out.sources.get(was) || was).display === 'inline';
        box.setAttribute('data-marble-part', was.getAttribute('data-marble-part') || was.localName);
        was.removeAttribute('data-marble-part');
        box.style.cssText = flows ? 'display: inline-block; max-width: 100%' : 'display: block';
        was.replaceWith(box);
        box.appendChild(was);
        out.root = box;
      }
      const noRows = out.showRows?.();
      if (out.together) out.together = out.together.filter((x) => !x.hidden);
      for (const piece of out.together || [out.root]) {
        const { css, notes } = lookOf(out.sources, piece, doc);
        out.look = notes;
        if (!css) continue;
        const st = doc.createElement('style');
        st.setAttribute('data-marble-look', '');
        st.textContent = css.replace(/url\((['"]?)([^'")]+)\1\)/g, (m, q, u) => `url(${q}${fromRoot(u)}${q})`);
        piece.insertBefore(st, piece.firstChild);
      }
      noRows?.();
      if (out.together?.length > 1) sideBySide(out);
      for (const piece of out.together || [out.root]) {
        const inner = !out.sources.has(piece) && [...piece.children].find((c) => out.sources.has(c)), was = inner && out.sources.get(inner);
        if (was?.parentElement && /flex|grid/.test(win.getComputedStyle(was.parentElement).display) && !/^(?:inline|contents|table)/.test(win.getComputedStyle(was).display) && !piece.style.display) piece.style.display = 'flex';
      }
      out.html = out.root.outerHTML.replace(BARE, '$1');
    }
    rememberCopy(out.html);
    return out;
  }

  const fromRoot = (u) => { if (!u || /^(?:[a-z][\w+.-]*:|\/|#)/i.test(u.trim())) return u; try { const x = new URL(u, doc.baseURI); return /^https?:$/.test(x.protocol) && x.origin === win.location.origin ? x.pathname + x.search + x.hash : x.href; } catch { return u; } };
  function whereFilesAre(root) {
    for (const n of [root, ...root.querySelectorAll('[src], [href], [poster]')]) for (const a of ['src', 'href', 'poster']) if (n.hasAttribute(a) && n.localName !== 'use') { const is = fromRoot(n.getAttribute(a)); if (is !== n.getAttribute(a)) n.setAttribute(a, is); }
    for (const n of root.querySelectorAll('[style*="url("]')) n.setAttribute('style', n.getAttribute('style').replace(/url\((['"]?)([^'")]+)\1\)/g, (m, q, u) => `url(${q}${fromRoot(u)}${q})`));
    for (const n of [root, ...root.querySelectorAll('[data-marble-part*=" from \'"]')]) if (n.hasAttribute('data-marble-part')) n.setAttribute('data-marble-part', n.getAttribute('data-marble-part').replace(/(, from ')([^']+)(')/g, (m, a, u, b) => `${a}${fromRoot(u)}${b}`));
  }
  function sideBySide(out) {
    out.root.style.cssText = 'display: flex; flex-flow: row wrap; gap: 14px 18px; align-items: flex-start';
    for (const n of out.together) {
      const src = out.sources.get(n) || out.sources.get([...n.querySelectorAll('*')].find((c) => out.sources.has(c)));
      if (!src) continue;
      const w = Math.ceil(src.getBoundingClientRect().width), cs = win.getComputedStyle(src);
      const small = /^(?:button|input|select|output|a|span)$/.test(src.localName) && w < 260 && src.type !== 'range';
      n.style.flex = small ? '0 1 auto' : `1 1 ${Math.min(w, 460)}px`;
      n.style.minWidth = '0';
      n.style.maxWidth = '100%';
      if (cs.display === 'none') n.style.removeProperty('flex');
    }
  }

  const carriesRuntime = () => !!doc.querySelector(RUNTIME_SCRIPT) || [...doc.scripts].some((s) => /^\s*\/\/ Marble records runtime/.test(String(s.textContent).slice(0, 120)));

  function oldRuntime() {
    const s = [...doc.querySelectorAll('script')].find((x) => runtimeIn(x.textContent));
    return s && +runtimeIn(s.textContent) < 2 && s.getAttribute('data-marble-id') ? s : null;
  }

  async function runtimeSource(r) {
    const want = r ?? opts.runtime ?? '/runtime/marble-records.js';
    const src = /^\s*\/\/ Marble records runtime/.test(want) ? want : await win.fetch(want).then((res) => (res.ok ? res.text() : null)).catch(() => null);
    return src && /^\s*\/\/ Marble records runtime/.test(src) ? src : null;
  }
  function startRuntime(src) {
    if (win.marbleRecords) return;
    const s = doc.createElement('script');
    s.setAttribute('data-marble-transient', '');
    s.textContent = src;
    doc.body.appendChild(s);
  }

  async function paste(html, at = {}) {
    const H = host();
    if (!H?.op) throw new Error('a paste needs a Marble page (window.marble)');
    const idOf = (e) => {
      let id = H.id(e);
      if (!id) { (H.address || H.ensureIds)?.call(H, [e]); id = H.id(e); }
      if (!id) throw new Error('an element could not be given an id');
      return id;
    };
    const m = readModel(doc, { me: me() });
    const parent = at.parent || doc.body;
    const trust = at.trust || (isOwnCopy(html) && ownPolicy() === 'trust' ? 'trust' : 'check');
    const p = pasteIn(m, html, { parent, before: at.before || null }, { newId: () => H.newId(), idOf, trust, origin: win.location?.host || null });
    if (p.refused) return p;
    p.trust = trust;
    let source = null;
    if (p.needsRuntime && at.runtime !== false && !carriesRuntime()) {
      source = await runtimeSource(at.runtime);
      if (source) {
        const id = H.newId();
        p.ops.push({ type: 'insert', parentId: idOf(doc.body), beforeId: null, html: `<script data-marble-runtime="${RUNTIME_MARK}" data-marble-id="${id}">${source}<\/script>` });
        p.undo.unshift({ type: 'remove', id });
        p.runtimeAdded = true;
      }
    }
    const old = p.needsRuntime && at.runtime !== false && p.ops.some((o) => /data-marble-part="[^"]*\{/.test(o.html || '')) ? oldRuntime() : null;
    if (old) {
      const next = await runtimeSource(at.runtime);
      if (next && +runtimeIn(next) >= 2) {
        const id = old.getAttribute('data-marble-id');
        p.ops.push({ type: 'setInner', id, html: next });
        p.undo.unshift({ type: 'setInner', id, html: old.textContent });
        p.reload = true; // the page still runs the first one until it opens again
      }
    }
    for (const op of p.ops) H.apply(op);
    for (const op of p.ops) H.op(op, { immediate: true });
    H.record?.({ redo: p.ops, undo: p.undo });
    if (source) startRuntime(source);
    win.marbleRecords?.refresh?.();
    return p;
  }

  function reply(text, at = {}) {
    return paste(replyHTML(text, { from: at.from || 'agent' }), { ...at, trust: at.trust || 'check' });
  }

  function prepare(html, at = {}) {
    const H = host();
    let n = 0;
    const newId = () => H?.newId?.() || `p${Date.now().toString(36)}${(n++).toString(36)}`;
    const trust = at.trust || (isOwnCopy(html) && ownPolicy() === 'trust' ? 'trust' : 'check');
    const m = readModel(doc, { me: me() });
    const p = pasteIn(m, html, { parent: doc.body }, { newId, idOf: (e) => e.getAttribute('data-marble-id') || 'page', trust, origin: win.location?.host || null });
    if (p.refused) return p;
    const t = doc.createElement('template');
    t.innerHTML = p.ops[0].html;
    return { el: t.content.firstElementChild, html: p.ops[0].html, safety: p.safety, kinds: p.kinds, needsRuntime: p.needsRuntime, part: p.part, trust, refused: false };
  }
  async function ensureRuntime(at = {}) {
    if (at.runtime === false) return false;
    const old = doc.querySelector('[data-marble-part*="{"]') ? oldRuntime() : null;
    if (old && host()?.op) {
      const next = await runtimeSource(at.runtime);
      if (!next || +runtimeIn(next) < 2) return false;
      const id = old.getAttribute('data-marble-id');
      const op = { type: 'setInner', id, html: next };
      const undo = { type: 'setInner', id, html: old.textContent };
      host().apply(op);
      host().op(op, { immediate: true });
      host().record?.({ redo: [op], undo: [undo] });
      return 'reload';
    }
    if (carriesRuntime()) return false;
    const H = host();
    if (!H?.op) return false;
    const holds = doc.querySelector('[data-marble-part], [data-marble-records], [data-marble-kind]');
    if (!holds) return false;
    const source = await runtimeSource(at.runtime);
    if (!source) return false;
    const id = H.newId();
    const bodyId = H.id(doc.body) || ((H.address || H.ensureIds)?.call(H, [doc.body]), H.id(doc.body));
    const op = { type: 'insert', parentId: bodyId, beforeId: null, html: `<script data-marble-runtime="${RUNTIME_MARK}" data-marble-id="${id}">${source}<\/script>` };
    H.apply(op);
    H.op(op, { immediate: true });
    H.record?.({ redo: [op], undo: [{ type: 'remove', id }] });
    startRuntime(source);
    return true;
  }

  function inspect(html) {
    const t = doc.createElement('template');
    t.innerHTML = String(html).trim();
    const r = t.content.firstElementChild;
    return r ? checkPart(r, { policy: 'report', origin: win.location?.host || null }) : null;
  }

  return { copy, paste, reply, prepare, ensureRuntime, inspect, isOwnCopy, rememberCopy, ownPolicy, carriesRuntime, isPartMarkup };
}

return { splitReply, replyHTML, partsTools, RUNTIME_MARK, runtimeIn, RUNTIME_SCRIPT, isPartMarkup };
})();
window.marbleParts = __m_tools.partsTools(window);
})();
