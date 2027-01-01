// What the fourth round of unseen apps found: promises that hold wherever the
// change is made, choices narrowed to the ones that apply, days with a range,
// sums on a button, and lists a new item starts with.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from '../lib/records/dom-lite.js';
import { readModel, plan, allRecords, calc, validate, display, formatWorked, pointsOf } from '../lib/records/core.js';
import { given } from '../lib/records/drawing.js';
import { parseDecl, formatDecl, parseDo } from '../lib/records/decl.js';
import { evaluate } from '../lib/records/expr.js';
import { copyOut } from '../lib/records/parts.js';

const page = (body) => `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">T</title></head><body data-marble-id="b">${body}</body></html>`;
const read = (html, me) => readModel(parseHTML(html), { me });
const rec = (m, id) => allRecords(m).find((r) => r.id === id);
const said = (m) => validate(m).errors.map((i) => i.msg);
const kinds = (d) => formatDecl(parseDecl(d));

const TABLE = `table { chairs: number; taken: number, calc(count(guests where table = parent.key)); must: taken <= chairs 'Every chair is taken' }`;
const room = (n, chairs = 2) => page(`<main data-marble-id="m" data-marble-part="room { tables: list of table; guests: list of guest }">
  <ul data-marble-id="ts" data-marble-field="tables"><li data-marble-id="a" data-marble-key="a" data-marble-part="${TABLE}" data-chairs="${chairs}"></li><li data-marble-id="b2" data-marble-key="b2" data-marble-part="${TABLE}" data-chairs="9"></li></ul>
  <ul data-marble-id="gs" data-marble-field="guests">${Array.from({ length: 3 }, (_, i) => `<li data-marble-id="g${i}" data-marble-key="g${i}" data-marble-part="guest { name: words; table: ref table }" data-table="${i < n ? 'a' : 'b2'}"><b data-marble-id="gn${i}" data-marble-field="name">G${i}</b></li>`).join('')}<template data-marble-id="gt"><li data-marble-part="guest { name: words; table: ref table }"><b data-marble-field="name"></b></li></template></ul></main>`);

test('a promise holds wherever the change is made', () => {
  const m = read(room(2));
  const p = plan(m, { do: 'set', record: rec(m, 'g2'), field: 'table', value: 'a' });
  assert.equal(p.refused && p.says, 'Every chair is taken');
  assert.ok(!plan(m, { do: 'set', record: rec(m, 'g0'), field: 'table', value: 'b2' }).refused, 'leaving is fine');
  const add = plan(m, { do: 'add', collection: 'guests', within: rec(m, 'm'), values: { name: 'New', table: 'a' } });
  assert.equal(add.refused && add.says, 'Every chair is taken');
  assert.ok(!plan(m, { do: 'add', collection: 'guests', within: rec(m, 'm'), values: { name: 'New', table: 'b2' } }).refused);
});

test('one that was broken already is not held against a change that leaves it so', () => {
  const m = read(room(3));
  assert.ok(!plan(m, { do: 'set', record: rec(m, 'g0'), field: 'name', value: 'Ann' }).refused);
  assert.ok(!plan(m, { do: 'set', record: rec(m, 'g0'), field: 'table', value: 'b2' }).refused);
});

