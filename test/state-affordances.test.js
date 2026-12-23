// The five state affordances, driven with a real browser: each must move the
// page, announce itself, and land in the file on disk.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = 'state-affordances';
const PORT = 3941;

async function waitFor(fn, { timeout = 10000 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 60));
  }
}

test('state affordances move the page, announce, and reach the file', async (t) => {
  const apps = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-state-'));
  const file = path.join(apps, `${APP}.mrbl`);
  await fs.copyFile(path.join(ROOT, 'test/fixtures/apps', `${APP}.mrbl`), file);

  const server = spawn('node', ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), MARBLE_APPS: apps, MARBLE_APP: APP },
    stdio: 'ignore',
  });
  const browser = await chromium.launch();
  t.after(async () => {
    await browser.close();
    server.kill();
    await fs.rm(apps, { recursive: true, force: true });
  });

  const base = `http://localhost:${PORT}`;
  await waitFor(() => fetch(`${base}/a/${APP}`).then((r) => r.ok).catch(() => false));
  const page = await browser.newPage();
  await page.goto(`${base}/a/${APP}`);
  await page.waitForFunction(() => !!window.marble);

  const disk = () => fs.readFile(file, 'utf8');
  const sel = (id) => `[data-marble-id="${id}"]`;

  // --- toggle: aria derived from the attribute, both reach the file
  assert.equal(await page.getAttribute(sel('t1c'), 'aria-pressed'), 'false');
  await page.click(sel('t1c'));
  assert.equal(await page.getAttribute(sel('t1'), 'data-done'), 'yes');
  assert.equal(await page.getAttribute(sel('t1c'), 'aria-pressed'), 'true');
  await waitFor(async () => /data-done="yes"/.test(await disk()));

  // --- the derived aria state survives an undo (one fact, one place)
  await page.evaluate(() => window.marble.undo());
  await waitFor(async () => (await page.getAttribute(sel('t1c'), 'aria-pressed')) === 'false');
  assert.equal(await page.getAttribute(sel('t1'), 'data-done'), 'no');
  await waitFor(async () => /data-done="no"/.test(await disk()));

  // --- choose: group role, exclusive pressed state, arrow-key traversal
  assert.equal(await page.getAttribute(sel('seg'), 'role'), 'group');
  await page.click(sel('segc'));
  assert.equal(await page.getAttribute(sel('comp'), 'data-view'), 'cal');
  assert.equal(await page.getAttribute(sel('segc'), 'aria-pressed'), 'true');
  assert.equal(await page.getAttribute(sel('segl'), 'aria-pressed'), 'false');
  await waitFor(async () => /data-view="cal"/.test(await disk()));

  await page.focus(sel('segc'));
  await page.keyboard.press('ArrowLeft');
  assert.equal(
    await page.evaluate(() => document.activeElement.getAttribute('data-marble-id')),
    'segl',
    'arrow keys move within the segmented control',
  );

  // --- expand: aria-expanded + aria-controls, state filed
  assert.equal(await page.getAttribute(sel('exp'), 'aria-expanded'), 'false');
  assert.equal(await page.getAttribute(sel('exp'), 'aria-controls'), 'more');
  await page.click(sel('exp'));
  assert.equal(await page.getAttribute(sel('exp'), 'aria-expanded'), 'true');
  await waitFor(async () => /data-expanded="yes"/.test(await disk()));

  // --- step: clamps at its bound and says so rather than going quiet
  for (let i = 0; i < 3; i++) await page.click(sel('down'));   // 4 → 1
  assert.equal(await page.getAttribute(sel('comp'), 'data-weeks'), '1');
  assert.equal(await page.getAttribute(sel('down'), 'aria-disabled'), 'true');
  // aria-disabled, not disabled: it still takes focus, so a keyboard user is
  // never stranded on a control that vanished from the tab ring.
  await page.focus(sel('down'));
  assert.equal(
    await page.evaluate(() => document.activeElement.getAttribute('data-marble-id')),
    'down',
  );
  await page.evaluate((s) => document.querySelector(s).click(), sel('down'));
  assert.equal(await page.getAttribute(sel('comp'), 'data-weeks'), '1', 'held at the bound');
  assert.equal(await page.getAttribute(sel('up'), 'aria-disabled'), 'false');
  await waitFor(async () => /data-weeks="1"/.test(await disk()));

  // --- note: real content in the file, editable on arrival
  await page.click('.marble-note');
  const noteId = await page.evaluate(
    () => document.querySelector('[data-marble-note-body]')?.getAttribute('data-marble-id'),
  );
  assert.ok(noteId, 'the note is an addressed element');
  await page.keyboard.type('right after the CHI deadline');
  await waitFor(async () => /right after the CHI deadline/.test(await disk()));

  // --- reversal: a removal offers itself back, and taking it works
  await page.click(sel('t1') + ' .marble-remove');
  assert.equal(await page.locator(sel('t1')).count(), 0);
  await waitFor(async () => !/data-marble-id="t1"/.test(await disk()));

  const offer = page.locator('.marble-reversal[data-open]');
  await offer.waitFor({ timeout: 3000 });
  assert.match(await offer.textContent(), /Removed/);
  assert.equal(await page.getAttribute('.marble-reversal', 'role'), 'status');

  await offer.locator('button').click();
  await waitFor(async () => (await page.locator(sel('t1')).count()) === 1);
  await waitFor(async () => /data-marble-id="t1"/.test(await disk()));

  // --- resizable: a pane pulls to a size, files one op, and Escape calls a
  // drag off rather than making you undo it afterwards
  const paneWidth = () => page.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().width), sel('pane'));
  assert.equal(await paneWidth(), 240);
  const handle = page.locator(sel('pane') + ' .marble-resize-w');
  const grip = await handle.boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + 90, grip.y + grip.height / 2, { steps: 6 });
  await page.mouse.up();
  await waitFor(async () => (await paneWidth()) === 330);
  await waitFor(async () => /width:330px/.test(await disk()));
  // One op for the gesture, not one per pointermove: undo puts it all back.
  await page.evaluate(() => window.marble.undo());
  await waitFor(async () => (await paneWidth()) === 240);

  const corner = await page.locator(sel('pane') + ' .marble-resize-wh').boundingBox();
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await page.mouse.down();
  await page.mouse.move(corner.x + 60, corner.y + 40, { steps: 6 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal(await paneWidth(), 240, 'Escape put the pane back where it was');
  await waitFor(async () => /width:240px/.test(await disk()));

  // Reachable without a pointer, like every other control here.
  await page.focus(sel('pane') + ' .marble-resize-w');
  await page.keyboard.press('ArrowRight');
  await waitFor(async () => (await paneWidth()) === 248);
  await waitFor(async () => /width:248px/.test(await disk()));

  // --- the chrome and the derived state never reach the file
  // The affordances source is itself in the document and mentions all of these,
  // so look at the markup with the <script> and <style> bodies taken out.
  const final = await disk();
  const markup = final
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '');

  for (const chrome of ['marble-reversal', 'marble-grip', 'marble-status', 'marble-resize', 'marble-sized', 'contenteditable']) {
    assert.ok(!markup.includes(chrome), `${chrome} is page chrome, not file content`);
  }
  for (const derived of ['aria-pressed', 'aria-expanded', 'aria-disabled', 'tabindex']) {
    assert.ok(!markup.includes(derived), `${derived} is derived, not a second copy`);
  }

  // and the facts they were derived from are each in the file exactly once
  assert.equal(markup.match(/data-view="/g).length, 1);
  assert.equal(markup.match(/data-expanded="/g).length, 1);
  assert.equal(markup.match(/data-done="/g).length, 1);
  assert.equal(markup.match(/data-weeks="/g).length, 1);
});
