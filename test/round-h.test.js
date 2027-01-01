// What the fifth round of everyday apps asked for: an item says only its values,
// lengths of time are written as people write them, things happen by themselves,
// and a list, a ref and a row mean the same wherever they are read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from '../lib/records/dom-lite.js';
import { readModel, plan, allRecords, calc, withOps, seenIn, due, unstarted, formatWorked } from '../lib/records/core.js';
import { parseDecl, formatDecl, readAs } from '../lib/records/decl.js';
import { sayAs } from '../lib/records/as.js';
import { inFull, check } from '../lib/records/node.js';

const page = (body) => `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">T</title></head><body data-marble-id="b">${body}</body></html>`;
const ids = (h) => { let i = 0; return h.replace(/<([a-z]\w*)(?![^>]*data-marble-id)(?=[^>]*>)/gi, (m) => `${m} data-marble-id="x${i++}"`); };
const read = (html, me) => readModel(parseHTML(html), { me });
const rec = (m, id) => allRecords(m).find((r) => r.id === id);
const worth = (m, id, n) => { const r = rec(m, id); return calc(m, r.coll.schema.fields.get(n).ast, r); };
const shows = (m, id, n) => { const r = rec(m, id), f = r.coll.schema.fields.get(n); return formatWorked(calc(m, f.ast, r), f, m); };
const after = (m, p) => readModel(withOps(m.root, p.ops), { me: m.me });
const said = (html) => { const c = check(html); return [...c.errors, ...c.warnings].map((e) => e.msg); };
const at = (when, fn) => { const was = globalThis.__dpNow; globalThis.__dpNow = when; try { return fn(); } finally { globalThis.__dpNow = was; } };
const one = (decl, attrs = '') => page(`<p data-marble-id="p" data-marble-part="a { ${decl} }" ${attrs}></p>`);
const ops = (p) => p.ops.map((o) => [o.id, o.name, o.value]);

const BOARD = page(`<main data-marble-part="home { columns: list of column; n: calc(count(columns.cards)) }">
<div data-marble-field="columns">
  <section data-marble-part="column" data-marble-key="todo" data-name="To do">
    <article data-marble-part="card" data-points="3" data-done="">Fix the <b>seat</b> map</article>
    <article data-marble-part="card" data-title="Other" data-points="1" class="mine"></article>
  </section>
  <section data-marble-part="column">Doing</section>
  <template><section class="col" data-marble-part="column { name: words; cards: list of card }"><h2 data-marble-field="name"></h2>
    <div data-marble-field="cards"><template><article class="card" data-marble-part="card { title: rich; points: number; done: yes/no }"><p data-marble-field="title"></p><input type="number" data-marble-field="points"></article></template></div>
    <button data-marble-do="add cards">Add</button></section></template>
</div></main>`);

test('an item that says only its values is written out from its template', () => {
  const full = inFull(BOARD);
  assert.equal(inFull(full), full, 'and once');
  assert.match(full, /<article [^>]*data-points="3"[^>]*><p [^>]*data-marble-field="title"[^>]*>Fix the <b>seat<\/b> map<\/p><input/);
  assert.match(full, /class="(?:mine card|card mine)"/, 'with the classes of both');
  assert.ok(!/data-title=/.test(full), 'its words are where its words go');
  assert.match(full, />Doing<\/h2>[\s\S]*?<button data-marble-do="add cards">Add<\/button>/);
  assert.equal(full.split('<template').length, BOARD.split('<template').length + 2, 'each column has what makes a card');
  assert.deepEqual(said(ids(full)), []);
  const m = read(ids(full));
  assert.equal(allRecords(m).filter((r) => r.kind === 'card' || r.coll.kind === 'card').length, 2);
});