const DOSE = `dose { med: ref med; state: due | taken; must: count(doses where med = parent.med and state = taken) <= 2 'No more than two a day' }`;
test('a new item that is given all a promise asks about has to keep it', () => {
  const m = read(page(`<main data-marble-id="m" data-marble-part="day { meds: list of med; doses: list of dose }"><ul data-marble-id="ms" data-marble-field="meds"><li data-marble-id="x" data-marble-key="x" data-marble-part="med { name: words }"><b data-marble-id="xn" data-marble-field="name">X</b></li></ul><ul data-marble-id="ds" data-marble-field="doses">${[1, 2].map((i) => `<li data-marble-id="d${i}" data-marble-part="${DOSE}" data-med="x" data-state="taken"></li>`).join('')}<template data-marble-id="dt"><li data-marble-part="${DOSE}"></li></template></ul></main>`));
  assert.equal(plan(m, { do: 'add', collection: 'doses', within: rec(m, 'm'), values: { med: 'x', state: 'taken' } }).says, 'No more than two a day');
  assert.ok(!plan(m, { do: 'add', collection: 'doses', within: rec(m, 'm'), values: { med: 'x', state: 'due' } }).refused);
  assert.ok(!plan(m, { do: 'add', collection: 'doses', within: rec(m, 'm'), values: {} }).refused, 'an empty one is there to be filled in');
});

const BAT = `over { batting: home | away; batter: ref player where side = batting }`;
const match = page(`<main data-marble-id="m" data-marble-part="match { players: list of player; overs: list of over }"><ul data-marble-id="ps" data-marble-field="players">${['home', 'away'].map((s) => `<li data-marble-id="${s}1" data-marble-key="${s}1" data-marble-part="player { name: words; side: home | away }" data-side="${s}"><b data-marble-id="${s}n" data-marble-field="name">${s} one</b></li>`).join('')}</ul><ul data-marble-id="os" data-marble-field="overs"><li data-marble-id="o" data-marble-part="${BAT}" data-batting="home"></li></ul></main>`);
test('a ref can say which of them may be chosen', () => {
  assert.match(kinds(BAT), /batter: ref player where side = batting/);
  const m = read(match);
  assert.deepEqual(said(m), []);
  assert.ok(!plan(m, { do: 'set', record: rec(m, 'o'), field: 'batter', value: 'home1' }).refused);
  assert.match(plan(m, { do: 'set', record: rec(m, 'o'), field: 'batter', value: 'away1' }).says, /not one of the choices for Batter/);
  assert.ok(!plan(m, { do: 'set', record: rec(m, 'o'), values: { batting: 'away', batter: 'away1' } }).refused, 'both at once');
  assert.match(said(read(match.replaceAll('side = batting', 'sied'))).join(), /reads "sied"/);
});

test('a day can have a range, in days or in other values', () => {
  const BAR = `bar { opens: date; closes: date; start: date, opens to closes; end: date, 2027-01-01 to 2027-03-01 }`;
  assert.match(kinds(BAR), /end: date, 2027-01-01 to 2027-03-01/);
  assert.match(formatDecl(parseDecl(kinds(BAR))), /start: date, min opens, max closes/);
  const m = read(page(`<ul data-marble-id="l" data-marble-field="bars"><li data-marble-id="r" data-marble-part="${BAR}" data-opens="2027-01-04" data-closes="2027-01-31" data-start="2027-01-10"></li></ul>`)), r = rec(m, 'r');
  assert.match(plan(m, { do: 'set', record: r, field: 'start', value: '2027-02-02' }).says, /Start goes from Jan 4.* to Jan 31/);
  assert.ok(!plan(m, { do: 'set', record: r, field: 'start', value: '2027-01-31' }).refused);
  assert.match(plan(m, { do: 'set', record: r, field: 'end', value: '2027-03-02' }).says, /End goes from/);
});

test('a choice can be worked out', () => {
  const m = read(page(`<main data-marble-id="m" data-marble-part="game { pieces: list of piece; moves: list of move; whites: number, calc(count(moves where side = white)) }"><ul data-marble-id="p" data-marble-field="pieces"><li data-marble-id="k" data-marble-key="k" data-marble-part="piece { side: white | black }" data-side="black"></li></ul><ul data-marble-id="v" data-marble-field="moves"><li data-marble-id="v1" data-marble-part="move { piece: ref piece; side: white 'White pieces' | black 'Black pieces', calc(piece.side) }" data-piece="k"></li></ul></main>`));
  assert.deepEqual(said(m), []);
  const f = rec(m, 'v1').coll.schema.fields.get('side');
  assert.equal(calc(m, f.ast, rec(m, 'v1')), 'black');
  assert.equal(formatWorked('black', f, m), 'Black pieces');
  assert.equal(calc(m, rec(m, 'm').coll.schema.fields.get('whites').ast, rec(m, 'm')), 0);
  assert.match(formatDecl(parseDecl("m { side: white | black, calc(piece.side) }")), /side: white \| black, calc\(piece\.side\)/);
});

