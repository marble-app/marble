// Real browser tabs on a real host. A person is a browser context (their own
// storage, so their own name), and a second tab or device of theirs shares it.
import { chromium } from 'playwright';

let browser = null;
export const open = async () => (browser ??= await chromium.launch());
export const close = async () => { await browser?.close(); browser = null; };

export async function person(host, name, { width = 900, height = 700, touch = false } = {}) {
  const ctx = await (await open()).newContext({ viewport: { width, height }, hasTouch: touch, isMobile: false });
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
export const saved = (page) => page.waitForFunction(() => marble.status.pending === 0 && marble.status.sync === 'saved');
