// Other people's work, as it is seen on one screen: drawn where it happens, in
// its own form, signed, small, and gone by itself. Looking is never drawn.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { sleep, startHost, until, writer } from './helpers/host.js';
import { close, el, idBy, person, saved, shown, starter } from './helpers/tabs.js';
import { apart, seen, watch } from './helpers/eyes.js';

let host, ada, ben, n = 0;
before(async () => { host = await startHost(); ada = await person(host, 'Ada'); ben = await person(host, 'Ben'); });
after(async () => { await close(); await host?.end(); });
const doc = async (which, change) => { const name = `${which}${n += 1}`; await starter(host, name, which, change); return name; };
const end = async (...pages) => { for (const p of pages) await p.close(); assert.deepEqual([...ada.errors, ...ben.errors].filter((e) => !/WebSocket|ws:\/\//.test(e)), []); };
const row = (p, text) => p.locator('li.row', { hasText: text });
const lone = (html) => html.replace(/ data-marble-id="[^"]*"/g, '');
const calm = (page) => page.waitForFunction(() => !document.querySelector('[data-marble-people]')?.shadowRoot.querySelector('.mk') && ![...CSS.highlights.keys()].some((k) => k.startsWith('marble-')));

test('looking is never drawn: people reading, pressing into fields and selecting words leave no trace', async () => {
  const app = await doc('bills'), a = await ada.tab(app), b = await ben.tab(app), other = await ada.tab(app);
  const eyes = await watch(a);
  for (const p of [b, other]) {
    await p.mouse.move(300, 200); await p.mouse.wheel(0, 120);
    await row(p, 'Rent').locator('.t').click(); await row(p, 'Internet').locator('input').focus();
    await row(p, 'Water').locator('.t').dblclick(); await p.mouse.move(200, 400);
  }
  await sleep(700);
  const got = await eyes.read();
  assert.ok(got.frames > 20);
  assert.equal(got.layer, 0, `nothing drawn, in ${got.frames} frames`);
  // Who is here is one press away, for whoever wants to know.
  await a.keyboard.press('Alt+KeyP');
  await until(async () => /Ben/.test(await a.locator('[data-marble-panel]').innerText()), { says: 'Ben in the panel' });
  assert.match(await a.locator('[data-marble-panel]').innerText(), /Has this open/);
  await end(a, b, other);
});

// Every kind of change: what is done, the form it takes, and what it is about.
const KINDS = {
  'words typed': { form: 'words', on: (id) => `[data-marble-id="${id.electricity}"] .t`, async do({ b }) { await row(b, 'Electricity').locator('.t').click(); await b.keyboard.press('End'); await b.keyboard.type(' and gas', { delay: 25 }); } },
  'an amount': { form: 'value', on: (id) => `[data-marble-id="${id.electricity}"] input`, was: '96', async do({ b }) { const i = row(b, 'Electricity').locator('input'); await i.fill('110'); await i.press('Tab'); } },
  'a choice in a list': { form: 'value', on: (id) => `[data-marble-id="${id.electricity}"] select`, was: 'Sam', async do({ b }) { await row(b, 'Electricity').locator('select').selectOption('maya'); } },
  'a row added': { form: 'row', on: () => '[data-marble-id="newrow01"]', async do({ w, id, html }) { await w.post({ type: 'insert', parentId: id.list, beforeId: id.water, html: lone(html).replace('<li', '<li data-marble-id="newrow01"').replace('Rent', 'Gas') }); } },
  'a row removed': { form: 'gap', on: null, async do({ w, id }) { await w.post({ type: 'remove', id: id.internet }); } },
  'a row moved': { form: 'moved', on: (id) => `[data-marble-id="${id.rent}"]`, async do({ w, id }) { await w.post({ type: 'move', id: id.rent, parentId: id.list, beforeId: id.water }); } },
  'a size pulled': { form: 'hand', on: (id) => `[data-marble-id="${id.internet}"]`, async do({ w, id }) { await w.post({ type: 'setAttr', id: id.internet, name: 'style', value: 'min-height: 90px' }); } },
  'a new look': { form: 'look', on: (id) => `[data-marble-id="${id.internet}"]`, async do({ w, id }) { await w.post({ type: 'setAttr', id: id.internet, name: 'style', value: 'color: rgb(120, 30, 30)' }); } },
  'made again': { form: 'made', on: (id) => `[data-marble-id="${id.internet}"]`, async do({ w, id, inner }) { await w.post({ type: 'setInner', id: id.internet, html: inner.replace('</span>', '</span><small data-marble-id="due00001">due the 1st</small>') }); } },
};
for (const [what, kind] of Object.entries(KINDS)) {
  test(`${what}: drawn as ${kind.form}, signed, on what changed, over nothing, and gone by itself`, async () => {
    const app = await doc('bills'), a = await ada.tab(app), b = await ben.tab(app), w = writer(host, app, 'ben-too', { who: 'Ben' });
    const id = { list: await a.evaluate(() => document.querySelector('ul.rows').dataset.marbleId) };
    for (const x of ['Rent', 'Electricity', 'Internet', 'Water']) id[x.toLowerCase()] = await idBy(a, 'li.row', x);
    const html = await a.evaluate((i) => marble.source.outer(marble.byId(i)), id.rent), inner = await a.evaluate((i) => marble.source.inner(marble.byId(i)), id.internet);
    await w.read();
    const eyes = await watch(a), before = await seen(a);
    await kind.do({ a, b, w, id, html, inner });
    const m = await until(async () => (await shown(a)).marks.find((x) => x.form === kind.form), { says: `the form ${kind.form}, not ${JSON.stringify((await shown(a)).marks)}` });
    assert.equal(m.name, 'Ben'); assert.equal(m.rel, 'person');
    if (kind.was) assert.equal(m.was, kind.was);
    await sleep(250);
    // On what changed: the box of the mark against the box of the thing.
    const size = await a.evaluate((sel) => {
      const mk = document.querySelector('[data-marble-people]').shadowRoot.querySelector('.mk:not(.out)'), parts = [...mk.children].filter((i) => i.style.display !== 'none' && !i.matches('.who, .old, .dash')).map((i) => i.getBoundingClientRect()), t = sel && document.querySelector(sel)?.getBoundingClientRect();
      const box = (rs) => (rs.length ? (Math.max(...rs.map((r) => r.right)) - Math.min(...rs.map((r) => r.left))) * (Math.max(...rs.map((r) => r.bottom)) - Math.min(...rs.map((r) => r.top))) : 0);
      return { mark: box(parts), thing: t ? t.width * t.height : null };
    }, kind.on ? kind.on(id) : null);
    if (size.thing) assert.ok(size.mark / size.thing <= 3, `the mark is ${(size.mark / size.thing).toFixed(1)} times the change`);
    const did = await eyes.read();
    assert.ok(did.who.some((x) => x.startsWith('B')), 'signed with a letter');
    // Nothing drawn moves the page: it is where it is on a page that draws nothing.
    if (kind.form === 'words' || kind.form === 'value') assert.deepEqual(Object.keys(before), Object.keys(await seen(a)));
    assert.deepEqual(apart(await seen(a), await seen(b)), [], 'the same page on both screens, marks or not');
    await calm(a);
    const got = await eyes.read();
    assert.ok(got.cover <= 20, `covers ${Math.round(got.cover)} px² of words or controls (${got.what})`);
    assert.ok(got.last - got.start < 3500 + 2600, 'gone by itself');
    await end(a, b);
  });
}

test('a mark is gone within three and a half seconds of the change', async () => {
  const app = await doc('groceries'), a = await ada.tab(app), w = await writer(host, app, 'ben', { who: 'Ben' }), id = await idBy(a, 'li.row', 'Milk');
  const eyes = await watch(a);
  await w.read(); const at = await a.evaluate(() => performance.now());
  await w.post({ type: 'setAttr', id, name: 'data-price', value: '5.25' });
  await until(async () => (await shown(a)).marks.length, { says: 'a mark' });
  await calm(a);
  const got = await eyes.read();
  assert.ok(got.last - at <= 3500, `gone after ${Math.round(got.last - at)} ms`);
  await end(a);
});

test('what your own other device does is drawn without a letter', async () => {
  const app = await doc('groceries'), a = await ada.tab(app), phone = await ada.tab(app);
  const eyes = await watch(a);
  await row(phone, 'Milk').locator('input[type=checkbox]').check();
  await until(async () => (await shown(a)).marks.length, { says: 'a mark' });
  assert.equal((await shown(a)).marks[0].rel, 'self');
  await sleep(300);
  assert.deepEqual((await eyes.read()).who, []);
  assert.equal((await shown(a)).active.length, 0, 'and it is not somebody else at work');
  await end(a, phone);
});

test('an agent is drawn in its own colour, and what it is in the middle of is marked round the edges', async () => {
  const app = await doc('bills'), a = await ada.tab(app), id = await idBy(a, 'li.row', 'Rent');
  const agent = writer(host, app, 'claude', { who: null, by: 'agent:claude' });
  await fetch(`${host.url}/presence?${agent.q({})}`, { method: 'POST', body: JSON.stringify({ ids: [id], mode: 'write' }) });
  const m = await until(async () => (await shown(a)).marks.find((x) => x.form === 'work'), { says: 'the corners' });
  assert.deepEqual([m.name, m.rel], ['Claude', 'agent']);
  await fetch(`${host.url}/presence?${agent.q({})}`, { method: 'POST', body: JSON.stringify({ ids: [], mode: 'look' }) });
  await until(async () => !(await shown(a)).marks.length, { says: 'the corners to go' });
  await agent.read(); await agent.post({ type: 'setAttr', id, name: 'data-amount', value: '1900' });
  assert.deepEqual(await until(async () => (await shown(a)).marks.map((x) => [x.form, x.name, x.rel])[0], { says: 'its change' }), ['value', 'Claude', 'agent']);
  await end(a);
});

test('six people at once are three marks at most, and take little of the screen', async () => {
  const app = await doc('groceries'), a = await ada.tab(app), eyes = await watch(a);
  const rows = await a.evaluate(() => [...document.querySelectorAll('li.row')].map((r) => [r.dataset.marbleId, r.querySelector('.t').dataset.marbleId]));
  const crowd = ['Ben', 'Cara', 'Dev', 'Eli', 'Fay', 'Gus'].map((who) => writer(host, app, who.toLowerCase(), { who }));
  await Promise.all(crowd.map((w) => w.read()));
  for (let k = 0; k < 5; k += 1) { await Promise.all(crowd.map((w, i) => { const [r, t] = rows[i % rows.length]; return i % 2 ? w.post({ type: 'setAttr', id: r, name: 'data-price', value: String(1 + k + i / 10) }) : w.post({ type: 'setText', id: t, text: `Oat milk ${'and more '.repeat(k)}${i}` }); })); await sleep(450); }
  const got = await eyes.read();
  assert.ok(got.crowd >= 2 && got.crowd <= 3, `${got.crowd} at once`);
  assert.ok(got.ink <= 1.5, `${got.ink.toFixed(2)}% of the screen`);
  assert.ok(got.cover <= 20, `covers ${Math.round(got.cover)} px² (${got.what})`);
  assert.ok((await shown(a)).active.length >= 5, 'the one control says how many there are');
  await end(a);
});

test('one press folds somebody away, and Never draws nothing at all; what they do still lands', async () => {
  const app = await doc('bills'), a = await ada.tab(app), b = await ben.tab(app);
  const pay = async (x) => { const i = row(b, 'Electricity').locator('input'); await i.fill(x); await i.press('Tab'); await a.waitForFunction((v) => [...document.querySelectorAll('li.row input')][1].value === v, x); await sleep(250); };
  await pay('101');
  await a.locator('[data-marble-people] .chip').click();
  await a.getByRole('button', { name: /Fold away Ben/ }).click();
  await a.keyboard.press('Escape');
  await calm(a);
  let eyes = await watch(a);
  await pay('102');
  assert.equal((await eyes.read()).peak, 0, 'folded away');
  await eyes.stop();
  await a.keyboard.press('Alt+KeyP');
  await a.getByRole('button', { name: /Show Ben/ }).click();
  await a.getByRole('button', { name: 'Never' }).click();
  await a.keyboard.press('Escape'); await sleep(100);
  eyes = await watch(a);
  await pay('103');
  assert.equal((await eyes.read()).layer, 0, 'never means never');
  await a.reload(); await a.waitForFunction(() => window.marbleRecords); await pay('104');
  assert.equal((await shown(a)).marks.length, 0, 'and this browser remembers it');
  await a.evaluate(() => localStorage.removeItem('marble:people'));
  await end(a, b);
});

test('a change nobody can see from here is told by the one control, which leads to it', async () => {
  const app = await doc('bills', (s) => s.replace(/<p data-marble-id="\w+" class="hint">/, (p) => `<div data-marble-id="spacer01" style="height:1500px"></div><p data-marble-id="faraway1">Pay before the first</p>${p}`));
  const a = await ada.tab(app), w = writer(host, app, 'ben', { who: 'Ben' }), eyes = await watch(a);
  await w.read(); await w.post({ type: 'setText', id: 'faraway1', text: 'Pay before the third' });
  const chip = a.locator('[data-marble-people] .chip');
  await chip.waitFor();
  assert.equal((await shown(a)).marks.length, 0, 'nothing is drawn for it here');
  assert.deepEqual((await eyes.read()).forms, []);
  await chip.click();
  await a.locator('[data-marble-panel] .link').click();
  await a.waitForFunction(() => { const r = marble.byId('faraway1').getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight; });
  await end(a);
});

test('a page that turns it off draws nothing and still keeps up', async () => {
  const app = await doc('bills', (s) => s.replace('<html ', '<html data-marble-together="off" ')), a = await ada.tab(app), w = writer(host, app, 'ben', { who: 'Ben' }), eyes = await watch(a), id = await idBy(a, 'li.row', 'Rent');
  await w.read(); await w.post({ type: 'setAttr', id, name: 'data-amount', value: '1900' });
  await a.waitForFunction(() => document.querySelector('li.row input').value === '1900');
  await sleep(300);
  assert.equal((await eyes.read()).layer, 0);
  await end(a);
});
