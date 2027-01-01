// Three promises for an element nobody said anything about: it fits the room
// it is in, it is the same thing when it is taken somewhere else, and it can be
// held at every level a reader sees. In a real browser, with no host: none of
// this needs one.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const LIB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../lib/records');
let browser, EASE, RUNTIME, TOOLS;
before(async () => {
  [EASE, RUNTIME, TOOLS] = await Promise.all(['marble-ease.js', 'marble-records.js', 'marble-parts.js'].map((f) => fs.readFile(path.join(LIB, f), 'utf8')));
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); });

async function open(body, { css = '', scripts = [], width = 900 } = {}) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('http://page.test/', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font:16px/1.4 Arial,sans-serif}${css}</style><body>${body}${scripts.map((s) => `<script>${s}</script>`).join('')}` }));
  await page.goto('http://page.test/');
  page.errors = errors;
  return page;
}
const settled = (page) => page.evaluate(() => new Promise((done) => { let last = '', same = 0; const look = () => { const now = document.body.innerHTML; same = now === last ? same + 1 : 0; last = now; if (same > 4) done(); else requestAnimationFrame(look); }; look(); }));
const wide = async (page, sel, px) => { await page.evaluate(([s, w]) => { document.querySelector(s).style.width = `${w}px`; }, [sel, px]); await settled(page); };

const CROPS = `<table><tr><th></th><th>Tomatoes</th><th>Sweetcorn</th><th>Courgettes</th></tr>
<tr><td>Sow indoors</td><td>Late winter</td><td>Mid spring</td><td>Mid spring</td></tr>
<tr><td>Water</td><td>Every day in fruit</td><td>Twice a week</td><td>Every other day</td></tr></table>`;

test('each: what does not fit is eased by its own width, and put back when there is room', async () => {
  const page = await open(`<main id="m" data-marble-fit="each" style="width:800px">
    <div id="cards" style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px"><p>Greenhouse</p><p>Strawberries</p><p>Blackcurrants</p><p>Allotment</p></div>
    <div id="row" style="display:flex;gap:8px"><button style="flex:none;width:170px">Water everything</button><button style="flex:none;width:170px">Water the pots</button></div>
    ${CROPS}
    <div id="plot"><svg id="drawing" viewBox="0 0 700 200" style="width:100%"><text x="20" y="40" font-size="13">North fence, shade after three</text></svg></div>
    <div id="fixed" style="width:600px">A bed twelve feet long</div></main>`, { scripts: [EASE] });
  await settled(page);
  assert.equal(await page.locator('[data-marble-eased]').count(), 0, 'nothing is touched where everything fits');
  const at = async (px) => { await wide(page, '#m', px); return page.evaluate(() => {
    const m = document.querySelector('#m').getBoundingClientRect(), said = (s) => document.querySelector(s)?.getAttribute('data-marble-eased') ?? '';
    const smallest = Math.min(...[...document.querySelectorAll('svg text')].map((t) => 13 * t.getScreenCTM().a));
    return { cards: said('#cards'), columns: getComputedStyle(document.querySelector('#cards')).gridTemplateColumns.split(' ').length, row: said('#row'), table: said('table'), smallest,
      past: [...document.querySelectorAll('#m > *')].filter((e) => e.getBoundingClientRect().right > m.right + 1).length,
      beside: [...document.querySelectorAll('td[data-marble-column]')].slice(0, 3).map((c) => c.getAttribute('data-marble-column')) };
  }); };
  const narrow = await at(230);
  assert.equal(narrow.past, 0, 'nothing runs past the column');
  assert.ok(narrow.columns < 4 && /cols/.test(narrow.cards));
  assert.match(narrow.row, /wrap/);
  assert.match(narrow.table, /stack/);
  assert.deepEqual(narrow.beside, ['Tomatoes', 'Sweetcorn', 'Courgettes'], 'each value has its column beside it');
  assert.ok(narrow.smallest >= 7.5, `a drawing's words can be read (${narrow.smallest})`);
  // The window never changed: it is the column that did.
  assert.equal(await page.evaluate(() => innerWidth), 900);
  await wide(page, '#m', 800);
  assert.equal(await page.locator('[data-marble-eased], [data-marble-column]').count(), 0, 'with room again there is no trace');
  assert.equal(await page.evaluate(() => document.querySelector('#cards').getAttribute('style')), 'display:grid;grid-template-columns:repeat(4,1fr);gap:8px', 'the author\'s own style is as it was written');
  assert.deepEqual(page.errors, []);
});

