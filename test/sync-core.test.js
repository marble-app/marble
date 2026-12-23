// The rules of server/sync.js, one at a time. The convergence test
// (test/convergence.test.js) is what shows they add up.

import test from 'node:test';
import assert from 'node:assert/strict';

import { openDocument } from '../server/engine.js';
import { applyOps } from '../server/patcher.js';
import { applyBatch, fixesFor, rebaseBatch, seededIds, textOfElement } from '../server/sync.js';

const PAGE = `<!doctype html>
<html data-marble-id="h">
<head data-marble-id="hd">
  <title data-marble-id="t">Page</title>
  <style data-marble-id="css">.a { color: red; }</style>
</head>
<body data-marble-id="b">
  <main data-marble-id="m">
    <h1 data-marble-id="h1">Title</h1>
    <p data-marble-id="p1">The cat sat on the mat.</p>
    <section data-marble-id="s">
      <h2 data-marble-id="s-h">Section</h2>
      <p data-marble-id="s-p">Body <b data-marble-id="s-b">bold</b></p>
    </section>
    <ul data-marble-id="u">
      <li data-marble-id="l1">one</li>
      <li data-marble-id="l2">two</li>
      <li data-marble-id="l3">three</li>
    </ul>
    <ol data-marble-id="o"></ol>
    <table data-marble-id="tb"><tbody data-marble-id="tbb"><tr data-marble-id="tr"><td data-marble-id="td">cell</td></tr></tbody></table>
    <marble-alt data-marble-id="alt" data-marble-active="you"><p data-marble-id="alt-a" data-marble-alt="you">Mine</p><p data-marble-id="alt-b" data-marble-alt="agent">Theirs</p></marble-alt>
  </main>
</body>
</html>
`;

// A document, the records of what "other" did to it, then `incoming` rebased.
function scenario(theirs, incoming, { source = PAGE, by = 'person', batch = 'in-1' } = {}) {
  const doc = openDocument(source);
  const concurrent = [];
  for (const [k, ops] of (Array.isArray(theirs[0]) ? theirs : [theirs]).entries()) {
    if (!ops.length) continue;
    concurrent.push(applyBatch(doc, ops, { client: `other${k}`, by: 'person', batch: `o-${k}` }).record);
  }
  const before = doc.source;
  const result = rebaseBatch(doc, incoming, { client: 'me', by, batch, concurrent });
  return { doc, result, before, concurrent };
}

const has = (doc, id) => doc.has(id);
const outer = (doc, id) => doc.outerOf(id);

// ------------------------------------------------------------ applyBatch

test('applyBatch applies as sent, byte for byte what applyOps does, and records each change compactly', () => {
  const ops = [
    { type: 'setText', id: 'p1', text: 'The dog sat.' },
    { type: 'setAttr', id: 'h1', name: 'class', value: 'big' },
    { type: 'setInner', id: 'o', html: '<li data-marble-id="n1">new</li>' },
    { type: 'remove', id: 'l2' },
    { type: 'insert', parentId: 'u', beforeId: 'l1', html: '<li data-marble-id="l0">zero</li>' },
    { type: 'move', id: 'l3', parentId: 'u', beforeId: 'l0' },
    { type: 'setAttr', id: 's', name: 'data-view', value: 'grid', look: true },
  ];
  const doc = openDocument(PAGE);
  const { source, ops: applied, record } = applyBatch(doc, ops, { client: 'me', by: 'person', batch: 'b1' });
  assert.equal(source, applyOps(PAGE, ops));
  assert.equal(doc.source, source);
  assert.deepEqual(applied, ops);
  assert.equal(record.client, 'me');
  assert.equal(record.by, 'person');
  const kinds = record.changes.map((c) => [c.op, c.kind, c.id]);
  assert.deepEqual(kinds, [
    [0, 'text', 'p1'], [1, 'attr', 'h1'], [2, 'inner', 'o'], [3, 'remove', 'l2'], [4, 'insert', 'l0'], [5, 'move', 'l3'], [6, 'look', 's'],
  ]);
  const [text, attr, inner, remove, insert, move, look] = record.changes;
  assert.equal(text.before, 'The cat sat on the mat.');
  assert.equal(text.parent, 'm');
  assert.equal(attr.before, null);
  assert.equal(inner.before, '');
  assert.deepEqual(inner.ids, []);
  assert.equal(remove.before, '<li data-marble-id="l2">two</li>');
  assert.deepEqual(remove.ids, ['l2']);
  assert.equal(remove.parent, 'u');
  assert.deepEqual(insert.added, ['l0']);
  assert.equal(insert.parent, 'u');
  assert.equal(insert.at, 'l1');
  assert.equal(move.from, 'u');
  assert.equal(move.parent, 'u');
  assert.equal(look.as, 'attr');
  assert.equal(look.before, null);
  // No copy of the document anywhere in it.
  assert.ok(JSON.stringify(record).length < 1200);
});

