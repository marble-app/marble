// The second language on Marble's own host, in a real browser: one test for
// each thing docs/LANGUAGE.md says a page gets for being written in it.
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { check, records } from '../lib/records/node.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Each run has its own port, so parts of this file can run side by side.
const PORT = Number(process.env.MARBLE_TEST_PORT || 3971);
const URL_ = `http://localhost:${PORT}`;
let dir, host, browser;

async function waitFor(fn, what = 'a condition', timeout = 8000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}
const disk = (name) => fs.readFile(path.join(dir, `${name}.mrbl`), 'utf8');
// The file without its scripts and styles, for checks on what was saved.
const bare = (s) => s.replace(/<(style|script)\b[\s\S]*?<\/\1>/g, '');
const saved = async (name) => bare(await disk(name));
const trip = (src) => records(src).trip.records[0];
const startHost = async () => {
  host = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), MARBLE_APPS: dir, MARBLE_LOG: path.join(dir, '.marble') }, stdio: 'ignore' });
  await waitFor(() => fetch(`${URL_}/docs`).then((r) => r.ok).catch(() => false), 'the host');
};
const stopHost = async () => { host.kill(); await new Promise((r) => host.once('exit', r)); };

const CSS = 'body{font:16px/1.5 system-ui;margin:24px;width:720px}ul{padding:0}li{list-style:none;border:1px solid #ddd;border-radius:8px;padding:8px;margin:8px 0}';
let RT, TRIP;
const wrap = (src, extra = '') => src.replace('</head>', `<style data-marble-id="css">${CSS}</style></head>`).replace('</body>', `${extra}<script data-marble-id="rt">${RT}</script></body>`);

before(async () => {
  RT = await fs.readFile(path.join(ROOT, 'lib/records/marble-records.js'), 'utf8');
  TRIP = await fs.readFile(path.join(ROOT, 'test/fixtures/trip.html'), 'utf8');
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-lang-'));
  await fs.writeFile(path.join(dir, 'blank.mrbl'), '<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title>blank</title></head><body data-marble-id="b"><p data-marble-id="p">Nothing here yet.</p></body></html>');
  await startHost();
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await stopHost().catch(() => {}); await fs.rm(dir, { recursive: true, force: true }); });

let n = 0;
let name;
beforeEach(async () => { name = `trip${n++}`; await fs.writeFile(path.join(dir, `${name}.mrbl`), wrap(TRIP)); });

async function open(doc = name, opts = {}) {
  const ctx = opts.ctx || (await browser.newContext({ viewport: { width: 900, height: 900 } }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(`${URL_}/a/${doc}`);
  await page.waitForFunction(() => window.marble && window.marbleRecords);
  page.el = (id) => page.locator(`[data-marble-id="${id}"]`);
  page.box = (id) => page.el(id).boundingBox();
  page.drag = async (a, b, steps = 8) => { await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps }); await page.mouse.move(...b, { steps }); await page.mouse.up(); await page.waitForTimeout(30); };
  page.sel = () => page.evaluate(() => { const s = window.marbleRecords.selection(); return s && { level: s.level, what: s.what, whole: s.whole, path: s.path, span: s.span, things: s.things.map(({ element, ...t }) => t) }; });
  page.alt = async (x, y) => { await page.keyboard.down('Alt'); await page.mouse.click(x, y); await page.keyboard.up('Alt'); };
  return page;
}
const shut = async (page) => { assert.deepEqual(page.errors, []); await page.context().close(); };

test('1. state: whatever is changed is in the file, on its element, and there after a reload', async () => {
  const page = await open();
  await page.el('e1-c').click();
  await page.el('i-budget').fill('700');
  await page.keyboard.press('Tab');
  await page.el('e2-t').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' by the river');
  await page.keyboard.press('Enter');
  await waitFor(async () => trip(await disk(name)).expenses[1].title === 'Lunch by the river', 'the words in the file');
  const t = trip(await disk(name));
  assert.deepEqual([t.expenses[0].split, t.budget], ['1', '700']);
  await page.reload();
  await page.waitForFunction(() => window.marbleRecords && document.querySelector('[data-marble-id="o-budget"]').textContent === '€700');
  assert.equal(await page.el('o-left').textContent(), '€549.50');
  // What the page works out is drawn, never saved.
  assert.doesNotMatch(await saved(name), /€|data-marble-drawn|contenteditable|data-marble-form=/);
  await shut(page);
});

test('1. state: an act that cannot be done says why, and where somebody is looking is kept but not undone', async () => {
  await fs.writeFile(path.join(dir, 'acts.mrbl'), wrap(`<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title>acts</title></head><body data-marble-id="b">
    <div data-marble-id="d" data-marble-part="bill { amount: number, default 5; paid: yes/no; view: list | chart, look; do pay: paid = yes when amount > 0 and not paid }" data-amount="5" data-view="list">
      <input data-marble-id="n" type="number" data-marble-field="amount"><button data-marble-id="pay" data-marble-do="pay">Pay</button>
      <button data-marble-id="chart" data-marble-do="set view=chart">Chart</button></div></body></html>`));
  const page = await open('acts');
  assert.equal(await page.el('pay').getAttribute('data-marble-cannot'), null);
  await page.el('pay').click();
  await waitFor(async () => /data-paid=""/.test(await saved('acts')), 'the act');
  assert.equal(await page.el('pay').getAttribute('data-marble-cannot'), 'Pay needs Amount over 0 and Paid to be no');
  await page.el('pay').click();
  await page.getByText('Pay needs Amount over 0 and Paid to be no').waitFor();
  assert.doesNotMatch(await saved('acts'), /data-marble-cannot/);
  await page.el('chart').click();
  await waitFor(async () => /data-view="chart"/.test(await saved('acts')), 'the look');
  await page.evaluate(() => window.marble.undo());
  await waitFor(async () => !/data-paid/.test(await saved('acts')), 'the undo');
  assert.match(await saved('acts'), /data-view="chart"/);
  await shut(page);
});

