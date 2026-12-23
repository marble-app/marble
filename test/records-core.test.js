// Marble records, in Node: reading both spellings, values written one way,
// what the validator says, every gesture's ops and their undo, rules that
// refuse only what held, and DPML files read as records.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHTML, modelOf, check, records, change, normalize, checkValue, display, plan, readModel, findRecord, validate, calc, allRecords } from '../lib/records/node.js';
import { safeIds, mergeList } from '../lib/records/merge.js';
import { applyOps } from '../server/patcher.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = path.join(ROOT, 'test/fixtures/records');
const trip = fs.readFileSync(path.join(FIX, 'trip.html'), 'utf8');
globalThis.__dpNow = '2026-12-10T09:00';

const app = (body, schemas = {}) => `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title>t</title></head><body data-marble-id="b">${body}${Object.entries(schemas).map(([n, s], i) => `<script type="application/json" data-marble-schema="${n}" data-marble-id="sc${i}">${JSON.stringify(s)}</script>`).join('')}</body></html>`;

// Apply a plan and then its undo; the records come back exactly.
function roundTrip(source, g, ctx) {
  const p = change(source, g, ctx);
  assert.equal(p.refused, false, p.says);
  const back = applyOps(p.source, p.undo);
  assert.deepEqual(records(back), records(source), 'undo gives the records back');
  return p;
}

test('reads records, their values and what is worked out', () => {
  const t = records(trip);
  assert.deepEqual(t.tasks.records.map((r) => [r.key, r.title, r.status]), [['flights', 'Book flights', 'todo'], ['pack', 'Pack', 'todo'], ['passport', 'Renew passport', 'done']]);
  assert.deepEqual(t.tasks.fields, { title: 'text', status: 'choice', due: 'date', cost: 'money', 'blocked-by': 'ref' });
  assert.deepEqual(check(trip), { errors: [], warnings: [] });
  const m = modelOf(trip);
  assert.equal(m.outputs.length, 1);
});

test('values are written one way, whatever wrote them', () => {
  const f = (type, extra = {}) => ({ type, name: 'x', label: 'X', options: [], ...extra });
  assert.equal(normalize(f('money'), '$1,234.50'), '1234.5');
  assert.equal(normalize(f('number'), 3), '3');
  assert.equal(normalize(f('date'), '2026-1-5'), '2026-01-05');
  assert.equal(normalize(f('datetime'), '2026-12-09 9:05'), '2026-12-09T09:05');
  assert.equal(normalize(f('time'), '9:30 pm'), '21:30');
  assert.equal(normalize(f('toggle'), true), '');
  assert.equal(normalize(f('toggle'), false), null);
  assert.equal(normalize(f('tags'), ['a', 'b', 'a']), 'a b');
  assert.equal(normalize(f('color'), '#ABC'), '#aabbcc');
  assert.equal(normalize(f('choice', { options: [{ value: 'done', label: 'Done' }] }), 'Done'), 'done');
  assert.throws(() => normalize(f('date'), 'Dec 9'), /YYYY-MM-DD/);
  assert.throws(() => normalize(f('choice', { options: [{ value: 'a', label: 'A' }] }), 'z'), /one of a/);
  assert.match(checkValue(f('number'), '1,200'), /digits/);
  assert.equal(display(f('money', { currency: 'USD' }), '48'), '$48');
  assert.equal(display(f('date'), `${new Date().getFullYear()}-12-09`), 'Dec 9');
});

