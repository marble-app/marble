// The carrier's half of saving, driven against a host whose every answer the test
// chooses: an edit is never silently lost, a retry never applies twice, nothing
// waits forever, and the status the page is given is true.
//
// The host here is fake on purpose. It keeps what it applied by batch id, the way
// a host that speaks the protocol has to, so "applied once" can be counted rather
// than inferred from a file.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CARRIER = fs.readFileSync(path.join(ROOT, 'runtime', 'marble.js'), 'utf8');
const AFFORDANCES = fs.readFileSync(path.join(ROOT, 'lib', 'affordances.js'), 'utf8');

const PAGE = `<!doctype html>
<html lang="en" data-marble="1"><head><title>doc</title></head>
<body><main data-marble-id="root"><p data-marble-id="p1">hello</p></main>
<script src="/marble.js" data-marble-app="doc"></script></body></html>`;

// The same page carrying the affordance template, status pill included.
const PILL_PAGE = PAGE.replace('<script src="/marble.js"', '<script src="/affordances.js"></script><script src="/marble.js"');

async function waitFor(predicate, { timeout = 10000, interval = 40 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, interval));
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// `answer(post)` decides each POST /ops: 'ok', a status number, 'drop' (apply,
// then cut the connection before answering), 'lose' (cut it without applying),
// 'hang' (never answer), or 'stall' (hold it until release()).
function fakeHost(answer = () => 'ok') {
  const host = {
    posts: [],
    handed: [], // what a page handed over as it went; refused, as a host from before that does
    applied: new Map(),
    reads: 0,
    held: [],
    answer,
  };

  const apply = (post) => {
    if (host.applied.has(post.batch)) return { replay: true };
    host.applied.set(post.batch, post.ops);
    return { replay: false };
  };
  const reply = (res, post) => {
    const { replay } = apply(post);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ sha: `sha-${host.applied.size}`, bytes: 1, applied: post.ops.length, ...(replay ? { replay } : {}) }));
  };

  host.release = () => {
    host.answer = () => 'ok';
    for (const { res, post } of host.held.splice(0)) {
      if (res.destroyed || res.writableEnded) apply(post);
      else reply(res, post);
    }
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/marble.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      return res.end(CARRIER);
    }
    if (req.method === 'GET' && url.pathname === '/affordances.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      return res.end(AFFORDANCES);
    }
    if (req.method === 'GET' && url.pathname === '/a/doc') {
      host.reads += 1;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(host.page ?? PAGE);
    }
    if (url.pathname === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(':\n\n');
      return;
    }
    if (url.pathname === '/presence') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end('{}');
    }
    if (req.method === 'POST' && url.pathname === '/ops') {
      let body = '';
      for await (const chunk of req) body += chunk;
      if (url.searchParams.get('several') === '1') {
        host.handed.push(JSON.parse(body).map(({ as, ops }) => ({ batch: new URLSearchParams(as).get('batch'), ops })));
        res.writeHead(400);
        return res.end();
      }
      const post = {
        batch: url.searchParams.get('batch'),
        client: url.searchParams.get('client'),
        ops: JSON.parse(body),
      };
      host.posts.push(post);
      const tries = host.posts.filter((p) => p.batch === post.batch).length;
      const what = host.answer(post, tries);
      if (what === 'ok') return reply(res, post);
      if (what === 'drop') {
        apply(post);
        return req.socket.destroy();
      }
      if (what === 'lose') return req.socket.destroy();
      if (what === 'hang') return;
      if (what === 'stall') {
        host.held.push({ res, post });
        return;
      }
      res.writeHead(what, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { reason: 'stale base' } }));
    }
    res.writeHead(404);
    res.end();
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      host.base = `http://127.0.0.1:${server.address().port}`;
      host.close = () => {
        server.closeAllConnections();
        server.close();
      };
      resolve(host);
    });
  });
}

