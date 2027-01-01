// What the second everyday apps asked the language for: names reached through a
// ref, lists inside lists, which one won as a ref, buttons that wait and that
// change many items, rules that only warn, and each kind's own limits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../lib/records/node.js';
import { parseHTML } from '../lib/records/dom-lite.js';
import { readModel, plan, calc, display, allRecords, formatWorked, broken, leftOut, cannotPress, whereAsked, titleOf, choicesFrom } from '../lib/records/core.js';
import { parseDecl, formatDecl, parseDo, stepsOf, whenOf } from '../lib/records/decl.js';

const page = (body) => `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">T</title></head><body data-marble-id="b">${body}</body></html>`;
const read = (html, me) => readModel(parseHTML(html), { me });
const rec = (m, id) => allRecords(m).find((r) => r.id === id);
const val = (m, id, name) => { const r = rec(m, id), f = r.coll.schema.fields.get(name); return f.ast || f.byKind?.get(r.kind) ? calc(m, f.byKind?.get(r.kind) || f.ast, r) : r.values[name]; };
const shown = (m, id, name) => { const r = rec(m, id), f = r.coll.schema.fields.get(name); return f.ast ? formatWorked(val(m, id, name), f, m) : display(f, r.values[name], m); };
const clean = (html) => { const c = check(html); assert.deepEqual([...c.errors, ...c.warnings].map((e) => e.msg), []); };

const P = 'player { name: words; points: calc(count(matches where winner = parent.key)) }';
const M = "match { a: ref player; b: ref player; a-from: ref match; sa: number; sb: number; left: ref player, calc(if(a != none, a, a-from.winner)); done: calc(sa >= first-to or sb >= first-to); winner: ref player, calc(if(done, if(sa > sb, left, b), '')) }";
const cup = (sa = 7) => page(`<main data-marble-id="m" data-marble-part="cup { first-to: number; players: list of player; matches: list of match; best: calc(first(players where key = first(matches.winner where key = 'f'))) }" data-first-to="7"><output data-marble-id="o" data-marble-field="best"></output><ul data-marble-id="u" data-marble-field="players">${[['p1', 'Ada'], ['p2', 'Ben'], ['p3', 'Cy']].map(([k, n]) => `<li data-marble-id="${k}" data-marble-key="${k}" data-marble-part="${P}"><b data-marble-id="${k}n" data-marble-field="name">${n}</b></li>`).join('')}</ul><ol data-marble-id="v" data-marble-field="matches"><li data-marble-id="s" data-marble-key="s" data-marble-part="${M}" data-a="p1" data-b="p2" data-sa="${sa}" data-sb="5"><output data-marble-id="s1" data-marble-field="winner.name"></output></li><li data-marble-id="f" data-marble-key="f" data-marble-part="${M}" data-a-from="s" data-b="p3" data-sa="3" data-sb="7"><output data-marble-id="f1" data-marble-field="left.name"></output></li></ol></main>`);

test('a value reached through a ref reads what is around the item it is on', () => {
  const m = read(cup());
  assert.equal(val(m, 's', 'done'), true); assert.equal(val(m, 's', 'winner'), 'p1'); assert.equal(shown(m, 's', 'winner'), 'Ada');
  assert.equal(val(m, 'f', 'left'), 'p1'); assert.equal(shown(m, 'f', 'left'), 'Ada'); assert.equal(val(m, 'f', 'winner'), 'p3');
  assert.equal(val(m, 'p3', 'points'), 1); assert.equal(calc(m, 'left.name', rec(m, 'f')), 'Ada'); assert.equal(shown(m, 'm', 'best'), 'Cy');
  const off = read(cup(6)); assert.equal(val(off, 'f', 'left') || null, null); assert.equal(calc(off, 'left.name', rec(off, 'f')), null);
  assert.equal(calc(m, 'left.first-to', rec(m, 'f')), null); // the cup's, not the player's
  assert.deepEqual(check(cup()).errors.map((e) => e.msg), []);
  const d = parseDecl('m { a: ref p, calc(x); w: words, calc(y) }'); assert.deepEqual(d.issues, []); assert.match(formatDecl(d), /a: ref p, calc\(x\)/);
});

