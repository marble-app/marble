// Leaving a page. What was typed a moment before the tab closed, the link was
// followed or the frame was taken away is in the file, once, whatever was still
// on its way: Marble's own host, a real browser, and answers that take a while.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.MARBLE_TEST_PORT || 3961) + 10; // beside the other suites, which may be running
let dir, host, front, base, browser, RT;
let lag = 0; // how long the host takes to answer an edit it has already taken
const posts = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, timeout = 6000) {
  const end = Date.now() + timeout;
  for (;;) { if (await fn()) return; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(40); }
}
before(async () => {
  RT = await fs.readFile(path.join(ROOT, 'lib/records/marble-records.js'), 'utf8');
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-leaving-'));
  host = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), MARBLE_APPS: dir, MARBLE_LOG: path.join(dir, '.marble') }, stdio: 'ignore' });
  await until(() => fetch(`http://localhost:${PORT}/docs`).then((r) => r.ok).catch(() => false), 'the host');
  front = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const edit = req.method === 'POST' && req.url.startsWith('/ops');
      if (edit) posts.push({ url: new URL(req.url, 'http://x'), body: JSON.parse(Buffer.concat(chunks)) });
      const up = http.request({ port: PORT, path: req.url, method: req.method, headers: { ...req.headers, host: `localhost:${PORT}` } }, (a) => {
        const go = () => { res.writeHead(a.statusCode, a.headers); a.pipe(res); };
        if (edit && lag) setTimeout(go, lag); else go();
      });
      up.on('error', () => res.destroy());
      res.on('close', () => { if (req.method === 'GET') up.destroy(); });
      up.end(Buffer.concat(chunks));
    });
  });
  await new Promise((r) => front.listen(0, r));
  base = `http://localhost:${front.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); front.closeAllConnections(); front.close(); host.kill(); await new Promise((r) => host.once('exit', r)); await fs.rm(dir, { recursive: true, force: true }); });

let n = 0;
async function doc(body, { runtime = true } = {}) {
  const name = `d${n++}`, file = path.join(dir, `${name}.mrbl`);
  await fs.writeFile(file, `<!doctype html>\n<html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">${name}</title></head><body data-marble-id="b">\n${body}\n<script data-marble-id="rt">${runtime ? RT : ''}</script></body></html>`);
  const read = async () => { const s = await fs.readFile(file, 'utf8'); return s.slice(s.indexOf('<body'), s.indexOf('<script data-marble-id="rt"')); };
  return { name, read, holds: (re, what) => until(async () => re.test(await read()), what || String(re)) };
}
async function open(d, context) {
  const page = await (context ?? await browser.newContext()).newPage();
  page.setDefaultTimeout(6000);
  await page.goto(`${base}/a/${d.name}`);
  await page.waitForFunction(() => {
    const w = document.querySelector('[data-marble-id="w"]');
    return window.marble && (!w || w.isContentEditable || w.localName === 'input' || w.localName === 'textarea') && (!document.querySelector('[data-marble-part]') || window.marbleRecords);
  });
  return page;
}
const caretAtEnd = (on, id = 'w') => on.locator(`[data-marble-id="${id}"]`).evaluate((el) => {
  el.focus();
  if (el.type === 'number') return;
  if (el.setSelectionRange) return el.setSelectionRange(1e6, 1e6);
  const s = getSelection(); s.selectAllChildren(el); s.collapseToEnd();
});
const part = (inner, decl, attrs = '') => `<div data-marble-id="p" data-marble-part="note { ${decl} }" ${attrs}>${inner}</div>`;
const TITLE = part('<h2 data-marble-id="w" data-marble-field="title">One</h2>', 'title: words');

