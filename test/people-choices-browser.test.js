// Two answers to one thing: both are there, the choice is where they differ, what
// each comes to is shown before it is made, and what is shown is what happens.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { sleep, startHost, until, writer } from './helpers/host.js';
import { ENGINE, close, idBy, labelButton, person, saved, shown, starter } from './helpers/tabs.js';
import { apart, seen, watch } from './helpers/eyes.js';

let host, ada, ben, finger, n = 0;
before(async () => { host = await startHost(); ada = await person(host, 'Ada'); ben = await person(host, 'Ben'); finger = await person(host, 'Ada', { width: 390, height: 760, touch: true }); });
after(async () => { await close(); await host?.end(); });
const end = async (...pages) => { for (const p of pages) await p.close(); assert.deepEqual([...ada.errors, ...ben.errors, ...finger.errors].filter((e) => !/WebSocket|ws:\/\//.test(e)), []); };
const layer = (page) => page.locator('[data-marble-people]');
const row = (p, text) => p.locator('li.row', { hasText: text });
const both = async (app) => (await host.read(app)).includes('data-marble-both=');

// Two people who had the same page in front of them, and did two things to it.
const CASES = {
  'an amount': { page: 'bills', async ids(p) { return { it: await idBy(p, 'li.row', 'Water') }; }, one: ({ it }) => ({ type: 'setAttr', id: it, name: 'data-amount', value: '52' }), two: ({ it }) => ({ type: 'setAttr', id: it, name: 'data-amount', value: '45' }), offers: ['$45', 'Keep $52'] },
  'who paid': { page: 'bills', async ids(p) { return { it: await idBy(p, 'li.row', 'Rent') }; }, one: ({ it }) => ({ type: 'setAttr', id: it, name: 'data-paid-by', value: 'sam' }), two: ({ it }) => ({ type: 'setAttr', id: it, name: 'data-paid-by', value: null }), offers: ['empty', 'Keep Sam'] },
  'a name': { page: 'groceries', async ids(p) { return { it: await p.evaluate(() => document.querySelector('li.row .t').dataset.marbleId) }; }, one: ({ it }) => ({ type: 'setText', id: it, text: 'Oat milk' }), two: ({ it }) => ({ type: 'setText', id: it, text: 'Soy drink' }), offers: ['Soy drink', 'Keep this', 'Keep both'] },
  'a sentence with bold in it': { page: 'recipe', async ids(p) { return { it: await p.evaluate(() => document.querySelector('p[data-marble-field=second]').dataset.marbleId) }; }, one: ({ it }) => ({ type: 'setInner', id: it, html: 'Slice the <b>onion</b> thin and warm the tortillas.' }), two: ({ it }) => ({ type: 'setInner', id: it, html: 'Skip the onion and grill <i>two peppers</i> with corn.' }), offers: ['Use Cara’s', 'Keep this'] },
  'where a bill goes': { page: 'bills', async ids(p) { return { it: await idBy(p, 'li.row', 'Rent'), list: await p.evaluate(() => document.querySelector('ul.rows').dataset.marbleId), water: await idBy(p, 'li.row', 'Water'), net: await idBy(p, 'li.row', 'Internet') }; }, one: ({ it, list, net }) => ({ type: 'move', id: it, parentId: list, beforeId: net }), two: ({ it, list }) => ({ type: 'move', id: it, parentId: list, beforeId: null }), offers: ['Put it where Cara did', 'Keep it here'] },
  'something removed that somebody was changing': { page: 'bills', async ids(p) { return { it: await idBy(p, 'li.row', 'Internet') }; }, one: ({ it }) => ({ type: 'setAttr', id: it, name: 'data-amount', value: '75' }), two: ({ it }) => ({ type: 'remove', id: it }), offers: ['Remove it', 'Keep it'] },
  'somebody removed whom a bill needs': { page: 'bills', async ids(p) { return { it: await idBy(p, 'li.row', 'Rent'), sam: await p.evaluate(() => document.querySelector('[data-marble-key=sam]').dataset.marbleId) }; }, one: ({ it }) => ({ type: 'setAttr', id: it, name: 'data-paid-by', value: 'sam' }), two: ({ sam }) => ({ type: 'remove', id: sam }), offers: ['Remove it', 'Keep it'] },
};
async function clash(which) {
  const c = CASES[which], app = `${c.page}${n += 1}`;
  await starter(host, app, c.page);
  const a = await ada.tab(app), id = await c.ids(a), first = writer(host, app, 'ben', { who: 'Ben' }), second = writer(host, app, 'cara', { who: 'Cara' });
  await first.read(); await second.read();
  await first.post(c.one(id)); await second.post(c.two(id));
  await until(async () => (await shown(a)).labels.some((l) => l.key.startsWith('both ') && l.seen), { says: 'the choice' });
  return { a, app, id };
}
// Opens the choice when it is folded, and answers with how many presses it took.
async function opened(a) {
  const tag = layer(a).locator('.tag button');
  if (!(await tag.count())) return 0;
  await tag.click();
  await layer(a).locator('.lab:not(.tag):not(.bar) button').first().waitFor();
  return 1;
}
for (const which of Object.keys(CASES)) {
  test(`${which}: every answer shows what it comes to, that is what a press gives, and it goes back in one step`, async () => {
    for (const words of CASES[which].offers) {
      const { a, app } = await clash(which);
      const was = await seen(a), kept = await host.read(app);
      const presses = await opened(a) + 1;
      assert.ok(presses <= 2, `${presses} presses`);
      const b = labelButton(a, words).first();
      await b.hover();
      const fore = await until(() => seen(a, true), { says: `what ${words} comes to` });
      await sleep(80);
      assert.deepEqual(apart(await seen(a), was), [], 'looking changes nothing on the page');
      assert.equal(await host.read(app), kept, 'nor in the file');
      // What came of it is in view, and the label is not over it.
      const over = await a.evaluate(() => {
        const root = document.querySelector('[data-marble-people]').shadowRoot, on = root.querySelector('button.on').getBoundingClientRect(), lab = root.querySelector('button.on').closest('.lab');
        const marked = [...document.querySelector('[data-marble-preview]').shadowRoot.querySelectorAll('ins.marble-new, .marble-lit, i.gap')], lit = marked.filter((e) => !e.matches('li, p')).map((e) => e.getBoundingClientRect());
        const box = lab.classList.contains('thin') ? on : lab.getBoundingClientRect();
        return { n: marked.length, at: lit.map((r) => [r.x, r.y, r.width, r.height].map(Math.round).join()), px: lit.reduce((s, r) => s + Math.max(0, Math.min(r.right, box.right) - Math.max(r.left, box.left)) * Math.max(0, Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top)), 0), seen: lit.every((r) => r.top >= 0 && r.bottom <= innerHeight) };
      });
      if (!/Keep (this|it|\$|Sam)/.test(words)) assert.ok(over.n > 0, 'and what came of it is marked');
      assert.ok(over.px <= 20 && over.seen, `the label covers ${Math.round(over.px)} px² of what came of it, which is at ${over.at.join(' and ')}`);
      await b.click();
      await until(async () => !(await both(app)), { says: 'the choice to be made in the file' });
      await saved(a); await a.mouse.move(5, 5);
      await a.waitForFunction(() => !document.querySelector('[data-marble-preview]')); await sleep(120);
      const now = await seen(a);
      assert.deepEqual(apart(fore, now), [], `${words}: what was shown is what happened`);
      // It is a change of its own, with a name, and one step back.
      const last = (await a.evaluate(() => marble.changes({}))).at(0);
      assert.match(last.note, /two answers|removed|left it open/i); assert.equal(last.who, 'Ada');
      await a.evaluate((c) => marble.takeBack(c), last);
      await until(() => both(app), { says: 'both answers back' });
      await until(async () => !apart(await seen(a), was).length, { says: `the page as it was: ${apart(await seen(a), was)}` });
      await end(a);
    }
  });
}

test('words written in something the document no longer has can be put back, or left out', async () => {
  for (const words of ['Put it back', 'Leave it out']) {
    const app = `bills${n += 1}`;
    await starter(host, app, 'bills');
    // Written so long ago, away from the host, that nothing is known of where.
    const a = await ada.tab(app), w = writer(host, app, 'x', { who: 'Ben' });
    await w.read(); await w.post({ type: 'setText', id: 'longgone1', text: 'due on the first, by transfer' });
    await until(() => both(app), { says: 'both to be kept' });
    await until(async () => (await shown(a)).labels.some((l) => l.key.startsWith('both ') && l.seen), { says: 'the choice' });
    await opened(a);
    await labelButton(a, words).hover();
    const fore = await until(() => seen(a, true), { says: 'the result' });
    await labelButton(a, words).click();
    await until(async () => !(await both(app)), { says: 'the choice in the file' }); await saved(a); await a.mouse.move(5, 5); await sleep(150);
    assert.equal((await host.read(app)).includes('by transfer'), words === 'Put it back');
    const now = await seen(a), ids = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [/^(el0|spacer)/.test(k) ? k : `new ${v.says}`, v]));
    assert.deepEqual(apart(ids(fore), ids(now)), []);
    await end(a);
  }
});

