// What the sixth round of everyday apps asked for: words that fall back, counts over
// days, adding one for each of a list, an item that removes itself, and a clock that
// does its act whatever else the page works out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from '../lib/records/dom-lite.js';
import { readModel, plan, allRecords, calc, withOps, due, formatWorked } from '../lib/records/core.js';
import { parseDecl, formatDecl } from '../lib/records/decl.js';
import { inFull, check } from '../lib/records/node.js';

const page = (body) => `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">T</title></head><body data-marble-id="b">${body}</body></html>`;
const ids = (h) => { let i = 0; return h.replace(/<([a-z]\w*)(?![^>]*data-marble-id)(?=[^>]*>)/gi, (m) => `${m} data-marble-id="x${i++}"`); };
const full = (body) => ids(inFull(page(body)));
const read = (html, me) => readModel(parseHTML(html), { me });
const rec = (m, id) => allRecords(m).find((r) => r.id === id);
const worth = (m, id, e) => { const v = calc(m, e, rec(m, id)); return v && typeof v === 'object' && 'iso' in v ? v.iso : v; };
const act = (m, id, name, ctx = {}) => plan(m, { do: 'act', record: rec(m, id), act: name }, { newId: ((i) => () => `new${i++}`)(0), ...ctx });
const after = (m, p) => { assert.ok(!p.refused, p.says); return readModel(withOps(m.root, p.ops), { me: m.me }); };
const at = (when, fn) => { const was = globalThis.__dpNow; globalThis.__dpNow = when; try { return fn(); } finally { if (was === undefined) delete globalThis.__dpNow; else globalThis.__dpNow = was; } };
const said = (html) => check(html).errors.map((e) => e.msg);

const SHOP = (decl, attrs = '') => full(`<main data-marble-id="m" data-marble-part="t { jobs: list of job; people: list of person; tags: any of red | blue; note: string; got: number; lost: number; from: date; ${decl} }" data-from="2027-01-04" data-got="48" ${attrs}>
<ul data-marble-field="people"><li data-marble-id="zo" data-marble-key="zo" data-marble-part="person">Zo</li><li data-marble-id="al" data-marble-key="al" data-marble-part="person" data-away>Al</li><li data-marble-id="bo" data-marble-key="bo" data-marble-part="person">Bo</li><template><li data-marble-part="person { name: words; away: yes/no }"><b data-marble-field="name"></b></li></template></ul>
<ul data-marble-field="jobs"><li data-marble-id="j1" data-marble-part="job" data-n="2" data-on="2027-01-04">Wash</li><li data-marble-id="j2" data-marble-part="job" data-n="5" data-on="2027-01-04">Dry</li><li data-marble-id="j3" data-marble-part="job" data-n="3" data-on="2027-01-06">Fold</li><template><li data-marble-part="job { what: words; n: number; on: date; who: ref person; do drop: remove; do done: n = 0, remove }"><b data-marble-field="what"></b></li></template></ul></main>`);

test('a or b or words is the first of them there is, and or 0 is a number', () => {
  const m = read(SHOP(''));
  assert.equal(worth(m, 'm', "note or 'none yet'"), 'none yet');
  assert.equal(worth(m, 'm', "note or join(people.name) or 'nobody'"), 'Zo, Al and Bo');
  assert.equal(worth(m, 'm', 'got - lost'), null, 'how far it is from what is not there, nobody knows');
  assert.equal(worth(m, 'm', 'got - (lost or 0)'), 48); assert.equal(worth(m, 'm', '(got or 0) + 1'), 49);
  assert.equal(worth(m, 'm', 'lost - got'), null);
  assert.equal(worth(m, 'm', 'got > 40 or lost > 2'), true, 'between tests it is still a test');
});

test('what falls back to words is still written the way its value is', () => {
  const shown = (decl, attrs) => { const m = read(full(`<main data-marble-id="m" data-marble-part="t { ${decl} }" ${attrs}></main>`)), r = rec(m, 'm'), f = r.coll.schema.fields.get('v'); return formatWorked(calc(m, f.ast, r), f, m); };
  for (const [decl, attrs, want] of [
    ["got: duration; lost: duration; v: calc(got + (lost or 0))", 'data-got="5:00"', '5:00'],
    ["got: money; v: calc(got or 'nothing yet')", 'data-got="12.5"', '$12.50'], ["got: money; v: calc(got or 'nothing yet')", '', 'nothing yet'],
    ["due: date; v: calc(due or 'No date')", 'data-due="2027-01-04"', 'Jan 4'], ["due: date; v: calc(due or 'No date')", '', 'No date'],
    ["a: string; b: string; v: calc(a or b or 'Neither')", 'data-b="Bea"', 'Bea'],
  ]) assert.equal(shown(decl, attrs), want, decl + attrs);
});

