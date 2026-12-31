// A page with a script of its own and no parts runtime, on a host that brings
// the people layer along: other people's changes are shown in it, two answers
// are offered, a part can be held and a version kept, all as on a page of parts.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sleep, startHost, until, writer } from './helpers/host.js';
import { close, el, labelButton, person, saved, words } from './helpers/tabs.js';

const LIB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../lib/records');
const PAGE = `<!doctype html><html data-marble-id="root0001"><head data-marble-id="head0001"><meta charset="utf-8"><title>Trip notes</title><style data-marble-id="styl0001">body{font:16px/1.5 system-ui;max-width:640px;margin:40px auto} [contenteditable]{outline:none}</style></head><body data-marble-id="body0001">
<main data-marble-id="main0001"><h1 data-marble-id="titl0001" contenteditable="true">Trip to Lisbon</h1>
<section data-marble-id="sect0001"><h2 data-marble-id="head0002">Packing</h2><p data-marble-id="para0001" contenteditable="true">Bring the good umbrella.</p><p data-marble-id="para0002" contenteditable="true">Two pairs of shoes.</p></section>
<section data-marble-id="sect0002"><h2 data-marble-id="head0003">Food</h2><p data-marble-id="rich0001" contenteditable="true" data-inner>Book the <b data-marble-id="bold0001">fish place</b> for Friday.</p></section></main>
<script data-marble-id="scrp0001">
document.addEventListener('input', (e) => { const x = e.target.closest('[contenteditable]'); if (!x) return; const id = marble.id(x); marble.op(x.hasAttribute('data-inner') ? { type: 'setInner', id, html: marble.source.inner(x) } : { type: 'setText', id, text: marble.text(x) }); });
</script></body></html>`;