test('a record holds what changed, not the document: a word in a 2 MB page records a word', () => {
  const big = PAGE.replace('</main>', `${'<p>filler filler filler</p>\n'.repeat(80_000)}</main>`);
  const doc = openDocument(big);
  const { record } = applyBatch(doc, [{ type: 'setText', id: 'p1', text: 'x' }], { client: 'a' });
  assert.ok(JSON.stringify(record).length < 200);
});

test('rebaseBatch with nothing concurrent is applyBatch, refusals included', () => {
  const ops = [{ type: 'setText', id: 'p1', text: 'Hi' }, { type: 'remove', id: 'l1' }];
  const a = openDocument(PAGE);
  const b = openDocument(PAGE);
  const x = applyBatch(a, ops, { client: 'c', batch: 'z' });
  const y = rebaseBatch(b, ops, { client: 'c', batch: 'z', concurrent: [] });
  assert.equal(x.source, y.source);
  assert.deepEqual(x.ops, y.ops);
  assert.deepEqual(x.record, y.record);
  assert.deepEqual([y.forks, y.dropped, y.fixIds], [[], [], []]);

  const doc = openDocument(PAGE);
  assert.throws(() => rebaseBatch(doc, [{ type: 'setText', id: 'nope', text: 'x' }], { concurrent: [] }), /no node/);
  assert.throws(() => rebaseBatch(doc, [{ type: 'setText', id: 's', text: 'x' }], { concurrent: [] }), /would replace 3 addressed/);
  assert.throws(() => rebaseBatch(doc, [{ type: 'bogus' }], { concurrent: [] }), /unknown type/);
  assert.throws(() => rebaseBatch(doc, [{ type: 'insert', parentId: 'u', html: '<li data-marble-id="l1">dup</li>' }], { concurrent: [] }), /twice/);
  // A refused batch leaves the document as it was.
  assert.equal(doc.source, PAGE);
});

// ------------------------------------------------------------ rule 1: looks

test('rule 1: a look is last-write-wins and never forks', () => {
  const { doc, result } = scenario(
    [{ type: 'setAttr', id: 's', name: 'data-view', value: 'grid', look: true }],
    [{ type: 'setAttr', id: 's', name: 'data-view', value: 'list', look: true }],
  );
  assert.deepEqual(result.forks, []);
  assert.match(outer(doc, 's'), /data-view="list"/);
  assert.deepEqual(result.fixIds, ['s']); // the sender's copy applied grid after its list
});

test('rule 1: a concurrent look is not a content change, so it forks nothing', () => {
  const { doc, result } = scenario(
    [{ type: 'setAttr', id: 's-p', name: 'data-open', value: '1', look: true }],
    [{ type: 'setInner', id: 's', html: '<h2 data-marble-id="s-h">New</h2>' }],
  );
  assert.deepEqual(result.forks, []);
  assert.equal(textOfElement(doc, 's'), 'New');
});

test('rule 1: a look whose target is gone is dropped', () => {
  const { result } = scenario([{ type: 'remove', id: 's' }], [{ type: 'setAttr', id: 's-p', name: 'data-open', value: '1', look: true }]);
  assert.deepEqual(result.dropped, [{ index: 0, reason: 'removed' }]);
  assert.deepEqual(result.ops, []);
});

// ------------------------------------------------------------ rule 2: attributes

test('rule 2: the same attribute, concurrently: the incoming batch wins, no fork', () => {
  const { doc, result } = scenario([{ type: 'setAttr', id: 'h1', name: 'class', value: 'red' }], [{ type: 'setAttr', id: 'h1', name: 'class', value: 'blue' }]);
  assert.deepEqual(result.forks, []);
  assert.match(outer(doc, 'h1'), /class="blue"/);
  assert.deepEqual(result.fixIds, ['h1']);
});