test('your own answer that came second is offered in full, and somebody else’s two are a small sign', async () => {
  const app = `bills${n += 1}`;
  await starter(host, app, 'bills');
  const a = await ada.tab(app), b = await ben.tab(app), eyes = await watch(b);
  const pay = async (p, x) => { const i = row(p, 'Water').locator('input'); await i.fill(x); await i.press('Tab'); };
  await ada.ctx.setOffline(true); await pay(a, '52');
  await pay(b, '45'); await saved(b);
  await ada.ctx.setOffline(false);
  await until(async () => (await shown(a)).labels.some((l) => /Use yours: \$52/.test(l.words) && /Keep \$45/.test(l.words)), { says: 'Ada’s own answer' });
  const theirs = await until(async () => (await shown(b)).labels.find((l) => l.key.startsWith('both ')), { says: 'the sign on Ben’s' });
  assert.match(theirs.words, /^A\s*2$/);
  assert.equal(await row(b, 'Water').locator('input').inputValue(), '45', 'the one that landed first is in effect on both');
  await labelButton(a, 'Use yours').click();
  await b.waitForFunction(() => [...document.querySelectorAll('li.row input')].at(-1).value === '52');
  await until(async () => !(await shown(b)).labels.some((l) => l.key.startsWith('both ')), { says: 'the sign to go on Ben’s too' });
  assert.ok((await eyes.read()).cover <= 20);
  await end(a, b);
});

