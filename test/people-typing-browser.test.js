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
const errors = () => assert.deepEqual([...ada.errors, ...ben.errors].filter((e) => !/WebSocket|ws:\/\//.test(e)), []);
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

// Answers that take a while, and not the same while each time: several changes
// are on their way at once, as they are on a phone or a busy computer.
const slow = (page, ms) => page.route(/\/ops\?/, async (r) => { await sleep(ms * Math.random()); await r.continue().catch(() => {}); });

for (const lag of [0, 60, 250]) {
  for (const [where, [ka, kb]] of Object.entries({ 'two ends of it': ['Control+Home', 'Control+End'], 'the same place in it': ['Control+End', 'Control+End'] })) {
    test(`a sentence with bold in it, two people at ${where}${lag ? `, answers up to ${lag} ms late` : ''}: both are in it when they leave`, async () => {
      const app = await doc('recipe'), a = await ada.tab(app), b = await ben.tab(app), w = writer(host, app, 'dee', { who: 'Dee' });
      const id = await idBy(a, '[data-marble-field="first"]');
      await w.read();
      await w.post({ type: 'setInner', id, html: 'Pat the chicken <b>dry</b> &amp; season it.' });
      await until(async () => (await b.locator(`[data-marble-id="${id}"] b`).count()) && (await a.locator(`[data-marble-id="${id}"] b`).count()), { says: 'the bold word' });
      if (lag) for (const p of [a, b]) await slow(p, lag);
      const go = async (p, key, words) => { await at(p, id).click({ position: { x: 4, y: 6 } }); await p.keyboard.press(key); await p.keyboard.type(words, { delay: 30 }); };
      const [wa, wb] = ka === kb ? [' Leave it an hour.', ' Then rest & slice.'] : ['First, ', ' Then rest & slice.'];
      await Promise.all([go(a, ka, wa), go(b, kb, wb)]);
      assert.ok((await at(a, id).textContent()).replaceAll('\u00a0', ' ').includes(wa.trim())); assert.ok((await at(b, id).textContent()).replaceAll('\u00a0', ' ').includes(wb.trim()));
      for (const p of [a, b]) await p.evaluate(() => document.activeElement.blur());
      const now = async () => (await host.read(app)).match(new RegExp(`<p[^>]*data-marble-id="${id}"[^>]*>(.*?)</p>`, 's'))[1].replaceAll('&nbsp;', ' ').replaceAll('\u00a0', ' ');
      const wants = ka === kb ? ['Pat the chicken <b>dry</b> &amp; season it. Leave it an hour. Then rest &amp; slice.', 'Pat the chicken <b>dry</b> &amp; season it. Then rest &amp; slice. Leave it an hour.'] : ['First, Pat the chicken <b>dry</b> &amp; season it. Then rest &amp; slice.'];
      let last = '';
      await until(async () => wants.includes(last = await now()), { says: 'both in the file' }).catch((e) => { throw new Error(`${e.message}: ${last}`); });
      await saved(a); await saved(b);
      await until(same(a, b), { says: 'both screens the same' });
      assert.equal(await at(a, id).getAttribute('data-marble-both'), null);
      await sleep(100); await a.close(); await b.close(); errors();
    });
  }
}

test('plain words over a slow connection, four people in one line: every word whole and nothing to choose', async () => {
  const app = await doc('bills'), cy = await person(host, 'Cy'), di = await person(host, 'Di');
  const pages = [await ada.tab(app), await ben.tab(app), await cy.tab(app), await di.tab(app)];
  for (const p of pages) await slow(p, 200);
  const id = await pages[0].evaluate(() => document.querySelector('li.row .t').dataset.marbleId), said = ['apples', 'butter', 'cheese', 'dates'];
  await Promise.all(pages.map(async (p, i) => { await at(p, id).click(); await p.keyboard.press('End'); await p.keyboard.type(` ${said[i]}`, { delay: 25 + i * 15 }); }));
  for (const p of pages) await saved(p);
  await until(same(...pages), { says: 'all four screens the same' });
  const text = await at(pages[3], id).textContent();
  assert.deepEqual(text.split(/\s+/).sort(), ['Rent', ...said].sort(), text);
  assert.equal(await at(pages[0], id).getAttribute('data-marble-both'), null);
  for (const p of pages) await p.close();
  assert.deepEqual([...cy.errors, ...di.errors], []); errors(); await cy.close(); await di.close();
});

test('the caret is behind a word somebody is still writing: it stays behind it, and what is typed there does not part it', async () => {
  const app = await doc('bills'), a = await ada.tab(app), b = await ben.tab(app), id = await a.evaluate(() => document.querySelector('li.row .t').dataset.marbleId);
  const w = writer(host, app, 'cy', { who: 'Cy' });
  const say = async (text, run) => { await w.read(); await w.post({ type: 'setText', id, text, run }); };
  await say('Rent w2', [4, 7]);
  await until(async () => (await at(a, id).textContent()) === 'Rent w2', { says: 'the beginning of the word' });
  await at(a, id).click(); await a.keyboard.press('End');
  await say('Rent w2x10', [4, 10]);
  await until(async () => (await at(a, id).textContent()) === 'Rent w2x10', { says: 'the rest of it' });
  await a.keyboard.type(' and', { delay: 20 });
  assert.equal(await at(a, id).textContent(), 'Rent w2x10 and');
  // In front of a word of theirs, and between two letters that are the same.
  await saved(a); await a.keyboard.press('Home'); await say('ww2 Rent w2x10 and', [0, 4]);
  await until(async () => /^ww2/.test(await at(a, id).textContent()), { says: 'a word in front' });
  await a.keyboard.type('x ');
  assert.equal(await at(a, id).textContent(), 'x ww2 Rent w2x10 and');
  await saved(a); await until(same(a, b), { says: 'both screens the same' });
  await a.close(); await b.close(); errors();
});
