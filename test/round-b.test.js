// What the first everyday apps asked the language for: lengths of time, what is
// above and below, lists of several kinds, locks, limits that are values, acts
// that reach the part around, and what happens to what pointed at something gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../lib/records/node.js';
import { parseHTML } from '../lib/records/dom-lite.js';
import { readModel, plan, calc, display, findRecord, allRecords, formatWorked } from '../lib/records/core.js';
import { parseDecl, formatDecl, readSpan, saySpan } from '../lib/records/decl.js';

const page = (body) => `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">T</title></head><body data-marble-id="b">${body}</body></html>`;
const read = (html) => readModel(parseHTML(html), {});
const rec = (m, id) => allRecords(m).find((r) => r.id === id);
const val = (m, id, name) => { const r = rec(m, id), f = r.coll.schema.fields.get(name); return f.ast ? calc(m, f.byKind?.get(r.kind) || f.ast, r) : r.values[name]; };
const shown = (m, id, name) => { const r = rec(m, id), f = r.coll.schema.fields.get(name); return f.ast ? formatWorked(val(m, id, name), f, m) : display(f, r.values[name], m); };
const clean = (html) => { const c = check(html); assert.deepEqual([...c.errors, ...c.warnings].map((e) => e.msg), []); };

test('a length of time is written as it is read, and counts in seconds', () => {
  assert.equal(readSpan('3:42'), 222); assert.equal(readSpan('1:02:03'), 3723); assert.equal(readSpan('1:21.345'), 81.345); assert.equal(readSpan('1 h 20 min'), 4800); assert.equal(readSpan('soon'), null);
  assert.equal(saySpan(222), '3:42'); assert.equal(saySpan(3723), '1:02:03'); assert.equal(saySpan(81.345), '1:21.345'); assert.equal(saySpan(81.3, 3), '1:21.300'); assert.equal(saySpan(-5), '-0:05');
  const S = 'song { title: words; length: duration; starts: time; ends: calc(starts + length) }';
  const html = page(`<main data-marble-id="m" data-marble-part="list { songs: list of song; total: calc(sum(songs.length)); longest: calc(max(songs.length)) }"><output data-marble-id="o" data-marble-field="total"></output><ul data-marble-id="u" data-marble-field="songs"><li data-marble-id="a" data-marble-part="${S}" data-length="3:42" data-starts="09:00"><b data-marble-id="a1" data-marble-field="title">A</b></li><li data-marble-id="c" data-marble-part="${S}" data-length="1:00:18" data-starts="23:30"><b data-marble-id="c1" data-marble-field="title">C</b></li><template data-marble-id="tt"><li data-marble-part="${S}"><b data-marble-field="title"></b></li></template></ul></main>`);
  clean(html);
  const m = read(html);
  assert.equal(shown(m, 'm', 'total'), '1:04:00'); assert.equal(shown(m, 'm', 'longest'), '1:00:18'); assert.equal(shown(m, 'c', 'ends'), '00:30');
  assert.equal(plan(m, { do: 'set', record: rec(m, 'a'), field: 'length', value: '65' }).ops[0].value, '1:05');
  assert.ok(plan(m, { do: 'set', record: rec(m, 'a'), field: 'length', value: 'long' }).refused);
});

