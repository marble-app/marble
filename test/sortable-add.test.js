// A newly added sortable item must be reorderable without a reload.
//
// `adopt` runs the wirers over the inserted node, not its parent list.
// Sortable looks for `[data-marble-sortable]` — which lives on the container —
// so a new row used to get a delete button (the attribute is on the row) and
// no drag handle until the next full-document wire on refresh.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4432;

async function waitFor(fn, { timeout = 10000 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 60));
  }
}

test('a newly added sortable item has a drag handle without a reload', async (t) => {
  const apps = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-sortable-add-'));
  const script = await fs.readFile(path.join(ROOT, 'lib', 'affordances.js'), 'utf8');
  const source = `<!doctype html>
<html lang="en" data-marble="1">
<head><meta charset="utf-8"><title>Sort add</title></head>
<body>
<ol id="list" data-marble-id="list" data-marble-sortable="items">
  <li data-marble-id="one" data-marble-removable><span data-marble-id="onet" data-marble-editable>Alpha</span></li>
  <li data-marble-id="two" data-marble-removable><span data-marble-id="twot" data-marble-editable>Beta</span></li>
</ol>
<button type="button" data-marble-id="add" data-marble-add="#tpl-item" data-marble-into="#list">Add</button>
<template id="tpl-item">
  <li data-marble-removable><span data-marble-editable>Gamma</span></li>
</template>
<script>
${script}
</script>
</body>
</html>
`;
  const file = path.join(apps, 'sort-add.mrbl');
  await fs.writeFile(file, source);

  const server = spawn('node', ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), MARBLE_APPS: apps, MARBLE_APP: 'sort-add' },
    stdio: 'ignore',
  });
  const browser = await chromium.launch();
  t.after(async () => {
    await browser.close();
    server.kill();
    await fs.rm(apps, { recursive: true, force: true });
  });

  const base = `http://localhost:${PORT}`;
  await waitFor(() => fetch(`${base}/a/sort-add`).then((r) => r.ok).catch(() => false));
  const page = await browser.newPage();
  await page.goto(`${base}/a/sort-add`);
  await page.waitForFunction(() => Boolean(window.marble));
  await page.waitForFunction(() => Boolean(document.querySelector('.marble-status')));

  const items = page.locator('#list > li');
  assert.equal(await items.count(), 2);
  assert.equal(await items.nth(0).locator('.marble-handle').count(), 1, 'existing items are wired on load');
  assert.equal(await items.nth(0).locator('.marble-remove').count(), 1);

  await page.click('[data-marble-add="#tpl-item"]');
  await waitFor(async () => ((await items.count()) === 3 ? true : null));

  const added = items.last();
  assert.equal(
    await added.locator('.marble-remove').count(),
    1,
    'a new row can be deleted without a reload',
  );
  assert.equal(
    await added.locator('.marble-handle').count(),
    1,
    'a new row can be reordered without a reload',
  );

  // The grip is hover-revealed chrome. While the new row is being edited it
  // must still be reachable — otherwise adding a row looks like it cannot
  // be moved until you happen to hover the empty gutter.
  const gripOpacity = await added.evaluate((el) => {
    const grip = el.querySelector(':scope > .marble-grip');
    return Number(getComputedStyle(grip).opacity);
  });
  assert.ok(gripOpacity > 0.5, `grip should be visible on the focused new row, got opacity ${gripOpacity}`);

  // The handle has to actually move the item, not just exist as chrome.
  await added.locator('.marble-handle').dragTo(items.first(), { targetPosition: { x: 8, y: 4 } });
  const labels = await waitFor(async () => {
    const disk = await fs.readFile(file, 'utf8');
    const markup = disk.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<template[\s\S]*?<\/template>/g, '');
    const order = [...markup.matchAll(/>(Alpha|Beta|Gamma)</g)].map((m) => m[1]);
    return order[0] === 'Gamma' ? order : null;
  });
  assert.deepEqual(labels, ['Gamma', 'Alpha', 'Beta']);

  // The same gap exists for an insert that did not come from the add button —
  // an accepted proposal, an agent write, `marble.apply`.
  await page.evaluate(() => {
    const id = window.marble.newId();
    const textId = window.marble.newId();
    const op = {
      type: 'insert',
      parentId: 'list',
      beforeId: null,
      html: `<li data-marble-id="${id}" data-marble-removable><span data-marble-id="${textId}" data-marble-editable>Delta</span></li>`,
    };
    window.marble.apply(op);
    window.marble.op(op, { immediate: true });
  });
  await waitFor(async () => ((await items.count()) === 4 ? true : null));
  assert.equal(
    await items.last().locator('.marble-handle').count(),
    1,
    'an applied insert is reorderable without a reload',
  );
  assert.equal(await items.last().locator('.marble-remove').count(), 1);
});
