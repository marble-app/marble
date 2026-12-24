// Changing what every part of a kind has, as one gesture over a file.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { change, check, modelOf, records } from '../lib/records/node.js';
import { applyOps } from '../server/patcher.js';

const TRIP = fs.readFileSync(new URL('./fixtures/trip.html', import.meta.url), 'utf8');
const declare = (g, src = TRIP, kind = 'expense') => change(src, { do: 'declare', kind, ...g });
const flat = (s) => s.replace(/\s+/g, '');
const exp = (src) => records(src).trip.records[0].expenses;

test('a new line reaches every part, the template, and something to see it with', () => {
  const p = declare({ line: 'tip: money, min 0' });
  assert.equal(p.refused, false, p.says);
  assert.deepEqual(p.ops.map((o) => o.type), ['setAttr', 'insert', 'setAttr', 'insert', 'setInner']);
  assert.deepEqual(check(p.source).errors, []);
  assert.equal(p.source.match(/tip: money, min 0/g).length, 3);
  assert.equal(p.source.match(/data-marble-field="tip"/g).length, 3);
  assert.equal(p.what, 'Added tip to every expense');
  // It can be filled in at once, and a new part has it too.
  const set = change(p.source, { do: 'set', record: { id: 'e1' }, field: 'tip', value: '5' });
  assert.equal(+exp(set.source)[0].tip, 5);
  const added = change(p.source, { do: 'add', collection: modelOf(p.source).list[0].records[0].sub.expenses, values: { title: 'Tram', amount: 3, tip: 1 } });
  assert.equal(added.refused, false, added.says);
  assert.equal(+exp(added.source).at(-1).tip, 1);
  assert.equal(flat(applyOps(p.source, p.undo)), flat(TRIP), 'one step puts it all back');
});

test('a line can be changed, or taken out with its values', () => {
  const tip = declare({ line: 'tip: money' }).source;
  const filled = change(tip, { do: 'set', record: { id: 'e1' }, field: 'tip', value: '5' }).source;
  const less = declare({ remove: 'tip' }, filled);
  assert.equal(less.refused, false, less.says);
  assert.equal(flat(less.source), flat(TRIP), 'nothing of it is left behind');
  assert.equal(flat(applyOps(less.source, less.undo)).split('').sort().join(''), flat(filled).split('').sort().join(''), 'and its values come back');
  const act = declare({ line: "do halve: split = 2 when split = 1" });
  assert.match(act.source, /data-marble-do="halve">Halve</);
  assert.deepEqual(check(act.source).errors, []);
});

test('what still reads a line keeps it, and the refusal says what that is', () => {
  assert.match(declare({ remove: 'amount' }).says, /“Spent” of the trip reads “amount”|“Each” of every expense reads “amount”/);
  assert.match(declare({ remove: 'settled' }).says, /reads “settled”/);
  assert.match(declare({ remove: 'nope' }).says, /has no “nope”/);
  assert.match(declare({ line: 'title: money' }).says, /kept as words/);
  assert.match(declare({ line: 'tip: cash' }).says, /is not a type/);
  assert.match(declare({ line: 'a: words; b: words' }).says, /One line at a time/);
  assert.match(declare({ line: 'x: words' }, TRIP, 'boat').says, /Nothing here is a boat/);
});

test('values already there must be readable the new way', () => {
  const note = declare({ line: 'code: string' }).source;
  const filled = change(note, { do: 'set', record: { id: 'e1' }, field: 'code', value: 'A7' }).source;
  const no = declare({ line: 'code: number' }, filled);
  assert.equal(no.refused, true);
  assert.match(no.says, /“Rooms” has “A7” for code, and that is not a number/);
  const nine = change(note, { do: 'set', record: { id: 'e1' }, field: 'code', value: '9' }).source;
  const yes = declare({ line: 'code: number' }, nine);
  assert.equal(yes.refused, false, yes.says);
  assert.equal(+exp(yes.source)[0].code, 9);
});

test('a table gets a column, with its heading', () => {
  const D = 'bill { title: words; amount: money }';
  const row = (id, t, a) => `<tr data-marble-id="${id}" data-marble-part="${D}" data-amount="${a}"><td data-marble-id="${id}1" data-marble-field="title">${t}</td><td data-marble-id="${id}2"><input data-marble-id="${id}3" data-marble-field="amount"></td><td data-marble-id="${id}4"><button data-marble-id="${id}5" data-marble-do="remove">Remove</button></td></tr>`;
  const T = `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title>t</title></head><body data-marble-id="b"><main data-marble-id="m" data-marble-part="home { bills: list of bill }"><table data-marble-id="t"><thead data-marble-id="th"><tr data-marble-id="hr"><th data-marble-id="h1">Bill</th><th data-marble-id="h2">Amount</th><th data-marble-id="h3"></th></tr></thead><tbody data-marble-id="tb" data-marble-field="bills">${row('r', 'Rent', 10)}${row('w', 'Water', 4)}</tbody></table></main></body></html>`;
  assert.deepEqual(check(T).errors, []);
  const p = declare({ line: 'paid: yes/no' }, T, 'bill');
  assert.equal(p.refused, false, p.says);
  assert.match(flat(p.source), /Amount<\/th><thdata-marble-id="[^"]+">Paid<\/th>/);
  assert.equal(p.source.match(/type="checkbox"/g).length, 2);
  const back = declare({ remove: 'paid' }, p.source, 'bill');
  assert.equal(flat(back.source), flat(T), 'and loses it again whole');
});