test('2. local first: with no host the page keeps working, and what was done is saved when it is back', async () => {
  const page = await open();
  await stopHost();
  await page.el('e1-c').click();
  await page.el('add').click();
  await page.keyboard.type('Tram');
  await page.keyboard.press('Enter');
  assert.equal(await page.el('o-count').textContent(), '3');
  assert.equal(await page.el('e1-e').textContent(), '€120');
  assert.equal(trip(await disk(name)).expenses.length, 2);
  await startHost();
  await waitFor(async () => trip(await disk(name)).expenses.length === 3, 'the work done offline', 20000);
  assert.deepEqual(trip(await disk(name)).expenses.map((e) => e.title), ['Rooms', 'Lunch', 'Tram']);
  await shut(page);
  // And the file on its own, opened from the disk, runs. (A browser opens a
  // file as a page by its name, so the copy ends in .html.)
  await fs.copyFile(path.join(dir, `${name}.mrbl`), path.join(dir, 'alone.html'));
  const alone = await browser.newPage();
  await alone.goto(`file://${path.join(dir, 'alone.html')}`);
  await alone.waitForFunction(() => window.marbleRecords);
  await alone.locator('[data-marble-id="e1-c"]').click();
  assert.equal(await alone.locator('[data-marble-id="e1-e"]').textContent(), '€60');
  await alone.close();
});

test('3 and 5. versions: one item goes back on its own, says who changed it, and that is one undo', async () => {
  const page = await open();
  await page.el('e1-c').click();
  await waitFor(async () => trip(await disk(name)).expenses[0].split === '1', 'the person\'s change');
  execFileSync(process.execPath, ['scripts/records.js', 'do', `${URL_}/a/${name}`, '{"do":"set","record":{"id":"e1"},"field":"amount","value":80}', '--as', 'claude'], { cwd: ROOT });
  await page.waitForFunction(() => document.querySelector('[data-marble-id="e1-a"]').textContent === '€80');
  await page.el('e2-c').click();
  await waitFor(async () => trip(await disk(name)).expenses[1].split === '2', 'the other item\'s change');
  const v = await page.evaluate(() => window.marble.versions('e1'));
  assert.deepEqual(v.map((x) => x.by), [['agent:claude'], ['person'], []]);
  assert.ok(v[0].now && !v[1].now);
  assert.deepEqual((await page.evaluate(() => window.marble.versions('e2'))).map((x) => x.by), [['person'], []]);
  assert.match(await page.evaluate((sha) => window.marble.versionAt('e1', sha), v[2].sha), /data-amount="120"[^>]*data-split="2"/);
  await page.evaluate((sha) => window.marble.rewind('e1', sha), v[2].sha);
  await waitFor(async () => trip(await disk(name)).expenses[0].amount === '120', 'the item as it was');
  let t = trip(await disk(name));
  assert.deepEqual([t.expenses[0].split, t.expenses[1].split], ['2', '2'], 'the other item keeps its change');
  await page.evaluate(() => window.marble.undo());
  await waitFor(async () => trip(await disk(name)).expenses[0].amount === '80', 'one undo');
  t = trip(await disk(name));
  assert.equal(t.expenses[0].split, '1');
  await shut(page);
});

test('5. a removed item comes back where it was, and a list goes back with everything in it', async () => {
  const page = await open();
  await page.el('e1-x').click();
  await waitFor(async () => trip(await disk(name)).expenses.length === 1, 'the removal');
  await page.evaluate(async () => { const v = await window.marble.versions('e1'); await window.marble.rewind('e1', v.find((x) => !x.gone).sha); });
  await waitFor(async () => trip(await disk(name)).expenses.length === 2, 'the item back');
  assert.deepEqual(trip(await disk(name)).expenses.map((e) => e.title), ['Rooms', 'Lunch']);
  await page.el('add').click();
  await page.keyboard.type('Tram');
  await page.keyboard.press('Enter');
  await waitFor(async () => trip(await disk(name)).expenses.some((e) => e.title === 'Tram'), 'a third');
  await page.evaluate(async () => { const v = await window.marble.versions('expenses'); await window.marble.rewind('expenses', v.at(-1).sha); });
  await waitFor(async () => trip(await disk(name)).expenses.length === 2, 'the list as it was');
  await shut(page);
});

test('5. with one thing selected, alt Z takes that thing back and alt shift Z brings it forward', async () => {
  const page = await open();
  await page.el('e1-c').click();
  await waitFor(async () => trip(await disk(name)).expenses[0].split === '1', 'a change');
  await page.el('e2-c').click();
  await waitFor(async () => trip(await disk(name)).expenses[1].split === '2', 'another');
  await page.evaluate(() => window.marbleRecords.select(document.querySelector('[data-marble-id="e1"]')));
  await page.keyboard.press('Alt+KeyZ');
  await waitFor(async () => trip(await disk(name)).expenses[0].split === '2', 'the item back');
  assert.equal(trip(await disk(name)).expenses[1].split, '2');
  await page.keyboard.press('Alt+Shift+KeyZ');
  await waitFor(async () => trip(await disk(name)).expenses[0].split === '1', 'the item forward');
  await shut(page);
});

test('4. together: two people change one item at once and keep both, and each sees the other', async () => {
  const a = await open();
  const b = await open();
  await Promise.all([a.el('e1-c').click(), b.evaluate(() => window.marbleRecords.do({ do: 'set', record: { id: 'e1' }, field: 'paid-by', value: 'ben' }))]);
  await a.evaluate(() => window.marbleRecords.do({ do: 'add', collection: 'expenses', values: { title: 'From A' } }));
  await b.evaluate(() => window.marbleRecords.do({ do: 'add', collection: 'expenses', values: { title: 'From B' } }));
  await waitFor(async () => { const t = trip(await disk(name)); return t.expenses.length === 4 && t.expenses[0].split === '1' && t.expenses[0]['paid-by'] === 'ben'; }, 'both people\'s work');
  const seen = (p) => p.evaluate(() => Object.values(window.marbleRecords.table())[0].records[0].expenses.map((e) => [e.title, e.split, e['paid-by']].join(' ')));
  const want = trip(await disk(name)).expenses.map((e) => [e.title, e.split, e['paid-by']].join(' '));
  for (const p of [a, b]) await waitFor(async () => { p.last = await seen(p); return p.last.join() === want.join(); }, 'both pages').catch(async (e) => { throw new Error(`${e.message}: ${p === a ? 'A' : 'B'} has ${p.last.join()}, the file ${want.join()}; ${JSON.stringify(await p.evaluate(() => window.marble.status))}`); });
  assert.deepEqual(check(await disk(name)).errors, []);
  await shut(a); await shut(b);
});

