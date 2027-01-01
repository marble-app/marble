// The rules of server/both.js, one at a time and in both orders: two people
// meant different things by one fact, and both answers are kept. The seeded
// runs at the end show the rules add up: every copy the same, no word lost.

import test from 'node:test';
import assert from 'node:assert/strict';

import { openDocument } from '../server/engine.js';
import { BOTH, readBoth, rebaseBoth, writeBoth } from '../server/both.js';
import { applyBatch, attrOfElement, rebaseBatch, textOfElement } from '../server/sync.js';
import { dedupe, simulate } from './helpers/sync-sim.js';
import { rng, syntheticDoc } from './helpers/engine-docs.js';

const PAGE = `<!doctype html>
<html data-marble-id="h">
<head data-marble-id="hd"><title data-marble-id="t">Trip</title><script data-marble-id="js">let a = 1;
let b = 2;
let c = 3;</script></head>
<body data-marble-id="b">
  <h1 data-marble-id="h1">Weekend away</h1>
  <p data-marble-id="p" class="note">Bring the tent and the stove.</p>
  <ul data-marble-id="list">
    <li data-marble-id="milk" data-price="4" data-votes="2" style="color: red; order: 1" data-marble-part="item { price: money; done: yes/no }">Milk</li>
    <li data-marble-id="eggs">Eggs</li>
    <li data-marble-id="bread">Bread</li>
  </ul>
  <ul data-marble-id="later"></ul>
  <ul data-marble-id="never"></ul>
  <section data-marble-id="card"><h2 data-marble-id="card-h">Plan</h2><p data-marble-id="card-p">Leave at nine.</p><p data-marble-id="card-q">Lunch by the lake.</p></section>
  <table data-marble-id="tb"><tbody data-marble-id="tbb"><tr data-marble-id="r1"><td data-marble-id="c1">Fuel</td></tr><tr data-marble-id="r2"><td data-marble-id="c2">Food</td></tr></tbody></table>
  <dl data-marble-id="types"><dt data-marble-id="ty1" data-marble-key="walk">Walk</dt><dt data-marble-id="ty2" data-marble-key="swim">Swim</dt></dl>
  <div data-marble-id="plan"></div>
</body>
</html>
`;

// "Ben" lands first; then "Ana", whose batch was made before hearing of it.
function meet(ben, ana, { source = PAGE, own } = {}) {
  const doc = openDocument(source);
  const { record } = applyBatch(doc, ben, { client: 'x-ben', by: 'person', batch: 'b-1' });
  const result = rebaseBoth(doc, ana, { client: 'x-ana', by: 'person', who: 'Ana', batch: 'a-1', concurrent: [{ ...record, who: 'Ben', v: 1 }], own });
  return { doc, result, text: (id) => textOfElement(doc, id), attr: (id, n) => attrOfElement(doc, id, n), both: (id) => readBoth(attrOfElement(doc, id, BOTH)) };
}
const ANA = { by: 'person', who: 'Ana', client: 'x-ana' };
const set = (id, name, value, more) => ({ type: 'setAttr', id, name, value, ...more });
const say = (id, text, more) => ({ type: 'setText', id, text, ...more });

test('with nobody else in it, a batch lands as it was sent', () => {
  for (const ops of [[say('p', 'Bring the tent.')], [set('milk', 'data-price', '5')], [{ type: 'remove', id: 'eggs' }], [{ type: 'move', id: 'eggs', parentId: 'later', beforeId: null }]]) {
    const a = openDocument(PAGE), b = openDocument(PAGE);
    rebaseBoth(a, ops, { client: 'x', batch: 'q', concurrent: [] });
    applyBatch(b, ops, { client: 'x', batch: 'q' });
    assert.equal(a.source, b.source);
  }
});

test('a value set two ways: the first stays in effect and the other is kept with whose it is', () => {
  const { attr, both, result } = meet([set('milk', 'data-price', '45')], [set('milk', 'data-price', '54')]);
  assert.equal(attr('milk', 'data-price'), '45');
  assert.deepEqual(both('milk'), [{ of: 'data-price', v: '54', ...ANA }].map(({ of, v, by, who, client }) => ({ by, who, client, of, v })));
  assert.deepEqual(result.sides, [{ id: 'milk', of: 'data-price', op: 0 }]);
  assert.ok(result.fixIds.includes('milk'), 'the sender is told what it is now');
});

