// The two panels of a page of parts, in a real browser on Marble's own host: a
// person changes what every part has, and takes back what anybody did, by the
// same ops an agent files.
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { change, check, records } from '../lib/records/node.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.MARBLE_TEST_PORT || 3984);
const URL_ = `http://localhost:${PORT}`;
let dir, host, browser, RT, TRIP, n = 0, name;
async function until(fn, what, timeout = 8000) {
  const end = Date.now() + timeout;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 40)); }
}
const bare = (s) => s.replace(/<(style|script)\b[\s\S]*?<\/\1>/g, '');
const saved = async () => bare(await fs.readFile(path.join(dir, `${name}.mrbl`), 'utf8'));
// Browsers differ in whether they write < in an attribute as itself.
const flat = (s) => s.replace(/\s+/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const expenses = (src) => records(src).trip.records[0].expenses;
const agent = async (ops, note) => {
  const src = await fetch(`${URL_}/source?app=${name}`);
  const r = await fetch(`${URL_}/ops?${new URLSearchParams({ app: name, by: 'agent:claude', client: 'agent-1', base: src.headers.get('X-Marble-Version'), ...(note ? { note } : {}) })}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ops) });
  assert.equal(r.status, 200, await r.text());
};
before(async () => {
  RT = await fs.readFile(path.join(ROOT, 'lib/records/marble-records.js'), 'utf8');
  TRIP = (await fs.readFile(path.join(ROOT, 'test/fixtures/trip.html'), 'utf8')).replace('</main>', '<button data-marble-id="sc" data-marble-do="show changes">What has changed</button> <button data-marble-id="sf" data-marble-do="show fields">What it is made of</button></main>');
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-panels-'));
  host = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), MARBLE_APPS: dir, MARBLE_LOG: path.join(dir, '.marble') }, stdio: 'ignore' });
  await until(() => fetch(`${URL_}/docs`).then((r) => r.ok).catch(() => false), 'the host');
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); host.kill(); await new Promise((r) => host.once('exit', r)); await fs.rm(dir, { recursive: true, force: true }); });
beforeEach(async () => { name = `trip${n++}`; await fs.writeFile(path.join(dir, `${name}.mrbl`), TRIP.replace('</body>', `<script data-marble-id="rt">${RT}</script></body>`)); });

async function open(opts = {}) {
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 900 }, ...opts })).newPage();
  page.setDefaultTimeout(6000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(`${URL_}/a/${name}`);
  await page.waitForFunction(() => window.marble && window.marbleRecords);
  page.el = (id) => page.locator(`[data-marble-id="${id}"]`);
  page.panel = page.locator('[data-marble-panel] section');
  return page;
}
const shut = async (page) => { assert.deepEqual(page.errors, []); await page.context().close(); };
const add = async (page, called, type, how) => {
  await page.panel.getByLabel('Name').fill(called);
  await page.panel.getByLabel('Kind of value').selectOption(type);
  if (how) await page.panel.locator('[name=how]').fill(how);
  await page.panel.locator('form').last().getByRole('button').click();
};

test('buttons that open the panels are part of the language', () => {
  assert.deepEqual(check(TRIP).errors, []);
  assert.match(check(TRIP.replace('show fields', 'show nonsense')).errors[0].msg, /show/);
});

test('a person gives every part a new field, and files what an agent would have', async () => {
  const page = await open();
  await page.el('e1').getByRole('button', { name: 'Settle' }).focus();
  await page.evaluate(() => window.marbleRecords.fields('expense'));
  await add(page, 'Tip', 'money');
  await until(async () => (await saved()).includes('tip: money'), 'the declaration in the file');
  const theirs = change(TRIP, { do: 'declare', kind: 'expense', line: 'tip: money' });
  const mine = (await page.evaluate(() => window.marble.changes()))[0];
  assert.equal(mine.by, 'person');
  assert.equal(mine.note, 'Added tip to every expense');
  const nameless = (s) => flat(s).replace(/data-marble-id="[^"]*"/g, '');
  assert.equal(nameless(await saved()), nameless(theirs.source), 'the same file, whoever did it');
  // It takes a value at once, and is all there on another visit.
  await page.keyboard.press('Escape');
  await page.el('e1').locator('[data-marble-field="tip"]').fill('4');
  await page.el('e1').locator('[data-marble-field="tip"]').press('Tab');
  await until(async () => +expenses(await saved())[0].tip === 4, 'the tip');
  await page.reload();
  await page.waitForFunction(() => window.marbleRecords);
  assert.equal(await page.el('e1').locator('[data-marble-field="tip"]').inputValue(), '4');
  await page.el('add').click();
  await until(async () => expenses(await saved()).length === 3, 'a third expense');
  assert.equal(await page.locator('[data-marble-part] [data-marble-field="tip"]').count(), 3);
  assert.deepEqual(check(await saved()).errors, []);
  await shut(page);
});

test('one undo takes the whole of it back', async () => {
  const page = await open();
  const was = flat(await saved());
  await page.evaluate(() => window.marbleRecords.fields('expense'));
  await add(page, 'Who came', '|', 'Everyone, Just us');
  await until(async () => (await saved()).includes('who-came:'), 'the field');
  assert.match(await saved(), /who-came: 'Everyone' \| 'Just us'|who-came: Everyone \| 'Just us'/);
  await page.evaluate(() => window.marble.undo());
  await until(async () => flat(await saved()) === was, 'the file as it was');
  await shut(page);
});

test('what cannot be done is said in the panel, and what was typed stays', async () => {
  const page = await open();
  await page.evaluate(() => window.marbleRecords.fields('expense'));
  await page.panel.getByRole('button', { name: 'Change Amount' }).click();
  await page.panel.getByRole('button', { name: 'Remove' }).click();
  assert.match(await page.panel.getByRole('alert').textContent(), /reads “amount”. Change that first/);
  await page.panel.getByRole('button', { name: 'Cancel' }).click();
  await add(page, 'Each', 'number');
  assert.match(await page.panel.getByRole('alert').textContent(), /There is already something called Each/);
  assert.equal(await page.panel.getByLabel('Name').inputValue(), 'Each');
  assert.equal(flat(await saved()), flat(bare(TRIP)));
  await shut(page);
});

test('a person takes back what an agent did, keeps what they did since, and can put it back', async () => {
  const page = await open();
  const tip = change(await saved(), { do: 'declare', kind: 'expense', line: 'tip: money' });
  await agent(tip.ops, 'Added a tip to each expense');
  await until(() => page.el('e1').locator('[data-marble-field="tip"]').count(), 'the tip on the page');
  await page.el('i-budget').fill('700');
  await page.el('i-budget').press('Tab');
  await until(async () => (await saved()).includes('data-budget="700"'), 'the budget');
  await page.reload();
  await page.waitForFunction(() => window.marbleRecords);
  await page.el('sc').click();
  const row = page.panel.locator('li', { hasText: 'Added a tip to each expense' });
  assert.match(await row.textContent(), /expenseClaude, /);
  assert.match(await page.panel.locator('li').first().textContent(), /By hand/);
  await row.getByRole('button', { name: 'Take back' }).click();
  await until(async () => !(await saved()).includes('tip: money'), 'the tip gone');
  assert.match(await saved(), /data-budget="700"/);
  assert.equal(await page.locator('[data-marble-field="tip"]').count(), 0);
  await row.getByRole('button', { name: 'Put back' }).click();
  await until(async () => (await saved()).includes('tip: money'), 'the tip again');
  assert.match(await saved(), /data-budget="700"/);
  await row.getByRole('button', { name: 'Take back' }).waitFor();
  assert.equal(await page.panel.locator('li').count(), 2, 'taking back and putting back are not lines of their own');
  await shut(page);
});

test('an act is one change, by its own name', async () => {
  const page = await open();
  await page.el('e1-s').click();
  await until(async () => /data-settled-on/.test((await saved()).split('data-marble-id="e2"')[0]), 'the act');
  const list = await page.evaluate(() => window.marble.changes());
  assert.equal(list.length, 1);
  assert.equal(list[0].note, 'Settle “Rooms”');
  await shut(page);
});

test('the keys open and close them, and leave typing alone', async () => {
  const page = await open();
  await page.keyboard.press('Alt+h');
  await page.panel.waitFor();
  assert.match(await page.panel.textContent(), /What has changed/);
  await page.keyboard.press('Alt+e');
  assert.match(await page.panel.textContent(), /What every/);
  await page.keyboard.press('Escape');
  assert.equal(await page.panel.count(), 0);
  await page.el('name').click();
  await page.keyboard.press('Alt+h');
  assert.equal(await page.panel.count(), 0);
  assert.doesNotMatch(await saved(), /data-marble-panel/);
  await shut(page);
});