test('the validator says what only an author writes wrong, and warns on what use can bring', () => {
  const broken = app(`
    <ul data-marble-records="tasks" data-marble-id="c">
      <li data-marble-record data-status="nope" data-due="Dec 9" data-total="4" data-colour="red" data-marble-key="k" data-marble-id="r1"><span data-marble-field="title" data-marble-id="r1t">A</span><span data-marble-field="status" data-marble-id="r1s">x</span></li>
      <li data-marble-record data-marble-key="k" data-marble-id="r2"><span data-marble-field="title" data-marble-id="r2t">A</span></li>
    </ul>
    <p data-marble-record data-marble-id="loose">loose</p>
    <output data-marble-calc="count(#tasks where" data-marble-id="o"></output>`,
  { tasks: { fields: { title: 'text', status: { type: 'choice', options: ['todo', 'done'] }, due: 'date', total: { type: 'number', calc: '1 + 1' }, owner: { type: 'ref', of: 'people' }, mood: 'feeling' }, unique: ['title'], log: 'nowhere' } });
  const v = check(broken);
  const codes = new Set(v.errors.map((e) => e.code));
  for (const c of ['value-form', 'worked-written', 'undeclared', 'wrong-place', 'key-twice', 'loose-record', 'calc', 'ref-of', 'unknown-type', 'log']) assert.ok(codes.has(c), `reports ${c}: ${JSON.stringify(v.errors.map((e) => e.code))}`);
  assert.ok(v.warnings.some((w) => w.code === 'unique'), 'two records sharing a unique value is a warning: a merge can bring it');
  // A file with no schema still reads, and says it cannot be checked.
  const loose = app(`<ul data-marble-records="notes" data-marble-id="c"><li data-marble-record data-mood="ok" data-marble-id="r"><b data-marble-field="title" data-marble-id="rt">Hi</b></li></ul>`);
  assert.deepEqual(records(loose).notes.records[0], { id: 'r', mood: 'ok', title: 'Hi' });
  assert.equal(check(loose).warnings[0].code, 'no-schema');
});

test('every gesture files the contract’s ops, and its undo takes it back', () => {
  // set a choice that decides placement, in a logged collection
  let p = roundTrip(trip, { do: 'set', record: { collection: 'tasks', key: 'flights' }, field: 'status', value: 'done' }, { me: 'Ada' });
  assert.deepEqual(p.ops.map((o) => o.type), ['setAttr', 'move', 'insert']);
  assert.equal(p.ops[0].name, 'data-status');
  assert.match(p.ops[2].html, /Status: To do → Done/);
  // type in a words field
  p = roundTrip(trip, { do: 'set', record: { collection: 'tasks', key: 'pack' }, field: 'title', value: 'Pack light' });
  assert.deepEqual(p.ops.map((o) => o.type), ['setText', 'insert']);
  assert.equal(p.ops[0].id, 'r2t');
  // a value in its one form
  p = roundTrip(trip, { do: 'set', record: { collection: 'tasks', key: 'pack' }, field: 'due', value: '2026-1-3' });
  assert.equal(p.ops[0].value, '2026-01-03');
  // add: the seed, filled, keyed (a ref points at tasks), ids everywhere
  p = roundTrip(trip, { do: 'add', collection: 'tasks', values: { title: 'Book hotel', status: 'done' } });
  assert.equal(p.ops[0].type, 'insert');
  assert.equal(p.ops[0].parentId, 'c2', 'lands in the container whose where holds');
  assert.match(p.ops[0].html, /data-marble-key="[a-z0-9]{6}"/);
  assert.ok(!/<[a-z]+(?![^>]*data-marble-id)[^>]*>/.test(p.ops[0].html.replace(/<\/[a-z]+>/g, '')), 'every element carries an id');
  // remove
  p = roundTrip(trip, { do: 'remove', record: { collection: 'tasks', key: 'pack' } });
  assert.deepEqual(p.ops.map((o) => o.type), ['remove', 'insert']);
  // reorder
  p = roundTrip(trip, { do: 'move', record: { collection: 'tasks', key: 'pack' }, before: { collection: 'tasks', key: 'flights' } });
  assert.deepEqual(p.ops.map((o) => o.type), ['move', 'insert']);
  // drag to another group: the group's value comes with it
  const m = modelOf(trip);
  const c2 = m.root.querySelector('[data-marble-id="c2"]');
  p = plan(m, { do: 'move', record: findRecord(m, 'tasks', 'pack'), container: c2 });
  assert.deepEqual(p.ops.map((o) => o.type), ['setAttr', 'move', 'insert']);
  assert.equal(p.ops[0].value, 'done');
});