test('count(each day in a to b where …) counts days, and count(each x in list) counts different ones', () => {
  const m = read(SHOP(''));
  assert.equal(worth(m, 'm', 'count(each day in from to from + 6 where count(jobs where on = parent.day) > 0)'), 2);
  assert.equal(worth(m, 'm', 'count(each day in from to from + 6)'), 7);
  assert.equal(worth(m, 'm', 'count(each k in 0 to 10 step 5)'), 3);
  assert.equal(worth(m, 'm', 'count(each on in jobs)'), 2);
  assert.deepEqual(said(SHOP('met: calc(count(each day in from to from + 6 where count(jobs where on = parent.day) > 0))')), []);
  assert.ok(said(SHOP('met: calc(count(each day in from to form + 6))')).length, 'a name that is nowhere is told of');
});

test('first and last say what they go by', () => {
  const m = read(SHOP('big: ref job, calc(first(jobs by n down)); small: ref job, calc(last(jobs where n > 2 by n down))'));
  const name = (n) => { const r = rec(m, 'm'), f = r.coll.schema.fields.get(n), v = calc(m, f.ast, r); return v?.words ?? v?.__rec?.id ?? v; };
  assert.match(String(JSON.stringify(name('big'))), /j2/); assert.match(String(JSON.stringify(name('small'))), /j3/);
});

test('an act adds one for each of a list', () => {
  const html = SHOP("do deal once: add jobs what='Sweep' who=key on=from for each people where not away"), m = read(html);
  assert.deepEqual(said(html), []);
  const then = after(m, act(m, 'm', 'deal')), made = allRecords(then).filter((r) => r.values.what === 'Sweep');
  assert.deepEqual(made.map((r) => r.values.who), ['zo', 'bo']);
  assert.deepEqual(made.map((r) => r.values.on), ['2027-01-04', '2027-01-04']);
});

test('an item can remove itself, alone or at the end of what it does', () => {
  const m = read(SHOP(''));
  for (const name of ['drop', 'done']) assert.deepEqual(allRecords(after(m, act(m, 'j2', name))).filter((r) => r.coll.kind === 'job' || r.kind === 'job').map((r) => r.id), ['j1', 'j3']);
});

test('what an act says is written back as it was read', () => {
  for (const d of ['do deal: add jobs who=key for each people where not away', 'do drop: remove', "goal: number 'Minutes a day', 5 to 180"]) {
    const one = formatDecl(parseDecl(`t { ${d} }`));
    assert.equal(formatDecl(parseDecl(one)), one); assert.match(one, /for each people where not away|drop: remove|Minutes a day/);
  }
});

test('a clock passes the turn though the page also works out who is ahead', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="game { players: list of player; turns: number; left: duration, runs down while on; on: yes/no; ranked: players by total down; best: ref player, calc(first(ranked)); on on and left = 0: pass; do pass: turns = turns + 1, left = 0:30 }" data-turns="4" data-left="0:20" data-on data-left-since="2027-01-01T10:00:00">
<ul data-marble-field="players"><li data-marble-id="a" data-marble-part="player" data-n="3">Ann</li><li data-marble-id="c" data-marble-part="player" data-n="9">Cy</li><template><li data-marble-part="player { name: words; n: number; total: number, calc(n * 2) }"><b data-marble-field="name"></b></li></template></ul></main>`);
  at('2027-01-01T10:00:19', () => assert.deepEqual(due(read(html)).ops, []));
  at('2027-01-01T10:00:25', () => { const d = due(read(html)).ops; assert.ok(d.some((o) => o.name === 'data-turns' && o.value === '5')); assert.ok(d.some((o) => o.name === 'data-left-since' && o.value === '2027-01-01T10:00:20'), 'from when it got there'); });
});

test('a list of one kind may be locked and still be set by what an act does to each of them', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="trip { bags: list of bag; do board: bags.in = yes where not late }"><ul data-marble-field="bags"><li data-marble-id="a" data-marble-part="bag">Red</li><li data-marble-id="c" data-marble-part="bag" data-late>Blue</li><template><li data-marble-part="bag { name: words; late: yes/no; in: yes/no, locked }"><b data-marble-field="name"></b></li></template></ul></main>`), m = read(html);
  assert.deepEqual(said(html), []);
  const then = after(m, act(m, 'm', 'board'));
  assert.ok(rec(then, 'a').values.in !== undefined && rec(then, 'a').values.in !== null); assert.ok(rec(then, 'c').values.in == null);
  assert.ok(plan(m, { do: 'set', record: rec(m, 'a'), field: 'in', value: true }, {}).refused);
});

