// The layers between a writer and the file: what is refused before it lands, what
// can be got back after it does, and what a document can be told about itself.
//
// The thing these are all circling is that a .mrbl document is the only copy of its
// app. A patcher that splices byte ranges will happily splice a range nobody meant,
// and until there was something checking, "the interface deleted part of the file"
// was a thing that could happen quietly and stay happened.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { guardOps } from '../server/guard.js';
import { knownIds } from '../server/patcher.js';
import { checkpoint, listCheckpoints, prune, readCheckpoint, shaOf, thin, writeAtomic } from '../server/history.js';
import { examine } from '../scripts/doctor.js';

const DOC = `<!doctype html>
<html data-marble="1">
<head>
  <style data-marble-id="css">.row { color: red; }</style>
</head>
<body>
  <ul data-marble-id="list" data-marble-sortable>
    <li data-marble-id="a"><span data-marble-id="atag">one</span> first</li>
    <li data-marble-id="b"><span data-marble-id="btag">two</span> second</li>
  </ul>
  <p data-marble-id="note" data-marble-editable>a note</p>
  <footer>not named yet</footer>
</body>
</html>
`;

const refuses = (ops, pattern, source = DOC) =>
  assert.throws(() => guardOps(source, ops), pattern);

// ------------------------------------------------------------------- the guard

test('an op may destroy what it names, and nothing else', () => {
  // Removing a list takes the list. That is what removing a list is.
  const next = guardOps(DOC, [{ type: 'remove', id: 'list' }]);
  const gone = knownIds(DOC);
  for (const id of knownIds(next)) gone.delete(id);
  assert.deepEqual([...gone].sort(), ['a', 'atag', 'b', 'btag', 'list']);
});

test('a setText that would swallow addressed elements is refused', () => {
  // The op that made this worth checking: a setText aimed one level too high reads
  // as an ordinary edit and replaces a subtree with a sentence. Its own inverse is
  // another setText, so there is no way back from it inside the document.
  refuses(
    [{ type: 'setText', id: 'a', text: 'just words' }],
    /would replace 1 addressed element/,
  );
  // The same op one level down is exactly right.
  const next = guardOps(DOC, [{ type: 'setText', id: 'atag', text: 'ONE' }]);
  assert.match(next, /<span data-marble-id="atag">ONE<\/span>/);
  assert.equal(knownIds(next).size, knownIds(DOC).size);
});

test('a setInner may replace its own children, because undo has to be able to', () => {
  // Undoing an insert is a setInner carrying the prior source, which necessarily
  // destroys every id the insert introduced. Refusing that would make the safety
  // net the thing that breaks recovery.
  const next = guardOps(DOC, [{ type: 'setInner', id: 'a', html: '<b data-marble-id="bold">x</b>' }]);
  assert.ok(!knownIds(next).has('atag'));
  assert.ok(knownIds(next).has('bold'));
});

test('a batch that would take addressed content out without removing it is refused', () => {
  // A setInner on the list is entitled to its own children. It is not entitled to the
  // note beside it — and an unterminated comment is how a payload reaches content
  // nobody named: everything after it to the end of the file becomes commentary. The
  // splice succeeds, the patcher has nothing to object to, and the document quietly
  // loses half of itself.
  refuses(
    [{ type: 'setInner', id: 'list', html: '<!-- oops' }],
    /without removing them: "note"/,
  );
});

test('an id the file already has cannot be inserted again', () => {
  refuses(
    [{ type: 'insert', parentId: 'list', beforeId: null, html: '<li data-marble-id="a">dup</li>' }],
    /in the file twice/,
  );
});

test('an attribute name is checked, because the patcher splices it raw', () => {
  refuses([{ type: 'setAttr', id: 'note', name: 'x="y" onload', value: 'evil' }], /not an attribute name/);
  refuses([{ type: 'setAttr', id: 'note', name: 'class', value: 42 }], /must be a string or null/);
  const next = guardOps(DOC, [{ type: 'setAttr', id: 'note', name: 'class', value: 'lede' }]);
  assert.match(next, /<p class="lede" data-marble-id="note" data-marble-editable>/);
});

test('a payload that is not a string is refused rather than spliced', () => {
  // `undefined` interpolates into the document as the word "undefined", which is a
  // corruption with no error attached to it.
  refuses([{ type: 'setInner', id: 'css', html: undefined }], /missing "html"/);
  refuses([{ type: 'setInner', id: 'css', html: { rules: [] } }], /must be a string/);
});