let host, ada, ben, layer, runtime, n = 0;
before(async () => {
  host = await startHost({ MARBLE_TOGETHER_TICK: '200' });
  ada = await person(host, 'Ada'); ben = await person(host, 'Ben');
  [layer, runtime] = await Promise.all(['marble-people.js', 'marble-records.js'].map((f) => fs.readFile(path.join(LIB, f), 'utf8')));
});
after(async () => { await close(); await host?.end(); });
const doc = async () => { const app = `trip${n += 1}`; await host.make(app, PAGE); return app; };
const tab = async (who, app) => { const p = await who.tab(app); await p.addScriptTag({ content: layer }); return p; };
const shown = (p) => p.evaluate(() => marblePeople.shown());
const end = async (...pages) => { for (const p of pages) await p.close(); assert.deepEqual([...ada.errors, ...ben.errors].filter((e) => !/WebSocket|ws:\/\//.test(e)), []); };

test('what somebody types is marked in the words, and folds away', async () => {
  const app = await doc(), a = await tab(ada, app), b = await tab(ben, app);
  await b.locator(el('para0002')).click(); await b.keyboard.press('End'); await b.keyboard.type(' And a hat.');
  await until(async () => await words(a, 'para0002') === 'Two pairs of shoes. And a hat.', { says: 'Ben’s words on Ada’s page' });
  const s = await until(async () => { const x = await shown(a); return x.active.includes('Ben') && x.marks.length && x; }, { says: 'Ben to be somebody' });
  assert.ok(s.marks.some((m) => m.form === 'words' && m.name === 'Ben'), JSON.stringify(s.marks));
  assert.ok(!(await host.read(app)).includes('marble-people'), 'nothing of it is in the file');
  await end(a, b);
});

test('two ways of saying one thing: both kept, and one press settles it', async () => {
  const app = await doc(), a = await tab(ada, app), w = writer(host, app, 'cleo', { who: 'Cleo' });
  await w.read();
  await a.locator(el('para0001')).click(); await a.keyboard.press('ControlOrMeta+a'); await a.keyboard.type('Bring the small umbrella.'); await a.keyboard.press('Tab'); await saved(a);
  await w.post({ type: 'setText', id: 'para0001', text: 'Bring no umbrella.' });
  await until(async () => /data-marble-both/.test(await host.read(app)), { says: 'both to be kept' });
  const use = labelButton(a, /no/);
  if (!await use.count()) await labelButton(a, '2').click();
  await use.first().click(); await saved(a);
  await until(async () => { const s = await host.read(app); return s.includes('Bring no umbrella.') && !s.includes('data-marble-both'); }, { says: 'the choice in the file' });
  await a.evaluate(() => marble.undo());
  await until(async () => (await host.read(app)).includes('Bring the small umbrella.'), { says: 'undo to take the choice back' });
  await end(a);
});

test('a version of your own, a held section, and what has changed, from the same panels', async () => {
  const app = await doc(), a = await tab(ada, app), b = await tab(ben, app);
  await a.keyboard.press('Alt+KeyP');
  await a.getByRole('switch', { name: /Keep my changes to myself/ }).check();
  await until(() => a.evaluate(() => marble.together.state.own?.kind === 'mine'), { says: 'a version of her own' });
  await a.keyboard.press('Escape');
  await a.locator(el('rich0001')).click(); await a.keyboard.press('End'); await a.keyboard.type(' At eight.'); await a.keyboard.press('Tab'); await saved(a);
  await sleep(300);
  assert.doesNotMatch(await words(b, 'rich0001'), /eight/);
  await labelButton(a, 'Share').click();
  await until(async () => /At eight/.test(await words(b, 'rich0001')), { says: 'what she shared' });
  assert.equal(await b.locator('b[data-marble-id="bold0001"]').count(), 1, 'the bold words are the same ones');
  await a.evaluate(() => marblePeople.hold([marble.byId('sect0001')]));
  await until(async () => (await shown(b)).labels.some((l) => /Ada is working on this/.test(l.words)), { says: 'whose it is' });
  await b.keyboard.press('Alt+KeyH');
  await until(async () => /Ada/.test(await b.locator('[data-marble-panel]').innerText()), { says: 'the list of changes' });
  await end(a, b);
});

test('brought in late, it says what the page had already heard', async () => {
  const app = await doc(), a = await ada.tab(app), w = writer(host, app, 'cleo', { who: 'Cleo' });
  await w.ask('hold', { ids: ['sect0002'], label: 'Food' });
  await until(() => a.evaluate(() => marble.together.state.areas.length === 1), { says: 'the page to hear' });
  await a.addScriptTag({ content: layer });
  await until(async () => (await shown(a)).labels.some((l) => /Cleo is working on this/.test(l.words)), { says: 'the held part' });
  await end(a);
});

test('one layer a page: beside a runtime that has it, it does nothing', async () => {
  const app = await doc(), a = await ada.tab(app), w = writer(host, app, 'cleo', { who: 'Cleo' });
  await a.addScriptTag({ content: runtime }); await a.addScriptTag({ content: layer });
  assert.equal(await a.evaluate(() => typeof window.marblePeople), 'undefined');
  const c = await tab(ada, app); await c.addScriptTag({ content: runtime });
  await w.read(); await w.post({ type: 'setText', id: 'para0002', text: 'Three pairs of shoes.' });
  await until(async () => (await shown(c)).marks.length, { says: 'a mark' });
  assert.equal((await c.evaluate(() => marbleRecords.people.shown())).marks.length, 0, 'and it is drawn once');
  await end(a, c);
});

test('a host that draws its agents itself is left to it', async () => {
  const app = await doc(), a = await ada.tab(app);
  await a.evaluate(() => document.querySelector('meta[name="marble-version"]').setAttribute('data-marble-draws', 'agents'));
  await a.addScriptTag({ content: layer });
  const bot = writer(host, app, 'bot', { who: null, by: 'agent:claude' }), w = writer(host, app, 'cleo', { who: 'Cleo' });
  await bot.read(); await bot.post({ type: 'setText', id: 'para0002', text: 'Three pairs.' });
  await until(async () => await words(a, 'para0002') === 'Three pairs.', { says: 'the agent’s words' });
  assert.deepEqual((await shown(a)).marks, []); assert.deepEqual((await shown(a)).active, []);
  await w.read(); await w.post({ type: 'setText', id: 'para0001', text: 'Bring the good hat.' });
  await until(async () => (await shown(a)).marks.length === 1, { says: 'a person’s is drawn' });
  await end(a);
});

test('typing goes on where the page’s own script made the words editable and the file does not say so', async () => {
  const app = `trip${n += 1}`;
  await host.make(app, PAGE.replaceAll(' contenteditable="true"', ' data-write').replaceAll("'[contenteditable]'", "'[data-write]'")
    .replace("document.addEventListener('input'", "for (const x of document.querySelectorAll('[data-write]')) x.contentEditable = 'plaintext-only';\ndocument.addEventListener('input'"));
  const a = await tab(ada, app), b = await tab(ben, app), want = 'Please, everybody: Bring the good umbrella. It rains there.';
  await a.locator(el('para0001')).click(); await a.keyboard.press('Home');
  await b.locator(el('para0001')).click(); await b.keyboard.press('End');
  await Promise.all([a.keyboard.type('Please, everybody: ', { delay: 40 }), b.keyboard.type(' It rains there.', { delay: 40 })]);
  for (const p of [a, b]) await until(async () => await words(p, 'para0001') === want, { says: 'every word of both' });
  await until(async () => (await host.read(app)).includes(`>${want}<`), { says: 'the file' });
  assert.doesNotMatch(await host.read(app), /contenteditable=/);
  await end(a, b);
});

test('the host giving parts their ids is nobody', async () => {
  const app = `trip${n += 1}`;
  await host.make(app, PAGE.replace('data-marble-id="para0002" ', ''));
  const a = await tab(ada, app), w = writer(host, app, 'host', { who: null, by: 'page' });
  await w.read(); await w.post({ type: 'assignId', path: [1, 0, 1, 2], id: 'para0002' });
  await until(() => a.evaluate(() => Boolean(marble.byId('para0002'))), { says: 'the id' });
  assert.deepEqual((await shown(a)).active, []); assert.deepEqual((await shown(a)).labels, []);
  await end(a);
});

// A note is often one editable area with every paragraph in it.
const NOTE = `<!doctype html><html data-marble-id="root0001"><head data-marble-id="head0001"><meta charset="utf-8"><title>Note</title></head><body data-marble-id="body0001">
<article data-marble-id="flow0001"><p data-marble-id="para0001">Bring the <i data-marble-id="ital0001">good</i> umbrella.</p><p data-marble-id="para0002">Two <b data-marble-id="bold0001">pairs</b> of shoes.</p></article>
<script data-marble-id="scrp0001">
document.querySelector('article').contentEditable = 'true';
document.addEventListener('input', () => { const n = getSelection().focusNode, p = (n.nodeType === 1 ? n : n.parentElement).closest('p'); if (p) marble.op({ type: 'setInner', id: marble.id(p), html: marble.source.inner(p) }); });
</script></body></html>`;

for (const leaves of [true, false]) test(`two people on one line of a note: each keeps their place, and has the other’s words ${leaves ? 'on leaving it' : 'on stopping'}`, async () => {
  const app = `trip${n += 1}`; await host.make(app, NOTE);
  const said = async (p) => (await words(p, 'para0001')).replace(/\u00a0/g, ' ');
  const a = await tab(ada, app), b = await tab(ben, app), want = 'Please: Bring the good umbrella. It rains.';
  let reads = 0; a.on('request', (r) => { if (r.url().includes('/a/')) reads += 1; });
  for (const [p, key] of [[a, 'Home'], [b, 'End']]) { await p.locator(el('para0001')).click(); await p.keyboard.press(key); }
  await Promise.all([a.keyboard.type('Please: ', { delay: 90 }), b.keyboard.type(' It rains.', { delay: 90 })]);
  assert.match(await said(a), /^Please: Bring/, 'her own words, where she put them');
  assert.match(await said(b), /umbrella\. It rains\.$/);
  await until(async () => /Please: .* It rains\./.test((await host.read(app)).replace(/<[^>]+>/g, '').replace(/&nbsp;|\u00a0/g, ' ')), { says: 'both in the file' });
  if (leaves) for (const p of [a, b]) await p.locator(el('para0002')).click();
  for (const p of [a, b]) await until(async () => await said(p) === want, { says: 'both on the page', within: 9000 });
  assert.ok(reads <= 3, `the document is read again once or twice, not ${reads} times`);
  assert.equal(await a.locator(el('ital0001')).count(), 1);
  // And what is typed next takes nothing away.
  await a.locator(el('para0001')).click(); await a.keyboard.press('End'); await a.keyboard.type(' Yes.'); await saved(a);
  await until(async () => await said(b) === `${want} Yes.`, { says: 'what came after', within: 9000 });
  await end(a, b);
});
