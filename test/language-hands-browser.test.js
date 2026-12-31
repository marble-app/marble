// The small things a hand does on a page written in the language, in a real
// browser on Marble's own host: pausing, changing one's mind, half-typed
// numbers, radio buttons, Enter, letters chosen with a drag, the keyboard.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { copy } from '../lib/records/node.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.MARBLE_TEST_PORT || 3961);
let dir, host, browser, RT;
async function until(fn, what, timeout = 8000) {
  const end = Date.now() + timeout;
  for (;;) { if (await fn()) return; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 40)); }
}
before(async () => {
  RT = await fs.readFile(path.join(ROOT, 'lib/records/marble-records.js'), 'utf8');
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-hands-'));
  host = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), MARBLE_APPS: dir, MARBLE_LOG: path.join(dir, '.marble') }, stdio: 'ignore' });
  await until(() => fetch(`http://localhost:${PORT}/docs`).then((r) => r.ok).catch(() => false), 'the host');
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); host.kill(); await new Promise((r) => host.once('exit', r)); await fs.rm(dir, { recursive: true, force: true }); });

let n = 0;
async function open(body) {
  const name = `d${n++}`, file = path.join(dir, `${name}.mrbl`);
  await fs.writeFile(file, `<!doctype html>\n<html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">${name}</title><style data-marble-id="css">body{font:16px/1.5 system-ui;margin:24px;width:720px}ul{padding:0}li{list-style:none;padding:8px;margin:8px 0;border:1px solid #ddd}pre{white-space:pre-wrap;border:1px solid #ddd}</style></head><body data-marble-id="b">\n${body}\n<script data-marble-id="rt">${RT}</script></body></html>`);
  const page = await (await browser.newContext({ viewport: { width: 900, height: 900 } })).newPage();
  page.setDefaultTimeout(6000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(`http://localhost:${PORT}/a/${name}`);
  await page.waitForFunction(() => window.marble && window.marbleRecords);
  page.el = (id) => page.locator(`[data-marble-id="${id}"]`);
  page.file = async () => { const s = await fs.readFile(file, 'utf8'); return s.slice(s.indexOf('<body'), s.indexOf('<script data-marble-id="rt"')); };
  page.holds = (re, what) => until(async () => re.test(await page.file()), what || String(re));
  page.shut = async () => { assert.deepEqual(page.errors, []); await page.context().close(); };
  return page;
}
const caretAtEnd = (page, id) => page.el(id).evaluate((el) => { el.focus(); const s = getSelection(); s.selectAllChildren(el); s.collapseToEnd(); });

test('typing: a pause files, going back to the first words files too, and Esc puts them back', async () => {
  const page = await open(`<div data-marble-id="p" data-marble-part="note { title: words; body: rich }"><h2 data-marble-id="ti" data-marble-field="title">One</h2><div data-marble-id="bo" data-marble-field="body">Hello <b data-marble-id="bb">you</b></div></div>`);
  await caretAtEnd(page, 'ti');
  await page.keyboard.type(' two');
  await page.holds(/>One two</);
  for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
  await page.holds(/>One</, 'the first words again');
  await page.keyboard.type('!');
  await page.holds(/>One!</);
  await page.keyboard.press('Escape');
  await page.holds(/>One</, 'Esc in the file');
  await caretAtEnd(page, 'bo');
  await page.keyboard.type(' there');
  await page.holds(/you there|you<\/b> there/);
  await page.keyboard.press('Escape');
  await page.holds(/>Hello <b[^>]*>you<\/b><\/div>/, 'the marks as well as the words');
  assert.equal(await page.el('bo').locator('b').count(), 1);
  await page.shut();
});

test('typing: words not yet filed are not lost when the page is left', async () => {
  const page = await open(`<div data-marble-id="p" data-marble-part="note { title: words }"><h2 data-marble-id="ti" data-marble-field="title">One</h2></div>`);
  await caretAtEnd(page, 'ti');
  await page.keyboard.type(' last');
  await page.goto('about:blank');
  await page.holds(/>One last</, 'the last words typed');
  await page.context().close();
});

test('typing: Enter in rich words and in code is a new line, and stays one', async () => {
  const page = await open(`<div data-marble-id="p" data-marble-part="note { title: words; body: rich; src: code }"><h2 data-marble-id="ti" data-marble-field="title">T</h2><div data-marble-id="bo" data-marble-field="body">one</div><pre data-marble-id="co" data-marble-field="src">a</pre></div>`);
  await caretAtEnd(page, 'bo');
  await page.keyboard.press('Enter');
  await page.keyboard.type('two');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('three');
  await page.el('bo').blur();
  await page.holds(/>one<br[^>]*>two<br[^>]*><br[^>]*>three/);
  await caretAtEnd(page, 'co');
  await page.keyboard.press('Enter');
  await page.keyboard.type('b');
  await page.keyboard.press('Enter');
  await page.keyboard.type('c');
  await page.el('co').blur();
  await page.holds(/>a\nb\nc\n?<\/pre>/);
  await page.shut();
});

test('controls: a number half typed is left alone while something else changes, and then filed', async () => {
  const page = await open(`<div data-marble-id="p" data-marble-part="bill { amount: number, 0 to 900; on: date; paid: yes/no }" data-amount="5" data-on="2026-01-02"><input type="number" data-marble-id="am" data-marble-field="amount"><button data-marble-id="bt" data-marble-do="toggle paid">Paid</button></div>`);
  await page.el('am').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('12');
  await page.evaluate(() => window.marbleRecords.do({ do: 'toggle', record: { id: 'p' }, field: 'paid' }));
  await page.holds(/data-paid/);
  assert.equal(await page.el('am').inputValue(), '12');
  await page.keyboard.type('3');
  await page.keyboard.press('Tab');
  await page.holds(/data-amount="123"/);
  // The range is the page's to draw; taking the part out and back leaves none of it in the file.
  assert.equal(await page.el('am').getAttribute('max'), '900');
  await page.evaluate(() => window.marble.undo());
  await page.holds(/data-amount="5"/);
  assert.equal(await page.el('am').inputValue(), '5');
  assert.ok(!/max=/.test(await page.file()));
  await page.shut();
});

test('controls: radio buttons set the value they stand for, and a list of several sets them all', async () => {
  const page = await open(`<section data-marble-id="s" data-marble-part="trip { people: list of person; bills: list of bill }"><ul data-marble-id="pl" data-marble-field="people">${['ada', 'ben', 'cy'].map((k) => `<li data-marble-id="${k}" data-marble-key="${k}" data-marble-part="person { name: words }"><span data-marble-id="${k}n" data-marble-field="name">${k}</span></li>`).join('')}</ul>
    <ul data-marble-id="bl" data-marble-field="bills"><li data-marble-id="x" data-marble-part="bill { kind: food | rent | fun; with: refs person }" data-kind="food"><label data-marble-id="l1"><input type="radio" value="food" data-marble-id="r1" data-marble-field="kind">food</label><label data-marble-id="l2"><input type="radio" value="rent" data-marble-id="r2" data-marble-field="kind">rent</label><select multiple data-marble-id="se" data-marble-field="with"></select></li></ul></section>`);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[type=radio]')].map((r) => [r.value, r.checked])), [['food', true], ['rent', false]]);
  await page.el('r2').check();
  await page.holds(/data-kind="rent"/);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[type=radio]')].map((r) => [r.value, r.checked])), [['food', false], ['rent', true]]);
  await page.el('se').selectOption(['ada', 'cy']);
  await page.holds(/data-with="ada cy"/);
  await page.evaluate(() => window.marble.undo());
  await page.holds(/data-kind="rent"[^>]*>/);
  assert.deepEqual(await page.el('se').evaluate((s) => [...s.selectedOptions].map((o) => o.value)), []);
  await page.shut();
});

test('selection: letters chosen with a drag are held, and can be typed over or deleted', async () => {
  const page = await open(`<div data-marble-id="p" data-marble-part="note { title: words }"><p data-marble-id="ti" data-marble-field="title">alpha beta gamma</p></div>`);
  const spot = (i) => page.el('ti').evaluate((el, i) => { const r = document.createRange(); r.setStart(el.firstChild, i); r.collapse(true); const b = r.getBoundingClientRect(); return [b.left, b.top + b.height / 2]; }, i);
  const drag = async (i, j) => { const a = await spot(i), b = await spot(j); await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move((a[0] + b[0]) / 2, a[1], { steps: 6 }); await page.mouse.move(...b, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(40); };
  await drag(6, 10);
  assert.equal(await page.evaluate(() => window.marbleRecords.selection()?.text), 'beta');
  await page.keyboard.type('BETA');
  await page.holds(/>alpha BETA gamma</);
  assert.equal(await page.evaluate(() => window.marbleRecords.selection()), null);
  await page.waitForTimeout(550);
  await drag(5, 10);
  await page.keyboard.press('Delete');
  await page.holds(/>alpha gamma</);
  await page.shut();
});

test('keyboard: a button that moves its part keeps the focus, so it can be pressed again', async () => {
  const li = (id) => `<li data-marble-id="${id}" data-marble-part="item { name: words }"><span data-marble-id="${id}n" data-marble-field="name">${id}</span><button data-marble-id="${id}u" data-marble-do="up">Up</button></li>`;
  const page = await open(`<section data-marble-id="s" data-marble-part="box { items: list of item }"><ul data-marble-id="l" data-marble-field="items">${li('a')}${li('c')}${li('d')}</ul></section>`);
  await page.el('du').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.holds(/data-marble-id="d"[\s\S]*data-marble-id="a"[\s\S]*data-marble-id="c"/);
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-marble-id')), 'du');
  await page.shut();
});

test('paste: several items, and a table row, join the page’s one list of their kind', async () => {
  const R = 'row { name: words }';
  const tr = (id) => `<tr data-marble-id="${id}" data-marble-part="${R}"><td data-marble-id="${id}d" data-marble-field="name">${id}</td></tr>`;
  const body = (rows) => `<p data-marble-id="q">Rows</p><div data-marble-id="p" data-marble-part="sheet { rows: list of row }"><table data-marble-id="tt"><tbody data-marble-id="tb" data-marble-field="rows">${rows}</tbody></table></div>`;
  const html = copy(`<!doctype html><html data-marble-id="h"><head data-marble-id="hd"></head><body data-marble-id="b">${body(tr('m'))}</body></html>`, 'm').html;
  const page = await open(body(tr('a')));
  await page.evaluate((t) => { const d = new DataTransfer(); d.setData('text/plain', t); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, html);
  await page.holds(/<tbody[^>]*>\s*<tr[\s\S]*<tr[^>]*>[\s\S]*>m<[\s\S]*<\/tbody>/);
  await page.shut();
});

test('a drawing: a shape added to a list in one is drawn, and comes back with undo', async () => {
  const D = 'dot { x: number }';
  const page = await open(`<figure data-marble-id="p" data-marble-part="plot { dots: list of dot }"><svg data-marble-id="s" width="90" height="20" viewBox="0 0 90 20"><g data-marble-field="dots" data-marble-id="l"><g data-marble-part="${D}" data-marble-id="d1" data-x="1"><circle data-marble-id="c1" cx="9" cy="9" r="6"></circle></g></g></svg><button data-marble-id="ab" data-marble-do="add dots x=3">Add</button></figure>`);
  await page.el('ab').click();
  await page.holds(/data-x="3"/);
  const drawn = () => page.evaluate(() => [...document.querySelectorAll('svg circle')].map((c) => c.getBoundingClientRect().width > 5));
  assert.deepEqual(await drawn(), [true, true]);
  await page.evaluate(() => window.marbleRecords.do({ do: 'remove', record: { id: 'd1' } }));
  await until(async () => !/data-x="1"/.test(await page.file()), 'the dot gone');
  await page.evaluate(() => window.marble.undo());
  await page.holds(/data-x="1"/);
  assert.deepEqual(await drawn(), [true, true]);
  await page.shut();
});

test('a float the author wrote is left as it was written', async () => {
  const page = await open(`<div data-marble-id="w" style="width:300px"><img data-marble-id="im" alt="" style="float:left;width:220px;height:20px"><p data-marble-id="pp">Words beside it.</p></div><div data-marble-id="p" data-marble-part="note { title: words }"><b data-marble-id="ti" data-marble-field="title">x</b></div>`);
  assert.equal(await page.el('im').evaluate((e) => getComputedStyle(e).float), 'left');
  await page.shut();
});

test('a paste written to get past the check does nothing when it lands, and nothing when the file is opened again', async () => {
  const page = await open(`<div data-marble-id="p" data-marble-part="note { title: words }"><b data-marble-id="ti" data-marble-field="title">x</b></div>`);
  let hit = 0;
  page.on('dialog', (d) => { hit++; d.dismiss(); });
  const bad = ['<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)></style></mglyph></form></math></form>', '<svg></p><style><a id="</style><img src=1 onerror=alert(1)>"></a></style></svg>', '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></p></noscript>', '<svg><script type="application/json"><img src=x onerror=alert(1)></script></svg>', '<math><annotation-xml encoding="text/html"><style><img src=x onerror=alert(1)></style></annotation-xml></math>'];
  for (const b of bad) await page.evaluate(async (h) => { await window.marbleRecords.paste(h, { parent: document.body }); }, `<div data-marble-part="note { a: number }">ok${b}</div>`);
  await page.waitForTimeout(300);
  await page.reload();
  await page.waitForFunction(() => window.marbleRecords);
  await page.waitForTimeout(300);
  assert.equal(hit, 0);
  assert.ok(!/onerror/.test(await page.file()));
  await page.context().close();
});

test('something removed by one person and changed by another stays, with who removed it, until somebody decides', async () => {
  const li = (id) => `<li data-marble-id="${id}" data-marble-part="item { name: words; done: yes/no }"><span data-marble-id="${id}n" data-marble-field="name">${id}</span></li>`;
  const page = await open(`<section data-marble-id="s" data-marble-part="box { items: list of item }"><ul data-marble-id="l" data-marble-field="items">${li('a')}${li('c')}</ul></section>`);
  const other = await (await browser.newContext()).newPage();
  await other.goto(page.url());
  await other.waitForFunction(() => window.marble && window.marbleRecords);
  await other.context().setOffline(true);
  await other.evaluate(() => window.marbleRecords.do({ do: 'toggle', record: { id: 'c' }, field: 'done' }));
  await page.evaluate(() => window.marbleRecords.do({ do: 'remove', record: { id: 'c' } }));
  await until(async () => !/data-marble-id="c"/.test(await page.file()), 'the item gone');
  await other.context().setOffline(false);
  for (const p of [page, other]) {
    await p.waitForFunction(() => {
      const c = document.querySelector('[data-marble-id="c"]');
      return c?.hasAttribute('data-done') && JSON.parse(c.getAttribute('data-marble-both') || '[]').some((e) => e.of === 'gone');
    }, null, { timeout: 15000 });
  }
  // Removing it now, having seen the change, is an ordinary removal.
  await page.evaluate(() => window.marbleRecords.do({ do: 'remove', record: { id: 'c' } }));
  await until(() => other.evaluate(() => !document.querySelector('[data-marble-id="c"]')), 'the item gone there too');
  await other.context().close();
  await page.shut();
});