test('a rule refuses only what it held before; a broken record stays editable', () => {
  const src = app(`<ul data-marble-records="lines" data-marble-id="c">
      <li data-marble-record data-qty="2" data-price="10" data-marble-id="a"><span data-marble-field="title" data-marble-id="at">Rope</span></li>
      <li data-marble-record data-qty="0" data-price="5" data-marble-id="b"><span data-marble-field="title" data-marble-id="bt">Tent</span></li>
    </ul>`,
  { lines: { fields: { title: 'text', qty: 'number', price: 'money', total: { type: 'money', calc: 'qty * price' } }, rules: [{ test: 'qty > 0', says: 'Each line needs at least one', refuse: true }] } });
  const v = check(src);
  assert.equal(v.warnings.filter((w) => w.code === 'rule').length, 1, 'the broken record is marked');
  let p = change(src, { do: 'set', record: { collection: 'lines', id: 'a' }, field: 'qty', value: '0' });
  assert.equal(p.refused, true);
  assert.equal(p.says, 'Each line needs at least one');
  p = change(src, { do: 'set', record: { collection: 'lines', id: 'b' }, field: 'price', value: '6' });
  assert.equal(p.refused, false, 'a record already broken can still be changed');
  p = change(src, { do: 'set', record: { collection: 'lines', id: 'b' }, field: 'qty', value: '3' });
  assert.equal(p.refused, false);
  assert.equal(check(p.source).warnings.filter((w) => w.code === 'rule').length, 0, 'the change that mends it clears the mark');
  p = change(src, { do: 'set', record: { collection: 'lines', id: 'a' }, field: 'total', value: '9' });
  assert.equal(p.refused, true, 'a worked-out value is never set');
  assert.equal(records(src).lines.records[0].total, 20);
});

test('one toggle, options with limit and to, unique', () => {
  const src = app(`<ol data-marble-records="songs" data-marble-id="c">
      <li data-marble-record data-now data-stage="idea" data-marble-id="a"><i data-marble-field="title" data-marble-id="at">One</i></li>
      <li data-marble-record data-stage="draft" data-marble-id="b"><i data-marble-field="title" data-marble-id="bt">Two</i></li>
    </ol>`,
  { songs: { fields: { title: 'text', now: { type: 'toggle', one: true }, stage: { type: 'choice', options: [{ value: 'idea', to: ['draft'] }, { value: 'draft', limit: 1 }, 'done'] } }, unique: ['title'] } });
  let p = roundTrip(src, { do: 'toggle', record: { collection: 'songs', id: 'b' }, field: 'now' });
  assert.deepEqual(p.ops.map((o) => [o.type, o.id, o.value]), [['setAttr', 'b', ''], ['setAttr', 'a', null]], 'on here, off where it was, one step');
  p = change(src, { do: 'set', record: { collection: 'songs', id: 'a' }, field: 'stage', value: 'done' });
  assert.match(p.says, /can only go to draft/);
  p = change(src, { do: 'set', record: { collection: 'songs', id: 'a' }, field: 'stage', value: 'draft' });
  assert.match(p.says, /holds at most 1/);
  p = change(src, { do: 'set', record: { collection: 'songs', id: 'a' }, field: 'title', value: 'Two' });
  assert.match(p.says, /already has this title/);
});

test('nested records, references and keys, a rule on the parent', () => {
  const src = app(`<section data-marble-records="trips" data-marble-id="c">
      <article data-marble-record data-marble-key="lis" data-budget="100" data-marble-id="t1"><h2 data-marble-field="title" data-marble-id="t1t">Lisbon</h2>
        <ul data-marble-records="costs" data-marble-id="t1c">
          <li data-marble-record data-amount="40" data-marble-id="x1"><span data-marble-field="what" data-marble-id="x1w">Hotel</span></li>
        </ul>
      </article>
    </section>
    <ul data-marble-records="people" data-marble-id="p"><li data-marble-record data-trip="lis" data-marble-id="pa"><span data-marble-field="name" data-marble-id="pan">Ada</span></li></ul>`,
  {
    trips: { fields: { title: 'text', budget: 'money', costs: { type: 'records', fields: { what: 'text', amount: 'money' } }, spent: { type: 'money', calc: 'sum(costs.amount)' }, travellers: { type: 'referrers', of: 'people', by: 'trip' } }, rules: [{ test: 'spent <= budget', says: 'Over budget', refuse: true }] },
    people: { fields: { name: 'text', trip: { type: 'ref', of: 'trips' } } },
  });
  assert.deepEqual(check(src), { errors: [], warnings: [] });
  const t = records(src);
  assert.equal(t.trips.records[0].spent, 40);
  assert.deepEqual(t.trips.records[0].travellers, ['lis'].length ? ['pa'] : []);
  const m = modelOf(src);
  const trip = findRecord(m, 'trips', 'lis');
  const costs = trip.sub.costs;
  let p = plan(m, { do: 'add', collection: costs, values: { what: 'Flights', amount: '80' } });
  assert.equal(p.refused, true, 'a nested change that breaks the parent’s rule is refused');
  p = plan(m, { do: 'add', collection: costs, values: { what: 'Tram', amount: '20' } });
  assert.equal(p.refused, false);
  assert.equal(p.ops[0].parentId, 't1c');
  const after = records(applyOps(src, p.ops));
  assert.equal(after.trips.records[0].spent, 60);
});