test('what HTML needs round an item is not part of it, and loose words in a row are told of', () => {
  const list = (item) => page(`<main data-marble-id="m" data-marble-part="club { people: list of person }"><ul data-marble-id="l" data-marble-field="people">${item}<template><li data-marble-part="person { name: words; picks: list of pick }"><b data-marble-field="name"></b><ol data-marble-field="picks"><template><li data-marble-part="pick { who: string }"><output data-marble-field="who"></output></li></template></ol></li></template></ul></main>`);
  const full = ids(inFull(list('<li data-marble-id="a" data-marble-part="person">Ann<ol><li data-marble-id="p1" data-marble-part="pick" data-who="x"></li><li data-marble-part="pick" data-who="y"></li></ol></li>')));
  assert.deepEqual(said(full), []);
  assert.deepEqual(rec(read(full), 'a').sub.picks.records.map((r) => r.values.who), ['x', 'y']);
  assert.equal(rec(read(full), 'a').values.name, 'Ann');
  assert.match(said(list('<li data-marble-id="a" data-marble-part="person">Ann<li data-marble-id="p1" data-marble-part="pick" data-who="x"></li></li>')).join(), /put those in an <ol>/);
  const row = (tr) => page(`<main data-marble-id="m" data-marble-part="t { ps: list of p }"><table data-marble-id="tt"><tbody data-marble-id="tb" data-marble-field="ps">${tr}<template><tr data-marble-part="p { name: words; n: number }"><th data-marble-field="name"></th><td><output data-marble-field="n"></output></td></tr></template></tbody></table></main>`);
  assert.deepEqual(said(row('<tr data-marble-id="r" data-marble-part="p" data-name="Ann" data-n="3"></tr>')), []);
  assert.match(said(row('<tr data-marble-id="r" data-marble-part="p" data-n="3">Ann</tr>')).join(), /"Ann" stand loose in a <tr>/);
});

test('an item that has an inside of its own is left as it is', () => {
  const html = page(`<ul data-marble-part="l { xs: list of x }"><li></li></ul>`).replace('<ul data-marble-part="l { xs: list of x }"><li></li></ul>', `<main data-marble-part="l { xs: list of x }"><ul data-marble-field="xs"><li data-marble-part="x"><em data-marble-field="name">Mine</em> beside</li><template><li data-marble-part="x { name: words }"><b data-marble-field="name"></b></li></template></ul></main>`);
  assert.match(inFull(html), /<em data-marble-field="name">Mine<\/em> beside<\/li>/);
});

test('a list may be declared around the parts that show it', () => {
  const html = ids(page(`<main data-marble-id="m" data-marble-part="home { columns: list of column; cards: list of card; top: ref card, calc(first(cards)) }">
<p data-marble-field="top"><template><b data-marble-field="title"></b></template></p>
<div data-marble-field="columns"><section data-marble-part="column { name: words; n: calc(count(cards where stage = parent.key)) }" data-marble-id="c1" data-marble-key="todo"><h2 data-marble-field="name">To do</h2><div data-marble-field="cards where stage = parent.key"><article data-marble-part="card { title: words; points: number; stage: ref column }" data-marble-id="k1" data-points="3" data-stage="todo"><p data-marble-field="title">Fix</p></article></div></section>
<section data-marble-part="column" data-marble-id="c2" data-marble-key="done"><h2 data-marble-field="name">Done</h2><div data-marble-field="cards where stage = parent.key"></div></section></div></main>`));
  assert.deepEqual(said(html), []);
  const m = read(html);
  assert.equal(worth(m, 'c1', 'n'), 1);
  const p = plan(m, { do: 'set', record: rec(m, 'k1'), field: 'stage', value: 'done' });
  assert.ok(p.ops.some((o) => o.type === 'move'), 'and it goes to the column that shows it');
  assert.deepEqual(m.views.map((v) => seenIn(m, v).map((r) => r.id)), [['k1']]);
});

test('lengths of time are read as they are written', () => {
  const m = read(one('left: duration; under: yes/no, calc(left < 25:00); more: duration, calc(left + 5:00); far: duration, calc(left + 1:30:00); over: yes/no, calc(left > 1:30:00); same: yes/no, calc(left = 20:00); next: duration, calc(if(over, 5:00, 25:00)); ends: datetime, calc(now + left); plain: duration', 'data-left="20:00" data-plain="90"'));
  at('2027-01-01T10:00:00', () => {
    assert.deepEqual(['under', 'over', 'same'].map((n) => worth(m, 'p', n)), [true, false, true]);
    assert.deepEqual(['more', 'far', 'next', 'ends'].map((n) => shows(m, 'p', n)), ['25:00', '1:50:00', '25:00', shows(m, 'p', 'ends')]);
    assert.equal(worth(m, 'p', 'ends'), '2027-01-01T10:20:00');
  });
  assert.deepEqual(said(one('left: duration', 'data-left="90"')), [], 'plain seconds are a length too');
});

test('what is missing can be said in words', () => {
  assert.deepEqual(readAs("now-on.next.title or 'The end'"), { rest: 'now-on.next.title', as: null, orElse: 'The end' });
  assert.equal(readAs("state = a or 'b'").orElse, null, 'a test is still a test');
  const m = read(one("a: date; b: string, calc(a or 'No day'); c: calc(n + 2); n: number"));
  assert.equal(worth(m, 'p', 'b'), 'No day');
  assert.equal(worth(m, 'p', 'c'), 2, 'and what is empty adds nothing');
});