async function open(t, host, tuning = {}) {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  t.after(async () => {
    await browser.close();
    host.close();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.addInitScript((tune) => {
    window.marbleSyncTuning = tune;
    window.seen = [];
    document.addEventListener('marble:status', (e) => window.seen.push(e.detail));
  }, { backoff: 150, ...tuning });
  await page.goto(`${host.base}/a/doc`);
  await page.waitForFunction(() => Boolean(window.marble));
  return { page, errors, context };
}

const insert = (page, id, text) =>
  page.evaluate(
    ([id, text]) => window.marble.op({ type: 'insert', parentId: 'root', beforeId: null, html: `<p data-marble-id="${id}">${text}</p>` }),
    [id, text],
  );
const flush = (page) => page.evaluate(() => window.marble.flush());
const syncs = (page) => page.evaluate(() => window.seen.map((d) => d.sync));
const status = (page) => page.evaluate(() => window.marble.status);
const isBatchId = (id) => /^b[0-9a-z]{12}$/.test(id);

test('a batch keeps its id across retries, and 503 then 200 applies it once', async (t) => {
  const host = await fakeHost((post, tries) => (tries === 1 ? 503 : 'ok'));
  const { page, errors } = await open(t, host);

  await insert(page, 'n1', 'one');
  await flush(page);
  // flush() came back after one failure rather than waiting out the retry.
  assert.equal((await status(page)).sync, 'retrying');
  assert.equal((await status(page)).pending, 1);

  await waitFor(async () => (await status(page)).sync === 'saved');
  assert.equal(host.posts.length, 2);
  assert.ok(isBatchId(host.posts[0].batch), host.posts[0].batch);
  assert.equal(host.posts[1].batch, host.posts[0].batch, 'the retry is the same batch');
  assert.equal(host.applied.size, 1);
  assert.equal((await status(page)).sha, 'sha-1');

  const seen = await syncs(page);
  assert.deepEqual(seen, ['saving', 'retrying', 'retrying', 'saved']);
  const legacy = await page.evaluate(() => window.seen.map((d) => d.state));
  assert.deepEqual(legacy, ['saving', 'error', 'error', 'saved'], 'older pages still read state');
  assert.deepEqual(errors, []);
});

test('a response lost on the way back is sent again under the same id and not applied twice', async (t) => {
  const host = await fakeHost((post, tries) => (tries === 1 ? 'drop' : 'ok'));
  const { page } = await open(t, host);

  await insert(page, 'n1', 'one');
  await flush(page);
  await waitFor(async () => (await status(page)).sync === 'saved');

  assert.equal(host.posts.length, 2);
  assert.equal(host.posts[1].batch, host.posts[0].batch);
  assert.equal(host.applied.size, 1, 'applied once');
});

test('a refusal drops the batch, says why, and puts the page back', async (t) => {
  const host = await fakeHost(() => 409);
  const { page } = await open(t, host);
  const readsBefore = host.reads;

  await insert(page, 'n1', 'one');
  await page.evaluate(() => window.marble.apply({ type: 'insert', parentId: 'root', beforeId: null, html: '<p data-marble-id="n1">one</p>' }));
  await flush(page);

  const last = await page.evaluate(() => window.seen.at(-1));
  assert.equal(last.sync, 'refused');
  assert.equal(last.state, 'error');
  assert.equal(last.reason, 'stale base');
  assert.equal(last.message, 'stale base');
  await waitFor(() => host.reads > readsBefore);
  await waitFor(async () => !(await page.evaluate(() => document.querySelector('[data-marble-id="n1"]'))));

  await sleep(600);
  assert.equal(host.posts.length, 1, 'a refused batch is not retried');
  assert.equal((await status(page)).pending, 0);
});

test('a request with no answer times out and goes again under the same id', async (t) => {
  const host = await fakeHost((post, tries) => (tries === 1 ? 'hang' : 'ok'));
  const { page } = await open(t, host, { timeout: 700 });

  await insert(page, 'n1', 'one');
  const started = Date.now();
  await flush(page);
  assert.ok(Date.now() - started < 3000, 'flush did not wait for the hung request');
  assert.equal((await status(page)).sync, 'retrying');
  assert.match((await status(page)).reason, /no answer/);

  await waitFor(async () => (await status(page)).sync === 'saved');
  assert.equal(host.posts.length, 2);
  assert.equal(host.posts[1].batch, host.posts[0].batch);
  assert.equal(host.applied.size, 1);
});

test('signed out keeps the edits; repeated network failure reads as offline', async (t) => {
  let mode = 401;
  const host = await fakeHost(() => mode);
  const { page } = await open(t, host, { backoff: 100 });

  await insert(page, 'n1', 'one');
  await flush(page);
  assert.equal((await status(page)).sync, 'signed-out');
  assert.equal((await status(page)).pending, 1);

  mode = 'lose';
  await waitFor(async () => (await status(page)).sync === 'offline');
  await insert(page, 'n2', 'two');
  await flush(page);
  const offline = await status(page);
  assert.equal(offline.pending, 2);
  assert.equal(offline.message, 'Offline · 2 edits waiting');
  assert.ok(offline.attempt >= 3);
  assert.ok(offline.retryAt > Date.now() - 1000);

  mode = 'ok';
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await waitFor(async () => (await status(page)).sync === 'saved');
  const landed = [...host.applied.values()].flat().map((op) => op.html);
  assert.equal(landed.length, 2);
  assert.equal(host.applied.size, 2, 'the waiting edit went as its own batch, after the first');
});

test('edits waiting when the page reloads land after it, exactly once', async (t) => {
  const host = await fakeHost(() => 'stall');
  const { page, errors } = await open(t, host);

  await insert(page, 'n1', 'one');
  await insert(page, 'n2', 'two');
  page.evaluate(() => window.marble.flush()).catch(() => {});
  await waitFor(() => host.held.length === 1);
  const first = host.held[0].post;
  // Queued and not yet sent when the page goes.
  await insert(page, 'n3', 'three');

  await page.reload();
  await page.waitForFunction(() => Boolean(window.marble));

  // The page that went handed over both, in order and once. This host will not take
  // them that way, so they are the next visit's to send.
  await waitFor(() => host.handed.length === 1);
  assert.deepEqual(host.handed[0].map((b) => b.batch)[0], first.batch);
  assert.equal(host.handed[0].flatMap((b) => b.ops).length, 3);

  // The new page sends the old page's batches first, under their own ids, and
  // nothing behind them while the first has no answer.
  await waitFor(() => host.posts.filter((p) => p.batch === first.batch).length === 2);
  await sleep(300);
  assert.equal(host.posts.length, 2, 'nothing overtook the unanswered batch');
  assert.equal(host.handed.length, 1);

  host.release();
  await waitFor(async () => (await status(page)).sync === 'saved' && (await status(page)).pending === 0);

  const landed = [...host.applied.values()].flat().map((op) => /data-marble-id="(n\d)"/.exec(op.html)[1]);
  assert.deepEqual(landed.sort(), ['n1', 'n2', 'n3'], 'every edit landed once');
  // Each edit travelled under one id, so a host keying on ids applies it once.
  for (const id of ['n1', 'n2', 'n3']) {
    const ids = new Set(host.posts.filter((p) => p.ops.some((op) => op.html.includes(`"${id}"`))).map((p) => p.batch));
    assert.equal(ids.size, 1, `${id} went under ${[...ids].join(', ')}`);
  }
  // Under the client that made them, not the page that sent them.
  assert.ok(host.posts.filter((p) => p.batch === first.batch).every((p) => p.client === first.client));

  const outbox = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const request = indexedDB.open('marble-outbox');
        request.onsuccess = () => {
          const all = request.result.transaction('batches').objectStore('batches').getAll();
          all.onsuccess = () => resolve(all.result.length);
        };
      }),
  );
  assert.equal(outbox, 0, 'the outbox is empty once the host has everything');
  assert.deepEqual(errors, []);
});

