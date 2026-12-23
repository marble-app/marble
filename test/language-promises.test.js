// What the language promises where two of its rules meet: names and the parts
// around them, rules and values still empty, several changes at once, places
// with filters, drawings, and pastes written to get past the check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { check, records, change as apply, paste } from '../lib/records/node.js';
import { applyOps } from '../server/patcher.js';
import { sanitizeRich } from '../lib/records/core.js';

const page = (body) => `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">t</title></head><body data-marble-id="b">${body}</body></html>`;
const good = (src) => { const c = check(src); assert.deepEqual(c.errors, [], JSON.stringify(c.errors)); return src; };
const says = (src, re) => { const c = check(src); assert.ok(c.errors.some((e) => re.test(e.msg)), JSON.stringify(c.errors)); };

const TASK = "task { title: words; hours: number; done: yes/no; status: to-do | 'In review' | done; cost: calc(hours * rate) }";
const task = (id, attrs, title = id) => `<li data-marble-part="${TASK}" data-marble-id="${id}" ${attrs}><span data-marble-field="title" data-marble-id="${id}t">${title}</span></li>`;

test('a plain name reads the part itself, then the parts around it', () => {
  const src = good(page(`<section data-marble-id="p" data-marble-part="project { rate: number; tasks: list of task; total: calc(sum(tasks.cost)); big: calc(count(tasks where hours > limit)); limit: number }" data-rate="50" data-limit="3">
    <ul data-marble-field="tasks" data-marble-id="l">${task('a', 'data-hours="2" data-status="to-do"')}${task('c', 'data-hours="4" data-status="done"')}</ul>
    <aside data-marble-id="n" data-marble-part="note { double: calc(rate * 2) }"><output data-marble-field="rate" data-marble-id="o"></output></aside></section>`));
  const r = records(src);
  const p = r.project.records[0];
  assert.deepEqual(p.tasks.map((x) => x.cost), [100, 200]);
  assert.equal(p.total, 300);
  assert.equal(p.big, 1);
  assert.equal(r['project/note'].records[0].double, 100);
});

test('a name that finds nothing is said, and a word that stands for itself is not', () => {
  says(page('<div data-marble-id="p" data-marble-part="bill { amount: number; total: calc(amount + tipp) }" data-amount="4"></div>'), /tipp/);
  says(page('<div data-marble-id="p" data-marble-part="bill { amount: number }" data-amount="4"><output data-marble-id="o" data-marble-field="amount * rrate"></output></div>'), /rrate/);
  good(page('<div data-marble-id="p" data-marble-part="bill { amount: number; kind: food | rent; look: calc(if(amount > 3, high, low)); f: calc(kind = food) }" data-amount="4" data-kind="food"></div>'));
});

test('a rule waits for a value and then holds it', () => {
  const src = good(page('<div data-marble-id="p" data-marble-part="bill { amount: number; name: words; must: amount <= 500 \'At most 500\' }"><b data-marble-field="name" data-marble-id="n">x</b></div>'));
  const over = apply(src, { do: 'set', record: 'p', field: 'amount', value: 900 });
  assert.equal(over.refused, true);
  assert.equal(over.says, 'At most 500');
  // Nothing else is held up by a value nobody has given yet.
  assert.ok(!apply(src, { do: 'set', record: 'p', field: 'name', value: 'y' }).refused);
  assert.ok(!apply(src, { do: 'set', record: 'p', field: 'amount', value: 500 }).refused);
});

test('a kind that lists its own kind, with a total of totals, reads', () => {
  const B = 'box { weight: number; inner: list of box; all: calc(weight + sum(inner.all)) }';
  const r = records(good(page(`<div data-marble-id="x" data-marble-part="${B}" data-weight="5"><ul data-marble-field="inner" data-marble-id="i"><li data-marble-id="y" data-marble-part="${B}" data-weight="7"><ul data-marble-field="inner" data-marble-id="j"></ul></li></ul></div>`)));
  assert.equal(r.box.records[0].all, 12);
});

test('a quoted label stands for the option it names', () => {
  const src = page(`<section data-marble-id="p" data-marble-part="project { rate: number; tasks: list of task; waiting: calc(count(tasks where status = 'In review')) }" data-rate="1"><ul data-marble-field="tasks" data-marble-id="l">${task('a', 'data-hours="1" data-status="in-review"')}</ul></section>`);
  assert.equal(records(good(src)).project.records[0].waiting, 1);
});