test('no disagreement: the same value, another value, or putting it back', () => {
  assert.deepEqual(meet([set('milk', 'data-price', '5')], [set('milk', 'data-price', '5')]).both('milk'), []);
  const two = meet([set('milk', 'data-price', '5')], [set('milk', 'data-votes', '3')]);
  assert.deepEqual([two.attr('milk', 'data-price'), two.attr('milk', 'data-votes'), two.both('milk').length], ['5', '3', 0]);
  const back = meet([set('milk', 'data-price', '5')], [set('milk', 'data-price', '6'), set('milk', 'data-price', '4')]);
  assert.equal(back.attr('milk', 'data-price'), '5');
});

test('using what somebody has just taken out brings it back, and says who took it out', () => {
  const m = meet([{ type: 'remove', id: 'ty2' }], [set('plan', 'data-type', 'swim')]);
  assert.ok(m.doc.has('ty2'));
  assert.equal(m.attr('plan', 'data-type'), 'swim');
  assert.deepEqual(m.both('ty2').map((e) => e.of), ['gone']);
});

test('what only the latest counts for: the last to say so is right, and nobody is asked', () => {
  const m = meet([set('milk', 'data-price', '69', { last: true })], [set('milk', 'data-price', '37', { last: true })]);
  assert.equal(m.attr('milk', 'data-price'), '37');
  assert.deepEqual(m.both('milk'), []);
});

test('two people adding to one number: both are counted', () => {
  const m = meet([set('milk', 'data-votes', '3', { sum: true })], [set('milk', 'data-votes', '4', { sum: true })]);
  assert.equal(m.attr('milk', 'data-votes'), '5');
  assert.deepEqual(m.both('milk'), []);
  // One each, from the same number: both write 3, and it is 4.
  const one = meet([set('milk', 'data-votes', '3', { sum: true })], [set('milk', 'data-votes', '3', { sum: true })]);
  assert.equal(one.attr('milk', 'data-votes'), '4');
  const c = meet([set('milk', 'data-price', '4.1', { sum: true })], [set('milk', 'data-price', '4.2', { sum: true })]);
  assert.equal(c.attr('milk', 'data-price'), '4.3', 'and not 4.3000000000000007');
});

test('classes, styles and declarations are brought together piece by piece', () => {
  const cls = meet([set('p', 'class', 'note big')], [set('p', 'class', 'note warm')]);
  assert.deepEqual(cls.attr('p', 'class').split(' ').sort(), ['big', 'note', 'warm']);
  const style = meet([set('milk', 'style', 'color: blue; order: 1')], [set('milk', 'style', 'color: red; order: 2')]);
  assert.match(style.attr('milk', 'style'), /color: blue/);
  assert.match(style.attr('milk', 'style'), /order: 2/);
  const part = meet([set('milk', 'data-marble-part', 'item { price: money; done: yes/no; shop: words }')], [set('milk', 'data-marble-part', 'item { price: number; done: yes/no }')]);
  assert.match(part.attr('milk', 'data-marble-part'), /price: number.*shop: words/);
  assert.deepEqual([cls, style].flatMap((m) => m.both('p').concat(m.both('milk'))), []);
  const same = meet([set('milk', 'style', 'color: blue; order: 1')], [set('milk', 'style', 'color: green; order: 1')]);
  assert.equal(same.attr('milk', 'style'), 'color: blue; order: 1');
  assert.equal(same.both('milk')[0].of, 'style');
});

test('words changed in two places are one sentence; in the same place, both are kept and nothing is wrapped', () => {
  const apart = meet([say('p', 'Bring the big tent and the stove.')], [say('p', 'Bring the tent and the stove and matches.')]);
  assert.equal(apart.text('p'), 'Bring the big tent and the stove and matches.');
  const same = meet([say('p', 'Bring the canoe and the stove.')], [say('p', 'Bring the kayak and the stove.')]);
  assert.equal(same.text('p'), 'Bring the canoe and the stove.');
  assert.deepEqual(same.both('p').map((e) => [e.of, e.v, e.who]), [['words', 'Bring the kayak and the stove.', 'Ana']]);
  assert.ok(!same.doc.source.includes('<marble-alt'));
});