test('4. three pages and an agent at once: every copy ends the same, with nothing lost', async () => {
  const pages = await Promise.all([open(), open(), open()]);
  await Promise.all(pages.map((p, who) => p.evaluate(async (w) => {
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const go = window.marbleRecords;
    for (let i = 0; i < 12; i++) {
      if (i % 3 === 0) await go.do({ do: 'add', collection: 'expenses', values: { title: `p${w}-${i}` } });
      else if (i % 3 === 1) await go.do({ do: 'set', record: { id: i % 2 ? 'e1' : 'e2' }, field: 'amount', value: 100 + w * 20 + i });
      else await go.do({ do: 'move', record: { id: 'e1' }, before: null });
      await pause((i * 37 + w * 53) % 90);
    }
  }, who)).concat((async () => { for (let i = 0; i < 4; i++) { const r = await new Promise((done) => { const c = spawn(process.execPath, ['scripts/records.js', 'do', `${URL_}/a/${name}`, JSON.stringify({ do: 'add', collection: 'expenses', values: { title: `agent-${i}` } }), '--as', 'claude'], { cwd: ROOT, stdio: 'ignore' }); c.on('exit', done); }); assert.equal(r, 0); } })()));
  const table = (p) => p.evaluate(() => JSON.stringify(Object.values(window.marbleRecords.table())[0].records[0].expenses.map((e) => [e.title, String(e.amount), e.split])));
  const file = async () => JSON.stringify(trip(await disk(name)).expenses.map((e) => [e.title, String(e.amount), e.split]));
  let last;
  await waitFor(async () => { last = [await file(), ...(await Promise.all(pages.map(table)))]; return JSON.parse(last[0]).length === 18 && new Set(last).size === 1; }, 'every copy to agree', 12000).catch((e) => { throw new Error(`${e.message}\n${last.join('\n')}`); });
  assert.doesNotMatch(await saved(name), /marble-alt/);
  assert.deepEqual(check(await disk(name)).errors, []);
  for (const p of pages) await shut(p);
});

test('4. what a page did while an answer was on its way is still there when the answer corrects it', async () => {
  const page = await open();
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  await page.route('**/ops?**', async (route) => { if (route.request().method() !== 'POST') return route.continue(); await pause(300); const response = await route.fetch(); await pause(700); await route.fulfill({ response }); });
  const v = Number((await fetch(`${URL_}/a/${name}`)).headers.get('x-marble-version'));
  // While this page's move is on its way somebody else moves the same item, so
  // the answer puts the whole list right.
  await page.evaluate(() => { window.marbleRecords.do({ do: 'move', record: { id: 'e1' }, before: null }); });
  await pause(100);
  await fetch(`${URL_}/ops?${new URLSearchParams({ app: name, client: 'ben', base: v })}`, { method: 'POST', body: JSON.stringify([{ type: 'move', id: 'e1', parentId: 'expenses', beforeId: null }]) });
  await pause(500);
  await page.evaluate(() => { window.marbleRecords.do({ do: 'add', collection: 'expenses', values: { title: 'Late' } }); window.marble.apply({ type: 'setText', id: 'e2-t', text: 'Lunch for two' }); window.marble.op({ type: 'setText', id: 'e2-t', text: 'Lunch for two' }); });
  await waitFor(async () => /Late/.test(await saved(name)) && /Lunch for two/.test(await saved(name)), 'both in the file');
  await page.waitForTimeout(1000);
  assert.equal(await page.getByText('Late', { exact: true }).count(), 1);
  assert.equal(await page.el('e2-t').textContent(), 'Lunch for two');
  await shut(page);
});