test('days, weeks and months are worked out by name', () => {
  const m = read(one('on: date; mon: date, calc(week-start(on)); first: date, calc(month-start(on)); last: date, calc(month-end(on)); later: date, calc(add-months(on, 1)); col: calc((first - mon) % 7); mo: month, calc(on); i: string, calc(initial(name)); name: string', 'data-on="2027-01-31" data-name="ada"'));
  const day = (n) => worth(m, 'p', n);
  assert.deepEqual([day('mon'), day('first'), day('last'), day('later')], ['2027-01-25', '2027-01-01', '2027-01-31', '2027-02-28']);
  assert.equal(worth(m, 'p', 'col'), 4, 'a remainder is never below zero');
  assert.equal(worth(m, 'p', 'i'), 'A');
  assert.equal(shows(m, 'p', 'mo'), 'Jan 2027');
});

test('a sign goes before the currency', () => {
  assert.deepEqual([-7.4, 34, 0].map((n) => sayAs('money', '+£1,234.50', n)), ['-£7.40', '+£34.00', '£0.00']);
});

const SETS = ids(page(`<main data-marble-id="m" data-marble-part="gig { sets: list of set; bench: list of song; now-on: ref song; extras: refs song; long: duration, calc(sum(extras.length)) }" data-now-on="c" data-extras="a c">
<div data-marble-field="sets"><section data-marble-id="s1" data-marble-part="set { songs: list of song }"><ol data-marble-field="songs"><li data-marble-id="a" data-marble-key="a" data-marble-part="song { title: words; length: duration }" data-length="3:00"><b data-marble-field="title">One</b></li></ol></section>
<section data-marble-id="s2" data-marble-part="set"><ol data-marble-field="songs"></ol></section></div>
<ol data-marble-field="bench"><li data-marble-id="c" data-marble-key="c" data-marble-part="song" data-length="2:30"><b data-marble-field="title">Three</b></li></ol>
<p data-marble-field="now-on"><template><b data-marble-field="title"></b></template></p></main>`));
test('a ref finds its item in whichever list holds it, and refs are a list', () => {
  assert.deepEqual(said(SETS), []);
  const m = read(SETS);
  assert.deepEqual(seenIn(m, m.views[0]).map((r) => r.id), ['c']);
  assert.equal(shows(m, 'm', 'long'), '5:30');
});

const TIMER = (attrs) => page(`<main data-marble-id="m" data-marble-part="timer { state: focus | rest | off; left: duration, runs down while state != off; rounds: number; log: list of done; on left = 0: next; do next: rounds = rounds + 1, state = rest, left = 5:00, add log at=now when state = focus else state = focus, left = 25:00 }" ${attrs}><ul data-marble-id="l" data-marble-field="log"><template data-marble-id="lt"><li data-marble-part="done { at: datetime }"><b data-marble-field="at"></b></li></template></ul></main>`);
test('what time makes so is done by itself, at the moment it was so, and once', () => {
  const html = TIMER('data-state="focus" data-left="25:00" data-left-since="2027-01-01T10:00:00" data-rounds="1"');
  assert.deepEqual(said(ids(html)), []);
  let root = parseHTML(html), n = 0;
  const pass = (when) => at(when, () => { let k = 0; for (;;) { const m = readModel(root), p = due(m, { newId: () => `n${n++}` }); if (!p.ops.length || k > 9) return k; root = withOps(m.root, p.ops); k += 1; } });
  assert.equal(pass('2027-01-01T10:10:00'), 0);
  assert.equal(pass('2027-01-01T10:25:00'), 1);
  assert.equal(pass('2027-01-01T10:25:00'), 0);
  let m = at('2027-01-01T10:25:00', () => readModel(root));
  assert.deepEqual([rec(m, 'm').values.state, rec(m, 'm').values.rounds, rec(m, 'm').sub.log.records.length], ['rest', '2', 1]);
  // Nobody had the page open: both turns are taken, each when it came.
  assert.equal(pass('2027-01-01T10:57:00'), 2);
  m = at('2027-01-01T10:57:00', () => readModel(root));
  assert.deepEqual(rec(m, 'm').sub.log.records.map((r) => r.values.at), ['2027-01-01T10:25', '2027-01-01T10:55']);
  assert.equal(rec(m, 'm').values.left, '3:00');
});

test('two pages do it to the same end', () => {
  const html = TIMER('data-state="focus" data-left="25:00" data-left-since="2027-01-01T10:00:00" data-rounds="1"');
  const [a, b] = ['x', 'y'].map((c) => at('2027-01-01T10:25:01', () => { let n = 0; return due(read(html), { newId: () => `${c}${n++}` }).ops; }));
  assert.deepEqual(a, b);
});

