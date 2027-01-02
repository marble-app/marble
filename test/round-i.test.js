// What the sixth round of everyday apps asked for: words that fall back, counts over
// days, adding one for each of a list, an item that removes itself, and a clock that
// does its act whatever else the page works out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from '../lib/records/dom-lite.js';
import { readModel, plan, allRecords, calc, withOps, due, formatWorked, inOrder, cannotPress, seenIn, shutNow } from '../lib/records/core.js';
import { parseDecl, formatDecl } from '../lib/records/decl.js';
import { copyOut } from '../lib/records/parts.js';
import { inFull, check } from '../lib/records/node.js';
import { sayAs } from '../lib/records/as.js';
import { placeOf } from '../lib/records/place.js';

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

test('count(liked-by) is how many are in it, and a shared "I liked it" is told of', () => {
  const html = (d, a = '') => full(`<main data-marble-id="m" data-marble-part="t { ${d} }" ${a}></main>`);
  const m = read(html("liked-by: tags; was: number; likes: calc(was + count(liked-by)); who: calc(join(liked-by)); days: any of mon | tue | wed; free: calc(7 - count(days))", 'data-liked-by="Ben Ada" data-was="19" data-days="mon wed"'), 'Ada');
  assert.equal(worth(m, 'm', 'likes'), 21); assert.equal(worth(m, 'm', 'who'), 'Ben and Ada'); assert.equal(worth(m, 'm', 'free'), 5); assert.equal(worth(m, 'm', "count(days)"), 2);
  const then = after(m, plan(m, { do: 'toggle', record: rec(m, 'm'), field: 'liked-by', value: 'Ada' }, {})); assert.equal(worth(then, 'm', 'likes'), 20);
  const warns = (d) => check(html(d)).warnings.map((e) => e.msg).join();
  assert.match(warns('likes: number; liked: yes/no; do like: likes = likes + 1, liked = yes when not liked'), /"liked" is one answer for everybody/);
  assert.ok(!/one answer for everybody/.test(warns('left: number; taken: yes/no; do take: left = left - 1, taken = yes when not taken')));
});

test('in a copy, places and running totals go on, and a named filter brings what it asks', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="gig { sets: list of set; talks: list of talk; loud-only: yes/no, look }"><div data-marble-field="sets">
<section data-marble-id="s1" data-marble-key="one" data-marble-part="set">One<ol><li data-marble-part="song">A</li></ol></section><section data-marble-id="s2" data-marble-key="two" data-marble-part="set">Two<ol><li data-marble-part="song" data-n="2">C</li><li data-marble-part="song" data-n="3">D</li></ol></section>
<template><section data-marble-part="set { name: words; songs: list of song; said: talks where for = parent.key and (loud or not loud-only) }"><h2 data-marble-field="name"></h2><ol data-marble-field="songs"><template><li data-marble-part="song { title: words; n: number; place: calc(count(before) + 1); so-far: calc(sum(before.n) + n); earlier: ref song, calc(last(before)) }"><b data-marble-field="title"></b><output data-marble-field="place"></output></li></template></ol><p data-marble-field="said"><template><i data-marble-field="what"></i></template></p></section></template></div>
<div data-marble-field="talks"><p data-marble-part="talk" data-for="two">Hello</p><p data-marble-part="talk" data-for="one">Bye</p><template><p data-marble-part="talk { what: words; for: ref set; loud: yes/no }"><b data-marble-field="what"></b></p></template></div></main>`);
  const m = read(html), out = copyOut(m, m.root.querySelector('[data-marble-id="s2"]'), {}).html;
  assert.match(out, /place: calc\(count\(before\) \+ 1\); so-far: calc\(sum\(before\.n\) \+ n\); earlier: ref song, calc\(last\(before\)\)/);
  assert.match(out, /loud-only: yes\/no/); assert.match(out, />Hello</); assert.ok(!/>Bye</.test(out));
});

test('a column taken off a board says what its cards are, and a list on its own is not in the column any more', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="board { people: list of person; columns: list of column; cards: list of card; who: ref person, look }" data-who="zo"><div data-marble-field="people"><i data-marble-key="zo" data-marble-part="person">Zo</i><i data-marble-key="al" data-marble-part="person">Al</i><template><i data-marble-part="person { name: words }"><b data-marble-field="name"></b></i></template></div>
<div data-marble-field="columns">${['todo', 'done'].map((k) => `<section data-marble-id="c-${k}" data-marble-key="${k}" data-marble-part="column"><h2 data-marble-field="name">${k}</h2><ul data-marble-id="l-${k}" data-marble-field="cards where stage = parent.key and (who = none or owner = who)"><li data-marble-part="card" data-stage="${k}" data-owner="zo"><b data-marble-field="title">${k} one</b></li></ul></section>`).join('')}
<template><section data-marble-part="column { name: words; held: calc(count(cards where stage = parent.key)) }"><h2 data-marble-field="name"></h2><ul data-marble-field="cards where stage = parent.key and (who = none or owner = who)"><template><li data-marble-part="card { title: words; stage: ref column; owner: ref person, removed with it }"><b data-marble-field="title"></b></li></template></ul></section></template></div></main>`);
  const m = read(html), at = (id) => m.root.querySelector(`[data-marble-id="${id}"]`);
  const column = copyOut(m, at('c-todo'), {});
  assert.match(column.html, /data-marble-part="column \{[^"]*cards: list of card/); assert.match(column.html, /who: /); assert.deepEqual(column.check.errors.map((e) => e.msg), []);
  assert.ok(!/removed with it/.test(column.html));
  const list = copyOut(m, at('l-todo'), {});
  assert.ok(!/parent\.key and/.test(list.html)); assert.match(list.html, /cards where \(who = none or owner = who\)/); assert.match(list.html, />todo one</);
});

test('what a row reads through a ref comes with it', () => {
  const m = read(full(`<main data-marble-id="m" data-marble-part="game { players: list of player; goals: list of goal }"><div data-marble-field="players"><i data-marble-key="a" data-marble-part="player" data-shirt="9">Ann</i><i data-marble-key="c" data-marble-part="player" data-shirt="4">Cy</i><template><i data-marble-part="player { name: words; shirt: number }"><b data-marble-field="name"></b></i></template></div><div data-marble-field="goals"><p data-marble-part="goal" data-by="a" data-at="3"></p><template><p data-marble-part="goal { by: ref player; at: number }"></p></template></div>
<section data-marble-id="s"><ol data-marble-field="goals"><template><li><output data-marble-field="by.shirt"></output></li></template></ol></section></main>`));
  const out = copyOut(m, m.root.querySelector('[data-marble-id="s"]'), {}).html;
  assert.match(out, /by: ref player/); assert.match(out, /data-shirt="9"/); assert.ok(!/data-shirt="4"/.test(out));
});

