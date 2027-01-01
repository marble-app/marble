// The second language (0.4): every part says what it is, on itself. These
// hold the reading, the checking, the gestures, and copy and paste to what
// docs/LANGUAGE.md promises.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseDecl, formatDecl, parseDo, parsePlace } from '../lib/records/decl.js';
import * as M from '../lib/records/node.js';

globalThis.__dpNow = '2026-05-04T10:00';
const TRIP = fs.readFileSync(new URL('./fixtures/trip.html', import.meta.url), 'utf8');
const page = (body) => `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"></head><body data-marble-id="b">${body}</body></html>`;
const codes = (src, level = 'errors') => M.check(src)[level].map((e) => e.code);
const trip = (src) => M.records(src).trip.records[0];

test('a declaration reads into fields, rules and acts, and writes back the same', () => {
  const text = "task { title: words; due: date, default today; status: to-do | 'In review' | done; effort: number, 1 to 5; cost: money, currency EUR, min 0; who: ref person; subs: list of task; late: calc(due < today); must: effort <= 5 \"That's too big\"; do finish: status = done, due = today when effort > 0 }";
  const d = parseDecl(text);
  assert.deepEqual(d.issues, []);
  assert.equal(d.kind, 'task');
  assert.deepEqual([...d.fields.keys()], ['title', 'due', 'status', 'effort', 'cost', 'who', 'subs', 'late']);
  assert.deepEqual(d.fields.get('status').options.map((o) => o.value), ['to-do', 'in-review', 'done']);
  assert.deepEqual([d.fields.get('effort').min, d.fields.get('effort').max], [1, 5]);
  assert.equal(d.rules[0].says, "That's too big");
  assert.deepEqual(d.acts.get('finish').sets, [{ field: 'status', expr: 'done' }, { field: 'due', expr: 'today' }]);
  assert.equal(d.acts.get('finish').when, 'effort > 0');
  const again = parseDecl(formatDecl(d));
  assert.deepEqual(again.issues, []);
  assert.deepEqual([...again.fields], [...d.fields]);
  assert.deepEqual([...again.acts], [...d.acts]);
  assert.equal(formatDecl(again), formatDecl(d));
});

