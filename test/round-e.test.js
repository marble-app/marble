// What the sixteen unseen apps found: an act past its own lock in its own list, a
// basket sent to friends, a copy of an empty view, a lock that is open now, and
// worked-out values that can still be worked out in a copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from '../lib/records/dom-lite.js';
import { readModel, plan, allRecords, calc } from '../lib/records/core.js';
import { copyOut } from '../lib/records/parts.js';
import { parseDecl, formatDecl } from '../lib/records/decl.js';

const page = (body) => `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">T</title></head><body data-marble-id="b">${body}</body></html>`;
const read = (html, me) => readModel(parseHTML(html), { me });
const rec = (m, id) => allRecords(m).find((r) => r.id === id);

test('an act gets past the lock of its own part, in its own list too', () => {
  const T = `ticket { state: cooking | bumped; lines: list of line; lock: state = bumped 'Recall it first'; do recall: lines.done = no, state = cooking when state = bumped }`;
  const html = page(`<ul data-marble-id="l"><li data-marble-id="k" data-marble-part="${T}" data-state="bumped"><ul data-marble-id="ls" data-marble-field="lines"><li data-marble-id="x" data-marble-part="line { name: words; done: yes/no }" data-done><b data-marble-field="name" data-marble-id="xn">Chips</b></li></ul></li></ul>`);
  const m = read(html);
  assert.equal(plan(m, { do: 'set', record: rec(m, 'x'), values: { done: null } }).refused, true);
  const p = plan(m, { do: 'act', record: rec(m, 'k'), act: 'recall' });
  assert.ok(!p.refused, p.says);
  assert.deepEqual(p.ops.map((o) => [o.id, o.name, o.value]), [['k', 'data-state', 'cooking'], ['x', 'data-done', null]]);
});

test('latest: said, kept, and sent with what it sets', () => {
  const d = parseDecl('song { at: number, latest; title: words }');
  assert.match(formatDecl(d), /at: number, latest/);
  const m = read(page('<div data-marble-id="s" data-marble-part="song { at: number, latest; title: words }" data-at="3"></div>'));
  assert.deepEqual(plan(m, { do: 'set', record: m.list[0].records[0], values: { at: 9 } }).ops, [{ type: 'setAttr', id: 's', name: 'data-at', value: '9', last: true }]);
});

const SEAT = 'seat { num: number; row: ref row; holder: person; mine: yes/no, calc(holder = me); price: money, calc(row.price) }';
const plane = (held) => page(`<main data-marble-id="m" data-marble-part="show { rows: list of row; seats: list of seat; total: money, calc(sum(seats.price where mine)) }">
  <ul data-marble-id="rs" data-marble-field="rows"><li data-marble-id="a" data-marble-key="a" data-marble-part="row { letter: words; price: money }" data-price="40"><b data-marble-id="al" data-marble-field="letter">A</b></li></ul>
  <ul data-marble-id="ss" data-marble-field="seats">${[1, 2].map((n) => `<li data-marble-id="s${n}" data-marble-key="s${n}" data-marble-part="${SEAT}" data-num="${n}" data-row="a"${held.includes(n) ? ' data-holder="Ada"' : ''}></li>`).join('')}<template data-marble-id="st"><li data-marble-part="${SEAT}"></li></template></ul>
  <aside data-marble-id="basket"><ul data-marble-id="mine" data-marble-field="seats where mine"><template data-marble-id="mt"><li><output data-marble-field="num"></output></li></template></ul><output data-marble-id="tot" data-marble-field="total"></output></aside></main>`);

test('a basket that follows is still whose it was, and is counted in the copy', () => {
  const m = read(plane([1, 2]), 'Ada'), c = copyOut(m, m.root.querySelector('[data-marble-id="basket"]'), { link: 'from', from: 'Show' });
  assert.equal(c.root.getAttribute('data-marble-me'), 'Ada');
  const there = read(page(c.html), 'Ben'), show = there.list[0].records[0] ?? there.list[0];
  const seats = allRecords(there).filter((r) => r.kind === 'seat' || r.coll.kind === 'seat');
  assert.equal(seats.length, 2);
  assert.equal(calc(there, there.list[0].schema.fields.get('total').ast, show), 80);
});