test('a button can work out what it gives', () => {
  assert.deepEqual(parseDo('add shifts start=at end=(at + 2 * (1 + 1)) who="Ann Lee"').values, { start: 'at', end: '(at + 2 * (1 + 1))', who: 'Ann Lee' });
  const S = 'shift { start: number; end: number; until: date }';
  const html = (d) => page(`<main data-marble-id="m" data-marble-part="plan { at: number; day: date; shifts: list of shift }" data-at="3" data-day="2027-01-30"><ul data-marble-id="l" data-marble-field="shifts"><template data-marble-id="lt"><li data-marble-part="${S}"></li></template></ul><button data-marble-id="bt" data-marble-do="${d}">Add</button></main>`);
  const m = read(html('add shifts')), el = m.root.querySelector('[data-marble-id="bt"]'), coll = rec(m, 'm').sub.shifts;
  assert.deepEqual(given(m, el, { start: 'at', end: '(at + 2)', until: '(day + 3)' }, coll), { start: '3', end: 5, until: '2027-02-02' });
  assert.match(said(read(html('add shifts until=day+3'))).join(), /put it in brackets: until=\(day \+ 3\)/);
  assert.match(said(read(html('add shifts until=(day + )'))).join(), /does not read/);
  assert.deepEqual(said(read(html('add shifts until=(day + 3)'))), []);
});

const stay = page(`<main data-marble-id="m" data-marble-part="hotel { rooms: list of room; stays: list of stay }"><ul data-marble-id="rs" data-marble-field="rooms">${[1, 2].map((i) => `<li data-marble-id="r${i}" data-marble-key="r${i}" data-marble-part="room { state: clean | dirty }" data-state="clean"><button data-marble-id="bt${i}" data-marble-do="remove stays where room = parent.key; remove">Close</button></li>`).join('')}</ul><ul data-marble-id="ss" data-marble-field="stays"><li data-marble-id="s" data-marble-part="stay { room: ref room, required; out: yes/no; do leave: out = yes, room.state = dirty }" data-room="r2"></li></ul></main>`);
test('an act can set something of what it points at', () => {
  const m = read(stay);
  assert.deepEqual(said(m), []);
  const p = plan(m, { do: 'act', record: rec(m, 's'), act: 'leave' });
  assert.ok(!p.refused, p.says);
  assert.deepEqual(p.ops.map((o) => [o.id, o.name, o.value]).sort(), [['r2', 'data-state', 'dirty'], ['s', 'data-out', '']]);
});

test('what points at something can be taken out with it, in one step', () => {
  const m = read(stay), gone = new Set();
  assert.match(plan(m, { do: 'remove', record: rec(m, 'r2') }).says, /is used by/);
  assert.ok(!plan(m, { do: 'remove', record: rec(m, 's') }, { gone }).refused);
  const p = plan(m, { do: 'remove', record: rec(m, 'r2') }, { gone });
  assert.ok(!p.refused, p.says);
  assert.deepEqual(p.ops, [{ type: 'remove', id: 'r2' }]);
});

