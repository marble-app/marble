// The photographs in the README: the figures of docs/tour.mrbl and the starters,
// in light and in dark. A README cannot run a page, so it shows one.
//
//   node scripts/pictures.js            all of them
//   node scripts/pictures.js bills      only the names given
//
// Run it after changing a starter or one of the tour's figures. Nothing checks
// these byte for byte, because two browsers never draw the same bytes.
//
// They are drawn in Geist from docs/fonts, whatever this machine has: a Linux
// machine otherwise photographs its own fallback, which is not what anyone sees.
//
// The README names each picture at its address inside the published package
// (cdn.jsdelivr.net/npm/@bdhmin/marble@<version>/docs/figures/…). npm shows a README
// but not the files beside it, and a version on npm never changes, so after new
// pictures the README has to name the version they go out with.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { FACES } from './figures.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs/figures');
const only = process.argv.slice(2);

const TOUR = [
  // With the milk ticked, so the picture shows what had to change.
  { name: 'four-copies', id: 'nwfig001', first: (fig) => fig.locator('input[type=checkbox]').first().check() },
  { name: 'a-change-travels', id: 'nwfig003' },
];
const APPS = ['bills', 'groceries', 'day', 'jobs', 'recipe', 'savings'];
const wanted = (name) => !only.length || only.includes(name);

// A starter gets its runtime when `marble new` writes it, so photograph one that was.
const made = fs.mkdtempSync(path.join(os.tmpdir(), 'marble-pictures-'));
for (const name of APPS.filter(wanted)) {
  execFileSync(process.execPath, [path.join(ROOT, 'bin/marble.js'), 'new', name, '--starter', name, '--dir', made]);
}

const browser = await chromium.launch();
const TYPE = `${FACES()}
:root { --ui: Geist, sans-serif !important; --mono: "Geist Mono", monospace !important; }
body { font-family: Geist, sans-serif !important; }`;
const webp = await browser.newPage();
// WebP, because everyone who installs the package downloads these.
const small = async (png) => Buffer.from(await webp.evaluate(async (from) => {
  const picture = await createImageBitmap(await (await fetch(from)).blob());
  const canvas = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height });
  canvas.getContext('2d').drawImage(picture, 0, 0);
  return canvas.toDataURL('image/webp', 0.9).split(',')[1];
}, `data:image/png;base64,${png.toString('base64')}`), 'base64');

const shoot = async (name, scheme, file, viewport, take) => {
  const page = await browser.newPage({ viewport, colorScheme: scheme, deviceScaleFactor: 2 });
  // Chromium shows a .mrbl opened from disk as text; the same bytes named .html run.
  const html = path.join(made, `${name}-${scheme}.html`);
  fs.copyFileSync(file, html);
  await page.goto(pathToFileURL(html).href);
  await page.waitForFunction(() => window.marbleRecords);
  await page.addStyleTag({ content: TYPE });
  await page.evaluate(() => Promise.all([400, 500, 600].flatMap((w) => [document.fonts.load(`${w} 16px Geist`), document.fonts.load(`${w} 16px "Geist Mono"`)])));
  await page.waitForTimeout(400);
  const to = path.join(OUT, `${name}-${scheme}.webp`);
  fs.writeFileSync(to, await small(await take(page)));
  await page.close();
  console.log(`  ${path.relative(ROOT, to)}  ${fs.statSync(to).size} bytes`);
};

try {
  for (const scheme of ['light', 'dark']) {
    await Promise.all([
      ...TOUR.filter((f) => wanted(f.name)).map(({ name, id, first }) =>
        shoot(name, scheme, path.join(ROOT, 'docs/tour.mrbl'), { width: 1200, height: 900 }, async (page) => {
          const fig = page.locator(`[data-marble-id="${id}"]`);
          // The line that says what to press is for the page that can be pressed.
          await fig.evaluate((el) => el.querySelector('figcaption, .hint')?.remove());
          await first?.(fig);
          await page.waitForTimeout(400);
          // Its corners are round, and what is behind them is the reader's page.
          await page.addStyleTag({ content: 'html, body { background: transparent !important; }' });
          return fig.screenshot({ omitBackground: true });
        })),
      ...APPS.filter(wanted).map((name) =>
        shoot(name, scheme, path.join(made, `${name}.mrbl`), { width: name === 'jobs' ? 900 : 620, height: name === 'jobs' ? 640 : 440 }, (page) =>
          page.screenshot())),
    ]);
  }
} finally {
  await browser.close();
  fs.rmSync(made, { recursive: true, force: true });
}