test('an empty view is taken with the list it asks, and nothing in it', () => {
  const m = read(plane([]), 'Ada'), c = copyOut(m, m.root.querySelector('[data-marble-id="basket"]'), { link: 'from', from: 'Show' });
  assert.match(c.html, /seats: list of seat, some/);
  assert.equal(c.html.match(/data-marble-field="seats"/g)?.length, 1);
  assert.ok(!/calc\(row\.price\)/.test(c.html), 'what is read through something left behind is written down');
});

test('a worked-out value that reads one that was written down is still worked out', () => {
  const H = 'holding { stock: ref stock; qty: number; price: money, calc(stock.price); worth: money, calc(qty * price) }';
  const m = read(page(`<main data-marble-id="m" data-marble-part="desk { stocks: list of stock; holdings: list of holding }"><ul data-marble-id="k" data-marble-field="stocks"><li data-marble-id="t" data-marble-key="t" data-marble-part="stock { name: words; price: money }" data-price="5"><b data-marble-id="tn" data-marble-field="name">Tern</b></li></ul><ul data-marble-id="hs" data-marble-field="holdings"><li data-marble-id="h1" data-marble-part="${H}" data-stock="t" data-qty="3"><output data-marble-id="w" data-marble-field="worth"></output></li></ul></main>`));
  const c = copyOut(m, m.root.querySelector('[data-marble-id="hs"]'));
  assert.match(c.html, /worth: money, calc\(qty \* price\)/);
  assert.match(c.html, /data-price="5"/);
});

test('each kind in a list shows its own sum, and not the first kind’s', async () => {
  const { table } = await import('../lib/records/core.js');
  const m = read(page(`<main data-marble-id="m" data-marble-part="poll { asks: list of pick | scale }"><div data-marble-id="as" data-marble-field="asks"><div data-marble-id="p" data-marble-part="pick { ask: words; votes: list of vote; replies: calc(count(votes)) }"><ul data-marble-id="pv" data-marble-field="votes"><li data-marble-id="v1" data-marble-part="vote { n: number }" data-n="1"></li></ul></div><div data-marble-id="s" data-marble-part="scale { ask: words; marks: list of mark; replies: calc(count(marks)) }"><output data-marble-id="o" data-marble-field="replies"></output><ul data-marble-id="sm" data-marble-field="marks"><li data-marble-id="k1" data-marble-part="mark { n: number }" data-n="1"></li><li data-marble-id="k2" data-marble-part="mark { n: number }" data-n="2"></li></ul></div></div></main>`));
  const f = m.shows.find((x) => x.el.getAttribute('data-marble-id') === 'o');
  assert.equal(calc(m, f.f.ast, f.rec), 2);
  assert.ok(table(m));
});

test('a copy says several names in words, and never writes them back as names', async () => {
  const { keepInStep } = await import('../lib/records/link.js');
  const src = page(`<main data-marble-id="m" data-marble-part="site { parts: list of bit; works: list of work }"><ul data-marble-id="ps" data-marble-field="parts"><li data-marble-id="a" data-marble-key="a" data-marble-part="bit { name: words }"><b data-marble-id="an" data-marble-field="name">Public API</b></li><li data-marble-id="w" data-marble-key="w" data-marble-part="bit { name: words }"><b data-marble-id="wn" data-marble-field="name">Web app</b></li></ul><ul data-marble-id="ws" data-marble-field="works"><li data-marble-id="k" data-marble-part="work { title: words; affects: refs bit }" data-affects="a w"><b data-marble-id="kt" data-marble-field="title">Move</b><output data-marble-id="ko" data-marble-field="affects"></output></li></ul></main>`);
  const m = read(src), c = copyOut(m, m.root.querySelector('[data-marble-id="k"]'), { link: 'with', from: 'Site' });
  const copy = read(page(c.html.replace(/<(\w+)/g, (() => { let n = 0; return (all) => `${all} data-marble-id="c${n += 1}"`; })())));
  const side = (model) => ({ model: () => model, do: (g) => { const p = plan(model, { ...g, record: allRecords(model).find((r) => r.el === g.record) ?? model.list[0].records[0] }, {}); sent.push(...p.ops); return p; }, attr() {}, text() {} });
  const sent = [], home = side(m);
  const el = copy.list[0].records[0].el;
  keepInStep(side(copy), home, el, { way: 'with', page: 'Site', id: 'k' });
  assert.ok(!sent.some((o) => o.id === 'k'), JSON.stringify(sent));
});
