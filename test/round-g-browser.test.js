// Said once, where it takes a browser to tell: what each row draws and adds, an
// item picked up and put down, a clock that goes by itself, and two people who
// act at the same moment.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { startHost } from './helpers/host.js';
import { person, close, el, saved } from './helpers/tabs.js';

let host, RT, n = 0;
before(async () => { RT = await fs.readFile(fileURLToPath(new URL('../lib/records/marble-records.js', import.meta.url)), 'utf8'); host = await startHost(); });
after(async () => { await close(); await host.end(); });
const make = async (body, css = '') => { const name = `g${n++}`; await host.make(name, `<!doctype html>\n<html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">${name}</title><style data-marble-id="css">body{font:15px/1.5 system-ui;margin:10px}ul,ol{margin:0;padding:0;list-style:none}${css}</style></head><body data-marble-id="b">${body}<script data-marble-id="rt">${RT}</script></body></html>`); return name; };
const body = async (name) => { const s = await host.read(name); return s.slice(s.indexOf('<body'), s.indexOf('<script data-marble-id="rt"')); };
const tag = async (name, id) => (await body(name)).match(new RegExp(`<[^>]*data-marble-id="${id}"[^>]*>`))?.[0] ?? '';
const text = (page, id) => page.evaluate((i) => document.querySelector(`[data-marble-id="${i}"]`).innerText.replace(/\s+/g, ' ').trim(), id);
const drawn = (page) => page.evaluate(() => new Promise((r) => setTimeout(r, 120)));

const WEEK = `<main data-marble-id="m" data-marble-part="plan { first: date; events: list of event }" data-first="2027-01-04">
<div data-marble-id="g" class="g" data-marble-field="each day in first to first + 6"><template><div class="d"><b data-marble-field="day as 'Fri 2'"></b><ol data-marble-drag data-marble-field="events where day = parent.day"><template><li data-marble-field="title"></li></template></ol><button data-marble-do="add events day=day title=New">+</button></div></template></div>
<div class="b"><ul data-marble-id="todo" data-marble-drag data-marble-field="events where state = todo"><template><li data-marble-part="event"><b data-marble-field="title"></b></li></template>
<li data-marble-id="a" data-marble-part="event { title: words; day: date; state: todo | done; at: datetime, stamped when state = done }" data-day="2027-01-05"><b data-marble-id="at" data-marble-field="title">Paint</b></li><li data-marble-id="c" data-marble-part="event" data-day="2027-01-04"><b data-marble-id="ct" data-marble-field="title">Sand</b></li></ul>
<section><h3 data-marble-id="dh">Done</h3><ul data-marble-id="done" data-marble-drag data-marble-field="events where state = done"></ul></section></div>
<p data-marble-id="k" data-marble-field="each state in events"><template><span><i data-marble-field="state"></i> <output data-marble-field="count(events)"></output>, </span></template></p></main>`;
const CSS = '.g{display:grid;grid-template-columns:repeat(7,90px)}.d{min-height:70px}.b{display:flex;gap:20px}.b ul{width:200px;min-height:60px}';
async function carry(page, from, to, hold = false) {
  const a = await from.boundingBox(), c = await to.boundingBox();
  await page.mouse.move(a.x + 6, a.y + 6); await page.mouse.down(); await page.mouse.move(a.x + 20, a.y + 16, { steps: 3 }); await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 6 });
  if (!hold) { await page.mouse.up(); await drawn(page); }
}

