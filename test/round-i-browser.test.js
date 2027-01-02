// What the sixth round of everyday apps asked for, where it takes a browser to tell.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { startHost } from './helpers/host.js';
import { person, close, el, saved } from './helpers/tabs.js';

let host, RT, n = 0;
before(async () => { RT = await fs.readFile(fileURLToPath(new URL('../lib/records/marble-records.js', import.meta.url)), 'utf8'); host = await startHost(); });
after(async () => { await close(); await host.end(); });
const make = async (body, css = '') => { const name = `i${n++}`; await host.make(name, `<!doctype html>\n<html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">${name}</title><style data-marble-id="css">body{font:15px/1.5 system-ui;margin:20px}${css}</style></head><body data-marble-id="b">${body}<script data-marble-id="rt">${RT.replace(/<\/script/gi, '<\\/script')}</script></body></html>`); return name; };
const body = async (name) => { const s = await host.read(name); return s.slice(s.indexOf('<body'), s.indexOf('<script data-marble-id="rt"')); };
const text = (page, id) => page.evaluate((i) => document.querySelector(`[data-marble-id="${i}"]`).innerText.replace(/\s+/g, ' ').trim(), id);
const drawn = (page) => page.evaluate(() => new Promise((r) => setTimeout(r, 200)));
const val = async (name, id, a) => (await body(name)).match(new RegExp(`<[^>]*data-marble-id="${id}"[^>]*>`))[0].match(new RegExp(` ${a}="([^"]*)"`))?.[1] ?? null;

const PLAN = `<main data-marble-id="m" data-marble-part="club { courts: list of court; games: list of game }">
<div data-marble-id="cs" data-marble-field="courts"><i data-marble-id="c1" data-marble-key="one" data-marble-part="court { name: words }"><b data-marble-id="n1" data-marble-field="name">One</b></i><i data-marble-id="c2" data-marble-key="two" data-marble-part="court"><b data-marble-id="n2" data-marble-field="name">Two</b></i><i data-marble-id="c3" data-marble-key="three" data-marble-part="court"><b data-marble-id="n3" data-marble-field="name">Three</b></i></div>
<div data-marble-id="g" class="g" data-marble-field="games"><article data-marble-id="a" data-marble-part="game { who: words; court: ref court; start: number, 8 to 18, step 1, default 8; kind: single | double | open }" data-court="one" data-start="9" data-kind="single" data-marble-drag="court=across start=down"><b data-marble-id="w" data-marble-field="who">Ann</b></article></div></main>`;
const PLANCSS = '.g{position:relative;width:600px;height:400px;background:#eee}.g article{position:absolute;width:190px;height:38px;background:#9cf;left:calc((var(--marble-court) - 1) * 200px);top:calc((var(--marble-start) - 8) * 40px)}';

