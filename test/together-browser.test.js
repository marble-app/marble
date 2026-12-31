// The page's half of working together, in real tabs on a real host: what lands
// while somebody types, what waits, what stays where it is, and going into a
// version of your own and out of it without the page being loaded again.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { sleep, startHost, until, writer } from './helpers/host.js';
import { close, el, person, saved, words } from './helpers/tabs.js';

const page = (body, { shows = true, css = '' } = {}) => `<!doctype html>
<html lang="en" data-marble="1" data-marble-id="html0001"><head data-marble-id="head0001"><title data-marble-id="title001">Trip</title><style data-marble-id="style001">body{margin:0 auto;max-width:600px;font:16px/24px sans-serif}p{margin:0 0 8px;min-height:24px}${css}</style></head>
<body data-marble-id="body0001">${body}
<script data-marble-id="script01">
  addEventListener('marble:ready', () => {
  marble.pageOnly('contenteditable');
  ${shows ? 'marble.together.shows = true;' : ''}
  marble.register((root) => { for (const e of [root, ...root.querySelectorAll('[data-write]')]) if (e.matches?.('[data-write]') && !e.wired) { e.wired = true; e.contentEditable = 'plaintext-only'; e.addEventListener('input', () => marble.op({ type: 'setText', id: marble.id(e), text: e.textContent })); } });
  }, { once: true });
</script></body></html>`;
const line = (id, text) => `<p data-marble-id="${id}" data-write>${text}</p>`;
const many = (n, at = 0) => Array.from({ length: n }, (_, i) => line(`line${String(i + at).padStart(4, '0')}`, `Line ${i + at}`)).join('\n');

let host, ada, ben;
before(async () => { host = await startHost({ MARBLE_TOGETHER_TICK: '200' }); ada = await person(host, 'Ada'); ben = await person(host, 'Ben'); });
after(async () => { await ada?.close(); await ben?.close(); await close(); await host?.end(); });
let n = 0;
const doc = async (html) => { const name = `trip${n += 1}`; await host.make(name, html); return name; };
const end = async (...pages) => { for (const p of pages) await p.close(); assert.deepEqual([...ada.errors, ...ben.errors], []); };
const caretAt = (p) => p.evaluate(() => { const s = getSelection(); return { id: document.activeElement.dataset.marbleId, at: s.focusOffset, words: s.focusNode?.textContent }; });
const toEnd = async (p, id) => { await p.click(el(id)); await p.keyboard.press('End'); };

test('what somebody types is on the other screen while they type it', async () => {
  const app = await doc(page(line('aaaaaaaa', 'Bring')));
  const a = await ada.tab(app), b = await ben.tab(app);
  await b.evaluate(() => { window.seen = []; new MutationObserver(() => window.seen.push([marble.text(marble.byId('aaaaaaaa')), performance.timeOrigin + performance.now()])).observe(document.body, { subtree: true, childList: true, characterData: true }); });
  await toEnd(a, 'aaaaaaaa');
  const typed = [];
  for (const c of ' the tent and two lamps') { await a.keyboard.type(c); typed.push([await words(a, 'aaaaaaaa'), await a.evaluate(() => performance.timeOrigin + performance.now())]); await sleep(45); }
  await b.waitForFunction(() => marble.text(marble.byId('aaaaaaaa')) === 'Bring the tent and two lamps');
  const seen = await b.evaluate(() => window.seen);
  // For each key: when did the other screen first have at least that much?
  const late = typed.map(([w, t]) => seen.find(([s]) => s.length >= w.length)[1] - t).sort((x, y) => x - y);
  assert.ok(late[Math.floor(late.length * 0.95)] <= 300, `95% of keys within 300 ms, was ${late.map(Math.round)}`);
  assert.ok(seen.length >= 5, `it came as it was written, in ${seen.length} steps`);
  await end(a, b);
});