const RICH = PAGE.replace('Bring the tent and the stove.', 'Bring the <b>tent</b> &amp; the stove.');
const fill = (id, html, more) => ({ type: 'setInner', id, html, ...more });
test('a sentence with bold in it is brought together as words are', () => {
  const inner = (r) => { const n = r.doc.node('p'); return r.doc.read(n.te, n.es); };
  const go = (ben, ana, source = RICH, own) => { const r = meet([ben], [ana], { source, own }); return [inner(r), r.both('p')]; };
  // Different places, one of them a new bold, one of them in the bold.
  assert.deepEqual(go(fill('p', 'Bring the <b>big tent</b> &amp; the stove.'), fill('p', 'Bring the <b>tent</b> &amp; the <i>stove</i>, please.')), ['Bring the <b>big tent</b> &amp; the <i>stove</i>, please.', []]);
  // Words on one side, markup on the other.
  assert.deepEqual(go(say('p', 'Bring the tent and the stove. Leave at nine.'), fill('p', 'Bring the <b>tent</b> and the stove.'), PAGE), ['Bring the <b>tent</b> and the stove. Leave at nine.', []]);
  assert.deepEqual(go(fill('p', 'Bring the <b>tent</b> and the stove.'), say('p', 'Bring the tent and the stove. Leave at nine & eat.'), PAGE), ['Bring the <b>tent</b> and the stove. Leave at nine &amp; eat.', []]);
  // The same words two ways, and marks that would cross: both kept.
  assert.deepEqual(go(fill('p', 'Bring the <b>tarp</b> &amp; the stove.'), fill('p', 'Bring the <b>boat</b> &amp; the stove.')), ['Bring the <b>tarp</b> &amp; the stove.', [{ of: 'inside', v: 'Bring the <b>boat</b> &amp; the stove.', ...ANA }].map(({ of, v, by, who, client }) => ({ by, who, client, of, v }))]);
  const [kept, sides] = go(fill('p', 'Bring <b>the tent</b> and the stove.'), fill('p', 'Bring the <i>tent and</i> the stove.'), PAGE);
  assert.equal(kept, 'Bring <b>the tent</b> and the stove.'); assert.equal(sides.length, 1);
  // Somebody who goes on writing before having seen it: read on what they had.
  const on = go(fill('p', 'Do bring the <b>tent</b> &amp; the stove. No'), fill('p', 'Bring the <b>tent</b> &amp; the stove. Now'), RICH, { inners: [{ id: 'p', v: 2, html: 'Bring the <b>tent</b> &amp; the stove. No' }] });
  assert.deepEqual(on[1], []); assert.equal(on[0], 'Do bring the <b>tent</b> &amp; the stove. Now');
});

test('somebody in the middle of a sentence finishes their own side of it', () => {
  const m = meet([say('p', 'Bring the canoe and the stove.')], [say('p', 'Bring the kayak and the stove.')]);
  const go = (ops, own) => rebaseBoth(m.doc, ops, { client: 'x-ana', by: 'person', who: 'Ana', batch: `a-${Math.random()}`, concurrent: [], own });
  go([say('p', 'Bring the kayak and the st', { side: true })]);
  go([say('p', 'Bring the kayak and two paddles.', { side: true })]);
  assert.equal(m.text('p'), 'Bring the canoe and the stove.');
  assert.deepEqual(m.both('p').map((e) => e.v), ['Bring the kayak and two paddles.'], 'one side, at its last words');
  // Sent before it had heard there was a choice: the host knows.
  go([say('p', 'Bring the kayak.')], m.result.own);
  assert.deepEqual([m.text('p'), m.both('p')[0].v], ['Bring the canoe and the stove.', 'Bring the kayak.']);
  // Without either, an edit is to what is in effect.
  go([say('p', 'Bring the canoe.')]);
  assert.equal(m.text('p'), 'Bring the canoe.');
});