test('the host settles record edits two writers make; lists merge as sets', () => {
  const ids = safeIds(trip, [
    { type: 'setAttr', id: 'r1', name: 'data-status', value: 'done' },
    { type: 'move', id: 'r1', parentId: 'c2', beforeId: null },
    { type: 'insert', parentId: 'hl', beforeId: null, html: '<li data-marble-record></li>' },
    { type: 'setText', id: 'r2t', text: 'x' },
    { type: 'setAttr', id: 'r2', name: 'class', value: 'x' },
  ]);
  assert.deepEqual([...ids].sort(), ['c2', 'hl', 'r1']);
  assert.equal(mergeList('a b c', 'a b c d', 'b c e'), 'b c d e');
});

test('a choice compared with one of its options reads the option, even when a field has that name', () => {
  const src = app(`<ul data-marble-records="books" data-marble-where="status = want" data-marble-id="w"><li data-marble-record data-status="want" data-marble-id="k"><i data-marble-field="title" data-marble-id="kt">Klara</i></li></ul>
    <ul data-marble-records="books" data-marble-where="status = finished" data-marble-id="f"><li data-marble-record data-status="finished" data-finished="2026-11-02" data-marble-id="o"><i data-marble-field="title" data-marble-id="ot">Overstory</i></li></ul>
    <output data-marble-calc="count(#books where status = finished)" data-marble-id="n"></output>`,
  { books: { fields: { title: 'text', status: { type: 'choice', options: ['want', 'finished'] }, finished: 'date' } } });
  assert.deepEqual(check(src).warnings, [], 'nothing is misplaced');
  const p = change(src, { do: 'move', record: { collection: 'books', id: 'k' }, set: { status: 'finished', finished: '2026-12-10' } });
  assert.equal(p.ops.find((o) => o.type === 'move').parentId, 'f');
  const m = modelOf(src);
  assert.equal(calc(m, m.outputs[0].ast), 1);
});

test('min and max of values are plain functions; over records they stay aggregates', () => {
  const src = app(`<p data-marble-part="split" data-total="240" data-drinks="70" data-people="5" data-sober="2" data-marble-id="s"><script type="application/json" data-marble-schema>{"fields":{"total":{"type":"number"},"drinks":{"type":"number"},"people":{"type":"number"},"sober":{"type":"number"}}}</script>
    <output data-marble-calc="round(drinks / max(people - sober, 1), 2)" data-marble-id="o1"></output>
    <output data-marble-calc="min(total, drinks * 10, 500)" data-marble-id="o2"></output></p>
    <ul data-marble-records="runs" data-marble-id="r"><li data-marble-record data-km="3" data-marble-id="a"><i data-marble-field="title" data-marble-id="at">easy</i></li><li data-marble-record data-km="8" data-marble-id="b"><i data-marble-field="title" data-marble-id="bt">long</i></li></ul>
    <output data-marble-calc="max(#runs.km)" data-marble-id="o3"></output>`,
  { runs: { fields: { title: 'text', km: 'number' } } });
  const m = modelOf(src);
  const recOf = (el) => (el ? allRecords(m).find((x) => x.el === el) || null : null);
  const at = (id) => { const o = m.outputs.find((x) => x.el.getAttribute('data-marble-id') === id); return calc(m, o.ast, recOf(o.recEl), null, o.el); };
  assert.equal(at('o1'), 23.33);
  assert.equal(at('o2'), 240);
  assert.equal(at('o3'), 8);
});