const board = (a = '', b = '', more = '') => page(`<section data-marble-id="p" data-marble-part="board { rate: number; tasks: list of task }" data-rate="1">
  <ul data-marble-field="tasks where not done" data-marble-id="open">${a}</ul><ul data-marble-field="tasks where done" data-marble-id="shut">${b}</ul>${more}</section>`);
const inside = (src, list) => (src.match(new RegExp(`data-marble-id="${list}">(.*?)</ul>`, 's'))[1].match(/<li[^>]*data-marble-id="([^"]+)"/g) || []).length;

test('a place whose filter says not, or anything else, asks for what makes it hold', () => {
  const src = good(board(task('a', 'data-hours="1" data-status="to-do"'), task('c', 'data-hours="1" data-status="to-do" data-done')));
  const back = apply(src, { do: 'move', record: 'c', container: 'open' });
  assert.equal(inside(back.source, 'open'), 2);
  assert.ok(!/data-marble-id="c"[^>]*data-done/.test(back.source));
  // Nothing an item could be given makes this one hold, so it says so.
  const big = page(`<section data-marble-id="p" data-marble-part="board { rate: number; tasks: list of task }" data-rate="1"><ul data-marble-field="tasks" data-marble-id="all">${task('a', 'data-hours="1" data-status="to-do"')}</ul><ul data-marble-field="tasks where hours > 5" data-marble-id="big"></ul></section>`);
  const no = apply(big, { do: 'move', record: 'a', container: 'big' });
  assert.equal(no.refused, true);
  assert.match(no.says, /only for hours over 5/);
  // It goes there when its hours do, and comes back when they no longer do.
  const up = apply(big, { do: 'set', record: 'a', field: 'hours', value: 8 });
  assert.equal(inside(up.source, 'big'), 1);
  const down = apply(up.source, { do: 'set', record: 'a', field: 'hours', value: 2 });
  assert.equal(inside(down.source, 'all'), 1);
});

const CARD = "card { name: words; star: yes/no, only one; size: small | large }";
const card = (id, attrs = '') => `<li data-marble-part="${CARD}" data-marble-id="${id}" ${attrs}><span data-marble-field="name" data-marble-id="${id}n">${id}</span></li>`;
const deck = (items) => page(`<section data-marble-id="p" data-marble-part="deck { cards: list of card }"><ul data-marble-field="cards" data-marble-id="l">${items}</ul></section>`);

test('only one stays only one when a part is added or pasted, and a copy keeps what it left empty', () => {
  const src = good(deck(card('a', 'data-star data-size="small"') + card('c')));
  const stars = (s) => (s.match(/<li[^>]*data-star/g) || []).length;
  assert.equal(stars(apply(src, { do: 'add', collection: 'cards', values: { star: true } }).source), 1);
  const pasted = paste(src, card('z', 'data-star'), { parent: 'l' });
  assert.equal(stars(pasted.source), 1);
  assert.match(pasted.source, /<li[^>]*data-star[^>]*><span[^>]*>z</);
  assert.ok(!/data-size[^>]*><span[^>]*>z</.test(pasted.source), 'no size was given, so none is');
});

test('several parts pasted at once keep the promises they would break together', () => {
  const src = good(page(`<section data-marble-id="p" data-marble-part="deck { cards: list of card; must: count(cards) <= 3 'Three at most' }"><ul data-marble-field="cards" data-marble-id="l">${card('a')}${card('c')}</ul></section>`));
  const one = paste(src, card('z'), { parent: 'l' });
  assert.ok(!one.refused);
  const two = paste(src, `<ul data-marble-field="cards">${card('y')}${card('z')}</ul>`, { parent: 'l' });
  assert.equal(two.refused, true);
  assert.equal(two.says, 'Three at most');
});

test('a list in a drawing reads, and its pattern is not one of its items', () => {
  const DOT = 'dot { x: number }';
  const src = good(page(`<figure data-marble-id="p" data-marble-part="plot { dots: list of dot; n: calc(count(dots)) }"><svg data-marble-id="s" viewBox="0 0 9 9"><g data-marble-field="dots" data-marble-id="l"><g data-marble-part="${DOT}" data-marble-id="d1" data-x="1"><circle data-marble-id="c1" r="1"></circle></g><template data-marble-id="tp"><g data-marble-part="${DOT}"><circle r="1"></circle></g></template></g></svg></figure>`));
  assert.equal(records(src).plot.records[0].n, 1);
  const more = apply(src, { do: 'add', collection: 'dots', values: { x: 4 } });
  assert.equal(records(more.source).plot.records[0].n, 2);
  const no = paste(src, `<g data-marble-part="${DOT}" data-x="2"><circle r="1"></circle></g>`, { parent: 'b' });
  assert.equal(no.refused, true);
  assert.match(no.says, /drawing/);
});

