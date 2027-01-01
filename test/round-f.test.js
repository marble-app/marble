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