test('a game is dragged from court to court, and its place says which', async () => {
  const name = await make(PLAN, PLANCSS), ada = await person(host, 'Ada'), a = await ada.tab(name);
  const go = async (dx, dy) => { const b = await a.locator(el('a')).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await a.mouse.move(x, y); await a.mouse.down(); for (let i = 1; i <= 6; i += 1) await a.mouse.move(x + dx * i / 6, y + dy * i / 6); await a.mouse.up(); await saved(a); await drawn(a); };
  await go(200, 80);
  assert.deepEqual([await val(name, 'a', 'data-court'), await val(name, 'a', 'data-start')], ['two', '11']);
  await go(205, 0);
  assert.equal(await val(name, 'a', 'data-court'), 'three');
  await go(300, 0);
  assert.equal(await val(name, 'a', 'data-court'), 'three', 'no further than the last');
  await go(-400, -40);
  assert.deepEqual([await val(name, 'a', 'data-court'), await val(name, 'a', 'data-start')], ['one', '10']);
  const box = await a.locator(el('a')).boundingBox(), g = await a.locator(el('g')).boundingBox();
  assert.ok(Math.abs(box.x - g.x) < 2, 'drawn on the first court');
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('pressing an empty place adds one on that court at that time', async () => {
  const name = await make(PLAN.replace('data-marble-field="games">', `data-marble-field="games" data-marble-do="add games who='New' court=across start=down">`), PLANCSS), ada = await person(host, 'Ada'), a = await ada.tab(name);
  const g = await a.locator(el('g')).boundingBox();
  await a.mouse.click(g.x + 500, g.y + 204); await saved(a); await drawn(a);
  const made = (await body(name)).match(/<article[^>]*>\s*<b[^>]*>New/)?.[0] || '';
  assert.match(made, /data-court="three"/); assert.match(made, /data-start="13"/);
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('checkboxes with a value, and a select of several, each stand for one of several', async () => {
  const name = await make(`<main data-marble-id="m" data-marble-part="habit { days: any of mon | tue | wed; who: refs person; people: list of person }" data-days="mon">
<label><input data-marble-id="k1" type="checkbox" value="mon" data-marble-field="days">Mon</label><label><input data-marble-id="k2" type="checkbox" value="tue" data-marble-field="days">Tue</label>
<select multiple data-marble-id="s" data-marble-field="who"></select>
<ul data-marble-id="l" data-marble-field="people"><li data-marble-id="p1" data-marble-key="zo" data-marble-part="person { name: words }"><b data-marble-id="wp1" data-marble-field="name">Zo</b></li><li data-marble-id="p2" data-marble-key="al" data-marble-part="person"><b data-marble-id="wp2" data-marble-field="name">Al</b></li></ul></main>`);
  const ada = await person(host, 'Ada'), ben = await person(host, 'Ben'), a = await ada.tab(name), b = await ben.tab(name);
  assert.deepEqual([await a.locator(el('k1')).isChecked(), await a.locator(el('k2')).isChecked()], [true, false]);
  await a.locator(el('k2')).click(); await saved(a); await drawn(b);
  assert.equal(await val(name, 'm', 'data-days'), 'mon tue'); assert.equal(await b.locator(el('k2')).isChecked(), true);
  await a.locator(el('k1')).click(); await saved(a);
  assert.equal(await val(name, 'm', 'data-days'), 'tue');
  await a.locator(el('s')).selectOption(['zo', 'al']); await saved(a); await drawn(b);
  assert.equal(await val(name, 'm', 'data-who'), 'zo al');
  assert.deepEqual(await b.locator(el('s')).evaluate((s) => [...s.selectedOptions].map((o) => o.value)), ['zo', 'al']);
  assert.deepEqual([...ada.errors, ...ben.errors], []); await ada.close(); await ben.close();
});

const QUEUE = `<main data-marble-id="m" data-marble-part="desk { tickets: list of ticket; next: ref ticket, calc(first(tickets where state = open)); do take once: next.state = taken, next.by = me when next != none 'Nobody is waiting' }">
<button data-marble-id="go" data-marble-do="take">Take the next</button><p data-marble-id="nx" data-marble-field="next or 'nobody'"></p>
<ul data-marble-id="l" data-marble-field="tickets"><li data-marble-id="t1" data-marble-part="ticket { what: words; state: open | taken; by: string; do drop: remove }" data-state="open"><b data-marble-id="wt1" data-marble-field="what">Boiler</b></li><li data-marble-id="t2" data-marble-part="ticket" data-state="open"><b data-marble-id="wt2" data-marble-field="what">Window</b></li></ul></main>`;
test('two who take the next one at the same moment do not both have it', async () => {
  const name = await make(QUEUE), ada = await person(host, 'Ada'), ben = await person(host, 'Ben'), a = await ada.tab(name), b = await ben.tab(name);
  await Promise.all([a.locator(el('go')).click(), b.locator(el('go')).click()]);
  await saved(a); await saved(b); await drawn(a); await drawn(b);
  const by = [await val(name, 't1', 'data-by'), await val(name, 't2', 'data-by')];
  assert.ok(['Ada', 'Ben'].includes(by[0]), by.join()); assert.ok(by[1] !== by[0], 'nobody has both');
  assert.equal(await text(a, 'nx'), await text(b, 'nx'));
  assert.deepEqual([...ada.errors, ...ben.errors], []); await ada.close(); await ben.close();
});

test('two who each log what their box says are both counted, though the first empties it', async () => {
  const name = await make(`<main data-marble-id="m" data-marble-part="day { wrote: number, look, min 1; total: number, default 0; sittings: list of sitting; do log: add sittings words=wrote, total = total + wrote, wrote = none when wrote 'Say how many' }" data-total="640">
<input type="number" data-marble-id="in" data-marble-field="wrote"><button data-marble-id="go" data-marble-do="log">Log</button><output data-marble-id="sum" data-marble-field="sum(sittings.words)"></output>
<ul data-marble-id="l" data-marble-field="sittings"><template><li data-marble-part="sitting { words: number }"><output data-marble-field="words"></output></li></template></ul></main>`);
  const ada = await person(host, 'Ada'), ben = await person(host, 'Ben'), a = await ada.tab(name), b = await ben.tab(name);
  await a.locator(el('in')).fill('400'); await a.locator(el('in')).press('Tab'); await saved(a);
  await drawn(b); assert.equal(await b.locator(el('in')).inputValue(), '400');
  await Promise.all([a.context().setOffline(true), b.context().setOffline(true)]);
  await a.locator(el('go')).click(); await b.locator(el('go')).click();
  await a.context().setOffline(false); await saved(a); await b.context().setOffline(false); await saved(b); await drawn(a); await drawn(b);
  assert.equal(await val(name, 'm', 'data-total'), '1440'); assert.equal(await text(a, 'sum'), '800'); assert.equal(await text(b, 'sum'), '800');
  assert.deepEqual([...ada.errors, ...ben.errors].filter((e) => !/WebSocket|ERR_INTERNET/.test(e)), []); await ada.close(); await ben.close();
});

test('a button for each person who is in, pressed once, and undone in one go', async () => {
  const name = await make(`<main data-marble-id="m" data-marble-part="rota { people: list of person; jobs: list of job, one per who; do deal once: add jobs what='Sweep' who=key for each people where not away }"><button data-marble-id="go" data-marble-do="deal">Deal</button>
<ul data-marble-id="l" data-marble-field="people"><li data-marble-id="p1" data-marble-key="zo" data-marble-part="person { name: words; away: yes/no }"><b data-marble-id="wp1" data-marble-field="name">Zo</b></li><li data-marble-id="p2" data-marble-key="al" data-marble-part="person" data-away><b data-marble-id="wp2" data-marble-field="name">Al</b></li><li data-marble-id="p3" data-marble-key="bo" data-marble-part="person"><b data-marble-id="wp3" data-marble-field="name">Bo</b></li></ul>
<ul data-marble-id="j" data-marble-field="jobs"><template data-marble-id="jt"><li data-marble-part="job { what: words; who: ref person; do drop: remove }"><b data-marble-field="what"></b> <i data-marble-field="who"></i> <button data-marble-do="drop">x</button></li></template></ul></main>`);
  const ada = await person(host, 'Ada'), a = await ada.tab(name);
  await a.locator(el('go')).click(); await saved(a); await drawn(a);
  assert.equal(await text(a, 'j'), 'Sweep Zo x Sweep Bo x');
  await a.locator(`${el('j')} button`).first().click(); await saved(a); await drawn(a);
  assert.equal(await text(a, 'j'), 'Sweep Bo x');
  await a.evaluate(() => marble.undo()); await a.evaluate(() => marble.undo()); await saved(a); await drawn(a);
  assert.equal(await text(a, 'j'), '');
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('a link goes where its value says, with its own words or without, and never runs anything', async () => {
  const name = await make(`<main data-marble-id="m" data-marble-part="t { to: url; mail: email; bad: url; none: url; spots: list of spot; open: ref spot, look }" data-to="https://www.example.com/a/" data-mail="ann@example.com" data-bad="javascript:alert(1)" data-open="x">
<p data-marble-id="p"><a data-marble-id="a1" data-marble-field="to"></a> <a data-marble-id="a2" data-marble-field="to">Read it</a> <a data-marble-id="a3" data-marble-field="mail"></a> <a data-marble-id="a4" data-marble-field="bad">Bad</a> <a data-marble-id="a5" data-marble-field="none">None</a></p>
<div data-marble-id="l" data-marble-field="spots"><p data-marble-id="s" data-marble-key="x" data-marble-part="spot { name: words; site: url }" data-site="https://x.org"><b data-marble-id="s1" data-marble-field="name">X</b></p></div>
<div data-marble-id="v" data-marble-field="open"><template data-marble-id="vt"><a data-marble-field="site"><i data-marble-field="name"></i></a></template></div><a data-marble-id="a6" data-marble-field="open.site">Go</a></main>`);
  const ada = await person(host, 'Ada'), a = await ada.tab(name); await drawn(a);
  const all = await a.evaluate(() => [...document.querySelectorAll('a')].map((e) => [e.textContent, e.getAttribute('href')]));
  assert.deepEqual(all, [['example.com/a', 'https://www.example.com/a/'], ['Read it', 'https://www.example.com/a/'], ['ann@example.com', 'mailto:ann@example.com'], ['Bad', null], ['None', null], ['X', 'https://x.org'], ['Go', 'https://x.org']]);
  assert.ok(!/<a [^>]*href/.test(await body(name)), 'the address is kept once');
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('what a form leaves out is out, whatever display the page gives it, and a long label does not cost the button', async () => {
  const item = (i, l) => `<article data-marble-id="w${i}" class="c" data-marble-fit="full compact line" data-marble-part="machine { name: words; n: number; do start: n = 1 }"><svg data-marble-id="g${i}" class="pic" data-marble-hold="yield" viewBox="0 0 9 9"><circle r="4"/></svg><b data-marble-id="b${i}" data-marble-field="name" data-marble-hold="firm">Washer ${i}</b><button data-marble-id="k${i}" data-marble-do="start">${l}</button></article>`;
  const name = await make(`<main data-marble-id="m" data-marble-part="t { all: list of machine }"><div data-marble-id="l" class="bank" data-marble-field="all">${item(1, 'Ten more min, half a euro')}${item(2, 'Ten more min, half a euro')}</div></main>`, '.bank{display:grid;grid-template-columns:repeat(2,130px);gap:8px}.c .pic{display:block;width:40px;height:40px}.c{display:grid}');
  const ada = await person(host, 'Ada'), a = await ada.tab(name); await drawn(a);
  assert.notEqual(await a.evaluate(() => document.querySelector('[data-marble-id="w1"]').dataset.marbleForm), 'line'); assert.ok(await a.locator(el('k1')).isVisible());
  const shows = await a.evaluate(() => { const e = document.querySelector('[data-marble-id="w1"]'); return ['compact', 'line'].map((f) => { e.setAttribute('data-marble-form', f); return [getComputedStyle(e.querySelector('.pic')).display, getComputedStyle(e.querySelector('b')).display !== 'none']; }); });
  assert.deepEqual(shows, [['none', true], ['none', true]]);
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('two who each pick one that cannot both be afforded see the same two lists', async () => {
  const item = (id, n) => `<li data-marble-id="${id}" data-marble-part="player { name: words; price: number; picked: yes/no; do pick: picked = yes when not picked }" data-price="${n}"><b data-marble-id="${id}1" data-marble-field="name">${id}</b><button data-marble-id="${id}2" data-marble-do="pick">Pick</button></li>`;
  const name = await make(`<main data-marble-id="m" data-marble-part="squad { players: list of player; must: sum(players.price where picked) <= 7 'You cannot afford that player' }"><ul data-marble-id="in" data-marble-field="players where picked"></ul><ul data-marble-id="out" data-marble-field="players where not picked">${item('vance', 6)}${item('dufresne', 4)}${item('ilori', 9)}</ul></main>`);
  const ada = await person(host, 'Ada'), ben = await person(host, 'Ben'), a = await ada.tab(name), b = await ben.tab(name);
  await ada.ctx.setOffline(true); await ben.ctx.setOffline(true);
  await a.evaluate(() => document.querySelector('[data-marble-id="vance2"]').click()); await b.evaluate(() => document.querySelector('[data-marble-id="dufresne2"]').click());
  await ada.ctx.setOffline(false); await a.waitForTimeout(250); await ben.ctx.setOffline(false); await a.waitForTimeout(250); await saved(a); await saved(b); await drawn(a); await drawn(b);
  const lists = (p) => p.evaluate(() => ['in', 'out'].map((l) => [...document.querySelectorAll(`[data-marble-id="${l}"] > li`)].map((e) => e.dataset.marbleId).join(' ')));
  for (const p of [a, b]) assert.deepEqual(await lists(p), ['vance', 'dufresne ilori']);
  await ada.close(); await ben.close();
});

test('a part taken off a page keeps the names its pickers offer, and one with no list still says what it is', async () => {
  const name = await make(`<main data-marble-id="m" data-marble-part="game { players: list of player; plays: list of play }"><ul data-marble-id="ps" data-marble-field="players">${['Ann', 'Bea', 'Cy'].map((w, i) => `<li data-marble-id="p${i}" data-marble-key="k${i}" data-marble-part="player { name: words; side: home | away }" data-side="${i < 2 ? 'home' : 'away'}"><b data-marble-id="q${i}" data-marble-field="name">${w}</b></li>`).join('')}</ul>
<ul data-marble-id="l" data-marble-field="plays"><li data-marble-id="g" data-marble-part="play { side: home | away; who: ref player where side = parent.side; n: number }" data-side="home" data-who="k0"><select data-marble-id="s" data-marble-field="who"></select><input data-marble-id="n" type="number" data-marble-field="n"></li></ul></main>`);
  const ada = await person(host, 'Ada'), a = await ada.tab(name); await drawn(a);
  const html = await a.evaluate(() => { const c = marbleRecords.copy(document.querySelector('[data-marble-id="g"]')); return c.html ?? c; });
  const alone = await make(html), b = await ada.tab(alone); await drawn(b);
  const sel = () => b.evaluate(() => { const s = document.querySelector('select'); return [s.selectedOptions[0]?.text, [...s.options].map((o) => o.text).filter((t) => t !== '—').join()]; });
  assert.deepEqual(await sel(), ['Ann', 'Ann,Bea']);
  await b.locator('input[type=number]').fill('3'); await b.locator('input[type=number]').press('Enter'); await saved(b); await drawn(b);
  assert.deepEqual(await sel(), ['Ann', 'Ann,Bea']);
  await b.locator('select').selectOption({ label: 'Bea' }); await saved(b); await drawn(b);
  assert.equal((await sel())[0], 'Bea');
  await ada.close();
});

test('what is placed by its values is drawn there, dragged on the same scale, and added where the press was', async () => {
  const W = `<main data-marble-id="m" data-marble-part="w { opens: date; closes: date; visits: list of visit }" data-opens="2027-01-04" data-closes="2027-01-10"><div data-marble-id="g" class="g" data-marble-field="visits" data-marble-do="add visits who='New' day=across start=down"><p data-marble-id="v" data-marble-part="visit { who: words; day: date, opens to closes; start: time, 08:00 to 18:00, step 30; lasts: duration, default 1:00:00 }" data-day="2027-01-06" data-start="09:00" data-lasts="1:30:00" data-marble-place="day=across start=down lasts=tall" data-marble-drag="day=across start=down"><b data-marble-id="w" data-marble-field="who">Ann</b></p></div>
</main>`;
  const name = await make(W, '.g{position:relative;width:700px;height:400px;background:#eee}.g p{margin:0;background:#9cf;overflow:hidden}'), ada = await person(host, 'Ada'), a = await ada.tab(name);
  const g = await a.locator(el('g')).boundingBox(), where = async (sel) => { const b = await a.locator(sel).boundingBox(); return [b.x - g.x, b.y - g.y, b.width, b.height].map(Math.round); };
  assert.deepEqual(await where(el('v')), [200, 40, 100, 60]);
  const go = async (dx, dy) => { const b = await a.locator(el('v')).boundingBox(), x = b.x + 80, y = b.y + 50; await a.mouse.move(x, y); await a.mouse.down(); for (let i = 1; i <= 6; i += 1) await a.mouse.move(x + dx * i / 6, y + dy * i / 6); await a.mouse.up(); await saved(a); await drawn(a); };
  await go(200, 80);
  assert.deepEqual([await val(name, 'v', 'data-day'), await val(name, 'v', 'data-start')], ['2027-01-08', '11:00']); assert.deepEqual(await where(el('v')), [400, 120, 100, 60]);
  await go(600, 0); assert.equal(await val(name, 'v', 'data-day'), '2027-01-10');
  await a.mouse.click(g.x + 90, g.y + 202); await saved(a); await drawn(a);
  const made = (await body(name)).match(/<p[^>]*>\s*<b[^>]*>New/)?.[0] || ''; assert.match(made, /data-day="2027-01-04"/); assert.match(made, /data-start="13:00"/);
  assert.ok(!/left:|display:none/.test(await body(name)), 'where it stands is not written in the file');
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('a button that waits for words can be pressed the moment they are typed, and a length set is shown set', async () => {
  const name = await make(`<main data-marble-id="m" data-marble-part="w { note: string, look; quote: duration, default 900; people: list of guest; do join: add people name=note, note = none when note != none }" data-quote="900"><input data-marble-id="i" data-marble-field="note"><button data-marble-id="jb" data-marble-do="join">Join</button><button data-marble-id="q" data-marble-do="set quote=15:00">15</button><button data-marble-id="q2" data-marble-do="set quote=20:00">20</button><output data-marble-id="o" data-marble-field="today as 'Friday 1 January'"></output><ul data-marble-id="l" data-marble-field="people"><template><li data-marble-part="guest { name: words }"><b data-marble-field="name"></b></li></template></ul></main>`), ada = await person(host, 'Ada'), a = await ada.tab(name);
  const b = await a.locator(el('jb')).boundingBox(); await a.locator(el('i')).focus();
  await a.keyboard.type('Zo'); await a.mouse.click(b.x + 5, b.y + 5); await saved(a); await drawn(a);
  assert.match(await text(a, 'l'), /Zo/);
  assert.deepEqual(await a.evaluate(() => ['q', 'q2'].map((i) => document.querySelector(`[data-marble-id="${i}"]`).getAttribute('aria-pressed'))), ['true', 'false']);
  assert.match(await text(a, 'o'), /^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day \d+ [A-Z]/);
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('what is a few pixels too wide is drawn that little smaller, and what it is in stays as it was', async () => {
  const css = (w) => '.t{display:grid;grid-template-columns:1fr 1fr;gap:20px;width:560px}.s{width:' + w + 'px;white-space:nowrap;font-size:20px}table{border-collapse:collapse}td,th{padding:4px 8px;white-space:nowrap}.d{width:290px;background:rgb(30, 40, 50)}';
  const page = `<main data-marble-id="m" data-marble-part="w { n: number }"><div data-marble-id="g" class="t"><section data-marble-id="p1"><p data-marble-id="s" class="s">£12,408.00</p></section><section data-marble-id="p2"><p data-marble-id="x">Words in the second pane</p></section></div><div class="d"><table data-marble-id="k"><tr data-marble-id="kr"><th data-marble-id="k1">Northside SC</th><td data-marble-id="k2">12</td><td data-marble-id="k3">14</td><td data-marble-id="k4">9</td><td data-marble-id="k5">11</td><td data-marble-id="k6">135.5</td></tr></table></div></main>`, ada = await person(host, 'Ada'), a = await ada.tab(await make(page, css(200)));
  const at = (a) => a.evaluate(() => Object.fromEntries(['g', 's', 'k'].map((i) => { const e = document.querySelector(`[data-marble-id="${i}"]`); return [i, [e.getAttribute('data-marble-eased'), e.scrollWidth - e.clientWidth, Math.round(e.getBoundingClientRect().width)]]; })));
  await drawn(a); const wide = await at(a); assert.ok(wide.k[1] < 60, 'numbers keep close');
  const w = await a.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('.s')); return Math.round(r.getBoundingClientRect().width) - 5; });
  const name = await make(page, css(w)); await a.close(); const a2 = await ada.tab(name); await drawn(a2);
  const now = await at(a2);
  assert.equal(now.g[0], null, 'two panes still'); assert.match(now.s[0] || '', /less|snug/); assert.ok(now.s[1] <= 1);
  assert.ok(!/left|zoom/.test(await body(name))); assert.deepEqual(ada.errors, []); await ada.close();
});

test('a row of one bed is put down in another bed, where both are only shown again', async () => {
  const bed = (id, name, rows) => `<section data-marble-id="${id}" data-marble-part="bed"><h3 data-marble-id="${id}n" data-marble-field="name">${name}</h3><ul data-marble-id="${id}l" data-marble-field="plants">${rows}</ul></section>`;
  const name = await make(`<main data-marble-id="m" data-marble-part="garden { beds: list of bed }"><div data-marble-id="bs" class="bs" data-marble-field="beds">${bed('b1', 'Long', '<li data-marble-id="l1" data-marble-part="plant">Leek</li>')}${bed('b2', 'Short', '')}<template><section data-marble-part="bed { name: words; plants: list of plant }"><h3 data-marble-field="name"></h3><ul data-marble-field="plants"><template><li data-marble-part="plant { kind: words }"><i data-marble-field="kind"></i></li></template></ul></section></template></div>
<div data-marble-id="y" data-marble-field="beds"><template><div class="y"><b data-marble-field="name"></b><ol data-marble-field="plants by kind" data-marble-drag><template><li><output data-marble-field="kind"></output></li></template></ol></div></template></div></main>`, '.y{min-height:60px;border:1px solid #ccc;margin:8px;width:300px}.y ol{min-height:30px}'), ada = await person(host, 'Ada'), a = await ada.tab(name);
  await drawn(a); const from = await a.locator('.y li').first().boundingBox(), to = await a.locator('.y ol').nth(1).boundingBox();
  await a.mouse.move(from.x + 20, from.y + 8); await a.mouse.down(); for (let i = 1; i <= 6; i += 1) await a.mouse.move(from.x + 20, from.y + 8 + (to.y + 12 - from.y - 8) * i / 6); await a.mouse.up(); await saved(a); await drawn(a);
  const kept = await body(name); assert.ok(kept.indexOf('data-marble-id="l1"') > kept.indexOf('data-marble-id="b2"'), 'it is in the other bed'); assert.match(await a.locator('.y').nth(1).innerText(), /Leek/);
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('hour lines and bars on a timeline stand on the scale of the page', async () => {
  const name = await make(`<main data-marble-id="m" data-marble-part="w { rooms: list of room; stays: list of stay }"><ul data-marble-id="rl" data-marble-field="rooms"><li data-marble-id="r1" data-marble-key="a" data-marble-part="room">A</li><li data-marble-id="r2" data-marble-key="b" data-marble-part="room">B</li><template><li data-marble-part="room { name: words }"><b data-marble-field="name"></b></li></template></ul>
<div data-marble-id="g" class="g"><div data-marble-id="hl" data-marble-field="each at in 08:00 to 18:00"><template><i data-marble-place="at=across"></i></template></div><div data-marble-id="s" data-marble-field="stays"><p data-marble-id="p" data-marble-part="stay" data-room="b" data-from="09:00" data-to="11:30"></p><template><p data-marble-part="stay { room: ref room; from: time, 08:00 to 18:00; to: time }" data-marble-place="room=down from=across to=wide"></p></template></div></div></main>`, '.g{position:relative;width:500px;height:100px}.g p{margin:0;background:#9cf}.g i{width:1px;height:100%;background:#ccc}'), ada = await person(host, 'Ada'), a = await ada.tab(name);
  await drawn(a); const g = await a.locator(el('g')).boundingBox(), at = async (l) => { const b = await l.boundingBox(); return [b.x - g.x, b.y - g.y, b.width, b.height].map(Math.round); };
  assert.deepEqual(await at(a.locator(el('p'))), [50, 50, 125, 50]);
  const lines = a.locator('.g i'), n = await lines.count(); assert.equal(n, 11);
  assert.deepEqual((await at(lines.nth(1))).slice(0, 1), [50]); assert.deepEqual((await at(lines.nth(9))).slice(0, 1), [450]);
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('a copy keeps how a thing looks while it is ticked', async () => {
  const name = await make(`<main data-marble-id="m" data-marble-part="t { alarms: list of alarm }"><ul data-marble-id="l" data-marble-field="alarms"><li data-marble-id="a" data-marble-part="alarm { days: any of mon | tue }" data-days="mon"><label data-marble-id="d1"><input data-marble-id="i1" type="checkbox" value="mon" data-marble-field="days">M</label><label data-marble-id="d2"><input data-marble-id="i2" type="checkbox" value="tue" data-marble-field="days">T</label></li></ul></main>`, 'label{color:rgb(9, 9, 9)}li label:has(:checked){color:rgb(1, 2, 3)}li label:not(:has(:checked)){font-weight:700}'), ada = await person(host, 'Ada'), a = await ada.tab(name);
  await drawn(a); const css = await a.evaluate(() => marbleRecords.copy(document.querySelector('[data-marble-id="a"]')).html);
  assert.match(css, /label:has\(:checked\)[^{]*\{ color: rgb\(1, 2, 3\)/); assert.match(css, /label:not\(:has\(:checked\)\)/);
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('what a row works out keeps its type: a length is a length, a colour a colour', async () => {
  const name = await make(`<main data-marble-id="m" data-marble-part="t { from: date; to: date; naps: list of nap; people: list of person; costs: list of cost }" data-from="2027-01-01" data-to="2027-01-01">
<div data-marble-id="d" data-marble-field="each day in from to to"><template><p class="n" data-marble-let="n: sum(naps.len where on = day); half: n / 2; spend: sum(costs.m)"><output data-marble-field="n"></output> <output data-marble-field="half"></output> <output data-marble-field="spend"></output></p></template></div>
<div data-marble-id="d2" data-marble-field="naps where on = from"><template><p class="t" data-marble-let="twice: len * 2; tint: who.colour"><output data-marble-field="twice"></output></p></template></div>
<ul data-marble-id="l" data-marble-field="naps"><li data-marble-id="n1" data-marble-part="nap { on: date; len: duration; who: ref person }" data-who="ada" data-on="2027-01-01" data-len="1:20:00">Nap</li></ul><ul data-marble-id="l2" data-marble-field="people"><li data-marble-id="p1" data-marble-key="ada" data-marble-part="person { colour: color }" data-colour="#123456">Ada</li></ul><ul data-marble-id="l3" data-marble-field="costs"><li data-marble-id="c1" data-marble-part="cost { m: money }" data-m="5">x</li></ul></main>`, '.t{border-left:2px solid var(--marble-tint,red)}'), ada = await person(host, 'Ada'), a = await ada.tab(name);
  await drawn(a);
  assert.equal(await a.locator('.n').innerText(), '1:20:00 40:00 $5'); assert.equal(await a.locator('.t').innerText(), '2:40:00');
  assert.equal(await a.locator('.t').evaluate((e) => getComputedStyle(e).borderLeftColor), 'rgb(18, 52, 86)');
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('bars that stand where their values say, and a row drawn out past its column, are left as they are', async () => {
  const name = await make(`<main data-marble-id="m" data-marble-part="w { stays: list of stay; rows: list of row }"><div data-marble-id="g" class="g" data-marble-field="stays"><p data-marble-id="p" data-marble-part="stay" data-from="17:30" data-to="17:45"><b data-marble-field="who">Grandparents visiting</b></p><p data-marble-id="p2" data-marble-part="stay" data-from="08:00" data-to="08:15"><b data-marble-field="who">Christopher</b></p><template><p data-marble-part="stay { who: words; from: time, 08:00 to 18:00; to: time }" data-marble-place="from=across to=wide"><b data-marble-field="who"></b></p></template></div>
<section data-marble-id="s" class="s"><div data-marble-id="r" class="r"><span data-marble-id="r1">Milk</span><span data-marble-id="r2">240 ml</span></div><div data-marble-id="w" class="w"><span data-marble-id="o0">Nil</span><div data-marble-id="o" class="o"><span data-marble-id="o1">One</span><span data-marble-id="o2">Two</span></div></div></section></main>`, '.g{position:relative;height:60px;overflow:hidden}.g p{margin:0;height:24px;white-space:nowrap}.g b{display:block}main{width:320px}.s{padding:0 16px}.r{display:flex;justify-content:space-between;margin:0 -16px;padding:0 16px}.w{display:grid;grid-template-columns:1fr 1fr}.o{margin:0 -8px}'), ada = await person(host, 'Ada'), a = await ada.tab(name);
  await drawn(a); assert.deepEqual(await a.evaluate(() => [...document.querySelectorAll('main [data-marble-eased], main[data-marble-eased]')].map((e) => `${e.dataset.marbleId || e.localName} ${e.getAttribute('data-marble-eased')}`)), []);
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('something put down on a day goes where the spot says, also by a button in it', async () => {
  const name = await make(`<main data-marble-id="m" data-marble-part="w { jobs: list of job }"><ul data-marble-id="u" data-marble-field="jobs where at = none" data-marble-drag><template><li><output data-marble-field="what"></output></li></template></ul>
<div data-marble-id="g" class="g" data-marble-field="jobs where at != none"><template><p data-marble-drag="at=down" data-marble-place="at=down lasts=tall"><button data-marble-do="toggle done"><output data-marble-field="what"></output></button></p></template></div>
<ul data-marble-id="l" hidden data-marble-field="jobs"><li data-marble-id="j1" data-marble-part="job" data-lasts="60">Wash</li><li data-marble-id="j2" data-marble-part="job" data-at="09:00" data-lasts="60">Dry</li><template><li data-marble-part="job { what: words; at: time, 08:00 to 18:00; lasts: number, default 60; done: yes/no }"><b data-marble-field="what"></b></li></template></ul></main>`, '.g{position:relative;height:500px;width:300px;background:#eee}.g p{margin:0;left:0;right:0}.g button{width:100%;height:100%}'), ada = await person(host, 'Ada'), a = await ada.tab(name);
  const drag = async (from, x, y) => { const b = await from.boundingBox(); await a.mouse.move(b.x + 20, b.y + 10); await a.mouse.down(); for (let i = 1; i <= 6; i += 1) await a.mouse.move(b.x + 20 + (x - b.x - 20) * i / 6, b.y + 10 + (y - b.y - 10) * i / 6); await a.mouse.up(); await saved(a); await drawn(a); };
  await drawn(a); let g = await a.locator(el('g')).boundingBox();
  await drag(a.locator(el('u') + ' li').first(), g.x + 100, g.y + 251); assert.equal(await val(name, 'j1', 'data-at'), '13:00');
  g = await a.locator(el('g')).boundingBox(); await drag(a.locator('.g p', { hasText: 'Dry' }), g.x + 100, g.y + 160); assert.equal(await val(name, 'j2', 'data-at'), '11:00'); assert.equal(await val(name, 'j2', 'data-done'), null);
  await a.locator('.g button', { hasText: 'Dry' }).click(); await saved(a); assert.notEqual(await val(name, 'j2', 'data-done'), null);
  assert.deepEqual(ada.errors, []); await ada.close();
});

const FILM = `<main data-marble-id="m" data-marble-part="film { footage: list of shot; tracks: list of track; clips: list of clip; cut: duration, default 2:30; next-up: ref shot, calc(none or first(footage)) }" data-cut="150">
<input data-marble-id="cut" data-marble-field="cut"><div data-marble-id="ticks" class="ticks" data-marble-field="each s in 0:00 to 3:00 step 0:30"><template><i data-marble-place="s=across"><output data-marble-field="s"></output></i></template></div><div data-marble-id="nums" class="ticks" data-marble-field="each n in 0 to 10 step 5"><template><i data-marble-place="n=across"></i></template></div>
<ul data-marble-id="bin" data-marble-field="footage"><li data-marble-id="f1" data-marble-key="dawn" data-marble-part="shot" data-marble-drag="add clips shot=key lasts=lasts" data-lasts="0:30">Dawn</li><template><li data-marble-part="shot { name: words; lasts: duration }" data-marble-drag="add clips shot=key lasts=lasts"><b data-marble-field="name"></b></li></template></ul>
<ul data-marble-id="tr" hidden data-marble-field="tracks"><li data-marble-id="t1" data-marble-key="one" data-marble-part="track { n: number }">1</li><li data-marble-id="t2" data-marble-key="two" data-marble-part="track">2</li></ul>
<div data-marble-id="line" class="line" data-marble-field="clips" data-marble-place="track=down start=across lasts=wide"><p data-marble-id="k1" data-marble-part="clip" data-shot="dawn" data-track="one" data-start="1:00" data-lasts="1:00"></p><template><p data-marble-part="clip { shot: ref shot; track: ref track; start: duration, 0:00 to 3:00, step 0:05; lasts: duration, 0:05 to 3:00 }"><span class="first" data-marble-drag="start=across lasts=narrower"></span><output data-marble-field="shot"></output></p></template></div>
<ol data-marble-id="again" data-marble-field="clips"><template><li data-marble-field="lasts"></li></template></ol>
<svg data-marble-id="map" class="map" viewBox="0 0 100 50"><g data-marble-id="pin" data-marble-part="pin { x: number, 0 to 100; y: number, 0 to 50 }" data-marble-place="x=across y=down" data-x="50" data-y="10"><rect width="4" height="4"/></g></svg></main>`;
const FILMCSS = 'main{width:600px}.ticks{position:relative;height:20px}.line{position:relative;height:100px;width:600px;background:#eee}.line p{margin:0;background:#9cf}.first{position:absolute;left:0;top:0;bottom:0;width:10px;background:red}.map{width:400px;height:200px;display:block}';
test('a clip from a bin is put down on a track, its first edge is trimmed, and a pin stands on its map', async () => {
  const name = await make(FILM, FILMCSS), ada = await person(host, 'Ada'), a = await ada.tab(name);
  await drawn(a); const box = async (x) => { const b = await a.locator(x).first().boundingBox(); return b; };
  const line = await box(el('line')), k = await box(el('k1')); assert.deepEqual([k.x - line.x, k.y - line.y, k.width, k.height].map(Math.round), [200, 0, 200, 50]);
  assert.equal(await a.locator(el('cut')).inputValue(), '2:30');
  const ticks = a.locator('[data-marble-id="ticks"] i'); assert.equal(await ticks.count(), 7); assert.equal(Math.round((await ticks.nth(2).boundingBox()).x - line.x), 200); assert.equal(await ticks.nth(2).innerText(), '1:00');
  assert.equal(Math.round((await a.locator('[data-marble-id="nums"] i').nth(1).boundingBox()).x - line.x), 300);
  const map = await box(el('map')), pin = await box(`${el('pin')} rect`); assert.deepEqual([pin.x - map.x, pin.y - map.y].map(Math.round), [200, 40]);
  const drag = async (from, x, y) => { await a.mouse.move(from.x, from.y); await a.mouse.down(); for (let i = 1; i <= 6; i += 1) await a.mouse.move(from.x + (x - from.x) * i / 6, from.y + (y - from.y) * i / 6); await a.mouse.up(); await saved(a); await drawn(a); };
  const bin = await box(el('f1')); await drag({ x: bin.x + 10, y: bin.y + 8 }, line.x + 450, line.y + 75);
  const made = (await body(name)).match(/<p[^>]*data-track="two"[^>]*>/)?.[0] || ''; assert.match(made, /data-shot="dawn"/); assert.match(made, /data-start="2:15"/); assert.match(made, /data-lasts="0:30"/); assert.match(await body(name), /data-marble-id="f1"/, 'the one in the bin stays');
  await drag({ x: line.x + 204, y: line.y + 20 }, line.x + 254, line.y + 20); assert.deepEqual([await val(name, 'k1', 'data-start'), await val(name, 'k1', 'data-lasts')], ['1:15', '0:45']);
  assert.equal(await a.locator('[data-marble-id="again"] li').count(), 2); assert.ok(await a.locator('[data-marble-id="again"] li').first().isVisible());
  assert.deepEqual(ada.errors, []); await ada.close();
});

test('a line for a day is as thin as its own CSS says', async () => {
  const name = await make(`<main data-marble-id="m" data-marble-part="p { from: date; to: date; on: date, from to to }" data-from="2027-01-01" data-to="2027-01-10" data-on="2027-01-06"><div class="w"><i data-marble-id="i1" class="thin" data-marble-place="on=across"></i><i data-marble-id="i2" data-marble-place="on=across"></i><div data-marble-id="ds" data-marble-field="each day in from to to step 5"><template><b class="thin" data-marble-place="day=across"></b><!-- --></template></div></div></main>`, '.w{position:relative;width:500px;height:40px}.thin{width:2px}'), ada = await person(host, 'Ada'), a = await ada.tab(name);
  await drawn(a); const w = (x) => a.locator(x).first().evaluate((e) => Math.round(e.getBoundingClientRect().width));
  assert.deepEqual([await w(el('i1')), await w(el('i2')), await w('b.thin')], [2, 50, 2]); assert.deepEqual(ada.errors, []); await ada.close();
});