test('rule 2: different attributes both stand', () => {
  const { doc, result } = scenario([{ type: 'setAttr', id: 'h1', name: 'class', value: 'red' }], [{ type: 'setAttr', id: 'h1', name: 'title', value: 'T' }]);
  assert.match(outer(doc, 'h1'), /class="red"/);
  assert.match(outer(doc, 'h1'), /title="T"/);
  assert.deepEqual(result.forks, []);
});

// ------------------------------------------------------------ rule 3: text

test('rule 3: disjoint edits to one text merge into one setText', () => {
  const { doc, result } = scenario(
    [{ type: 'setText', id: 'p1', text: 'The cat sat on the red mat.' }],
    [{ type: 'setText', id: 'p1', text: 'The black cat sat on the mat.' }],
  );
  assert.deepEqual(result.ops, [{ type: 'setText', id: 'p1', text: 'The black cat sat on the red mat.' }]);
  assert.equal(textOfElement(doc, 'p1'), 'The black cat sat on the red mat.');
  assert.deepEqual(result.fixIds, ['p1']);
  assert.deepEqual(result.forks, []);
});

test('rule 3: the base is the earliest concurrent before, across several batches', () => {
  const { doc } = scenario(
    [
      [{ type: 'setText', id: 'p1', text: 'The cat sat on the mat!' }],
      [{ type: 'setText', id: 'p1', text: 'Today the cat sat on the mat!' }],
    ],
    [{ type: 'setText', id: 'p1', text: 'The cat sat on the big mat.' }],
  );
  assert.equal(textOfElement(doc, 'p1'), 'Today the cat sat on the big mat!');
});

test('rule 3: overlapping edits fork, both words kept', () => {
  const { doc, result } = scenario([{ type: 'setText', id: 'p1', text: 'The dog sat on the mat.' }], [{ type: 'setText', id: 'p1', text: 'The cow sat on the mat.' }]);
  assert.equal(result.forks.length, 1);
  assert.equal(result.forks[0].id, 'p1');
  const alt = outer(doc, result.forks[0].wrapper);
  assert.match(alt, /The dog sat/);
  assert.match(alt, /The cow sat/);
  // The version in the document is the other writer's, under its own id.
  assert.equal(textOfElement(doc, 'p1'), 'The dog sat on the mat.');
  assert.deepEqual(result.fixIds, ['m']);
});

// ------------------------------------------------------------ rule 4: setInner

test('rule 4: setInner against a concurrent change inside forks', () => {
  const { doc, result } = scenario([{ type: 'setText', id: 's-h', text: 'Renamed' }], [{ type: 'setInner', id: 's', html: '<p data-marble-id="s-q">Replaced</p>' }]);
  assert.equal(result.forks.length, 1);
  const alt = outer(doc, result.forks[0].wrapper);
  assert.match(alt, /Renamed/);
  assert.match(alt, /Replaced/);
  // Every id of the version in the document is where it was.
  for (const id of ['s', 's-h', 's-p', 's-b']) assert.ok(has(doc, id), id);
  assert.ok(!has(doc, 's-q'), 'the incoming version is re-minted');
});

test('rule 4: setInner against a concurrent attribute on the element itself does not fork', () => {
  const { doc, result } = scenario([{ type: 'setAttr', id: 's', name: 'class', value: 'wide' }], [{ type: 'setInner', id: 's', html: '<p data-marble-id="s-q">Replaced</p>' }]);
  assert.deepEqual(result.forks, []);
  assert.match(outer(doc, 's'), /class="wide"/);
  assert.ok(has(doc, 's-q'));
});

test('rule 4: an op inside what a concurrent setInner replaced: applied if the id survived, else dropped', () => {
  const kept = scenario(
    [{ type: 'setInner', id: 's', html: '<h2 data-marble-id="s-h">Kept</h2>' }],
    [{ type: 'setAttr', id: 's-h', name: 'class', value: 'x' }, { type: 'setText', id: 's-b', text: 'gone' }],
  );
  assert.match(outer(kept.doc, 's-h'), /class="x"/);
  assert.deepEqual(kept.result.dropped, [{ index: 1, reason: 'replaced' }]);
});

// ------------------------------------------------------------ rule 5: remove

