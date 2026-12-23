import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, applyOps } from '../server/patcher.js';

const fixture = (body) => `<!doctype html>
<html>
<body>
<main data-marble-id="root">
  <section data-marble-id="a">
    <h3 data-marble-id="ah">Alpha</h3>
  </section>
  <section data-marble-id="b">
    <h3 data-marble-id="bh">Beta</h3>
  </section>
${body ?? ''}</main>
</body>
</html>
`;

test('move reorders the source and preserves indentation', () => {
  const out = applyOp(fixture(), {
    type: 'move',
    id: 'b',
    parentId: 'root',
    beforeId: 'a',
  });

  assert.match(out, /<main data-marble-id="root">\n  <section data-marble-id="b">/);
  assert.ok(out.indexOf('"b"') < out.indexOf('"a"'));
  // Nothing outside the moved element changed.
  assert.equal(out.split('\n').length, fixture().split('\n').length);
  assert.match(out, /^ {4}<h3 data-marble-id="bh">Beta<\/h3>$/m);
});

test('move to end of parent lands before the closing tag', () => {
  const out = applyOp(fixture(), { type: 'move', id: 'a', parentId: 'root', beforeId: null });
  assert.ok(out.indexOf('"a"') > out.indexOf('"b"'));
  assert.match(out, / {2}<section data-marble-id="a">[\s\S]*\n<\/main>/);
});

test('setText replaces only the inner range and escapes markup', () => {
  const out = applyOp(fixture(), { type: 'setText', id: 'ah', text: 'A < B & C' });
  assert.match(out, /<h3 data-marble-id="ah">A &lt; B &amp; C<\/h3>/);
  assert.match(out, /<h3 data-marble-id="bh">Beta<\/h3>/);
});

test('assignId resolves an element path, skipping transient nodes', () => {
  const source = `<!doctype html>
<html>
<body>
<div data-marble-transient>ghost</div>
<main>
  <p>one</p>
  <p>two</p>
</main>
</body>
</html>
`;
  // html > body(1) > main(0) > p(1)
  const out = applyOp(source, { type: 'assignId', path: [1, 0, 1], id: 'k3f9' });
  assert.match(out, /<p data-marble-id="k3f9">two<\/p>/);
  assert.match(out, /<p>one<\/p>/);
});

test('assignId is idempotent', () => {
  const once = applyOp(fixture(), { type: 'assignId', path: [1, 0, 0], id: 'zzz' });
  assert.equal(once, fixture());
});

test('setAttr adds, replaces, and removes', () => {
  const added = applyOp(fixture(), { type: 'setAttr', id: 'a', name: 'class', value: 'lead' });
  assert.match(added, /<section class="lead" data-marble-id="a">/);

  const replaced = applyOp(added, { type: 'setAttr', id: 'a', name: 'class', value: 'tail' });
  assert.match(replaced, /<section class="tail" data-marble-id="a">/);

  const removed = applyOp(replaced, { type: 'setAttr', id: 'a', name: 'class', value: null });
  assert.match(removed, /<section data-marble-id="a">/);
});

test('remove takes the element and its blank line', () => {
  const out = applyOp(fixture(), { type: 'remove', id: 'a' });
  assert.doesNotMatch(out, /Alpha/);
  assert.match(out, /Beta/);
  assert.doesNotMatch(out, /\n\n/);
});

test('insert at end of parent keeps the closing tag indented', () => {
  const nested = `<!doctype html>
<html>
<body>
  <main data-marble-id="root">
    <p data-marble-id="a">one</p>
  </main>
</body>
</html>
`;
  const out = applyOp(nested, {
    type: 'insert',
    html: '<p>two</p>',
    parentId: 'root',
    beforeId: null,
  });

  assert.match(out, /^ {4}<p>two<\/p>$/m);
  assert.match(out, /^ {2}<\/main>$/m, 'closing tag keeps its own indentation');
  assert.equal(out.split('\n').length, nested.split('\n').length + 1);
});

test('setText is refused on raw text elements, setInner is not', () => {
  const source = `<!doctype html>
<html>
<head>
<style data-marble-id="css">
.a > .b { color: red }
</style>
</head>
<body><main data-marble-id="root"></main></body>
</html>
`;

  assert.throws(
    () => applyOp(source, { type: 'setText', id: 'css', text: '.a > .b { color: blue }' }),
    /use setInner/,
  );

  const out = applyOp(source, {
    type: 'setInner',
    id: 'css',
    html: '\n.a > .b { color: blue }\n',
  });
  assert.match(out, /\.a > \.b \{ color: blue \}/, 'the child combinator survives verbatim');
  assert.doesNotMatch(out, /&gt;/);
});

test('a batch of ops applies in order', () => {
  const out = applyOps(fixture(), [
    { type: 'move', id: 'b', parentId: 'root', beforeId: 'a' },
    { type: 'setText', id: 'bh', text: 'Beta prime' },
  ]);
  assert.ok(out.indexOf('"b"') < out.indexOf('"a"'));
  assert.match(out, /Beta prime/);
});

test('untouched bytes are preserved exactly', () => {
  const source = fixture();
  const out = applyOp(source, { type: 'setText', id: 'ah', text: 'Alpha!' });
  const [before] = source.split('<h3 data-marble-id="ah">');
  assert.ok(out.startsWith(before));
});

test('insert into an empty parent does not chew the opening tag', () => {
  const source = `<!doctype html>
<html>
<body>
<div class="reply" data-marble-id="slot" data-marble-selectable></div>
</body>
</html>
`;
  const out = applyOps(source, [
    {
      type: 'insert',
      parentId: 'slot',
      beforeId: null,
      html: '<p data-marble-id="child">Hi</p>',
    },
    { type: 'setAttr', id: 'child', name: 'data-marble-intent', value: 'x' },
  ]);
  assert.match(out, /data-marble-id="slot" data-marble-selectable>/);
  assert.match(out, /data-marble-intent="x"/);
  assert.match(out, /data-marble-id="child"/);
  assert.match(out, /data-marble-selectable>/);
  assert.doesNotMatch(out, /data-marble-selecta>/);
});
