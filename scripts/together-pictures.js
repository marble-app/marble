// The pictures in docs/COLLABORATION.md: real pages on a real host with two people
// in them, and the drawings from docs/diagrams/together.html.
//
//   node scripts/together-pictures.js              all of them
//   node scripts/together-pictures.js choice       only the names given
//
// Run it after changing how other people's work is drawn. Nothing checks these byte
// for byte, because two browsers never draw the same bytes.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FACES } from './figures.js';
import { sleep, startHost, until, writer } from '../test/helpers/host.js';
import { close, labelButton, open, person, saved, starter } from '../test/helpers/tabs.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs/figures');
const only = process.argv.slice(2);
const wanted = (name) => !only.length || only.includes(name);
const TYPE = `${FACES()}
:root { --ui: Geist, sans-serif !important; --mono: "Geist Mono", monospace !important; }
body, button, input, select { font-family: Geist, sans-serif !important; }`;

const row = (p, words) => p.locator('li.row', { hasText: words });
const amount = async (p, words, n) => { const i = row(p, words).locator('input'); await i.fill(String(n)); await i.press('Tab'); };
const idOf = (p, words) => p.evaluate((t) => [...document.querySelectorAll('li.row')].find((e) => e.textContent.includes(t)).dataset.marbleId, words);
const PHOTOS = {
  // Ben is in the middle of a word, on Ada's screen.
  async typing({ a, b }) {
    await row(b, 'Internet').locator('.t').click(); await b.keyboard.press('End');
    await b.keyboard.type(' and phone', { delay: 40 });
    await until(async () => /phone/.test(await a.locator('ul.rows').innerText()), { says: 'the words' });
    await sleep(120);
  },
  // Two names for one bill, and what keeping both would come to.
  async choice({ a, b, ada }) {
    await ada.ctx.setOffline(true);
    for (const [p, x] of [[b, 'Fiber'], [a, 'Broadband']]) { await row(p, 'Internet').locator('.t').click(); await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type(x); await p.keyboard.press('Tab'); }
    await saved(b); await ada.ctx.setOffline(false);
    const both = labelButton(a, 'Keep both');
    await both.waitFor({ timeout: 15000 }); await a.locator('body').click({ position: { x: 5, y: 5 } }); await sleep(3600);
    await both.hover(); await sleep(300);
  },
  // A version of Ada's own, with what everybody else sees beside each total.
  async own({ a }) {
    await a.evaluate(() => marble.together.keepMine());
    await amount(a, 'Electricity', 200); await a.locator('body').click({ position: { x: 5, y: 5 } });
    await until(async () => (await a.evaluate(() => marbleRecords.people.shown().labels.filter((l) => /Everyone sees/.test(l.words)).length)) >= 3, { says: 'the totals that differ' });
    await sleep(200);
  },
  // A part Ada holds, and Ben's change to it, offered and shown.
  async part({ a, b }) {
    const ids = [await idOf(a, 'Electricity'), await idOf(a, 'Internet')];
    await a.evaluate((x) => marbleRecords.people.hold(x.map((i) => marble.byId(i))), ids);
    await until(() => b.evaluate(() => marble.together.state.areas.length), { says: 'the part on Ben’s' });
    await amount(b, 'Electricity', 200); await b.locator('h1').click(); await sleep(3600);
    await labelButton(a, 'Take in').hover({ timeout: 9000 }); await sleep(300);
  },
  // The history, with one change pointed at.
  async history({ a, b }) {
    await amount(b, 'Electricity', 120);
    await row(b, 'Internet').locator('.t').click(); await b.keyboard.press('End'); await b.keyboard.type(' and phone'); await b.keyboard.press('Tab');
    await saved(b); await sleep(3400);
    await a.evaluate(() => marbleRecords.changes()); await sleep(300);
    await a.locator('[data-marble-panel] li', { hasText: '120' }).hover(); await sleep(450);
  },
};
const SIZE = { history: { width: 1160, height: 420 } };

const browser = await open(), host = await startHost();
const flat = await browser.newPage();
const small = async (png) => Buffer.from(await flat.evaluate(async (from) => {
  const picture = await createImageBitmap(await (await fetch(from)).blob());
  const canvas = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height });
  canvas.getContext('2d').drawImage(picture, 0, 0);
  return canvas.toDataURL('image/webp', 0.9).split(',')[1];
}, `data:image/png;base64,${png.toString('base64')}`), 'base64');
const keep = async (name, scheme, png) => { const to = path.join(OUT, `together-${name}-${scheme}.webp`); fs.writeFileSync(to, await small(png)); console.log(`  ${path.relative(ROOT, to)}  ${fs.statSync(to).size} bytes`); };

try {
  for (const scheme of ['light', 'dark']) {
    await Promise.all(Object.entries(PHOTOS).filter(([n]) => wanted(n)).map(async ([name, go]) => {
      const size = SIZE[name] ?? { width: 620, height: 440 }, app = `${name}-${scheme}`;
      const [ada, ben] = await Promise.all(['Ada', 'Ben'].map((n) => person(host, n, { ...size, scheme, scale: 2 })));
      await starter(host, app, 'bills');
      const [a, b] = [await ada.tab(app), await ben.tab(app)];
      for (const p of [a, b]) { await p.addStyleTag({ content: TYPE }); await p.evaluate(() => { document.head.lastElementChild.setAttribute('data-marble-transient', ''); return Promise.all([400, 500, 600].map((w) => document.fonts.load(`${w} 16px Geist`))); }); }
      await go({ a, b, ada, ben, writer: (who) => writer(host, app, who.toLowerCase(), { who }) });
      await keep(name, scheme, await a.screenshot());
      await ada.close(); await ben.close();
    }));
    const page = await browser.newPage({ viewport: { width: 760, height: 900 }, colorScheme: scheme, deviceScaleFactor: 2 });
    await page.goto(pathToFileURL(path.join(ROOT, 'docs/diagrams/together.html')).href);
    await page.addStyleTag({ content: TYPE }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(200);
    for (const fig of await page.locator('figure').all()) { const name = await fig.getAttribute('id'); if (wanted(name)) await keep(name, scheme, await fig.screenshot({ omitBackground: true })); }
    await page.close();
  }
} finally { await close(); await host.end(); }