test('a declaration written wrong says what to write', () => {
  const says = (t) => parseDecl(t).issues.join(' ');
  assert.match(says('task { title: text }'), /"text" is not a type; write "words"/);
  assert.match(says('task { who: ref }'), /needs the kind it points at/);
  assert.match(says('task { a: words; a: number }'), /declared twice/);
  assert.match(says('Task { a: words }'), /not a kind's name/);
  assert.match(says('task { must: a > 1 }'), /needs a test and the words/);
  assert.match(says('task { do add: a = 1; a: number }'), /gesture of the language already/);
  assert.match(says('task { a: words, min 3 }'), /for numbers/);
  assert.match(says('task { a: words'), /does not end with "}"/);
});

test('buttons and places read', () => {
  assert.deepEqual(parseDo('add tasks status=doing who="Ada Kim"'), { verb: 'add', args: ['tasks'], values: { status: 'doing', who: 'Ada Kim' }, list: 'tasks' });
  assert.deepEqual(parsePlace('tasks where status = doing'), { name: 'tasks', where: 'status = doing' });
  assert.equal(parsePlace('sum(tasks.cost)'), null);
});

test('the page reads into one part with its lists inside it, and checks clean', () => {
  assert.deepEqual(M.check(TRIP), { errors: [], warnings: [] });
  const t = trip(TRIP);
  assert.equal(t.spent, 150.5);
  assert.equal(t.left, 349.5);
  assert.deepEqual(t.expenses.map((e) => [e.title, e.each]), [['Rooms', 60], ['Lunch', 30.5]]);
  assert.deepEqual(t.crew.map((p) => [p.name, p.owes]), [['Ada', 0], ['Ben', 60]]);
});

test('a value is drawn in the shape of what it was worked out from', () => {
  const m = M.modelOf(TRIP);
  const f = (name) => m.shows.find((s) => s.f.name === name).f;
  assert.deepEqual([f('spent').type, f('spent').currency], ['money', 'EUR']);
  assert.deepEqual([f('each').type, f('owes').type], ['money', 'money']);
  const src = page(`<div data-marble-id="p" data-marble-part="p { a: date; b: date; r: percent; gap: calc(b - a); soon: calc(a + 7); late: calc(b < today); part: calc(if(late, 1, 0)) }" data-a="2026-05-01" data-b="2026-05-03" data-r="12.5">${['gap', 'soon', 'late', 'r'].map((n) => `<output data-marble-id="o${n}" data-marble-field="${n}"></output>`).join('')}</div>`);
  const w = M.modelOf(src);
  const drawn = w.shows.map((s) => (s.f.ast ? M.formatWorked(M.calc(w, s.f.ast, s.rec), s.f, w) : M.display(s.f, s.rec.values[s.f.name], w)));
  assert.deepEqual(drawn, ['2', new Date().getFullYear() === 2026 ? 'May 8' : 'May 8, 2026', 'Yes', '12.5%']);
});

test('gestures land as ops on the element that holds the value', () => {
  const set = M.change(TRIP, { do: 'set', record: { id: 'e1' }, values: { amount: '90', split: 1, title: 'Two rooms' } });
  assert.deepEqual(set.ops.map((o) => [o.type, o.id, o.name ?? o.text]), [['setAttr', 'e1', 'data-amount'], ['setAttr', 'e1', 'data-split'], ['setText', 'e1-t', 'Two rooms']]);
  assert.equal(trip(set.source).expenses[0].title, 'Two rooms');
  const act = M.change(TRIP, { do: 'act', record: { id: 'e1' }, act: 'settle' });
  assert.deepEqual(act.ops.map((o) => [o.name, o.value]), [['data-settled', ''], ['data-settled-on', '2026-05-04']]);
  assert.equal(M.change(TRIP, { do: 'cycle', record: { id: 'e1' }, field: 'split', through: [1, 2] }).ops[0].value, '1');
  assert.deepEqual(M.change(TRIP, { do: 'down', record: { id: 'e1' } }).ops, [{ type: 'move', id: 'e1', parentId: 'expenses', beforeId: 'exp-t' }]);
  assert.ok(M.change(TRIP, { do: 'up', record: { id: 'e1' } }).unchanged);
});

test('every gesture undoes to the file it started from', () => {
  for (const g of [
    { do: 'set', record: { id: 'e1' }, values: { amount: 90, title: 'X', 'paid-by': 'ben' } },
    { do: 'act', record: { id: 'e1' }, act: 'settle' },
    { do: 'add', collection: 'expenses', values: { title: 'Tram', amount: 4 } },
    { do: 'remove', record: { id: 'e1' } },
    { do: 'down', record: { id: 'e1' } },
    { do: 'toggle', record: { id: 'e2' }, field: 'settled' },
  ]) {
    const p = M.change(TRIP, g);
    assert.ok(p.ops.length, g.do);
    assert.deepEqual(M.records(undo(p)), M.records(TRIP), g.do);
  }
});
import { applyOps } from '../server/patcher.js';
const undo = (p) => applyOps(p.source, p.undo);

test('a change that would break what the part says must hold is refused, in its words', () => {
  const says = (g) => M.change(TRIP, g).says;
  assert.equal(says({ do: 'set', record: { id: 'e1' }, field: 'amount', value: 301 }), 'Over the limit for one expense');
  assert.equal(says({ do: 'set', record: { id: 'trip' }, field: 'budget', value: 100 }), 'Over the budget for this trip');
  assert.equal(says({ do: 'add', collection: 'expenses', values: { amount: 400 } }), 'Over the budget for this trip');
  assert.equal(says({ do: 'set', record: { id: 'e1' }, field: 'split', value: 9 }), 'Split goes from 1 to 4');
  assert.equal(says({ do: 'set', record: { id: 'e1' }, field: 'amount', value: -4 }), 'Amount is at least €0');
  assert.equal(says({ do: 'set', record: { id: 'e1' }, field: 'settled-on', value: '2026-01-01' }), 'Settled on is locked');
  assert.match(says({ do: 'set', record: { id: 'e1' }, field: 'each', value: 1 }), /worked out/);
  const free = M.change(TRIP, { do: 'set', record: { id: 'e1' }, field: 'amount', value: 0 }).source;
  assert.equal(M.change(free, { do: 'act', record: { id: 'e1' }, act: 'settle' }).says, 'Settle needs Amount over €0');
});

test('a value nobody has given yet does not break a rule, for the checker as for a change', () => {
  const rent = (amount) => `<body data-marble-id="b"><p data-marble-id="p" data-marble-part="bill { amount: money; must: amount <= 2500 'Check the amount' }"${amount}></p></body>`;
  assert.deepEqual(M.check(rent('')).warnings, []);
  assert.match(M.check(rent(' data-amount="18500"')).warnings.map((w) => w.msg).join(), /Check the amount/);
});

test('a new item declares itself in full and starts from its defaults', () => {
  const p = M.change(TRIP, { do: 'add', collection: 'expenses', values: { title: 'Tram', 'paid-by': 'ben' } });
  assert.match(p.ops[0].html, /^<li data-marble-part="expense \{ title: words;/);
  const e = trip(p.source).expenses[2];
  assert.deepEqual([e.title, e.on, e.split, e['paid-by']], ['Tram', '2026-05-04', '1', 'ben']);
  assert.deepEqual(M.check(p.source).errors, []);
});

test('what an author writes wrong is said, once, where it is', () => {
  const t = 'task { title: words; status: to-do | done }';
  const li = (attrs, inner = '<span data-marble-id="t1" data-marble-field="title">A</span>') => `<li data-marble-id="i1" ${attrs}>${inner}</li>`;
  const list = (items) => page(`<section data-marble-id="s" data-marble-part="project { tasks: list of task }"><ul data-marble-id="u" data-marble-field="tasks">${items}</ul></section>`);
  assert.deepEqual(codes(list(li(`data-marble-part="${t}" data-status="to-do"`))), []);
  assert.deepEqual(codes(list(li(`data-marble-part="${t}" data-status="later"`))), ['value-form']);
  assert.deepEqual(codes(list(li(`data-marble-part="${t}" data-owner="Ada"`))), ['undeclared']);
  assert.deepEqual(codes(list(li(`data-marble-part="${t}"`, '<output data-marble-id="o" data-marble-field="owner"></output>'))), ['undeclared']);
  assert.deepEqual(codes(list(li(`data-marble-part="${t}"`, '<span data-marble-id="t1" data-marble-field="title">A</span><output data-marble-id="o" data-marble-field="status">to-do</output>'))), ['written-twice']);
  assert.deepEqual(codes(list(li(`data-marble-part="${t}"`, '<span data-marble-id="t1" data-marble-field="title">A</span><button data-marble-id="x" data-marble-do="finish">Done</button>'))), ['do']);
  assert.deepEqual(codes(list(`${li(`data-marble-part="${t}"`)}<li data-marble-id="i2" data-marble-part="task { title: words }"><span data-marble-id="t2" data-marble-field="title">B</span></li>`)), ['kind-differs']);
  assert.deepEqual(codes(list(li(`data-marble-part="${t}" data-marble-hold="tight" data-marble-fit="line full"`))), ['hold', 'fit']);
  assert.deepEqual(codes(page('<p data-marble-id="p" data-marble-part="note { text: words }"><span data-marble-id="q" data-marble-field="text">x</span></p>')), []);
});

test('columns are one list placed by value, and a value moves the item', () => {
  const T = 'task { title: words; status: to-do | done }';
  const item = (id, s) => `<li data-marble-id="${id}" data-marble-part="${T}" data-status="${s}"><span data-marble-id="${id}t" data-marble-field="title">${id}</span></li>`;
  const src = page(`<section data-marble-id="s" data-marble-part="board { tasks: list of task }"><ul data-marble-id="todo" data-marble-field="tasks where status = to-do">${item('a', 'to-do')}${item('c', 'to-do')}</ul><ul data-marble-id="done" data-marble-field="tasks where status = done">${item('b', 'done')}</ul></section>`);
  assert.deepEqual(M.check(src).errors, []);
  assert.deepEqual(M.records(src).board.records[0].tasks.map((t) => t.id), ['a', 'c', 'b']);
  const p = M.change(src, { do: 'set', record: { id: 'a' }, field: 'status', value: 'done' });
  assert.deepEqual(p.ops.map((o) => [o.type, o.parentId ?? o.value]), [['setAttr', 'done'], ['move', 'done']]);
  const back = M.change(p.source, { do: 'move', record: { id: 'a' }, before: { id: 'c' }, container: 'todo' });
  assert.deepEqual(back.ops.map((o) => [o.type, o.value ?? o.beforeId]), [['setAttr', 'to-do'], ['move', 'c']]);
});

test('any element copies on its own, and keeps the values it shows', () => {
  for (const id of ['trip', 'name', 'head-p', 'o-spent', 'i-budget', 'crew', 'ada', 'ada-n', 'ada-o', 'expenses', 'e1', 'e1-t', 'e1-a', 'e1-e', 'e1-p', 'e1-s']) {
    const c = M.copy(TRIP, id, { from: 'Lisbon' });
    assert.deepEqual(c.check.errors, [], `${id}: ${JSON.stringify(c.check.errors)}`);
    assert.doesNotMatch(c.html, /data-marble-id=/, id);
    assert.match(c.html, /^<[a-z0-9]+[^>]*data-marble-part="[a-z]+ \{/, `${id} says what it is`);
    const pasted = M.paste(page(''), c.html, { parent: 'b' }, { runtime: false });
    assert.deepEqual(M.check(pasted.source).errors, [], id);
  }
});

test('a copied item is itself: nothing around it, its own rules and acts, refs as they read', () => {
  const c = M.copy(TRIP, 'e1');
  assert.equal(c.wrapped, null);
  assert.match(c.html, /^<li /);
  const alone = M.paste(page(''), c.html, { parent: 'b' }, { runtime: false });
  const rec = Object.values(M.records(alone.source))[0].records[0];
  assert.deepEqual([rec.title, rec.amount, rec.each, rec['paid-by']], ['Rooms', '120', 60, 'ada']);
  // Who paid is still one of the same people, so it can still be changed.
  assert.match(c.html, /paid-by: ada \| ben, or none/);
  assert.equal(M.change(alone.source, { do: 'set', record: { id: rec.id }, field: 'amount', value: 301 }).says, 'Over the limit for one expense');
  assert.equal(M.change(alone.source, { do: 'act', record: { id: rec.id }, act: 'settle' }).ops.length, 2);
  // Changing the copy changes nothing where it came from.
  assert.equal(trip(TRIP).expenses[0].amount, '120');
});

test('a total copied without its list keeps the total it showed', () => {
  const c = M.copy(TRIP, 'o-spent');
  assert.match(c.html, /trip \{ spent: money, currency EUR \}/);
  assert.match(c.html, /data-spent="150\.5"/);
  assert.ok(c.settled.some((s) => s.what === 'trip › spent' && s.now === '€150.50'));
});

test('a copy pasted into a list of its kind joins it, and its names find their people again', () => {
  const p = M.paste(TRIP, M.copy(TRIP, 'e1').html, { parent: 'expenses', before: 'e2' }, { runtime: false });
  assert.equal(p.joined, 'trip/expenses');
  const t = trip(p.source);
  assert.deepEqual(t.expenses.map((e) => [e.title, e['paid-by']]), [['Rooms', 'ada'], ['Rooms', 'ada'], ['Lunch', 'ben']]);
  assert.equal(t.spent, 270.5);
  assert.deepEqual(M.check(p.source).errors, []);
  assert.equal(M.paste(TRIP, M.copy(TRIP, 'e1').html.replace('data-amount="120"', 'data-amount="299"').replace('data-amount="299"', 'data-amount="290"'), { parent: 'expenses' }, { runtime: false }).refused, false);
  // One that would break the trip's own rule does not get in.
  const over = M.change(TRIP, { do: 'set', record: { id: 'trip' }, field: 'budget', value: 200 }).source;
  assert.equal(M.paste(over, M.copy(TRIP, 'e1').html, { parent: 'expenses' }, { runtime: false }).says, 'Over the budget for this trip');
});

test('a part of another kind goes beside a list, never into it', () => {
  const p = M.paste(TRIP, M.copy(TRIP, 'ada').html, { parent: 'expenses' }, { runtime: false });
  assert.equal(p.ops[0].parentId, 'trip');
  assert.equal(trip(p.source).expenses.length, 2);
  assert.deepEqual(M.check(p.source).errors, []);
});

test('several items copy as a list of them', () => {
  const m = M.modelOf(TRIP);
  const els = ['e2', 'e1'].map((id) => m.root.querySelector(`[data-marble-id="${id}"]`));
  const c = M.copyOut(m, els);
  assert.match(c.html, /^<div data-marble-part="expenses \{ expenses: list of expense \}"/);
  assert.equal((c.html.match(/<li /g) || []).length, 3); // two, and the one a new item comes from
  assert.deepEqual(c.check.errors, []);
});

test('a table row brings a table, and joins another table as a row', () => {
  const R = 'row { name: words; n: number }';
  const table = (rows) => page(`<div data-marble-id="p" data-marble-part="sheet { rows: list of row }"><table data-marble-id="t"><tbody data-marble-id="tb" data-marble-field="rows">${rows}</tbody></table></div>`);
  const row = (id, n) => `<tr data-marble-id="${id}" data-marble-part="${R}" data-n="${n}"><td data-marble-id="${id}a" data-marble-field="name">${id}</td><td data-marble-id="${id}b"><output data-marble-id="${id}c" data-marble-field="n"></output></td></tr>`;
  const c = M.copy(table(row('x', 1) + row('y', 2)), 'x');
  assert.match(c.html, /^<table [^>]*data-marble-part="rows \{ rows: list of row \}"/);
  assert.deepEqual(c.check.errors, []);
  const p = M.paste(table(row('z', 3)), c.html, { parent: 'tb' }, { runtime: false });
  assert.deepEqual(M.records(p.source).sheet.records[0].rows.map((r) => r.name), ['z', 'x']);
});

test('an answer is one piece of the page, with its parts working and its words escaped', () => {
  const answer = 'Each of you pays less if **three** share.\n\n<aside data-marble-part="split { people: number, 1 to 8; total: money; each: calc(total / people) }" data-people="2" data-total="90"><output data-marble-field="each"></output><script>alert(1)</script></aside>\n\n- one <b>two</b>\n- three';
  const html = M.replyHTML(answer, { from: 'claude', at: '2026-05-04T10:00' });
  assert.match(html, /<p>Each of you pays less if <strong>three<\/strong> share\.<\/p>/);
  assert.match(html, /<li>one &lt;b&gt;two&lt;\/b&gt;<\/li>/);
  const p = M.paste(TRIP, html, { parent: 'b' }, { runtime: false });
  assert.doesNotMatch(p.source, /alert\(1\)/);
  assert.equal(p.safety.stripped, 1);
  assert.deepEqual(M.check(p.source).errors, []);
  const split = Object.entries(M.records(p.source)).find(([k]) => k.endsWith('split'))[1].records[0];
  assert.equal(split.each, 45);
  assert.equal(p.ops.length, 1);
  assert.equal(M.splitReply('```marble\n<div data-marble-part="a { x: number }"></div>\n```')[0].part, '<div data-marble-part="a { x: number }"></div>');
  assert.equal(M.splitReply('<div data-marble-part="a { x: number }">never closed')[0].broken, true);
});

test('one declaration goes to every part of its kind', () => {
  const next = 'person { name: words; phone: string; owes: calc(sum(expenses.each where paid-by != parent.key and split = 2)) }';
  const d = M.declare(TRIP, next);
  assert.equal(d.changed, 3);
  assert.deepEqual(d.ops.map((o) => o.type), ['setAttr', 'setAttr', 'setInner']);
  assert.deepEqual(M.check(d.source).errors, []);
  assert.match(M.declare(TRIP, 'person { name: text }').says, /write "words"/);
});

test('both spellings live in one file', () => {
  const v1 = '<ul data-marble-id="old" data-marble-records="todos"><li data-marble-id="o1" data-marble-record data-done=""><span data-marble-id="o1t" data-marble-field="title">Old</span></li></ul><script data-marble-id="osc" type="application/json" data-marble-schema="todos">{"fields":{"title":"text","done":"toggle"}}</script>';
  const src = TRIP.replace('</main>', `</main>${v1}`);
  assert.deepEqual(M.check(src), { errors: [], warnings: [] });
  assert.equal(M.records(src).todos.records[0].done, true);
  assert.equal(trip(src).spent, 150.5);
});

test('plain words typed in a field that takes bold are filed as they read', () => {
  const html = page('<ul data-marble-id="l"><li data-marble-part="note { words: rich }" data-marble-id="n"><p data-marble-field="words" data-marble-id="w">Milk &amp; eggs</p></li></ul>');
  for (const typed of ['Bread &amp; butter', 'Milk&nbsp; now', 'a &lt;b&gt; c', 'Bread &amp; <b>butter</b>']) {
    const out = M.change(html, { do: 'set', record: { id: 'n' }, field: 'words', value: typed, from: 'Milk &amp; eggs', since: 'Milk &amp; eggs', markup: true });
    assert.equal(out.refused, false, out.says);
    assert.ok(out.source.replace(/\u00a0/g, '&nbsp;').includes(`data-marble-id="w">${typed}<`), out.source);
    assert.equal(M.change(out.source, { do: 'set', record: { id: 'n' }, field: 'words', value: 'Milk &amp; eggs', from: typed, markup: true }).source, html);
  }
  // Said by a script or an agent, a "&" is a "&".
  assert.ok(M.change(html, { do: 'set', record: { id: 'n' }, field: 'words', value: 'Bread & butter' }).source.includes('>Bread &amp; butter<'));
});