test('the shapes the patcher accepts include the one a gesture files', () => {
  // assignId is how a hand names what it is about to touch. The intent layer's
  // validator does not know it, deliberately — a model must never emit one — so the
  // write path cannot borrow that table. The path is element indexes from <html>:
  // body, then the third of its children, which is the one with no name yet.
  const next = guardOps(DOC, [{ type: 'assignId', path: [1, 2], id: 'fresh' }]);
  assert.ok(knownIds(next).has('fresh'));
  assert.match(next, /<footer data-marble-id="fresh">/);
  refuses([{ type: 'assignId', path: 'nope', id: 'x' }], /array of element indexes/);
  refuses([{ type: 'nonsense', id: 'a' }], /unknown type/);
});

test('a long gesture batch is not mistaken for a rewrite', () => {
  // A drag flushes whatever accumulated in 400ms, which is routinely more ops than
  // a model is allowed. The write path counts nothing.
  const ops = Array.from({ length: 60 }, (_, i) => ({
    type: 'setAttr',
    id: 'note',
    name: `data-n${i}`,
    value: String(i),
  }));
  assert.match(guardOps(DOC, ops), /data-n59="59"/);
});

// ----------------------------------------------------------------- the history

async function scratch(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-hist-'));
  process.env.MARBLE_APPS = dir;
  t.after(async () => {
    delete process.env.MARBLE_APPS;
    await fs.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

test('a checkpoint round-trips, and an unchanged document costs nothing', async (t) => {
  await scratch(t);
  const name = `doc${Date.now()}`;

  const first = await checkpoint(name, DOC, { label: 'opened' });
  assert.equal(first.saved, true);
  assert.equal(first.sha, shaOf(DOC));
  assert.equal(await readCheckpoint(name, first.sha), DOC);

  // Nothing has changed, so there is nothing new to be able to get back to.
  assert.equal((await checkpoint(name, DOC)).saved, false);
  assert.equal((await listCheckpoints(name)).length, 1);

  const edited = DOC.replace('a note', 'a different note');
  await checkpoint(name, edited, { label: 'ops', ops: [{ type: 'setText' }] });
  const entries = await listCheckpoints(name);
  assert.equal(entries.length, 2);
  // Newest first, which is the order anything offering a way back wants.
  assert.equal(entries[0].label, 'ops');
  assert.deepEqual(entries[0].ops, ['setText']);
  assert.equal(await readCheckpoint(name, entries[0].sha), edited);
  // And the older state is still reachable, which is the whole point.
  assert.equal(await readCheckpoint(name, entries[1].sha), DOC);
});

test('a checkpoint records the size the file actually has on disk', async (t) => {
  const dir = await scratch(t);
  const name = `doc${Date.now()}`;

  // Box-drawing, em dash, curly quotes — one UTF-16 code unit each and three
  // bytes each in UTF-8. `bytes: source.length` counted the former and every
  // figure `marble rollback` printed disagreed with `ls`, silently, by an amount
  // that grew with how much prose the document held.
  const rich = DOC.replace('a note', 'a note — “with” ─ punctuation');
  await checkpoint(name, rich, { label: 'opened' });

  const file = path.join(dir, `${name}.mrbl`);
  await fs.writeFile(file, rich, 'utf8');

  const [entry] = await listCheckpoints(name);
  assert.equal(entry.bytes, (await fs.stat(file)).size, 'the recorded size is not the file size');
  assert.ok(entry.bytes > rich.length, 'the fixture no longer has any multi-byte characters');
});

test('an unknown checkpoint is absent rather than an error', async (t) => {
  await scratch(t);
  assert.equal(await readCheckpoint('nobody', 'f'.repeat(64)), null);
  assert.deepEqual(await listCheckpoints('nobody'), []);
});

test('thinning keeps every recent state and one per band after that', () => {
  // Written as wall-clock times rather than ages, because the bands are wall-clock:
  // bucketing by the hour an entry happened in keeps the answer stable as `now`
  // moves, where bucketing by age would reshuffle everything each time you looked.
  const now = Date.parse('2026-08-12T12:00:00Z');
  const at = (stamp) => ({ t: Date.parse(stamp), sha: stamp, bytes: 1, label: 'ops' });

  const kept = thin(
    [
      // Inside the hour: all of them. The hour you broke something in is the hour
      // you need every intermediate state from.
      at('2026-08-12T12:00:00Z'),
      at('2026-08-12T11:55:00Z'),
      at('2026-08-12T11:10:00Z'),
      // Earlier today, two in the 09:00 hour: the later one stands for both.
      at('2026-08-12T09:40:00Z'),
      at('2026-08-12T09:05:00Z'),
      // Yesterday, two on the same day: likewise.
      at('2026-08-11T06:00:00Z'),
      at('2026-08-11T02:00:00Z'),
    ],
    now,
  );

  assert.deepEqual(kept.map((e) => e.sha), [
    '2026-08-12T12:00:00Z',
    '2026-08-12T11:55:00Z',
    '2026-08-12T11:10:00Z',
    '2026-08-12T09:40:00Z',
    '2026-08-11T06:00:00Z',
  ]);
});

test('pruning drops the blobs nothing points at any more', async (t) => {
  const dir = await scratch(t);
  const name = `doc${Date.now()}`;
  const old = Date.parse('2020-01-01T00:00:00Z');

  // Two states in the same distant hour. Only one is worth keeping.
  await checkpoint(name, DOC, { label: 'a' });
  await checkpoint(name, `${DOC}<!-- b -->`, { label: 'b' });
  const index = path.join(dir, '.marble', `${name}.history.jsonl`);
  const aged = (await fs.readFile(index, 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map((line, i) => JSON.stringify({ ...JSON.parse(line), t: old + i * 1000 }))
    .join('\n');
  await writeAtomic(index, `${aged}\n`);

  const result = await prune(name);
  assert.equal(result.kept, 1);
  assert.equal(result.dropped, 1);
  const files = await fs.readdir(path.join(dir, '.marble', 'history', name));
  assert.equal(files.length, 1);
  // What survived is still readable, not merely counted.
  const [left] = await listCheckpoints(name);
  assert.ok(await readCheckpoint(name, left.sha));
});

test('a write that fails leaves the file it was replacing alone', async (t) => {
  const dir = await scratch(t);
  const file = path.join(dir, 'doc.mrbl');
  await fs.writeFile(file, DOC);
  // A directory cannot be renamed over a file, which is the closest thing to a
  // mid-write failure that can be arranged on purpose.
  await assert.rejects(() => writeAtomic(path.join(dir, 'nowhere', 'doc.mrbl'), 'x'));
  assert.equal(await fs.readFile(file, 'utf8'), DOC);
  const strays = (await fs.readdir(dir)).filter((f) => f.includes('.tmp'));
  assert.deepEqual(strays, [], 'a failed write should not leave a temp file behind');
});

// ------------------------------------------------------------------ the doctor

const findings = (source) => examine('scratch.mrbl', source);
const errors = (source) => findings(source).filter((f) => f.level === 'error');
const messages = (source) => findings(source).map((f) => f.message).join('\n');

// DOC with the one thing that makes its markers do anything: a script that reads them.
const WIRED = DOC.replace(
  '</body>',
  `<script>
     // stands in for the sortable and editable parts of lib/affordances.js
     document.querySelectorAll('[data-marble-sortable], [data-marble-editable]');
   </script></body>`,
);

test('a document that holds up has nothing said about it', () => {
  assert.deepEqual(findings(WIRED), []);
});

test('an affordance nothing in the document reads is a warning, once per kind', () => {
  // Markers with no script: the host ships no affordances, so the note cannot be
  // typed into and the list cannot be dragged, however finished they look.
  const found = findings(DOC);
  assert.deepEqual(found.map((f) => f.level), ['warning', 'warning']);
  assert.match(found[0].message, /1 element\(s\) carry data-marble-sortable and no script/);
  assert.match(found[1].message, /data-marble-editable.*copy the "editable" part/is);

  // Read by dataset is still read.
  const byDataset = DOC.replace('</body>', `<script>el.dataset.marbleSortable; el.dataset.marbleEditable;</script></body>`);
  assert.deepEqual(findings(byDataset), []);

  // A script the doctor cannot read could be the one wiring them.
  const external = DOC.replace('</body>', '<script src="affordances.js"></script></body>');
  assert.deepEqual(findings(external), []);
});

test('a shadow root is said to be outside the file', () => {
  const shadow = WIRED.replace('</body>', `<script>document.body.attachShadow({ mode: 'open' });</script></body>`);
  assert.match(messages(shadow), /draws into a shadow root, which is outside the file/);
});

test('a large script that answers input and never files an op is caught too', () => {
  // idiom() reads only small handlers; this is the other end of the same rule.
  const filler = Array.from({ length: 130 }, (_, i) => `  const x${i} = ${i};`).join('\n');
  const big = (files) => WIRED.replace(
    '</body>',
    `<script data-marble-id="big">
${filler}
  document.addEventListener('click', (e) => {
    e.target.setAttribute('data-open', '1');
    ${files ? "window.marble.op({ type: 'setAttr', id: 'note', name: 'data-open', value: '1' });" : ''}
  });
</script></body>`,
  );
  assert.match(messages(big(false)), /answers a person's input by changing the page and never calls window\.marble\.op/);
  assert.deepEqual(findings(big(true)), []);
});

test('a name used twice is one finding, not one per repeat', () => {
  const twice = DOC.replace('data-marble-id="b"', 'data-marble-id="a"');
  const found = errors(twice);
  assert.equal(found.length, 1);
  assert.match(found[0].message, /data-marble-id="a" is used 2 times/);
});

test('an editable element holding an addressed one is caught before anybody types', () => {
  // The same thing the write guard refuses, found in the file rather than in an op —
  // which is the difference between telling someone now and telling them after their
  // <span> became a sentence.
  const bad = DOC.replace('data-marble-id="a">', 'data-marble-id="a" data-marble-editable>');
  const found = errors(bad);
  assert.equal(found.length, 1);
  assert.match(found[0].message, /is data-marble-editable and holds 1 addressed element\(s\) \(atag\)/);
  assert.match(found[0].message, /undo cannot bring an element back/);
});

test('a stylesheet cannot be editable, because setText would escape it', () => {
  const bad = DOC.replace('data-marble-id="css"', 'data-marble-id="css" data-marble-editable');
  assert.match(messages(bad), /<style> cannot be data-marble-editable/);
});

test('one fact in two places is an error; a fact only the page holds is a warning', () => {
  // The chat bug, reduced: the class is in the markup *and* recomputed by a script.
  const script = (cls) => `<script data-marble-id="s">
       for (const li of document.querySelectorAll('li')) {
         li.classList.toggle('${cls}', li.dataset.x);
         window.marble.op({ type: 'setAttr', id: 'note', name: 'data-x', value: li.dataset.x });
       }
     </script></body>`;
  const drift = DOC.replace('<li data-marble-id="a">', '<li data-marble-id="a" class="on">').replace(
    '</body>',
    script('on'),
  );
  const found = errors(drift);
  assert.equal(found.length, 1);
  assert.match(found[0].message, /"on" is in the file's markup \(line 8\)/);
  assert.match(found[0].message, /rename it marble-on/);

  // Prefixed, so the carrier knows the class belongs to the page: merged back after a
  // reconcile, and never written into the source. Nothing to report.
  assert.deepEqual(errors(DOC.replace('</body>', script('marble-on'))), []);

  // Not in the markup, so there is no second copy to drift — but the class is still
  // page state nothing writes down, so it is a warning rather than silence.
  const volatile = drift.replace(' class="on"', '');
  assert.deepEqual(errors(volatile), []);
  assert.match(messages(volatile), /toggled at runtime.*never filed as an op/s);
});

test('an alternative that names no candidate would display nothing', () => {
  const alt = DOC.replace(
    '<p data-marble-id="note"',
    `<marble-alt data-marble-id="t" data-marble-active="v9">
       <h1 data-marble-alt="v1" data-marble-id="t1">One</h1>
     </marble-alt>
     <p data-marble-id="note"`,
  );
  assert.match(messages(alt), /data-marble-active="v9" names no candidate/);
});

test('an adder pointing at no template is a button that throws', () => {
  const bad = DOC.replace(
    '<p data-marble-id="note"',
    '<button data-marble-id="add" data-marble-add="#missing" data-marble-into="#list">+</button><p data-marble-id="note"',
  );
  assert.match(messages(bad), /data-marble-add="#missing" points at no element/);
});

test('a generated handler that writes the page and files nothing is refused', () => {
  // checkIdiom has guarded this on the way in from a model since the intent layer
  // existed. What it never saw is the file — where months of those answers now live.
  const dead = DOC.replace(
    '</body>',
    `<script data-marble-id="s">
       document.querySelector('[data-marble-id="note"]').setAttribute('data-open', '1');
     </script></body>`,
  );
  assert.match(messages(dead), /changes the page but never calls window\.marble\.op/);
});

test('the doctor reads the answers people have not chosen between, and says when one cannot be read', () => {
  const on = (v, id = 'data-marble-id="p"') => findings(`<!doctype html><html><body data-marble-id="b"><p ${id} data-marble-both='${v}'>x</p></body></html>`).filter((f) => /data-marble-both/.test(f.message));
  assert.deepEqual(on('[{"of":"words","v":"y","by":"person"},{"of":"gone","by":"agent","who":"Claude"},{"of":"place","to":{"parent":"b","before":null}}]'), [], 'an open choice is nothing wrong');
  for (const [v, says] of [['oops', /not a JSON list/], ['[]', /empty list/], ['[{"v":"y"}]', /what it is about/], ['[{"of":"words"}]', /nothing in it/], ['[{"of":"place"}]', /say where/]]) {
    assert.equal(on(v).length, 1, v);
    assert.match(on(v)[0].message, says);
    assert.equal(on(v)[0].level, 'error');
  }
  assert.match(on('[{"of":"words","v":"y"}]', '')[0].message, /nobody can choose/);
});
