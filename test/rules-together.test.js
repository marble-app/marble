// Two changes that each keep a page's rule, and break it between them.
import test from 'node:test';
import assert from 'node:assert/strict';

import { openDocument } from '../server/engine.js';
import { readBoth, rebaseBoth } from '../server/both.js';
import { check, parseHTML } from '../lib/records/node.js';

const row = (id, at = '') => `<li data-marble-id="${id}" data-marble-part="aim { share: percent, min 0; lead: yes/no, only one; open: yes/no, only one, look }" ${at}></li>`;
const page = `<!doctype html><html><head></head><body data-marble-id="b"><main data-marble-id="m" data-marble-part="plan { aims: list of aim; must: sum(aims.share) <= 100 'The shares come to more than 100%' }"><ul data-marble-id="u" data-marble-field="aims">${row('a1', 'data-share="50" data-lead="" data-open=""')}${row('a2', 'data-share="30"')}${row('a3', 'data-share="10"')}</ul></main></body></html>`;
const set = (id, name, value, more = {}) => ({ type: 'setAttr', id, name, value, ...more });
function both(ada, ben) {
  const doc = openDocument(page);
  const a = rebaseBoth(doc, ada, { client: 'a', by: 'person', who: 'Ada', batch: 'a1' });
  const b = rebaseBoth(doc, ben, { client: 'b', by: 'person', who: 'Ben', batch: 'b1', concurrent: [a.record] });
  return { src: doc.source, sides: b.sides };
}
const at = (src, id, name) => parseHTML(src).querySelector(`[data-marble-id="${id}"]`).getAttribute(name);
const bothOn = (src, id) => readBoth(at(src, id, 'data-marble-both'));

test('two shares that come to too much between them: the second is kept beside, with the rule', () => {
  const { src, sides } = both([set('a1', 'data-share', '58')], [set('a2', 'data-share', '40')]);
  assert.equal(at(src, 'a1', 'data-share'), '58');
  assert.equal(at(src, 'a2', 'data-share'), '30');
  assert.equal(sides.length, 1);
  assert.deepEqual(bothOn(src, 'a2').map((e) => [e.of, e.v, e.who, e.says]), [['data-share', '40', 'Ben', 'The shares come to more than 100%']]);
  assert.deepEqual(check(src).warnings, []);
});
test('two that fit beside each other are both in effect', () => {
  const { src, sides } = both([set('a1', 'data-share', '55')], [set('a2', 'data-share', '35')]);
  assert.equal(sides.length, 0);
  assert.match(src, /data-share="55"/); assert.match(src, /data-share="35"/);
});
test('only one of a list is on, whoever turned on which', () => {
  const { src } = both([set('a2', 'data-lead', ''), set('a1', 'data-lead', null)], [set('a3', 'data-lead', ''), set('a1', 'data-lead', null)]);
  assert.equal(src.match(/ data-lead=""/g).length, 1);
  assert.deepEqual(bothOn(src, 'a3').map((e) => [e.of, e.v]), [['data-lead', '']]);
});
test('which one is open is where somebody looks: the last one is', () => {
  const { src, sides } = both([set('a2', 'data-open', '', { look: true }), set('a1', 'data-open', null, { look: true })], [set('a3', 'data-open', '', { look: true }), set('a1', 'data-open', null, { look: true })]);
  assert.equal(sides.length, 0);
  assert.equal(src.match(/ data-open=""/g).length, 1);
  assert.equal(at(src, 'a3', 'data-open'), '');
});