test('by term goes in the order the terms have in their own list, and by term.name by name', () => {
  const html = (order, by) => full(`<main data-marble-id="m" data-marble-part="t { terms: list of term${order}; courses: list of course, by ${by}; terms-in: calc(join(courses.name)) }"><div data-marble-field="terms">${[['aut', 'Autumn 2027', '2027-09-01'], ['spr', 'Spring 2027', '2027-02-01'], ['win', 'Winter 2026', '2026-11-01']].map(([k, n, on]) => `<i data-marble-key="${k}" data-marble-part="term" data-starts="${on}">${n}</i>`).join('')}<template><i data-marble-part="term { name: words; starts: date }"><b data-marble-field="name"></b></i></template></div>
<ul data-marble-field="courses">${[['a', 'spr'], ['b', 'aut'], ['c', 'win'], ['d', '']].map(([n, t]) => `<li data-marble-part="course" ${t ? `data-term="${t}"` : ''}>${n}</li>`).join('')}<template><li data-marble-part="course { name: words; term: ref term }"><b data-marble-field="name"></b></li></template></ul></main>`);
  const order = (o, by) => { const m = read(html(o, by)); return calc(m, `join(courses.name)`, rec(m, 'm')); };
  const sorted = (o, by) => { const m = read(html(o, by)), c = m.root.querySelector('ul'); return inOrder(m, allRecords(m).find((r) => r.values.name === 'a').coll, allRecords(m).filter((r) => r.el.parentElement === c), [[by.split(' ')[0], / down/.test(by)]]).map((r) => r.values.name).join(''); };
  assert.equal(sorted(', by starts', 'term'), 'cabd'); assert.equal(sorted(', by starts down', 'term'), 'bacd'); assert.equal(sorted(', by starts', 'term down'), 'bacd');
  assert.equal(sorted('', 'term'), 'bacd'); assert.equal(sorted('', 'term.name down'), 'cabd'); assert.match(order(', by starts', 'term'), /c, a, b/);
});

test('a copy counts its own, starts a count of what stayed behind at 0, and keeps the part of an act it can do', () => {
  const m = read(full(`<main data-marble-id="m" data-marble-part="t { shows: list of show; holds: list of hold; notes: list of note; columns: list of column }"><ul data-marble-field="columns"><li data-marble-id="c" data-marble-key="x" data-marble-part="column"></li><template><li data-marble-part="column { held: calc(count(holds where col = parent.key)) }"><output data-marble-field="held"></output><p data-marble-field="holds where col = parent.key"><template><i data-marble-part="hold { col: ref column; show: ref show; qty: number; paid: yes/no; jotted: calc(count(notes where about = parent.key)); do pay: paid = yes, show.sold = show.sold + qty when not paid }"><button data-marble-do="pay">Pay</button></i></template></p></li></template></ul>
<div data-marble-field="shows"><b data-marble-key="s" data-marble-part="show" data-sold="2">S</b><template><b data-marble-part="show { name: words; sold: number }"><i data-marble-field="name"></i></b></template></div><div data-marble-field="notes"><template><b data-marble-part="note { about: ref hold }"></b></template></div></main>`.replace('data-marble-part="column"></li>', 'data-marble-part="column"><output data-marble-field="held"></output><p data-marble-field="holds where col = parent.key"><i data-marble-id="h1" data-marble-key="h1" data-marble-part="hold" data-col="x" data-show="s" data-qty="1"><button data-marble-do="pay">Pay</button></i></p></li>')));
  const column = copyOut(m, m.root.querySelector('[data-marble-id="c"]'), {}).html;
  assert.match(column, /held: calc\(count\(holds where col = parent\.key\)\)/);
  const hold = copyOut(m, m.root.querySelector('[data-marble-id="h1"]'), {}).html;
  assert.match(hold, /do pay: paid = yes when not paid/); assert.match(hold, /jotted: number, default 0/); assert.match(hold, /data-marble-do="pay"/);
});

test('each condition of an act may say its own reason', () => {
  const src = "t { paid: yes/no; seats: number; state: open | shut; do go: state = shut when paid 'Pay first' and seats > 0 and seats < 9 'No seats left' and state = open }";
  const d = parseDecl(src).decl || parseDecl(src);
  assert.deepEqual(d.acts.get('go').whys, [{ test: 'paid', says: 'Pay first' }, { test: 'seats > 0 and seats < 9', says: 'No seats left' }, { test: 'state = open', says: null }]);
  assert.match(formatDecl(d), /when paid 'Pay first' and seats > 0 and seats < 9 'No seats left' and state = open/);
  const no = (attrs) => act(read(full(`<main data-marble-id="m" data-marble-part="${src}" ${attrs}></main>`)), 'm', 'go').says;
  assert.equal(no('data-seats="0"'), 'Pay first'); assert.equal(no('data-paid data-seats="0"'), 'No seats left'); assert.match(no('data-paid data-seats="2" data-state="shut"'), /^Go needs/); assert.equal(no('data-paid data-seats="2"'), undefined);
  const one = parseDecl("t { a: number; do go: a = 1 when a > 0 and a < 9 'Not now' }"); assert.equal((one.decl || one).acts.get('go').says, 'Not now'); assert.equal((one.decl || one).acts.get('go').whys, undefined);
  const words = parseDecl("t { a: string; do go: a = 'b' when a = 'x' and a != 'y' }"); assert.equal((words.decl || words).acts.get('go').whys, undefined);
});

test('a default may be another value, until it is set', () => {
  const html = (attrs, more = '') => full(`<main data-marble-id="m" data-marble-part="t { lasts: duration, default 25:00; on: yes/no; left: duration, default lasts, runs down while on; low: number; high: number, default low; ${more} do start: on = yes; do short: lasts = 5:00 }" ${attrs}></main>`);
  const m = read(html('data-low="4"'));
  assert.equal(rec(m, 'm').values.left, rec(m, 'm').values.lasts); assert.equal(worth(m, 'm', 'left = 25:00'), true); assert.equal(worth(m, 'm', 'high + 1'), 5);
  assert.equal(worth(after(m, act(m, 'm', 'short')), 'm', 'left = 5:00'), true); assert.equal(worth(read(html('data-low="4" data-high="7"')), 'm', 'high'), 7);
  at('2027-01-04T09:00:00', () => { const on = after(m, act(m, 'm', 'start')); globalThis.__dpNow = '2027-01-04T09:01:00'; assert.equal(worth(read(on.root.outerHTML.replace(/^/, '')), 'm', 'left = 24:00'), true); });
  assert.match(said(html('', 'size: number, default bigg;')).join(' '), /starts at "bigg"/); assert.deepEqual(said(html('')), []);
});

test('a value that started at another one has what it stood at when it is taken alone', () => {
  const m = read(full('<main data-marble-id="m" data-marble-part="t { low: number; high: number, default low }" data-low="4"><p data-marble-id="p"><output data-marble-field="high"></output></p></main>'));
  const out = copyOut(m, m.root.querySelector('[data-marble-id="p"]'), {}); assert.ok(!/default/.test(out.html), out.html); assert.match(out.html, /data-high="4"/); assert.deepEqual(out.check.errors, []);
});