test('each: a page that asks for nothing is left alone, and what changes later is eased too', async () => {
  const page = await open(`<main id="m" style="width:200px">${CROPS}</main><section id="s" data-marble-fit="each" style="width:200px"><p>Beds</p></section>`, { scripts: [EASE] });
  await settled(page);
  assert.equal(await page.locator('[data-marble-eased]').count(), 0);
  await page.evaluate((t) => { document.querySelector('#s').insertAdjacentHTML('beforeend', t); }, CROPS);
  await settled(page);
  assert.match(await page.locator('#s table').getAttribute('data-marble-eased'), /stack/);
  assert.equal(await page.locator('#m [data-marble-eased]').count(), 0);
});

const take = (page, sel) => page.evaluate((s) => window.marbleParts.copy(document.querySelector(s)).html, sel);
async function alone(html, width = 500) {
  const page = await open(`<div id="room" style="width:${width}px">${html}</div>`, { css: 'body{font:14px/1.6 Georgia,serif;color:#444}' });
  return page;
}

test('a copy leaves its place behind and keeps its look', async () => {
  const page = await open(`<div class="page"><div class="beds"><a class="bed" href="#a">Long bed</a><p class="soil">Clay, dug in autumn</p></div><p><input type="range" class="depth" min="0" max="30" value="12"></p>
    <figure class="plan"><img alt="" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='30'/%3E"><figcaption>The plan</figcaption></figure></div>`, {
    css: `:root{--ink:#123456;--ui:Verdana,sans-serif}.page{color:var(--ink);font-size:15px}.page>.beds{margin-right:33%}
      .beds>a:first-child{font-weight:700}.beds .soil{font:13px/1.4 var(--ui);font-variant-numeric:tabular-nums}.plan{float:right;width:40%;margin:0 0 0 24px}
      .depth{width:140px;accent-color:#207040}.beds{display:grid;grid-template-columns:1fr 1fr}@media (max-width:640px){.beds>*{grid-column:1/-1}}`,
    scripts: [TOOLS] });
  // Out of a third of the page kept empty, and out of the window it asked about.
  const beds = await alone(await take(page, '.beds'), 360);
  const got = await beds.evaluate(() => { const r = document.querySelector('#room'), b = r.firstElementChild, a = b.querySelector('a'), p = b.querySelector('p'), cs = getComputedStyle; return { full: Math.abs(b.getBoundingClientRect().width - r.clientWidth) < 1, weight: cs(a).fontWeight, size: cs(p).fontSize, family: cs(p).fontFamily, nums: cs(p).fontVariantNumeric, colour: cs(p).color, under: p.getBoundingClientRect().top >= a.getBoundingClientRect().bottom - 1, window: innerWidth }; });
  assert.deepEqual(got, { full: true, weight: '700', size: '13px', family: 'Verdana, sans-serif', nums: 'tabular-nums', colour: 'rgb(18, 52, 86)', under: true, window: 900 });
  // The same piece where there is room: its two columns.
  const roomy = await alone(await take(page, '.beds'), 800);
  assert.equal(await roomy.evaluate(() => { const b = document.querySelector('#room').firstElementChild; return b.querySelector('p').getBoundingClientRect().top < b.querySelector('a').getBoundingClientRect().bottom; }), true);
  // Something set to one side stands on its own.
  const plan = await alone(await take(page, '.plan'));
  assert.deepEqual(await plan.evaluate(() => { const c = getComputedStyle(document.querySelector('#room').firstElementChild); return [c.float, c.marginLeft]; }), ['none', '0px']);
  // A field cannot hold a style, so something holds it, and it is still itself.
  const depth = await alone(await take(page, '.depth'));
  assert.deepEqual(await depth.evaluate(() => { const i = document.querySelector('#room input'); return [i.type, i.value, i.offsetWidth]; }), ['range', '12', 140]);
});

