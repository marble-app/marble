import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, parseSource } from '../server/patcher.js';
import { classifyOverlap, createTouched, diffSources, forkAlt, idsOfOps, mergeOps, mergeWrite } from '../server/collab.js';
import { sliceOf } from '../server/patcher.js';

const doc = (body) => `<!doctype html>
<html data-marble-id="html">
<body data-marble-id="body">
<main data-marble-id="root">
${body}</main>
</body>
</html>
`;

test('diffSources is a no-op when the two sources are the same bytes', () => {
  const source = doc('  <h1 data-marble-id="h">Hello</h1>\n');
  assert.deepEqual(diffSources(source, source), []);
});

test('a same-id text change is a setText on that id', () => {
  const prior = doc('  <h1 data-marble-id="h">Hello</h1>\n');
  const incoming = doc('  <h1 data-marble-id="h">Hello world</h1>\n');
  const ops = diffSources(prior, incoming);
  assert.deepEqual(ops, [{ type: 'setText', id: 'h', text: 'Hello world' }]);
  assert.equal(applyOps(prior, ops), incoming);
});

test('a whitespace-only rewrite is not a write to every id', () => {
  const compact = doc('  <h1 data-marble-id="h">Hello</h1>\n  <p data-marble-id="p">Body</p>\n');
  const pretty = doc('  <h1 data-marble-id="h">\n    Hello\n  </h1>\n  <p data-marble-id="p">\n    Body\n  </p>\n');
  assert.deepEqual(diffSources(compact, pretty), []);
  assert.deepEqual(diffSources(pretty, compact), []);
});

test('a new element is an insert under its parent', () => {
  const prior = doc('  <h1 data-marble-id="h">Hello</h1>\n');
  const incoming = doc('  <h1 data-marble-id="h">Hello</h1>\n  <p data-marble-id="p">Body</p>\n');
  const ops = diffSources(prior, incoming);
  assert.deepEqual(ops, [
    {
      type: 'insert',
      html: '<p data-marble-id="p">Body</p>',
      parentId: 'root',
      beforeId: null,
    },
  ]);
  assert.match(applyOps(prior, ops), /<p data-marble-id="p">Body<\/p>/);
});

test('a missing element is a remove of that id', () => {
  const prior = doc('  <h1 data-marble-id="h">Hello</h1>\n  <p data-marble-id="p">Body</p>\n');
  const incoming = doc('  <h1 data-marble-id="h">Hello</h1>\n');
  const ops = diffSources(prior, incoming);
  assert.deepEqual(ops, [{ type: 'remove', id: 'p' }]);
  assert.doesNotMatch(applyOps(prior, ops), /data-marble-id="p"/);
});

test('an attribute change is a setAttr on that id', () => {
  const prior = doc('  <h1 data-marble-id="h">Hello</h1>\n');
  const incoming = doc('  <h1 data-marble-id="h" class="hero">Hello</h1>\n');
  const ops = diffSources(prior, incoming);
  assert.deepEqual(ops, [{ type: 'setAttr', id: 'h', name: 'class', value: 'hero' }]);
  assert.match(applyOps(prior, ops), /class="hero"/);
});

const nested = doc(`  <section data-marble-id="hero">
    <h1 data-marble-id="h">Hello</h1>
    <p data-marble-id="p">Body</p>
  </section>
`);

test('the same id in both sets forks at that id', () => {
  const result = classifyOverlap(['h'], ['h'], parseSource(nested));
  assert.deepEqual(result.forkAt, ['h']);
  assert.deepEqual(result.apply, []);
});

test('siblings both-apply — neither write contains the other', () => {
  const result = classifyOverlap(['p'], ['h'], parseSource(nested));
  assert.deepEqual(result.forkAt, []);
  assert.deepEqual(result.apply, ['p']);
});

test('a write to the parent forks at the parent, not the child', () => {
  const result = classifyOverlap(['hero'], ['h'], parseSource(nested));
  assert.deepEqual(result.forkAt, ['hero']);
  assert.deepEqual(result.apply, []);
});

test('a write to the child while the parent is touched also forks at the parent', () => {
  const result = classifyOverlap(['h'], ['hero'], parseSource(nested));
  assert.deepEqual(result.forkAt, ['hero']);
  assert.deepEqual(result.apply, []);
});

test('nested overlap forks once at the parent, not at every nested id', () => {
  const result = classifyOverlap(['hero', 'h'], ['h'], parseSource(nested));
  assert.deepEqual(result.forkAt, ['hero']);
  assert.deepEqual(result.apply, []);
});

