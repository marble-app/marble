// What the sixth round of everyday apps asked for: words that fall back, counts over
// days, adding one for each of a list, an item that removes itself, and a clock that
// does its act whatever else the page works out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from '../lib/records/dom-lite.js';
import { readModel, plan, allRecords, calc, withOps, due, formatWorked, inOrder } from '../lib/records/core.js';
import { parseDecl, formatDecl } from '../lib/records/decl.js';
import { copyOut } from '../lib/records/parts.js';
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

test('by term goes in the order the terms are kept in, and by name where they are kept in none', () => {
  const html = (order, by) => full(`<main data-marble-id="m" data-marble-part="t { terms: list of term${order}; courses: list of course, by ${by}; terms-in: calc(join(courses.name)) }"><div data-marble-field="terms">${[['aut', 'Autumn 2027', '2027-09-01'], ['spr', 'Spring 2027', '2027-02-01'], ['win', 'Winter 2026', '2026-11-01']].map(([k, n, on]) => `<i data-marble-key="${k}" data-marble-part="term" data-starts="${on}">${n}</i>`).join('')}<template><i data-marble-part="term { name: words; starts: date }"><b data-marble-field="name"></b></i></template></div>
<ul data-marble-field="courses">${[['a', 'spr'], ['b', 'aut'], ['c', 'win'], ['d', '']].map(([n, t]) => `<li data-marble-part="course" ${t ? `data-term="${t}"` : ''}>${n}</li>`).join('')}<template><li data-marble-part="course { name: words; term: ref term }"><b data-marble-field="name"></b></li></template></ul></main>`);
  const order = (o, by) => { const m = read(html(o, by)); return calc(m, `join(courses.name)`, rec(m, 'm')); };
  const sorted = (o, by) => { const m = read(html(o, by)), c = m.root.querySelector('ul'); return inOrder(m, allRecords(m).find((r) => r.values.name === 'a').coll, allRecords(m).filter((r) => r.el.parentElement === c), [[by.split(' ')[0], / down/.test(by)]]).map((r) => r.values.name).join(''); };
  assert.equal(sorted(', by starts', 'term'), 'cabd'); assert.equal(sorted(', by starts down', 'term'), 'bacd'); assert.equal(sorted(', by starts', 'term down'), 'bacd');
  assert.equal(sorted('', 'term'), 'bacd'); assert.match(order(', by starts', 'term'), /c, a, b/);
});

test('a copy counts its own, starts a count of what stayed behind at 0, and keeps the part of an act it can do', () => {
  const m = read(full(`<main data-marble-id="m" data-marble-part="t { shows: list of show; holds: list of hold; notes: list of note; columns: list of column }"><ul data-marble-field="columns"><li data-marble-id="c" data-marble-key="x" data-marble-part="column"></li><template><li data-marble-part="column { held: calc(count(holds where col = parent.key)) }"><output data-marble-field="held"></output><p data-marble-field="holds where col = parent.key"><template><i data-marble-part="hold { col: ref column; show: ref show; qty: number; paid: yes/no; jotted: calc(count(notes where about = parent.key)); do pay: paid = yes, show.sold = show.sold + qty when not paid }"><button data-marble-do="pay">Pay</button></i></template></p></li></template></ul>
<div data-marble-field="shows"><b data-marble-key="s" data-marble-part="show" data-sold="2">S</b><template><b data-marble-part="show { name: words; sold: number }"><i data-marble-field="name"></i></b></template></div><div data-marble-field="notes"><template><b data-marble-part="note { about: ref hold }"></b></template></div></main>`.replace('data-marble-part="column"></li>', 'data-marble-part="column"><output data-marble-field="held"></output><p data-marble-field="holds where col = parent.key"><i data-marble-id="h1" data-marble-key="h1" data-marble-part="hold" data-col="x" data-show="s" data-qty="1"><button data-marble-do="pay">Pay</button></i></p></li>')));
  const column = copyOut(m, m.root.querySelector('[data-marble-id="c"]'), {}).html;
  assert.match(column, /held: calc\(count\(holds where col = parent\.key\)\)/);
  const hold = copyOut(m, m.root.querySelector('[data-marble-id="h1"]'), {}).html;
  assert.match(hold, /do pay: paid = yes when not paid/); assert.match(hold, /jotted: number, default 0/); assert.match(hold, /data-marble-do="pay"/);
});