test('above and below: a running total, a place, and the last of them', () => {
  const E = 'entry { what: words; amount: money, currency USD; balance: calc(sum(before.amount) + amount); place: calc(count(before) + 1); gap: calc(amount - last(before.amount)) }';
  const li = (id, a) => `<li data-marble-id="${id}" data-marble-part="${E}" data-amount="${a}"><b data-marble-id="${id}1" data-marble-field="what">${id}</b></li>`;
  const html = page(`<main data-marble-id="m" data-marble-part="book { entries: list of entry; latest: calc(last(entries.what)); top: calc(first(entries.what where amount > 20)); end: calc(last(entries.balance)) }"><ul data-marble-id="u" data-marble-field="entries">${li('a', 10)}${li('c', 30)}${li('d', 5)}<template data-marble-id="tt"><li data-marble-part="${E}"><b data-marble-field="what"></b></li></template></ul></main>`);
  clean(html);
  const m = read(html);
  assert.equal(shown(m, 'd', 'balance'), '$45'); assert.equal(val(m, 'c', 'place'), 2); assert.equal(val(m, 'd', 'gap'), -25); assert.equal(val(m, 'a', 'gap'), null);
  assert.equal(val(m, 'm', 'latest'), 'd'); assert.equal(val(m, 'm', 'top'), 'c'); assert.equal(shown(m, 'm', 'end'), '$45');
  // In the order they are shown in, which is not the file's.
  const byAmount = read(html.replace('data-marble-field="entries"', 'data-marble-field="entries by amount"'));
  assert.equal(val(byAmount, 'd', 'place'), 1); assert.equal(shown(byAmount, 'c', 'balance'), '$45');
});