test('a list gathered through two others may show what is around each of its items', () => {
  const kid = (n, day) => `<section data-marble-part="child"><h3 data-marble-field="name">${n}</h3><ul data-marble-field="chores"><li data-marble-part="chore"><b data-marble-field="title">Bins</b><p data-marble-field="ticks"><i data-marble-part="tick" data-day="${day}"></i></p></li></ul></section>`;
  const html = (reads) => full(`<main data-marble-id="m" data-marble-part="home { children: list of child; waiting: children.chores.ticks where day != none by day }"><div data-marble-field="children">${kid('Ana', '2027-01-03')}${kid('Bo', '2027-01-02')}<template><section data-marble-part="child { name: words; chores: list of chore }"><h3 data-marble-field="name"></h3><ul data-marble-field="chores"><template><li data-marble-part="chore { title: words; ticks: list of tick }"><b data-marble-field="title"></b><p data-marble-field="ticks"><template><i data-marble-part="tick { day: date }"></i></template></p></li></template></ul></section></template></div><ol data-marble-field="waiting"><template><li><output data-marble-field="${reads}"></output></li></template></ol></main>`);
  assert.deepEqual(said(html('title')), []); assert.deepEqual(said(html('name')), []); assert.match(said(html('nme')).join(), /reads "nme"/);
});

test('a label right after a ref, and either end of a range written out or named', () => {
  const src = "t { people: list of person 'Everyone'; holder: ref person 'Who has it', look; lasts: duration, 30:00 to 4:00:00; n: number, 0 to cap; cap: number; on: date, 2027-01-04 to closes; closes: date; at: time, 08:30 to 17:30; who: ref person or none 'Nobody yet'; size: s | m or none, look }", d = parseDecl(src).decl || parseDecl(src), f = (n) => d.fields.get(n);
  assert.equal(f('holder').label, 'Who has it'); assert.equal(f('holder').of, 'person'); assert.equal(f('people').label, 'Everyone');
  assert.deepEqual([f('lasts').min, f('lasts').max], [1800, 14400]); assert.deepEqual([f('n').min, f('n').maxBy], [0, 'cap']); assert.deepEqual([f('on').min, f('on').maxBy], ['2027-01-04', 'closes']); assert.deepEqual([f('at').min, f('at').max], ['08:30', '17:30']);
  assert.equal(f('who').noneSays, 'Nobody yet'); assert.equal(f('size').none, true); assert.deepEqual(f('size').options.map((o) => o.value), ['s', 'm']);
  const again = parseDecl(formatDecl(d)), b = again.decl || again; assert.deepEqual([...b.fields].map(([, x]) => x), [...d.fields].map(([, x]) => x), formatDecl(d));
});

test('words with no element to be read in are kept on the item', () => {
  const html = (more = '') => full(`<main data-marble-id="m" data-marble-part="t { terms: list of term }"><ul data-marble-field="terms"><li data-marble-id="a" data-marble-part="term" data-note="Not for cars">Gearbox</li><template><li data-marble-part="term { name: words; note: words 'Note' }"><b data-marble-field="name"></b>${more}</li></template></ul></main>`);
  const m = read(html()); assert.deepEqual(said(html()), []); assert.equal(rec(m, 'a').values.note, 'Not for cars'); assert.equal(rec(m, 'a').values.name, 'Gearbox');
  const p = plan(m, { do: 'set', record: rec(m, 'a'), values: { note: 'Ask first' } }, { newId: () => 'n' }); assert.deepEqual(p.ops.map((o) => [o.type, o.name, o.value]), [['setAttr', 'data-note', 'Ask first']]); assert.equal(p.undo[0].value, 'Not for cars');
  assert.match(html('<p data-marble-field="note"></p>'), /<p[^>]*>Not for cars<\/p>/);
  const added = plan(m, { do: 'add', collection: rec(m, 'a').coll.name, values: { name: 'Sail', note: 'Canvas' } }, { newId: ((i) => () => `n${i++}`)(0) }); assert.match(added.ops[0].html, /data-note="Canvas"/);
  const copy = copyOut(m, m.root.querySelector('[data-marble-id="a"]'), {}); assert.match(copy.html, /data-note="Not for cars"/); assert.deepEqual(copy.check.errors, []);
});

test('a length of time ahead or behind is written with its sign', () => {
  const at = (f, v) => sayAs('duration', f, v, '2027-01-01T10:00', v);
  assert.equal(at('+0.00', 0.354), '+0.35'); assert.equal(at('+0.00', -1.2), '-1.20'); assert.equal(at('+0:42', 75), '+1:15'); assert.equal(at('0.00', 62.45), '62.45'); assert.equal(at('+0.00', 0), '0.00');
});

test('a sum of lengths is a length, 30 min is one, and two times may overlap', () => {
  const m = read(full(`<main data-marble-id="m" data-marble-part="s { start: time; end: time; items: list of item; since: datetime }" data-start="19:00" data-end="20:15" data-since="2027-01-01T09:00"><ol data-marble-field="items"><li data-marble-id="a" data-marble-part="item" data-length="2:00" data-from="09:00" data-to="10:00"></li><li data-marble-id="b" data-marble-part="item" data-length="3:30" data-from="09:30" data-to="11:00"></li><li data-marble-id="c" data-marble-part="item" data-length="1:00" data-from="11:00" data-to="12:00"></li><li data-marble-id="d" data-marble-part="item"></li><template><li data-marble-part="item { length: duration; from: time; to: time; at: time, calc(start + sum(before.length)); clash: calc(count(others where overlaps(from, to))); place: calc(rank(length)); quick: calc(rank(length up)) }"></li></template></ol></main>`));
  assert.deepEqual(['b', 'c', 'd'].map((x) => worth(m, x, 'at')), ['19:02', '19:06', '19:07']);
  assert.equal(worth(m, 'm', 'start + 30 min'), '19:30'); assert.equal(worth(m, 'm', 'start + 2 h'), '21:00'); assert.equal(worth(m, 'm', 'end - start > 30 min'), true); assert.equal(worth(m, 'm', 'end - start > 1.5 h'), false); assert.equal(worth(m, 'm', 'since + 90 min').slice(0, 16), '2027-01-01T10:30'); assert.equal(worth(m, 'm', '2027-01-01 + 3 days'), '2027-01-04'); assert.equal(worth(m, 'a', 'length = 2 min'), true); assert.equal(worth(m, 'a', 'length + 30 s'), 150);
  assert.deepEqual(['a', 'b', 'c', 'd'].map((x) => worth(m, x, 'clash')), [1, 1, 0, 0]); assert.deepEqual(['a', 'b', 'c', 'd'].map((x) => worth(m, x, 'place')), [2, 1, 3, null]); assert.deepEqual(['a', 'b', 'c'].map((x) => worth(m, x, 'quick')), [2, 3, 1]);
  assert.equal(worth(m, 'm', "weekday(2027-01-01) = 'fri'"), true);
});