test('nothing forks when the session has not touched the tree', () => {
  const result = classifyOverlap(['h', 'p', 'hero'], [], parseSource(nested));
  assert.deepEqual(result.forkAt, []);
  assert.deepEqual(result.apply, ['h', 'p', 'hero']);
});

test('forkAlt wraps the node in marble-alt and remints both versions', () => {
  const prior = doc('  <h1 data-marble-id="h">Yours</h1>\n');
  const minted = ['you1', 'agent1'];
  const ops = forkAlt(prior, 'h', '<h1 data-marble-id="h">Theirs</h1>', {
    you: 'you',
    agent: 'claude',
    newId: () => minted.shift(),
  });
  const out = applyOps(prior, ops);
  assert.match(out, /<marble-alt data-marble-id="h" data-marble-active="you">/);
  assert.match(out, /data-marble-id="you1"/);
  assert.match(out, /data-marble-id="agent1"/);
  assert.match(out, /data-marble-alt="you"/);
  assert.match(out, /data-marble-alt="claude"/);
  assert.match(out, /data-marble-by="person"/);
  assert.match(out, /data-marble-by="agent"/);
  assert.match(out, /Yours/);
  assert.match(out, /Theirs/);
  assert.doesNotMatch(out, /<h1 data-marble-id="h"/);
});

test('mergeWrite applies a disjoint insert and leaves the touched node alone', () => {
  const prior = doc('  <h1 data-marble-id="h">Hello</h1>\n');
  const incoming = doc('  <h1 data-marble-id="h">Hello</h1>\n  <p data-marble-id="p">Body</p>\n');
  const { source, forks } = mergeWrite(prior, incoming, { touchedIds: ['h'] });
  assert.deepEqual(forks, []);
  assert.match(source, /<h1 data-marble-id="h">Hello<\/h1>/);
  assert.match(source, /<p data-marble-id="p">Body<\/p>/);
});

test('mergeWrite forks a both-touched heading and still applies a disjoint insert', () => {
  const prior = doc('  <h1 data-marble-id="h">Yours</h1>\n');
  const incoming = doc('  <h1 data-marble-id="h">Theirs</h1>\n  <p data-marble-id="p">Body</p>\n');
  const minted = ['you1', 'agent1'];
  const { source, forks } = mergeWrite(prior, incoming, {
    touchedIds: ['h'],
    agent: 'claude',
    newId: () => minted.shift(),
  });
  assert.deepEqual(forks, ['h']);
  assert.match(source, /<marble-alt data-marble-id="h" data-marble-active="you">/);
  assert.match(source, /Yours/);
  assert.match(source, /Theirs/);
  assert.match(source, /<p data-marble-id="p">Body<\/p>/);
});

test('mergeWrite with an empty touched set is last-write-wins on the changed ids', () => {
  const prior = doc('  <h1 data-marble-id="h">Yours</h1>\n');
  const incoming = doc('  <h1 data-marble-id="h">Theirs</h1>\n');
  const { source, forks } = mergeWrite(prior, incoming, { touchedIds: [] });
  assert.deepEqual(forks, []);
  assert.match(source, /<h1 data-marble-id="h">Theirs<\/h1>/);
  assert.doesNotMatch(source, /marble-alt/);
});

test('mergeOps classifies a batch of ops the same way a Write would', () => {
  const prior = doc('  <h1 data-marble-id="h">Yours</h1>\n');
  const { source, forks } = mergeOps(
    prior,
    [
      { type: 'setText', id: 'h', text: 'Theirs' },
      { type: 'insert', html: '<p data-marble-id="p">Body</p>', parentId: 'root', beforeId: null },
    ],
    { touchedIds: ['h'], agent: 'claude', newId: (() => {
      const minted = ['you1', 'agent1'];
      return () => minted.shift();
    })() },
  );
  assert.deepEqual(forks, ['h']);
  assert.match(source, /Yours/);
  assert.match(source, /Theirs/);
  assert.match(source, /<p data-marble-id="p">Body<\/p>/);
});

test('unwrapping a fork is a remove of the alt then an insert of the kept child', async () => {
  const { guardOps } = await import('../server/guard.js');
  const prior = `<!doctype html>
<html><head><title>Fork</title></head>
<body data-marble-id="b">
  <marble-alt data-marble-id="h" data-marble-active="agent:c1">
    <h1 data-marble-id="ha" data-marble-alt="agent:c1" data-marble-by="agent">Theirs</h1>
  </marble-alt>
  <p data-marble-id="p">Body</p>
</body></html>
`;
  const next = guardOps(prior, [
    { type: 'remove', id: 'h' },
    { type: 'insert', html: '<h1 data-marble-id="h">Theirs</h1>', parentId: 'b', beforeId: 'p' },
  ]);
  assert.match(next, /<h1 data-marble-id="h">Theirs<\/h1>/);
  assert.doesNotMatch(next, /marble-alt/);
  assert.match(next, /<p data-marble-id="p">Body<\/p>/);
});