test('a list of several kinds: each item is its own, and one is added by its kind', () => {
  const P = 'para { body: words }', T = 'task { body: words, required; done: yes/no; do finish: done = yes }', N = 'score { value: number, min 0; must: value &lt; 100 \'Too much\' }';
  const html = page(`<main data-marble-id="m" data-marble-part="doc { blocks: list of para | task | score; left: calc(count(blocks where kind = task and not done)); total: calc(sum(blocks.value)) }"><div data-marble-id="u" data-marble-field="blocks"><p data-marble-id="a" data-marble-part="${P}"><span data-marble-id="a1" data-marble-field="body">Hello</span></p><div data-marble-id="c" data-marble-part="${T}"><span data-marble-id="c1" data-marble-field="body">Do it</span><button data-marble-id="c2" data-marble-do="finish">Done</button></div><div data-marble-id="d" data-marble-part="${N}" data-value="7"></div><template data-marble-id="tt"><p data-marble-part="${P}"><span data-marble-field="body"></span></p><div data-marble-part="${T}"><span data-marble-field="body"></span><button data-marble-do="finish">Done</button></div><div data-marble-part="${N}"></div></template></div><button data-marble-id="bt" data-marble-do="add blocks task">Add a task</button></main>`);
  clean(html);
  const m = read(html);
  assert.equal(val(m, 'm', 'left'), 1); assert.equal(val(m, 'm', 'total'), 7);
  const added = plan(m, { do: 'add', collection: rec(m, 'a').coll, kind: 'task', values: { body: 'More' } });
  assert.match(added.ops[0].html, /data-marble-part="task \{/); assert.match(added.ops[0].html, /More/);
  assert.throws(() => plan(m, { do: 'add', collection: rec(m, 'a').coll, kind: 'photo' }));
  assert.equal(plan(m, { do: 'act', record: rec(m, 'c'), act: 'finish' }).ops[0].name, 'data-done');
  assert.ok(plan(m, { do: 'set', record: rec(m, 'd'), field: 'value', value: 120 }).refused);
  assert.ok(check(html.replace('data-value="7"', 'data-value="7" data-done=""')).errors.some((e) => /data-done is not a field "score"/.test(e.msg)));
  assert.match(formatDecl(parseDecl('doc { blocks: list of para | task }')), /list of para \| task/);
});

test('locks: one value while something holds, and a whole part once it is sent', () => {
  const L = 'line { what: words; amount: number }';
  const html = page(`<main data-marble-id="m" data-marble-part="invoice { title: words; sent: yes/no; paid: yes/no; rate: number, locked when paid; lines: list of line; lock: sent 'It has been sent'; do send: sent = yes; do recall: sent = no when sent }" data-rate="3"><h1 data-marble-id="h1" data-marble-field="title">One</h1><ul data-marble-id="u" data-marble-field="lines"><li data-marble-id="a" data-marble-part="${L}" data-amount="1"><b data-marble-id="a1" data-marble-field="what">x</b></li><template data-marble-id="tt"><li data-marble-part="${L}"><b data-marble-field="what"></b></li></template></ul></main>`);
  clean(html);
  const open = read(html), sent = read(html.replace('data-rate="3"', 'data-rate="3" data-sent=""')), paid = read(html.replace('data-rate="3"', 'data-rate="3" data-paid=""'));
  assert.ok(!plan(open, { do: 'set', record: rec(open, 'a'), field: 'amount', value: 2 }).refused);
  for (const g of [{ do: 'set', record: rec(sent, 'a'), field: 'amount', value: 2 }, { do: 'set', record: rec(sent, 'm'), field: 'rate', value: 2 }, { do: 'add', collection: rec(sent, 'a').coll }, { do: 'remove', record: rec(sent, 'a') }, { do: 'set', record: rec(sent, 'm'), field: 'title', value: 'Two' }]) assert.equal(plan(sent, g).says ?? plan(sent, g).refused, 'It has been sent', g.do);
  assert.ok(!plan(sent, { do: 'act', record: rec(sent, 'm'), act: 'recall' }).refused);
  assert.ok(plan(paid, { do: 'set', record: rec(paid, 'm'), field: 'rate', value: 2 }).refused); assert.ok(!plan(paid, { do: 'set', record: rec(paid, 'a'), field: 'amount', value: 2 }).refused);
  const d = parseDecl("invoice { rate: number, locked when paid; lock: sent 'It has been sent' }"); assert.deepEqual(d.issues, []); assert.equal(formatDecl(parseDecl(formatDecl(d))), formatDecl(d));
  assert.equal(parseDecl('door { lock: open | shut }').fields.get('lock').type, 'choice');
});

test('a limit that is another value, short numbers, and decimals', () => {
  const html = page(`<main data-marble-id="m" data-marble-part="item { stock: number; qty: number, min 0, max stock; seen: number, short; score: number, places 1; mean: number, places 2, calc(score / 3) }" data-stock="4" data-qty="1" data-seen="12432" data-score="7"></main>`);
  clean(html);
  const m = read(html);
  assert.ok(plan(m, { do: 'set', record: rec(m, 'm'), field: 'qty', value: 5 }).refused); assert.ok(!plan(m, { do: 'set', record: rec(m, 'm'), field: 'qty', value: 4 }).refused);
  assert.equal(shown(m, 'm', 'seen'), '12.4K'); assert.equal(shown(m, 'm', 'score'), '7.0'); assert.equal(shown(m, 'm', 'mean'), '2.33');
  assert.ok(check(html.replace('max stock', 'max stok')).errors.length);
});

test('an act sets a value of the part around it, and what pointed at something gone is let go', () => {
  const T = 'team { name: words; do pick: chosen = key }', G = (r) => `game { home: ref team${r} }`;
  const make = (r) => page(`<main data-marble-id="m" data-marble-part="cup { chosen: ref team; teams: list of team; games: list of game }"><ul data-marble-id="u" data-marble-field="teams"><li data-marble-id="a" data-marble-key="ash" data-marble-part="${T}"><b data-marble-id="a1" data-marble-field="name">Ash</b><button data-marble-id="a2" data-marble-do="pick">Pick</button></li><template data-marble-id="tt"><li data-marble-part="${T}"><b data-marble-field="name"></b><button data-marble-do="pick">Pick</button></li></template></ul><ul data-marble-id="g" data-marble-field="games"><li data-marble-id="g1" data-marble-part="${G(r)}" data-home="ash"></li><template data-marble-id="tg"><li data-marble-part="${G(r)}"></li></template></ul></main>`);
  clean(make(''));
  const m = read(make('')), p = plan(m, { do: 'act', record: rec(m, 'a'), act: 'pick' });
  assert.deepEqual(p.ops.map((o) => [o.id, o.name, o.value]), [['m', 'data-chosen', 'ash']]);
  const gone = plan(m, { do: 'remove', record: rec(m, 'a') });
  assert.deepEqual(gone.ops.map((o) => [o.type, o.id]), [['setAttr', 'g1'], ['remove', 'a']]); assert.equal(gone.undo.length, 2);
  const must = read(make(', required')), no = plan(must, { do: 'remove', record: rec(must, 'a') });
  assert.match(String(no.says || no.refused || no.why), /Ash is used by 1 game/);
});