test('the one after is next, through a ref too, and an option keeps its meaning after else', () => {
  const m = read(full(`<main data-marble-id="m" data-marble-part="t { songs: list of song; on-now: ref song; de: string; es: string; notes: list of note; do skip: on-now = on-now.next when on-now.next != none 'That was the last' }" data-on-now="k2" data-de="x"><ol data-marble-field="songs">${['k1', 'k2', 'k3'].map((k) => `<li data-marble-id="${k}" data-marble-key="${k}" data-marble-part="song">${k} song</li>`).join('')}<template><li data-marble-part="song { title: words }"><b data-marble-field="title"></b></li></template></ol>
<ul data-marble-field="notes"><li data-marble-id="n" data-marble-part="note" data-lang="de" data-text="Neu"></li><template><li data-marble-part="note { lang: de | es; text: string; taken: yes/no; do accept: de = text, taken = yes when lang = de and not taken 'Taken' else es = text, taken = yes when lang = es and not taken 'Taken' }"></li></template></ul></main>`));
  assert.equal(worth(m, 'm', 'on-now.next.title'), 'k3 song'); assert.equal(worth(m, 'm', 'on-now.previous.title'), 'k1 song'); assert.equal(worth(m, 'k1', 'next.title'), 'k2 song'); assert.equal(worth(m, 'k3', 'next.title'), null);
  const on = after(m, act(m, 'm', 'skip')); assert.equal(rec(on, 'm').values['on-now'], 'k3'); assert.equal(act(on, 'm', 'skip').says, 'That was the last');
  const told = after(m, act(m, 'n', 'accept')); assert.equal(rec(told, 'm').values.de, 'Neu'); assert.equal(act(told, 'n', 'accept').says, 'Taken');
});

test('an item written as its heading and its own items takes the rest from the template', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="t { beds: list of bed }"><div data-marble-field="beds"><section data-marble-id="long" data-marble-part="bed"><h3 data-marble-field="name">Long <b>bed</b></h3><p data-marble-part="plant">Leek</p><p data-marble-part="plant">Bean</p></section><template><section class="bed" data-marble-part="bed { name: rich; plants: list of plant; n: calc(count(plants)) }"><h2 data-marble-field="name"></h2><div data-marble-field="plants"><template><p data-marble-part="plant { kind: words }"><i data-marble-field="kind"></i></p></template></div><button data-marble-do="add plants">Add</button></section></template></div></main>`);
  const m = read(html); assert.equal(worth(m, 'long', 'n'), 2); assert.match(html, /<h2[^>]*>Long <b[^>]*>bed<\/b><\/h2>/); assert.ok(!/<h3/.test(html)); assert.equal((html.match(/>Add<\/button>/g) || []).length, 2); assert.deepEqual(said(html), []);
});

test('an item stands where its values say', () => {
  const html = (place, more = '') => full(`<main data-marble-id="m" data-marble-part="w { opens: date; closes: date; rooms: list of room; visits: list of visit }" data-opens="2027-01-04" data-closes="2027-01-10"><p data-marble-field="rooms"><b data-marble-key="a" data-marble-part="room">A</b><b data-marble-key="b" data-marble-part="room">B</b><template><b data-marble-part="room { name: words }"></b></template></p><div data-marble-field="visits"><p data-marble-id="v" data-marble-part="visit" data-day="2027-01-06" data-start="09:00" data-end="10:30" data-lasts="1:30:00" data-room="b"></p><p data-marble-id="n" data-marble-part="visit"></p><template><p data-marble-part="visit { day: date, opens to closes; start: time, 08:00 to 18:00; end: time; lasts: duration; room: ref room; n: number; ${more} }" data-marble-place="${place}"></p></template></div></main>`);
  const css = (place, id = 'v') => { const m = read(html(place)); return placeOf(m, m.root.querySelector(`[data-marble-id="${id}"]`), (r, f) => r.values[f.name]); };
  assert.deepEqual(css('day=across start=down lasts=tall'), { left: '28.5714%', '--marble-width': '14.2857%', top: '10%', height: '15%', position: 'absolute' });
  assert.deepEqual(css('room=down start=across end=wide'), { top: '50%', '--marble-height': '50%', left: '10%', width: '15%', position: 'absolute' });
  assert.deepEqual(css('day=across', 'n'), { display: 'none' });
  assert.deepEqual(said(html('day=across start=down lasts=tall')), []);
  assert.match(said(html('dya=across')).join(), /"dya"/); assert.match(said(html('day=left')).join(), /which value is where/); assert.match(said(html('n=across')).join(), /no range/);
  const m = read(html('day=across start=down lasts=tall')), out = copyOut(m, m.root.querySelector('[data-marble-id="v"]'), {}); assert.deepEqual(out.check.errors, []); assert.match(out.html, /2027-01-04 to 2027-01-10|opens/);
});

test('a rule is asked once, at the end of a press that does several things', () => {
  const m = read(full(`<main data-marble-id="m" data-marble-part="room { turns: list of turn; must: count(turns where state = singing) <= 1 'Somebody is singing already'; do next: turns.state = sung where state = singing, turns.state = singing where who = Bo; do both: turns.state = singing where who = Bo, turns.state = singing where who = Cy; do bill: add turns who='Di' owes=5, turns.state = sung where who = Cy }"><ul data-marble-id="on" data-marble-field="turns where state = singing"><li data-marble-id="a" data-marble-part="turn" data-who="Ann" data-state="singing"></li></ul><ul data-marble-id="q" data-marble-field="turns where state = waiting"><li data-marble-id="bo" data-marble-part="turn" data-who="Bo" data-state="waiting"></li><li data-marble-id="c" data-marble-part="turn" data-who="Cy" data-state="waiting"></li><template><li data-marble-part="turn { who: string; state: waiting | singing | sung; owes: number; pays: list of pay; paid: calc(sum(pays.n)); must: paid <= owes 'Too much' }"><p data-marble-field="pays"><template><i data-marble-part="pay { n: number }"></i></template></p></li></template></ul><ul data-marble-id="done" data-marble-field="turns where state = sung"></ul></main>`));
  const on = after(m, act(m, 'm', 'next')); assert.deepEqual(['a', 'bo', 'c'].map((x) => rec(on, x).values.state), ['sung', 'singing', 'waiting']);
  assert.equal(act(m, 'm', 'both').says, 'Somebody is singing already'); assert.equal(act(m, 'm', 'bill').refused, false);
  // and a new one goes where its first option is shown, whichever list the page has first.
  const p = plan(m, { do: 'add', collection: rec(m, 'a').coll.name, values: { who: 'Di' } }, { newId: () => 'n' }); assert.equal(p.ops[0].parentId, 'q'); assert.match(p.ops[0].html, /data-state="waiting"/);
});

test('so many times a length is a length', () => {
  const m = read(full('<main data-marble-id="m" data-marble-part="w { queue: list of q; wait: calc(5:00 + count(queue) * 5:00); per: number; of: duration }" data-per="3" data-of="20:00"><output data-marble-id="o" data-marble-field="wait"></output><ol data-marble-field="queue"><li data-marble-part="q">A</li><li data-marble-part="q">B</li><template><li data-marble-part="q { name: words }"></li></template></ol></main>'));
  assert.equal(worth(m, 'm', 'wait'), 900); assert.equal(m.root.querySelector('[data-marble-id="o"]').textContent || formatWorked(900, { type: 'duration' }), '15:00'); assert.equal(worth(m, 'm', '5:00 + 10:00'), 900); assert.equal(worth(m, 'm', 'per * 2:30 = 7:30'), true); assert.equal(worth(m, 'm', 'of / 5:00'), 4); assert.equal(worth(m, 'm', '09:00 + 90'), '10:30');
});

test('a press adds to the list of what is picked, or to the list of each, and can point at what it made', () => {
  const html = (more = '', into = 'u2') => full(`<main data-marble-id="m" data-marble-part="quiz { rounds: list of round; teams: list of team; into: ref team, look; open: ref round; do go: add rounds name='Third', add teams.scores round=added n=0, open = added; do some: add teams.scores n=9 for each teams where not out; do one: add into.scores n=5 ${more} }" ${into ? `data-into="${into}"` : ''}><ol data-marble-id="rs" data-marble-field="rounds"><li data-marble-key="r1" data-marble-part="round">First</li><template><li data-marble-part="round { name: words }"></li></template></ol><div data-marble-field="teams"><section data-marble-id="t1" data-marble-key="u1" data-marble-part="team" data-out><p data-marble-id="s1" data-marble-field="scores"></p></section><section data-marble-id="t2" data-marble-key="u2" data-marble-part="team"><p data-marble-id="s2" data-marble-field="scores"></p></section><template><section data-marble-part="team { scores: list of score; out: yes/no }"><p data-marble-field="scores"><template><i data-marble-part="score { round: ref round; n: number }"></i></template></p></section></template></div><button data-marble-do="add into.scores n=1">One</button></main>`);
  const m = read(html()); assert.deepEqual(said(html()), []);
  const on = after(m, act(m, 'm', 'go')), got = (x, t) => rec(x, t).sub.scores.records.map((r) => [r.values.round, r.values.n]), key = rec(on, 'm').sub.rounds.records[1].key;
  assert.ok(key); assert.deepEqual(got(on, 't1'), [[key, '0']]); assert.deepEqual(got(on, 't2'), [[key, '0']]); assert.equal(rec(on, 'm').values.open, key);
  const some = after(m, act(m, 'm', 'some')); assert.deepEqual([got(some, 't1').length, got(some, 't2').length], [0, 1]);
  const one = after(m, act(m, 'm', 'one')); assert.deepEqual([got(one, 't1').length, got(one, 't2').length], [0, 1]);
  assert.equal(act(read(html('', '')), 'm', 'one').says, 'Choose a team first');
  assert.match(said(html('m=2')).join(), /gives "m"/);
});

test('the day and the time may be shown as they are, and the latest of some months is one', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="t { bills: list of bill }"><output data-marble-id="o" data-marble-field="today as 'Friday 1 January'"></output><time data-marble-field="now as '14:05'"></time><ul data-marble-field="bills"><li data-marble-part="bill" data-month="2026-11"></li><li data-marble-part="bill" data-month="2027-02"></li><template><li data-marble-part="bill { month: month }"></li></template></ul></main>`);
  assert.deepEqual(said(html), []); assert.equal(worth(read(html), 'm', 'max(bills.month)'), '2027-02'); assert.equal(worth(read(html), 'm', 'min(bills.month)'), '2026-11');
  assert.match(said(full('<main data-marble-id="m" data-marble-part="t { boss: ref person; people: list of person; age: calc(boss.agee) }"><ul data-marble-field="people"><li data-marble-key="a" data-marble-part="person">A</li><template><li data-marble-part="person { name: words; age: number }"></li></template></ul></main>')).join(), /boss\.agee/);
  assert.deepEqual(said(full('<main data-marble-id="m" data-marble-part="t { n: numbr; twice: calc(n * 2) }" data-n="3"><output data-marble-field="n"></output></main>')).length, 1, 'said once');
});

