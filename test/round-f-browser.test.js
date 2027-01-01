// The fourth round of unseen apps, where it takes a browser to tell: things laid
// out to a hair are left alone, days are dragged, and a picture is in its view.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.MARBLE_TEST_PORT || 3963);
let dir, host, browser, RT;
async function until(fn, what, timeout = 8000) {
  const end = Date.now() + timeout;
  for (;;) { if (await fn()) return; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 40)); }
}
before(async () => {
  RT = await fs.readFile(path.join(ROOT, 'lib/records/marble-records.js'), 'utf8');
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-round-f-'));
  host = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), MARBLE_APPS: dir, MARBLE_LOG: path.join(dir, '.marble') }, stdio: 'ignore' });
  await until(() => fetch(`http://localhost:${PORT}/docs`).then((r) => r.ok).catch(() => false), 'the host');
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); host.kill(); await new Promise((r) => host.once('exit', r)); await fs.rm(dir, { recursive: true, force: true }); });

let n = 0;
async function open(body, css = '', width = 1000) {
  const name = `d${n++}`, file = path.join(dir, `${name}.mrbl`);
  await fs.writeFile(file, `<!doctype html>\n<html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">${name}</title><style data-marble-id="css">body{font:15px/1.5 system-ui;margin:0}ul{margin:0;padding:0;list-style:none}${css}</style></head><body data-marble-id="b">\n${body}\n<script data-marble-id="rt">${RT}</script></body></html>`);
  const page = await (await browser.newContext({ viewport: { width, height: 800 } })).newPage();
  page.setDefaultTimeout(6000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(`http://localhost:${PORT}/a/${name}`);
  await page.waitForFunction(() => window.marble && window.marbleRecords);
  page.el = (id) => page.locator(`[data-marble-id="${id}"]`);
  page.file = async () => { const s = await fs.readFile(file, 'utf8'); return s.slice(s.indexOf('<body'), s.indexOf('<script data-marble-id="rt"')); };
  page.eased = () => page.evaluate(() => [...document.querySelectorAll('[data-marble-eased]')].map((e) => `${e.getAttribute('data-marble-id')}: ${e.getAttribute('data-marble-eased')}`));
  page.holds = (re, what) => until(async () => re.test(await page.file()), what || String(re));
  page.shut = async () => { assert.deepEqual(page.errors, []); await page.context().close(); };
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page;
}
const BAR = 'bar { name: words; start: date, opens to closes; row: number }';
const plan = (bars, more = '') => `<main data-marble-id="m" data-marble-part="plan { opens: date; closes: date; bars: list of bar }" data-opens="2027-01-01" data-closes="2027-01-31"><section data-marble-id="side">Notes on the plan, and who is on it, with room to be read in</section><ul data-marble-id="l" class="lane" data-marble-field="bars">${bars}</ul>${more}</main>`;
const CSS = 'main{display:grid;grid-template-columns:260px minmax(0,1fr)}.lane{position:relative;height:200px;overflow:hidden;width:600px}.lane li{position:absolute;height:24px;box-sizing:border-box;padding:0 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}';

test('a bar that cuts its words, and one that runs past the edge of its timeline, change nothing around them', async () => {
  const page = await open(plan(`<li data-marble-id="a" data-marble-part="${BAR}" style="left:10px;top:0;width:30px"><b data-marble-id="an" data-marble-field="name">A long name for a short stay</b></li><li data-marble-id="c" data-marble-part="${BAR}" style="left:560px;top:30px;width:200px"><b data-marble-id="cn" data-marble-field="name">Runs on</b></li>`), CSS);
  assert.deepEqual(await page.eased(), []);
  await page.shut();
});

test('what is held to its size is not a reason to lay out what it is in again', async () => {
  const page = await open(`<main data-marble-id="m" data-marble-part="p { a: number }"><div data-marble-id="g" style="display:grid;grid-template-columns:300px 300px"><div data-marble-id="x" data-marble-hold="fixed" style="width:60px"><span data-marble-id="s" style="display:block;white-space:nowrap">Wider than the box it is in</span></div><div data-marble-id="y">Other</div></div></main>`);
  assert.deepEqual(await page.eased(), []);
  await page.shut();
});

test('a day is dragged along its range, and again after words were chosen', async () => {
  const page = await open(plan(`<li data-marble-id="a" data-marble-part="${BAR}" data-start="2027-01-01" data-marble-drag="start=across" style="left:0;top:0;width:90px"><b data-marble-id="an" data-marble-field="name">Design</b></li>`), CSS);
  const drag = async (dx) => { const b = await page.el('a').boundingBox(); await page.mouse.move(b.x + 80, b.y + 12); await page.mouse.down(); await page.mouse.move(b.x + 80 + dx / 2, b.y + 12, { steps: 3 }); await page.mouse.move(b.x + 80 + dx, b.y + 12, { steps: 3 }); await page.mouse.up(); await page.waitForTimeout(30); };
  await drag(100); // 600 px is 30 days, so 20 px a day
  await page.holds(/data-marble-id=\"a\"[^>]*data-start=\"2027-01-06\"/);
  await page.evaluate(() => getSelection().selectAllChildren(document.querySelector('[data-marble-id="an"]')));
  await drag(40);
  await page.holds(/data-marble-id=\"a\"[^>]*data-start=\"2027-01-08\"/);
  await page.shut();
});

test('a row of a view is dragged along what the view is in, not what its item is in', async () => {
  const S = 'clip { at: number, 0 to 100 }';
  const page = await open(`<main data-marble-id="m" data-marble-part="film { clips: list of clip }"><ul data-marble-id="l" data-marble-field="clips" style="width:50px"><li data-marble-id="c" data-marble-part="${S}" data-at="10"></li></ul><div data-marble-id="v" data-marble-field="clips where at > 0" style="position:relative;width:500px;height:40px"><template data-marble-id="vt"><i class="k" data-marble-drag="at=across">clip</i></template></div></main>`, '.k{position:absolute;width:40px;height:20px;left:50px}');
  const b = await page.locator('.k').boundingBox();
  await page.mouse.move(b.x + 10, b.y + 10); await page.mouse.down(); await page.mouse.move(b.x + 110, b.y + 10, { steps: 5 }); await page.mouse.up();
  await page.holds(/data-marble-id=\"c\"[^>]*data-at=\"30\"/);
  await page.shut();
});

test('a view shows the picture of its item', async () => {
  const P = 'home { photo: image; name: words }', src = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  const page = await open(`<main data-marble-id="m" data-marble-part="list { open: ref home, look; homes: list of home }" data-open="a"><ul data-marble-id="l" data-marble-field="homes"><li data-marble-id="a" data-marble-key="a" data-marble-part="${P}"><img data-marble-id="ai" alt="" data-marble-field="photo" src="${src}"><b data-marble-id="an" data-marble-field="name">A</b></li></ul><section data-marble-id="v" data-marble-field="open"><template data-marble-id="vt"><figure><img class="big" alt="" data-marble-field="photo"></figure></template></section></main>`);
  assert.equal(await page.locator('.big').getAttribute('src'), src);
  await page.shut();
});

test('a select offers the ones a ref may point at, and keeps the one it has', async () => {
  const O = 'over { batting: home | away; batter: ref player where side = batting }';
  const page = await open(`<main data-marble-id="m" data-marble-part="match { players: list of player; overs: list of over }"><ul data-marble-id="ps" data-marble-field="players">${['home', 'away'].map((s) => `<li data-marble-id="${s}1" data-marble-key="${s}1" data-marble-part="player { name: words; side: home | away }" data-side="${s}"><b data-marble-id="${s}n" data-marble-field="name">${s} one</b></li>`).join('')}</ul><ul data-marble-id="os" data-marble-field="overs"><li data-marble-id="o" data-marble-part="${O}" data-batting="home"><select data-marble-id="o1" data-marble-field="batting"></select><select data-marble-id="o2" data-marble-field="batter"></select></li></ul></main>`);
  const has = () => page.el('o2').locator('option').allTextContents();
  assert.deepEqual(await has(), ['—', 'home one']);
  await page.el('o1').selectOption('away');
  assert.deepEqual(await has(), ['—', 'away one']);
  await page.shut();
});

test('a time’s step is in minutes, and rows out of sight stay so in a table laid out again', async () => {
  const R = 'row { a: words; b: words; c: words; on: yes/no }';
  const page = await open(`<main data-marble-id="m" data-marble-part="t { at: time, step 5; rows: list of row }" data-at="10:00"><input data-marble-id="i" type="time" data-marble-field="at"><table data-marble-id="tb" style="width:100%"><thead data-marble-id="th"><tr data-marble-id="tr"><th data-marble-id="t1">Name</th><th data-marble-id="t2">Something</th><th data-marble-id="t3">Another thing</th></tr></thead><tbody data-marble-id="bd" data-marble-field="rows">${[1, 2].map((i) => `<tr data-marble-id="r${i}" data-marble-part="${R}"${i === 1 ? ' data-on' : ''} data-marble-when="on"><td data-marble-id="a${i}" data-marble-field="a">Extraordinarily</td><td data-marble-id="b${i}" data-marble-field="b">Uncomplicated</td><td data-marble-id="c${i}" data-marble-field="c">Representation</td></tr>`).join('')}</tbody></table></main>`, '', 240);
  assert.equal(await page.el('i').getAttribute('step'), '300');
  assert.match((await page.eased()).join(), /tb: stack/);
  assert.equal(await page.el('r1').isVisible(), true);
  assert.equal(await page.el('r2').isVisible(), false);
  await page.shut();
});

test('a bar in a lane is dragged by itself, and its edge sets how long it is', async () => {
  const T = 'task { name: words; start: date, opens to closes; length: number, 1 to 20 }';
  const page = await open(`<main data-marble-id="m" data-marble-part="plan { opens: date; closes: date; tasks: list of task }" data-opens="2027-01-01" data-closes="2027-01-31"><ul data-marble-id="l" data-marble-field="tasks"><li data-marble-id="a" data-marble-part="${T}" data-start="2027-01-01" data-length="5"><b data-marble-id="an" data-marble-field="name">Design</b><div data-marble-id="ln" class="in"><div data-marble-id="br" class="br" data-marble-drag="start=across"><i data-marble-id="ed" class="ed" data-marble-drag="length=wider"></i></div></div></li></ul></main>`, '.in{position:relative;width:600px;height:30px}.br{position:absolute;left:0;top:0;height:24px;width:calc(var(--marble-length) * 20px)}.ed{position:absolute;right:0;top:0;width:10px;height:24px}');
  const drag = async (id, dx) => { const b = await page.el(id).boundingBox(), x = b.x + 5, y = b.y + 12; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y, { steps: 5 }); await page.mouse.up(); };
  await drag('ed', 60);
  await page.holds(/data-marble-id="a"[^>]*data-length="8"/);
  await page.waitForTimeout(50);
  assert.equal(Math.round((await page.el('br').boundingBox()).width), 160);
  await drag('br', 40);
  await page.holds(/data-marble-id="a"[^>]*data-start="2027-01-03"/);
  assert.equal(await page.el('br').getAttribute('style'), null);
  await page.shut();
});

test('a copy keeps how each thing looks in every way it may be, and not what the page around it was', async () => {
  const R = 'room { no: words; state: clean | dirty }';
  const page = await open(`<style>main[data-view="night"] .room { opacity: .5 } main[data-view="day"] .room { padding-left: 7px } .room[data-marble-is~="state=dirty"] b { color: rgb(200, 0, 0) } .room[data-state="clean"] b { color: rgb(0, 90, 0) } .room:not([data-marble-is~="state=dirty"]) i { display: none }</style><main data-marble-id="m" data-view="day" data-marble-part="desk { view: day | night, look; rooms: list of room }"><ul data-marble-id="l" data-marble-field="rooms"><li class="room" data-marble-id="a" data-marble-part="${R}" data-state="clean"><b data-marble-id="ab" data-marble-field="no">1</b><i data-marble-id="ai">!</i></li><li class="room" data-marble-id="b" data-marble-part="${R}" data-state="clean"><b data-marble-id="bb" data-marble-field="no">2</b><i data-marble-id="bi">!</i></li></ul></main>`);
  const html = await page.evaluate(() => window.marbleRecords.copy(document.querySelector('[data-marble-id=a]')).html);
  assert.match(html, /\[data-marble-is~="state=dirty"\][^{]* b/);
  assert.match(html, /\[data-state="clean"\][^{]* b/);
  assert.match(html, /:not\(\[data-marble-is~="state=dirty"\]\)[^{]* i/);
  assert.match(html, /padding-left: 7px/);
  assert.ok(!/opacity/.test(html));
  await page.shut();
});