test('undo of an agent turn does not fork against that turn\'s own ids', () => {
  const touched = createTouched();
  touched.note('garden', 'agent:c1', ['h', 'q2']);
  touched.note('garden', 'tab', ['new']);
  assert.deepEqual(touched.except('garden', 'agent-undo:c1').sort(), ['new']);
  assert.deepEqual(touched.except('garden', 'agent:c1').sort(), ['new']);
  assert.deepEqual(touched.except('garden', 'tab').sort(), ['h', 'q2']);
});

test('a stylesheet edit is a setInner, because setText would escape the CSS', () => {
  const prior = doc('  <style data-marble-id="s">.a { color: red; }</style>\n');
  const incoming = doc('  <style data-marble-id="s">.a > b { color: red; }</style>\n');
  const ops = diffSources(prior, incoming);
  assert.deepEqual(ops, [{ type: 'setInner', id: 's', html: '.a > b { color: red; }' }]);
  assert.equal(applyOps(prior, ops), incoming);
});

test('<body> is never a fork point: an attribute on it lands beside an edit inside it', () => {
  const prior = doc('  <h1 data-marble-id="h">Hello</h1>\n');
  const incoming = prior.replace('<body data-marble-id="body">', '<body data-marble-id="body" style="--rail: 320px">');
  const merged = mergeWrite(prior, incoming, { touchedIds: ['h'] });
  assert.deepEqual(merged.forks, []);
  assert.match(merged.source, /<body [^>]*style="--rail: 320px"/);
  assert.doesNotMatch(merged.source, /marble-alt/);
});

test('forking says so when the element has no addressed parent to wrap it in', () => {
  const prior = doc('  <h1 data-marble-id="h">Hello</h1>\n');
  assert.throws(() => forkAlt(prior, 'html', '<html data-marble-id="html"></html>'), /no addressed parent/);
});

// A fork that already exists is the two writers' disagreement, made visible.
// Anything that lands on it afterwards — picking a side, dropping a version,
// editing inside one — is somebody settling that disagreement, and must never
// be read as a second one. Before this rule, every click on the fork bar
// forked the fork again, and each fork carried a copy of the whole thing:
// the document doubled per click until the server ran out of stack.
const forked = () => doc(
  '  <marble-alt data-marble-id="s" data-marble-active="you">'
  + '<style data-marble-alt="you" data-marble-by="person" data-marble-id="a">.a{}</style>'
  + '<style data-marble-alt="agent" data-marble-by="agent" data-marble-id="b">.b{}</style>'
  + '</marble-alt>\n',
);

test('picking a side of an existing fork never forks again', () => {
  const touched = ['s', 'b']; // the agent's turn wrote the block this fork wraps
  const pick = mergeOps(forked(), [{ type: 'setAttr', id: 's', name: 'data-marble-active', value: 'agent' }], { touchedIds: touched });
  assert.deepEqual(pick.forks, []);
  assert.equal((pick.source.match(/<marble-alt/g) ?? []).length, 1);
  assert.match(pick.source, /data-marble-active="agent"/);
});

test('dropping or editing a version inside a fork never forks again', () => {
  const touched = ['s', 'b'];
  const drop = mergeOps(forked(), [{ type: 'remove', id: 'b' }], { touchedIds: touched });
  assert.deepEqual(drop.forks, []);
  assert.doesNotMatch(drop.source, /data-marble-id="b"/);
  const edit = mergeWrite(forked(), forked().replace('.b{}', '.b{color:red}'), { touchedIds: touched });
  assert.deepEqual(edit.forks, []);
  assert.equal((edit.source.match(/<marble-alt/g) ?? []).length, 1);
  assert.match(edit.source, /\.b\{color:red\}/);
});

test('re-forking a fork adds one version, never a copy of the whole fork', () => {
  const prior = forked();
  const incoming = prior.replace('.b{}', '.b{color:red}').replace('data-marble-active="you"', 'data-marble-active="agent"');
  const ops = forkAlt(prior, 's', sliceOf(incoming, 's').html);
  assert.equal(ops.length, 1);
  assert.match(ops[0].html, /^<style /);
  assert.match(ops[0].html, /\.b\{color:red\}/);
  const source = applyOps(prior, ops);
  assert.equal((source.match(/<marble-alt/g) ?? []).length, 1);
  assert.equal((source.match(/<style /g) ?? []).length, 3);
});