test('something taken out while the page was away, that somebody has written in since, comes back, and the page goes on hearing', async () => {
  const app = `groceries${n += 1}`;
  await starter(host, app, 'groceries');
  const a = await ada.tab(app), b = await ben.tab(app), it = await a.evaluate(() => { const r = document.querySelector('li.row'); return { row: r.dataset.marbleId, words: r.querySelector('.t').dataset.marbleId }; });
  const w = writer(host, app, 'cara', { who: 'Cara' }); await w.read();
  await b.evaluate(() => document.activeElement?.blur());
  await ben.ctx.setOffline(true);
  await b.evaluate(({ row }) => { const op = { type: 'remove', id: row }; marble.apply(op); marble.op(op); }, it);
  await w.post({ type: 'setText', id: it.words, text: 'Oat milk, two' });
  await ben.ctx.setOffline(false);
  await b.waitForFunction((id) => marble.byId(id)?.textContent.trim() === 'Oat milk, two', it.words, { timeout: 15000 });
  await w.read(); await w.post({ type: 'setText', id: it.words, text: 'Oat milk, three' });
  await b.waitForFunction((id) => marble.byId(id)?.textContent.trim() === 'Oat milk, three', it.words, { timeout: 15000 });
  await end(a, b);
});

test('what was done here just before somebody else’s change was heard of is not taken for an answer to it', async () => {
  const app = `groceries${n += 1}`;
  await starter(host, app, 'groceries');
  const a = await ada.tab(app), it = await a.evaluate(() => { const r = document.querySelector('li.row'); return { row: r.dataset.marbleId, words: r.querySelector('.t').dataset.marbleId }; });
  const w = writer(host, app, 'cara', { who: 'Cara' }); await w.read();
  await a.evaluate(() => document.activeElement?.blur());
  // Taken out in the moment between theirs landing in the file and being heard of here.
  await a.evaluate(({ row }) => { window.__row = row; }, it);
  await Promise.all([w.post({ type: 'setText', id: it.words, text: 'Oat milk, two' }), a.evaluate(async () => { const v = marble.status.v; for (let i = 0; i < 2000 && marble.status.v === v && !window.__did; i += 1) { await new Promise((r) => setTimeout(r, 1)); if (i === 2) { window.__did = true; const op = { type: 'remove', id: window.__row }; marble.apply(op); marble.op(op); } } })]);
  await a.waitForFunction((id) => marble.byId(id)?.textContent.trim() === 'Oat milk, two', it.words, { timeout: 15000 });
  await end(a);
});

test('keyboard: moving to an answer shows it, Enter takes it, and the caret is not taken by any of it', async () => {
  const { a, app } = await clash('an amount');
  await layer(a).locator('.tag button').focus();
  await a.keyboard.press('Enter');
  await layer(a).locator('.lab:not(.tag):not(.bar) button').first().waitFor();
  assert.equal(await a.evaluate(() => document.querySelector('[data-marble-people]').shadowRoot.activeElement?.textContent.includes('$45')), true, 'the first answer has the keys');
  await a.keyboard.press('Tab'); await a.keyboard.press('Shift+Tab');
  const fore = await until(() => seen(a, true), { says: 'what it comes to' });
  await a.keyboard.press('Enter');
  await until(async () => !(await both(app)), { says: 'the choice' }); await sleep(150);
  assert.deepEqual(apart(fore, await seen(a)), []);
  await end(a);
});