test('mine is nobody\'s when the one asking is not in the list', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="t { loads: list of load; people: list of person; mine: loads where who = me }"><ul data-marble-field="people"><li data-marble-id="zo" data-marble-key="zo" data-marble-part="person">Zo</li><template><li data-marble-part="person { name: words }"><b data-marble-field="name"></b></li></template></ul><ul data-marble-field="loads"><li data-marble-id="l1" data-marble-part="load" data-who="zo">A</li><li data-marble-id="l2" data-marble-part="load">B</li><template><li data-marble-part="load { what: words; who: ref person }"><b data-marble-field="what"></b></li></template></ul></main>`);
  assert.equal(worth(read(html, 'Nobody Here'), 'm', 'count(mine)'), 0);
  assert.equal(worth(read(html), 'm', 'count(mine)'), 0);
  assert.equal(worth(read(html, 'Zo'), 'm', 'count(mine)'), 1);
});

test('a value shown with other words when it is empty', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="t { counter: string; held: number }"><p data-marble-id="p" data-marble-field="counter or 'nobody yet'"></p></main>`);
  assert.deepEqual(said(html), []);
});

test('no two bookings of one court overlap, said as a count', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="club { games: list of game; courts: list of court }"><div data-marble-field="courts"><i data-marble-id="c1" data-marble-key="one" data-marble-part="court">One</i><i data-marble-id="c2" data-marble-key="two" data-marble-part="court">Two</i><template><i data-marble-part="court { name: words }"><b data-marble-field="name"></b></i></template></div>
<div data-marble-field="games"><p data-marble-id="a" data-marble-part="game" data-court="one" data-start="09:00">Ann</p><p data-marble-id="c" data-marble-part="game" data-court="one" data-start="11:00">Cy</p><p data-marble-id="d" data-marble-part="game" data-court="two" data-start="09:30">Di</p><template><p data-marble-part="game { who: words; court: ref court; start: time; ends: time, calc(start + 60); must: count(others where court = parent.court and start < parent.ends and ends > parent.start) = 0 'That court is taken then' }"><b data-marble-field="who"></b></p></template></div></main>`);
  assert.deepEqual(said(html), []);
  const m = read(html), set = (id, field, value) => plan(m, { do: 'set', record: rec(m, id), field, value }, {});
  assert.match(set('c', 'start', '09:30').says || '', /taken then/); assert.match(set('d', 'court', 'one').says || '', /taken then/);
  assert.ok(!set('c', 'start', '10:00').refused); assert.ok(!set('d', 'start', '09:00').refused);
});

test('what the guide says about counts, options that are numbers and lists that empty', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="leg { start: 301 | 501 | 701; turns: list of turn; loads: list of load; rest: calc(start - sum(turns.n)); next: ref load, calc(first(loads by due)); mine: date, calc(last(turns where who = zo by at).at); wanted: calc(first(loads where kind = dry).what); days: calc(count(each day in from to to-day where count(turns where at = parent.day) > 0)); from: date; to-day: date; do over: remove turns; ranked: turns by n down; best: calc(first(ranked).n); late: calc(last(turns by at).n) }" data-start="501" data-from="2027-01-01" data-to-day="2027-01-05">
<div data-marble-field="turns"><p data-marble-id="a" data-marble-part="turn" data-who="zo" data-n="60" data-at="2027-01-03"></p><p data-marble-id="c" data-marble-part="turn" data-who="zo" data-n="41" data-at="2027-01-02"></p><template><p data-marble-part="turn { who: string; n: number; at: date }"></p></template></div>
<div data-marble-field="loads"><p data-marble-id="l1" data-marble-part="load" data-due="2027-02-02" data-kind="wet">Whites</p><p data-marble-id="l2" data-marble-part="load" data-due="2027-01-09" data-kind="dry">Towels</p><template><p data-marble-part="load { what: words; due: date; kind: wet | dry }"><b data-marble-field="what"></b></p></template></div></main>`);
  assert.deepEqual(said(html), []);
  const m = read(html), r = rec(m, 'm'), shown = (n) => { const f = r.coll.schema.fields.get(n); return formatWorked(calc(m, f.ast, r), f, m); };
  assert.deepEqual(['rest', 'next', 'mine', 'wanted', 'days', 'best', 'late'].map(shown), ['400', 'Towels', 'Jan 3', 'Towels', '2', '60', '60']);
  assert.equal(allRecords(after(m, act(m, 'm', 'over'))).filter((x) => x.coll.kind === 'turn').length, 0);
});