test('a paste written to get past the check runs nothing', () => {
  const src = page('<p data-marble-id="q">x</p>');
  const part = (inner) => `<div data-marble-part="note { a: number }">${inner}</div>`;
  const bad = [
    '<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)></style></mglyph></form></math></form>',
    '<svg></p><style><a id="</style><img src=1 onerror=alert(1)>"></a></style></svg>',
    '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></p></noscript>',
    '<svg><script type="application/json"><img src=x onerror=alert(1)></script></svg>',
    '<svg><a><animate attributeName="href" values="x;javascript:alert(1)"/><text>x</text></a></svg>',
    '<svg><set attributeName="onmouseover" to="alert(1)"/></svg>',
    '<template shadowrootmode="open"><img src=x onerror=alert(1)></template>',
    '<!--<img src=x onerror=alert(1)>-->',
    '<style>@\\69mport "https://evil.example/x.css";</style>',
    '<a href="java&#10;script:alert(1)">x</a>',
  ];
  for (const b of bad) {
    const r = paste(src, part(b), {}, { runtime: false });
    if (r.refused) continue;
    assert.ok(!/onerror|alert\(1\)|javascript:|evil\.example|<noscript|shadowrootmode/i.test(r.source), `${b}\n→ ${r.source.slice(r.source.indexOf('data-marble-part'))}`);
  }
  assert.equal(paste(src, '<iframe data-marble-part="x { }" src="https://evil.example"></iframe>', {}, { runtime: false }).refused, true);
  const img = paste(src, part('<style>b { background: image-set("https://cdn.example/a.png" 1x) }</style><b>x</b>'), {}, { runtime: false });
  assert.deepEqual(img.safety.loads, ['cdn.example']);
});

test('rich words keep their marks and nothing else, and every line stays a line', () => {
  assert.equal(sanitizeRich("<b onclick='x()'>a</b><i onmouseover=x()>b</i>"), '<b>a</b><i>b</i>');
  assert.equal(sanitizeRich('<a href="javascript:x()">a</a>'), '<a>a</a>');
  assert.equal(sanitizeRich('<a href="java&#115;cript:x()">a</a><a href=" https://a.b/?q=1&amp;r=2">b</a>'), '<a>a</a><a href=" https://a.b/?q=1&amp;r=2">b</a>');
  assert.equal(sanitizeRich('one<div>two</div><div><br></div><div>three</div>'), 'one<br>two<br><br>three');
  assert.equal(sanitizeRich('<img src=x onerror=alert(1)>a<script>alert(1)</script> < b'), 'a &lt; b');
});

test('an item that is no longer the only one leaves the place that was for it, and undo puts both back', () => {
  const T = 'task { title: words; star: yes/no, only one }';
  const li = (id, at = '') => `<li data-marble-id="${id}" data-marble-part="${T}" ${at}><span data-marble-id="${id}t" data-marble-field="title">${id}</span></li>`;
  const src = good(page(`<main data-marble-id="m" data-marble-part="plan { tasks: list of task }"><ul data-marble-field="tasks where star" data-marble-id="star">${li('s', 'data-star')}</ul><ul data-marble-field="tasks" data-marble-id="rest">${li('r')}${li('q')}</ul></main>`));
  for (const g of [{ do: 'move', record: 'r', container: 'star' }, { do: 'toggle', record: 'r', field: 'star' }]) {
    const c = apply(src, g);
    assert.deepEqual(check(c.source).warnings, []);
    assert.deepEqual([inside(c.source, 'star'), inside(c.source, 'rest')], [1, 2]);
    assert.match(c.source, /data-marble-id="star"[^>]*>\s*<li[^>]*data-marble-id="r"/);
    const back = applyOps(c.source, c.undo);
    assert.deepEqual(records(back), records(src));
    assert.match(back, /data-marble-id="rest"[^>]*>\s*<li[^>]*data-marble-id="r"[\s\S]*data-marble-id="q"/);
  }
});
