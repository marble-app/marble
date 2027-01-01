// Said once: what the fifth round of unseen apps is written in. A kind is
// declared once and named after that, a part of a list has a name, one of each is
// counted out, a value is written by sample, and time and who it was write
// themselves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from '../lib/records/dom-lite.js';
import { readModel, plan, allRecords, calc, validate, cannot, inPlace, stored, withOps, collectionOf } from '../lib/records/core.js';
import { parseDecl, formatDecl } from '../lib/records/decl.js';
import { sayAs, badSample } from '../lib/records/as.js';
import { evaluate } from '../lib/records/expr.js';
import { inFull, check } from '../lib/records/node.js';
import { copyOut } from '../lib/records/parts.js';

const page = (body) => `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">T</title></head><body data-marble-id="b">${body}</body></html>`;
const read = (html, me) => readModel(parseHTML(html), { me });
const rec = (m, id) => allRecords(m).find((r) => r.id === id);
const worth = (m, r, n) => calc(m, r.coll.schema.fields.get(n).ast, r);
const after = (m, p) => readModel(withOps(m.root, p.ops), { me: m.me });
const said = (html) => check(html).errors.map((e) => e.msg);
const at = (when, fn) => { const was = globalThis.__dpNow; globalThis.__dpNow = when; try { return fn(); } finally { globalThis.__dpNow = was; } };

const TASKS = (decl) => page(`<main data-marble-id="m" data-marble-part="home { tasks: list of task; people: list of person; ${decl} }">
<ul data-marble-id="ts" data-marble-field="tasks"><li data-marble-id="a" data-marble-key="a" data-marble-part="task { title: words; due: date; status: todo | doing | done; who: ref person, removed with it; done: calc(status = done) }" data-due="2027-01-04" data-status="done" data-who="ann"><b data-marble-id="at" data-marble-field="title">Paint</b></li>
<li data-marble-id="c" data-marble-key="c" data-marble-part="task" data-due="2027-01-03" data-who="ben"><b data-marble-id="ct" data-marble-field="title">Sand</b></li>
<li data-marble-id="d" data-marble-key="d" data-marble-part="task" data-due="2027-01-02"><b data-marble-id="dt" data-marble-field="title">Plan</b></li><template><li data-marble-part="task"><b data-marble-field="title"></b></li></template></ul>
<ul data-marble-id="ps" data-marble-field="people"><li data-marble-id="p1" data-marble-key="ann" data-marble-part="person { name: words }"><i data-marble-id="n1" data-marble-field="name">Ann</i></li><li data-marble-id="p2" data-marble-key="ben" data-marble-part="person"><i data-marble-id="n2" data-marble-field="name">Ben</i></li></ul></main>`);