test('4. an item added while an answer was on its way ends up where the file has it', async () => {
  const page = await open();
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  await page.route('**/ops?**', async (route) => { if (route.request().method() !== 'POST') return route.continue(); await pause(300); const response = await route.fetch(); await pause(300); await route.fulfill({ response }); });
  const v = Number((await fetch(`${URL_}/a/${name}`)).headers.get('x-marble-version'));
  // Both of these are made before this page hears of anybody else.
  await page.evaluate(() => { window.marbleRecords.do({ do: 'move', record: { id: 'e1' }, before: null }); });
  await pause(60);
  await page.evaluate(() => { window.marbleRecords.do({ do: 'add', collection: 'expenses', values: { title: 'Late' } }); });
  await pause(60);
  // Ben moves the same item, so the first answer replaces the whole list, with
  // Ben's own new item already in it.
  const li = (await saved(name)).match(/<li[^>]*data-marble-id="e2"[\s\S]*?<\/li>/)[0].replace(/data-marble-id="/g, 'data-marble-id="ben-').replace(/data-marble-key="[^"]*"/g, '');
  const r = await fetch(`${URL_}/ops?${new URLSearchParams({ app: name, client: 'ben', base: v })}`, { method: 'POST', body: JSON.stringify([{ type: 'move', id: 'e1', parentId: 'expenses', beforeId: 'exp-t' }, { type: 'insert', parentId: 'expenses', beforeId: 'exp-t', html: li }]) });
  assert.ok(r.ok);
  await waitFor(async () => /Late/.test(await saved(name)), 'the item in the file');
  await page.waitForTimeout(700);
  const ids = (s) => [...s.matchAll(/<li[^>]*data-marble-id="([^"]+)"/g)].map((m) => m[1]);
  const file = (await saved(name)).match(/data-marble-id="expenses"[\s\S]*?<template/)[0];
  assert.deepEqual(await page.el('expenses').locator(':scope > li').evaluateAll((els) => els.map((e) => e.getAttribute('data-marble-id'))), ids(file));
  assert.equal(ids(file).length, 4);
  await shut(page);
});

test('6. fitting: what matters least gives way first, a list keeps one shape, and none of it is saved', async () => {
  const T = 'task { title: words; due: date; who: string; note: words }';
  const item = (id, t) => `<li data-marble-id="${id}" data-marble-part="${T}" data-due="2026-05-02" data-who="Ada" data-marble-fit="full compact line" style="display:flex;gap:12px"><b data-marble-id="${id}t" data-marble-field="title" data-marble-hold="firm">${t}</b><output data-marble-id="${id}d" data-marble-field="due"></output><output data-marble-id="${id}w" data-marble-field="who"></output><span data-marble-id="${id}n" data-marble-field="note" data-marble-hold="yield">Ask about the return ticket</span></li>`;
  const sec = (id, hold) => `<section data-marble-id="${id}" data-marble-part="${id} { x: number }" data-x="1" data-marble-hold="${hold}" data-marble-fit="full compact line"><b data-marble-hold="firm" data-marble-id="${id}b">Section</b> <output data-marble-id="${id}o" data-marble-field="x"></output> <button data-marble-id="${id}k" data-marble-do="set x=2">Open the itinerary</button> <span data-marble-id="${id}y" data-marble-hold="yield">and some more words</span></section>`;
  await fs.writeFile(path.join(dir, 'fit.mrbl'), wrap(`<!doctype html><html data-marble-id="h"><head data-marble-id="hd"></head><body data-marble-id="b"><main data-marble-id="m" data-marble-part="plan { tasks: list of task }"><ul data-marble-id="u" data-marble-field="tasks">${item('i1', 'Book the train')}${item('i2', 'Pay the deposit for the rooms')}</ul><div data-marble-id="row" style="display:flex;gap:10px">${sec('first', 'firm')}${sec('last', 'yield')}</div></main></body></html>`));
  const page = await open('fit');
  const order = { full: 0, compact: 1, line: 2 };
  const seen = [];
  for (const w of [720, 520, 480, 400, 300, 200, 720]) {
    await page.evaluate((x) => { document.body.style.width = `${x}px`; }, w);
    await page.waitForTimeout(80);
    const f = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-marble-form]')].map((e) => [e.dataset.marbleId, e.dataset.marbleForm])));
    seen.push(f);
    assert.equal(f.i1, f.i2, `one shape at ${w}`);
    assert.ok(order[f.first] <= order[f.last], `priority at ${w}: ${JSON.stringify(f)}`);
  }
  assert.deepEqual([seen[0].i1, seen[0].last], ['full', 'full']);
  assert.ok(seen.some((f) => f.first === 'full' && f.last !== 'full'), 'the one that yields goes first');
  assert.equal(seen[5].i1, 'line');
  assert.deepEqual(seen.at(-1), seen[0], 'and it all comes back');
  // Nothing is ever left lying over what is beside it.
  for (const w of [720, 480, 380, 327, 280, 230]) {
    await page.evaluate((x) => { document.body.style.width = `${x}px`; }, w);
    await page.waitForTimeout(80);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('li, section')].flatMap((el) => { const r = [...el.children].filter((c) => c.getClientRects().length && getComputedStyle(c).display !== 'inline').map((c) => { const g = document.createRange(); g.selectNodeContents(c); const t = g.getBoundingClientRect(), b = c.getBoundingClientRect(); return getComputedStyle(c).overflowX === 'visible' && t.width ? t : b; }); return r.flatMap((a, i) => r.slice(i + 1).filter((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1).map(() => `${el.dataset.marbleId} ${el.dataset.marbleForm}`)); })), [], `nothing overlaps at ${w}`);
  }
  await page.evaluate(() => window.marbleRecords.fit.hold(document.querySelector('[data-marble-id="last"]'), 'firm'));
  await waitFor(async () => /data-marble-id="last"[^>]*data-marble-hold="firm"/.test(await saved('fit')), 'the new hold in the file');
  assert.doesNotMatch(await saved('fit'), /data-marble-form|marble-keep/);
  await shut(page);
});

const LONG = 'The refrigerant leaves the outdoor coil colder than the air around it, so heat still moves into it at minus twenty five. The compressor then squeezes that vapour until it is hotter than the room, and the indoor coil gives the heat away. ';
const COLUMN = () => wrap(`<!doctype html><html data-marble-id="h"><head data-marble-id="hd"></head><body data-marble-id="b"><main data-marble-id="m" data-marble-part="answer { }">${['p1', 'p2', 'p3'].map((p) => `<p data-marble-id="${p}">${LONG.repeat(2)}</p>`).join('')}<aside data-marble-id="a" data-marble-part="dial { air: number, -40 to 20 }" data-air="-25" style="width:200px;border:1px solid #ccc;padding:10px">Outside <output data-marble-id="ao" data-marble-field="air"></output> °C <input data-marble-id="ai" type="range" data-marble-field="air"></aside></main></body></html>`);
// How wide the lines of a paragraph are, by their height on the page.
const lines = (page, id) => page.evaluate((x) => { const el = document.querySelector(`[data-marble-id="${x}"]`); const r = document.createRange(); r.selectNodeContents(el); const by = new Map(); for (const b of r.getClientRects()) { const k = Math.round(b.top); by.set(k, Math.max(by.get(k) || 0, b.right)); } return [...by].sort((a, b) => a[0] - b[0]).map(([top, right]) => ({ top, right: Math.round(right) })); }, id);

test('7. words make room, line by line, for a part dragged through them, and the drop is saved', async () => {
  await fs.writeFile(path.join(dir, 'column.mrbl'), COLUMN());
  const page = await open('column');
  const a = await page.box('a');
  await page.alt(a.x + a.width - 4, a.y + 4);
  assert.equal((await page.sel()).level, 'part');
  const before = await lines(page, 'p2');
  const p2 = await page.box('p2');
  await page.mouse.move(a.x + a.width - 4, a.y + 4);
  await page.mouse.down();
  await page.mouse.move(600, p2.y + 20, { steps: 4 });
  await page.mouse.move(730, p2.y + 54, { steps: 4 });
  const held = await page.box('a');
  assert.ok(Math.abs(held.x + held.width - 4 - 730) < 2 && Math.abs(held.y + 4 - (p2.y + 54)) < 2, 'it stays under the pointer');
  const during = await lines(page, 'p2');
  assert.ok(during[0].right > before[0].right - 60, 'the line above it runs the full width');
  const beside = during.filter((l) => l.top > held.y && l.top < held.y + held.height - 10);
  assert.ok(beside.length >= 2 && beside.every((l) => l.right < held.x + 4), `the lines beside it stop at it: ${JSON.stringify({ beside, held })}`);
  await page.mouse.up();
  await waitFor(async () => /<aside[^>]*float: right/.test(await saved('column')), 'the drop in the file');
  const src = await saved('column');
  assert.ok(src.indexOf('data-marble-id="a"') < src.indexOf('data-marble-id="p2"'), 'before the words it sits beside');
  assert.doesNotMatch(src, /marble-moving|marble-sel|transform/);
  await page.reload();
  await page.waitForFunction(() => window.marbleRecords);
  assert.ok((await lines(page, 'p2')).some((l) => l.right < before[0].right - 150), 'and there after a reload');
  // It still works where it was put, and one undo takes the move back.
  await page.el('ai').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.el('ao').textContent(), '-24');
  await shut(page);
});