test('idsOfOps survives an insert carrying hundreds of thousands of ids', () => {
  const html = '<p data-marble-id="x"></p>'.repeat(300_000);
  assert.deepEqual(idsOfOps([{ type: 'insert', html }]), ['x']);
});

test('forgetting a writer drops what it touched in every document', () => {
  const touched = createTouched();
  touched.note('garden', 'agent:c1', ['h']);
  touched.note('lawn', 'agent:c1', ['q']);
  touched.note('garden', 'tab', ['new']);
  touched.forget('agent:c1');
  assert.deepEqual(touched.all('garden'), ['new']);
  assert.deepEqual(touched.all('lawn'), []);
  assert.deepEqual(touched.except('garden', 'tab'), []);
});

// The Agents page grew a 69KB stylesheet out of one 4KB one: every save by an
// outside writer handed the whole <marble-alt> back, and forking a fork nested
// it, so the subtree doubled each round.
test('re-forking a fork reads the wrapper for versions instead of nesting it', () => {
  const forked = doc(
    '  <marble-alt data-marble-id="h" data-marble-active="you">\n' +
      '    <h1 data-marble-id="you1" data-marble-alt="you" data-marble-by="person">Yours</h1>\n' +
      '    <h1 data-marble-id="a1" data-marble-alt="agent" data-marble-by="agent">Theirs</h1>\n' +
      '  </marble-alt>\n',
  );
  // The writer saved the document it was given, wrapper and all, changing nothing.
  const roundTripped =
    '<marble-alt data-marble-id="h" data-marble-active="you">\n' +
    '    <h1 data-marble-id="you1" data-marble-alt="you" data-marble-by="person">Yours</h1>\n' +
    '    <h1 data-marble-id="a1" data-marble-alt="agent" data-marble-by="agent">Theirs</h1>\n' +
    '  </marble-alt>';
  assert.deepEqual(forkAlt(forked, 'h', roundTripped, { newId: () => 'nope' }), []);

  // A third reading arrives inside the same wrapper: it lands flat, as a version.
  const withThird = roundTripped.replace(
    '  </marble-alt>',
    '    <h1 data-marble-id="a2" data-marble-alt="agent" data-marble-by="agent">Ours</h1>\n  </marble-alt>',
  );
  const ops = forkAlt(forked, 'h', withThird, { agent: 'claude', newId: () => 'agent2' });
  const out = applyOps(forked, ops);
  assert.match(out, /<h1 [^>]*data-marble-id="agent2"[^>]*>Ours<\/h1>/);
  assert.equal(out.match(/<marble-alt/g).length, 1, 'no wrapper nested inside the wrapper');
  assert.equal(out.match(/data-marble-alt="claude"/g).length, 1, 'the new version is marked once');
});

