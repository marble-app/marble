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
