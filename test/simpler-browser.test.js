// What a page does with nothing written for it: a part fits the width and the
// height it is given, and the few words that say otherwise are kept.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const LIB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../lib/records');
let browser, RUNTIME;
before(async () => { RUNTIME = await fs.readFile(path.join(LIB, 'marble-records.js'), 'utf8'); browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

const calm = (page) => page.evaluate(() => new Promise((done) => { let last = '', same = 0; const look = () => { const now = document.body.innerHTML; same = now === last ? same + 1 : 0; last = now; if (same > 8) done(); else setTimeout(look, 25); }; look(); }));
async function open(body, { css = '', width = 900 } = {}) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.route('http://page.test/**', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html data-marble="1"><head><meta charset="utf-8"><title>Home</title><style data-marble-id="st">*{box-sizing:border-box}body{margin:0;font:16px/1.4 Arial,sans-serif}${css}</style></head><body data-marble-id="b">${body}<script data-marble-id="rt">${RUNTIME}</script></body></html>` }));
  await page.goto('http://page.test/');
  await calm(page);
  return page;
}
const size = async (page, sel, w, h) => { await page.evaluate(([s, x, y]) => { const e = document.querySelector(s); e.style.width = `${x}px`; if (y) e.style.height = `${y}px`; }, [sel, w, h]); await calm(page); };
const eased = (page, sel) => page.evaluate((s) => document.querySelector(s).getAttribute('data-marble-eased') || '', sel);

const ROW = (hold = '') => `<div id="tile" style="width:600px"><section data-marble-id="s" data-marble-part="plot { bed: words }"${hold}><div id="row" data-marble-id="r" style="display:flex;gap:8px"><button data-marble-id="x" style="flex:none;width:170px">Water everything</button><button data-marble-id="y" style="flex:none;width:170px">Water the pots</button></div><p data-marble-id="p" data-marble-field="bed">North</p></section></div>`;

test('a part fits a narrower place with nothing written, unless it holds its size', async () => {
  const page = await open(ROW());
  assert.equal(await eased(page, '#row'), '');
  await size(page, '#tile', 220);
  assert.match(await eased(page, '#row'), /wrap/);
  await size(page, '#tile', 600);
  assert.equal(await eased(page, '#row'), '');
  const held = await open(ROW(' data-marble-hold="fixed"'));
  await size(held, '#tile', 220);
  assert.equal(await held.locator('[data-marble-eased]').count(), 0);
  assert.deepEqual([...page.errors, ...held.errors], []);
});

test('a row made to scroll, and a bar with a height of its own, stay as they were made', async () => {
  const tabs = Array.from({ length: 6 }, (_, i) => `<button data-marble-id="t${i}" style="flex:none;width:90px">View ${i}</button>`).join('');
  const page = await open(`<section data-marble-id="s" data-marble-part="app { name: words }" style="width:300px"><nav id="tabs" data-marble-id="n" style="display:flex;overflow-x:auto">${tabs}</nav><header id="bar" data-marble-id="h" style="display:flex;height:26px">${tabs.replace(/"t/g, '"u')}</header><p data-marble-id="p" data-marble-field="name">App</p></section>`);
  assert.doesNotMatch(await eased(page, '#tabs'), /wrap/);
  assert.doesNotMatch(await eased(page, '#bar'), /wrap/);
});

test('the items of a list change shape together', async () => {
  const li = (id, words) => `<li data-marble-id="${id}" data-marble-key="${id}" data-marble-part="job { name: words }" style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><b data-marble-id="${id}n" data-marble-field="name">${words}</b><span data-marble-id="${id}s">Now</span></li>`;
  const page = await open(`<section id="s" data-marble-id="s" data-marble-part="board { jobs: list of job }" style="width:500px"><ul data-marble-id="u" data-marble-field="jobs" style="list-style:none;padding:0;margin:0">${li('a', 'Paint')}${li('c', 'Misunderstandings')}${li('d', 'Sand')}</ul></section>`);
  assert.equal(await page.locator('[data-marble-eased]').count(), 0);
  await size(page, '#s', 150);
  const how = await page.evaluate(() => [...document.querySelectorAll('li')].map((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length));
  assert.deepEqual(how, [1, 1, 1]);
});

test('a space at the end of a line being typed is not words past the edge', async () => {
  const page = await open(`<section data-marble-id="s" data-marble-part="note { why: words }" style="width:520px"><div id="g" data-marble-id="g" style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><p data-marble-id="w" data-marble-field="why" data-marble-editable="write" style="margin:0">Every scheduled run says what it did, and where it put the things it made while nobody was looking at it</p><p data-marble-id="x" style="margin:0">Second</p></div></section>`);
  for (let w = 520; w > 380; w -= 7) { await page.evaluate((x) => { document.querySelector('[data-marble-id="s"]').style.width = `${x}px`; }, w); await page.waitForTimeout(40); assert.equal(await eased(page, '#g'), '', `at ${w}`); }
});

test('in a long list a key is looked at where it was pressed, and the rest still fits', async () => {
  const rows = Array.from({ length: 150 }, (_, i) => `<li data-marble-id="i${i}" data-marble-key="i${i}" data-marble-part="item { name: words }" style="display:flex;gap:6px"><span data-marble-id="i${i}n" data-marble-field="name" data-marble-editable="write">Thing ${i}</span><i data-marble-id="i${i}m" style="flex:none">mark</i></li>`).join('');
  const page = await open(`<section id="s" data-marble-id="s" data-marble-part="shop { items: list of item }" style="width:260px"><ul data-marble-id="l" data-marble-field="items" style="padding:0;margin:0">${rows}</ul></section>`);
  await page.evaluate(() => { window.asked = 0; const was = Element.prototype.getBoundingClientRect; Element.prototype.getBoundingClientRect = function () { if (this.closest('li') && !this.closest('[data-marble-id="i3"]')) window.asked += 1; return was.call(this); }; });
  await page.evaluate(() => { document.querySelector('[data-marble-id="i3n"]').firstChild.data = 'Thing three'; });
  await page.waitForTimeout(60);
  const near = await page.evaluate(() => window.asked);
  assert.ok(near < 150, `${near} other rows were measured`);
  await page.evaluate(() => { document.querySelector('[data-marble-id="i3n"]').firstChild.data = 'x'.repeat(60); });
  await calm(page);
  assert.ok(await page.evaluate(() => { const li = document.querySelector('[data-marble-id="i3"]'), r = li.getBoundingClientRect(); return [...li.children].every((c) => c.getBoundingClientRect().right <= r.right + 1.5); }), 'the row that no longer fitted does');
  assert.deepEqual(page.errors, []);
});

const paper = (id, title) => `<li data-marble-id="${id}" data-marble-key="${id}" data-marble-part="paper { title: words }"><b data-marble-id="${id}t" data-marble-field="title">${title}</b></li>`;
const LIBRARY = `<section data-marble-id="lib" data-marble-part="library { view: list | notes, look; find: string, look; papers: list of paper }" data-view="list" data-find="">
  <select data-marble-id="v" data-marble-field="view" aria-label="View"></select>
  <div data-marble-id="shelf" data-marble-when="view = list"><input data-marble-id="f" data-marble-field="find" aria-label="Find"><ul data-marble-id="u" data-marble-field="papers where title contains find">${paper('w', 'Webstrates')}${paper('v1', 'Varv')}${paper('c', 'Codestrates')}</ul>
  <p data-marble-id="none" data-marble-when="count(papers where title contains find) = 0">Nothing has that in its title</p></div>
  <div data-marble-id="notes" data-marble-when="view = notes"><p data-marble-id="np">Notes</p></div></section>`;
test('a search box and two views need no script, and what is hidden is never written down', async () => {
  const page = await open(LIBRARY);
  const shown = () => page.evaluate(() => ['w', 'v1', 'c', 'none', 'notes'].filter((i) => document.querySelector(`[data-marble-id="${i}"]`).getClientRects().length));
  assert.deepEqual(await shown(), ['w', 'v1', 'c']);
  await page.locator('[data-marble-id="f"]').fill('STRATES'); await calm(page);
  assert.deepEqual(await shown(), ['w', 'c']);
  // It answers while it is typed, and never takes the caret or a letter away.
  await page.locator('[data-marble-id="f"]').fill(''); await page.locator('[data-marble-id="f"]').pressSequentially('varv', { delay: 90 }); await calm(page);
  assert.deepEqual([await shown(), await page.locator('[data-marble-id="f"]').inputValue(), await page.evaluate(() => document.activeElement.dataset.marbleId)], [['v1'], 'varv', 'f']);
  await page.locator('[data-marble-id="f"]').fill('zzz'); await calm(page);
  assert.deepEqual(await shown(), ['none']);
  await page.locator('[data-marble-id="f"]').fill(''); await page.locator('[data-marble-id="v"]').selectOption('notes'); await calm(page);
  assert.deepEqual(await shown(), ['notes']);
  assert.doesNotMatch(await page.evaluate(() => window.marbleRecords.copy(document.querySelector('[data-marble-id="lib"]')).html), /data-marble-unseen/);
  assert.deepEqual(page.errors, []);
});

test('words: tight, fill, and round what is laid in them', async () => {
  const words = 'Can you bring the drill on Saturday morning, and the long bits?';
  const page = await open(`<section data-marble-id="s" data-marble-part="talk { said: words }" style="width:300px"><p id="t" data-marble-id="t" data-marble-field="said" data-marble-fit="tight" style="margin:0">${words}</p></section>
  <section data-marble-id="s2" data-marble-part="card { head: words }" style="width:300px;height:120px"><h2 id="f" data-marble-id="f" data-marble-field="head" data-marble-fit="fill" style="margin:0;height:120px">Sale</h2></section>`);
  const w = await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#t')); const line = Math.max(...[...r.getClientRects()].map((q) => q.width)); return { box: document.querySelector('#t').getBoundingClientRect().width, line, size: parseFloat(getComputedStyle(document.querySelector('#f')).fontSize) }; });
  assert.ok(w.box - w.line < 6 && w.box < 299, JSON.stringify(w));
  assert.ok(w.size > 40, JSON.stringify(w));
  assert.deepEqual(page.errors, []);
});

test('a place that is only as tall as the part in it is not a tile, however far its large digits reach', async () => {
  const now = (h) => `<div id="tile" style="width:300px;${h}"><section id="now" data-marble-id="s" data-marble-part="now { temp: number }" data-temp="72" style="display:flex;align-items:center;gap:12px"><output data-marble-id="o" data-marble-field="temp" style="font-size:44px;line-height:.7"></output><h2 data-marble-id="h" style="margin:0;font-size:15px">San Diego</h2></section></div>`;
  const size = (page) => page.evaluate(() => [document.querySelector('#now').getAttribute('data-marble-boxed'), document.querySelector('h2').getBoundingClientRect().height, document.querySelector('#now').getAttribute('style')]);
  const page = await open(now(''));
  const [boxed, tall, style] = await size(page);
  assert.equal(boxed, null);
  assert.ok(await page.evaluate(() => { const e = document.querySelector('#now'); return e.scrollHeight > e.clientHeight + 1; }), 'its digits do reach past it');
  assert.equal(style, 'display:flex;align-items:center;gap:12px', 'and asking left nothing behind');
  assert.ok(tall > 16);
  assert.match((await size(await open(now('height:26px')))).join(), /in/, 'a place with a height of its own still is one');
});

test('told to keep its size while the page is open, a part has it back at once', async () => {
  const page = await open(ROW().replace('style="width:600px"', 'style="width:220px;height:40px"'));
  const now = () => page.evaluate(() => [document.querySelectorAll('[data-marble-eased]').length > 0, document.querySelector('section').hasAttribute('data-marble-boxed'), document.querySelector('section').getAttribute('style')]);
  assert.deepEqual((await now()).slice(0, 2), [true, true]);
  await page.evaluate(() => { document.querySelector('section').setAttribute('data-marble-hold', 'fixed'); window.marbleRecords.refresh(); });
  await calm(page);
  assert.deepEqual(await now(), [false, false, null]);
  await page.evaluate(() => { document.querySelector('section').removeAttribute('data-marble-hold'); window.marbleRecords.refresh(); });
  await calm(page);
  assert.deepEqual((await now()).slice(0, 2), [true, true]);
});