test('one of each: days counted out, a kind with nothing in it, and adding in a day', async () => {
  const name = await make(WEEK, CSS), ada = await person(host, 'Ada'), page = await ada.tab(name);
  await page.waitForFunction(() => document.querySelectorAll('.d').length === 7);
  assert.equal(await text(page, 'k'), 'Todo 2, Done 0,');
  await page.locator('.d').nth(3).locator('button').click(); await saved(page);
  assert.match(await body(name), /data-day="2027-01-07"/);
  assert.match(await text(page, 'g'), /Thu 7 New/);
  assert.ok(!/class="d"/.test((await body(name)).replace(/<template[\s\S]*?<\/template>/g, '')), 'what is drawn is not in the file');
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('an item put down in a place is what the place asks for', async () => {
  const name = await make(WEEK, CSS), ada = await person(host, 'Ada'), page = await ada.tab(name);
  await page.waitForFunction(() => document.querySelectorAll('.d').length === 7);
  await carry(page, page.locator(el('a')), page.locator(el('dh')), true);
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('body > [data-marble-transient]')].filter((e) => getComputedStyle(e).position === 'fixed' && e.style.display === 'block').length) >= 1, true, 'the place is marked');
  await page.keyboard.press('Escape'); await page.mouse.up(); await drawn(page);
  assert.ok(!/data-state="done"/.test(await body(name)), 'Esc leaves it where it was');
  await carry(page, page.locator(el('a')), page.locator(el('dh'))); await saved(page);
  assert.match(await tag(name, 'a'), /data-state="done"/); assert.match(await tag(name, 'a'), /data-at="\d{4}-/);
  assert.match(await body(name), /data-marble-id="done"[^>]*>\s*<li [^>]*data-marble-id="a"/);
  await carry(page, page.locator('.d').nth(0).locator('li'), page.locator('.d').nth(5)); await saved(page);
  assert.match(await tag(name, 'c'), /data-day="2027-01-09"/);
  assert.ok(!/style=|translate/.test((await body(name))), 'nothing of the carrying is kept');
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('by key, and with a finger', async () => {
  const name = await make(WEEK.replace('data-marble-id="a" data-marble-part', 'tabindex="0" data-marble-id="a" data-marble-drag data-marble-part'), CSS), ada = await person(host, 'Ada', { touch: true }), page = await ada.tab(name);
  await page.waitForFunction(() => document.querySelectorAll('.d').length === 7);
  await page.locator(el('a')).focus(); await page.keyboard.press('ArrowDown'); await drawn(page); await saved(page);
  assert.match((await body(name)).replace(/\s+/g, ' '), /data-marble-id="c"[\s\S]*data-marble-id="a"/);
  const a = await page.locator(el('c')).boundingBox(), c = await page.locator(el('done')).boundingBox(), cdp = await ada.ctx.newCDPSession(page), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', a.x + 30, a.y + 8); await page.waitForTimeout(450); await touch('touchMove', c.x + 40, c.y + 20); await touch('touchMove', c.x + 50, c.y + 30); await touch('touchEnd'); await drawn(page); await saved(page);
  assert.match(await tag(name, 'c'), /data-state="done"/);
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('a clock goes by itself, moves its slider, and is the same for both', async () => {
  const name = await make(`<div data-marble-id="p" data-marble-part="song { on: yes/no; at: duration, runs while on, max 90 }" data-at="0:10"><button data-marble-id="go" data-marble-do="toggle on">Play</button><output data-marble-id="o" data-marble-field="at"></output><input data-marble-id="r" type="range" data-marble-field="at"></div>`);
  const ada = await person(host, 'Ada'), ben = await person(host, 'Ben'), A = await ada.tab(name), B = await ben.tab(name);
  await A.locator(el('go')).click(); await saved(A);
  await B.waitForFunction(() => document.querySelector('[data-marble-id="o"]').textContent >= '0:12');
  assert.ok(Math.abs((await A.evaluate(() => +document.querySelector('[data-marble-id="r"]').value)) - (await B.evaluate(() => +document.querySelector('[data-marble-id="r"]').value))) <= 1);
  const was = await body(name); await A.waitForTimeout(1200); assert.equal(await body(name), was, 'and writes nothing as it goes');
  await B.locator(el('go')).click(); await saved(B);
  assert.match(await body(name), /data-at="0:1[2-9]"/); assert.ok(!/at-since/.test((await body(name)).replace(/"song[^"]*"/, '')));
  await ada.close(); await ben.close();
});

test('a change that comes after the lock has shut is not made, and says why', async () => {
  const name = await make(`<main data-marble-id="o" data-marble-part="order { lines: list of line; placed: yes/no; lock: placed 'This order has been placed'; do place: placed = yes when count(lines) > 0 }"><ul data-marble-id="ls" data-marble-field="lines"><li data-marble-id="l1" data-marble-part="line { name: words; qty: number }" data-qty="2"><b data-marble-id="l1n" data-marble-field="name">Mug</b> <output data-marble-field="qty"></output><button data-marble-id="more" data-marble-do="set qty=(qty + 1)">more</button></li><template><li data-marble-part="line"><b data-marble-field="name"></b></li></template></ul><button data-marble-id="place" data-marble-do="place">Place</button><button data-marble-id="add" data-marble-do="add lines name=Bowl">Add</button></main>`);
  const ada = await person(host, 'Ada'), ben = await person(host, 'Ben'), A = await ada.tab(name), B = await ben.tab(name);
  for (const p of [ada, ben]) await p.ctx.setOffline(true);
  await A.locator(el('place')).click(); await B.locator(el('more')).click(); await B.locator(el('add')).click();
  await ada.ctx.setOffline(false); await saved(A); await ben.ctx.setOffline(false); await saved(B);
  await B.waitForFunction(() => document.querySelector('[data-marble-id="o"]').hasAttribute('data-placed'));
  const now = await body(name);
  assert.match(await tag(name, 'l1'), /data-qty="2"/); assert.equal(await B.evaluate(() => document.querySelectorAll('[data-marble-id="ls"] > li').length), 1);
  assert.match(now, /This order has been placed/);
  assert.equal(await text(B, 'l1'), await text(A, 'l1'));
  await ada.close(); await ben.close();
});
