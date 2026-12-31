// A list whose rows are in a file: asked about whole, shown in part, kept for later.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../lib/records/node.js';
import { keepSource, shown, parseRows } from '../lib/records/source.js';

const csv = ['id,borough,fare,tip', ...Array.from({ length: 5000 }, (_, i) => `t${i},${i % 2 ? 'queens' : 'bronx'},${(i % 50) + 1},${i % 7}`)].join('\n');
const page = (body) => `<!doctype html><html><body data-marble-id="b">${body}</body></html>`;
const RIDES = page(`<section data-marble-id="s" data-marble-part="trips { borough: queens | bronx; rides: list of ride, from 'rides.csv' where borough = parent.borough, by fare down, keep 3; mean: calc(avg(rides.fare)); n: calc(count(rides where fare > 40)) }" data-borough="queens" data-marble-seen='{"avg(rides.fare)":9,"as of":"2026-12-31T09:20"}'><output data-marble-id="o" data-marble-field="mean"></output><ul data-marble-id="l" data-marble-field="rides"><template><li data-marble-part="ride { id: string; fare: money; note: words }"><output data-marble-field="fare"></output><span data-marble-field="note"></span></li></template></ul></section>`);
const out = (src, name) => { const m = M.modelOf(src), r = M.allCollections(m).find((c) => c.single).records[0]; return M.calc(m, r.coll.schema.fields.get(name).ast, r); };

test('rows read from CSV and JSON', () => {
  assert.deepEqual(parseRows('A name,B\n"x, y","say ""hi"""\n'), [{ 'a-name': 'x, y', b: 'say "hi"' }]);
  assert.deepEqual(parseRows('{"rows":[{"Fare":3}]}', 'r.json'), [{ fare: '3' }]);
});
test('with the file out of reach it says what it last said', () => {
  assert.deepEqual(M.check(RIDES).errors, []);
  assert.equal(out(RIDES, 'mean'), 9);
});
test('asked over every row that passes, not those shown', () => {
  keepSource('rides.csv', csv);
  assert.equal(out(RIDES, 'mean'), 26);
  assert.equal(out(RIDES, 'n'), 500);
  assert.equal(out(RIDES.replace('data-borough="queens"', 'data-borough="bronx"'), 'mean'), 25);
  const m = M.modelOf(RIDES), r = M.allCollections(m).find((c) => c.single).records[0], f = r.coll.schema.fields.get('rides');
  assert.deepEqual(shown(f.from, new Map(), M.scopeFor(m, r)).map((x) => x.values.fare), ['50', '50', '50']);
});
test('a copied answer brings the question', () => {
  const c = M.copy(RIDES, 'o', { from: 'Rides' });
  assert.match(c.html, /rides: list of ride, from 'rides\.csv' where borough = parent\.borough, by fare down, keep 3/);
  assert.match(c.html, /data-borough="queens"/);
  assert.deepEqual(c.check.errors, []);
  assert.equal(out(M.paste(page(''), c.html, { parent: 'b' }, { runtime: false }).source, 'mean'), 26);
});