test('a finger: holding shows it, sliding off leaves it, letting go takes it', async () => {
  const app = `bills${n += 1}`;
  await starter(host, app, 'bills');
  const a = await finger.tab(app), it = await idBy(a, 'li.row', 'Water'), x = writer(host, app, 'ben', { who: 'Ben' }), y = writer(host, app, 'cara', { who: 'Cara' });
  await x.read(); await y.read();
  await x.post({ type: 'setAttr', id: it, name: 'data-amount', value: '52' }); await y.post({ type: 'setAttr', id: it, name: 'data-amount', value: '45' });
  const tag = layer(a).locator('.tag button');
  await tag.waitFor(); await tag.tap();
  const b = labelButton(a, '$45'); await b.waitFor();
  // Only Chromium can be told to hold a finger down; elsewhere the page is sent
  // the events a held finger makes.
  const at = await b.boundingBox(), cdp = ENGINE === 'chromium' ? await finger.ctx.newCDPSession(a) : null;
  const touch = (type, x_, y_) => (cdp ? cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x_, y: y_ }] })
    : b.evaluate((n, [t, x, y]) => n.dispatchEvent(new PointerEvent({ touchStart: 'pointerdown', touchMove: 'pointermove', touchEnd: 'pointerup' }[t], { bubbles: true, composed: true, pointerType: 'touch', pointerId: 7, clientX: x ?? 0, clientY: y ?? 0 })), [type, x_, y_]));
  const mid = [at.x + at.width / 2, at.y + at.height / 2];
  await touch('touchStart', ...mid);
  const fore = await until(() => seen(a, true), { says: 'what it comes to, while held' });
  await touch('touchMove', mid[0] + 10, mid[1] + 160); await touch('touchEnd');
  await a.waitForFunction(() => !document.querySelector('[data-marble-preview]'));
  await sleep(200);
  assert.ok(await both(app), 'sliding off is not an answer');
  await b.tap();
  await until(async () => !(await both(app)), { says: 'the choice' }); await sleep(150);
  assert.deepEqual(apart(fore, await seen(a)), []);
  await end(a);
});

test('a preview keeps up with the page under it, and goes when its choice is gone', async () => {
  const { a, app, id } = await clash('an amount');
  await opened(a);
  await labelButton(a, '$45').hover();
  await until(() => seen(a, true), { says: 'the preview' });
  const w = writer(host, app, 'dev', { who: 'Dev' }), rent = await idBy(a, 'li.row', 'Rent');
  await w.read(); await w.post({ type: 'setAttr', id: rent, name: 'data-amount', value: '1700' });
  await until(async () => (await seen(a, true))?.[rent]?.says && Object.values(await seen(a, true)).some((x) => x.value === '1700'), { says: 'the other change in the preview' });
  assert.ok(Object.values(await seen(a, true)).some((x) => x.value === '45'), 'and still the answer pointed at');
  const both_ = await a.evaluate((i) => marble.byId(i).getAttribute('data-marble-both'), id.it);
  assert.ok(both_);
  await w.post({ type: 'setAttr', id: id.it, name: 'data-marble-both', value: null });
  await a.waitForFunction(() => !document.querySelector('[data-marble-preview]') && !document.querySelector('[data-marble-people]')?.shadowRoot.querySelector('.lab:not(.bar)'));
  await end(a);
});

