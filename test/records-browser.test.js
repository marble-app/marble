// Marble records in a real browser, on Marble's own host (not Marble Drive):
// two looks over one schema, every gesture filed through the contract, one
// file shared by two devices and an agent, and the file on disk as the proof.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import { change, records, check } from '../lib/records/node.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = path.join(ROOT, 'test/fixtures/records');
const PORT = 3967;

async function waitFor(fn, { timeout = 10000, what = 'a condition' } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 60));
  }
}

async function build(fixture) {
  execFileSync('node', [path.join(ROOT, 'scripts/build-records.js')], { stdio: 'ignore' });
  const runtime = await fs.readFile(path.join(ROOT, 'lib/records/marble-records.js'), 'utf8');
  const schema = await fs.readFile(path.join(FIX, 'trip-schema.part.html'), 'utf8');
  const html = await fs.readFile(path.join(FIX, fixture), 'utf8');
  return html.replace('<!--SCHEMA-->', `${schema}<script data-marble-id="rt">${runtime}</script>`);
}

test('records on Marble’s own host: two looks, two devices and an agent agree', async (t) => {
  const apps = await fs.mkdtemp(path.join(process.env.TMPDIR || os.tmpdir(), 'marble-records-'));
  await fs.writeFile(path.join(apps, 'board.mrbl'), await build('trip-board.html'));
  await fs.writeFile(path.join(apps, 'table.mrbl'), await build('trip-table.html'));
  const server = spawn('node', ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), MARBLE_APPS: apps, MARBLE_APP: 'board' },
    stdio: 'ignore',
  });
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); server.kill(); await fs.rm(apps, { recursive: true, force: true }); });

  const base = `http://localhost:${PORT}`;
  await waitFor(() => fetch(`${base}/a/board`).then((r) => r.ok).catch(() => false), { what: 'the host' });
  const disk = (name) => fs.readFile(path.join(apps, `${name}.mrbl`), 'utf8');
  const sel = (id) => `[data-marble-id="${id}"]`;
  const errors = [];

  const open = async (name, opts = {}) => {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    const filed = [];
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/ops?')) { try { filed.push(...JSON.parse(r.postData())); } catch { /* */ } } });
    await page.goto(`${base}/a/${name}`);
    await page.waitForFunction(() => !!window.marble && !!window.marbleRecords);
    await page.waitForFunction(() => document.querySelector('[data-marble-id="o1"] [data-marble-drawn]'));
    return { page, filed };
  };

  // ---------------------------------------------------------------- the board
  const desk = await open('board', { viewport: { width: 1280, height: 800 } });
  const { page } = desk;
  const out = (id) => page.textContent(`${sel(id)} [data-marble-drawn]`);
  assert.equal(await out('o1'), '2', 'worked out on the page');
  assert.equal(await out('o2'), '$420');
  assert.match(await page.textContent(`${sel('r1d')} [data-marble-drawn]`), /^Dec 20(, 2026)?$/, 'a date drawn for reading');
  assert.ok(!(await disk('board')).includes('Dec 20'), 'the drawn form never reaches the file');

  // Done: the value, the move into the column whose where now holds, and a log record, in one step.
  await page.click(sel('r1b'));
  assert.equal(await page.getAttribute(sel('r1'), 'data-status'), 'done');
  assert.equal(await page.evaluate(() => document.querySelector('[data-marble-id="r1"]').parentElement.getAttribute('data-marble-id')), 'c3');
  await waitFor(async () => records(await disk('board')).tasks.records.find((r) => r.id === 'r1')?.status === 'done', { what: 'Done on disk' });
  await waitFor(async () => (await disk('board')).includes('Status: To do → Done'), { what: 'the log on disk' });
  const doneOps = desk.filed.filter((o) => o.type !== 'assignId').map((o) => o.type);
  assert.deepEqual(doneOps, ['setAttr', 'move', 'insert'], 'the contract for a value that decides where a record sits, in a logged collection');
  await waitFor(async () => (await out('o1')) === '1', { what: 'the count to follow' });

  // One undo takes back all three.
  await page.evaluate(() => window.marble.undo());
  await waitFor(async () => (await page.getAttribute(sel('r1'), 'data-status')) === 'todo', { what: 'undo' });
  await waitFor(async () => !(await disk('board')).includes('Status: To do → Done'), { what: 'undo on disk' });
  assert.equal(await page.evaluate(() => document.querySelector('[data-marble-id="r1"]').parentElement.getAttribute('data-marble-id')), 'c1');

  // Typing in a words field files setText on the field, then the log.
  desk.filed.length = 0;
  await page.click(sel('r2t'));
  await page.keyboard.press('End');
  await page.keyboard.type(' light');
  await page.keyboard.press('Enter');
  await waitFor(async () => (await disk('board')).includes('>Pack light<'), { what: 'typed words on disk' });
  assert.deepEqual(desk.filed.filter((o) => o.type !== 'assignId').map((o) => o.type), ['setText', 'insert']);
  assert.ok((await disk('board')).includes('Title changed'));
  // Undo takes the typed words back, and redo brings them again.
  await page.evaluate(() => window.marble.undo());
  await waitFor(async () => (await page.textContent(sel('r2t'))) === 'Pack', { what: 'undo of typed words' });
  await page.evaluate(() => window.marble.redo());
  await waitFor(async () => (await page.textContent(sel('r2t'))) === 'Pack light', { what: 'redo of typed words' });

  // Add: the seed, filled, with ids on every part; then type into it.
  await page.click(sel('add'));
  await waitFor(() => page.evaluate(() => document.querySelectorAll('[data-marble-id="c1"] > li[data-marble-record]').length === 3), { what: 'a new record' });
  await page.keyboard.type('Book hotel');
  await page.keyboard.press('Enter');
  await waitFor(async () => (await disk('board')).includes('>Book hotel<'), { what: 'the new record on disk' });

  // A rule that held is never broken by a gesture: refused, said, nothing filed.
  const refused = await page.evaluate(() => window.marbleRecords.do({ do: 'set', record: { collection: 'tasks', id: 'r2' }, field: 'cost', value: '$900' }));
  assert.equal(refused.refused, true);
  assert.match(await page.textContent('[data-marble-says]'), /over its \$1,000 budget/);
  assert.ok(!(await disk('board')).includes('data-cost="900"'));

  // Drag to another column: the group's value comes with it.
  await page.dragAndDrop(sel('r2'), sel('c2'));
  await waitFor(async () => (await page.getAttribute(sel('r2'), 'data-status')) === 'doing', { what: 'the drag' });
  await waitFor(async () => /data-status="doing"/.test(await disk('board')), { what: 'the drag on disk' });

  // ------------------------------------------------- the same file on a phone
  const phone = await open('board', { ...devices['iPhone 13'] });
  assert.equal(await phone.page.getAttribute(sel('r2'), 'data-status'), 'doing', 'the phone reads the same file');
  await phone.page.tap(sel('r1b'));
  const statusOnDisk = async (name, id) => records(await disk(name)).tasks.records.find((r) => r.id === id)?.status;
  await waitFor(async () => (await statusOnDisk('board', 'r1')) === 'done', { what: `the phone’s edit on disk (phone filed ${JSON.stringify(phone.filed.map((o) => o.type))})` });
  await waitFor(async () => (await page.getAttribute(sel('r1'), 'data-status')) === 'done', { what: 'the desk to see the phone’s edit', timeout: 15000 });
  const phoneOps = phone.filed.filter((o) => o.type !== 'assignId').map((o) => o.type);
  assert.deepEqual(phoneOps, doneOps, 'the same gesture files the same ops on a phone as on a desk');

  // ------------------------------------------------- an agent, from outside any page
  // The agent never sees the look: it reads the records, plans the same
  // gesture with the same core, and posts the ops to the host.
  const before = await disk('board');
  const flights = records(before).tasks.records.find((r) => r.title === 'Book flights');
  assert.equal(flights.status, 'done');
  const agent = change(before, { do: 'set', record: { collection: 'tasks', id: flights.id }, field: 'status', value: 'todo' }, { me: 'Agent', why: 'Flights are not booked yet' });
  assert.deepEqual(agent.ops.map((o) => o.type), doneOps, 'an agent plans the same ops a person files');
  const res = await fetch(`${base}/ops?app=board&client=agent-1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(agent.ops) });
  assert.equal(res.status, 200);
  await waitFor(async () => (await page.getAttribute(sel('r1'), 'data-status')) === 'todo', { what: 'the desk to see the agent' });
  await waitFor(async () => (await phone.page.getAttribute(sel('r1'), 'data-status')) === 'todo', { what: 'the phone to see the agent' });
  assert.deepEqual(check(await disk('board')).errors, []);

  // ------------------------------------------------- another look, the same records
  const table = await open('table', { viewport: { width: 1024, height: 700 } });
  assert.equal(await table.page.inputValue(sel('r1sel')), 'todo', 'a bound select shows the value');
  assert.equal(await table.page.inputValue(sel('r1din')), '2026-12-20');
  await table.page.selectOption(sel('r1sel'), 'done');
  await waitFor(async () => /data-status="done"/.test((await disk('table')).match(/<tr[^>]*data-marble-id="r1"[^>]*>/)?.[0] || ''), { what: 'the table’s change on disk' });
  assert.deepEqual(table.filed.filter((o) => o.type !== 'assignId').map((o) => o.type), ['setAttr', 'insert'], 'one container, so no move: the plan follows the file');
  const a = records(await fs.readFile(path.join(apps, 'table.mrbl'), 'utf8')).tasks;
  const b = records(await build('trip-board.html')).tasks;
  assert.deepEqual(Object.keys(a.fields), Object.keys(b.fields), 'two looks, one schema');

  // ------------------------------------------------- an agent rewrites the whole file
  // with no ids at all, a new title and the columns' cards in another order.
  // The host finds each element again, so the tabs, the records and the next
  // gesture still address the same parts.
  const kept = await disk('board');
  const rewrite = kept.replace(/ data-marble-id="[^"]*"/g, '').replace('>Renew passport<', '>Renew both passports<').replace('<h1>Lisbon</h1>', '<h1>Lisbon in May</h1>');
  await fs.writeFile(path.join(apps, 'board.mrbl'), rewrite);
  await waitFor(async () => (await disk('board')).includes('data-marble-id="r3t"'), { what: 'the host to put the ids back', timeout: 15000 });
  const after = await disk('board');
  assert.ok(after.includes('>Renew both passports<'), 'the rewrite stands');
  for (const id of ['r1', 'r2', 'r3', 'c1', 'c2', 'c3', 'o1', 's1', 'rt']) assert.ok(after.includes(`data-marble-id="${id}"`), `kept ${id}`);
  await waitFor(async () => ((await page.textContent(sel('r3t'))) || '').includes('Renew both passports'), { what: 'the open tab to follow the rewrite', timeout: 15000 });
  desk.filed.length = 0;
  await page.click(sel('r3b'));
  await page.evaluate(() => window.marbleRecords.do({ do: 'set', record: { collection: 'tasks', id: 'r3' }, field: 'status', value: 'doing' }));
  await waitFor(async () => (await statusOnDisk('board', 'r3')) === 'doing', { what: 'a gesture after the rewrite' });

  assert.deepEqual(errors, [], 'no page errors');
});