test('7. Esc puts it back, a phone gives it a row of its own, and an item moves within its list', async () => {
  await fs.writeFile(path.join(dir, 'column2.mrbl'), COLUMN());
  const page = await open('column2');
  const start = await disk('column2');
  const a = await page.box('a'), p1 = await page.box('p1');
  await page.alt(a.x + a.width - 4, a.y + 4);
  await page.mouse.move(a.x + a.width - 4, a.y + 4);
  await page.mouse.down();
  await page.mouse.move(700, p1.y + 40, { steps: 5 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.waitForTimeout(120);
  assert.equal(await disk('column2'), start);
  assert.deepEqual(await page.box('a'), a);
  await page.drag([a.x + a.width - 4, a.y + 4], [710, p1.y + 60]);
  await waitFor(async () => (await disk('column2')) !== start, 'the drop');
  await page.evaluate(() => { document.body.style.width = '300px'; dispatchEvent(new Event('resize')); });
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-marble-id="a"]')).float === 'none');
  await page.evaluate(() => { document.body.style.width = ''; dispatchEvent(new Event('resize')); });
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-marble-id="a"]')).float === 'right');
  await page.evaluate(() => window.marble.undo());
  await waitFor(async () => !/float/.test((await saved('column2')).match(/<aside[^>]*>/)[0]), 'one undo');
  assert.equal(trip2((await disk('column2'))), trip2(start));
  await shut(page);

  const list = await open();
  const e1 = await list.box('e1'), e2 = await list.box('e2');
  await list.alt(e1.x + e1.width - 5, e1.y + 5);
  await list.drag([e1.x + e1.width - 5, e1.y + 5], [e1.x + e1.width - 5, e2.y + e2.height - 3]);
  await waitFor(async () => trip(await disk(name)).expenses[0].title === 'Lunch', 'the new order');
  assert.equal((await list.sel()).what, '“Rooms”');
  await shut(list);
});
const trip2 = (s) => bare(s).replace(/>\s+/g, '>').replace(/\s+/g, ' ');