test('a copy is the size its words were, however the page around them said it', async () => {
  const size = (page) => page.evaluate(() => { const e = document.querySelector('#room [data-w]') || document.querySelector('#room').firstElementChild, c = getComputedStyle(e); return [c.fontSize, c.fontWeight, c.color]; });
  const from = async (css, body) => { const page = await open(body, { css, scripts: [TOOLS] }); const was = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('[data-w]')); return [c.fontSize, c.fontWeight, c.color]; }); const got = await size(await alone(await take(page, '[data-w]'))); assert.deepEqual(page.errors, []); return { was, got }; };
  const LIST = '<ul class="beds"><li data-w class="bed">Long bed <b>twelve feet</b></li></ul>';
  for (const [what, css, body = LIST] of [
    ['a reset on what holds it', 'body{font:400 13px/1.5 Arial;font-variant-numeric:tabular-nums;color:#123456}ul,li,p{margin:0;font-size:inherit;font-weight:inherit;color:inherit}'],
    ['a shorthand reset', 'body{font:500 13px/1.5 Arial;color:#123456}ul{font:inherit}'],
    ['a reset on itself that outranks what is written for it', 'body{font:500 13px/1.5 Arial;color:#123456}.beds .bed{font:inherit;color:inherit}'],
    ['a share of the size around it', 'body{font-size:20px;color:#123456}.beds{font-size:.8em}'],
    ['a share in a shorthand', 'body{font-size:20px;color:#123456}.beds{font:600 80%/1.4 Arial}'],
    ['a share in a token', ':root{--small:.8em}body{font-size:20px;color:#123456}.beds{font-size:var(--small)}'],
    ['the stronger rule, not the later one', '.beds.beds{font-size:13px;color:#123456}ul{font-size:19px;color:#ff0000}'],
    ['one marked important', '.beds{font-size:13px !important;color:#123456}.beds.beds{font-size:19px}'],
    ['a button', 'body{font:500 13px/1.5 Arial;color:#123456}button{font:inherit;color:inherit}', '<p><button data-w>Water the pots</button></p>'],
  ]) { const { was, got } = await from(css, body); assert.deepEqual(got, was, what); }
  // Line height said as a number is a number: a headline in it has taller lines.
  for (const [say, tall] of [['1.5', '39px'], ['150%', '19.5px']]) {
    const lines = await open('<ul class="beds"><li data-w>Long bed <h3>Twelve feet</h3></li></ul>', { css: `:root{--ui:Arial}body{font:13px/${say} var(--ui);font-variant-numeric:tabular-nums}h3{margin:0;font-size:26px}ul{line-height:inherit}`, scripts: [TOOLS] });
    const got = await alone(await take(lines, '[data-w]'));
    assert.equal(await got.evaluate(() => getComputedStyle(document.querySelector('#room h3')).lineHeight), tall, say);
  }
  // A colour kept in a token is still the token, so the copy goes with the page it lands on.
  const page = await open(LIST, { css: ':root{--ink:#123456}body{color:var(--ink)}ul{color:inherit}.beds .bed{color:inherit}', scripts: [TOOLS] });
  assert.match(await take(page, '[data-w]'), /:scope[^{]* \{ color: var\(--ink, #123456\) \}/);
});

const HARVEST = `<main id="m" data-marble-part="harvest {}"><p id="say">A dry summer, and the beans did best of all.</p>
  <h2 id="h">What came in</h2>
  <div id="bars" style="display:grid;grid-template-columns:max-content 1fr max-content;gap:6px">
    <span id="n1">Beans</span><i style="background:#8a8;height:12px;display:block"></i><b>14 kg</b>
    <span id="n2">Leeks</span><i style="background:#8a8;height:12px;display:block"></i><b>9 kg</b>
    <span id="n3">Chard</span><i style="background:#8a8;height:12px;display:block"></i><b>6 kg</b></div>
  <h2 id="h2">What next</h2><p>Move the leeks.</p>${CROPS}<p id="acts"><button>Water everything</button> <button id="pots">Water the pots</button> <button id="rest">Rest today</button> <button>Ask a neighbour</button></p></main>`;
const sel = (page) => page.evaluate(() => { const s = window.marbleRecords.selection(); return s && { name: s.name, what: s.what, level: s.level, words: s.over.map((e) => e.textContent.trim().split(/\s+/).slice(0, 2).join(' ')) }; });
const point = async (page, css) => { const b = await page.locator(css).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };

test('every level a reader sees can be held, whether or not an element is around it', async () => {
  const page = await open(HARVEST, { scripts: [RUNTIME] });
  const up = () => page.keyboard.press('Alt+ArrowUp');
  await page.keyboard.down('Alt'); await page.mouse.click(...await point(page, '#n2')); await page.keyboard.up('Alt');
  assert.equal((await sel(page)).name, 'Leeks');
  await up();
  assert.deepEqual(await sel(page), { name: 'Leeks', what: 'The row “Leeks”', level: 'group', words: ['Leeks', '', '9 kg'] }, 'a name, its bar and its amount');
  await up();
  assert.deepEqual((await sel(page)).words, ['Beans14 kg'], 'all the rows');
  await up();
  assert.deepEqual([(await sel(page)).what, (await sel(page)).words.length], ['“What came in” and what is under it', 2]);
  await up();
  assert.equal((await sel(page)).level, 'part');
  await page.keyboard.press('Alt+ArrowDown');
  assert.equal((await sel(page)).what, '“What came in” and what is under it', 'and back');
  // A cell is its row and its column.
  await page.keyboard.press('Escape');
  await page.keyboard.down('Alt'); await page.mouse.click(...await point(page, 'td:nth-child(3)')); await page.keyboard.up('Alt');
  assert.equal((await sel(page)).name, 'Sow indoors, Sweetcorn');
  await up();
  assert.equal((await sel(page)).name, 'Sow indoors');
  assert.deepEqual(page.errors, []);
});

test('a drag from one thing to another keeps both ends', async () => {
  const page = await open(HARVEST, { scripts: [RUNTIME] });
  const drag = async (a, b, steps = 6) => { await page.keyboard.press('Escape'); await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move(...b, { steps }); await page.mouse.up(); await page.waitForTimeout(60); return (await sel(page))?.words; };
  // From one row of a flat grid to the next but one: whole rows.
  assert.deepEqual((await drag(await point(page, '#n1'), await point(page, '#n2'))), ['Beans', '', '14 kg', 'Leeks', '', '9 kg']);
  // Pressed in the empty end of a short line, that line is where it began.
  const h = await page.locator('#h2').boundingBox();
  assert.deepEqual(await drag([h.x + h.width / 2, h.y + h.height / 2], await point(page, 'td:nth-child(1)')).then((w) => w[0]), 'What next');
  // Off a button, however quick the hand.
  assert.deepEqual(await drag(await point(page, '#acts button'), await point(page, '#rest'), 2), ['Water everything', 'Water the', 'Rest today']);
});

test('a piece of a grid keeps the tracks it was lined up with, and only the type it really had', async () => {
  const page = await open(`<div class="week"><section class="day"><b>Mon</b><i style="grid-row:2 / 4">Dig</i><i style="grid-row:5">Sow</i></section><section class="day"><b>Tue</b><i style="grid-row:3">Weed</i></section></div>
    <div class="yield"><div class="line"><span>Beans</span><i>14</i><b>kg</b></div><div class="line"><span>Runner beans</span><i>9</i><b>kg</b></div></div>
    <ol class="jobs"><li><p>Mulch the long bed</p><button>Done</button></li></ol>`, {
    css: `.week{display:grid;grid-template-columns:repeat(2,1fr);grid-template-rows:24px repeat(4,40px)}.day{display:grid;grid-row:1 / -1;grid-template-rows:subgrid}
      .yield{display:grid;grid-template-columns:max-content 1fr max-content;gap:12px}.line{display:grid;grid-column:1 / -1;grid-template-columns:subgrid}
      .jobs li::before{content:"1";font-size:9px;font-weight:700;color:#999}.jobs{text-align:right}`,
    scripts: [TOOLS] });
  const day = await alone(await take(page, '.day'), 160);
  assert.deepEqual(await day.evaluate(() => [...document.querySelectorAll('#room i')].map((e) => e.offsetHeight)), [80, 40], 'an hour is as tall as it was');
  const line = await alone(await take(page, '.line'), 400);
  assert.equal(await line.evaluate(() => new Set([...document.querySelectorAll('#room .line > *')].map((e) => Math.round(e.getBoundingClientRect().top))).size), 1, 'still one row');
  // The number before a step is small and grey. The step is not.
  const job = await alone(await take(page, '.jobs p'));
  assert.deepEqual(await job.evaluate(() => { const c = getComputedStyle(document.querySelector('#room').firstElementChild); return [c.fontSize, c.fontWeight]; }), ['16px', '400']);
  const done = await alone(await take(page, '.jobs button'));
  assert.equal(await done.evaluate(() => getComputedStyle(document.querySelector('#room button')).textAlign), 'center');
});