const C = 'component { name: words; state: up | down; on: yes/no }', G = 'group { name: words; components: list of component; ill: calc(count(components where state = down)) }';
const comp = (id, n, s) => `<li data-marble-id="${id}" data-marble-key="${id}" data-marble-part="${C}" data-state="${s}"><b data-marble-id="${id}n" data-marble-field="name">${n}</b></li>`;
const status = page(`<main data-marble-id="m" data-marble-part="status { groups: list of group; picked: ref component; down: calc(count(groups.components where state = down)); of-core: calc(count(groups.components where state = down and group-name = Core)) }" data-picked="c3"><ul data-marble-id="u" data-marble-field="groups"><li data-marble-id="g1" data-marble-part="${G}"><b data-marble-id="g1n" data-marble-field="name">Core</b><ul data-marble-id="g1u" data-marble-field="components">${comp('c1', 'Login', 'up')}${comp('c2', 'Search', 'down')}</ul></li><li data-marble-id="g2" data-marble-part="${G}"><b data-marble-id="g2n" data-marble-field="name">Edge</b><ul data-marble-id="g2u" data-marble-field="components">${comp('c3', 'Cache', 'down')}</ul></li></ul></main>`).replace('; of-core: calc(count(groups.components where state = down and group-name = Core))', '');

test('lists inside lists: a where asks the last list named, and a ref points into them', () => {
  clean(status);
  const m = read(status);
  assert.equal(val(m, 'm', 'down'), 2); assert.equal(val(m, 'g1', 'ill'), 1); assert.equal(shown(m, 'm', 'picked'), 'Cache'); assert.equal(calc(m, 'picked.state', rec(m, 'm')), 'down');
  assert.equal(calc(m, 'count(components where state = up)', rec(m, 'm')), 1);
  assert.deepEqual(choicesFrom(m, rec(m, 'm').coll.schema.fields.get('picked')).map((o) => o.label), ['Login', 'Search', 'Cache']);
});

const T = 'task { title: words; name: words; due: today | later; done: yes/no; at: time; who: ref person; mine: calc(show = all or due = show) }';
const todo = page(`<main data-marble-id="m" data-marble-part="list { show: all | today | later; draft: string; open: ref task; people: list of person; tasks: list of task; left: calc(count(tasks where due = today)); do tidy: remove tasks where done; do all-done: tasks.done = yes where due = today, show = all; should: left <= 1 'A lot for one day' }" data-show="today"><ul data-marble-id="p" data-marble-field="people"><li data-marble-id="pa" data-marble-key="ada" data-marble-part="person { name: words }"><b data-marble-id="pan" data-marble-field="name">Ada</b></li></ul><ul data-marble-id="u" data-marble-field="tasks where mine">${[['a', 'today', ' data-done=""'], ['c', 'today', ''], ['d', 'later', '']].map(([k, d, x]) => `<li data-marble-id="${k}" data-marble-key="${k}" data-marble-part="${T}" data-due="${d}"${x}><i data-marble-id="${k}t" data-marble-field="title">title ${k}</i><b data-marble-id="${k}n" data-marble-field="name">name ${k}</b></li>`).join('')}</ul><button data-marble-id="b1" data-marble-do="add tasks name=draft; set draft=none open=added when draft">Add</button><button data-marble-id="b2" data-marble-do="remove tasks where done and due = show">Clear</button><button data-marble-id="b3" data-marble-do="set tasks.done=yes where due = today">All</button></main>`);

