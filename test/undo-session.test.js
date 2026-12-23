// Mod+Z has to take back the edit the person just made — no more and no less.
//
// Two ways it stopped doing that, both only visible once you edit a field, leave
// it, and come back:
//
//   1. record()'s coalesce test asked only "is the tip a setText on this id?".
//      Every visit to a field therefore folded into the first visit's entry,
//      whose inverse is the text from before any of them. One Mod+Z threw away
//      an afternoon of edits to that field instead of the last few keystrokes.
//
//   2. With the ring empty, the key handler let Mod+Z through to the browser,
//      whose own undo inside the contenteditable fired `input`. The editable
//      could not tell that from typing, so it recorded a step whose inverse is
//      the state the person had just undone away — and the push cleared the
//      redo ring. The next Mod+Z then moved the document *forward*.
//
// Driven against lib/affordances.js itself, because that template — not any one
// app — is what every document copies.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4433;

async function waitFor(fn, { timeout = 10000 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 60));
  }
}

async function harness(t) {
  const apps = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-undo-session-'));
  const script = await fs.readFile(path.join(ROOT, 'lib', 'affordances.js'), 'utf8');
  const source = `<!doctype html>
<html lang="en" data-marble="1">
<head><meta charset="utf-8"><title>Undo</title></head>
<body>
<h1 data-marble-id="title" data-marble-editable>Alpha</h1>
<p data-marble-id="body" data-marble-editable>Beta</p>
<script>
${script}
</script>
</body>
</html>
`;
  const file = path.join(apps, 'undo.mrbl');
  await fs.writeFile(file, source);

  const server = spawn('node', ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), MARBLE_APPS: apps, MARBLE_APP: 'undo' },
    stdio: 'ignore',
  });
  const browser = await chromium.launch();
  t.after(async () => {
    await browser.close();
    server.kill();
    await fs.rm(apps, { recursive: true, force: true });
  });

  const base = `http://localhost:${PORT}`;
  await waitFor(() => fetch(`${base}/a/undo`).then((r) => r.ok).catch(() => false));
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(`${base}/a/undo`);
  await page.waitForFunction(() => Boolean(window.marble));
  await page.waitForFunction(() => Boolean(document.querySelector('.marble-status')));

  // The caret where the test says it is, whatever the click would have hit.
  const caretToEnd = (id) =>
    page.evaluate((target) => {
      const el = document.querySelector(`[data-marble-id="${target}"]`);
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }, id);

  const textIn = async (id) => {
    const source = await fs.readFile(file, 'utf8');
    return new RegExp(`data-marble-id="${id}"[^>]*>([^<]*)<`).exec(source)?.[1] ?? null;
  };

  const session = async (id, keys) => {
    await caretToEnd(id);
    await page.keyboard.type(keys);
    await waitFor(async () => (await textIn(id))?.endsWith(keys));
    await page.evaluate(() => document.activeElement.blur());
  };

  const ring = () => page.evaluate(() => ({ undo: window.marble.canUndo, redo: window.marble.canRedo }));
  const undo = async () => {
    await page.keyboard.press('ControlOrMeta+z');
    // The step flushes before it files, so wait on the file rather than a timer.
    await page.waitForTimeout(400);
  };

  return { page, errors, textIn, session, caretToEnd, ring, undo };
}

test('two editing sessions on one field are two undo steps', async (t) => {
  const { textIn, session, ring, undo, errors } = await harness(t);

  await session('title', 'One');
  assert.equal(await textIn('title'), 'AlphaOne');
  await session('title', 'Two');
  assert.equal(await textIn('title'), 'AlphaOneTwo');

  await undo();
  assert.equal(
    await textIn('title'),
    'AlphaOne',
    'the second visit to the field is its own step — the first visit must survive it',
  );
  assert.equal((await ring()).undo, true, 'the first visit is still there to undo');

  await undo();
  assert.equal(await textIn('title'), 'Alpha');
  assert.equal((await ring()).undo, false);
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

test('a session that types on after an undo does not swallow the step before it', async (t) => {
  const { textIn, session, caretToEnd, page, ring, undo, errors } = await harness(t);

  await session('title', 'One');
  await session('title', 'Two');
  await undo(); // back to AlphaOne
  await caretToEnd('title');
  await page.keyboard.type('Three');
  await waitFor(async () => (await textIn('title')) === 'AlphaOneThree');
  await page.evaluate(() => document.activeElement.blur());

  await undo();
  assert.equal(await textIn('title'), 'AlphaOne', 'the new typing is its own step');
  await undo();
  assert.equal(await textIn('title'), 'Alpha');
  assert.equal((await ring()).undo, false);
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});

test('Mod+Z at the bottom of the ring does not move the document forward', async (t) => {
  const { textIn, session, page, ring, undo, caretToEnd, errors } = await harness(t);

  // Two sessions so the browser's own undo stack for the field has something in
  // it, which is the only reason the stray keystroke had anywhere to go.
  await session('title', 'One');
  await session('title', 'Two');
  await caretToEnd('title'); // the caret stays in the field, as it would in use

  await undo();
  await undo();
  assert.equal(await textIn('title'), 'Alpha', 'both steps came back out');
  assert.equal((await ring()).undo, false, 'the ring is empty');
  assert.equal((await ring()).redo, true, 'and everything undone is still redoable');

  // Three more presses with nothing left to take back. None of them may put an
  // undone state back, and none of them may cost the redo.
  for (let i = 0; i < 3; i += 1) {
    await undo();
    assert.equal(await textIn('title'), 'Alpha', `press ${i + 1} past the end must change nothing`);
    assert.equal((await ring()).undo, false, `press ${i + 1} must not invent a step`);
    assert.equal((await ring()).redo, true, `press ${i + 1} must not cost the redo`);
  }

  // And the redo still works, which is the whole point of not clobbering it.
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await waitFor(async () => (await textIn('title')) === 'AlphaOne');
  assert.equal(errors.length, 0, `page errors: ${errors.join(', ')}`);
});