test('a new item starts with what its template’s own lists are written with', () => {
  const STEP = 'step { on: yes/no }';
  const m = read(page(`<ul data-marble-id="l" data-marble-field="patterns"><template data-marble-id="lt"><li data-marble-part="pattern { name: words; steps: list of step }"><b data-marble-field="name"></b><ul data-marble-field="steps"><li data-marble-part="${STEP}"></li><li data-marble-part="${STEP}" data-on></li></ul></li></template></ul>`));
  const p = plan(m, { do: 'add', collection: 'patterns', values: { name: 'Two' } });
  assert.equal(p.ops[0].html.match(/data-marble-part="step/g)?.length, 2);
  assert.equal(new Set(p.ops[0].html.match(/data-marble-id="[^"]+"/g)).size, p.ops[0].html.match(/data-marble-id="/g).length);
});

test('a line through a list asks what is before each in the order of the line', () => {
  const m = read(page(`<main data-marble-id="m" data-marble-part="c { days: list of day }"><ul data-marble-id="l" data-marble-field="days">${[['b', 2, 20], ['a', 1, 10], ['c', 3, 40]].map(([k, n, v]) => `<li data-marble-id="${k}" data-marble-part="day { n: number; v: number }" data-n="${n}" data-v="${v}"></li>`).join('')}</ul><svg data-marble-id="s"><polyline data-marble-id="p" data-marble-points="days by n: count(before), v"></polyline></svg></main>`));
  assert.equal(pointsOf(m, m.points[0]), '0,10 1,20 2,40');
});

test('nobody known: a set says so and adds nothing', () => {
  const m = read(page(`<ul data-marble-id="l" data-marble-field="posts"><li data-marble-id="p" data-marble-part="post { liked-by: refs person }"></li></ul><ul data-marble-id="pl" data-marble-field="people"><li data-marble-id="ann" data-marble-key="ann" data-marble-part="person { name: words }"><b data-marble-id="an" data-marble-field="name">Ann</b></li></ul>`));
  assert.match(plan(m, { do: 'toggle', record: rec(m, 'p'), field: 'liked-by', value: null }).says, /does not know who you are/);
});

test('sums and words: roots, powers, letters, plurals, weekdays, signs and hours', () => {
  const S = { rec: { a: {}, t: { note: { text: 'Hello you' } }, sub: {}, types: { note: 'text' } }, parent: null, page: () => null };
  assert.equal(evaluate('sqrt(9) + pow(2, 3)', S), 11);
  assert.equal(evaluate('sqrt(0 - 1)', S), null);
  assert.equal(evaluate('letters(note)', S), 9);
  assert.equal(evaluate('len(note)', S), 2);
  assert.equal(evaluate("plural(1, 'guest')", S), '1 guest');
  assert.equal(evaluate("plural(3, 'child', 'children')", S), '3 children');
  assert.equal(evaluate("weekday('2027-01-01')", S), 'Fri');
  assert.equal(display({ type: 'number', signed: true }, '3'), '+3');
  assert.equal(display({ type: 'number', signed: true }, '0'), '0');
  assert.equal(display({ type: 'duration', short: true }, '4:29:00'), '4 h 29 min');
  assert.match(kinds('a { n: number, signed; l: duration, short }'), /n: number, signed; l: duration, short/);
});

const RATES = page(`<main data-marble-id="m" data-marble-part="hunt { homes: list of home; open: ref home; deposit: number; rate: number; factor: calc(rate / 100) }" data-open="a" data-deposit="20" data-rate="10"><section data-marble-id="sum"><output data-marble-field="open.month"></output><output data-marble-field="open.price"></output><input data-marble-field="deposit"></section><p data-marble-id="only"><output data-marble-field="open.price"></output></p><ul data-marble-id="l" data-marble-field="homes"><li data-marble-id="ha" data-marble-key="a" data-marble-part="home { name: words; price: number; month: calc((price - deposit) * factor) }" data-price="120"><b data-marble-id="hab" data-marble-field="name">Ann’s</b></li><li data-marble-id="hb" data-marble-key="b" data-marble-part="home { name: words; price: number; month: calc((price - deposit) * factor) }" data-price="220"><b data-marble-id="hbb" data-marble-field="name">Mill</b></li></ul></main>`);

test('a copied calculator goes on working out what it shows about the thing that is picked', () => {
  const m = read(RATES), { html } = copyOut(m, m.doc.querySelector('[data-marble-id=sum]'));
  assert.match(html, /factor: [^;]*calc\(rate \/ 100\)/);
  assert.match(html, /data-marble-field="open.month"/);
  assert.match(html, /data-marble-key="a"/);
  assert.ok(!/data-marble-key="b"/.test(html));
  // With nothing here to change it, the words are enough.
  assert.match(copyOut(m, m.doc.querySelector('[data-marble-id=only]')).html, /data-marble-settled="open.price">120/);
});

test('a copied guide brings every channel, and a list in an order the page chooses brings the order', () => {
  const m = read(page(`<main data-marble-id="m" data-marble-part="g { channels: list of channel; sort: n | name; newest: yes/no; guests: list of guest }" data-sort="name" data-newest><ul data-marble-id="c" data-marble-field="channels"><li data-marble-id="c1" data-marble-key="one" data-marble-part="channel { name: words; shows: list of show }"><b data-marble-id="c1n" data-marble-field="name">One</b><ul data-marble-id="s1" data-marble-field="shows"><li data-marble-id="s11" data-marble-part="show { t: words; on: yes/no }" data-on><i data-marble-id="s11t" data-marble-field="t">News</i></li></ul></li><li data-marble-id="c2" data-marble-key="two" data-marble-part="channel { name: words; shows: list of show }"><b data-marble-id="c2n" data-marble-field="name">Two</b><ul data-marble-id="s2" data-marble-field="shows"></ul></li></ul><div data-marble-id="v" data-marble-field="channels.shows where on"><template data-marble-id="vt"><p><i data-marble-field="t"></i></p></template></div><ul data-marble-id="gl" data-marble-field="guests by sort down when newest"><li data-marble-id="g1" data-marble-part="guest { n: number; name: words }" data-n="1"><b data-marble-id="g1n" data-marble-field="name">Ada</b></li></ul></main>`));
  const v = copyOut(m, m.doc.querySelector('[data-marble-id=v]')).html;
  assert.match(v, /data-marble-key="one"/); assert.match(v, /data-marble-key="two"/);
  assert.match(copyOut(m, m.doc.querySelector('[data-marble-id=gl]')).html, /data-sort="name"/);
  assert.match(copyOut(m, m.doc.querySelector('[data-marble-id=gl]')).html, /data-newest/);
});

test('a copy leaves behind a promise and a button that read through what stayed behind', () => {
  const D = "dose { med: ref med; state: due | taken; must: med.most = none or count(doses where med = parent.med and state = taken) <= med.most 'That is the most'; do give: state = taken when med.most > 0 }";
  const m = read(page(`<main data-marble-id="m" data-marble-part="home { doses: list of dose; meds: list of med }"><section data-marble-id="s"><p data-marble-id="v" data-marble-field="doses where state = due"><template data-marble-id="vt"><span><output data-marble-field="med"></output><button data-marble-do="give">Give</button></span></template></p></section><ul data-marble-id="l" data-marble-field="doses"><li data-marble-id="d1" data-marble-key="d1" data-marble-part="${D}" data-med="x" data-state="due"><button data-marble-id="g" data-marble-do="give">Give</button></li></ul><ul data-marble-id="ml" data-marble-field="meds"><li data-marble-id="mx" data-marble-key="x" data-marble-part="med { name: words; most: number }" data-most="4"><b data-marble-id="mxb" data-marble-field="name">Iron</b></li></ul></main>`));
  for (const id of ['l', 's']) {
    const { html } = copyOut(m, m.doc.querySelector(`[data-marble-id=${id}]`)), c = read(page(html.replace(/<(?!\/|!)(\w+)/g, (() => { let n = 0; return (x) => `${x} data-marble-id="z${(n += 1)}"`; })())));
    assert.ok(!/That is the most|do give|data-marble-do="give"/.test(html), html);
    assert.deepEqual(said(c), []);
  }
});

test('one per, and once: the same thing entered by two people has one name, and is not added up', () => {
  assert.match(kinds('r { stops: list of stop, by n, one per place and day; do ball once: n = n + 1 }'), /list of stop, by n, one per place and day; do ball once: n = n \+ 1/);
  const html = page(`<main data-marble-id="m" data-marble-part="r { balls: number, default 0; stops: list of stop, one per place; log: list of line; do ball once: balls = balls + 1; do cry: balls = balls + 1; do pay once: add log what=Paid; do note: add log what=Note }" data-balls="2"><ul data-marble-id="l" data-marble-field="stops"><template><li data-marble-part="stop { place: string; n: number }"><output data-marble-field="place"></output></li></template></ul><ol data-marble-id="o" data-marble-field="log"><template><li data-marble-part="line { what: string }"><output data-marble-field="what"></output></li></template></ol></main>`);
  const go = (g) => { const m = read(html), p = plan(m, { ...g, ...(g.do === 'act' ? { record: rec(m, 'm') } : {}) }, { newId: () => `r${Math.random().toString(36).slice(2)}` }); assert.ok(!p.refused, p.says); return p.ops[0]; };
  const tower = { do: 'add', collection: 'stops', values: { place: 'tower' } };
  assert.equal(go(tower).once, true);
  assert.deepEqual(go(tower), go(tower));
  assert.notEqual(go(tower).html, go({ ...tower, values: { place: 'mill' } }).html);
  assert.deepEqual(go({ do: 'act', act: 'pay' }), go({ do: 'act', act: 'pay' }));
  assert.ok(!go({ do: 'act', act: 'note' }).once);
  assert.ok(!go({ do: 'act', act: 'ball' }).sum);
  assert.equal(go({ do: 'act', act: 'cry' }).sum, true);
  const m = read(html.replace('</template></ul>', '</template><li data-marble-id="s1" data-marble-part="stop { place: string; n: number }" data-place="tower"></li></ul>'));
  assert.match(plan(m, tower).says, /is here already/);
});

test('any of a few: several out of a fixed set, said and pressed like a choice', () => {
  const D = "post { days: any of mon 'Monday' | tue | wed; liked: any of ada | ben }";
  assert.match(kinds(D), /days: any of mon 'Monday' \| tue \| wed; liked: any of ada \| ben/);
  const m = read(page(`<ul data-marble-id="l" data-marble-field="posts"><li data-marble-id="p" data-marble-part="post { days: any of mon 'Monday' | tue | wed; liked: any of ada | ben; mine: yes/no, calc(liked contains me) }" data-days="mon wed" data-liked="ada"></li></ul>`), 'Ada');
  const r = rec(m, 'p');
  assert.equal(display(r.coll.schema.fields.get('days'), 'mon wed', m), 'Monday, Wed');
  assert.equal(calc(m, r.coll.schema.fields.get('mine').ast, r), true);
  assert.deepEqual(plan(m, { do: 'toggle', record: r, field: 'days', value: 'tue' }).ops.map((o) => o.value.split(' ').sort().join(' ')), ['mon tue wed']);
  assert.deepEqual(given(m, r.el, { liked: 'me' }, r.coll), { liked: 'ada' });
});

test('a copy keeps who of the people it was, and a button for it goes on working', () => {
  const m = read(page(`<main data-marble-id="m" data-marble-part="club { posts: list of post; people: list of person }"><ul data-marble-id="l" data-marble-field="posts"><li data-marble-id="p" data-marble-part="post { thanks: refs person }" data-thanks="ann ben"><button data-marble-id="pb" data-marble-do="toggle thanks=me">Thanks</button><output data-marble-id="po" data-marble-field="thanks"></output></li></ul><ul data-marble-id="pl" data-marble-field="people"><li data-marble-id="ann" data-marble-key="ann" data-marble-part="person { name: words }"><b data-marble-id="an" data-marble-field="name">Ann</b></li><li data-marble-id="ben" data-marble-key="ben" data-marble-part="person { name: words }"><b data-marble-id="bn" data-marble-field="name">Ben</b></li></ul></main>`), 'Ann');
  const { html } = copyOut(m, m.doc.querySelector('[data-marble-id=p]'));
  assert.match(html, /thanks: any of ann \| ben/);
  assert.match(html, /data-thanks="ann ben"/);
});

test('a card whose button adds to a list around it brings a place to add to, when it stays the same as the original', () => {
  const m = read(page(`<main data-marble-id="m" data-marble-part="home { doses: list of dose; meds: list of med }"><ul data-marble-id="ml" data-marble-field="meds"><li data-marble-id="mx" data-marble-key="x" data-marble-part="med { name: words; given: calc(count(doses where med = parent.key)) }"><b data-marble-id="mxb" data-marble-field="name">Iron</b><button data-marble-id="g" data-marble-do="add doses med=key">Give</button></li></ul><ul data-marble-id="l" data-marble-field="doses"><template data-marble-id="lt"><li data-marble-part="dose { med: ref med }"></li></template><li data-marble-id="d1" data-marble-part="dose { med: ref med }" data-med="x"></li></ul></main>`));
  const el = m.doc.querySelector('[data-marble-id=mx]');
  assert.match(copyOut(m, el, { link: 'with', from: 'Home' }).html, /<ul data-marble-field="doses"[^>]*hidden/);
  assert.ok(!/<ul/.test(copyOut(m, el).html));
});

test('a copy brings the drawings it uses by name', () => {
  const m = read(page(`<svg data-marble-id="sp" width="0" height="0"><symbol id="horse" data-marble-id="sy"><path data-marble-id="pa" fill="url(#sky)" d="M0 0h9"/></symbol><linearGradient id="sky" data-marble-id="lg"><stop data-marble-id="st" offset="0"/></linearGradient><symbol id="other" data-marble-id="ot"></symbol></svg><ul data-marble-id="l" data-marble-field="pieces"><li data-marble-id="p" data-marble-part="piece { name: words }"><svg data-marble-id="s"><use data-marble-id="u" href="#horse"/></svg><b data-marble-id="n" data-marble-field="name">Knight</b></li></ul>`));
  const { html } = copyOut(m, m.doc.querySelector('[data-marble-id=p]'));
  assert.match(html, /<symbol id="horse"/); assert.match(html, /id="sky"/); assert.ok(!/id="other"/.test(html));
});

test('a second list written as if it held its own items is told that it stays empty', () => {
  const story = 'story { head: words; section: city | sport; saved: yes/no }';
  const paper = (saved) => page(`<main data-marble-id="m" data-marble-part="paper { stories: list of story }"><div data-marble-id="c" data-marble-field="stories where section = city"><p data-marble-id="s1" data-marble-key="s1" data-marble-part="${story}" data-section="city" data-saved=""><b data-marble-id="s1h" data-marble-field="head">Tram</b></p></div><div data-marble-id="p" data-marble-field="stories where section = sport"><template><p data-marble-part="${story}"></p></template></div><div data-marble-id="sv" data-marble-field="stories where saved">${saved}</div></main>`);
  const told = (html) => validate(read(html)).warnings.filter((w) => w.code === 'shows-nothing').map((w) => w.msg);
  const one = told(paper(`<template><p data-marble-part="${story}"><b data-marble-field="head"></b></p></template>`));
  assert.equal(one.length, 1); assert.match(one[0], /where saved is empty, and 1 of them is in another list/);
  assert.deepEqual(told(paper('<template><p><b data-marble-field="head"></b></p></template>')), [], 'a view is as it should be');
});