test('edits from more than a week ago are held and shown, not sent', async (t) => {
  const host = await fakeHost(() => 'stall');
  const { page } = await open(t, host);
  await insert(page, 'n1', 'one');
  page.evaluate(() => window.marble.flush()).catch(() => {});
  await waitFor(() => host.held.length === 1);

  // Seen again as if a week had gone by.
  await page.addInitScript(() => {
    window.marbleSyncTuning = { ...window.marbleSyncTuning, holdAfter: 0 };
  });
  await page.reload();
  await page.waitForFunction(() => Boolean(window.marble));
  await waitFor(async () => (await status(page)).sync === 'held');
  const shown = await status(page);
  assert.equal(shown.held, 1);
  assert.equal(shown.state, 'error');
  assert.equal(await page.evaluate(() => window.marble.outbox.held().length), 1);

  host.release();
  const posts = host.posts.length;
  await sleep(400);
  assert.equal(host.posts.length, posts, 'nothing was sent on its own');

  await page.evaluate(() => window.marble.outbox.send());
  await waitFor(async () => (await status(page)).sync === 'saved');
  assert.equal(host.applied.size, 1);
});

test('with no IndexedDB the carrier still saves, from memory', async (t) => {
  const host = await fakeHost((post, tries) => (tries === 1 ? 503 : 'ok'));
  const browser = await chromium.launch();
  t.after(async () => {
    await browser.close();
    host.close();
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.addInitScript(() => {
    window.marbleSyncTuning = { backoff: 100 };
    Object.defineProperty(window, 'indexedDB', {
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    });
  });
  await page.goto(`${host.base}/a/doc`);
  await page.waitForFunction(() => Boolean(window.marble));
  await insert(page, 'n1', 'one');
  await flush(page);
  await waitFor(async () => (await status(page)).sync === 'saved');
  assert.equal(host.applied.size, 1);
  assert.deepEqual(errors, []);
});

test('the status pill says what is happening in plain words', async (t) => {
  let mode = 503;
  const host = await fakeHost(() => mode);
  host.page = PILL_PAGE;
  const { page, errors } = await open(t, host, { backoff: 100 });
  await page.waitForFunction(() => Boolean(document.querySelector('.marble-status')));
  const pill = page.locator('.marble-status');
  const says = async (words) => {
    await waitFor(async () => (await pill.textContent()) === words || null).catch(async () => {
      assert.fail(`the pill said "${await pill.textContent()}", not "${words}"`);
    });
  };

  mode = 503;
  await insert(page, 'n1', 'one');
  await flush(page);
  await says('Not saved yet · retrying');
  assert.equal(await pill.getAttribute('data-sync'), 'retrying');

  mode = 'lose';
  await says('Offline · 1 edit waiting');

  mode = 401;
  await says('Signed out · 1 edit waiting');

  mode = 409;
  await says('Couldn’t save: stale base');

  mode = 'ok';
  await insert(page, 'n2', 'two');
  await flush(page);
  await says('Saved');
  assert.deepEqual(errors, []);
});
