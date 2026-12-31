// A piece taken out of its page, in a real browser: it fits the room it lands in,
// says what it can still be set to, stays in step with what it came from, and asks
// a file again when the question changes. The host here is a few lines, so what is
// tested is what a page does by itself and what it asks a host for.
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

const CSV = ['id,borough,fare', ...Array.from({ length: 400 }, (_, i) => `t${i},${i % 2 ? 'queens' : 'bronx'},${i % 2 ? 20 : 10}`)].join('\n');
async function open(body, { css = '', width = 900 } = {}) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.route('http://page.test/**', (r) => (r.request().url().endsWith('.csv')
    ? r.fulfill({ contentType: 'text/csv', body: CSV })
    : r.fulfill({ contentType: 'text/html', body: `<!doctype html><html data-marble="1"><head><meta charset="utf-8"><title>Home</title><style data-marble-id="st">*{box-sizing:border-box}body{margin:0;font:16px/1.4 Arial,sans-serif}${css}</style></head><body data-marble-id="b">${body}<script data-marble-id="rt">${RUNTIME}</script></body></html>` })));
  await page.goto('http://page.test/');
  await calm(page);
  return page;
}
const calm = (page) => page.evaluate(() => new Promise((done) => { let last = '', same = 0; const look = () => { const now = document.body.innerHTML; same = now === last ? same + 1 : 0; last = now; if (same > 8) done(); else setTimeout(look, 25); }; look(); }));
const wide = async (page, sel, w, h) => { await page.evaluate(([s, x, y]) => { const e = document.querySelector(s); e.style.width = `${x}px`; if (y) e.style.height = `${y}px`; }, [sel, w, h]); await calm(page); };

const person = (id, name) => `<li data-marble-id="${id}" data-marble-key="${id}" data-marble-part="person { name: words }"><b data-marble-id="${id}n" data-marble-field="name">${name}</b></li>`;
const bill = (id, title, amount, by) => `<li class="bill" data-marble-id="${id}" data-marble-key="${id}" data-marble-part="bill { title: words; amount: money; paid-by: ref person }" data-amount="${amount}" data-paid-by="${by}" data-marble-fit="full compact"><span data-marble-id="${id}t" data-marble-field="title">${title}</span> <input data-marble-id="${id}a" type="number" data-marble-field="amount" aria-label="Amount"> <select data-marble-id="${id}p" data-marble-field="paid-by" aria-label="Paid by"></select></li>`;
const HOME = `<section data-marble-id="home" data-marble-part="home { bills: list of bill; people: list of person; spent: calc(sum(bills.amount)) }"><output data-marble-id="spent" data-marble-field="spent"></output>
<ul data-marble-id="bills" data-marble-field="bills">${bill('rent', 'Rent', 1800, 'maya')}${bill('power', 'Power', 90, 'sam')}</ul><ul data-marble-id="people" data-marble-field="people">${person('maya', 'Maya')}${person('sam', 'Sam')}</ul></section>`;
const BILLS = '.bill{display:flex;gap:8px;align-items:center}.bill span{flex:1}.bill input{width:90px;flex:none}.bill select{min-width:0;flex:0 1 80px}';

const copied = (page, id, spot, opts = { link: 'with' }) => page.evaluate(async ([i, s, o]) => {
  const R = window.marbleRecords, by = (x) => document.querySelector(`[data-marble-id="${x}"]`);
  const { html } = R.copy(by(i), o), got = await R.paste(html, { parent: by(s), runtime: false, trust: 'trust' });
  return { html, id: got.id };
}, [id, spot, opts]);

test('a linked copy on the same page follows the original, and the original follows it', async () => {
  const page = await open(`${HOME}<aside data-marble-id="spot" style="width:420px"></aside>`, { css: BILLS });
  const c = await copied(page, 'rent', 'spot');
  assert.match(c.html, /data-marble-link="all with [^"]*#rent"/);
  assert.match(c.html, /data-marble-agreed="[^"]*1800/, 'the copy knows what both sides said when it was made');
  await calm(page);
  const says = () => page.evaluate((id) => { const el = document.querySelector(`[data-marble-id="${id}"]`), r = el.matches('[data-amount]') ? el : el.querySelector('[data-amount]'); return [document.querySelector('[data-marble-id="rent"]').dataset.amount, r.dataset.amount, document.querySelector('[data-marble-id="spent"]').textContent.replace(/\D/g, '')]; }, c.id);
  assert.deepEqual(await says(), ['1800', '1800', '1890']);
  // The very first thing done in the copy is a change, not a clash.
  await page.locator('[data-marble-id="spot"] input').fill('1500'); await page.locator('[data-marble-id="spot"] input').blur(); await calm(page);
  assert.deepEqual(await says(), ['1500', '1500', '1590']);
  await page.locator('[data-marble-id="renta"]').fill('1650'); await page.locator('[data-marble-id="renta"]').blur(); await calm(page);
  assert.deepEqual(await says(), ['1650', '1650', '1740']);
  assert.equal(await page.locator('[data-marble-both]').count(), 0);
  assert.deepEqual(page.errors, []);
});

test('a choice of what stayed behind can still be made in the copy', async () => {
  const page = await open(`${HOME}<aside data-marble-id="spot" style="width:420px"></aside>`, { css: BILLS });
  const c = await copied(page, 'power', 'spot');
  assert.match(c.html, /paid-by: maya 'Maya' \| sam 'Sam', or none|paid-by: maya \| sam, or none/);
  await calm(page);
  const pick = page.locator('[data-marble-id="spot"] select');
  assert.equal(await pick.evaluate((e) => e.selectedOptions[0].textContent.trim()), 'Sam');
  await pick.selectOption({ label: 'Maya' }); await calm(page);
  assert.equal(await page.locator('[data-marble-id="power"]').getAttribute('data-paid-by'), 'maya');
});

