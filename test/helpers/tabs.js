// Real browser tabs on a real host. A person is a browser context (their own
// storage, so their own name), and a second tab or device of theirs shares it.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as engines from 'playwright';

let browser = null;
// MARBLE_TEST_BROWSER=firefox or webkit runs the same tests there.
export const ENGINE = process.env.MARBLE_TEST_BROWSER || 'chromium';
// MARBLE_TEST_BROWSER_PATH is the program to start, where it is not Playwright's own.
const START = process.env.MARBLE_TEST_BROWSER_PATH ? { executablePath: process.env.MARBLE_TEST_BROWSER_PATH } : {};
export const open = async () => (browser ??= await engines[ENGINE].launch(START));
export const close = async () => { await browser?.close(); browser = null; };

export async function person(host, name, { width = 900, height = 700, touch = false, scheme = 'light', scale = 1 } = {}) {
  const ctx = await (await open()).newContext({ viewport: { width, height }, hasTouch: touch, isMobile: false, colorScheme: scheme, deviceScaleFactor: scale });
  await ctx.addInitScript((n) => { localStorage.setItem('marble:who', n); localStorage.setItem('marble:me', `me-${n}`); }, name);
  const errors = [];
  return {
    name, ctx, errors,
    async tab(app, { ready = true } = {}) {
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
      await page.addInitScript(() => { window.loads = 1; window.heardOps = []; document.addEventListener('marble:ops', (e) => window.heardOps.push({ ...e.detail, t: performance.timeOrigin + performance.now() })); });
      await page.goto(`${host.url}/a/${app}`);
      if (ready) await page.waitForFunction(() => window.marble?.status && document.querySelector('[data-marble-id]'));
      page.setDefaultTimeout(5000);
      return page;
    },
    close: () => ctx.close(),
  };
}
export const el = (id) => `[data-marble-id="${id}"]`;
export const words = (page, id) => page.evaluate((i) => { const e = marble.byId(i); return e ? marble.text(e) : null; }, id);
export const saved = (page) => page.waitForFunction(() => marble.status.pending === 0 && marble.status.sync === 'saved')
  .catch(async (e) => { throw new Error(`not saved: ${JSON.stringify(await page.evaluate(() => ({ ...marble.status, waiting: marble.together?.waiting })))}\n${e.message}`); });

// One of the starters as a document, with ids that are the same every time.
export async function starter(host, app, which, change = (s) => s) {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const [page, runtime] = await Promise.all([`templates/${which}.mrbl`, 'lib/records/marble-records.js'].map((f) => fs.readFile(path.join(ROOT, f), 'utf8')));
  let n = 0;
  await host.make(app, change(page.replaceAll('__TITLE__', 'Home').replaceAll('__TODAY__', '2026-05-04').replace(/__ID__/g, () => `el${String(n += 1).padStart(6, '0')}`)).replace('__SCRIPT__', () => `<script data-marble-id="runtime1">\n${runtime}\n</script>`));
}
// An element's id by the words in it, inside something.
export const idBy = (page, sel, text) => page.evaluate(([s, t]) => [...document.querySelectorAll(s)].find((e) => !t || e.textContent.includes(t) || e.value === t)?.closest('[data-marble-id]')?.dataset.marbleId ?? null, [sel, text]);
// What is drawn about other people: marks, labels, and who is at it.
export const shown = (page) => page.evaluate(() => marbleRecords.people.shown());
// A button in a label over the page, by its words.
export const labelButton = (page, name) => page.locator('[data-marble-people] button', { hasText: name });