const KINDS = {
  words: [TITLE, / two three</],
  'rich words': [part('<div data-marble-id="w" data-marble-field="body">One <b data-marble-id="b1">bold</b></div>', 'body: rich'), /two three/],
  'a text box': [part('<textarea data-marble-id="w" data-marble-bind="note"></textarea><p data-marble-id="q" data-marble-field="note">One</p>', 'note: words'), />One two three</],
  'a number': [part('<input type="number" data-marble-id="w" data-marble-field="n">', 'n: number'), /data-n="123"/, '123'],
  'a box the page wired itself': ['<input data-marble-id="w" value="One"><script data-marble-id="own">{const w=document.querySelector(\'[data-marble-id="w"]\');w.addEventListener("change",()=>marble.op({type:"setAttr",id:"w",name:"value",value:w.value},{immediate:true}));}</script>', /value="One two three"/],
  'words the page files on blur': ['<p contenteditable="true" data-marble-id="w">One</p><script data-marble-id="own">{const w=document.querySelector(\'[data-marble-id="w"]\');w.addEventListener("blur",()=>marble.op({type:"setText",id:"w",text:w.textContent},{immediate:true}));}</script>', / two three</],
};
// A browser gives a closing tab half a second, and on a very busy computer ends it
// before its last message is out (2 in 500 with the machine at twice its load).
// Then the next visit has it. Never lost, and hardly ever late.
let late = 0;
for (const [what, [body, want, typed = ' two three']] of Object.entries(KINDS)) {
  test(`${what}: the last of it is in the file when the page is left, and when the tab is closed`, async () => {
    for (const leave of [(p) => p.goto('about:blank'), (p) => p.close()]) for (const wait of [0, 300]) {
      lag = wait;
      const d = await doc(body), page = await open(d);
      await caretAtEnd(page);
      await page.keyboard.type(typed, { delay: 15 });
      const context = page.context();
      await leave(page);
      await d.holds(want, what).catch(async () => {
        late += 1;
        await open(d, context);
        await d.holds(want, `${what}, even on the next visit, answers after ${wait} ms`);
      });
      await context.close();
    }
    lag = 0;
    assert.ok(late <= 2, `${late} of 24 had to wait for the next visit`);
  });
}

test('words typed while an earlier save is unanswered go in the same request, after it, and land once', async () => {
  lag = 600;
  const d = await doc(part('<h2 data-marble-id="w" data-marble-field="title">One</h2><ul data-marble-id="ul"></ul>', 'title: words')), page = await open(d);
  const from = posts.length;
  await page.evaluate(() => marble.op({ type: 'insert', parentId: 'ul', beforeId: null, html: '<li data-marble-id="li1">milk</li>' }, { immediate: true }));
  await until(() => posts.length > from, 'the first save on its way');
  await caretAtEnd(page);
  await page.keyboard.type(' last');
  const context = page.context();
  await page.goto('about:blank');
  await d.holds(/One last/);
  const [last, ...more] = posts.slice(from).filter((p) => p.url.searchParams.get('several') === '1');
  assert.ok(last, 'handed over together');
  assert.equal(more.length, 0, 'and once');
  assert.equal(new URLSearchParams(last.body[0].as).get('batch'), posts[from].url.searchParams.get('batch'), 'the one on its way first, under its own name');
  // The next visit sends what it cannot know landed; the host knows.
  lag = 0;
  const again = await open(d, context);
  await until(() => again.evaluate(() => marble.status.sync === 'saved' && !Object.keys(localStorage).some((k) => k.startsWith('marble-left'))), 'the next visit settling');
  await sleep(200);
  assert.equal((await d.read()).match(/milk/g).length, 1);
  assert.equal((await d.read()).match(/ last/g).length, 1);
  await context.close();
});

test('one batch the host refuses does not hold up the ones after it', async () => {
  const d = await doc(TITLE);
  const as = (id) => `app=${d.name}&client=c1&batch=${id}`;
  const answer = await (await fetch(`${base}/ops?app=${d.name}&client=c1&several=1`, { method: 'POST', body: JSON.stringify([
    { as: as('b1'), ops: [{ type: 'nonsense', id: 'w' }] },
    { as: 'app=another&client=c1&batch=b2', ops: [{ type: 'setText', id: 'w', text: 'elsewhere' }] },
    { as: as('b3'), ops: [{ type: 'setText', id: 'w', text: 'Kept' }] },
  ]) })).json();
  assert.deepEqual(answer.results.map((r) => r.ok), [false, false, true]);
  await d.holds(/>Kept</);
});