test('two people in one sentence keep every word, and each keeps the caret', async () => {
  const app = await doc(page(line('aaaaaaaa', 'Meet at the station')));
  const a = await ada.tab(app), b = await ben.tab(app);
  await toEnd(a, 'aaaaaaaa'); await b.click(el('aaaaaaaa')); await b.keyboard.press('Home');
  await Promise.all([a.keyboard.type(' at nine sharp', { delay: 40 }), b.keyboard.type('Everyone: ', { delay: 55 })]);
  const want = 'Everyone: Meet at the station at nine sharp';
  await until(async () => await words(a, 'aaaaaaaa') === want && await words(b, 'aaaaaaaa') === want, { says: 'both screens to agree' }).catch(async (e) => { throw new Error(`${e.message}: ${await words(a, 'aaaaaaaa')} | ${await words(b, 'aaaaaaaa')}`); });
  assert.deepEqual(await caretAt(a), { id: 'aaaaaaaa', at: want.length, words: want });
  assert.equal((await caretAt(b)).at, 'Everyone: '.length);
  await end(a, b);
});

test('the line you are on stays where it is when something lands above it', async () => {
  const app = await doc(page(many(60)));
  const a = await ada.tab(app), w = writer(host, app, 'cleo');
  await a.evaluate(() => scrollTo(0, 600)); await a.click(el('line0030')); await a.keyboard.press('End');
  const top = () => a.evaluate(() => marble.byId('line0030').getBoundingClientRect().top);
  const t0 = await top();
  for (let i = 0; i < 6; i += 1) {
    await w.post([{ type: 'insert', parentId: 'body0001', beforeId: 'line0002', html: line(`added00${i}`, `Something new ${i}`) }]);
    if (i % 2) await w.post([{ type: 'remove', id: `line001${i}` }]);
    await a.keyboard.type('x');
    await sleep(120);
    assert.ok(Math.abs(await top() - t0) <= 2, `moved by ${await top() - t0}`);
  }
  assert.equal(await a.evaluate(() => document.activeElement.dataset.marbleId), 'line0030');
  await end(a);
});

test('at the very top, where there is nothing to scroll, the page says how far it moved', async () => {
  const app = await doc(page(many(4)));
  const a = await ada.tab(app), w = writer(host, app, 'cleo');
  await a.evaluate(() => document.addEventListener('marble:shifted', (e) => { window.shifted = e.detail.by; }));
  await toEnd(a, 'line0003');
  await w.post([{ type: 'insert', parentId: 'body0001', beforeId: 'line0000', html: line('added000', 'First of all') }]);
  await a.waitForFunction(() => marble.byId('added000'));
  assert.equal(await a.evaluate(() => window.shifted), 32);
  await end(a);
});

test('a new version of what you are writing in waits until you ask, and both are kept', async () => {
  const app = await doc(page(`<section data-marble-id="card0001"><h2 data-marble-id="head0002">Lunch</h2>${line('aaaaaaaa', 'Soup')}</section>${line('bbbbbbbb', 'Tea')}`));
  const a = await ada.tab(app), w = writer(host, app, 'by:claude', { who: 'Claude', by: 'agent:claude' });
  await a.evaluate(() => { window.waits = []; document.addEventListener('marble:waiting', (e) => window.waits.push(e.detail.waiting.map((x) => [x.id, x.who]))); });
  await toEnd(a, 'aaaaaaaa'); await a.keyboard.type(' and bread');
  await saved(a);
  await w.read();
  await w.post([{ type: 'setInner', id: 'card0001', html: '<h2 data-marble-id="head0002">Lunch at noon</h2><p data-marble-id="aaaaaaaa" data-write>Soup and bread</p><p data-marble-id="cccccccc" data-write>For six</p>' }]);
  await a.waitForFunction(() => marble.together.waiting.length === 1);
  assert.equal(await words(a, 'head0002'), 'Lunch', 'the card is as it was');
  for (const c of ' and butter') { await a.keyboard.type(c); await sleep(60); }
  assert.equal(await words(a, 'aaaaaaaa'), 'Soup and bread and butter');
  assert.equal(await words(a, 'head0002'), 'Lunch');
  assert.deepEqual((await a.evaluate(() => window.waits))[0], [['card0001', 'Claude']]);
  await saved(a);
  await a.evaluate(() => marble.together.show());
  await a.waitForFunction(() => marble.text(marble.byId('head0002')) === 'Lunch at noon');
  assert.equal(await words(a, 'aaaaaaaa'), 'Soup and bread and butter', 'what was typed meanwhile is there');
  assert.equal(await words(a, 'cccccccc'), 'For six');
  assert.match(await host.read(app), /Soup and bread and butter[\s\S]*For six/);
  await end(a);
});

