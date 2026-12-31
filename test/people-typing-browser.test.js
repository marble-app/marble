// Several people typing in one line at the same moment: every word whole,
// nobody's caret moved, nothing to choose between, and taking your own words
// back takes nobody else's.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { sleep, startHost, until, writer } from './helpers/host.js';
import { close, idBy, person, saved, starter } from './helpers/tabs.js';

let host, ada, ben, n = 0;
before(async () => { host = await startHost(); ada = await person(host, 'Ada'); ben = await person(host, 'Ben'); });
after(async () => { await close(); await host?.end(); });
const doc = async (which) => { const name = `${which}${n += 1}`; await starter(host, name, which); return name; };
const errors = () => assert.deepEqual([...ada.errors, ...ben.errors].filter((e) => !/WebSocket/.test(e)), []);
const at = (page, id) => page.locator(`[data-marble-id="${id}"]`);
const same = (...pages) => async () => { const v = await Promise.all(pages.map((p) => p.evaluate(() => marble.source.outer(document.documentElement)))); return v.every((x) => x === v[0]); };

for (const [where, keys] of Object.entries({ 'both at the start': ['Home', 'Home'], 'one at each end': ['Home', 'End'], 'both at the end': ['End', 'End'] })) {
  for (const [words, [wa, wb]] of Object.entries({ 'different words': ['apples', 'butter'], 'words that begin the same': ['cheddar', 'cheese'] })) {
    test(`${where}, ${words}: both are whole, on both screens and in the file`, async () => {
      const app = await doc('bills'), a = await ada.tab(app), b = await ben.tab(app);
      for (const [i, bill] of ['Rent', 'Electricity', 'Internet', 'Water'].entries()) {
        const id = await a.evaluate((k) => document.querySelectorAll('li.row .t')[k].dataset.marbleId, i);
        const go = async (p, w, key) => { await at(p, id).click(); await p.keyboard.press(key); await p.keyboard.type(` ${w} `, { delay: [15, 60, 35, 90][i] }); };
        await Promise.all([go(a, wa, keys[0]), go(b, wb, keys[1])]);
        // The caret is where each of them left it: right behind their own word.
        for (const [p, w] of [[a, wa], [b, wb]]) {
          const before = await p.evaluate(() => { const s = getSelection(), r = document.createRange(); r.selectNodeContents(document.activeElement); r.setEnd(s.focusNode, s.focusOffset); return r.toString(); });
          assert.ok(before.trimEnd().endsWith(w), `${w} | "${before}"`);
        }
        await Promise.all([saved(a), saved(b)]);
        await until(same(a, b), { says: 'both screens the same' });
        const text = await at(a, id).textContent();
        assert.deepEqual(text.split(/\s+/).filter(Boolean).sort(), [wa, wb, bill].sort(), text);
        assert.ok((await host.read(app)).includes(`>${text}<`));
        assert.equal(await at(a, id).getAttribute('data-marble-both'), null);
      }
      await a.close(); await b.close(); errors();
    });
  }
}

test('taking your words back leaves what somebody wrote beside them, with undo and with Escape', async () => {
  const app = await doc('bills'), a = await ada.tab(app), b = await ben.tab(app);
  const id = await idBy(a, 'li.row .t', 'Rent');
  await at(a, id).click(); await a.keyboard.press('End'); await a.keyboard.type(' and parking', { delay: 20 });
  await at(b, id).click(); await b.keyboard.press('Home'); await b.keyboard.type('May ', { delay: 20 });
  await until(async () => (await at(a, id).textContent()) === 'May Rent and parking', { says: 'both on Ada’s screen' });
  await a.keyboard.press('Escape');
  await until(async () => (await at(b, id).textContent()) === 'May Rent', { says: 'only Ada’s gone, on Ben’s screen' });
  await at(a, id).click(); await a.keyboard.press('End'); await a.keyboard.type(' due', { delay: 20 });
  await a.evaluate(() => document.activeElement.blur()); await saved(a);
  await b.keyboard.type('and June ', { delay: 20 });
  await until(async () => (await at(a, id).textContent()) === 'May and June Rent due', { says: 'Ben’s on Ada’s screen' });
  await a.evaluate(() => marble.undo());
  await until(async () => (await at(b, id).textContent()) === 'May and June Rent', { says: 'undo took only Ada’s' });
  await a.evaluate(() => marble.redo());
  await until(async () => (await at(b, id).textContent()) === 'May and June Rent due', { says: 'and redo put it back' });
  await saved(a); await a.close(); await b.close(); errors();
});

test('a sentence with bold in it: two people at two ends of it, and both are in it when they leave', async () => {
  const app = await doc('recipe'), a = await ada.tab(app), b = await ben.tab(app), w = writer(host, app, 'dee', { who: 'Dee' });
  const id = await idBy(a, '[data-marble-field="first"]');
  await w.read();
  await w.post({ type: 'setInner', id, html: 'Pat the chicken <b>dry</b> &amp; season it.' });
  await until(async () => (await b.locator(`[data-marble-id="${id}"] b`).count()) && (await a.locator(`[data-marble-id="${id}"] b`).count()), { says: 'the bold word' });
  const go = async (p, key, words) => { await at(p, id).click({ position: { x: 4, y: 6 } }); await p.keyboard.press(key); await p.keyboard.type(words, { delay: 30 }); };
  await Promise.all([go(a, 'Control+Home', 'First, '), go(b, 'Control+End', ' Then rest & slice.')]);
  assert.match(await at(a, id).innerText(), /First, Pat/); assert.match(await at(b, id).innerText(), /Then rest & slice\./);
  for (const p of [a, b]) await p.evaluate(() => document.activeElement.blur());
  await until(async () => (await host.read(app)).includes('First, Pat the chicken <b>dry</b> &amp; season it. Then rest &amp; slice.</p>'), { says: `both in the file: ${(await host.read(app)).match(/Pat the chicken.{0,200}/)}` });
  await until(same(a, b), { says: 'both screens the same' });
  await sleep(100); await a.close(); await b.close(); errors();
});