test('a button says why it cannot be pressed, and half an hour after no time is no time', () => {
  const html = (n) => full(`<main data-marble-id="m" data-marble-part="day { heats: list of heat; open: yes/no; start: time; then: calc(max(heats.at) + 5); soon: calc(start + 30); all: calc(n + 1); n: number }"><ul data-marble-field="heats">${'<li data-marble-part="heat" data-at="10:00"></li>'.repeat(n)}<template><li data-marble-part="heat { at: time }"></li></template></ul><button data-marble-id="go" data-marble-do="add heats when open 'The pool is shut' and count(heats) < 2 'The day is full'">Add</button><button data-marble-id="by" data-marble-do="add heats when count(heats) < 2 'The day is full'">Add</button></main>`);
  const at = (m, id) => cannotPress(m, m.root.querySelector(`[data-marble-id="${id}"]`)), none = read(html(0)), two = read(html(2));
  assert.deepEqual(said(html(0)), []); assert.equal(at(none, 'go'), 'The pool is shut'); assert.equal(at(none, 'by'), null); assert.equal(at(two, 'by'), 'The day is full');
  assert.equal(worth(none, 'm', 'then'), null); assert.equal(worth(two, 'm', 'then'), '10:05'); assert.equal(worth(none, 'm', 'soon'), null); assert.equal(worth(none, 'm', 'all'), 1);
});

test('a whole day goes to 24:00', () => {
  const html = full('<main data-marble-id="m" data-marble-part="d { at: time, 00:00 to 24:00; late: time, 18:00 to 24:00 }" data-at="06:00" data-late="23:59"><i data-marble-id="i" data-marble-place="at=across"></i></main>'), m = read(html);
  assert.deepEqual(said(html), []); assert.equal(placeOf(m, m.root.querySelector('[data-marble-id="i"]'), (r, f) => r.values[f.name]).left, '25%');
});

const HOME = (acts, more = '') => full(`<main data-marble-id="m" data-marble-part="home { rooms: list of room; lights: list of light; plan: number }" data-plan="7">
<ul data-marble-field="rooms"><li data-marble-id="r1" data-marble-key="hall" data-marble-part="room" data-level="5">Hall</li><li data-marble-id="r2" data-marble-key="den" data-marble-part="room">Den</li><template><li data-marble-part="room { name: words; level: number; n: calc(count(lights where room = key)); ${acts} }"><b data-marble-field="name"></b></li></template></ul>
<ul data-marble-field="lights"><li data-marble-id="l1" data-marble-key="x" data-marble-part="light" data-room="hall" data-on data-level="2">A</li><li data-marble-id="l2" data-marble-key="y" data-marble-part="light" data-room="den" data-on data-level="3">B</li><li data-marble-id="l3" data-marble-key="z" data-marble-part="light" data-room="hall" data-on data-level="4">C</li><template><li data-marble-part="light { name: words; room: ref room; on: yes/no; level: number; top: number; even: calc(level * 10)${more} }"><b data-marble-field="name"></b></li></template></ul></main>`);
const LIGHTS = (m, f) => ['l1', 'l2', 'l3'].map((x) => rec(m, x).values[f]);

