// The vocabulary, read back. `affords` touches four DOM members — nodeType,
// hasAttribute, getAttribute and parentElement — which is few enough that the
// page it reads can be built here, out of objects, and the answers checked
// without a browser. That is the point of it being a reader: it has no
// behaviour to observe.
import test from 'node:test';
import assert from 'node:assert/strict';

import '../runtime/affords.js';

const V = () => globalThis.marbleVocabulary;

/** An element, as much of one as a reader needs. */
const node = (attrs = {}, children = []) => {
  const el = {
    nodeType: 1,
    attrs: { ...attrs },
    parentElement: null,
    hasAttribute: (name) => Object.prototype.hasOwnProperty.call(el.attrs, name) && el.attrs[name] !== null,
    getAttribute: (name) => (Object.prototype.hasOwnProperty.call(el.attrs, name) ? el.attrs[name] : null),
    setAttribute: (name, value) => { el.attrs[name] = String(value); },
  };
  for (const child of children) child.parentElement = el;
  return el;
};

test('an element in a sortable list is moved by a move op, and the group travels with the answer', () => {
  const item = node({ 'data-marble-id': 'c1' });
  const list = node({ 'data-marble-sortable': 'cards' }, [item]);
  const read = V().affords(item);
  assert.equal(read.id, 'c1');
  assert.equal(read.move.kind, 'sortable');
  assert.equal(read.move.group, 'cards');
  assert.equal(read.move.op, 'move');
  assert.equal(read.move.container, list);
  assert.equal(read.size, null);
});

test('a piece on a canvas is moved by a style op, and a canvas that is off affords nothing', () => {
  const piece = node({ 'data-marble-id': 'a' });
  node({ 'data-marble-canvas': '' }, [piece]);
  const read = V().affords(piece);
  assert.equal(read.move.kind, 'canvas');
  assert.equal(read.move.op, 'setAttr');
  assert.equal(read.move.name, 'style');

  const settled = node({ 'data-marble-id': 'b' });
  node({ 'data-marble-canvas': 'off' }, [settled]);
  assert.equal(V().affords(settled).move, null, 'a canvas showing a settled arrangement is not a canvas to drag on');
});

test('a transient wrapper between a piece and its list is not the list', () => {
  const item = node({ 'data-marble-id': 'c1' });
  const chrome = node({ 'data-marble-transient': '' }, [item]);
  const list = node({ 'data-marble-sortable': 'cards' }, [chrome]);
  assert.equal(V().affords(item).move.container, list, 'an outline in the way does not cost a piece its list');
});

test('resizable says which axes, and an empty value means both', () => {
  assert.equal(V().affords(node({ 'data-marble-resizable': '' })).size.axes, 'wh');
  assert.equal(V().affords(node({ 'data-marble-resizable': 'w' })).size.axes, 'w');
  assert.equal(V().affords(node({ 'data-marble-resizable': 'h' })).size.axes, 'h');
  assert.equal(V().affords(node({ 'data-marble-resizable': 'wh' })).size.axes, 'wh');
  assert.equal(V().affords(node({ 'data-marble-resizable': 'WH' })).size.axes, 'wh', 'the value is not shouted at');
  assert.equal(V().affords(node({})).size, null);
});

test('the state affordances come back as what they write, and a document with its own vocabulary gets null', () => {
  const read = V().affords(node({
    'data-marble-editable': '',
    'data-marble-removable': '',
    'data-marble-selectable': '',
    'data-marble-toggle': 'data-done:yes|no',
    'data-marble-step': 'data-weeks:1:12',
  }));
  assert.equal(read.text, true);
  assert.equal(read.remove, true);
  assert.equal(read.pick, true);
  assert.deepEqual(read.attrs, [
    { kind: 'toggle', name: 'data-done:yes|no' },
    { kind: 'step', name: 'data-weeks:1:12' },
  ]);

  // The whole reason this is a reader and not a wirer: a document that invented
  // its own attributes is not broken, it is undeclared, and a caller that
  // offers the gesture anyway knows what it is doing.
  const foreign = node({ 'data-drag-me': 'yes' });
  const answer = V().affords(foreign);
  assert.deepEqual(
    { move: answer.move, size: answer.size, text: answer.text },
    { move: null, size: null, text: false },
  );
  assert.deepEqual(V().affords(null).move, null);
});

test('styleWith writes declarations without laundering the rest of the line', () => {
  const el = node({ style: 'left:24px;top:12px;--tint:blue' });
  assert.equal(V().styleWith(el, { width: '320px' }), 'width:320px;left:24px;top:12px;--tint:blue');
  assert.equal(
    V().styleWith(el, { left: '40px', top: '0px' }),
    'left:40px;top:0px;--tint:blue',
    'writing a declaration replaces that one and keeps every other, in its order',
  );
  assert.equal(V().styleWith(el, { left: null }), 'top:12px;--tint:blue', 'null drops it');
  assert.equal(V().styleWith(node({}), { width: '10px' }), 'width:10px');
  assert.equal(V().styleWith('width:1px', { height: '2px' }), 'height:2px;width:1px', 'a string is a style too');
  assert.equal(V().styleWith(el, { fontSize: '13px' }).startsWith('font-size:13px'), true, 'camelCase is the same declaration');
});
