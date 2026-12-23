// Looking is not changing: a step, an expand and a choose file their op as a
// look ({ look: true }) unless the control says data-marble-look="off", and a
// toggle files a change unless it says data-marble-look. The carrier files a
// look like any op, so the page still opens where it was left; a host that lets
// someone else open the page keeps theirs in their tab.
//
// Driven against lib/affordances.js itself, because that template is what every
// document copies.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4437;

async function waitFor(fn, { timeout = 10000 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 60));
  }
}

test('steps, expands and chooses file as looking; an answer and a toggle as changes', async (t) => {
  const apps = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-look-'));
  const script = await fs.readFile(path.join(ROOT, 'lib', 'affordances.js'), 'utf8');
  const file = path.join(apps, 'look.mrbl');
  await fs.writeFile(file, `<!doctype html>
<html lang="en" data-marble="1">
<head><meta charset="utf-8"><title>Look</title></head>
<body>
<section class="mock" data-marble-id="mock" data-step="1" data-tab="a">
  <button data-marble-id="next" data-marble-step="data-step:1:7" data-marble-of=".mock">Next</button>
  <button data-marble-id="more" data-marble-expand data-marble-of=".mock">More</button>
  <span data-marble-id="tabs" data-marble-choose="data-tab" data-marble-of=".mock">
    <button data-marble-id="ta" data-marble-value="a">A</button>
    <button data-marble-id="tb" data-marble-value="b">B</button>
  </span>
</section>
<section class="quiz" data-marble-id="quiz">
  <span data-marble-id="pick" data-marble-choose="data-answer" data-marble-of=".quiz" data-marble-look="off">
    <button data-marble-id="yes" data-marble-value="yes">Yes</button>
  </span>
  <button data-marble-id="done" data-marble-toggle="data-done:yes|no" data-marble-of=".quiz">Done</button>
  <button data-marble-id="hide" data-marble-toggle="data-hide:yes|no" data-marble-of=".quiz" data-marble-look>Hide done</button>
</section>
<script>
${script}
</script>
</body>
</html>
`);

  const server = spawn('node', ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), MARBLE_APPS: apps, MARBLE_APP: 'look' },
    stdio: 'ignore',
  });
  const browser = await chromium.launch();
  t.after(async () => {
    await browser.close();
    server.kill();
    await fs.rm(apps, { recursive: true, force: true });
  });

  const base = `http://localhost:${PORT}`;
  await waitFor(() => fetch(`${base}/a/look`).then((r) => r.ok).catch(() => false));
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(`${base}/a/look`);
  await page.waitForFunction(() => Boolean(window.marble));

  // What each press asked the carrier, kept beside the carrier's own op.
  await page.evaluate(() => {
    const op = window.marble.op;
    window.filed = [];
    window.marble.op = (o, options) => {
      if (o.type === 'setAttr') window.filed.push([o.name, Boolean(options?.look)]);
      return op(o, options);
    };
  });
  for (const id of ['next', 'more', 'tb', 'yes', 'done', 'hide']) await page.click(`[data-marble-id="${id}"]`);

  assert.deepEqual(await page.evaluate(() => window.filed), [
    ['data-step', true],
    ['data-expanded', true],
    ['data-tab', true],
    ['data-answer', false],
    ['data-done', false],
    ['data-hide', true],
  ]);

  // A look is still filed here: this tab is the page's owner.
  await waitFor(async () => /data-step="2"/.test(await fs.readFile(file, 'utf8')));
  await waitFor(async () => /data-tab="b"/.test(await fs.readFile(file, 'utf8')));
  assert.deepEqual(errors, []);
});