test('rule 5: remove against a concurrent edit inside forks, the current content active', () => {
  const { doc, result } = scenario([{ type: 'setText', id: 's-h', text: 'Edited' }], [{ type: 'remove', id: 's' }], { by: 'agent' });
  assert.equal(result.forks.length, 1);
  const { wrapper } = result.forks[0];
  const alt = outer(doc, wrapper);
  assert.match(alt, new RegExp(`^<marble-alt data-marble-id="${wrapper}" data-marble-active="person:other0">`));
  assert.match(alt, /data-marble-id="s"[^>]*>|<section[^>]*data-marble-id="s"/);
  assert.match(alt, /data-marble-alt="agent:me" data-marble-by="agent" data-marble-client="me" data-marble-removed=""><\/section>/);
  assert.equal(textOfElement(doc, 's-h'), 'Edited');
});

test('rule 5: remove with nothing changed inside wins; ops on what it removed are dropped', () => {
  const won = scenario([{ type: 'setAttr', id: 'p1', name: 'class', value: 'x' }], [{ type: 'remove', id: 's' }]);
  assert.ok(!has(won.doc, 's'));
  assert.deepEqual(won.result.forks, []);
  const after = scenario([{ type: 'remove', id: 's' }], [{ type: 'setText', id: 's-h', text: 'late' }, { type: 'insert', parentId: 's', beforeId: null, html: '<p>late</p>' }]);
  assert.deepEqual(after.result.dropped, [{ index: 0, reason: 'removed' }, { index: 1, reason: 'removed' }]);
  assert.equal(after.doc.source, after.before);
});

test('rule 5: a removal inside, or a move out of it, is not work the remove would lose', () => {
  const { doc, result } = scenario([{ type: 'remove', id: 's-b' }], [{ type: 'remove', id: 's' }]);
  assert.deepEqual(result.forks, []);
  assert.ok(!has(doc, 's'));
});

// ------------------------------------------------------------ rule 6: insert

test('rule 6: before gone or moved out → the end of the parent; parent gone → dropped', () => {
  const gone = scenario([{ type: 'remove', id: 'l2' }], [{ type: 'insert', parentId: 'u', beforeId: 'l2', html: '<li data-marble-id="x">x</li>' }]);
  assert.deepEqual(gone.doc.node('u').c.map((c) => c.id), ['l1', 'l3', 'x']);
  assert.ok(gone.result.fixIds.includes('u'));
  const moved = scenario([{ type: 'move', id: 'l2', parentId: 'o', beforeId: null }], [{ type: 'insert', parentId: 'u', beforeId: 'l2', html: '<li data-marble-id="x">x</li>' }]);
  assert.deepEqual(moved.doc.node('u').c.map((c) => c.id), ['l1', 'l3', 'x']);
  const parent = scenario([{ type: 'remove', id: 'u' }], [{ type: 'insert', parentId: 'u', beforeId: null, html: '<li data-marble-id="x">x</li>' }, { type: 'setText', id: 'x', text: 'y' }]);
  assert.deepEqual(parent.result.dropped, [{ index: 0, reason: 'removed' }, { index: 1, reason: 'removed' }]);
});

test('rule 6: inserts at the same point keep the order the sender saw (its own first)', () => {
  const { doc, result } = scenario(
    [[{ type: 'insert', parentId: 'u', beforeId: null, html: '<li data-marble-id="a1">a1</li>' }], [{ type: 'insert', parentId: 'u', beforeId: null, html: '<li data-marble-id="a2">a2</li>' }]],
    [{ type: 'insert', parentId: 'u', beforeId: null, html: '<li data-marble-id="mine">mine</li>' }],
  );
  assert.deepEqual(doc.node('u').c.map((c) => c.id), ['l1', 'l2', 'l3', 'mine', 'a1', 'a2']);
  // That is what the sender's copy has after applying the others: nothing to fix.
  assert.deepEqual(result.fixIds, []);
});

test('rule 6: ids that collide with the document are re-minted, and later ops follow', () => {
  const { doc, result } = scenario(
    [{ type: 'insert', parentId: 'o', beforeId: null, html: '<li data-marble-id="k1">theirs</li>' }],
    [{ type: 'insert', parentId: 'u', beforeId: null, html: '<li data-marble-id="k1">mine</li>' }, { type: 'setText', id: 'k1', text: 'mine, edited' }],
  );
  assert.equal(textOfElement(doc, 'k1'), 'theirs');
  const minted = result.ops[0].html.match(/data-marble-id="([^"]+)"/)[1];
  assert.notEqual(minted, 'k1');
  assert.deepEqual(result.ops[1], { type: 'setText', id: minted, text: 'mine, edited' });
  assert.equal(textOfElement(doc, minted), 'mine, edited');
  assert.ok(result.fixIds.includes('u'));
});

