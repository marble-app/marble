// What has changed, seen on the page: pointing at a change shows it with what was
// there before, looking changes nothing, and taking it back is exact on every
// screen, or on your own only.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { sleep, startHost, until, writer } from './helpers/host.js';
import { close, idBy, person, shown, starter } from './helpers/tabs.js';
import { apart, seen } from './helpers/eyes.js';

let host, ada, ben, finger, n = 0;
before(async () => { host = await startHost(); ada = await person(host, 'Ada'); ben = await person(host, 'Ben'); finger = await person(host, 'Ada', { width: 390, height: 760, touch: true }); });
after(async () => { await close(); await host?.end(); });
const end = async (...pages) => { for (const p of pages) await p.close(); assert.deepEqual([...ada.errors, ...ben.errors, ...finger.errors].filter((e) => !/WebSocket|ws:\/\//.test(e)), []); };
const panel = (p) => p.locator('[data-marble-panel]');
const lone = (html) => html.replace(/ data-marble-id="[^"]*"/g, '');

// Every kind of change, and what has to be in sight when it is pointed at.
const KINDS = {
  'words': { do: ({ ids }) => ({ type: 'setText', id: ids.name, text: 'Internet and phone' }), old: null, now: 'ins.marble-new', says: /and phone/ },
  'words rewritten': { do: ({ ids }) => ({ type: 'setText', id: ids.name, text: 'Broadband' }), old: 'del.marble-old', now: 'ins.marble-new', says: /Internet.*Broadband/ },
  'an amount, and the totals after it': { do: ({ ids }) => ({ type: 'setAttr', id: ids.electricity, name: 'data-amount', value: '120' }), old: '.marble-over b', now: 'input.marble-lit', says: /was 96/, follows: true },
  'a row added': { do: ({ ids, outer }) => ({ type: 'insert', parentId: ids.list, beforeId: ids.water, html: lone(outer).replace('<li', '<li data-marble-id="newrow01"').replace('Rent', 'Gas') }), old: null, now: '.marble-came', says: /Gas/ },
  'a row removed': { do: ({ ids }) => ({ type: 'remove', id: ids.internet }), old: '.marble-ghost.marble-gone', now: null, says: /Internet/ },
  'a row moved': { do: ({ ids }) => ({ type: 'move', id: ids.rent, parentId: ids.list, beforeId: ids.water }), old: '.marble-ghost', now: '.marble-lit', says: /Rent.*Rent/ },
  'resized': { do: ({ ids }) => ({ type: 'setAttr', id: ids.internet, name: 'style', value: 'min-height: 110px' }), old: '.marble-over i', now: '.marble-lit', says: /Internet/ },
  'a new look': { do: ({ ids }) => ({ type: 'setAttr', id: ids.internet, name: 'style', value: 'color: rgb(120, 30, 30)' }), old: '.marble-ghost', now: '.marble-lit', says: /Before.*After|After.*Before|Internet.*Internet/ },
  'made again': { do: ({ ids }) => ({ type: 'setInner', id: ids.internet, html: '<b data-marble-id="again001">Internet</b><i data-marble-id="again002">paid by Maya</i>' }), old: '.marble-ghost', now: '.marble-lit', says: /paid by Maya/ },
};
for (const [what, kind] of Object.entries(KINDS)) {
  test(`${what}: seen before and after when it is pointed at, and exact when it is taken back and put back`, async () => {
    const app = `bills${n += 1}`;
    await starter(host, app, 'bills');
    const a = await ada.tab(app), b = await ben.tab(app), ids = { list: await a.evaluate(() => document.querySelector('ul.rows').dataset.marbleId) };
    for (const x of ['Rent', 'Electricity', 'Internet', 'Water']) ids[x.toLowerCase()] = await idBy(a, 'li.row', x);
    ids.name = await a.evaluate((i) => marble.byId(i).querySelector('.t').dataset.marbleId, ids.internet);
    const outer = await a.evaluate((i) => marble.source.outer(marble.byId(i)), ids.rent), w = writer(host, app, 'cara', { who: 'Cara' });
    const before = await seen(a), file = await host.read(app);
    await w.read(); await w.post(kind.do({ ids, outer }));
    await until(async () => apart(await seen(a), before).length || kind.old === '.marble-ghost', { says: 'the change' });
    await sleep(120);
    const changed = await seen(a), changedFile = await host.read(app);
    await a.evaluate(() => marbleRecords.changes());
    const li = panel(a).locator('li').first(); await li.waitFor();
    await sleep(80);
    const words = await a.evaluate(() => [document.body.innerText.length, scrollY]);
    await li.hover();
    await until(() => seen(a, true), { says: 'the change on the page' });
    await sleep(60);
    const at = await a.evaluate(([old, now]) => {
      const root = document.querySelector('[data-marble-preview]').shadowRoot, list = document.querySelector('[data-marble-panel] section').getBoundingClientRect();
      const clear = (sel) => { if (!sel) return true; const es = [...root.querySelectorAll(sel)]; return es.length > 0 && es.some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && (r.right <= list.left + 1 || r.left < list.left - 60); }); };
      return { old: clear(old), now: clear(now), says: root.querySelector('.view > html').innerText.replace(/\s+/g, ' ') + [...root.querySelectorAll('.marble-over b')].map((x) => x.textContent).join(' '), totals: root.querySelectorAll('output ins.marble-new').length };
    }, [kind.old, kind.now]);
    assert.ok(at.now, 'what changed is in view, clear of the list'); assert.ok(at.old, 'and so is what was there');
    assert.match(at.says, kind.says);
    if (kind.follows) assert.ok(at.totals >= 3, 'with what followed from it');
    // Before, on its own, is the page as it was; After is the page as it is.
    for (const [name, want] of [['Before', before], ['After', changed]]) {
      await panel(a).getByRole('button', { name, exact: true }).click(); await li.hover();
      await until(async () => { const p = await seen(a, true); return p && !apart(p, want).filter((x) => !/ [xy]: /.test(x)).length; }, { says: `${name} to be that page` }).catch(async () => assert.deepEqual(apart(await seen(a, true), want), []));
    }
    // Looking is not a change.
    await a.mouse.move(5, 600);
    await a.waitForFunction(() => !document.querySelector('[data-marble-preview]'));
    assert.deepEqual(apart(await seen(a), changed), []); assert.equal(await host.read(app), changedFile);
    assert.deepEqual(await a.evaluate(() => [document.body.innerText.length, scrollY]), words);
    // Back, on both screens, and there it says so.
    await li.getByRole('button', { name: 'Take back' }).click();
    await until(async () => !apart(await seen(b), before).length, { says: `Ben’s page to be as it was: ${apart(await seen(b), before)}` });
    await until(async () => strip(await host.read(app)) === strip(file), { says: 'the file to be as it was' });
    await until(async () => (await shown(b)).marks.some((m) => m.back && m.name === 'Ada') || (await shown(b)).unseen, { says: 'the other screen to say it was taken back' });
    await panel(a).getByRole('button', { name: 'Put back' }).click();
    await until(async () => !apart(await seen(b), changed).length, { says: `it to be put back: ${apart(await seen(b), changed)}` });
    assert.deepEqual(apart(await seen(a), changed), []);
    await end(a, b);
  });
}
const strip = (s) => s.replace(/ style=""/g, '');

test('only for me: taken back on your own page, and still there for everyone', async () => {
  const app = `bills${n += 1}`;
  await starter(host, app, 'bills');
  const a = await ada.tab(app), b = await ben.tab(app), id = await idBy(a, 'li.row', 'Rent'), w = writer(host, app, 'cara', { who: 'Cara' }), before = await seen(a);
  await w.read(); await w.post({ type: 'setAttr', id, name: 'data-amount', value: '1700' });
  await b.waitForFunction(() => document.querySelector('li.row input').value === '1700');
  const after_ = await seen(b);
  await a.evaluate(() => marbleRecords.changes());
  await panel(a).getByRole('button', { name: 'Only for me' }).click();
  await panel(a).getByRole('button', { name: 'Take back', exact: true }).first().click();
  await until(async () => !apart(await seen(a), before).length, { says: 'it to be back on Ada’s' });
  await sleep(300);
  assert.deepEqual(apart(await seen(b), after_), [], 'Ben’s is as it was');
  assert.ok((await shown(a)).labels.some((l) => /Only you see your changes/.test(l.words)));
  await end(a, b);
});

test('the oldest of several goes back alone, and the rest stay', async () => {
  const app = `groceries${n += 1}`;
  await starter(host, app, 'groceries');
  const a = await ada.tab(app), b = await ben.tab(app), w = writer(host, app, 'cara', { who: 'Cara' }), rows = await a.evaluate(() => [...document.querySelectorAll('li.row')].map((x) => x.dataset.marbleId));
  await w.read();
  await w.post({ type: 'setAttr', id: rows[0], name: 'data-price', value: '9' }); await w.post({ type: 'remove', id: rows[1] }); await w.post({ type: 'setAttr', id: rows[3], name: 'data-price', value: '8' });
  await until(async () => !(await b.locator(`[data-marble-id="${rows[1]}"]`).count()), { says: 'all three' });
  await a.evaluate(() => marbleRecords.changes());
  await panel(a).locator('li').nth(2).getByRole('button', { name: 'Take back' }).click();
  await b.waitForFunction((id) => marble.byId(id).getAttribute('data-price') !== '9', rows[0]);
  assert.equal(await b.locator(`[data-marble-id="${rows[1]}"]`).count(), 0);
  assert.equal(await b.evaluate((id) => marble.byId(id).getAttribute('data-price'), rows[3]), '8');
  await end(a, b);
});

test('a finger: a press keeps a change on the page, above the list, until the next press', async () => {
  const app = `bills${n += 1}`;
  await starter(host, app, 'bills');
  const a = await finger.tab(app), w = writer(host, app, 'cara', { who: 'Cara' }), id = await idBy(a, 'li.row', 'Water');
  await w.read(); await w.post({ type: 'setAttr', id, name: 'data-amount', value: '61' });
  await a.waitForFunction(() => [...document.querySelectorAll('li.row input')].at(-1).value === '61');
  await a.evaluate(() => marbleRecords.changes());
  const what = panel(a).locator('li p').first(); await what.waitFor(); await what.tap();
  await until(() => seen(a, true), { says: 'the change' }); await sleep(300);
  assert.ok(await a.evaluate(() => { const r = document.querySelector('[data-marble-preview]').shadowRoot.querySelector('input.marble-lit').getBoundingClientRect(); return r.top >= 0 && r.bottom <= document.querySelector('[data-marble-panel] section').getBoundingClientRect().top; }), 'in the part of the screen that is free');
  await what.tap();
  await a.waitForFunction(() => !document.querySelector('[data-marble-preview]'));
  await end(a);
});
