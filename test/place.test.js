// A line drawn through a list, an item dragged to where it belongs, and a press
// that says where it was. In a browser, on a page with no host.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright';

let browser, RT;
before(async () => { RT = await fs.readFile(new URL('../lib/records/marble-records.js', import.meta.url), 'utf8'); browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

const DAY = 'day { on: date; left: number }', NOTE = 'note { text: words; x: number, min 0; y: number, min 0 }', EV = 'event { title: words; start: time; minutes: number, default 60 }', SHOT = 'shot { x: percent; y: percent }';
const PAGE = `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">T</title><style data-marble-id="st">body{margin:0} .wall{position:relative;width:600px;height:300px} .note{position:absolute;width:80px;height:40px;left:calc(var(--marble-x)*1px);top:calc(var(--marble-y)*1px);background:#eee} .col{position:relative;height:1440px;width:200px} .ev{position:absolute;top:calc(var(--marble-start)*1px);height:60px;width:100px;background:#ddd} .court{width:400px;height:200px;background:#efe;position:relative} .court i{position:absolute;left:calc(var(--marble-x)*1%);top:calc(var(--marble-y)*1%)} .bar{width:400px;height:20px;background:#ccc}</style></head><body data-marble-id="b">
<main data-marble-id="m" data-marble-part="app { floor: number; at: duration, max long; long: duration; days: list of day, by on; notes: list of note; events: list of event; shots: list of shot }" data-floor="90" data-long="3:20" data-at="0:10">
<svg data-marble-id="sv" viewBox="0 0 100 100" width="300" height="100"><polyline data-marble-id="pl" data-marble-points="days: count(before) * 10, 100 - left"></polyline><path data-marble-id="pa" data-marble-points="days where left > 20: count(before) * 10, 100 - left, floor"></path></svg>
<ul data-marble-id="ds" data-marble-field="days">${[['d2', '2026-12-02', 30], ['d1', '2026-12-01', 40], ['d3', '2026-12-03', 10]].map(([i, on, l]) => `<li data-marble-id="${i}" data-marble-part="${DAY}" data-on="${on}" data-left="${l}"><input data-marble-id="${i}i" type="number" data-marble-field="left"></li>`).join('')}</ul>
<div class="wall" data-marble-id="w" data-marble-field="notes"><div class="note" data-marble-id="n1" data-marble-part="${NOTE}" data-marble-drag="x=across y=down" data-x="20" data-y="30"><b data-marble-id="n1t" data-marble-field="text">One</b></div></div>
<div class="bar" data-marble-id="bar" data-marble-do="set at=across"></div>
<svg class="court" data-marble-id="ct" data-marble-do="add shots x=across y=down"></svg><div data-marble-id="sh" data-marble-field="shots"><template data-marble-id="tt"><i data-marble-part="${SHOT}"></i></template></div>
<div class="col" data-marble-id="c" data-marble-field="events"><div class="ev" tabindex="0" data-marble-id="e1" data-marble-part="${EV}" data-marble-drag="start=down" data-start="09:00"><b data-marble-id="e1t" data-marble-field="title">Call</b></div></div>
</main></body></html>`;
async function open() {
  const page = await browser.newPage({ viewport: { width: 900, height: 2400 } }); page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message));
  await page.route('http://x.test/', (r) => r.fulfill({ contentType: 'text/html', body: PAGE.replace('</body>', () => `<script data-marble-id="rt">${RT}</script></body>`) })); await page.goto('http://x.test/'); await page.waitForFunction(() => document.querySelector('[data-marble-id="pl"]').getAttribute('points') !== null);
  page.attr = (id, n) => page.getAttribute(`[data-marble-id="${id}"]`, n); page.mid = async (id) => { const b = await page.locator(`[data-marble-id="${id}"]`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2, b]; };
  page.drag = async (id, dx, dy) => { const [x, y] = await page.mid(id); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await page.mouse.move(x + dx, y + dy, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(40); };
  return page;
}

test('a line goes through the items in their order, and follows what they say', async () => {
  const page = await open();
  assert.equal(await page.attr('pl', 'points'), '0,60 10,70 20,90'); assert.equal(await page.attr('pa', 'd'), 'M0 60L10 70L10 90L0 90Z');
  await page.fill('[data-marble-id="d3i"]', '50'); await page.keyboard.press('Tab'); await page.waitForTimeout(40);
  assert.equal(await page.attr('pl', 'points'), '0,60 10,70 20,50');
  assert.deepEqual(await page.evaluate(() => marbleRecords.validate().errors.map((e) => e.msg)), []);
  const copy = await page.evaluate(() => marbleRecords.copy(document.querySelector('[data-marble-id="sv"]')).html);
  assert.match(copy, /data-marble-points/); assert.match(copy, /data-left="50"/); assert.doesNotMatch(copy, / points="/);
  await page.evaluate((h) => marbleRecords.paste(h, { parent: document.body, trust: 'trust' }), copy); await page.waitForTimeout(60);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('polyline')].map((p) => p.getAttribute('points'))), ['0,60 10,70 20,50', '0,60 10,70 20,50']);
  assert.deepEqual(page.errors, []); await page.close();
});
test('an item dragged sets its values: free, along a line, by the arrow keys, and not past its limits', async () => {
  const page = await open();
  await page.drag('n1', 100, 50); assert.deepEqual([await page.attr('n1', 'data-x'), await page.attr('n1', 'data-y'), await page.attr('n1', 'style')], ['120', '80', null]);
  await page.drag('n1', -400, 0); assert.equal(await page.attr('n1', 'data-x'), '0');
  await page.drag('e1', 30, 93); assert.equal(await page.attr('e1', 'data-start'), '10:35');
  await page.focus('[data-marble-id="e1"]'); await page.keyboard.press('ArrowUp'); await page.waitForTimeout(30); assert.equal(await page.attr('e1', 'data-start'), '10:20');
  const [x, y] = await page.mid('n1'); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 60, y + 60, { steps: 3 }); await page.keyboard.press('Escape'); await page.mouse.up(); await page.waitForTimeout(30);
  assert.equal(await page.attr('n1', 'data-x'), '0'); assert.deepEqual(page.errors, []); await page.close();
});
test('a press says where it was: on a court, and on a bar whose end is a value', async () => {
  const page = await open();
  await page.click('[data-marble-id="ct"]', { position: { x: 100, y: 150 } }); await page.waitForTimeout(40);
  assert.deepEqual(await page.evaluate(() => { const i = document.querySelector('[data-marble-id="sh"] > i'); return [i.dataset.x, i.dataset.y]; }), ['25', '75']);
  await page.click('[data-marble-id="bar"]', { position: { x: 200, y: 10 } }); await page.waitForTimeout(40);
  assert.equal(await page.attr('m', 'data-at'), '1:40'); assert.equal(await page.attr('bar', 'aria-pressed'), null);
  assert.deepEqual(page.errors, []); await page.close();
});