test('a choice is never squeezed until it no longer says what was chosen', async () => {
  const page = await open(`${HOME}<aside data-marble-id="spot"></aside>`, { css: BILLS });
  await copied(page, 'rent', 'spot', undefined);
  for (const w of [180, 240, 300, 340, 380, 420, 600]) {
    await wide(page, '[data-marble-id="spot"]', w);
    const r = await page.locator('[data-marble-id="spot"] select').evaluate((s) => { if (!s.getClientRects().length) return null; const c = getComputedStyle(s), x = document.createElement('canvas').getContext('2d'); x.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`; return [x.measureText(s.selectedOptions[0].textContent.trim()).width, s.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight)]; });
    assert.ok(!r || r[0] <= r[1], `at ${w}: ${r}`);
  }
});

test('a piece pasted into a page that was empty fits it at once, and a tile of three has the row', async () => {
  const page = await open(`<section data-marble-id="w" data-marble-part="weather { place: words }"><h2 data-marble-id="wp" data-marble-field="place">Lisbon</h2>
    <div class="tiles" data-marble-id="tiles"><div class="tile" data-marble-id="t1"><span>Precipitation</span> <b>40 millimetres</b></div><div class="tile" data-marble-id="t2">Wind</div><div class="tile" data-marble-id="t3">Sun</div></div></section>
    <aside data-marble-id="spot" style="width:190px"></aside>`, { css: '.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.tile{padding:12px;border:1px solid}' });
  const html = await page.evaluate(() => [window.marbleRecords.copy(document.querySelector('[data-marble-id="w"]')).html, window.marbleRecords.copy(document.querySelector('[data-marble-id="t1"]')).html]);
  for (const h of html) {
    const to = await open('<main data-marble-id="spot" style="width:170px"></main>');
    await to.evaluate((x) => window.marbleRecords.paste(x, { parent: document.querySelector('[data-marble-id="spot"]'), runtime: false, trust: 'trust' }), h);
    await calm(to);
    const past = await to.evaluate(() => { const b = document.querySelector('[data-marble-id="spot"]').getBoundingClientRect(); return [...document.querySelectorAll('[data-marble-id="spot"] *')].filter((e) => e.localName !== 'style' && e.getClientRects().length && e.getBoundingClientRect().right > b.right + 1).map((e) => e.className || e.localName); });
    assert.deepEqual(past, []);
  }
});

test('a list in a tile shows the rows there is room for, says how many more, and gives them back', async () => {
  const items = Array.from({ length: 12 }, (_, i) => `<li data-marble-id="i${i}" data-marble-part="item { name: words }"><span data-marble-id="i${i}n" data-marble-field="name">Thing ${i + 1}</span></li>`).join('');
  const page = await open(`<div id="tile" style="width:300px;height:700px"><section data-marble-id="s" data-marble-fit="each box" data-marble-part="shop { items: list of item; n: calc(count(items)) }"><h2 data-marble-id="h" data-marble-hold="firm">Shopping</h2><ul data-marble-id="l" data-marble-field="items">${items}</ul></section></div>`);
  const seen = () => page.evaluate(() => { const t = document.querySelector('#tile').getBoundingClientRect(), li = [...document.querySelectorAll('#tile li[data-marble-part]')].filter((e) => e.getClientRects().length); return { shown: li.length, past: li.filter((e) => e.getBoundingClientRect().bottom > t.bottom + 1).length, more: document.querySelector('.marble-more')?.textContent || '', title: !!document.querySelector('h2').getClientRects().length }; });
  assert.equal((await seen()).shown, 12);
  await wide(page, '#tile', 300, 200);
  const small = await seen();
  assert.ok(small.shown < 12 && small.shown > 0 && small.past === 0 && small.title, JSON.stringify(small));
  assert.match(small.more, new RegExp(String(12 - small.shown)));
  await wide(page, '#tile', 300, 700);
  assert.deepEqual(await seen(), { shown: 12, past: 0, more: '', title: true });
  // What the page did to fit is never written down as a change.
  assert.equal(await page.evaluate(() => window.marbleRecords.model().list.length > 0 && !/left-out|boxed/.test(window.marbleRecords.copy(document.querySelector('[data-marble-id="s"]')).html)), true);
});

test('rows kept in a file are asked for again when the question changes, and money stays money', async () => {
  const page = await open(`<section data-marble-id="s" data-marble-part="trips { borough: queens | bronx; rides: list of ride, from 'rides.csv' where borough = parent.borough, keep 3; mean: calc(avg(rides.fare)) }" data-borough="queens"><select data-marble-id="p" data-marble-field="borough" aria-label="Borough"></select><output data-marble-id="o" data-marble-field="mean"></output>
    <ul data-marble-id="l" data-marble-field="rides"><template><li data-marble-part="ride { fare: money, currency USD; borough: words }"><output data-marble-field="fare"></output></li></template></ul></section>`);
  const said = () => page.evaluate(() => [document.querySelector('[data-marble-id="o"]').textContent.trim(), document.querySelectorAll('[data-marble-id="l"] > li').length]);
  await page.waitForFunction(() => /20/.test(document.querySelector('[data-marble-id="o"]').textContent), null, { timeout: 5000 });
  const a = await said(); assert.match(a[0], /^\$20/); assert.equal(a[1], 3);
  await page.locator('select').selectOption('bronx');
  await page.waitForFunction(() => /10/.test(document.querySelector('[data-marble-id="o"]').textContent), null, { timeout: 5000 });
  const b = await said(); assert.match(b[0], /^\$10/); assert.equal(b[1], 3);
  assert.deepEqual(page.errors, []);
});