// A regenerated document gives its body a new id. That is the same body.
test('a re-identified body diffs as its children, never as a removal of the document', () => {
  const page = (bid, hid) => `<!doctype html>\n<html lang="en">\n<head><title>x</title></head>\n<body data-marble-id="${bid}">\n<h1 data-marble-id="${hid}">Agents</h1>\n</body>\n</html>\n`;
  const ops = diffSources(page('body1', 'h1'), page('body2', 'h2'));
  assert.equal(ops.some((op) => op.type === 'remove' && op.id === 'body1'), false, 'the body is not removed');
  assert.deepEqual(ops.filter((op) => op.type === 'remove').map((op) => op.id), ['h1']);
  const insert = ops.find((op) => op.type === 'insert');
  assert.equal(insert.parentId, 'body1', 'the new heading is inserted under the body the document has');
  assert.match(insert.html, /data-marble-id="h2"/);
  const out = applyOps(page('body1', 'h1'), ops);
  assert.match(out, /<body data-marble-id="body1">/);
  assert.match(out, /<h1 data-marble-id="h2">Agents<\/h1>/);
  assert.doesNotMatch(out, /h1"/);
});

// ------------------------------------------------ merging keeps the writer's bytes

const page = ({ css = '.a { color: red; }', script = 'window.x = 1;', h = 'Hello', p = 'Body' } = {}) => `<!doctype html>
<html data-marble-id="html">
<head>
  <title>Page</title>
  <style>${css}</style>
</head>
<body data-marble-id="body">
<main data-marble-id="root">
  <h1 data-marble-id="h">${h}</h1>
  <p data-marble-id="p">${p}</p>
</main>
<script>${script}</script>
</body>
</html>
`;

test('a write nothing overlaps lands as its own bytes, exactly', () => {
  const prior = page();
  const incoming = page({ css: '.a { color: blue; }', script: 'window.x = 2;', p: 'New body' })
    .replace('<p data-marble-id="p">', '<p data-marble-id="p" class="wide">')
    .replace('\n</main>', '\n  <!-- a note -->\n</main>')
    .replace('<html data-marble-id="html">', '<html data-marble-id="html" lang="en">');
  const merged = mergeWrite(prior, incoming, { touchedIds: ['h'] });
  assert.deepEqual(merged.forks, []);
  assert.equal(merged.source, incoming);
  // The ops still describe the addressed part of the change, for open pages.
  assert.deepEqual(merged.ops.map((op) => [op.type, op.id]), [['setAttr', 'html'], ['setAttr', 'p'], ['setText', 'p']]);
});

test('a stylesheet without an id survives a whole-file rewrite', () => {
  // The bug this fixes: a fresh document kept its old <style> after a rewrite,
  // because the merge rebuilt the file from the ops, and an id-less <style> has none.
  const prior = page();
  const incoming = page({ css: '.a { color: green; } .b { margin: 0; }' });
  const merged = mergeWrite(prior, incoming, { touchedIds: [] });
  assert.equal(merged.source, incoming);
  assert.deepEqual(merged.ops, []);
});

test('when a write forks, its head and body scripts still come through', () => {
  const prior = page({ h: 'Yours' });
  const incoming = page({ h: 'Theirs', css: '.a { color: green; }', script: 'window.x = 3;' });
  const minted = ['you1', 'agent1'];
  const merged = mergeWrite(prior, incoming, { touchedIds: ['h'], agent: 'claude', newId: () => minted.shift() });
  assert.deepEqual(merged.forks, ['h']);
  assert.match(merged.source, /<marble-alt data-marble-id="h" data-marble-active="you">/);
  assert.match(merged.source, /Yours/);
  assert.match(merged.source, /Theirs/);
  assert.match(merged.source, /<style>\.a \{ color: green; \}<\/style>/);
  assert.match(merged.source, /<script>window\.x = 3;<\/script>/);
  assert.doesNotMatch(merged.source, /color: red|window\.x = 1/);
});

test('forks form where they did before, against the per-op merge', async () => {
  const old = await import('./oracle/collab-0.2.4.js');
  const prior = doc(nested.slice(nested.indexOf('  <section'), nested.indexOf('</main>')));
  // Whether the result is rebuilt from prior (something overlapped) or is the
  // incoming bytes (nothing did).
  const writes = [
    [prior.replace('Hello', 'Hi'), ['h'], 'rebuilt'],
    [prior.replace('Hello', 'Hi'), ['p'], 'incoming'],
    [prior.replace('Hello', 'Hi').replace('Body', 'Text'), ['hero'], 'rebuilt'],
    // Removed by the writer while the person is in it: kept, as before.
    [prior.replace('<p data-marble-id="p">Body</p>', ''), ['p'], 'rebuilt'],
    [prior.replace('Hello', 'Hi'), [], 'incoming'],
  ];
  for (const [incoming, touchedIds, kind] of writes) {
    const mint = () => {
      let n = 0;
      return () => `m${n++}`;
    };
    const before = old.mergeWrite(prior, incoming, { touchedIds, newId: mint() });
    const after = mergeWrite(prior, incoming, { touchedIds, newId: mint() });
    assert.deepEqual(after.forks, before.forks);
    assert.deepEqual(after.ops, before.ops);
    // The head and body are the same on both sides here, so a rebuilt result
    // is the old one exactly, and a result with no fork is the incoming bytes.
    assert.equal(after.source, kind === 'rebuilt' ? before.source : incoming);
  }
});

test('mergeOps that forks nothing is the batch applied, with the diff worked out on demand', () => {
  const prior = page();
  const ops = [
    { type: 'setText', id: 'p', text: 'Changed' },
    { type: 'insert', html: '<p data-marble-id="q">More</p>', parentId: 'root', beforeId: null },
  ];
  const merged = mergeOps(prior, ops, { touchedIds: ['h'] });
  assert.deepEqual(merged.forks, []);
  assert.equal(merged.source, applyOps(prior, ops));
  assert.deepEqual(merged.ops.map((op) => [op.type, op.id ?? op.parentId]), [['insert', 'root'], ['setText', 'p']]);
});