async function clipboardOf(page) {
  return page.evaluate(() => new Promise((done) => { const d = new DataTransfer(); const e = new ClipboardEvent('copy', { clipboardData: d, bubbles: true, cancelable: true }); document.body.dispatchEvent(e); done({ took: e.defaultPrevented, text: d.getData('text/plain') }); }));
}
const pasteInto = (page, text) => page.evaluate((t) => { const d = new DataTransfer(); d.setData('text/plain', t); const at = document.activeElement || document.body; at.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, text);

test('7. a part laid out as a grid or a flex box is moved through the words like any other', async () => {
  const words = 'The train leaves the city along the river and turns north at the salt pans, where storks nest on the pylons. '.repeat(5);
  for (const display of ['grid', 'flex']) {
    await fs.writeFile(path.join(dir, `m-${display}.mrbl`), wrap(`<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title>m</title></head><body data-marble-id="b"><div data-marble-id="flow">
      <div data-marble-id="t" style="display:${display};width:200px;padding:20px;border:1px solid" data-marble-part="tally { seen: number }" data-seen="4"><output data-marble-id="o" data-marble-field="seen"></output></div>
      <p data-marble-id="p1">${words}</p><p data-marble-id="p2">${words}</p></div></body></html>`));
    const page = await open(`m-${display}`);
    const b = await page.box('t');
    await page.alt(b.x + 6, b.y + 6);
    await page.drag([b.x + 8, b.y + 8], [b.x + 480, b.y + 190], 12);
    await waitFor(async () => /float: ?right/.test(await saved(`m-${display}`)), `the ${display} part to be placed`);
    await page.evaluate(() => window.marble.undo());
    await waitFor(async () => !/float/.test(await saved(`m-${display}`)), 'the undo');
    await shut(page);
  }
});

test('8. copy and paste: one item into another page, where it works, and back into a list of its kind', async () => {
  const page = await open();
  const e1 = await page.box('e1');
  await page.alt(e1.x + e1.width - 5, e1.y + 5);
  const c = await clipboardOf(page);
  assert.ok(c.took);
  assert.match(c.text, /^<li data-marble-part="expense \{/);

  // Another document, with no runtime of its own: it arrives working.
  const other = await open(name === 'x' ? 'x' : 'blankish', { ctx: await (async () => { await fs.writeFile(path.join(dir, 'blankish.mrbl'), wrap(await disk('blank'))); return page.context(); })() });
  await pasteInto(other, c.text);
  await waitFor(async () => /data-marble-part="expense/.test(await saved('blankish')), 'the part in the other page');
  const li = other.locator('li[data-marble-part^="expense"]');
  await li.locator('[data-marble-do^="cycle"]').click();
  assert.equal(await li.locator('output').nth(1).textContent(), '€120');
  await waitFor(async () => /data-marble-part="expense[^>]*data-split="1"/.test(await saved('blankish')), 'its new value');
  assert.deepEqual(check(await disk('blankish')).errors, []);
  assert.equal(trip(await disk(name)).expenses[0].split, '2', 'the one it came from is untouched');

  // Back into the list: it is one of them.
  await page.evaluate(() => window.marbleRecords.select(null));
  await pasteInto(page, c.text);
  await waitFor(async () => trip(await disk(name)).expenses.length === 3, 'the item in the list');
  assert.equal(await page.el('o-spent').textContent(), '€270.50');
  await page.evaluate(() => window.marble.undo());
  await waitFor(async () => trip(await disk(name)).expenses.length === 2, 'one undo');
  await shut(page);
});

test('9. selection: a drag holds things, at the level where its ends meet, across fields that take typing', async () => {
  const page = await open();
  const said = await page.evaluate(() => { window.said = []; document.addEventListener('marble:select', (e) => window.said.push(e.detail?.what ?? null)); });
  void said;
  const t1 = await page.box('e1-t'), x1 = await page.box('e1-x'), x2 = await page.box('e2-x'), t2 = await page.box('e2-t');
  const y = (b) => b.y + b.height / 2;
  await page.drag([t1.x + 1, y(t1)], [t1.x + 26, y(t1)]);
  assert.equal((await page.sel()).level, 'text');
  await page.keyboard.press('Escape');
  await page.drag([t1.x - 1, y(t1)], [x1.x + x1.width + 6, y(x1)]);
  let s = await page.sel();
  assert.deepEqual([s.level, s.what, s.path], ['item', '“Rooms”', ['Lisbon in May', 'expenses', 'Rooms']]);
  assert.deepEqual(s.things[0].values, { title: 'Rooms', amount: 120, 'paid-by': 'ada', on: '2026-05-02', split: 2, settled: false, 'settled-on': null, each: 60 });
  await page.keyboard.press('Escape');
  await page.drag([t1.x - 1, y(t1)], [x2.x + x2.width + 6, y(x2)]);
  assert.equal((await page.sel()).what, 'All 2 expenses');
  await page.keyboard.press('Escape');
  await page.drag([t1.x - 1, y(t1)], [t2.x + 18, y(t2)]);
  assert.equal((await page.sel()).what, 'All 2 expenses', 'from one item to another holds both, wherever in them it began and ended');
  assert.ok((await page.sel()).things.every((t) => t.level === 'list' || t.level === 'item'));
  await page.keyboard.press('Escape');
  assert.equal(await page.sel(), null);
  // Wider and back, from the keyboard alone.
  await page.el('e1-t').click();
  const up = [];
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Alt+ArrowUp'); up.push((await page.sel()).level); }
  assert.deepEqual(up, ['field', 'item', 'list', 'part']);
  await page.keyboard.press('Alt+ArrowDown');
  assert.equal((await page.sel()).level, 'list');
  await page.keyboard.press('Escape');
  // A click still edits.
  await page.el('e1-t').click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  assert.equal(await page.el('e1-t').textContent(), 'Rooms!');
  await page.keyboard.press('Enter');
  // Deleting what is selected removes those items, as one step.
  await page.evaluate(() => window.marbleRecords.select([...document.querySelectorAll('li[data-marble-part^="expense"]')]));
  await page.keyboard.press('Delete');
  await waitFor(async () => trip(await disk(name)).expenses.length === 0, 'both gone');
  await page.evaluate(() => window.marble.undo());
  await waitFor(async () => trip(await disk(name)).expenses.length === 2, 'both back');
  assert.deepEqual(trip(await disk(name)).expenses.map((e) => e.title), ['Rooms!', 'Lunch']);
  assert.doesNotMatch(await saved(name), /marble-sel/);
  await shut(page);
});

test('9. an element says what a drag means on it: along a line, in a box, over cells, whole, or not at all', async () => {
  const E = 'event { title: words }';
  const ev = (id, x) => `<div data-marble-id="${id}" data-marble-part="${E}" style="position:absolute;left:${x}px;top:20px;width:60px;height:30px;background:#eef"><span data-marble-id="${id}t" data-marble-field="title">${id}</span></div>`;
  const cell = (r, c) => `<td data-marble-id="c${r}${c}" style="width:60px;height:24px">${r}${c}</td>`;
  await fs.writeFile(path.join(dir, 'modes.mrbl'), wrap(`<!doctype html><html data-marble-id="h"><head data-marble-id="hd"></head><body data-marble-id="b"><main data-marble-id="m" data-marble-part="day { events: list of event; marks: list of event }"><div data-marble-id="line" data-marble-field="events" data-marble-select="along x" style="position:relative;width:600px;height:70px;border:1px solid #ccc">${ev('a', 20)}${ev('b', 200)}${ev('c', 420)}</div><div data-marble-id="canvas" data-marble-field="marks" data-marble-select="box" style="position:relative;width:600px;height:90px">${ev('d', 20)}${ev('e', 300)}</div><table data-marble-id="grid" data-marble-select="cells"><tbody data-marble-id="tb">${[0, 1, 2].map((r) => `<tr data-marble-id="r${r}">${[0, 1, 2].map((c) => cell(r, c)).join('')}</tr>`).join('')}</tbody></table><figure data-marble-id="chart" data-marble-select="whole"><p data-marble-id="cp">A chart of it</p></figure><p data-marble-id="skip" data-marble-select="none">Not this</p></main></body></html>`));
  const page = await open('modes');
  const L = await page.box('line'), C = await page.box('canvas');
  const names = async () => (await page.sel()).things.map((t) => t.name);
  await page.drag([L.x + 150, L.y + 60], [L.x + 450, L.y + 5]);
  assert.deepEqual(await names(), ['b', 'c']);
  const { span } = await page.sel();
  assert.ok(Math.abs(span.from - 0.25) < 0.01 && Math.abs(span.to - 0.75) < 0.01, JSON.stringify(span));
  // A stretch with nothing in it is held too: a free hour is what a calendar is dragged for.
  await page.drag([L.x + 300, L.y + 30], [L.x + 390, L.y + 40]);
  const free = await page.sel();
  assert.deepEqual([free.what, free.level, free.things], ['An empty stretch of events', 'list', []]);
  assert.ok(Math.abs(free.span.from - 0.5) < 0.01 && Math.abs(free.span.to - 0.65) < 0.01, JSON.stringify(free.span));
  assert.equal(await page.locator('.marble-sel-box').count(), 1);
  await page.keyboard.press('Delete');
  assert.equal(await page.locator('[data-marble-id="line"] > div').count(), 3, 'deleting an empty stretch removes nothing');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.marble-sel-box').count(), 0);
  await page.drag([C.x + 200, C.y + 5], [C.x + 500, C.y + 70]);
  assert.deepEqual(await names(), ['e']);
  const a = await page.box('c01'), b = await page.box('c22');
  await page.drag([a.x + 20, a.y + 10], [b.x + 20, b.y + 10]);
  assert.deepEqual((await page.sel()).things.map((t) => t.id), ['c01', 'c02', 'c11', 'c12', 'c21', 'c22']);
  const f = await page.box('cp');
  await page.alt(f.x + 10, f.y + 8);
  assert.equal((await page.sel()).things[0].id, 'chart');
  await page.evaluate(() => window.marbleRecords.select(null));
  assert.doesNotMatch(await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('[data-marble-id="m"]')); getSelection().addRange(r); return new Promise((d) => setTimeout(() => d([...document.querySelectorAll('[class*="marble-sel"]')].map((x) => x.dataset.marbleId).join(' ')), 50)); }), /skip/);
  await shut(page);
});

test('9. whatever can be seen can be held, declared or not: a card, a row of links, a link in a sentence, a bar of a chart', async () => {
  const cardOf = (n, name) => `<div class="card" data-marble-id="k${n}"><h3 data-marble-id="k${n}h">${name}</h3><p data-marble-id="k${n}p">Words about ${name}, with <a href="#more" data-marble-id="k${n}m">a link</a> in them.</p><nav data-marble-id="k${n}n"><a href="#a" data-marble-id="k${n}a">Website</a> <a href="#b" data-marble-id="k${n}b">Photos</a></nav></div>`;
  await fs.writeFile(path.join(dir, 'seen.mrbl'), wrap(`<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><style data-marble-id="st">.card { border: 1px solid #ccc; background: #fff; border-radius: 12px; padding: 14px; margin: 10px 0; width: 420px } nav { display: flex; gap: 10px } nav a, .grab { display: inline-block; padding: 4px 10px; border: 1px solid #ccc } .cells { display: grid; grid-template-columns: 80px 80px } .grab { touch-action: none }</style></head><body data-marble-id="b"><main data-marble-id="m" data-marble-part="answer {}"><h2 data-marble-id="t">Two games</h2><div data-marble-id="wrap"><div data-marble-id="two">${cardOf(1, 'Chess')}${cardOf(2, 'Draughts')}</div></div><div class="cells" data-marble-id="cells"><span data-marble-id="s1">One</span><span data-marble-id="s2">Two</span></div><svg data-marble-id="chart" width="200" height="60" viewBox="0 0 200 60"><rect data-marble-id="bar" x="10" y="10" width="40" height="50"/><rect data-marble-id="bar2" x="70" y="30" width="40" height="30"/></svg><p data-marble-id="end">The end. <button data-marble-id="go" onclick="this.dataset.n = +(this.dataset.n || 0) + 1">Go</button></p><button class="grab" data-marble-id="knob">Knob</button><p data-marble-id="last">Last words</p></main></body></html>`));
  const page = await open('seen');
  const mid = async (id) => { const b = await page.box(id); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const ids = async () => (await page.sel())?.things.map((t) => t.id) ?? null;
  const picks = async (id, times = 1) => { await page.keyboard.press('Escape'); const [x, y] = await mid(id); for (let i = 0; i < times; i++) await page.alt(x, y); return ids(); };
  // Pointing: the thing itself, then what holds it.
  assert.deepEqual(await picks('k1a'), ['k1a']);
  assert.equal((await page.sel()).what, 'The Website link');
  assert.deepEqual(await picks('k1a', 2), ['k1n']);
  assert.equal((await page.sel()).what, '2 links');
  assert.deepEqual(await picks('k1a', 3), ['k1']);
  assert.deepEqual([(await page.sel()).what, (await page.sel()).level], ['“Chess”', 'group']);
  assert.deepEqual(await picks('k1a', 4), ['two'], 'a box that only wraps another is not a step');
  assert.deepEqual(await picks('k1m'), ['k1m'], 'a link in a sentence');
  assert.deepEqual(await picks('k1m', 2), ['k1p']);
  assert.deepEqual(await picks('s2'), ['s2'], 'a cell of a grid, whatever its tag');
  assert.deepEqual(await picks('bar'), ['bar']);
  assert.deepEqual(await picks('bar', 2), ['chart']);
  // On another thing inside what is held, it is that thing.
  await picks('k1a', 3);
  await page.alt(...await mid('k1h'));
  assert.deepEqual(await ids(), ['k1h']);
  // A drag from the words of one card to the words of the next holds both, with everything in them.
  await page.keyboard.press('Escape');
  const p1 = await page.box('k1p'), p2 = await page.box('k2p');
  await page.drag([p1.x + 30, p1.y + 8], [p2.x + 60, p2.y + 8]);
  assert.deepEqual(await ids(), ['two']);
  await page.alt(...await mid('k2b'));
  assert.deepEqual(await ids(), ['k2b'], 'pointing into what a drag took is that one thing');
  // Over everything, nothing is left out.
  await page.keyboard.press('Escape');
  const t = await page.box('t'), last = await page.box('last');
  await page.drag([t.x + 1, t.y + 4], [last.x + last.width - 2, last.y + last.height - 2]);
  assert.equal((await page.sel()).whole, true);
  // A drag may begin on a link or a button, and is then no press of it.
  await page.keyboard.press('Escape');
  await page.drag(await mid('k1a'), await mid('k1b'));
  assert.deepEqual(await ids(), ['k1n']);
  assert.equal(new URL(page.url()).hash, '');
  await page.keyboard.press('Escape');
  await page.drag(await mid('go'), await mid('last'));
  assert.ok(await page.sel());
  assert.equal(await page.el('go').getAttribute('data-n'), null);
  // A press is still a press, and a control that is dragged by the page is the page's.
  await page.keyboard.press('Escape');
  await page.el('go').click();
  assert.equal(await page.el('go').getAttribute('data-n'), '1');
  await page.el('k2b').click();
  assert.equal(new URL(page.url()).hash, '#b');
  await page.drag(await mid('knob'), await mid('last'));
  assert.equal(await page.sel(), null);
  // The mark shows on a card with a ground of its own.
  await picks('k1a', 3);
  assert.match(await page.el('k1').evaluate((e) => getComputedStyle(e).boxShadow), /inset/);
  await page.keyboard.press('Escape');
  assert.doesNotMatch(await saved('seen'), /marble-sel/);
  await shut(page);
});

test('9. a row made only of controls is an item like any other, also when it is the only one', async () => {
  const K = 'session { kind: run | yoga; minutes: number, min 1 }';
  const row = (id, k) => `<li data-marble-id="${id}" data-marble-part="${K}" data-kind="${k}" data-minutes="30" style="padding:14px;display:flex;gap:20px"><select data-marble-id="${id}k" data-marble-field="kind"></select><label data-marble-id="${id}l"><input data-marble-id="${id}m" type="number" data-marble-field="minutes"> min</label><button data-marble-id="${id}x" data-marble-do="remove">Remove</button></li>`;
  await fs.writeFile(path.join(dir, 'rows.mrbl'), wrap(`<!doctype html><html data-marble-id="h"><head data-marble-id="hd"></head><body data-marble-id="b"><main data-marble-id="m" data-marble-part="log { sessions: list of session }"><h1 data-marble-id="t">Log</h1><ul data-marble-id="u" data-marble-field="sessions">${row('r1', 'run')}${row('r2', 'yoga')}</ul></main></body></html>`));
  const page = await open('rows');
  const across = async (a, b) => { const p = await page.box(a), q = await page.box(b); await page.drag([p.x + 3, p.y + 3], [q.x + q.width - 4, q.y + q.height - 4]); return page.sel(); };
  let s = await across('r2', 'r2');
  assert.deepEqual([s.level, s.things.map((t) => t.id)], ['item', ['r2']]);
  assert.deepEqual(s.things[0].values, { kind: 'yoga', minutes: 30 });
  assert.equal(s.what, '“session”', 'an item with no words is called by its kind');
  assert.equal((await across('r1', 'r2')).what, 'All 2 sessions');
  const c = await clipboardOf(page);
  assert.ok(c.took && c.text.includes('data-kind="run"') && c.text.includes('data-kind="yoga"'));
  await page.keyboard.press('Escape');
  await page.el('r1x').click();
  await page.waitForFunction(() => !document.querySelector('[data-marble-id="r1"]'));
  s = await across('r2', 'r2');
  assert.deepEqual([s.level, s.things.map((t) => t.id)], ['item', ['r2']]);
  // A press on a control is still the control's.
  await page.keyboard.press('Escape');
  await page.el('r2m').fill('45');
  await page.keyboard.press('Tab');
  await waitFor(async () => /data-minutes="45"/.test(await saved('rows')), 'the control');
  await shut(page);
});

test('9. a drag from the words of one item to the words of another copies whole items, checkbox and all', async () => {
  const I = 'item { name: words, required; amount: string; got: yes/no }';
  const row = (id, n, a) => `<li data-marble-id="${id}" data-marble-part="${I}" data-amount="${a}" style="padding:8px;display:flex;gap:12px"><input data-marble-id="${id}g" type="checkbox" data-marble-field="got"><span data-marble-id="${id}n" data-marble-field="name" style="flex:1">${n}</span><output data-marble-id="${id}a" data-marble-field="amount"></output></li>`;
  const list = (id, kind, rows) => `<section data-marble-id="${id}" data-marble-part="${kind} { items: list of item }"><ul data-marble-id="${id}u" data-marble-field="items">${rows}</ul></section>`;
  await fs.writeFile(path.join(dir, 'tacos.mrbl'), wrap(`<!doctype html><html data-marble-id="h"><head data-marble-id="hd"></head><body data-marble-id="b">${list('need', 'needs', row('n1', 'Chicken thighs', '1.5 lb') + row('n2', 'Corn tortillas', '12') + row('n3', 'Limes', '2') + row('n4', 'Onion', '1'))}${list('shop', 'shopping', row('s1', 'Milk', '1 gallon') + row('s2', 'Bananas', '6'))}</body></html>`));
  const page = await open('tacos');
  const a = await page.box('n1n'), b = await page.box('n3n');
  await page.drag([a.x + 30, a.y + 8], [b.x + 12, b.y + 8]);
  const s = await page.sel();
  assert.deepEqual([s.what, s.things.map((t) => t.id)], ['3 items of 4', ['n1', 'n2', 'n3']]);
  assert.match(await page.evaluate(() => window.marbleRecords.selection().text), /Chicken thighs[\s\S]*Limes/);
  const c = await clipboardOf(page);
  assert.ok(c.took && ['1.5 lb', '12', '2'].every((x) => c.text.includes(`data-amount="${x}"`)));
  await page.keyboard.press('Escape');
  // Inside one item it is still the letters.
  await page.drag([a.x + 2, a.y + 8], [a.x + 40, a.y + 8]);
  assert.equal((await page.sel()).level, 'text');
  await shut(page);
});

test('10. an answer arrives as working parts, checked, and what is done in it is kept', async () => {
  const page = await open();
  const answer = 'If **Ben** joins you, each pays less.\n\n<aside data-marble-part="split { people: number, 1 to 8; total: money, currency EUR; each: calc(total / people) }" data-people="2" data-total="120" onclick="alert(1)">Between <input type="number" data-marble-field="people"> people, each pays <output data-marble-field="each"></output>.</aside>\n\nChange the number to see.';
  execFileSync(process.execPath, ['scripts/records.js', 'reply', `${URL_}/a/${name}`, 'body', '--as', 'claude'], { cwd: ROOT, input: answer });
  await page.waitForFunction(() => document.querySelector('aside output')?.textContent === '€60');
  await page.locator('aside input').fill('3');
  await page.keyboard.press('Tab');
  await page.waitForFunction(() => document.querySelector('aside output').textContent === '€40');
  await waitFor(async () => /<aside[^>]*data-people="3"/.test(await saved(name)), 'the reader\'s change in the file');
  const src = await saved(name);
  assert.doesNotMatch(src.match(/<aside[^>]*>/)[0], /onclick/);
  assert.deepEqual(check(src).errors, []);
  const id = await page.evaluate(() => document.querySelector('aside').dataset.marbleId);
  assert.deepEqual((await page.evaluate((x) => window.marble.versions(x), id)).map((v) => v.by), [['person'], ['agent:claude']]);
  // The page can take one too, as one undo step.
  const p = await page.evaluate((t) => window.marbleRecords.reply(t, { from: 'claude' }).then((r) => r.ops.length), answer);
  assert.equal(p, 1);
  assert.equal(await page.locator('aside').count(), 2);
  await page.evaluate(() => window.marble.undo());
  assert.equal(await page.locator('aside').count(), 1);
  await shut(page);
});