test('an act over many items gives each its own value, and key is that of the part that asks', () => {
  const html = HOME("do off: lights.on = no where room = key; do raise: lights.level = level + 1 where room = key; do same: lights.level = plan; do mine: lights.level = parent.level; do spread: lights.top = even"), m = read(html);
  assert.deepEqual(said(html), []); assert.equal(worth(m, 'r1', 'n'), 2);
  assert.deepEqual(LIGHTS(after(m, act(m, 'r1', 'off')), 'on'), [null, '', null]);
  assert.deepEqual(LIGHTS(after(m, act(m, 'r1', 'raise')), 'level'), ['3', '3', '5']);
  assert.ok(act(m, 'r1', 'raise').ops.every((o) => o.sum), 'two people who raise it raise it twice');
  assert.deepEqual(LIGHTS(after(m, act(m, 'r1', 'same')), 'level'), ['7', '7', '7']);
  assert.deepEqual(LIGHTS(after(m, act(m, 'r1', 'mine')), 'level'), ['5', '5', '5']);
  assert.deepEqual(LIGHTS(after(m, act(m, 'r1', 'spread')), 'top'), ['20', '30', '40']);
  assert.match(said(HOME('do raise: lights.level = levle + 1')).join(), /"levle"/);
  const warned = (acts) => check(HOME(acts)).warnings.map((w) => w.msg).join();
  assert.match(warned('do go: name = heading'), /puts the word "heading"/); assert.equal(warned("do go: name = 'heading'"), ''); assert.equal(warned('do go: lights.room = den'), '');
});

test('a value worked out by one kind of item is nothing on another', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="day { events: list of talk | trip; day: date; n: calc(sum(events.same-day)); at: time; ids: refs talk; mine: calc(has(ids, me)) }" data-day="2027-01-01" data-at="22:00" data-ids="e1"><ul data-marble-field="events"><li data-marble-id="e1" data-marble-key="e1" data-marble-part="talk { on: date; title: words; same-day: calc(on = parent.day) }" data-on="2027-01-01"><b data-marble-field="title">A</b></li><li data-marble-id="e2" data-marble-part="trip { on: date; going: yes/no, one; name: words }" data-on="2027-01-01"><b data-marble-field="name">B</b></li></ul></main>`), m = read(html);
  assert.deepEqual(check(html).warnings, []); assert.equal(worth(m, 'm', 'n'), 1);
  assert.equal(worth(m, 'm', 'mine'), false, 'nobody yet'); assert.equal(worth(m, 'm', 'has(ids, e1)'), true);
  assert.equal(worth(m, 'm', '24 h - at'), 7200); assert.equal(worth(m, 'm', '1440 - at'), 120);
});

test('the grade of the hardest climb is shown by its label', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="wall { climbs: list of climb; routes: list of route; best: calc(last(climbs by route.grade).route.grade) }"><output data-marble-id="o" data-marble-field="best"></output><ul data-marble-field="routes"><li data-marble-key="a" data-marble-part="route { grade: v4 'V4' | v5 'V5' }" data-grade="v4">A</li><li data-marble-key="b" data-marble-part="route" data-grade="v5">B</li></ul><ul data-marble-field="climbs"><li data-marble-part="climb { route: ref route }" data-route="b">x</li><li data-marble-part="climb" data-route="a">y</li></ul></main>`);
  assert.deepEqual(said(html), []); const f = rec(read(html), 'm').coll.schema.fields.get('best'); assert.equal(formatWorked(worth(read(html), 'm', 'best'), f.shape || f), 'V5');
});

