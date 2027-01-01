// What a page shows and has not saved is said, in a real browser: the item kept
// in a script's own list, the count in a variable, the box with nothing behind
// it. And whose hand an edit was, which the page is the only one to know.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3983;
const U = `http://localhost:${PORT}`;
let dir, host, browser;

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-unsaved-'));
  host = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), MARBLE_APPS: dir }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { if (await fetch(`${U}/docs`).then((r) => r.ok).catch(() => false)) break; await new Promise((r) => setTimeout(r, 50)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); host.kill(); await new Promise((r) => host.once('exit', r)); await fs.rm(dir, { recursive: true, force: true }); });

let n = 0;
async function open(body, script = '') {
  const name = `p${n++}`;
  await fs.writeFile(path.join(dir, `${name}.mrbl`), `<!doctype html><html><head><title>t</title></head><body data-marble-id="b">${body}<script>${script}</script></body></html>`);
  const page = await browser.newPage();
  await page.addInitScript(() => { window.marbleSyncTuning = { unsaved: 200 }; window.said = []; document.addEventListener('marble:unsaved', (e) => window.said.push(...e.detail.items.map((i) => i.words))); });
  await page.goto(`${U}/a/${name}`);
  await page.waitForFunction(() => window.marble);
  page.name = name;
  page.settled = async () => { await page.waitForTimeout(2400); return page.evaluate(() => ({ said: window.said, sync: window.marble.status.sync, message: window.marble.status.message, state: window.marble.status.state })); };
  page.changes = () => page.evaluate(() => window.marble.changes());
  return page;
}

// A list the way it is usually written: an array, and a function that draws it.
const TODO = '<form id="f"><input id="i"><button>Add</button></form><ul id="l"></ul>';
const TODO_JS = "const items = ['bread'], f = document.getElementById('f'); const draw = () => { document.getElementById('l').innerHTML = items.map((t) => '<li>' + t + '</li>').join(''); }; draw(); f.onsubmit = (e) => { e.preventDefault(); items.push(document.getElementById('i').value); document.getElementById('i').value = ''; draw(); };";

test('an item kept in a variable is said not to be saved, where it used to say saved', async () => {
  const page = await open(TODO, TODO_JS);
  await page.fill('#i', '');
  await page.locator('#i').pressSequentially('oat milk');
  await page.keyboard.press('Enter');
  const s = await page.settled();
  assert.deepEqual([s.said, s.sync, s.state, s.message], [['oat milk'], 'unsaved', 'error', 'Not saved: “oat milk”']);
  assert.equal(await page.evaluate(() => window.marble.unsaved.length), 1);
  await page.close();
});

test('a count in a variable, and a box with nothing behind it', async () => {
  const page = await open('<p>Glasses: <b id="n">0</b></p><button id="add">One more</button><label><input type="checkbox"> Took the tablets</label>', "let n = 0; document.getElementById('add').onclick = () => { document.getElementById('n').textContent = ++n; };");
  await page.click('#add');
  assert.deepEqual((await page.settled()).said, ['1']);
  await page.check('input');
  assert.deepEqual((await page.settled()).said, ['1', 'Took the tablets']);
  await page.close();
});

test('the same list, filed, says saved', async () => {
  const page = await open('<form id="f"><input id="i"><button>Add</button></form><ul data-marble-id="l"></ul><label><input type="checkbox" data-marble-id="box"> Done</label>',
    "f.onsubmit = (e) => { e.preventDefault(); const op = { type: 'insert', parentId: 'l', beforeId: null, html: '<li data-marble-id=\"' + marble.newId() + '\">' + i.value + '</li>' }; marble.apply(op); marble.op(op); i.value = ''; }; document.querySelector('[type=checkbox]').onchange = (e) => marble.op({ type: 'setAttr', id: 'box', name: 'checked', value: e.target.checked ? '' : null });");
  await page.locator('#i').pressSequentially('oat milk');
  await page.keyboard.press('Enter');
  await page.check('[type=checkbox]');
  const s = await page.settled();
  assert.deepEqual([s.said, s.sync], [[], 'saved']);
  await page.close();
});