test('a kind is said once, and named after that', () => {
  const html = TASKS('left: calc(count(tasks where not done))');
  assert.deepEqual(said(html), []);
  const m = read(html);
  assert.equal(worth(m, rec(m, 'm'), 'left'), 2);
  const copy = copyOut(m, rec(m, 'd').el);
  assert.match(copy.html, /data-marble-part="task \{ title: words/, 'a copy says it in full');
  const full = inFull(html);
  assert.equal(full.match(/data-marble-part="task \{/g).length, 4, 'and so does the finished file, the template too');
  assert.deepEqual(said(full), []);
  assert.equal(inFull(full), full);
});

test('some of a list, by a name of its own', () => {
  const m = read(TASKS('open: tasks where not done by due, keep 5; left: calc(count(open)); next: date, calc(min(open.due))'));
  assert.equal(worth(m, rec(m, 'm'), 'left'), 2);
  assert.equal(worth(m, rec(m, 'm'), 'next'), '2027-01-02');
  assert.match(said(TASKS('open: jobs where not done'))[0], /jobs/);
  for (const d of ['a { open: tasks where not done, by due, keep 5 }', "a { k: x | y, or none 'All of them' }", "a { due: date, as 'Fri 2 Nov' or 'No date' }", 'a { on: yes/no; at: duration, max 90, runs while on }', 'a { on: yes/no; at: datetime, stamped when on }', 'a { p: ref b, removed with it }', 'a { s: x | y; do tap: s = y when s = x else s = x }']) assert.equal(formatDecl(parseDecl(d)), d);
});

test('any, all, different and join', () => {
  const m = read(TASKS('x: number')), s = (e) => calc(m, e, rec(m, 'm'));
  assert.equal(s('any(tasks where status = done)'), true);
  assert.equal(s('any(tasks where status = doing)'), false);
  assert.equal(s('all(tasks where status = done)'), false);
  assert.equal(s('join(people.name)'), 'Ann and Ben');
  assert.equal(s('join(tasks.status)'), 'Done and Todo');
  assert.equal(s('different(1, 2, 3)'), true);
  assert.equal(s('different(1, 2, 1)'), false);
  assert.equal(evaluate('18:00 > 09:30', { page: () => null }), true);
});

test('what only makes sense with something goes with it', () => {
  const m = read(TASKS('x: number')), p = plan(m, { do: 'remove', record: rec(m, 'p1') });
  assert.deepEqual(p.ops.map((o) => [o.type, o.id]), [['remove', 'a'], ['remove', 'p1']]);
  assert.deepEqual(p.undo.map((o) => o.type), ['insert', 'insert']);
});

test('one press that does the first it can', () => {
  const html = page(`<p data-marble-id="p" data-marble-part="t { state: off | on | spent; do tap: state = on when state = off else state = spent when state = on }"></p>`);
  let m = read(html);
  const press = () => plan(m, { do: 'act', record: rec(m, 'p'), act: 'tap' });
  assert.equal(press().ops[0].value, 'on'); m = after(m, press());
  assert.equal(press().ops[0].value, 'spent'); m = after(m, press());
  assert.ok(cannot(m, rec(m, 'p'), 'tap'));
  assert.match(check(page(`<p data-marble-id="p" data-marble-part="t { a: yes/no; do tap: a = yes else a = no }"></p>`)).errors[0].msg, /never done/);
});

test('a clock runs while it is on, and keeps where it was', () => {
  const html = page(`<p data-marble-id="p" data-marble-part="song { on: yes/no; length: duration; at: duration, runs while on, max length; left: duration, runs down while on }" data-length="3:00" data-at="1:00" data-left="0:20"></p>`);
  let m = at('2027-01-01T10:00:00', () => read(html));
  const on = at('2027-01-01T10:00:00', () => plan(m, { do: 'toggle', record: rec(m, 'p'), field: 'on' }));
  assert.deepEqual(on.ops.map((o) => [o.name, o.value]), [['data-on', ''], ['data-at-since', '2027-01-01T10:00:00'], ['data-left-since', '2027-01-01T10:00:00']]);
  at('2027-01-01T10:00:30', () => {
    m = after(m, on);
    assert.equal(rec(m, 'p').values.at, '1:30'); assert.equal(rec(m, 'p').values.left, '0:00'); assert.equal(stored(rec(m, 'p'), 'at'), '1:00');
    const jump = plan(m, { do: 'set', record: rec(m, 'p'), field: 'at', value: '2:00' });
    assert.deepEqual(jump.ops.map((o) => [o.name, o.value, o.last]), [['data-at', '2:00', true], ['data-at-since', '2027-01-01T10:00:30', true]]);
    const off = plan(m, { do: 'toggle', record: rec(m, 'p'), field: 'on' });
    assert.equal(off.ops.find((o) => o.name === 'data-at').value, '1:30');
    assert.equal(off.ops.find((o) => o.name === 'data-at-since').value, null);
  });
  at('2027-01-01T10:09:00', () => assert.equal(rec(read(withOpsText(m)), 'p').values.at, '3:00', 'and stops where it ends'));
  assert.deepEqual(said(page(`<p data-marble-id="p" data-marble-part="a { b: list of c; at: duration, runs while count(b) > 0 }"></p>`)), [], 'a clock may turn on what is in its lists');
});
const withOpsText = (m) => `<!doctype html>${m.root.outerHTML}`;

test('a stamp is put on when something comes to be so, and comes off', () => {
  const html = page(`<p data-marble-id="p" data-marble-part="job { state: open | shut; shut-at: datetime, stamped when state = shut; by: string, stamped when state = shut }"></p>`);
  at('2027-01-01T10:00:00', () => {
    let m = read(html, 'Ada');
    const p = plan(m, { do: 'set', record: rec(m, 'p'), field: 'state', value: 'shut' });
    assert.deepEqual(p.ops.map((o) => [o.name, o.value]), [['data-state', 'shut'], ['data-shut-at', '2027-01-01T10:00:00'], ['data-by', 'Ada']]);
    m = after(m, p);
    assert.deepEqual(plan(m, { do: 'set', record: rec(m, 'p'), field: 'state', value: 'open' }).ops.map((o) => o.value), ['open', null, null]);
  });
});

test('the same again keeps its insides pointing at each other', () => {
  const html = page(`<ul data-marble-id="l" data-marble-field="plans" data-marble-part="x { plans: list of plan }"></ul>`).replace('data-marble-field="plans" data-marble-part="x { plans: list of plan }"', '').replace('<ul data-marble-id="l" >', `<main data-marble-id="m" data-marble-part="x { plans: list of plan }"><ul data-marble-id="l" data-marble-field="plans"><li data-marble-id="p" data-marble-part="plan { name: words; steps: list of step }"><b data-marble-id="n" data-marble-field="name">A</b><ol data-marble-id="s" data-marble-field="steps"><li data-marble-id="s1" data-marble-key="one" data-marble-part="step { next: ref step }"></li><li data-marble-id="s2" data-marble-key="two" data-marble-part="step" data-next="one"></li></ol></li>`).replace('</ul>', '</ul></main>');
  const m = read(html), p = plan(m, { do: 'copy', record: rec(m, 'p') }), box = parseHTML(`<body>${p.ops[0].html}</body>`), [a, b] = box.querySelectorAll('li').filter((x) => x.hasAttribute('data-marble-key'));
  assert.equal(b.getAttribute('data-next'), a.getAttribute('data-marble-key'));
  assert.notEqual(a.getAttribute('data-marble-key'), 'one');
  assert.ok(!/data-marble-id="s1"/.test(p.ops[0].html));
});

test('what an item is given to stand somewhere', () => {
  const m = read(TASKS('x: number')), a = rec(m, 'a'), want = (w) => inPlace(m, a.coll, parse(w), a);
  assert.deepEqual(want('status = doing and who = none'), { status: 'doing', who: null });
  assert.deepEqual(want('status = done'), {});
  assert.deepEqual(want('due = 2027-02-01'), { due: '2027-02-01' });
  assert.equal(want('1 = 2'), null);
});
const parse = (w) => parseDecl(`a { x: b where ${w} }`) && readModel(parseHTML(page(`<p data-marble-id="q" data-marble-part="a { b: list of c; x: b where ${w} }"></p>`))).list[0].records[0].coll.schema.fields.get('x').these.ast;

test('an item moves into another list of its kind', () => {
  const col = (id, items) => `<section data-marble-id="${id}" data-marble-part="col { cards: list of card, most; }"><ul data-marble-id="${id}l" data-marble-field="cards">${items}</ul></section>`.replace(', most;', '');
  const html = page(`<main data-marble-id="m" data-marble-part="board { cols: list of col }"><div data-marble-id="cs" data-marble-field="cols">${col('c1', '<li data-marble-id="k" data-marble-part="card { t: words }"><b data-marble-id="kt" data-marble-field="t">K</b></li>')}${col('c2', '')}</div></main>`);
  const m = read(html), to = m.root.querySelector('[data-marble-id="c2l"]'), p = plan(m, { do: 'move', record: rec(m, 'k'), container: to });
  assert.deepEqual(p.ops, [{ type: 'move', id: 'k', parentId: 'c2l', beforeId: null }]);
  const then = after(m, p);
  assert.equal(collectionOf(then, then.root.querySelector('[data-marble-id="c2l"]')).records.length, 1);
});

test('a change says what it leaned on, where the page has a lock or an act has a when', () => {
  const html = page(`<p data-marble-id="p" data-marble-part="o { qty: number; placed: yes/no; lock: placed 'It has been placed'; do place: placed = yes when qty > 0 }" data-qty="1"></p>`), m = read(html);
  assert.equal(plan(m, { do: 'set', record: rec(m, 'p'), field: 'qty', value: '2' }).ops[0].asks, true);
  assert.equal(plan(m, { do: 'act', record: rec(m, 'p'), act: 'place' }).ops[0].asks, 'p place');
});

test('a value reads like the one that was written', () => {
  const now = '2026-12-31T10:00:00', say = (t, s, v, secs) => sayAs(t, s, v, now, secs);
  for (const [t, s, v, want, secs] of [['date', 'Fri 2 Nov', '2027-01-01', 'Fri 1 Jan'], ['date', 'Today or Fri 2 Nov', '2027-01-01', 'Tomorrow'], ['date', '31/12/2026', '2027-01-05', '05/01/2027'], ['datetime', '3 h ago', '2026-12-31T07:00', '3 h ago'], ['time', '2:05 pm', '09:30', '9:30 am'], ['number', '.500', 0.312, '.312'], ['number', '2nd', 23, '23rd'], ['number', '12.3K', 15640, '15.6K'], ['number', '+1', -4, '-4'], ['number', '●●○', 1, '●○○'], ['toggle', 'Open | Closed', null, 'Closed'], ['duration', '1 h 5 min', 'x', '4 h 29 min', 16140], ['duration', '0:39.4', 'x', '0:39.4', 39.44]]) assert.equal(say(t, s, v, secs), want, `${s} of ${v}`);
  assert.match(badSample('date', '3/4/2026'), /either way/);
  assert.match(badSample('number', 'lots'), /no number/);
});
