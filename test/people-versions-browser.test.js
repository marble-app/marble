// A version of your own, a part you hold, and what has changed: each kept apart
// for as long as somebody wants it, said on the page, and exact when it is
// brought together or taken back.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { sleep, startHost, until, writer } from './helpers/host.js';
import { close, idBy, labelButton, person, saved, shown, starter } from './helpers/tabs.js';
import { apart, seen } from './helpers/eyes.js';

let host, ada, ben, finger, n = 0;
before(async () => { host = await startHost({ MARBLE_TOGETHER_TICK: '200' }); ada = await person(host, 'Ada'); ben = await person(host, 'Ben'); finger = await person(host, 'Ada', { width: 390, height: 760, touch: true }); });
after(async () => { await close(); await host?.end(); });
const end = async (...pages) => { for (const p of pages) await p.close(); assert.deepEqual([...ada.errors, ...ben.errors, ...finger.errors].filter((e) => !/WebSocket|ws:\/\//.test(e)), []); };
const doc = async (which) => { const app = `${which}${n += 1}`; await starter(host, app, which); return app; };
const row = (p, text) => p.locator('li.row', { hasText: text });
const layer = (p) => p.locator('[data-marble-people]');
const panel = (p) => p.locator('[data-marble-panel]');
const pay = async (p, text, x) => { const i = row(p, text).locator('input[type=number]'); await i.fill(x); await i.press('Tab'); };
const paid = (p, text) => row(p, text).locator('input[type=number]').inputValue();
const label = (p, re) => until(async () => (await shown(p)).labels.find((l) => re.test(l.words) && l.seen), { says: `a label like ${re}` });
const same = (p, q) => until(async () => !apart(await seen(p), await seen(q)).length, { says: 'both pages to be the same' }).catch(async () => assert.deepEqual(apart(await seen(p), await seen(q)), []));
// Points at a button, presses it, and holds what was shown against what came.
async function press(p, words, { settled = 400 } = {}) {
  const b = labelButton(p, words).first();
  await b.hover();
  const fore = await until(() => seen(p, true), { says: `what ${words} comes to` });
  await sleep(100);
  await b.click(); await p.mouse.move(5, 5); await sleep(settled);
  const now = await seen(p);
  assert.deepEqual(apart(fore, now), [], `${words}: what was shown is what happened`);
}
async function onlyMe(p) {
  await p.keyboard.press('Alt+KeyP');
  await p.getByRole('switch', { name: /Keep my changes to myself/ }).check();
  await until(async () => (await p.evaluate(() => marble.together.state.own?.kind)) === 'mine', { says: 'a version of their own' });
  await p.keyboard.press('Escape');
}

test('only me: one switch, nothing of yours leaves, theirs still comes, and every total that differs says so', async () => {
  const app = await doc('bills'), a = await ada.tab(app), b = await ben.tab(app), was = await seen(b);
  await onlyMe(a);
  await label(a, /Only you see your changes/);
  await pay(a, 'Electricity', '200');
  await sleep(400);
  assert.deepEqual(apart(await seen(b), was), [], 'nothing changed for Ben');
  assert.ok(!(await host.read(app)).includes('data-amount="200"'));
  // Every number shown that is not everyone's says what theirs is.
  const off = async () => { const x = await seen(a), y = await seen(b), told = (await shown(a)).labels.filter((l) => l.key.startsWith('else ')).map((l) => [l.key.slice(5), l.words]); return { off: Object.keys(x).filter((id) => x[id].says !== y[id]?.says && /^\$[\d,.]+$/.test(x[id].says)).map((id) => [id, `Everyone sees ${y[id].says}`]).sort(), told: told.sort() }; };
  await until(async () => { const o = await off(); return o.off.length && JSON.stringify(o.off) === JSON.stringify(o.told); }, { says: 'every number to say so' }).catch(async () => { const o = await off(); assert.deepEqual(o.told, o.off); });
  await pay(b, 'Internet', '75');
  await until(async () => await paid(a, 'Internet') === '75', { says: 'Ben’s change on Ada’s' });
  assert.equal(await paid(a, 'Electricity'), '200', 'and Ada’s own is as it was');
  await press(a, 'Share');
  await same(a, b);
  assert.equal(await paid(b, 'Electricity'), '200'); assert.equal(await paid(b, 'Internet'), '75');
  await until(async () => !(await shown(a)).labels.some((l) => /^else |Only you/.test(`${l.key} ${l.words}`)), { says: 'the signs to go' });
  await end(a, b);
});

test('use everyone’s: shown first, then the page is what everybody has', async () => {
  const app = await doc('groceries'), a = await ada.tab(app), b = await ben.tab(app);
  await onlyMe(a);
  await row(a, 'Milk').locator('input[type=checkbox]').check(); await pay(a, 'Eggs', '9');
  await row(a, 'Bananas').locator('.t').click(); await a.keyboard.press('End'); await a.keyboard.type(', green'); await a.keyboard.press('Tab');
  await saved(a); await sleep(600);
  await press(a, 'Use everyone', { settled: 700 });
  await same(a, b);
  assert.ok(!(await host.read(app)).includes('green'));
  await end(a, b);
});

test('merging loses nothing: what both wrote is in the page, or there as two answers', async () => {
  const app = await doc('groceries'), a = await ada.tab(app), b = await ben.tab(app);
  await onlyMe(a);
  const write = async (p, text, more) => { await row(p, text).locator('.t').click(); await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type(more); await p.keyboard.press('Tab'); };
  await write(a, 'Milk', 'Oat milk'); await pay(a, 'Coffee', '12'); await row(a, 'Eggs').locator('input[type=checkbox]').check(); await saved(a);
  await write(b, 'Milk', 'Goat kefir'); await pay(b, 'Eggs', '5'); await write(b, 'Bananas', 'Ripe bananas'); await saved(b);
  await until(async () => /Ripe bananas/.test(await a.locator('ul.rows').innerText()), { says: 'Ben’s other change on Ada’s' });
  await sleep(300);
  await labelButton(a, 'Share').click();
  await until(async () => !(await a.evaluate(() => marble.together.state.own)), { says: 'to be shared' });
  await same(a, b);
  const file = await host.read(app);
  for (const x of ['Oat milk', 'Goat kefir', 'Ripe bananas', 'data-price="12"', 'data-price="5"']) assert.ok(file.includes(x), `${x} is there`);
  assert.equal(await row(b, 'Eggs').locator('input[type=checkbox]').isChecked(), true);
  await end(a, b);
});

test('a part of the page: one sweep holds it, nothing in it changes under you, and what others do there is offered', async () => {
  const app = await doc('bills'), a = await ada.tab(app), b = await ben.tab(app);
  await a.keyboard.press('Alt+KeyP');
  await a.getByRole('button', { name: 'Pick a part only you change' }).click();
  const p = await row(a, 'Electricity').boundingBox(), q = await row(a, 'Internet').boundingBox();
  await a.mouse.move(p.x + 150, p.y + 20); await a.mouse.down(); await a.mouse.move(q.x + 220, q.y + 22, { steps: 5 }); await a.mouse.up();
  const area = await until(() => a.evaluate(() => marble.together.state.areas[0]), { says: 'the part to be held' });
  assert.deepEqual(area.ids, [await idBy(a, 'li.row', 'Electricity'), await idBy(a, 'li.row', 'Internet')], 'just what was swept, at the first go');
  await label(a, /You are working on “Electricity and Internet”/);
  await label(b, /Ada is working on this/);
  // Ben carries on: it is his version, his page shows it, hers does not.
  const was = await seen(a);
  await pay(b, 'Electricity', '200'); await pay(b, 'Internet', '75');
  await label(b, /Your changes are a version of your own|Offered to Ada/);
  assert.equal(await paid(b, 'Electricity'), '200');
  await pay(b, 'Rent', '1900'); // outside it, and live as ever
  await until(async () => await paid(a, 'Rent') === '1900', { says: 'the change outside it' });
  assert.equal(await paid(a, 'Electricity'), was[area.ids[0]] && '96'); assert.equal(await paid(a, 'Internet'), '60');
  // Offered by itself a little after he leaves off.
  await b.locator('h1').click();
  await label(a, /Ben changed 2 things here/);
  // One of them, looked at and taken in.
  await labelButton(a, 'See each').click();
  await panel(a).locator('li').first().getByRole('button', { name: 'Take in' }).click();
  await until(async () => await paid(a, 'Electricity') === '200', { says: 'the first one in' });
  assert.equal(await paid(a, 'Internet'), '60', 'and only that one');
  await a.keyboard.press('Escape');
  await label(a, /Ben changed one thing here/);
  await press(a, 'Take in', { settled: 700 });
  await same(a, b);
  await labelButton(a, 'Done').click();
  await until(async () => !(await shown(b)).labels.some((l) => /Ada is working/.test(l.words)), { says: 'the part to be everyone’s again' });
  await end(a, b);
});

test('leaving a version out tells its writer, whose words are still theirs to keep or drop', async () => {
  const app = await doc('bills'), a = await ada.tab(app), b = await ben.tab(app), id = await idBy(a, 'li.row', 'Rent');
  await a.evaluate((i) => marbleRecords.people.hold([marble.byId(i)]), id);
  await label(b, /Ada is working on this/);
  await pay(b, 'Rent', '1500'); await b.locator('h1').click();
  await label(a, /Ben changed one thing here/);
  await press(a, 'Leave out');
  assert.equal(await paid(a, 'Rent'), '1850');
  await label(b, /Ada left your changes out/);
  assert.equal(await paid(b, 'Rent'), '1500', 'nothing is taken from Ben');
  await press(b, 'Use Ada', { settled: 700 });
  await same(a, b);
  await end(a, b);
});

test('the part is pulled over more of the page, with the pointer and with the keys', async () => {
  const app = await doc('groceries'), a = await ada.tab(app), ids = await a.evaluate(() => [...document.querySelectorAll('li.row')].map((x) => x.dataset.marbleId));
  await a.evaluate((i) => marbleRecords.people.hold([marble.byId(i)]), ids[1]);
  const held = () => a.evaluate(() => marble.together.state.areas[0]?.ids), foot = layer(a).getByRole('slider', { name: 'End of your part' }), head = layer(a).getByRole('slider', { name: 'Start of your part' });
  await foot.waitFor();
  const g = await foot.boundingBox(), to = await a.locator(`[data-marble-id="${ids[3]}"]`).boundingBox();
  await a.mouse.move(g.x + 22, g.y + 7); await a.mouse.down(); await a.mouse.move(g.x + 22, to.y + to.height / 2, { steps: 6 }); await a.mouse.up();
  await until(async () => JSON.stringify(await held()) === JSON.stringify(ids.slice(1, 4)), { says: 'three rows' }).catch(async () => assert.deepEqual(await held(), ids.slice(1, 4)));
  await head.focus(); await a.keyboard.press('ArrowUp');
  await until(async () => (await held()).length === 4, { says: 'one more at the start' });
  await foot.focus(); await a.keyboard.press('ArrowUp');
  await until(async () => JSON.stringify(await held()) === JSON.stringify(ids.slice(0, 3)), { says: 'one less at the end' });
  // The keys stay on it, so the next press goes on from there.
  await a.keyboard.press('ArrowUp');
  await until(async () => JSON.stringify(await held()) === JSON.stringify(ids.slice(0, 2)), { says: 'and one less again' });
  // Presses faster than the answers: each one counts.
  await a.route('**/together?**', async (r) => { await new Promise((f) => setTimeout(f, 150)); await r.continue(); });
  for (let k = 0; k < 3; k++) await a.keyboard.press('ArrowDown');
  await a.keyboard.press('ArrowUp');
  await until(async () => JSON.stringify(await held()) === JSON.stringify(ids.slice(0, 4)), { says: 'three more and one less, pressed quickly' }).catch(async () => assert.deepEqual(await held(), ids.slice(0, 4)));
  await a.unroute('**/together?**');
  await end(a);
});

test('a finger picks a part, and Escape or Cancel leaves the tool', async () => {
  const app = await doc('groceries'), a = await finger.tab(app);
  await a.evaluate(() => marbleRecords.people.aim(true));
  await label(a, /Press a thing, or sweep over several/);
  await labelButton(a, 'Cancel').tap();
  await until(async () => !(await layer(a).locator('.aim').count()), { says: 'the tool to go' });
  await a.evaluate(() => marbleRecords.people.aim(true));
  const r = await row(a, 'Eggs').boundingBox();
  await a.touchscreen.tap(r.x + 120, r.y + r.height / 2);
  await until(async () => (await a.evaluate(() => marble.together.state.areas[0]?.ids.length)) === 1, { says: 'the row to be held' });
  await end(a);
});

test('an agent works in a part of its own, and what a person does there is offered to it, and back', async () => {
  const app = await doc('bills'), a = await ada.tab(app), id = await idBy(a, 'li.row', 'Rent'), agent = writer(host, app, 'claude', { who: null, by: 'agent:claude' });
  await agent.ask('hold', { ids: [id], label: 'Rent' });
  await label(a, /Claude is working on this/);
  await pay(a, 'Rent', '1700'); await a.locator('h1').click();
  const state = await until(async () => { const s = await agent.state(); return s.drafts.find((d) => d.offered) && s; }, { says: 'the offer to reach the agent' });
  assert.ok(!(await host.read(app)).includes('data-amount="1700"'));
  await agent.ask('take', { draft: state.drafts[0].id });
  await until(async () => (await host.read(app)).includes('data-amount="1700"'), { says: 'it to be taken in' });
  await end(a);
});
