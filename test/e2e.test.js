// The MVP success criterion, automated: drive documents with a real browser and
// assert the changes land in the file on disk as minimal edits.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { shaOf } from '../server/history.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function waitFor(predicate, { timeout = 10000, interval = 60 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, interval));
  }
}

// Spin up a host over a throwaway copy of a document, and open it.
async function harness(t, appName, port, env = {}) {
  const apps = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-e2e-'));
  const file = path.join(apps, `${appName}.mrbl`);
  await fs.copyFile(path.join(ROOT, 'test/fixtures/apps', `${appName}.mrbl`), file);

  const server = spawn('node', ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), MARBLE_APPS: apps, MARBLE_APP: appName, ...env },
    stdio: 'ignore',
  });
  const browser = await chromium.launch();
  t.after(async () => {
    await browser.close();
    server.kill();
    await fs.rm(apps, { recursive: true, force: true });
  });

  const base = `http://localhost:${port}`;
  await waitFor(() => fetch(`${base}/a/${appName}`).then((r) => r.ok).catch(() => false));

  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(`${base}/a/${appName}`);

  const read = () => fs.readFile(file, 'utf8');
  // Wait for the carrier, not for ids: every app ships with ids already in it,
  // so watching the file for one told us nothing and let a test start clicking
  // before the page could hear it.
  await page.waitForFunction(() => Boolean(window.marble));
  await page.waitForFunction(() => Boolean(document.querySelector('.marble-status')));

  return { page, read, errors, file, browser, base };
}

// Section headings, in document order, straight out of the file. Templates live
// past the document body and hold empty placeholders, so they're excluded.
const headings = (source) =>
  [...source.split('<template')[0].matchAll(/<h3[^>]*>([^<]*)<\/h3>/g)].map((m) => m[1]);

// Just the element. The document's own stylesheet pairs every version name
// against data-marble-active, and its inlined affordances quote the markup in a
// comment, so a count across the whole file counts those too.
const versionsIn = (source) =>
  (/<marble-alt data-marble-id="title"[\s\S]*?<\/marble-alt>/.exec(source)?.[0] ?? '')
    .match(/data-marble-alt="v\d"/g) ?? [];