test('it comes in by itself once you have left it', async () => {
  const app = await doc(page(`<section data-marble-id="card0001">${line('aaaaaaaa', 'Soup')}</section>${line('bbbbbbbb', 'Tea')}`));
  const a = await ada.tab(app), w = writer(host, app, 'cleo');
  await toEnd(a, 'aaaaaaaa'); await a.keyboard.type('!'); await saved(a);
  await w.post([{ type: 'setInner', id: 'card0001', html: '<p data-marble-id="aaaaaaaa" data-write>Soup!</p><p data-marble-id="cccccccc" data-write>Salad</p>' }]);
  await a.waitForFunction(() => marble.together.waiting.length === 1);
  await sleep(700);
  assert.equal(await words(a, 'cccccccc'), null, 'still in it');
  await a.click(el('bbbbbbbb'));
  await a.waitForFunction(() => marble.byId('cccccccc'));
  assert.equal(await a.evaluate(() => document.activeElement.dataset.marbleId), 'bbbbbbbb');
  await end(a);
});

test('something removed while you write in it waits, and what you wrote is not lost', async () => {
  const app = await doc(page(line('aaaaaaaa', 'Soup') + line('bbbbbbbb', 'Tea')));
  const a = await ada.tab(app), w = writer(host, app, 'cleo');
  await toEnd(a, 'aaaaaaaa'); await a.keyboard.type(' of the day'); await saved(a);
  await w.read(); await w.post([{ type: 'remove', id: 'aaaaaaaa' }]);
  await a.waitForFunction(() => marble.together.waiting.length === 1);
  await a.keyboard.type(', with cream'); await saved(a);
  assert.equal(await words(a, 'aaaaaaaa'), 'Soup of the day, with cream');
  await a.click(el('bbbbbbbb')); await sleep(900);
  assert.match(await host.read(app), /with cream/, 'the words are in the document, beside the removal');
  assert.match(await host.read(app), /data-marble-both/);
  await end(a);
});

