// A list of hundreds of parts: what is drawn and what is held is what a short
// one gives, and the work for a key or a pointer move does not grow into it.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const N = 600;
let browser, RT, BILLS;
before(async () => {
  RT = await fs.readFile(path.join(ROOT, 'lib/records/marble-records.js'), 'utf8');
  BILLS = await fs.readFile(path.join(ROOT, 'templates/bills.mrbl'), 'utf8');
  browser = await chromium.launch();
});
after(() => browser?.close());

function long() {
  const row = /  <li data-marble-id="__ID__" class="row"[\s\S]*?<\/li>\n/g;
  const one = BILLS.match(row)[0];
  let k = 0, n = 0;
  return BILLS.replace(row, () => (k++ ? '' : '@@'))
    .replace('@@', () => Array.from({ length: N }, (_, i) => one.replace('>Rent<', `>Bill ${i}<`).replace('data-amount="1850"', 'data-amount="10"')).join(''))
    .replace(/__ID__/g, () => `i${n++}`).replace(/__TITLE__/g, 'Bills').replace('__SCRIPT__', () => `<script data-marble-id="rt">${RT}</script>`);
}
async function open(html = long()) {
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await page.goto('http://long.test/');
  await page.waitForFunction(() => document.querySelector('.who [data-marble-drawn]'));
  await page.evaluate(() => { window.draws = 0; document.addEventListener('marble:records', () => { window.draws += 1; }); });
  return page;
}

test('typing in a long list draws at the pauses, and ends up drawn', async () => {
  const page = await open();
  const words = page.locator('.row .t').nth(2);
  await words.click();
  await page.evaluate(() => { window.draws = 0; });
  await page.keyboard.type(' and more words here', { delay: 25 });
  const during = await page.evaluate(() => window.draws);
  assert.ok(during <= 6, `drew ${during} times for 20 keys`);
  // What it says is right at once, drawn or not.
  assert.match(await page.evaluate(() => JSON.stringify(window.marbleRecords.table())), /and more words here/);
  await page.waitForFunction(() => window.draws > 0);
  await words.blur();
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('a change in a long list reaches every total', async () => {
  const page = await open();
  const maya = () => page.locator('.who li').first().innerText();
  assert.match(await maya(), /gets back \$3,000/);
  const amount = page.locator('.row input').nth(4);
  await amount.fill('110');
  await amount.press('Tab');
  assert.match(await maya(), /gets back \$3,050/);
  await page.locator('.row button').nth(4).click();
  assert.match(await maya(), /gets back \$2,995/);
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('a drag over a long list holds the rows it went over and marks nothing else', async () => {
  const page = await open();
  const at = async (i) => { const b = await page.locator('.row .t').nth(i).boundingBox(); return [b.x + 3, b.y + b.height / 2]; };
  const [a, b] = [await at(1), await at(6)];
  await page.mouse.move(...a);
  await page.mouse.down();
  await page.mouse.move(b[0] + 20, b[1], { steps: 8 });
  await page.waitForTimeout(60);
  const held = () => page.evaluate(() => [...document.querySelectorAll('.row')].flatMap((r, i) => (r.classList.contains('marble-sel-whole') ? [i] : [])));
  assert.deepEqual(await held(), [1, 2, 3, 4, 5, 6]);
  await page.mouse.up();
  assert.deepEqual(await held(), [1, 2, 3, 4, 5, 6]);
  assert.equal(await page.evaluate(() => window.marbleRecords.selection().what), `6 bills of ${N}`);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.querySelectorAll('[class*="marble-sel"]:not(.marble-sel-box), .marble-unlit').length), 0);
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('while things are held, the browser highlights none of them itself, nor what lies between', async () => {
  const page = await open();
  const head = await page.locator('.who').boundingBox(), row = await page.locator('.row .t').nth(3).boundingBox();
  await page.mouse.move(head.x - 120, head.y - 4);
  await page.mouse.down();
  await page.mouse.move(row.x + 30, row.y + 8, { steps: 10 });
  await page.waitForTimeout(60);
  // Every letter the browser has selected is in something that is held, is
  // letters that are held, or is put out.
  const stray = await page.evaluate(() => {
    const s = getSelection(), r = s.rangeCount && !s.isCollapsed ? s.getRangeAt(0) : null, out = [];
    if (!r || !document.querySelector('.marble-sel-whole')) return out;
    const w = document.createTreeWalker(document.body, 4);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (n.data.trim() && n.parentElement.getClientRects().length && r.intersectsNode(n) && !n.parentElement.closest('.marble-sel-whole, .marble-unlit, .marble-sel-text, .marble-sel-letters')) out.push(n.data.trim());
    return out;
  });
  assert.deepEqual(stray, []);
  await page.mouse.up();
  await page.close();
});