test('an item that moves with choices drawn inside it is not said to be unsaved', async () => {
  const page = await open('<ul data-marble-id="next"><li data-marble-id="m"><b data-marble-id="w">Final</b> <select data-marble-id="s"></select><i data-marble-transient>starts soon</i></li></ul><ul data-marble-id="done"></ul><button id="go">Full time</button>',
    "const s = document.querySelector('select'); for (const t of ['Ashcombe Athletic', 'Brayford Town']) { const o = document.createElement('option'); o.textContent = t; o.setAttribute('data-marble-transient', ''); s.append(o); } go.onclick = () => { const op = { type: 'move', id: 'm', parentId: 'done', beforeId: null }; marble.apply(op); marble.op(op); };");
  await page.click('#go');
  const s = await page.settled();
  assert.deepEqual([s.said, s.sync], [[], 'saved']);
  await page.close();
});

test('what is only for show is left alone: a menu, a search, a drawing, a passing message', async () => {
  const page = await open('<button id="m">More</button><input type="search" id="q"><ul id="hits"></ul><div id="chart" data-marble-transient></div><p id="total">Total 3</p>',
    "const add = (html) => document.body.insertAdjacentHTML('beforeend', html); hits.innerHTML = '<li>drawn at the start</li>'; m.onclick = () => { add('<div style=\"position:absolute;top:80px;left:10px\">Rename Delete</div>'); add('<div role=\"status\">Copied</div>'); chart.textContent = 'a drawing'; m.textContent = 'Less'; }; q.oninput = () => { hits.innerHTML = '<li>result for ' + q.value + '</li>'; };");
  await page.click('#m');
  await page.locator('#q').pressSequentially('rent');
  const s = await page.settled();
  assert.deepEqual([s.said, s.sync], [[], 'saved']);
  await page.close();
});

test('an edit the page made by itself is signed as the page’s, and a person’s as theirs', async () => {
  const page = await open('<p data-marble-id="tick">0</p><button id="go">Go</button><p data-marble-id="mine">a</p>',
    "const put = (id, text) => { const op = { type: 'setText', id, text }; marble.apply(op); marble.op(op); }; addEventListener('marble:ready', () => setTimeout(() => put('tick', '1'), 50)); go.onclick = () => put('mine', 'b');");
  await page.waitForTimeout(700);
  await page.click('#go');
  await page.waitForTimeout(700);
  assert.deepEqual((await page.changes()).map((c) => [c.by, c.what[0]]), [['person', '“a” → “b”'], ['page', '“0” → “1”']]);
  await page.close();
});

test('an agent’s change is taken back from the page, after a reload, and ⌘Z puts it back', async () => {
  const page = await open('<h1 data-marble-id="t">Title</h1><p data-marble-id="p">Words</p>');
  const ops = [{ type: 'setText', id: 't', text: 'A better title' }, { type: 'insert', parentId: 'b', beforeId: null, html: '<p data-marble-id="x">New</p>' }];
  await fetch(`${U}/ops?app=${page.name}&by=agent:claude&client=c&note=${encodeURIComponent('Rewrote the top')}`, { method: 'POST', body: JSON.stringify(ops) });
  await page.waitForFunction(() => document.querySelector('[data-marble-id="x"]'));
  await page.reload();
  await page.waitForFunction(() => window.marble);
  assert.equal(await page.evaluate(() => window.marble.canUndo), false);
  const [c] = await page.changes();
  assert.deepEqual([c.by, c.note], ['agent:claude', 'Rewrote the top']);
  const r = await page.evaluate((change) => window.marble.takeBack(change), c);
  assert.deepEqual([r.changed, r.kept], [true, []]);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('h1, p')].map((e) => e.textContent)), ['Title', 'Words']);
  assert.equal((await page.changes()).find((x) => x.id === c.id).takenBack, true);
  await page.evaluate(() => window.marble.undo());
  assert.equal(await page.textContent('h1'), 'A better title');
  await page.close();
});