test('with no network as the page goes, and with more than a browser will hand over, the next visit sends it', async () => {
  for (const big of [false, true]) {
    const d = await doc(part('<textarea data-marble-id="w" data-marble-bind="note"></textarea><p data-marble-id="q" data-marble-field="note">One</p>', 'note: words'));
    const context = await browser.newContext(), page = await open(d, context);
    await caretAtEnd(page);
    if (big) await page.keyboard.insertText(` ${'long '.repeat(20000)}`);
    else await context.setOffline(true);
    await page.keyboard.type(' last');
    await page.close();
    await sleep(300);
    assert.doesNotMatch(await d.read(), / last/, 'nothing could be sent');
    await context.setOffline(false);
    const again = await open(d, context);
    await d.holds(/ last</, big ? 'a long text' : 'words from offline');
    await until(() => again.evaluate(() => document.querySelector('textarea').value.endsWith(' last')), 'and on the screen');
    await context.close();
  }
});

test('a page taken out of the page around it leaves its words in the file, and that page goes on', async () => {
  const outer = await doc('<p data-marble-id="x">Around it</p>', { runtime: false });
  for (const pause of [0, 150]) {
    const d = await doc(TITLE), page = await open(outer);
    await page.evaluate((src) => { const f = document.createElement('iframe'); f.src = src; document.body.append(f); }, `/a/${d.name}`);
    await until(() => page.frames().some((f) => f.url().endsWith(`/${d.name}`)), 'the frame');
    const inner = page.frames().find((f) => f.url().endsWith(`/${d.name}`));
    await inner.waitForFunction(() => window.marble && window.marbleRecords);
    await caretAtEnd(inner);
    await page.keyboard.type(' two', { delay: 30 });
    await sleep(pause);
    await page.keyboard.type(' last');
    // Without a limit a tab that has stopped would hold the test up for ever.
    const went = await Promise.race([page.evaluate(() => { document.querySelector('iframe').remove(); return new Promise((r) => setTimeout(() => r('going on'), 100)); }), sleep(4000).then(() => 'stopped')]);
    assert.equal(went, 'going on');
    await d.holds(/One two last/);
    await page.context().close();
  }
});

test('a box half written in when the page is put away is filed, and a half-typed number is left alone', async () => {
  const away = (page) => page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); });
  const d = await doc(part('<textarea data-marble-id="w" data-marble-bind="note"></textarea><p data-marble-id="q" data-marble-field="note">One</p>', 'note: words')), page = await open(d);
  await caretAtEnd(page);
  await page.keyboard.type(' two');
  await away(page);
  await d.holds(/>One two</);
  await page.keyboard.type(' three');
  assert.equal(await page.locator('textarea').inputValue(), 'One two three', 'they go on where they were');
  await page.locator('textarea').blur();
  await d.holds(/>One two three</);
  const m = await doc(part('<input type="number" data-marble-id="w" data-marble-field="n">', 'n: number'), {}), num = await open(m);
  await caretAtEnd(num);
  await num.keyboard.type('5');
  await num.locator('input').blur();
  await m.holds(/data-n="5"/);
  await caretAtEnd(num);
  await num.keyboard.type('e');
  await away(num);
  await sleep(300);
  assert.match(await m.read(), /data-n="5"/);
  await page.context().close(); await num.context().close();
});

test('words that land after the page was read again come onto the screen, from a host that only says it has them', async () => {
  const d = await doc(TITLE), context = await browser.newContext(), page = await open(d, context);
  const batch = { doc: d.name, id: 'blast0000001', client: 'gone', base: 0, created: Date.now(), ops: [{ type: 'setText', id: 'w', text: 'One last' }] };
  await page.evaluate(([key, note]) => localStorage.setItem(key, note), [`marble-left\n${d.name}\ngone`, JSON.stringify([batch])]);
  await context.route(/\/events/, (r) => r.abort()); // the live stream is late
  await context.route(`**/a/${d.name}`, async (r) => {
    const before = await r.fetch();
    await fetch(`${base}/ops?app=${d.name}&client=gone&batch=${batch.id}`, { method: 'POST', body: JSON.stringify(batch.ops) });
    await r.fulfill({ response: before });
  });
  await context.route(/\/ops\?.*batch=blast/, async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), ops: [], replay: true } }); });
  await page.reload();
  await until(() => page.locator('[data-marble-id="w"]').evaluate((el) => el.textContent === 'One last'), 'the words on the screen');
  assert.equal((await d.read()).match(/ last/g).length, 1);
  await context.close();
});