test('three people: the first in effect, the other two kept', () => {
  const m = meet([set('milk', 'data-price', '45')], [set('milk', 'data-price', '54')]);
  const record = { client: 'x-ben', by: 'person', who: 'Ben', v: 1, changes: [{ kind: 'attr', id: 'milk', name: 'data-price', before: '4', op: 0 }] };
  rebaseBoth(m.doc, [set('milk', 'data-price', '60')], { client: 'x-cy', by: 'agent', who: 'Claude', batch: 'c', concurrent: [record] });
  assert.deepEqual(m.both('milk').map((e) => [e.who, e.by, e.v]), [['Ana', 'person', '54'], ['Claude', 'agent', '60']]);
});

test('choosing is an ordinary edit: the value, and the attribute without that entry', () => {
  const m = meet([set('milk', 'data-price', '45')], [set('milk', 'data-price', '54')]);
  const left = m.both('milk').slice(1);
  rebaseBoth(m.doc, [set('milk', 'data-price', '54'), set('milk', BOTH, writeBoth(left))], { client: 'x-ben', batch: 'pick', concurrent: [] });
  assert.equal(m.attr('milk', 'data-price'), '54');
  assert.ok(!m.doc.source.includes(BOTH), 'nothing of the choice stays in the file');
});

test('settling one choice while another is made on the same thing keeps the new one', () => {
  const start = PAGE.replace('data-marble-id="milk"', `data-marble-id="milk" ${BOTH}='${writeBoth([{ of: 'data-votes', v: '9', by: 'person', client: 'x-cy' }])}'`);
  const m = meet([set('milk', BOTH, writeBoth([{ of: 'data-votes', v: '9', by: 'person', client: 'x-cy' }, { of: 'data-price', v: '6', by: 'person', client: 'x-di' }]))], [set('milk', 'data-votes', '9'), set('milk', BOTH, null)], { source: start });
  assert.deepEqual(m.both('milk').map((e) => e.of), ['data-price']);
});

test('a value given new contents while somebody works inside: their work is done again on the new contents', () => {
  const html = '<h2 data-marble-id="card-h">The plan</h2><p data-marble-id="card-p">Leave at nine.</p><p data-marble-id="card-q">Lunch by the lake.</p><p data-marble-id="new1">Back by six.</p>';
  const m = meet([say('card-p', 'Leave at ten.'), { type: 'insert', parentId: 'card', beforeId: 'card-q', html: '<p data-marble-id="snack">Snacks.</p>' }], [{ type: 'setInner', id: 'card', html }]);
  assert.equal(m.text('card-p'), 'Leave at ten.');
  assert.equal(m.text('card-h'), 'The plan');
  for (const id of ['snack', 'new1']) assert.ok(m.doc.has(id));
  assert.deepEqual(m.both('card'), []);
});

test('new contents with no place for what somebody did: both kept', () => {
  const m = meet([say('card-p', 'Leave at ten.')], [{ type: 'setInner', id: 'card', html: '<h2 data-marble-id="card-h">Plan</h2><ol data-marble-id="ol"><li data-marble-id="s1">Go</li></ol>' }]);
  assert.equal(m.text('card-p'), 'Leave at ten.');
  assert.match(m.both('card')[0].v, /<ol data-marble-id="ol">/);
});

test('a change inside contents that were replaced goes into the old ones, which are kept beside the new', () => {
  const m = meet([{ type: 'setInner', id: 'card', html: '<h2 data-marble-id="n-h">New plan</h2>' }], [say('card-p', 'Leave at ten.')]);
  assert.equal(m.text('n-h'), 'New plan');
  assert.match(m.both('card')[0].v, /Leave at ten\./);
  assert.match(m.both('card')[0].v, /Lunch by the lake\./);
});

test('contents replaced twice: the first in effect, the second kept', () => {
  const m = meet([{ type: 'setInner', id: 'card', html: '<p data-marble-id="x1">One</p>' }], [{ type: 'setInner', id: 'card', html: '<p data-marble-id="x2">Two</p>' }]);
  assert.ok(m.doc.has('x1'));
  assert.equal(m.both('card')[0].v, '<p data-marble-id="x2">Two</p>');
});