test('a copy of a part with an event whose act stayed behind is whole', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="t { total: number; logs: list of log; jobs: list of job }"><ul data-marble-field="logs"><li data-marble-part="log { seen: yes/no }">L</li></ul><ul data-marble-field="jobs"><li data-marble-id="j" data-marble-part="job { left: number; what: words; do finish: logs.seen = yes when left = 0; on left = 0: finish }" data-left="2"><b data-marble-field="what">A</b></li></ul></main>`), m = read(html);
  const out = copyOut(m, m.root.querySelector('[data-marble-id="j"]'), {}); assert.deepEqual(out.check.errors, []); assert.ok(!/on left/.test(out.html));
});

test('the last of them by a time is never one that has no time', () => {
  const m = read(full('<main data-marble-id="m" data-marble-part="t { turns: list of turn }"><ul data-marble-field="turns"><li data-marble-key="a" data-marble-part="turn { at: time; who: words }" data-at="09:00"><b data-marble-field="who">A</b></li><li data-marble-key="b" data-marble-part="turn" data-at="11:00"><b data-marble-field="who">B</b></li><li data-marble-key="c" data-marble-part="turn"><b data-marble-field="who">C</b></li></ul></main>'));
  assert.equal(worth(m, 'm', 'last(turns by at).who'), 'B'); assert.equal(worth(m, 'm', 'first(turns by at).who'), 'A'); assert.equal(worth(m, 'm', 'last(turns by at down).who'), 'A'); assert.equal(worth(m, 'm', 'first(turns by at down).who'), 'B');
});

test('a value around the part, and one of what a ref points at, is added to by each who presses', () => {
  const m = read(full('<main data-marble-id="m" data-marble-part="t { total: number; people: list of person; jobs: list of job }" data-total="4"><ul data-marble-field="people"><li data-marble-id="p" data-marble-key="ann" data-marble-part="person { done: number }" data-done="2">Ann</li></ul><ul data-marble-field="jobs"><li data-marble-id="j" data-marble-part="job { who: ref person; do tick: total = total + 1, who.done = who.done + 1; do over: total = 9; do first once: total = total + 1 }" data-who="ann">x</li></ul></main>'));
  assert.deepEqual(act(m, 'j', 'tick').ops.map((o) => [o.id, o.value, Boolean(o.sum)]), [['m', '5', true], ['p', '3', true]]);
  assert.deepEqual(act(m, 'j', 'over').ops.map((o) => Boolean(o.sum)), [false]); assert.deepEqual(act(m, 'j', 'first').ops.map((o) => Boolean(o.sum)), [false]);
});

const TABLE = (decl, more = '') => full(`<main data-marble-id="m" data-marble-part="t { players: list of player; turn: ref player; dice: list of die; cards: list of card; ${decl} }" data-turn="bo"><ul data-marble-field="players"><li data-marble-id="p1" data-marble-key="al" data-marble-part="player { chair: number; name: words }" data-chair="1"><b data-marble-field="name">Al</b></li><li data-marble-id="p2" data-marble-key="bo" data-marble-part="player" data-chair="2"><b data-marble-field="name">Bo</b></li></ul><ul data-marble-field="dice"></ul><ul data-marble-field="cards"><li data-marble-id="c1" data-marble-part="card { at: number; held: yes/no }"></li><li data-marble-id="c2" data-marble-part="card" data-held></li></ul>${more}</main>`);

test('or between two things is the first there is, and between two tests a yes or a no', () => {
  const html = TABLE('up: calc(turn.next or first(players by chair)); said: ref player, calc(turn.next or first(players by chair)); n: number; m2: number; either: calc(n or m2); big: calc(n > 1 or m2 > 1); do end: turn = turn.next or first(players by chair)'), m = read(html), f = rec(m, 'm').coll.schema.fields;
  assert.deepEqual(said(html), []); assert.equal(worth(m, 'm', 'up'), 'al'); assert.equal(f.get('up').type, 'ref'); assert.equal(worth(m, 'm', 'said'), 'al');
  assert.equal(f.get('either').type, 'toggle'); assert.equal(f.get('big').type, 'toggle');
  const on = after(m, act(m, 'm', 'end')); assert.equal(rec(on, 'm').values.turn, 'al'); assert.equal(rec(after(on, act(on, 'm', 'end')), 'm').values.turn, 'bo');
});

test('a die is thrown by an act, cards are shuffled by one, and nothing else may be a matter of chance', () => {
  const html = TABLE('last: number; who: ref player; do throw: last = random(1, 6), who = random(players); do shuffle: cards.at = random(1, 1000000); do some: who = random(players where chair > 1)'), m = read(html);
  assert.deepEqual(said(html), []); const seen = new Set();
  for (let i = 0; i < 200; i += 1) { const v = rec(after(m, act(m, 'm', 'throw')), 'm').values; seen.add(v.last); assert.match(v.who, /^(?:al|bo)$/); }
  assert.deepEqual([...seen].sort(), ['1', '2', '3', '4', '5', '6']);
  const on = after(m, act(m, 'm', 'shuffle')); assert.notEqual(rec(on, 'c1').values.at, rec(on, 'c2').values.at, 'each its own');
  assert.equal(rec(after(m, act(m, 'm', 'some')), 'm').values.who, 'bo');
  assert.match(said(TABLE('luck: calc(random(1, 6))')).join(), /another every time/);
});

test('a key beside a ref is the asking part’s in a list with a name and in one that is shown', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="day { stylists: list of stylist; bookings: list of booking }"><ul data-marble-field="stylists"><li data-marble-id="s" data-marble-key="ana" data-marble-part="stylist { to-come: bookings where stylist = key; n: calc(count(to-come)) }"><ol data-marble-id="o" data-marble-field="bookings where stylist = key"><template><li>x</li></template></ol></li></ul><ul data-marble-field="bookings"><li data-marble-id="b1" data-marble-key="k1" data-marble-part="booking { stylist: ref stylist; service: ref service }" data-stylist="ana">A</li><li data-marble-key="k2" data-marble-part="booking" data-stylist="bo">B</li></ul></main>`), m = read(html);
  assert.equal(worth(m, 's', 'n'), 1); assert.deepEqual(seenIn(m, m.views.find((v) => v.el.getAttribute('data-marble-id') === 'o')).map((r) => r.id), ['b1']);
});

test('a default may be read through a ref, and a wrong one is told of once', () => {
  const html = (d) => full(`<main data-marble-id="m" data-marble-part="t { services: list of service; jobs: list of job }"><ul data-marble-field="services"><li data-marble-id="s1" data-marble-key="cut" data-marble-part="service { lasts: duration; price: money }" data-lasts="0:45:00" data-price="30">Cut</li></ul><ul data-marble-field="jobs"><li data-marble-id="a" data-marble-part="job { service: ref service; lasts: duration, default ${d}; price: money, default service.price }" data-service="cut">A</li><li data-marble-id="b" data-marble-part="job" data-service="cut" data-price="25">B</li><li data-marble-id="c" data-marble-part="job">C</li></ul></main>`), m = read(html('service.lasts'));
  assert.deepEqual(said(html('service.lasts')), []); assert.deepEqual(['a', 'b', 'c'].map((x) => rec(m, x).values.price), ['30', '25', null]); assert.equal(rec(m, 'a').values.lasts, '0:45:00'); assert.equal(worth(m, 'm', 'sum(jobs.price)'), 55);
  const out = copyOut(m, m.root.querySelector('[data-marble-id="a"]'), {}); assert.deepEqual(out.check.errors, []); assert.match(out.html, /data-price="30"/);
  assert.equal(said(full('<main data-marble-id="m" data-marble-part="t { jobs: list of job }"><ul data-marble-field="jobs"><li data-marble-part="job { n: number, default lots }">A</li><li data-marble-part="job">B</li></ul></main>')).length, 1);
});

test('small things the ninth round tripped on', () => {
  const lock = full(`<main data-marble-id="m" data-marble-part="film { stage: rough | 'Picture lock'; n: number; lock: stage = 'Picture lock' 'The picture is locked'; lock: n > 9 'Too many' }" data-stage="picture-lock"></main>`);
  assert.deepEqual(said(lock), []); assert.equal(rec(read(lock), 'm').coll.schema.locks[0].says, 'The picture is locked');
  const line = full('<main data-marble-id="m" data-marble-part="walk { stages: list of stage }"><ul data-marble-field="stages"><li data-marble-part="stage { legs: list of leg }"><ol data-marble-field="legs"><li data-marble-part="leg { x: number; y: number }" data-x="1" data-y="2"></li></ol></li></ul><svg viewBox="0 0 9 9"><polyline data-marble-points="stages.legs: x, y"/></svg></main>');
  assert.deepEqual(said(line), []);
  const m = read(full('<main data-marble-id="m" data-marble-part="t { things: list of thing; km: number; who: string }" data-km="3" data-who="Jun"><ul data-marble-field="things"><li data-marble-id="z" data-marble-key="z" data-marble-part="thing { group: a | b }">1</li><li data-marble-id="y" data-marble-key="y" data-marble-part="thing">2</li></ul><ol data-marble-id="o" data-marble-field="things by group"><template><li></li></template></ol></main>'));
  assert.deepEqual(seenIn(m, m.views[0]).map((r) => r.id), ['z', 'y'], 'as they stand');
  assert.equal(worth(m, 'm', 'km * 12 min'), 2160); assert.equal(worth(m, 'm', "who + ' gave ' + km + ' salt'"), 'Jun gave 3 salt');
});

