// A model's reply is untrusted input headed for a file you keep, so the
// interesting cases here are all the ways it is allowed to be wrong.

import test from 'node:test';
import assert from 'node:assert/strict';
import { validateOps, collectSlices, extractJson, buildPrompt, checkFactory } from '../server/intent.js';

const SOURCE = `<!doctype html>
<html>
<head><style data-marble-id="css">:root{--accent:#9bb6cf}</style></head>
<body>
<main data-marble-id="root">
  <h1 data-marble-id="title">Hello</h1>
  <div data-marble-id="card"><p data-marble-id="body">Words.</p></div>
</main>
</body>
</html>
`;

test('a well formed edit passes and is stripped to the fields the patcher reads', () => {
  const [op] = validateOps(
    [{ type: 'setText', id: 'title', text: 'Hi', confidence: 0.9, why: 'shorter' }],
    SOURCE,
  );
  assert.deepEqual(op, { type: 'setText', id: 'title', text: 'Hi' });
});

test('an id the document does not have is refused', () => {
  assert.throws(
    () => validateOps([{ type: 'setAttr', id: 'ghost', name: 'class', value: 'x' }], SOURCE),
    /no element with id "ghost"/,
  );
});

test('an unknown op type is refused', () => {
  assert.throws(
    () => validateOps([{ type: 'eval', id: 'title', code: 'alert(1)' }], SOURCE),
    /unknown type "eval"/,
  );
});

test('a missing field is refused rather than defaulted', () => {
  assert.throws(() => validateOps([{ type: 'setText', id: 'title' }], SOURCE), /missing "text"/);
});

test('setText on a raw text element is refused, setInner is not', () => {
  const slices = collectSlices(SOURCE, ['css']);
  assert.throws(
    () => validateOps([{ type: 'setText', id: 'css', text: 'x' }], SOURCE, { slices }),
    /use setInner/,
  );
  assert.equal(
    validateOps([{ type: 'setInner', id: 'css', html: ':root{--accent:red}' }], SOURCE, { slices })
      .length,
    1,
  );
});

test('an insert may reference the ids it is itself introducing', () => {
  const ops = validateOps(
    [
      { type: 'insert', html: '<p data-marble-id="fresh">New</p>', parentId: 'root', beforeId: null },
      { type: 'setAttr', id: 'fresh', name: 'class', value: 'lede' },
    ],
    SOURCE,
  );
  assert.equal(ops.length, 2);
  assert.equal(ops[0].beforeId, null);
});

test('a reply that is not a surgical edit is refused', () => {
  assert.throws(() => validateOps([], SOURCE), /no ops/);
  const many = Array.from({ length: 30 }, () => ({ type: 'remove', id: 'title' }));
  assert.throws(() => validateOps(many, SOURCE), /not a surgical edit/);
});

test('slices carry the exact source bytes of the element', () => {
  const [slice] = collectSlices(SOURCE, ['card']);
  assert.equal(slice.tag, 'div');
  assert.equal(slice.html, '<div data-marble-id="card"><p data-marble-id="body">Words.</p></div>');
});

test('JSON is recovered from a reply wrapped in prose and fences', () => {
  const reply = 'Sure, here you go:\n```json\n{"note":"n","ops":[]}\n```\nHope that helps.';
  assert.deepEqual(extractJson(reply), { note: 'n', ops: [] });
});

test('the scale prompt asks for a reading rather than a transform', () => {
  const slices = collectSlices(SOURCE, ['card']);
  const { user } = buildPrompt({ kind: 'scale', targets: ['card'], gesture: { x: 0.6, y: 1 } }, slices);
  assert.match(user, /60% of its width/);
  assert.match(user, /Do not add a CSS transform/);
  assert.match(user, /data-marble-id="card"/);
});

const factory = (targets, where = { shelf: 'root', bench: 'card' }) =>
  buildPrompt({ kind: 'factory', targets, where, instruction: 'Make more cards.' }, collectSlices(SOURCE, targets)).user;

test('the factory prompt asks for a maker, and for somewhere to put it', () => {
  const user = factory(['card']);
  assert.match(user, /Do not carry that out once/);
  assert.match(user, /sandbox\.defineTool/);
  assert.match(user, /data-marble-made-by/);
  assert.match(user, /window\.marble\.newId\(\)/);
  // Two homes, named by the document rather than chosen by the model.
  assert.match(user, /id "root"/);
  assert.match(user, /id "card"/);

  assert.throws(
    () => buildPrompt({ kind: 'factory', targets: ['card'], instruction: 'x' }, collectSlices(SOURCE, ['card'])),
    /somewhere to put what it makes/,
  );
});

test('a factory being rewritten is told to keep its name and replace its script', () => {
  // The existing factory is recognised from the source it was given, not from a
  // flag the page sends, so the two prompts cannot disagree about which it is.
  const source = SOURCE.replace('data-marble-id="title"', 'data-marble-id="title" data-marble-factory="mk"');
  const user = buildPrompt(
    { kind: 'factory', targets: ['title'], where: { shelf: 'root', bench: 'card' }, instruction: 'Now blocks.' },
    collectSlices(source, ['title']),
  ).user;

  assert.match(user, /now being rewritten/);
  assert.match(user, /Keep the control's data-marble-id/);
  // The carrier never re-runs a script that has already run, so rewriting the
  // text in place would register nothing.
  assert.match(user, /Do not use setInner on it/);
});

test('the chat prompt asks for GenUI instruments, not prose', () => {
  const slices = collectSlices(SOURCE, ['card', 'root']);
  const { user } = buildPrompt(
    { kind: 'chat', targets: ['card', 'root'], instruction: 'Make a weekly checklist.' },
    slices,
  );
  assert.match(user, /Marble document/);
  assert.match(user, /Make a weekly checklist/);
  assert.match(user, /window\.marble\.op/);
  assert.match(user, /data-marble-editable/);
  assert.match(user, /data-convo-w/);
  assert.match(user, /insert ops/);
  assert.match(user, /never fetch/);
  assert.match(user, /data-marble-id="card"/);
});

test('a factory that would consult a model when it runs is refused', () => {
  const wrapped = (code) => [
    { type: 'insert', parentId: 'card', beforeId: null, html: `<script data-marble-id="s1">${code}</script>` },
  ];

  assert.doesNotThrow(() => checkFactory(wrapped("sandbox.defineTool('a', (el) => []);")));

  for (const reaching of [
    "fetch('/x')",
    "post('/intent')",
    'new XMLHttpRequest()',
    "new EventSource('/e')",
    "import('./m.js')",
  ]) {
    assert.throws(
      () => checkFactory(wrapped(`sandbox.defineTool('a', () => ${reaching});`)),
      /may not call|is an instruction, not a tool/,
      `${reaching} should be refused`,
    );
  }

  // setInner's payload is code without being wrapped in a tag, so it is the one
  // op checkScripts would look straight past.
  assert.throws(() => checkFactory([{ type: 'setInner', id: 's1', html: "fetch('/intent')" }]), /may not call/);
});

test('a generated script that does not parse never becomes an op', () => {
  assert.throws(
    () =>
      validateOps(
        [{ type: 'setInner', id: 'css', html: '<script>const = ;</script>' }],
        SOURCE,
        { slices: collectSlices(SOURCE, ['css']) },
      ),
    /does not parse/,
  );
});