test('script changed in two places merges; in the same place both are kept, and the page never runs half of each', () => {
  const s = (a, c) => ({ type: 'setInner', id: 'js', html: `let a = ${a};\nlet b = 2;\nlet c = ${c};` });
  const apart = meet([s(9, 3)], [s(1, 7)]);
  assert.equal(apart.doc.innerOf?.('js') ?? apart.doc.outerOf('js').replace(/<[^>]+>/g, ''), 'let a = 9;\nlet b = 2;\nlet c = 7;');
  const same = meet([s(9, 3)], [s(8, 3)]);
  assert.match(same.doc.outerOf('js'), /let a = 9;/);
  assert.match(same.both('js')[0].v, /let a = 8;/);
});

test('moved to two places: it stands where the first put it, and the other place is kept', () => {
  const m = meet([{ type: 'move', id: 'eggs', parentId: 'later', beforeId: null }], [{ type: 'move', id: 'eggs', parentId: 'never', beforeId: null }]);
  assert.match(m.doc.outerOf('later'), /Eggs/);
  assert.deepEqual(m.both('eggs').map((e) => [e.of, e.to]), [['place', { parent: 'never', before: null }]]);
  const same = meet([{ type: 'move', id: 'eggs', parentId: 'later', beforeId: null }], [{ type: 'move', id: 'eggs', parentId: 'later', beforeId: null }]);
  assert.deepEqual(same.both('eggs'), []);
});

test('two things added in one place both land, in one order everywhere', () => {
  const m = meet([{ type: 'insert', parentId: 'list', beforeId: null, html: '<li data-marble-id="jam">Jam</li>' }], [{ type: 'insert', parentId: 'list', beforeId: null, html: '<li data-marble-id="tea">Tea</li>' }]);
  assert.ok(m.doc.has('jam') && m.doc.has('tea'));
});

test('taken out by one and changed by the other stays, and says who took it out, in either order', () => {
  const after = meet([say('eggs', 'Eggs, a dozen')], [{ type: 'remove', id: 'eggs' }]);
  assert.equal(after.text('eggs'), 'Eggs, a dozen');
  assert.deepEqual(after.both('eggs').map((e) => [e.of, e.who]), [['gone', 'Ana']]);
  const before = meet([{ type: 'remove', id: 'eggs' }], [say('eggs', 'Eggs, a dozen')]);
  assert.equal(before.text('eggs'), 'Eggs, a dozen');
  assert.deepEqual(before.both('eggs').map((e) => [e.of, e.who]), [['gone', 'Ben']]);
  const order = [...before.doc.outerOf('list').matchAll(/<li [^>]*data-marble-id="(\w+)"/g)].map((x) => x[1]);
  assert.deepEqual(order, ['milk', 'eggs', 'bread'], 'where it was');
});

test('a row of a table comes back as a row, and a whole list with what was written in it', () => {
  const row = meet([{ type: 'remove', id: 'r2' }], [say('c2', 'Food and drink')]);
  assert.match(row.doc.outerOf('tbb'), /<tr [^>]*data-marble-id="r2"[^>]*><td data-marble-id="c2">Food and drink<\/td><\/tr>/);
  const deep = meet([{ type: 'remove', id: 'list' }], [say('milk', 'Oat milk')]);
  assert.equal(deep.text('milk'), 'Oat milk');
  assert.equal(deep.text('bread'), 'Bread');
  assert.deepEqual([deep.both('list').map((e) => e.of), deep.both('milk').length], [['gone'], 0]);
});

test('taking out what nobody touched is simply done', () => {
  const m = meet([say('milk', 'Oat milk')], [{ type: 'remove', id: 'eggs' }]);
  assert.ok(!m.doc.has('eggs'));
  assert.ok(!m.doc.source.includes(BOTH));
});

test('taking out what somebody has just started to use asks first, and names what uses it', () => {
  const m = meet([set('plan', 'data-type', 'swim')], [{ type: 'remove', id: 'ty2' }]);
  assert.ok(m.doc.has('ty2'));
  assert.deepEqual(m.both('ty2').map((e) => [e.of, e.for]), [['gone', 'plan']]);
  const added = meet([{ type: 'insert', parentId: 'plan', beforeId: null, html: '<p data-marble-id="act" data-type="swim">Lake</p>' }], [{ type: 'remove', id: 'ty2' }]);
  assert.equal(added.both('ty2')[0].for, 'act');
  const other = meet([set('plan', 'data-type', 'walk')], [{ type: 'remove', id: 'ty2' }]);
  assert.ok(!other.doc.has('ty2'), 'nobody uses that one');
});