test('paper.mrbl — drag and type write through to the file', async (t) => {
  const { page, read, errors } = await harness(t, 'paper', 4399);

  // Read where the outline starts rather than naming its sections. This document is
  // also a real one someone works in, and an app that is its own source rewrites its
  // own fixture: renaming a heading in a live session must not fail the suite. The
  // invariant under test is the swap, not the words.
  const [first, second] = headings(await read());
  assert.notEqual(first, second, 'the first two sections need distinct headings');
  const sizeBefore = (await read()).length;

  const sections = page.locator('[data-marble-sortable] > section');
  await sections.nth(1).locator('.marble-handle').dragTo(sections.nth(0), {
    targetPosition: { x: 8, y: 4 },
  });

  const moved = await waitFor(async () => {
    const source = await read();
    return headings(source)[0] === second ? source : null;
  });
  assert.deepEqual(headings(moved).slice(0, 2), [second, first]);
  // A move rewrites nothing but position: the bytes are conserved.
  assert.equal(moved.length, sizeBefore, 'move should not change file size');

  const heading = page.locator('[data-marble-sortable] > section h3').first();
  await heading.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Why Now');
  await heading.blur();

  const typed = await waitFor(async () =>
    (await read()).includes('Why Now') ? read() : null,
  );
  assert.deepEqual(headings(typed).slice(0, 2), ['Why Now', first]);

  assert.ok(typed.startsWith('<!doctype html>\n<html lang="en" data-marble="1">'));
  assert.ok(typed.includes('Other walks: along the river'));
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

// The regression guard for the host being a carrier. If it ever starts drawing
// again, this is where it shows up.
test('the carrier contributes no chrome of its own', async (t) => {
  const { page, errors } = await harness(t, 'paper', 4404);

  const injected = await page.evaluate(() => {
    const sheets = [...document.querySelectorAll('style')];
    return {
      surface: Object.keys(window.marble).sort(),
      // Every stylesheet in the page came from the document or from something
      // the document asked for; none arrived with the carrier.
      styleOwners: sheets.map((el) => (el.closest('head') ? 'head' : 'body')).length,
      chromeFromCarrier: sheets.filter((el) => el.textContent.includes('.marble-grip')).length,
    };
  });

  // The carrier draws nothing, so the only stylesheet mentioning affordance
  // chrome is the one the document installed for itself.
  assert.equal(injected.chromeFromCarrier, 1);
  // No `intent` and no `select`: selection is an app's idea of what is worth
  // pointing at, so a document that wants it copies it in and installs it on
  // itself. A carrier that offered it would be answering for every document.
  //
  // `docs` and `href` are here for the opposite reason. A document cannot see
  // the folder it is in or know how a name is reached from where it runs, and
  // guessing means naming this host's routes — so they cross the surface as
  // questions, and the answers stay the host's to give. `stream` is the same
  // kind of thing: the host's connection, not a drawing. `versions`,
  // `versionAt` and `rewind` ask it what one element has been, and `together` who
  // else is changing the document and what waits because of it.
  assert.deepEqual(injected.surface, [
    'address', 'adopt', 'app', 'apply', 'byId', 'canRedo', 'canUndo', 'changes', 'client', 'clone',
    'docs', 'ensureIds', 'flush', 'href', 'id', 'invert', 'newId', 'op',
    'outbox', 'pageOnly', 'patch', 'record', 'redo', 'register', 'rewind', 'source',
    'status', 'stream', 'takeBack', 'text', 'together', 'transient', 'undo', 'unsaved', 'versionAt', 'versions',
  ]);
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

// ---------------------------------------------------------------------------
// The intent layer is the sandbox's, not the carrier's. These drive it through
// a stub provider: the prompt is still built and the ops are still validated
// against the real source, only the sentence a model would have written is
// canned.

// Wiring the two widgets together is the demo premise, so it is what the stub
// is asked to propose.
const WIRED = JSON.stringify({
  dtrt: {
    note: 'The wheel now drives the palette.',
    ops: [{ type: 'setAttr', id: 'sbxwheel', name: 'data-drives', value: 'palette' }],
  },
  scale: {
    note: 'Read as a request for a denser board.',
    ops: [{ type: 'setAttr', id: 'sbxboard', name: 'data-density', value: 'tight' }],
  },
  // What promotion is for: the same sentence, this time as something that runs
  // without a model. It carries the prose that made it, so it can be read back.
  promote: {
    note: 'Added a control that does it without asking.',
    ops: [
      {
        type: 'insert',
        parentId: 'sbxwheel',
        beforeId: null,
        html:
          '<button class="btn" data-drive-palette' +
          ' data-marble-instruction="The wheel now drives the palette.">Apply to palette</button>',
      },
    ],
  },
});

const stub = { MARBLE_PROVIDER: 'stub', MARBLE_STUB: WIRED };

// ---------------------------------------------------------------------------
// The rung above promotion: paying a model once for a thing that makes tools.
// What the canned answer has to be is a *deterministic* function — the whole
// claim is that pressing the result costs nothing and decides nothing, so the
// only thing it asks the carrier for is a fresh id.

const maker = (label, template, into) => `
  sandbox.defineTool('noteadder', (input) => {
    const id = window.marble.newId();
    const from = window.marble.id(input);
    return [{
      type: 'insert',
      parentId: 'sbxshelf',
      beforeId: null,
      html: '<button data-marble-id="' + id + '"'
        + ' data-marble-made-by="noteadder" data-marble-from="' + from + '"'
        + ' data-marble-add="${template}" data-marble-into="${into}"'
        + ' data-marble-instruction="${label}.">${label}</button>',
    }];
  });
`;

const MAKER = JSON.stringify({
  // A control, plus the script that registers what the control runs. The control
  // names its own source, because rewriting the factory later means replacing
  // that script and an op can only name what the model was shown.
  factory: {
    note: 'A maker of adders.',
    ops: [
      {
        type: 'insert',
        parentId: 'sbxshelf',
        beforeId: null,
        html:
          '<button data-marble-id="fct1btn" data-marble-factory="noteadder"' +
          ' data-marble-from="sbxboard" data-marble-source="fct1src"' +
          ' data-marble-instruction="A button that adds another note.">Make an adder</button>',
      },
      {
        type: 'insert',
        parentId: 'sbxbench',
        beforeId: null,
        html: `<script data-marble-id="fct1src">${maker('Add a note', '#tpl-note', '#board')}</script>`,
      },
    ],
  },
  // The same factory, rewritten. Its name is kept so what it already made is
  // still recognisably its own, and the old script is removed rather than
  // rewritten in place: a script the document has already run does not run
  // again just because its text changed.
  remake: {
    note: 'The same maker, now making block adders.',
    ops: [
      {
        type: 'setAttr',
        id: 'fct1btn',
        name: 'data-marble-instruction',
        value: 'A button that adds another block.',
      },
      { type: 'setAttr', id: 'fct1btn', name: 'data-marble-source', value: 'fct2src' },
      { type: 'remove', id: 'fct1src' },
      {
        type: 'insert',
        parentId: 'sbxbench',
        beforeId: null,
        html: `<script data-marble-id="fct2src">${maker('Add a block', '#tpl-block', '#blocks')}</script>`,
      },
    ],
  },
});

const makerStub = { MARBLE_PROVIDER: 'stub', MARBLE_STUB: MAKER };

// Only buttons are ever put on the shelf, so the first close tag is its own.
const shelfIn = (source) =>
  /<div data-marble-id="sbxshelf"[\s\S]*?<\/div>/.exec(source)?.[0] ?? '';

// The same answers, taking as long as a real one would. Long enough to act while
// a question is still in the air, short enough not to pad the suite.
const slowStub = { ...stub, MARBLE_STUB_DELAY: '1200' };

// Naming the selection is itself a write, and it is debounced, so a baseline
// taken the moment the page loads is a baseline of a file still being written.
async function settled(read, quiet = 400) {
  let last = await read();
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, quiet));
    const now = await read();
    if (now === last) return now;
    last = now;
  }
  throw new Error('the file never stopped changing');
}

// Select by pointing, the way a hand would.
async function shiftPick(page, selector) {
  const target = page.locator(selector);
  await target.scrollIntoViewIfNeeded();
  await target.click({ modifiers: ['Shift'], position: { x: 6, y: 6 } });
}

test('the intent layer belongs to the document that carries it', async (t) => {
  const sandbox = await harness(t, 'sandbox', 4410);
  // The sandbox copied it in, so it is there.
  assert.equal(await sandbox.page.evaluate(() => typeof window.marble.intent), 'object');
  assert.equal(await sandbox.page.locator('#palette .swatch').count(), 8);

  // paper.mrbl did not, so no amount of shift-clicking produces a selection.
  const paper = await harness(t, 'paper', 4411);
  assert.equal(await paper.page.evaluate(() => typeof window.marble.intent), 'undefined');
  await paper.page.locator('h2').first().click({ modifiers: ['Shift'] });
  assert.equal(await paper.page.locator('[data-marble-selected]').count(), 0);
  assert.equal(await paper.page.locator('.marble-bar').count(), 0);
});

test('sandbox — two widgets, one button, and the answer reaches the file', async (t) => {
  const { page, read, errors } = await harness(t, 'sandbox', 4412, stub);

  const before = await settled(read);
  assert.ok(!before.includes('data-drives'));

  // The selection supplies the operands and leaves the verb open.
  await shiftPick(page, '#palette');
  await shiftPick(page, '#wheel');
  assert.equal(await page.locator('[data-marble-selected]').count(), 2);

  await page.click('.marble-bar [data-act="dtrt"]');

  // The proposal lands in the page first and in the file not at all.
  await page.waitForSelector('[data-marble-proposed]');
  await page.waitForSelector('.marble-review:visible');
  assert.match(await page.textContent('.marble-review-note'), /wheel now drives the palette/i);
  assert.equal(
    (await read()).includes('data-drives'),
    false,
    'a proposal must not reach the file before it is accepted',
  );

  // Accepting takes the ordinary op route to disk.
  await page.click('.marble-review [data-act="accept"]');
  const after = await waitFor(async () => {
    const source = await read();
    return source.includes('data-drives="palette"') ? source : null;
  });

  // Provenance travels in the document, so the change can be read back to the
  // sentence that caused it wherever the file ends up. New attributes splice in
  // after the tag name, so the tag is matched whole rather than in order.
  const wheelTag = /<div[^>]*data-marble-id="sbxwheel"[^>]*>/.exec(after)?.[0] ?? '';
  assert.match(wheelTag, /data-drives="palette"/);
  assert.match(wheelTag, /data-marble-intent="[0-9a-f]{8}"/);
  // Untouched bytes stay untouched: only the wheel's own tag was rewritten.
  assert.equal(after.split('\n').length, before.split('\n').length);
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

test('sandbox — a discarded proposal reaches the page and never the file', async (t) => {
  const { page, read, errors } = await harness(t, 'sandbox', 4413, stub);
  const before = await settled(read);

  await shiftPick(page, '#palette');
  await shiftPick(page, '#wheel');
  await page.click('.marble-bar [data-act="dtrt"]');
  await page.waitForSelector('[data-marble-proposed]');

  await page.click('.marble-review [data-act="reject"]');
  await page.waitForSelector('[data-marble-proposed]', { state: 'detached' });

  // Undone in the page by the inverse op.
  assert.equal(await page.getAttribute('#wheel', 'data-drives'), null);

  // Pointing at something does name it — a model can only address what has an
  // id, so the selection is written to the file before the question is asked,
  // and those names outlive a rejected answer. Nothing else does.
  // Asserted against the element rather than the file: this document carries
  // its own intent layer, so the string "data-marble-intent" appears in it as
  // source code whether or not anything was ever tagged with it.
  const after = await settled(read);
  const wheelTag = /<div[^>]*data-marble-id="sbxwheel"[^>]*>/.exec(after)?.[0] ?? '';
  assert.ok(wheelTag, 'the wheel is still in the file');
  assert.ok(!wheelTag.includes('data-drives'));
  assert.ok(!wheelTag.includes('data-marble-intent'));
  const stripIds = (source) => source.replace(/ data-marble-id="[^"]*"/g, '');
  assert.equal(stripIds(after), stripIds(before));
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

test('sandbox — dragging a corner asks for a restyle, not a transform', async (t) => {
  const { page, read, errors } = await harness(t, 'sandbox', 4414, stub);

  const board = page.locator('#board');
  await board.scrollIntoViewIfNeeded();
  await board.click({ modifiers: ['Shift'], position: { x: 8, y: 8 } });

  const handle = page.locator('.marble-sel-handle[data-corner="se"]');
  const grip = await handle.boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x - 190, grip.y - 130, { steps: 14 });
  await page.mouse.up();

  // The stub only answers to the scale prompt, so staging at all proves the
  // corner drag was sent as a magnitude rather than as an instruction.
  await page.waitForSelector('[data-marble-proposed]');
  assert.match(await page.textContent('.marble-review-note'), /denser board/i);

  // Nothing was scaled in the page: a transform would change how the region
  // looks without changing the code that made it look that way.
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.querySelector('#board')).transform),
    'none',
  );

  await page.click('.marble-review [data-act="accept"]');
  const after = await waitFor(async () => {
    const source = await read();
    return source.includes('data-density="tight"') ? source : null;
  });
  assert.ok(!after.includes('transform: scale'));
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

test('sandbox — an instruction worth keeping becomes code in the file', async (t) => {
  const { page, read, errors } = await harness(t, 'sandbox', 4415, stub);

  await shiftPick(page, '#palette');
  await shiftPick(page, '#wheel');
  await page.click('.marble-bar [data-act="dtrt"]');
  await page.waitForSelector('[data-marble-proposed]');

  // The model's own account of what it did is the prose, which is what makes a
  // one-off answer promotable at all.
  await page.click('.marble-review [data-act="promote"]');

  await waitFor(async () => (await page.locator('#wheel .btn').count()) ? true : null);
  await page.click('.marble-review [data-act="accept"]');

  const after = await waitFor(async () => {
    const source = await read();
    return source.includes('data-drive-palette') ? source : null;
  });

  // A control, in the file, carrying the sentence that specified it. Matched whole
  // rather than in attribute order: the answer arrived unnamed and was named on the
  // way through, because a promoted control nothing can point at cannot be selected
  // and read back as its prose, which is the only reason to promote one.
  const button = /<button[^>]*data-drive-palette[^>]*>/.exec(after)?.[0] ?? '';
  assert.match(button, /class="btn"/);
  assert.match(button, /data-marble-id="[a-z0-9]+"/);
  assert.match(after, /data-marble-instruction="The wheel now drives the palette\."/);
  // Bare attributes stay bare, so the file still reads like something a person
  // wrote rather than something a serializer produced.
  assert.ok(!after.includes('data-drive-palette=""'));

  // And it is a real element in the page, not only a line in the source.
  assert.equal(await page.locator('#wheel button.btn').isVisible(), true);

  // Downward: a generated thing can be read back as the prose that made it.
  await page.locator('#wheel button.btn').click({ modifiers: ['Shift'] });
  assert.equal(await page.locator('.marble-bar [data-act="prose"]').isVisible(), true);
  await page.click('.marble-bar [data-act="prose"]');
  assert.equal(
    await page.inputValue('.marble-bar input'),
    'The wheel now drives the palette.',
  );

  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

// Counting the requests rather than the log: the intents log lives beside the
// repo and is shared by every test, but a request is this page's alone.
function countIntents(page) {
  const seen = { n: 0 };
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/intent') seen.n += 1;
  });
  return seen;
}

// Point at the board, say what its maker should do, and keep the answer.
async function buildFactory(page, read) {
  await shiftPick(page, '#board');
  await page.fill('.marble-bar input', 'A button that adds another note.');
  await page.click('.marble-bar [data-act="factory"]');

  await page.waitForSelector('.marble-review:visible');
  await page.click('.marble-review [data-act="accept"]');

  return waitFor(async () => {
    const source = await read();
    return source.includes('data-marble-factory="noteadder"') ? source : null;
  });
}

test('sandbox — a model is paid once, for something that makes tools', async (t) => {
  const { page, read, errors } = await harness(t, 'sandbox', 4416, makerStub);
  const intents = countIntents(page);

  const after = await buildFactory(page, read);

  // A control on the shelf, carrying the sentence that specified it, the example
  // it was built from, and a pointer to the function behind it.
  const control = /<button[^>]*data-marble-factory="noteadder"[^>]*>/.exec(after)?.[0] ?? '';
  assert.match(control, /data-marble-instruction="A button that adds another note\."/);
  assert.match(control, /data-marble-from="sbxboard"/);
  assert.match(control, /data-marble-source="fct1src"/);
  assert.ok(shelfIn(after).includes('data-marble-factory="noteadder"'));

  // And the function itself, in the file, out of the way.
  const bench = /<div data-marble-id="sbxbench"[\s\S]*?<\/div>/.exec(after)?.[0] ?? '';
  assert.match(bench, /<script[^>]*data-marble-id="fct1src"[^>]*>/);
  assert.match(bench, /sandbox\.defineTool\('noteadder'/);

  // Registered, not merely written down: the carrier revives an inserted script,
  // so the factory is callable without a reload.
  assert.equal(await page.evaluate(() => window.sandbox.hasTool('noteadder')), true);
  assert.equal(intents.n, 1, 'making a factory is one model call');
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

test('sandbox — pressing the factory makes a tool, and asks nobody', async (t) => {
  const { page, read, errors } = await harness(t, 'sandbox', 4417, makerStub);
  const intents = countIntents(page);

  await buildFactory(page, read);
  const notes = await page.locator('#board > *').count();

  // No review, because there was no decision to review: this was decided once,
  // when the factory was written.
  await page.click('[data-marble-factory="noteadder"]');
  // Scoped to the shelf: the factory's own source quotes that attribute as a
  // string, so a match anywhere in the file would find the recipe, not the dish.
  const after = await waitFor(async () => {
    const source = await read();
    return shelfIn(source).includes('data-marble-made-by="noteadder"') ? source : null;
  });

  // Lineage in the file: which factory made it, and what from. That pair is
  // what makes the sentence editable later.
  const made = /<button[^>]*data-marble-made-by="noteadder"[^>]*>/.exec(shelfIn(after))?.[0] ?? '';
  assert.match(made, /data-marble-from="sbxboard"/);
  assert.match(made, /data-marble-add="#tpl-note"/);

  // Still one call, the one that bought the factory. This is the whole argument:
  // an instruction wearing a button would have gone back to the model here.
  assert.equal(intents.n, 1, 'a tool that asks a model is not a tool');

  // And what it made is a working affordance, wired by the carrier's own `add`
  // with no new plumbing, so the tool is a capability and not a picture of one.
  await page.click('[data-marble-made-by="noteadder"]');
  await waitFor(async () => ((await page.locator('#board > *').count()) > notes ? true : null));
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

test('sandbox — editing the sentence remakes the family', async (t) => {
  const { page, read, errors } = await harness(t, 'sandbox', 4418, makerStub);

  await buildFactory(page, read);
  await page.click('[data-marble-factory="noteadder"]');
  await waitFor(async () => (shelfIn(await read()).includes('data-marble-made-by') ? true : null));
  assert.equal(await page.locator('[data-marble-made-by="noteadder"]').count(), 1);

  // Shift-click points at a factory rather than pressing it, which is the only
  // way its prose could be reached.
  await page.locator('[data-marble-factory="noteadder"]').click({ modifiers: ['Shift'] });
  await page.click('.marble-bar [data-act="prose"]');
  assert.equal(await page.inputValue('.marble-bar input'), 'A button that adds another note.');

  await page.fill('.marble-bar input', 'A button that adds another block.');
  await page.press('.marble-bar input', 'Enter');
  await page.waitForSelector('.marble-review:visible');

  // The rewrite and the remakes are one proposal: four ops to replace the
  // factory, then a removal and an insertion for the one thing it had made.
  const ops = await page.evaluate(() => window.marble.intent.staged().ops.map((op) => op.type));
  assert.deepEqual(ops, ['setAttr', 'setAttr', 'remove', 'insert', 'remove', 'insert']);

  // The offspring was rebuilt by the new code, not left as the old code made it.
  assert.equal(await page.locator('[data-marble-made-by="noteadder"]').count(), 1);
  assert.equal(
    await page.getAttribute('[data-marble-made-by="noteadder"]', 'data-marble-add'),
    '#tpl-block',
  );

  await page.click('.marble-review [data-act="accept"]');
  const after = await waitFor(async () => {
    const source = await read();
    return shelfIn(source).includes('#tpl-block') ? source : null;
  });

  // One offspring still, remade rather than duplicated, and the factory kept its
  // name so it is still recognisably the parent of what it made.
  const shelf = shelfIn(after);
  assert.equal((shelf.match(/data-marble-made-by="noteadder"/g) ?? []).length, 1);
  assert.ok(!shelf.includes('#tpl-note'));
  assert.match(after, /<script[^>]*data-marble-id="fct2src"[^>]*>/);
  assert.ok(!after.includes('data-marble-id="fct1src"'));

  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

// A typed instruction, answered slowly enough that there is time to walk away
// from the selection that asked it.
const TIGHTEN = JSON.stringify({
  instruct: {
    note: 'Gave the palette a tighter layout.',
    ops: [{ type: 'setAttr', id: 'sbxpalette', name: 'data-density', value: 'tight' }],
  },
});

test('sandbox — a question in flight outlives the selection that asked it', async (t) => {
  const { page, read, errors } = await harness(t, 'sandbox', 4416, {
    ...slowStub,
    MARBLE_STUB: TIGHTEN,
  });
  await settled(read);

  await shiftPick(page, '#palette');
  await shiftPick(page, '#wheel');
  await page.fill('.marble-bar input', 'give the palette a tighter layout');
  await page.keyboard.press('Enter');

  // The question is in the tray the moment it is asked, and the field is free
  // again rather than locked until the answer comes back.
  await page.waitForSelector('.marble-run[data-status="thinking"]');
  assert.equal(await page.inputValue('.marble-bar input'), '');
  assert.equal(await page.locator('.marble-bar input').isDisabled(), false);
  assert.equal(await page.locator('[data-marble-pending]').count(), 2);

  // Let go of the selection while the model is still working — out of the field,
  // then out of the selection.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.marble-sel', { state: 'hidden' });
  assert.equal(await page.locator('[data-marble-selected]').count(), 0);

  // The regression this is all here for: the work is still on screen, still says
  // what it was asked, and still says what it is about.
  assert.equal(await page.locator('.marble-run[data-status="thinking"]').count(), 1);
  assert.equal(await page.locator('[data-marble-pending]').count(), 2);
  assert.match(await page.textContent('.marble-run-said'), /tighter layout/);

  // And the answer arrives to a page whose person has moved on.
  await page.waitForSelector('[data-marble-proposed]');
  await page.waitForSelector('.marble-run[data-status="showing"]');
  assert.match(await page.textContent('.marble-review-note'), /tighter layout/i);
  // Nothing is waiting on a model any more, so nothing is marked as waiting.
  assert.equal(await page.locator('[data-marble-pending]').count(), 0);

  await page.click('.marble-review [data-act="accept"]');
  const after = await waitFor(async () => {
    const source = await read();
    return source.includes('data-density="tight"') ? source : null;
  });

  // Asserted against the palette's own tag: this document carries the intent
  // layer, so the marks appear in it as source code either way.
  const tag = /<div[^>]*data-marble-id="sbxpalette"[^>]*>/.exec(after)?.[0] ?? '';
  assert.match(tag, /data-marble-intent="[0-9a-f]{8}"/);
  assert.ok(!tag.includes('data-marble-pending'), 'the mark belongs to the page');
  // A kept answer is finished business, so it leaves the tray.
  await page.waitForSelector('.marble-runs', { state: 'hidden' });

  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

// An error used to be sixty characters in the count chip, which meant it was gone
// the moment the selection was — leaving nothing to retry and nothing to read.
test('sandbox — a question that fails says so, and can be asked again', async (t) => {
  // WIRED has no answer for a typed instruction, so the server refuses one.
  const { page, read, errors } = await harness(t, 'sandbox', 4418, stub);
  const before = await settled(read);

  await shiftPick(page, '#palette');
  await page.fill('.marble-bar input', 'something it has no answer for');
  await page.keyboard.press('Enter');

  const failed = page.locator('.marble-run[data-status="failed"]');
  await failed.waitFor();
  assert.match(await failed.textContent(), /no ops for kind "instruct"/);

  // Letting go of the selection does not take the failure with it.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-marble-selected]').count(), 0);
  assert.equal(await failed.count(), 1);

  // Coming back to it hands back what it was asked of, and the sentence, so it
  // can be edited rather than retyped.
  await failed.locator('.marble-run-said').click();
  assert.equal(await page.locator('[data-marble-selected]').count(), 1);
  assert.equal(
    await page.inputValue('.marble-bar input'),
    'something it has no answer for',
  );

  // Asking again is the same question, not a new one: one card, back in flight.
  // The refusal can come back within a frame, so what the card went through is
  // noted as it happens rather than looked for afterwards.
  await page.evaluate(() => {
    window.__went = [];
    new MutationObserver(() => { for (const r of document.querySelectorAll('.marble-run')) if (window.__went.at(-1) !== r.dataset.status) window.__went.push(r.dataset.status); })
      .observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-status'] });
  });
  await failed.locator('[data-act="retry"]').click();
  await page.waitForFunction(() => window.__went.length > 0);
  assert.equal(await page.locator('.marble-run').count(), 1);
  await failed.waitFor();
  assert.ok((await page.evaluate(() => window.__went)).includes('thinking'), 'it was asked again');

  // Nothing about any of that reached the file but the names it minted.
  const stripIds = (source) => source.replace(/ data-marble-id="[^"]*"/g, '');
  assert.equal(stripIds(await settled(read)), stripIds(before));

  // And it goes away when it is dismissed, which is the only thing left to do.
  await failed.locator('[data-act="drop"]').click();
  await page.waitForSelector('.marble-runs', { state: 'hidden' });

  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

test('sandbox — a second answer waits its turn rather than shoving the first aside', async (t) => {
  const { page, read, errors } = await harness(t, 'sandbox', 4417, {
    ...slowStub,
    MARBLE_STUB_DELAY: '2500',
  });
  await settled(read);

  // Two questions in the air at once, of two different gestures, about two
  // different parts of the document.
  await shiftPick(page, '#palette');
  await shiftPick(page, '#wheel');
  await page.click('.marble-bar [data-act="dtrt"]');
  await page.keyboard.press('Escape');

  const board = page.locator('#board');
  await board.scrollIntoViewIfNeeded();
  await board.click({ modifiers: ['Shift'], position: { x: 8, y: 8 } });
  const grip = await page.locator('.marble-sel-handle[data-corner="se"]').boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x - 190, grip.y - 130, { steps: 14 });
  await page.mouse.up();

  assert.equal(await page.locator('.marble-run[data-status="thinking"]').count(), 2);

  // The first answer back takes the page, because nothing else is on it.
  await page.waitForSelector('.marble-run[data-status="showing"]');
  assert.equal(await page.getAttribute('#wheel', 'data-drives'), 'palette');

  // The second arrives to an occupied page and waits, rather than reverting the
  // first to make room for itself.
  await page.waitForSelector('.marble-run[data-status="ready"]');
  assert.equal(await page.getAttribute('#board', 'data-density'), null);
  assert.equal(await page.getAttribute('#wheel', 'data-drives'), 'palette');
  assert.equal((await read()).includes('data-drives'), false, 'neither has reached the file');

  // Hovering a card says on the page what that question was about, which is how
  // the subject of one asked a while ago is found again.
  await page.hover('.marble-run[data-status="ready"]');
  assert.equal(await page.getAttribute('#board', 'data-marble-pending'), '');
  await page.mouse.move(4, 4);
  assert.equal(await page.getAttribute('#board', 'data-marble-pending'), null);

  // Coming back to it swaps them: the one being judged goes back to the tray
  // with its answer, and the one that was waiting goes onto the page.
  // Scrolled first so the review panel is nowhere near the tray it came from.
  await page.evaluate(() => document.querySelector('#wheel').scrollIntoView({ block: 'start' }));
  await page.click('.marble-run[data-status="ready"] [data-act="show"]');
  assert.equal(await page.getAttribute('#board', 'data-density'), 'tight');
  assert.equal(await page.getAttribute('#wheel', 'data-drives'), null);
  assert.equal(await page.locator('.marble-run[data-status="ready"]').count(), 1);

  await page.click('.marble-review [data-act="accept"]');
  const one = await waitFor(async () => {
    const source = await read();
    return source.includes('data-density="tight"') ? source : null;
  });
  assert.ok(!one.includes('data-drives'), 'the parked answer is still only an answer');

  // And the parked one still applies afterwards, against a file that has moved
  // on since it was decided.
  await page.click('.marble-run[data-status="ready"] [data-act="show"]');
  await page.click('.marble-review [data-act="accept"]');
  const both = await waitFor(async () => {
    const source = await read();
    return source.includes('data-drives="palette"') ? source : null;
  });
  assert.ok(both.includes('data-density="tight"'));
  await page.waitForSelector('.marble-runs', { state: 'hidden' });

  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

// ---------------------------------------------------------------------------
// Undo / redo — session-local inverses on the carrier; assert the file rolls
// back, not only the DOM.

test('paper.mrbl — typing undoes and redoes in the file', async (t) => {
  const { page, read, errors } = await harness(t, 'paper', 4420);

  const before = await settled(read);
  const heading = page.locator('[data-marble-sortable] > section h3').first();
  const original = headings(before)[0];

  await heading.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Why Now');
  await heading.blur();

  await waitFor(async () => ((await read()).includes('Why Now') ? true : null));
  assert.equal(await page.evaluate(() => window.marble.canUndo), true);

  await page.keyboard.press('ControlOrMeta+z');
  const undone = await waitFor(async () => {
    const source = await read();
    return headings(source)[0] === original ? source : null;
  });
  assert.equal(headings(undone)[0], original);
  assert.equal(await page.evaluate(() => window.marble.canRedo), true);

  await page.keyboard.press('ControlOrMeta+Shift+z');
  const redone = await waitFor(async () => {
    const source = await read();
    return headings(source)[0] === 'Why Now' ? source : null;
  });
  assert.equal(headings(redone)[0], 'Why Now');
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

test('paper.mrbl — a drag undoes and redoes in the file', async (t) => {
  const { page, read, errors } = await harness(t, 'paper', 4421);

  // Named off the document as it stands, for the reason given in the drag test above.
  const [first, second] = headings(await settled(read));
  assert.notEqual(first, second, 'the first two sections need distinct headings');

  const sections = page.locator('[data-marble-sortable] > section');
  await sections.nth(1).locator('.marble-handle').dragTo(sections.nth(0), {
    targetPosition: { x: 8, y: 4 },
  });

  await waitFor(async () => (headings(await read())[0] === second ? true : null));

  await page.keyboard.press('ControlOrMeta+z');
  const undone = await waitFor(async () => {
    const source = await read();
    return headings(source)[0] === first ? source : null;
  });
  assert.deepEqual(headings(undone).slice(0, 2), [first, second]);

  await page.keyboard.press('ControlOrMeta+y');
  const redone = await waitFor(async () => {
    const source = await read();
    return headings(source)[0] === second ? source : null;
  });
  assert.deepEqual(headings(redone).slice(0, 2), [second, first]);
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

test('sandbox — accepting a proposal undoes in the file', async (t) => {
  const { page, read, errors } = await harness(t, 'sandbox', 4423, stub);

  const before = await settled(read);
  assert.ok(!before.includes('data-drives'));

  await shiftPick(page, '#palette');
  await shiftPick(page, '#wheel');
  await page.click('.marble-bar [data-act="dtrt"]');
  await page.waitForSelector('.marble-review:visible');
  await page.click('.marble-review [data-act="accept"]');

  const accepted = await waitFor(async () => {
    const source = await read();
    return source.includes('data-drives="palette"') ? source : null;
  });
  const wheelAccepted = /<div[^>]*data-marble-id="sbxwheel"[^>]*>/.exec(accepted)?.[0] ?? '';
  assert.match(wheelAccepted, /data-drives="palette"/);
  assert.match(wheelAccepted, /data-marble-intent=/);

  await page.keyboard.press('ControlOrMeta+z');
  const undone = await waitFor(async () => {
    const source = await read();
    const tag = /<div[^>]*data-marble-id="sbxwheel"[^>]*>/.exec(source)?.[0] ?? '';
    return tag && !tag.includes('data-drives') && !tag.includes('data-marble-intent')
      ? source
      : null;
  });
  const wheelUndone = /<div[^>]*data-marble-id="sbxwheel"[^>]*>/.exec(undone)?.[0] ?? '';
  assert.ok(!wheelUndone.includes('data-drives'));
  assert.ok(!wheelUndone.includes('data-marble-intent'));
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

// ---------------------------------------------------------------------------
// chat.mrbl — conversational GenUI: send → proposed instrument → Keep → file

const CHAT = JSON.stringify({
  chat: {
    note: 'A short checklist in the reply.',
    ops: [
      {
        type: 'insert',
        parentId: '$reply',
        beforeId: null,
        html:
          '<p data-marble-id="chatlede" data-marble-editable>Here are weekly priorities — drag to reorder:</p>',
      },
      {
        type: 'insert',
        parentId: '$reply',
        beforeId: null,
        html:
          '<ul class="checks" data-marble-id="chatchecks" data-marble-sortable>' +
          '<li data-marble-id="chatc1" data-marble-removable><span data-marble-editable>Ship the chat shell</span></li>' +
          '<li data-marble-id="chatc2" data-marble-removable><span data-marble-editable>Prefer instruments over prose</span></li>' +
          '</ul>',
      },
    ],
  },
});

const chatStub = { MARBLE_PROVIDER: 'stub', MARBLE_STUB: CHAT };

// Which conversation the file says is open. It is written on the conversation
// that is open rather than named from the shell, so this reads the mark off the
// thread carrying it. The lookahead is so `data-active` cannot be matched by the
// front of some longer attribute name.
const openConvo = (source) => {
  for (const [tag] of source.split('<template')[0].matchAll(/<ol\b[^>]*>/g)) {
    if (/\bdata-active(?=[\s=>])/.test(tag)) return /\bdata-convo="([^"]+)"/.exec(tag)?.[1] ?? null;
  }
  return null;
};

// An answer can be a change and nothing else: "make the sidebar wider" is
// answered by the sidebar getting wider, and a model that has done the work
// often sees nothing left to say. The bubble under the question is still on
// screen, and an empty one reads as a failure of the thing that just worked.
// Every answer carries a note, which is exactly the missing sentence.
const SILENT = JSON.stringify({
  chat: {
    note: 'Widened the conversation column to 44rem.',
    ops: [{ type: 'setAttr', id: 'chatshell', name: 'data-convo-w', value: '44rem' }],
  },
});

// An answer takes seconds and used to be represented by the word "Working"
// pulsing, which is the same sentence at two seconds and at two hundred. These
// two guard the other half of that: that the page can see the model working, and
// that none of what it sees is mistaken for the reply.
const thinkingStub = {
  MARBLE_PROVIDER: 'stub',
  MARBLE_STUB: CHAT,
  MARBLE_STUB_DELAY: '3000',
  MARBLE_STUB_THINKING: 'reading the thread·choosing a shape for the answer·writing the ops',
};

test('sandbox.mrbl — every element a model inserts is addressable, named or not', async (t) => {
  // The prompt has always asked for an id on each one and a third of them arrived
  // without. Asking is not a mechanism, so the answer here is missing every id it
  // is allowed to miss, and the file still has to come out addressable.
  const nameless = JSON.stringify({
    note: 'A small comparison table.',
    ops: [
      {
        type: 'insert',
        parentId: 'sbxboard',
        beforeId: null,
        html: '<table class="cmp"><tr><td><span>Marble</span></td></tr></table>',
      },
    ],
  });

  const { page, read, errors } = await harness(t, 'sandbox', 4435, {
    MARBLE_PROVIDER: 'stub',
    MARBLE_STUB: nameless,
  });

  await shiftPick(page, '#palette');
  await page.click('.marble-bar [data-act="dtrt"]');
  await page.waitForSelector('.marble-review:visible');
  await page.click('.marble-review [data-act="accept"]');

  const accepted = await waitFor(async () => {
    const source = await read();
    return source.includes('class="cmp"') ? source : null;
  });

  // Ids splice in after the tag name, and provenance splices in ahead of them, so
  // every tag is matched whole rather than in attribute order.
  const table = /<table[^>]*class="cmp"[\s\S]*?<\/table>/.exec(accepted)?.[0] ?? '';
  assert.ok(table, 'the table reached the file');
  for (const tag of ['table', 'tr', 'td', 'span']) {
    assert.match(table, new RegExp(`<${tag}[^>]*data-marble-id="[a-z0-9]+"`), `<${tag}> is addressable`);
  }
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

// ---------------------------------------------------------------------------
// home.mrbl — the index. It holds two kinds of list and the whole test is the
// difference between them: the collection is bytes in home.mrbl that a hand can
// write on and reorder, while everything the folder says about those documents —
// whether they are still there, how big they are, when they were touched — is the
// host's answer and costs the file nothing.

// Which document each entry claims, in file order. The template's placeholder is
// empty and is not a claim about anything.
const describedIn = (source) =>
  [...source.matchAll(/data-home-doc="([^"]+)"/g)].map((m) => m[1]).filter(Boolean);

const entryFor = (page, name) =>
  page.locator('.entry', { has: page.locator(`[data-home-doc="${name}"]`) });

const inboxGroupDisplay = (page) =>
  page.locator('[data-home-inbox]').evaluate((list) => getComputedStyle(list.closest('.group')).display);

// ---------------------------------------------------------------------------
// Divergence, and getting back.
//
// The suite never drove a refusal from /ops, so the whole "the page and the file
// disagree" path was unexercised — which is where the worst failures live, because
// a page that has moved and a file that has not looks exactly like success. These
// four tests are that path: a batch refused, content that cannot be destroyed by
// accident, a way back, and a second tab that is not left behind.

test('paper.mrbl — a refused batch loses the change on screen rather than in the file', async (t) => {
  const { page, read, errors } = await harness(t, 'paper', 4441);
  const before = await settled(read);

  // A setAttr whose name is not an attribute name. The patcher would splice it into
  // the tag raw, which is how a document acquires markup nobody wrote; the guard
  // refuses the batch instead. Filed straight at the carrier, because no affordance
  // will produce this — the writers that will are generated controls and agents.
  const status = await page.evaluate(async () => {
    const seen = [];
    document.addEventListener('marble:status', (e) => seen.push(e.detail.state));
    const id = document.querySelector('[data-marble-sortable] > section').getAttribute('data-marble-id');
    // Move the page too, exactly as a real writer would: apply, then file.
    document.querySelector(`[data-marble-id="${id}"] h3`).textContent = 'Gone';
    window.marble.op({ type: 'setAttr', id, name: 'x" onload="alert(1)', value: '1' });
    await window.marble.flush();
    return seen;
  });

  assert.ok(status.includes('error'), `expected a refusal, saw ${status.join(', ')}`);

  // The file is untouched — byte for byte, not merely valid.
  const after = await settled(read);
  assert.equal(after, before, 'a refused batch must not change the file at all');
  assert.ok(!after.includes('onload'), 'nothing of the refused op reached the file');

  // And the page has been put back to what the file says, rather than left showing a
  // heading the document does not have. Losing the change visibly is the honest
  // outcome; a silent disagreement is the one that costs you work later.
  await waitFor(async () =>
    (await page.locator('[data-marble-sortable] > section h3').first().textContent()) !== 'Gone'
      ? true
      : null,
  );
  assert.equal(headings(await read())[0], headings(before)[0]);
});

test('paper.mrbl — a setText that would swallow an addressed element is refused whole', async (t) => {
  const { page, read } = await harness(t, 'paper', 4442);
  const before = await settled(read);

  const refused = await page.evaluate(async () => {
    const seen = [];
    document.addEventListener('marble:status', (e) => seen.push(e.detail));
    // A container, not the text inside it. This is the shape of the accident: an
    // editable affordance one level too high, or a generated handler that reached for
    // the parent, and the result is addressed elements replaced by a sentence with no
    // way back — setText's own inverse is another setText.
    const section = document.querySelector('[data-marble-sortable] > section');
    window.marble.op({
      type: 'setText',
      id: section.getAttribute('data-marble-id'),
      text: 'all of it, gone',
    });
    await window.marble.flush();
    return seen.filter((d) => d.state === 'error').map((d) => d.message);
  });

  assert.equal(refused.length, 1);
  assert.match(refused[0], /addressed element/);
  assert.equal(await settled(read), before, 'the file is byte-identical');
});

test('paper.mrbl — a checkpoint takes the document back, and open tabs reconcile', async (t) => {
  const { page, read, errors, base } = await harness(t, 'paper', 4443);
  const original = await settled(read);
  const first = headings(original)[0];

  // An ordinary edit, so there is something to come back from.
  const heading = page.locator('[data-marble-sortable] > section h3').first();
  await heading.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('A Regrettable Title');
  await heading.blur();
  await waitFor(async () => ((await read()).includes('A Regrettable Title') ? true : null));

  // Mark the page so a reload can be told from a reconcile. This is the claim worth
  // testing: going back does not cost the caret or the scroll, because the carrier
  // patches by node id rather than starting the document again.
  await page.evaluate(() => (window.__stillHere = true));

  // Checkpoints are content-addressed, so the state to go back to is named by what
  // it says rather than by when it happened — and a document saved repeatedly while
  // nothing changed leaves one restore point, not forty.
  const history = await fetch(`${base}/history?app=paper`).then((r) => r.json());
  const target = history.find((entry) => entry.sha === shaOf(original));
  assert.ok(target, `no restore point holds the state before the edit: ${JSON.stringify(history)}`);

  const restored = await fetch(`${base}/restore?app=paper&sha=${target.sha}`, { method: 'POST' })
    .then((r) => r.json());
  assert.equal(restored.ok, true);
  assert.equal(restored.restored, true);

  const back = await waitFor(async () => {
    const source = await read();
    return headings(source)[0] === first ? source : null;
  });
  assert.equal(back, original, 'the document is the bytes it was');

  // The tab followed without being reloaded.
  await waitFor(async () =>
    (await heading.textContent()) === first ? true : null,
  );
  assert.equal(await page.evaluate(() => window.__stillHere), true, 'reconciled, not reloaded');

  // And the rollback is itself undoable, because restoring checkpointed what it
  // replaced on the way past.
  const after = await fetch(`${base}/history?app=paper`).then((r) => r.json());
  assert.ok(after.some((entry) => entry.label === 'before-restore'));
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

test('paper.mrbl — a second tab hears about the first tab\'s writes', async (t) => {
  const { page, read, errors, browser, base } = await harness(t, 'paper', 4444);
  const second = await browser.newPage();
  const errors2 = [];
  second.on('pageerror', (err) => errors2.push(err.message));
  await second.goto(`${base}/a/paper`);
  await second.waitForFunction(() => Boolean(window.marble));

  const original = headings(await settled(read))[0];

  // One tab edits. The host used to suppress its `changed` broadcast for the whole
  // document rather than for the tab that wrote, so this tab was the only one that
  // ever found out — and the others went on minting ids against a set of names that
  // had moved on, which is how two tabs end up naming different elements the same
  // thing.
  const heading = page.locator('[data-marble-sortable] > section h3').first();
  await heading.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Written By The Other Tab');
  await heading.blur();
  await waitFor(async () => ((await read()).includes('Written By The Other Tab') ? true : null));

  const shown = await waitFor(async () => {
    const text = await second.locator('[data-marble-sortable] > section h3').first().textContent();
    return text === 'Written By The Other Tab' ? text : null;
  });
  assert.equal(shown, 'Written By The Other Tab');
  assert.notEqual(shown, original);

  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
  assert.equal(errors2.length, 0, `second page errors: ${errors2.join(', ')}`);
});

test('paper.mrbl — a tab does not reconcile against its own save, so its undo survives', async (t) => {
  const { page, read, errors, file } = await harness(t, 'paper', 4446);

  // Reconciling costs the undo ring: an edit from outside can invalidate every
  // inverse being held, so `patchFromFile` clears it. That makes "does this tab hear
  // about its own writes" the difference between undo working and undo silently
  // doing nothing — and the way it broke was subtle. A rename wakes the directory
  // watcher, sometimes more than once for one save, and a host that forgot who wrote
  // the file after the first event attributed the second to nobody and sent it
  // straight back to the tab that had just written it.
  const heading = page.locator('[data-marble-sortable] > section h3').first();
  for (const words of ['One', 'Two', 'Three']) {
    await heading.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(words);
    await heading.blur();
    await waitFor(async () => ((await read()).includes(words) ? true : null));
  }

  // The extra events, on purpose rather than by luck. Writing the same bytes back
  // wakes the watcher again with content that still matches what the host last wrote,
  // which is the shape a rename storm has — and waiting for it to happen by itself
  // is how this stayed a flake instead of a failure.
  const same = await settled(read);
  for (let i = 0; i < 3; i++) {
    await fs.writeFile(file, same);
    await new Promise((r) => setTimeout(r, 250));
  }

  assert.equal(await page.evaluate(() => window.marble.canUndo), true, 'the undo ring survived');
  await page.keyboard.press('ControlOrMeta+z');
  await waitFor(async () => (!(await read()).includes('Three') ? true : null));
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});
