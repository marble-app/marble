// Somebody else at work in a list of hundreds of parts costs the person in it
// nothing they can feel: their keys, their line, and what is drawn.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startHost, until } from './helpers/host.js';
import { close, person, saved, starter, words } from './helpers/tabs.js';

const N = 600;
let host, ada, ben;
before(async () => { host = await startHost(); ada = await person(host, 'Ada'); ben = await person(host, 'Ben'); });
after(async () => { await close(); await host?.end(); });

const longer = (html) => {
  const row = /  <li data-marble-id="[^"]*" class="row"[\s\S]*?<\/li>\n/g, one = html.match(row)[0];
  let k = 0;
  return html.replace(row, () => (k++ ? '' : '@@')).replace('@@', () => Array.from({ length: N }, (_, i) => one.replace('>Rent<', `>Bill ${i}<`).replace(/data-marble-id="[^"]*"/g, (m) => m.slice(0, -1) + 'n' + i + '"')).join(''));
};
// How long each key takes until the screen has it, in milliseconds.
const keys = async (page, text) => {
  await page.evaluate(() => { window.took = []; document.addEventListener('keydown', () => { const t = performance.now(); requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => window.took.push(performance.now() - t); c.port2.postMessage(0); }); }, true); });
  await page.keyboard.type(text, { delay: 45 });
  await page.waitForTimeout(100);
  const took = (await page.evaluate(() => window.took)).sort((a, b) => a - b);
  return { middle: took[took.length >> 1], slow: took[Math.floor(took.length * 0.9)] };
};

test(`typing in a list of ${N} while somebody types above: every key at once, the line where it was, all of both in the file`, async () => {
  await starter(host, 'long', 'bills', longer);
  const a = await ada.tab('long'), b = await ben.tab('long');
  const mine = a.locator('li.row .t').nth(20), theirs = b.locator('li.row .t').nth(16);
  await mine.click(); await a.keyboard.press('End');
  const alone = await keys(a, ' and the first of these');
  // Every frame as it was painted. Asking the element instead can land between a key
  // and its frame, before the browser has put the scroll right. A line that grows
  // because its own writer filled it has moved itself, so it is measured from there on.
  await mine.evaluate((e) => {
    let at = null, tall = 0; window.far = 0; window.seen = 0;
    const look = () => { const o = new IntersectionObserver(([x]) => { o.disconnect(); const { top, height } = x.boundingClientRect; if (height !== tall) { at = top; tall = height; } window.far = Math.max(window.far, Math.abs(top - at)); window.seen++; requestAnimationFrame(look); }); o.observe(e); };
    look();
  });
  await theirs.click(); await b.keyboard.press('End');
  const typing = b.keyboard.type(' with a good many words written while the other one is', { delay: 40 });
  const both = await keys(a, ' and here is the second');
  await typing;
  const { far, frames } = await a.evaluate(() => ({ far: window.far, frames: window.seen }));
  assert.ok(frames > 20, `only ${frames} frames were looked at`);
  assert.ok(far <= 2, `the line moved ${far} px`);
  assert.ok(both.middle < Math.max(50, alone.middle * 2.5), `a key took ${both.middle.toFixed(0)} ms with company, ${alone.middle.toFixed(0)} alone`);
  await saved(a); await saved(b);
  const id = await mine.getAttribute('data-marble-id'), other = await theirs.getAttribute('data-marble-id');
  await until(async () => /second$/.test(await words(b, id)) && /other one is$/.test(await words(a, other)), { says: 'both lines on both screens' });
  assert.equal(await words(a, id), 'Bill 20 and the first of these and here is the second');
  assert.equal(await words(b, other), 'Bill 16 with a good many words written while the other one is');
  assert.deepEqual([...ada.errors, ...ben.errors], []);
  console.log(`# a key: ${alone.middle.toFixed(1)} ms alone (9 in 10 under ${alone.slow.toFixed(1)}), ${both.middle.toFixed(1)} with somebody else typing (${both.slow.toFixed(1)})`);
});