test('a sender that did not say it can show two answers gets the old rules', () => {
  const doc = openDocument(PAGE);
  const { record } = applyBatch(doc, [set('milk', 'data-price', '45')], { client: 'x-ben', batch: 'b' });
  rebaseBatch(doc, [set('milk', 'data-price', '54')], { client: 'x-ana', batch: 'a', concurrent: [{ ...record, v: 1 }] });
  assert.equal(attrOfElement(doc, 'milk', 'data-price'), '54');
  assert.ok(!doc.source.includes(BOTH));
});

test('the attribute is read forgivingly: a hand-edited one never breaks a page', () => {
  for (const bad of ['', null, 'nonsense', '{}', '[1, null, {"v":"x"}]']) assert.deepEqual(readBoth(bad), []);
  assert.equal(writeBoth([]), null);
});

// ------------------------------------------------------------------ together

const SEEDS = Math.round(24 * Number(process.env.MARBLE_SYNC_SCALE || 1));
test(`${SEEDS} seeded runs, every clash kept: all copies the same bytes, and no word anybody typed is lost`, () => {
  const warn = console.warn;
  console.warn = () => {};
  let sides = 0;
  try {
    for (let seed = 101; seed < 101 + SEEDS; seed++) {
      const source = dedupe(syntheticDoc(rng(seed * 7919), { sections: 4 + (seed % 8) }));
      const { stats, diverged } = simulate({ seed, source, copies: 3 + (seed % 3), batches: 200, both: true, verify: seed % 3 === 0 });
      assert.deepEqual(diverged, [], `seed ${seed}: copies differ`);
      assert.deepEqual(stats.unexplained, [], `seed ${seed}: words lost`);
      assert.deepEqual(stats.unlanded, [], `seed ${seed}: words that never landed`);
      assert.deepEqual(stats.refusals, [], `seed ${seed}: refused`);
      assert.equal(stats.indexDrift, null);
      assert.equal(stats.fixMissing, 0);
      assert.equal(stats.forks, 0, 'nothing is wrapped');
      sides += stats.sides;
    }
  } finally { console.warn = warn; }
  assert.ok(sides > SEEDS * 10, `${sides} clashes met`);
});

test('a line with parts that have ids is joined as one without, as long as they are the same parts on every side', async () => {
  const { mergeMarkup } = await import('../server/both.js');
  const b = '<b data-marble-id="b1">tent</b>', a = '<a data-marble-id="a1" href="x">map</a>';
  assert.equal(mergeMarkup(`Bring the ${b} and ${a}.`, `Do bring the ${b} and ${a}.`, `Bring the ${b} and ${a}. Now.`), `Do bring the ${b} and ${a}. Now.`);
  assert.equal(mergeMarkup(`Bring the ${b}.`, 'Bring the <b data-marble-id="b1">big tent</b>.', `Bring the ${b}. Now.`), 'Bring the <b data-marble-id="b1">big tent</b>. Now.');
  // One of them took the bold away, or put another in: not the same parts.
  assert.equal(mergeMarkup(`Bring the ${b}.`, 'Bring the tent.', `Bring the ${b}. Now.`), null);
  assert.equal(mergeMarkup(`Bring the ${b}.`, `Bring the ${b} ${a}.`, `Bring the ${b}. Now.`), null);
  // Both moved it, to different places: it cannot be in two.
  const moved = mergeMarkup(`${b} one two three`, `one ${b} two three`, `one two three ${b}`);
  assert.ok(moved === null || moved.split('data-marble-id="b1"').length === 2, String(moved));
});

test('what is added once by two who had not heard of each other is there once', () => {
  const add = (html, more) => ({ type: 'insert', parentId: 'list', beforeId: null, html, ...more });
  const tea = (n) => `<li data-marble-id="otea-1" data-price="${n}">Tea</li>`;
  const { doc, attr } = meet([add(tea(3), { once: true })], [add(tea(4), { once: true })]);
  assert.equal(doc.source.match(/>Tea</g).length, 1);
  assert.equal(attr('otea-1', 'data-price'), '3');
  assert.equal(meet([add(tea(3))], [add(tea(4))]).doc.source.match(/>Tea</g).length, 2);
});