test('what a shown row lists from elsewhere on the page comes with a copy of it, and no more', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="t { speaker: ref person; people: list of person; blockers: list of blocker }" data-speaker="ben"><div data-marble-id="stage" data-marble-field="speaker"><template><article><h2><output data-marble-field="name"></output></h2><ul data-marble-field="blockers where whose = speaker"><template><li><output data-marble-field="what"></output></li></template></ul></article></template></div><ul data-marble-field="people"><li data-marble-key="ann" data-marble-part="person { name: words }"><b data-marble-field="name">Ann</b></li><li data-marble-key="ben" data-marble-part="person"><b data-marble-field="name">Ben</b></li></ul><ul data-marble-field="blockers"><li data-marble-part="blocker { whose: ref person; what: words }" data-whose="ben"><b data-marble-field="what">Ticket gates</b></li><li data-marble-part="blocker" data-whose="ann"><b data-marble-field="what">Secret</b></li></ul></main>`), m = read(html);
  const out = copyOut(m, m.root.querySelector('[data-marble-id="stage"]'), {}); assert.deepEqual(out.check.errors, []); assert.match(out.html, /Ticket gates/); assert.ok(!/Secret/.test(out.html));
});

test('a number shown as 0:42 is so many seconds, and a length as 07 is a plain number', () => {
  assert.equal(sayAs('number', '0:42', '130', null), '2:10'); assert.equal(sayAs('number', '4:3', '16', null), '16:3', 'no clock');
  assert.equal(sayAs('duration', '07', '5', null, 5), '05'); assert.equal(sayAs('duration', '0.4', '5', null, 5.25), '5.3'); assert.equal(sayAs('number', '07', '5', null), '05');
});

test('a line through a list of lists, under a name of its own, is copied whole', () => {
  const html = full(`<main data-marble-id="m" data-marble-part="trek { stages: list of stage; way: stages.legs }"><svg data-marble-id="map"><polyline data-marble-points="way: x, y"/><g data-marble-field="stages.legs"><template><g><title data-marble-field="name"></title></g></template></g></svg><ol data-marble-field="stages">${[1, 2].map((s) => `<li data-marble-key="s${s}" data-marble-part="stage { n: calc(count(before) + 1); legs: list of leg }"><ol data-marble-field="legs"><li data-marble-part="leg { name: words; x: number; y: number; last-one: yes/no, calc(count(after) = 0 and n = 2) }" data-x="${s}" data-y="4"><b data-marble-field="name">Leg ${s}</b></li></ol></li>`).join('')}</ol></main>`), m = read(html);
  const out = copyOut(m, m.root.querySelector('[data-marble-id="map"]'), {}); assert.deepEqual(out.check.errors, []);
  assert.match(out.html, /way: stages\.legs/); assert.equal(out.html.match(/>Leg 1</g).length, 1, 'once, inside its stage'); assert.match(out.html, /count\(after\)/, 'still worked out');
});

test('a copy has no act that changes a list which stayed behind', () => {
  const m = read(full(`<main data-marble-id="m" data-marble-part="salon { people: list of person; visits: list of visit }"><ul data-marble-field="people"><li data-marble-id="p" data-marble-key="ines" data-marble-part="person { name: words; to-come: visits where who = parent.key; do late: to-come.by = by + 15; do rename: name = 'Jo' }"><b data-marble-field="name">Ines</b><button data-marble-do="late">Late</button></li></ul><ul data-marble-field="visits"><li data-marble-part="visit { who: ref person; by: number }" data-who="ines" data-by="0"></li></ul></main>`));
  const out = copyOut(m, m.root.querySelector('[data-marble-id="p"]'), {}); assert.deepEqual(out.check.errors, []);
  assert.ok(!/do late/.test(out.html)); assert.match(out.html, /do rename/);
});

test('a chart of hours brings what its bars count, and nothing they never would', () => {
  const m = read(full(`<main data-marble-id="m" data-marble-part="till { sales: list of sale }"><div data-marble-id="chart" data-marble-field="each at in 1 to 3"><template><div data-marble-let="took: sum(sales.pounds where state = paid and hour = at)"><output data-marble-field="took"></output></div></template></div><ul data-marble-field="sales">${[['Ann', 'paid', 2], ['Secret', 'open', 2], ['Cy', 'paid', 3]].map(([who, s, h]) => `<li data-marble-part="sale { who: words; state: open | paid; hour: number; pounds: number }" data-state="${s}" data-hour="${h}" data-pounds="5"><b data-marble-field="who">${who}</b></li>`).join('')}</ul></main>`));
  const out = copyOut(m, m.root.querySelector('[data-marble-id="chart"]'), {}); assert.deepEqual([...out.check.errors, ...(out.check.warnings || [])].map((x) => x.msg), []);
  assert.match(out.html, /Ann/); assert.match(out.html, /Cy/); assert.ok(!/Secret/.test(out.html));
});

test('an act takes with it what only the one who pressed it sees', () => {
  const m = read(full(`<main data-marble-id="m" data-marble-part="day { box: number, look; total: number, default 0; open: yes/no; do log: total = total + box when open 'Shut' and box 'Say how many' }" data-box="250" data-total="0" data-open></main>`));
  const op = act(m, 'm', 'log').ops.find((o) => o.name === 'data-total'); assert.deepEqual(op.mine, [['m', 'data-box', '250']]);
  const there = (attrs) => read(full(`<main data-marble-id="m" data-marble-part="day { box: number, look; total: number, default 0; open: yes/no; do log: total = total + box when open 'Shut' and box 'Say how many' }" ${attrs}></main>`));
  assert.equal(shutNow(there('data-total="400" data-open'), op), null, 'somebody else’s box is empty, and theirs was not');
  assert.equal(shutNow(there('data-total="400"'), op), 'Shut', 'what everybody shares is still asked');
});

test('a copied list has the blank one it makes a new one from, though that is said outside it, and a kind is settled alike in every list', () => {
  const m = read(full(`<main data-marble-id="m" data-marble-part="plan { chapters: list of chapter; rate: list of rate }"><div data-marble-field="chapters">${[1, 2].map((c) => `<section data-marble-id="c${c}" data-marble-part="chapter { no: number; pieces: list of piece }" data-no="${c}"><div data-marble-field="pieces"><p data-marble-part="piece { title: words; at: ref rate; pay: number, calc(5 + (at.by or 0)) }"${c === 2 ? ' data-at="hi"' : ''}><b data-marble-field="title">P${c}</b></p></div></section>`).join('')}<template><section data-marble-part="chapter"><div data-marble-field="pieces"></div></section></template><template><p class="blank" data-marble-part="piece"><b data-marble-field="title"></b></p></template></div><ul data-marble-field="rate"><li data-marble-key="hi" data-marble-part="rate { by: number }" data-by="3"></li></ul></main>`));
  const one = copyOut(m, m.root.querySelector('[data-marble-id="c1"]'), {}); assert.deepEqual([...one.check.errors, ...(one.check.warnings || [])].map((x) => x.msg), []);
  assert.equal(one.html.match(/class="blank"/g).length, 1);
  const both = copyOut(m, ['c1', 'c2'].map((i) => m.root.querySelector(`[data-marble-id="${i}"]`)), {}); assert.deepEqual(both.check.errors, []);
});