// ------------------------------------------------------------ rule 7: move

test('rule 7: move of a removed element, into a removed parent, or into itself → dropped', () => {
  const a = scenario([{ type: 'remove', id: 'l2' }], [{ type: 'move', id: 'l2', parentId: 'o', beforeId: null }]);
  assert.deepEqual(a.result.dropped, [{ index: 0, reason: 'removed' }]);
  const b = scenario([{ type: 'remove', id: 'o' }], [{ type: 'move', id: 'l2', parentId: 'o', beforeId: null }]);
  assert.deepEqual(b.result.dropped, [{ index: 0, reason: 'removed' }]);
  assert.ok(b.result.fixIds.includes('u'));
  const c = scenario([{ type: 'move', id: 'u', parentId: 's', beforeId: null }], [{ type: 'move', id: 's', parentId: 'u', beforeId: null }]);
  assert.deepEqual(c.result.dropped, [{ index: 0, reason: 'cycle' }]);
});

test('rule 7: concurrent moves of one element: last write wins', () => {
  const { doc, result } = scenario([{ type: 'move', id: 'l1', parentId: 'o', beforeId: null }], [{ type: 'move', id: 'l1', parentId: 'u', beforeId: null }]);
  assert.deepEqual(doc.node('u').c.map((c) => c.id), ['l2', 'l3', 'l1']);
  assert.deepEqual(result.forks, []);
  assert.deepEqual([...result.fixIds].sort(), ['o', 'u']);
});

// ------------------------------------------------------------ rule 8: forks

test('rule 8: fork shape — fresh wrapper id, original ids kept, incoming re-minted, labelled', () => {
  const { doc, result } = scenario(
    [{ type: 'setText', id: 'p1', text: 'The dog sat on the mat.' }],
    [{ type: 'setText', id: 'p1', text: 'The cow sat on the mat.' }, { type: 'setAttr', id: 'p1', name: 'class', value: 'mine' }],
    { by: 'agent' },
  );
  const [{ id, wrapper }] = result.forks;
  assert.equal(id, 'p1');
  assert.notEqual(wrapper, 'p1');
  const wrap = doc.node(wrapper);
  assert.equal(wrap.tag, 'marble-alt');
  assert.deepEqual(wrap.c.map((c) => c.id).slice(0, 1), ['p1']);
  const versions = wrap.c;
  assert.equal(versions.length, 2);
  assert.match(outer(doc, 'p1'), /data-marble-alt="person:other0"/);
  assert.match(outer(doc, 'p1'), /data-marble-by="person"/);
  assert.match(outer(doc, 'p1'), /data-marble-client="other0"/);
  const mine = versions[1];
  assert.match(outer(doc, mine.id), /data-marble-alt="agent:me" data-marble-by="agent" data-marble-client="me"/);
  // The sender's later op on p1 means its own version.
  assert.match(outer(doc, mine.id), /class="mine"/);
  assert.doesNotMatch(outer(doc, 'p1'), /class="mine"/);
  assert.match(outer(doc, wrapper), new RegExp(`data-marble-active="person:other0"`));
  // Everyone else receives the fork as ops; the sender through a fix of the parent.
  assert.ok(result.ops.some((op) => op.type === 'insert' && op.html.startsWith('<marble-alt')));
  assert.deepEqual(fixesFor(doc, result.fixIds).map((f) => f.id), ['m']);
});

test('rule 8: nothing inside a <marble-alt> forks again; html/head/body and table cells never fork', () => {
  const inAlt = scenario([{ type: 'setText', id: 'alt-a', text: 'Yours' }], [{ type: 'setText', id: 'alt-a', text: 'Ours' }]);
  assert.deepEqual(inAlt.result.forks, []);
  assert.deepEqual(inAlt.result.lww, ['alt-a']);
  assert.equal(textOfElement(inAlt.doc, 'alt-a'), 'Ours');
  // A clean merge inside one still merges.
  const merged = scenario([{ type: 'setText', id: 'alt-a', text: 'Mine, edited' }], [{ type: 'setText', id: 'alt-a', text: 'Oh, Mine' }]);
  assert.equal(textOfElement(merged.doc, 'alt-a'), 'Oh, Mine, edited');

  const cell = scenario([{ type: 'setText', id: 'td', text: 'theirs' }], [{ type: 'setText', id: 'td', text: 'mine' }]);
  assert.deepEqual(cell.result.forks, []);
  assert.deepEqual(cell.result.lww, ['td']);

  const style = scenario([{ type: 'setInner', id: 'css', html: '.a{color:blue}' }], [{ type: 'setInner', id: 'css', html: '.a{color:green}' }]);
  assert.deepEqual(style.result.forks, []);
  assert.equal(style.doc.outerOf('css'), '<style data-marble-id="css">.a{color:green}</style>');
});