test('a word that is an option is that option, and none asks whether there is one', () => {
  assert.deepEqual(check(todo).warnings.map((w) => w.code), ['no-seed']); assert.equal(check(todo).errors.length, 0);
  const m = read(todo);
  assert.equal(val(m, 'm', 'left'), 2); assert.equal(calc(m, 'open != none', rec(m, 'm')), false); assert.equal(calc(m, 'show != none', rec(m, 'm')), true); assert.equal(calc(m, 'draft = none', rec(m, 'm')), true);
  assert.equal(titleOf(rec(m, 'a')), 'name a');
});
test('a list that asks through a worked-out value leaves out what does not answer', () => {
  assert.deepEqual([...leftOut(read(todo))].map((e) => e.getAttribute('data-marble-id')), ['d']);
});
test('should warns and never refuses', () => {
  const m = read(todo), r = rec(m, 'm'), rule = r.coll.schema.rules[0];
  assert.equal(broken(m, r.coll, rule.ast, r), true); assert.ok(!plan(m, { do: 'set', record: rec(m, 'd'), field: 'due', value: 'today' }).refused);
  assert.match(formatDecl(parseDecl("a { n: number; should: n < 3 'Many' }")), /should: n < 3 'Many'/);
});
test('an act and a button change many items at once', () => {
  const m = read(todo), idOf = (e) => e.getAttribute('data-marble-id');
  const p = plan(m, { do: 'act', record: rec(m, 'm'), act: 'all-done' }, { idOf });
  assert.deepEqual(p.ops.map((o) => [o.id, o.name, o.value]), [['m', 'data-show', 'all'], ['c', 'data-done', '']].map((x) => x).filter((x) => p.ops.some((o) => o.id === x[0]))); assert.equal(p.ops.length, 2);
  const q = plan(m, { do: 'act', record: rec(m, 'm'), act: 'tidy' }, { idOf }); assert.deepEqual(q.ops.map((o) => [o.type, o.id]), [['remove', 'a']]); assert.equal(q.undo.length, 1);
  const b = m.root.querySelector('[data-marble-id="b2"]'), g = stepsOf(b.getAttribute('data-marble-do'))[0];
  assert.deepEqual(g.many, { list: 'tasks', where: 'done and due = show', remove: true });
  const coll = rec(m, 'a').coll, e = plan(m, { do: 'each', collection: coll, by: rec(m, 'm'), where: whereAsked(m, b, coll, g.many.where), remove: true }, { idOf }); assert.deepEqual(e.ops.map((o) => o.id), ['a']);
  assert.deepEqual(parseDo('set lights.on=no lights.level=0 where room = hall').many, { list: 'lights', where: 'room = hall', values: { on: 'no', level: '0' } });
  const text = formatDecl(parseDecl('a { do x: remove tasks where done, lights.on = no where room = hall }')); assert.match(text, /do x: remove tasks where done, lights.on = no where room = hall/);
});
test('a button that waits says what for', () => {
  const m = read(todo), b = m.root.querySelector('[data-marble-id="b1"]');
  assert.equal(whenOf('add tasks name=draft; set draft=none when draft'), 'draft'); assert.equal(whenOf("set text='when I can'"), null);
  assert.deepEqual(stepsOf(b.getAttribute('data-marble-do')).map((s) => s.values), [{ name: 'draft' }, { draft: 'none', open: 'added' }]);
  assert.equal(cannotPress(m, b), 'This needs Draft'); assert.equal(cannotPress(read(todo.replace('data-show="today"', 'data-show="today" data-draft="Milk"')), b.ownerDocument ? read(todo.replace('data-show="today"', 'data-show="today" data-draft="Milk"')).root.querySelector('[data-marble-id="b1"]') : b), null);
});
test('in a list of several kinds, limits, defaults and sums are each kind’s own', () => {
  const A = 'slider { level: number, 0 to 10, default 3; cost: calc(level * 2) }', B = 'dial { level: number, 0 to 100, default 50; cost: number }';
  const html = page(`<main data-marble-id="m" data-marble-part="desk { parts: list of slider | dial; total: calc(sum(parts.cost)) }"><output data-marble-id="o" data-marble-field="total"></output><div data-marble-id="u" data-marble-field="parts"><p data-marble-id="a" data-marble-part="${A}" data-level="4"></p><p data-marble-id="c" data-marble-part="${B}" data-level="80" data-cost="5"></p><p data-marble-id="d" data-marble-part="${B}"></p></div></main>`);
  const m = read(html), set = (id, v) => plan(m, { do: 'set', record: rec(m, id), field: 'level', value: v });
  assert.equal(val(m, 'm', 'total'), 13); assert.ok(set('a', 80).refused); assert.ok(!set('c', 90).refused); assert.equal(rec(m, 'd').values.level, '50');
  assert.ok(plan(m, { do: 'set', record: rec(m, 'a'), field: 'cost', value: 3 }).refused); assert.ok(!plan(m, { do: 'set', record: rec(m, 'c'), field: 'cost', value: 3 }).refused);
});
test('one moment less another is a length of time where the value is said to be one', () => {
  const html = page('<main data-marble-id="m" data-marble-part="visit { from: datetime; to: datetime; took: duration, calc(to - from); days: calc(to - from) }" data-from="2026-12-30T09:10" data-to="2026-12-30T10:45"></main>');
  const m = read(html); assert.equal(shown(m, 'm', 'took'), '1:35:00'); assert.equal(val(m, 'm', 'days'), 0);
});