test('a place in the list that goes with a refused answer is kept beside with it', () => {
  const party = (id, more) => `<li data-marble-id="${id}" data-marble-key="${id}" data-marble-part="party { state: waiting | seated; at: words }" ${more}></li>`;
  const src = `<!doctype html><html><head></head><body data-marble-id="b"><main data-marble-id="m" data-marble-part="room { parties: list of party; must: count(parties where state = seated) <= 1 'Somebody is already sitting there' }"><ul data-marble-id="w" data-marble-field="parties where state = waiting">${party('p1', 'data-state="waiting"')}${party('p2', 'data-state="waiting"')}${party('p3', 'data-state="waiting"')}</ul><ul data-marble-id="s" data-marble-field="parties where state = seated"></ul></main></body></html>`;
  const doc = openDocument(src), seat = (id) => [set(id, 'data-at', 't12'), set(id, 'data-state', 'seated'), { type: 'move', id, parentId: 's', beforeId: null }];
  const a = rebaseBoth(doc, seat('p1'), { client: 'a', by: 'person', who: 'Ada', batch: 'a1' });
  const b = rebaseBoth(doc, seat('p2'), { client: 'b', by: 'person', who: 'Ben', batch: 'b1', concurrent: [a.record] });
  const inside = (id) => [...parseHTML(doc.source).querySelector(`[data-marble-id="${id}"]`).children].map((e) => e.getAttribute('data-marble-id'));
  assert.deepEqual([inside('s'), inside('w')], [['p1'], ['p2', 'p3']]);
  assert.equal(at(doc.source, 'p2', 'data-state'), 'waiting');
  assert.deepEqual(bothOn(doc.source, 'p2').map((e) => [e.of, e.says]), ['data-at', 'data-state', 'place'].map((of) => [of, 'Somebody is already sitting there']));
  assert.ok(b.fixIds.includes('s') && b.fixIds.includes('w'), 'the sender puts it back where it was');
});

const books = () => {
  const book = (id) => `<li data-marble-id="${id}" data-marble-key="${id}" data-marble-part="book { state: next | reading | done }" data-state="next"></li>`, list = (id, state, inside = '') => `<ul data-marble-id="${id}" data-marble-field="books where state = ${state}">${inside}</ul>`;
  const doc = openDocument(`<!doctype html><html><head></head><body data-marble-id="b"><main data-marble-id="m" data-marble-part="shelf { books: list of book }">${list('n', 'next', ['b1', 'b2', 'b3'].map(book).join(''))}${list('r', 'reading')}${list('d', 'done')}</main></body></html>`);
  const inside = (id) => [...parseHTML(doc.source).querySelector(`[data-marble-id="${id}"]`).children].map((e) => e.getAttribute('data-marble-id')).join(' ');
  const meet = (ada, ben) => { const a = rebaseBoth(doc, ada, { client: 'a', by: 'person', who: 'Ada', batch: 'a1' }), b = rebaseBoth(doc, ben, { client: 'b', by: 'person', who: 'Ben', batch: 'b1', concurrent: [a.record] }); return { a, b, n: inside('n'), r: inside('r'), d: inside('d'), src: doc.source }; };
  return meet;
};
const go = (id, state, list) => [set(id, 'data-state', state), { type: 'move', id, parentId: list, beforeId: null }], first = (id) => [{ type: 'move', id, parentId: 'n', beforeId: 'b1' }];
test('which list it is in counts for more than where in the list, whoever is first', () => {
  for (const [ada, ben] of [[first('b3'), go('b3', 'reading', 'r')], [go('b3', 'reading', 'r'), first('b3')]]) {
    const m = books()(ada, ben);
    assert.deepEqual([m.n, m.r, at(m.src, 'b3', 'data-state'), m.b.sides.length], ['b1 b2', 'b3', 'reading', 0]);
  }
  // There and back is back.
  const back = books()(first('b3'), [...go('b3', 'reading', 'r'), set('b3', 'data-state', 'next'), { type: 'move', id: 'b3', parentId: 'n', beforeId: null }]);
  assert.deepEqual([back.r, at(back.src, 'b3', 'data-state')], ['', 'next']);
});
test('two lists for one thing: the second is kept beside, the state and the place', () => {
  const m = books()(go('b3', 'reading', 'r'), go('b3', 'done', 'd'));
  assert.deepEqual([m.n, m.r, m.d, at(m.src, 'b3', 'data-state')], ['b1 b2', 'b3', '', 'reading']);
  assert.deepEqual(bothOn(m.src, 'b3').map((e) => [e.of, e.v ?? e.to.parent]), [['data-state', 'done'], ['place', 'd']]);
});