test('two ways of saying one thing: neither is cut up while it is being written', async () => {
  const app = await doc(page(line('aaaaaaaa', 'Dinner at six')));
  const a = await ada.tab(app), b = await ben.tab(app);
  for (const p of [a, b]) { await p.click(el('aaaaaaaa')); await p.keyboard.press('End'); for (let i = 0; i < 3; i += 1) await p.keyboard.press('Shift+ArrowLeft'); }
  await Promise.all([a.keyboard.type('seven', { delay: 50 }), b.keyboard.type('eight', { delay: 60 })]);
  assert.equal(await words(a, 'aaaaaaaa'), 'Dinner at seven'); assert.equal(await words(b, 'aaaaaaaa'), 'Dinner at eight');
  await Promise.all([a, b].map((p) => p.evaluate(() => document.activeElement.blur())));
  const both = (p) => p.evaluate(() => { const e = marble.byId('aaaaaaaa'); return [marble.text(e), JSON.parse(e.dataset.marbleBoth ?? '[]').map((x) => x.v)]; });
  await until(async () => { const [x, y] = [await both(a), await both(b)]; return x[1].length && JSON.stringify(x) === JSON.stringify(y); }, { says: 'both screens to show both answers' }).catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify([await both(a), await both(b)])}`); });
  const [now, others] = await both(a);
  assert.deepEqual([now, ...others].sort(), ['Dinner at eight', 'Dinner at seven']);
  await end(a, b);
});

test('only me: into your own version and out of it, in the same page', async () => {
  const app = await doc(page(line('aaaaaaaa', 'Paint it blue') + line('bbbbbbbb', 'Tea')));
  const a = await ada.tab(app), a2 = await ada.tab(app), b = await ben.tab(app);
  await a.evaluate(() => { window.same = true; });
  await a.evaluate(() => marble.together.keepMine());
  await toEnd(a, 'aaaaaaaa'); await a.keyboard.type(' or green', { delay: 20 });
  await a2.waitForFunction(() => /green/.test(marble.text(marble.byId('aaaaaaaa'))), null, { timeout: 8000 });
  await toEnd(b, 'bbbbbbbb'); await b.keyboard.type(' for two');
  await a.waitForFunction(() => marble.text(marble.byId('bbbbbbbb')) === 'Tea for two');
  assert.equal(await words(b, 'aaaaaaaa'), 'Paint it blue', 'nobody else sees it');
  assert.equal(await a.evaluate(() => marble.together.state.own.kind), 'mine');
  await a.evaluate(() => marble.together.share());
  await b.waitForFunction(() => marble.text(marble.byId('aaaaaaaa')) === 'Paint it blue or green');
  assert.equal(await a.evaluate(() => window.same && marble.together.state.own), null, 'back on the document, and the page was never loaded again');
  await toEnd(a, 'aaaaaaaa'); await a.keyboard.type('!');
  await b.waitForFunction(() => /green!$/.test(marble.text(marble.byId('aaaaaaaa'))));
  await a2.waitForFunction(() => /green!$/.test(marble.text(marble.byId('aaaaaaaa'))) && !marble.together.state.own);
  await end(a, a2, b);
});

test('dropping your version puts the page back to what everybody has', async () => {
  const app = await doc(page(line('aaaaaaaa', 'Paint it blue')));
  const a = await ada.tab(app);
  await a.evaluate(() => marble.together.keepMine());
  await toEnd(a, 'aaaaaaaa'); await a.keyboard.type(' or green'); await saved(a); assert.equal(await words(a, 'aaaaaaaa'), 'Paint it blue or green');
  await a.evaluate(() => marble.together.drop());
  assert.equal(await words(a, 'aaaaaaaa'), 'Paint it blue');
  assert.doesNotMatch(await host.read(app), /green/);
  await end(a);
});

test('writing in a part somebody holds becomes a version, offered when you leave', async () => {
  const app = await doc(page(`<section data-marble-id="card0001">${line('aaaaaaaa', 'Cake for ten')}</section>${line('bbbbbbbb', 'Tea')}`));
  const a = await ada.tab(app), b = await ben.tab(app);
  await a.evaluate(() => marble.together.hold(marble.byId('card0001'), { label: 'Cake' }));
  await b.waitForFunction(() => marble.together.state.areas.length === 1);
  await b.evaluate(() => { window.same = true; });
  await toEnd(b, 'aaaaaaaa'); await b.keyboard.type(' or twelve', { delay: 60 });
  await toEnd(b, 'bbbbbbbb'); await b.keyboard.type(' too');
  await a.waitForFunction(() => marble.text(marble.byId('bbbbbbbb')) === 'Tea too');
  assert.equal(await words(a, 'aaaaaaaa'), 'Cake for ten');
  assert.equal(await words(b, 'aaaaaaaa'), 'Cake for ten or twelve');
  await a.waitForFunction(() => marble.together.state.drafts.some((d) => d.offered));
  const id = await a.evaluate(() => marble.together.state.drafts[0].id);
  await a.evaluate((x) => marble.together.take(x), id);
  await a.waitForFunction(() => marble.text(marble.byId('aaaaaaaa')) === 'Cake for ten or twelve');
  await b.waitForFunction(() => !marble.together.state.own);
  assert.equal(await b.evaluate(() => window.same), true);
  await end(a, b);
});

test('a page nobody told about any of this keeps working, with one answer', async () => {
  const app = await doc(page(line('aaaaaaaa', 'Dinner at six'), { shows: false }));
  const a = await ada.tab(app), b = await ben.tab(app);
  for (const p of [a, b]) { await p.click(el('aaaaaaaa')); await p.keyboard.press('End'); for (let i = 0; i < 3; i += 1) await p.keyboard.press('Shift+ArrowLeft'); }
  await Promise.all([a.keyboard.type('seven', { delay: 30 }), b.keyboard.type('eight', { delay: 40 })]);
  await until(async () => await words(a, 'aaaaaaaa') === await words(b, 'aaaaaaaa'), { says: 'the two pages to agree' });
  await saved(a); await saved(b);
  assert.match(await words(a, 'aaaaaaaa'), /^Dinner at \w+$/);
  assert.doesNotMatch(await host.read(app), /data-marble-both/);
  await end(a, b);
});