test('one press that set three things and broke a rule with another is one answer, and its item is where it says it is', async () => {
  const RT = await (await import('node:fs/promises')).readFile(new URL('../lib/records/marble-records.js', import.meta.url), 'utf8');
  const party = (id, name) => `<li data-marble-id="${id}" data-marble-key="${id}" data-marble-part="party { name: words; state: waiting | seated; at: string; turn: number; do seat: at = 'corner', turn = 90, state = seated }" data-state="waiting"><b data-marble-id="${id}n" data-marble-field="name">${name}</b> <button data-marble-id="${id}b" data-marble-do="seat">Seat</button></li>`;
  const app = `seats${n += 1}`, rule = 'Somebody is already sitting there';
  await host.make(app, `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">Seats</title></head><body data-marble-id="b"><main data-marble-id="m" data-marble-part="room { parties: list of party; must: count(parties where state = seated) <= 1 '${rule}' }" style="padding:40px 200px"><h2 data-marble-id="h1">Waiting</h2><ul data-marble-id="w" data-marble-field="parties where state = waiting">${party('p1', 'Okafor')}${party('p2', 'Lindqvist')}${party('p3', 'Imai')}</ul><h2 data-marble-id="h2">Seated</h2><ul data-marble-id="s" data-marble-field="parties where state = seated"></ul></main><script data-marble-id="rt">${RT}</script></body></html>`);
  const a = await ada.tab(app), b = await ben.tab(app), inside = (p, id) => p.evaluate((i) => [...marble.byId(i).children].map((e) => e.dataset.marbleId).filter(Boolean), id);
  await ada.ctx.setOffline(true); await ben.ctx.setOffline(true);
  await a.click('[data-marble-id="p1b"]'); await b.click('[data-marble-id="p2b"]');
  await ada.ctx.setOffline(false); await saved(a);
  await ben.ctx.setOffline(false); await saved(b);
  for (const p of [a, b]) await until(async () => (await inside(p, 's')).join() === 'p1' && (await inside(p, 'w')).join() === 'p2,p3', { says: 'both pages to have one at the table' });
  await until(async () => (await shown(b)).labels.some((l) => l.key.startsWith('both p2') && l.seen), { says: 'the answer to be there' });
  await opened(b);
  const said = await layer(b).locator('.lab:not(.bar)').innerText();
  assert.match(said, new RegExp(rule)); assert.match(said, /corner, 90, Seated/); assert.equal(await layer(b).locator('.lab:not(.bar) button').count(), 2, said);
  // The table is free again: the whole press is taken, with its place.
  await a.evaluate(() => { const ops = [{ type: 'remove', id: 'p1' }]; ops.forEach((o) => marble.apply(o)); marble.op(ops[0]); }); await saved(a);
  await until(async () => (await inside(b, 's')).length === 0, { says: 'the table to be free' });
  await labelButton(b, 'corner').first().click(); await saved(b);
  for (const p of [a, b]) await until(async () => (await inside(p, 's')).join() === 'p2', { says: 'the second to be seated' });
  assert.equal(await both(app), false);
  assert.match(await host.read(app), /data-marble-id="p2"[^>]*data-state="seated"|data-state="seated"[^>]*data-marble-id="p2"/);
  await end(a, b);
});

test('two lists for one thing: one choice, and the state and the list it is in go together', async () => {
  const RT = await (await import('node:fs/promises')).readFile(new URL('../lib/records/marble-records.js', import.meta.url), 'utf8');
  const list = (id, state, inside = '') => `<h2 data-marble-id="${id}h">${state}</h2><ul data-marble-id="${id}" data-marble-field="books where state = ${state}">${inside}</ul>`, app = `shelf${n += 1}`;
  await host.make(app, `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">Shelf</title></head><body data-marble-id="b"><main data-marble-id="m" data-marble-part="shelf { books: list of book }" style="padding:40px 200px">${list('n', 'next', `<li data-marble-id="b1" data-marble-key="b1" data-marble-part="book { name: words; state: next | reading | done; do start: state = reading; do finish: state = done }" data-state="next"><b data-marble-id="b1n" data-marble-field="name">Bread Before Dawn</b> <button data-marble-id="st" data-marble-do="start">Start</button> <button data-marble-id="fi" data-marble-do="finish">Finish</button></li>`)}${list('r', 'reading')}${list('d', 'done')}</main><script data-marble-id="rt">${RT}</script></body></html>`);
  const a = await ada.tab(app), b = await ben.tab(app), where = (p) => p.evaluate(() => marble.byId('b1').parentElement.dataset.marbleId);
  await ada.ctx.setOffline(true); await ben.ctx.setOffline(true);
  await a.click('[data-marble-id="st"]'); await b.click('[data-marble-id="fi"]');
  await ada.ctx.setOffline(false); await saved(a); await ben.ctx.setOffline(false); await saved(b);
  for (const p of [a, b]) await until(async () => (await where(p)) === 'r', { says: 'the first to stand' });
  await until(async () => (await shown(b)).labels.some((l) => l.key.startsWith('both b1') && l.seen), { says: 'the choice' });
  await opened(b);
  assert.equal(await layer(b).locator('.lab:not(.bar) button').count(), 2, await layer(b).locator('.lab:not(.bar)').innerText());
  await labelButton(b, 'Done').first().click(); await saved(b);
  for (const p of [a, b]) await until(async () => (await where(p)) === 'd', { says: 'it to be with the finished ones' });
  assert.equal(await both(app), false); assert.match(await host.read(app), /data-state="done"/);
  await end(a, b);
});