test('what was so already is left alone, and a test that stays so is not done again', () => {
  const still = one('left: duration; n: number; on left = 0: add-one; do add-one: n = n + 1', 'data-left="0:00"');
  assert.deepEqual(due(read(still)).ops, []);
  let html = one('due: datetime; n: number; on now >= due: add-one; do add-one: n = n + 1', 'data-due="2027-01-01T09:00" data-n="0"');
  at('2027-01-01T10:00:00', () => {
    const m = read(html), p = due(m);
    assert.deepEqual(ops(p), [['p', 'data-n', '1'], ['p', 'data-marble-did', 'add-one']]);
    const m2 = after(m, p);
    assert.deepEqual(due(m2).ops, []);
    const later = after(m2, plan(m2, { do: 'set', record: rec(m2, 'p'), field: 'due', value: '2027-01-02T09:00' }));
    assert.deepEqual(ops(due(later)), [['p', 'data-marble-did', null]], 'it waits again');
  });
});

test('where a change makes it so, what happens is part of that change', () => {
  const html = ids(page(`<main data-marble-id="m" data-marble-part="list { items: list of it; ready: yes/no; on count(items where not done) = 0: finish; do finish: ready = yes }"><ul data-marble-field="items"><li data-marble-id="a" data-marble-part="it { done: yes/no }"></li><li data-marble-id="c" data-marble-part="it" data-done></li></ul></main>`));
  const m = read(html), p = plan(m, { do: 'toggle', record: rec(m, 'a'), field: 'done' });
  assert.deepEqual(ops(p), [['a', 'data-done', ''], ['m', 'data-ready', '']]);
  assert.deepEqual(p.undo.map((o) => [o.id, o.value]), [['m', null], ['a', null]], 'and goes back with it');
});

test('what happens by itself is said in the declaration and checked', () => {
  const src = "a { left: duration; on left = 0: stop; do stop: left = 5:00 when left != none 'There is nothing to stop' }";
  assert.equal(formatDecl(parseDecl(formatDecl(parseDecl(src)))), formatDecl(parseDecl(src)));
  assert.match(formatDecl(parseDecl(src)), /'There is nothing to stop'; on left = 0: stop/);
  assert.match(said(one('left: duration; on left = 0: stop')).join(), /"stop", which is not an act here/);
  assert.match(said(one('left: duration; on left = 0')).join(), /should name an act/);
  assert.deepEqual(said(one('on: yes/no', 'data-on')), [], 'and a value may still be called on');
});

test('a clock that came with its page on starts when the page is opened', () => {
  at('2027-01-01T10:00:00', () => {
    const m = read(one('on: yes/no; t: duration, runs while on; u: duration, runs while not on', 'data-on'));
    assert.deepEqual(ops({ ops: unstarted(m) }), [['p', 'data-t-since', '2027-01-01T10:00:00']]);
  });
});

test('a clock and a stamp wait on things kept elsewhere', () => {
  const html = ids(page(`<main data-marble-id="m" data-marble-part="puzzle { cells: list of cell; solved: yes/no, calc(count(cells where not ok) = 0); at: datetime, stamped when solved; t: duration, runs while not solved }" data-t="1:00" data-t-since="2027-01-01T10:00:00"><div data-marble-field="cells"><i data-marble-id="c" data-marble-part="cell { letter: string; answer: string; ok: yes/no, calc(letter = answer) }" data-answer="A"></i></div></main>`));
  assert.deepEqual(said(html), []);
  at('2027-01-01T10:00:30', () => {
    const m = read(html), p = plan(m, { do: 'set', record: rec(m, 'c'), field: 'letter', value: 'A' });
    assert.deepEqual(ops(p), [['c', 'data-letter', 'A'], ['m', 'data-at', '2027-01-01T10:00:30'], ['m', 'data-t', '1:30'], ['m', 'data-t-since', null]]);
  });
});

test('a kind nobody describes is an error', () => {
  assert.match(said(page('<main data-marble-id="m" data-marble-part="a { b: number }"><p data-marble-id="q" data-marble-part="nobody"></p></main>')).join(), /nothing here says what a nobody is/);
});

test('an act says in its own words why it cannot be done', () => {
  const m = read(one("owner: string; do take: owner = me when owner = none 'Somebody has this already'", 'data-owner="Ben"'), 'Ada');
  assert.equal(plan(m, { do: 'act', record: rec(m, 'p'), act: 'take' }).says, 'Somebody has this already');
});