test('rule 8: a fork that cannot stand is undone, and the op is last-write-wins', () => {
  const doc = openDocument(PAGE);
  const concurrent = [applyBatch(doc, [{ type: 'setText', id: 'p1', text: 'The dog sat on the mat.' }], { client: 'o' }).record];
  const before = doc.source;
  // Stand-in for a parser that refuses the version where it lands.
  const step = doc.step.bind(doc);
  doc.step = (op) => {
    if (op.type === 'insert' && /data-marble-alt="person:me"/.test(op.html)) throw new Error('refused');
    return step(op);
  };
  const result = rebaseBatch(doc, [{ type: 'setText', id: 'p1', text: 'The cow sat on the mat.' }], { client: 'me', concurrent });
  assert.deepEqual(result.forks, []);
  assert.deepEqual(result.lww, ['p1']);
  assert.deepEqual(result.ops, [{ type: 'setText', id: 'p1', text: 'The cow sat on the mat.' }]);
  assert.equal(doc.source, before.replace('The dog sat', 'The cow sat'));
  assert.deepEqual(result.record.changes.map((c) => c.kind), ['text']);
});

// ------------------------------------------------------------ rule 9

test('rule 9: the same document, ops and records give the same answer; ids follow the batch id', () => {
  const run = (batch) => scenario([{ type: 'setText', id: 'p1', text: 'The dog sat on the mat.' }], [{ type: 'setText', id: 'p1', text: 'The cow sat on the mat.' }], { batch });
  const a = run('b-1');
  const b = run('b-1');
  const c = run('b-2');
  assert.deepEqual(a.result, b.result);
  assert.equal(a.doc.source, b.doc.source);
  assert.notEqual(a.result.forks[0].wrapper, c.result.forks[0].wrapper);
  const mint = seededIds('k');
  const again = seededIds('k');
  for (let i = 0; i < 20; i++) assert.equal(mint(), again());
});

// ------------------------------------------------------------ naming by path

test('assignId whose path a concurrent change reshuffled is dropped, with what it named', () => {
  const src = PAGE.replace('<li data-marble-id="l2">two</li>', '<li>two</li>');
  // html > body > main > ul > [1] is the second <li>.
  const path = [1, 0, 3, 1];
  const { result } = scenario(
    [{ type: 'insert', parentId: 'u', beforeId: 'l1', html: '<li data-marble-id="l0">zero</li>' }],
    [{ type: 'assignId', path, id: 'named' }, { type: 'setText', id: 'named', text: 'TWO' }],
    { source: src },
  );
  assert.deepEqual(result.dropped, [{ index: 0, reason: 'moved' }, { index: 1, reason: 'moved' }]);
  assert.ok(result.fixIds.includes('u'));
});

test('two clients naming one element: the second one is renamed onto the first', () => {
  const src = PAGE.replace('<li data-marble-id="l2">two</li>', '<li>two</li>');
  const path = [1, 0, 3, 1];
  const { doc, result } = scenario([{ type: 'assignId', path, id: 'first' }], [{ type: 'assignId', path, id: 'second' }, { type: 'setText', id: 'second', text: 'TWO' }], { source: src });
  assert.equal(textOfElement(doc, 'first'), 'TWO');
  assert.ok(!doc.has('second'));
  assert.deepEqual(result.ops, [{ type: 'setText', id: 'first', text: 'TWO' }]);
});

test('a fix with nothing addressed to carry it asks for a reload', () => {
  const src = PAGE.replace('<head data-marble-id="hd">', '<head>').replace('<html data-marble-id="h">', '<html>').replace('<title data-marble-id="t">', '<title>');
  const { result } = scenario([{ type: 'assignId', path: [0, 0], id: 'first' }], [{ type: 'assignId', path: [0, 0], id: 'second' }], { source: src });
  assert.equal(result.reload, true);
});
