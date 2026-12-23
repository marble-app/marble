// The carrier's half of step 2: a page keeps its place in the document's
// history. It is driven against a fake host that speaks the contract the drive's
// host speaks (versions, batch frames, catch-up, reset, fixes, and one WebSocket
// per tab carrying every stream), so what the page does with each kind of
// answer can be watched and counted.
//
// The host's document is real (the package's patcher applies every batch), and
// its text merge is the carrier's own mergeText, read out of runtime/marble.js,
// so a test that types on both sides checks the two halves agree.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { applyOps, sliceOf } from '../server/patcher.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CARRIER = fs.readFileSync(path.join(ROOT, 'runtime', 'marble.js'), 'utf8');
const AFFORDANCES = fs.readFileSync(path.join(ROOT, 'lib', 'affordances.js'), 'utf8');

const MERGE = CARRIER.slice(CARRIER.indexOf('// mergeText:begin'), CARRIER.indexOf('// mergeText:end'));
const { mergeText, mapOffset } = new Function(`${MERGE}\nreturn { mergeText, mapOffset };`)();

const DOC = `<!doctype html>
<html lang="en"><head><title>doc</title></head>
<body><main data-marble-id="root"><p data-marble-id="p1">hello world</p><p data-marble-id="p2" data-marble-editable>one two three</p></main>
<script src="/affordances.js"></script><script src="/marble.js" data-marble-app="doc"></script></body></html>`;

async function waitFor(predicate, { timeout = 10000, interval = 30, what = 'condition' } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, interval));
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const outer = (source, id) => sliceOf(source, id).html;
const textIn = (source, id) => decode(outer(source, id).replace(/<[^>]*>/g, ''));

// ------------------------------------------------------------ a WebSocket, by hand

// Just enough of RFC 6455 for a test: the handshake, masked text frames in,
// unmasked text frames out, close and ping.
function acceptSocket(req, socket) {
  const key = req.headers['sec-websocket-key'];
  const accept = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  const conn = { onmessage: null, onclose: null, closed: false };
  const frame = (opcode, payload) => {
    const len = payload.length;
    const head = len < 126 ? Buffer.from([0x80 | opcode, len])
      : len < 65536 ? Buffer.from([0x80 | opcode, 126, len >> 8, len & 255])
      : Buffer.concat([Buffer.from([0x80 | opcode, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(len)); return b; })()]);
    return Buffer.concat([head, payload]);
  };
  conn.send = (value) => {
    if (conn.closed) return;
    socket.write(frame(1, Buffer.from(JSON.stringify(value))));
  };
  conn.close = () => {
    if (conn.closed) return;
    conn.closed = true;
    socket.destroy();
    conn.onclose?.();
  };
  let buffer = Buffer.alloc(0);
  let pieces = [];
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      if (buffer.length < 2) return;
      const fin = buffer[0] & 0x80;
      const opcode = buffer[0] & 0x0f;
      let len = buffer[1] & 0x7f;
      let at = 2;
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        at = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        len = Number(buffer.readBigUInt64BE(2));
        at = 10;
      }
      const masked = buffer[1] & 0x80;
      const mask = masked ? buffer.subarray(at, at + 4) : null;
      if (masked) at += 4;
      if (buffer.length < at + len) return;
      const payload = Buffer.from(buffer.subarray(at, at + len));
      if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      buffer = buffer.subarray(at + len);
      if (opcode === 8) {
        conn.close();
        return;
      }
      if (opcode === 9) {
        socket.write(frame(10, payload));
        continue;
      }
      if (opcode === 1 || opcode === 0) {
        pieces.push(payload);
        if (fin) {
          const text = Buffer.concat(pieces).toString('utf8');
          pieces = [];
          try {
            conn.onmessage?.(JSON.parse(text));
          } catch {
            // not JSON
          }
        }
      }
    }
  });
  socket.on('close', () => {
    if (!conn.closed) {
      conn.closed = true;
      conn.onclose?.();
    }
  });
  socket.on('error', () => {});
  return conn;
}

// Reads an SSE response into events, the way a host forwarding a stream into
// the socket would.
function readSse(res, onEvent) {
  let buffer = '';
  let event = { data: [], event: '', id: null };
  res.setEncoding('utf8');
  res.on('data', (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).replace(/\r$/, '');
      buffer = buffer.slice(nl + 1);
      if (!line) {
        if (event.data.length) onEvent({ event: event.event || 'message', data: event.data.join('\n'), id: event.id });
        event = { data: [], event: '', id: null };
        continue;
      }
      if (line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'data') event.data.push(value);
      else if (field === 'event') event.event = value;
      else if (field === 'id') event.id = value;
    }
  });
}

// ------------------------------------------------------------------ the host

// `host.ws`: 'ok' (accept the socket), 'refuse' (answer the upgrade 404), or
// 'hang' (never answer it). `host.rebase(post)` may return { ops, fixes } to
// answer a batch with something other than what it sent.
function fakeHost({ source = DOC, ws = 'ok' } = {}) {
  const host = {
    source,
    v: 7,
    log: [],
    ws,
    upgrades: 0,
    sockets: new Set(),
    subs: [],
    directStreams: 0,
    catchUps: [],
    reads: 0,
    posts: [],
    listeners: new Set(),
    applied: new Map(),
    streams: new Map(),
    hold: null,
    resetBelow: -1,
    rebase: null,
  };

  const sha = () => crypto.createHash('sha256').update(host.source).digest('hex');
  const served = () =>
    host.source.replace('<head>', `<head><meta name="marble-version" content="${host.v}">`);

  const frameOf = (entry) => `id: ${entry.v}\nevent: batch\ndata: ${JSON.stringify(entry)}\n\n`;

  // One accepted batch: applied, numbered, logged, and told to everyone else.
  host.accept = (ops, { client = 'other', batch = `r${host.log.length}`, by = 'person', silent = false } = {}) => {
    const before = {};
    for (const op of ops) if (op.type === 'setText') before[op.id] = textIn(host.source, op.id);
    host.source = applyOps(host.source, ops);
    host.v += 1;
    const entry = { v: host.v, client, batch, by, ops };
    host.log.push({ ...entry, before });
    if (!silent) host.tell(entry);
    return entry;
  };
  // An outside write of the whole document, which the host cannot say as ops:
  // numbered and logged like any batch, but heard about as a bare `changed`.
  host.outside = (next, { event = null } = {}) => {
    host.source = next;
    host.v += 1;
    host.log.push({ v: host.v, client: 'outside', batch: `o${host.v}`, by: 'outside', before: {} });
    for (const listener of host.listeners) listener.res.write(event ? `event: ${event}\ndata: {}\n\n` : 'data: changed\n\n');
  };
  host.tell = (entry) => {
    for (const listener of host.listeners) {
      if (listener.client === entry.client) continue;
      listener.res.write(frameOf({ v: entry.v, client: entry.client, batch: entry.batch, by: entry.by, ops: entry.ops }));
    }
  };

  // The contract's rule 3, for setText only: a concurrent setText on the same
  // element is merged three ways against the text before the earliest of them.
  const rebaseText = (ops, base, client) => {
    const fixes = [];
    const out = ops.map((op) => {
      if (op.type !== 'setText') return op;
      const concurrent = host.log.filter((e) => e.v > base && e.client !== client && e.before[op.id] !== undefined);
      if (!concurrent.length) return op;
      const merged = mergeText(concurrent[0].before[op.id], textIn(host.source, op.id), op.text).text;
      if (merged !== op.text) fixes.push(op.id);
      return { ...op, text: merged };
    });
    return { ops: out, fixIds: fixes };
  };

  const answerPost = async (req, res, url) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const post = {
      batch: url.searchParams.get('batch'),
      client: url.searchParams.get('client'),
      base: url.searchParams.has('base') ? Number(url.searchParams.get('base')) : null,
      ops: JSON.parse(body),
    };
    host.posts.push(post);
    if (host.applied.has(post.batch)) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ...host.applied.get(post.batch), replay: true }));
    }
    const base = post.base ?? host.v;
    const custom = host.rebase?.(post);
    const { ops, fixIds } = custom ?? rebaseText(post.ops, base, post.client);
    const entry = host.accept(ops, { client: post.client, batch: post.batch });
    const fixes = custom?.fixes ?? fixIds.map((id) => ({ id, html: outer(host.source, id) }));
    const answer = { ok: true, v: entry.v, sha: sha(), bytes: host.source.length, applied: ops.length, ops, forks: [], dropped: [], fixes, ...host.answerExtra };
    host.applied.set(post.batch, answer);
    if (host.hold) await host.hold;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(answer));
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const viaSocket = req.headers['x-via-socket'] === '1';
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
      if (host.bare) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(host.source);
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Marble-Version': String(host.v) });
      return res.end(served());
    }
    if (url.pathname === '/events') {
      if (!viaSocket) host.directStreams += 1;
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      res.write(':\n\n');
      const after = req.headers['last-event-id'] ?? url.searchParams.get('since');
      if (/^\d+$/.test(after ?? '')) {
        for (const e of host.log) if (e.v > Number(after) && e.client !== url.searchParams.get('client')) res.write(frameOf(e));
      }
      const listener = { client: url.searchParams.get('client'), res };
      host.listeners.add(listener);
      req.on('close', () => host.listeners.delete(listener));
      return;
    }
    if (url.pathname.startsWith('/s/')) {
      if (!viaSocket) host.directStreams += 1;
      const name = url.pathname.slice(3);
      if (name === 'missing') {
        res.writeHead(404);
        return res.end();
      }
      if (name === 'short') {
        const after = Number(req.headers['last-event-id'] ?? 0);
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        return res.end(`id: ${after + 1}\ndata: short-${after + 1}\n\n`);
      }
      const s = host.streams.get(name) ?? { events: [], open: new Set() };
      host.streams.set(name, s);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(':\n\n');
      const after = Number(req.headers['last-event-id'] ?? url.searchParams.get('since') ?? 0);
      for (const e of s.events) if (e.id > after) res.write(`id: ${e.id}\ndata: ${e.data}\n\n`);
      s.open.add(res);
      req.on('close', () => s.open.delete(res));
      return;
    }
    if (url.pathname === '/presence') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end('{}');
    }
    if (req.method === 'GET' && url.pathname === '/ops') {
      const since = Number(url.searchParams.get('since'));
      host.catchUps.push(since);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (since < host.resetBelow) return res.end(JSON.stringify({ v: host.v, reset: true }));
      return res.end(JSON.stringify({
        v: host.v,
        batches: host.log.filter((e) => e.v > since).map(({ before, ...e }) => e),
      }));
    }
    if (req.method === 'POST' && url.pathname === '/ops') return answerPost(req, res, url);
    res.writeHead(404);
    res.end();
  });

  // A tab's one socket. Each `sub` runs the ordinary SSE route for its URL with
  // the socket's cookies and the stream's last event id, and forwards what it
  // says as `ev` frames.
  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/sync/ws') return socket.destroy();
    host.upgrades += 1;
    if (host.ws === 'refuse') {
      socket.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    if (host.ws === 'hang') {
      socket.on('error', () => {});
      return;
    }
    const conn = acceptSocket(req, socket);
    const open = new Map();
    host.sockets.add(conn);
    conn.onclose = () => {
      host.sockets.delete(conn);
      for (const r of open.values()) r.destroy();
      open.clear();
    };
    conn.onmessage = (frame) => {
      if (frame.t === 'ping') return conn.send({ t: 'pong' });
      if (frame.t === 'unsub') {
        open.get(frame.id)?.destroy();
        open.delete(frame.id);
        return;
      }
      if (frame.t !== 'sub') return;
      host.subs.push(frame);
      const r = http.get(
        {
          host: '127.0.0.1',
          port: server.address().port,
          path: frame.url,
          headers: {
            'x-via-socket': '1',
            ...(req.headers.cookie ? { cookie: req.headers.cookie } : {}),
            ...(frame.lastEventId ? { 'last-event-id': frame.lastEventId } : {}),
          },
        },
        (res) => {
          if (res.statusCode !== 200) {
            conn.send({ t: 'err', id: frame.id, status: res.statusCode, reason: res.statusMessage });
            res.resume();
            return;
          }
          conn.send({ t: 'open', id: frame.id });
          readSse(res, (e) => conn.send({ t: 'ev', id: frame.id, event: e.event, data: e.data, ...(e.id !== null ? { lastEventId: e.id } : {}) }));
          res.on('end', () => {
            if (open.get(frame.id) === r) conn.send({ t: 'end', id: frame.id });
          });
        },
      );
      r.on('error', () => {});
      open.set(frame.id, r);
    };
  });

  host.tick = (name, data) => {
    const s = host.streams.get(name) ?? { events: [], open: new Set() };
    host.streams.set(name, s);
    const e = { id: s.events.length + 1, data: data ?? `${name}-${s.events.length + 1}` };
    s.events.push(e);
    for (const res of s.open) res.write(`id: ${e.id}\ndata: ${e.data}\n\n`);
    return e;
  };
  host.dropSockets = () => {
    for (const conn of [...host.sockets]) conn.close();
  };
  host.text = (id) => textIn(host.source, id);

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
    window.applied = [];
    document.addEventListener('marble:ops', (e) => window.applied.push(e.detail.v));
  }, { backoff: 150, ...tuning });
  await page.goto(`${host.base}/a/doc`);
  await page.waitForFunction(() => Boolean(window.marble));
  return { page, errors, context, browser };
}

const v = (page) => page.evaluate(() => window.marble.status.v);
const text = (page, id) => page.evaluate((id) => window.marble.text(window.marble.byId(id)), id);
const subscribed = (host, url) => waitFor(() => host.subs.some((s) => s.url.startsWith(url)) || host.listeners.size > 0, { what: `a subscription to ${url}` });

// ------------------------------------------------------------- mergeText itself

test('mergeText keeps both sides of changes that do not overlap', () => {
  assert.deepEqual(mergeText('hello world', 'hello brave world', 'Hi, hello world'), { text: 'Hi, hello brave world', clean: true });
  assert.deepEqual(mergeText('abc', 'abc', 'abXc'), { text: 'abXc', clean: true });
  assert.deepEqual(mergeText('abc', 'aYbc', 'abc'), { text: 'aYbc', clean: true });
  assert.deepEqual(mergeText('abc', 'aXc', 'aXc'), { text: 'aXc', clean: true });
  // Both typed at one place: both kept, theirs first.
  assert.deepEqual(mergeText('ab', 'aOb', 'aTb'), { text: 'aTOb', clean: true });
  // Overlapping changes that differ: a conflict, and ours stays on screen.
  assert.deepEqual(mergeText('the cat sat', 'the dog sat', 'the cow sat'), { text: 'the dog sat', clean: false });
  // The same change on both sides, with more on one: made once.
  assert.deepEqual(mergeText('ab cd', 'aX cd', 'aX cdY'), { text: 'aX cdY', clean: true });
  // One side's change contains the other's: made once, not twice.
  assert.deepEqual(mergeText('one', 'zero one!', 'zero one'), { text: 'zero one!', clean: true });
  // A deletion beside an insertion.
  assert.deepEqual(mergeText('one two three', 'one three', 'one two three four'), { text: 'one three four', clean: true });
});

test('mergeText never loses an insertion from either side (random)', () => {
  let seed = 7;
  const rand = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648) % n);
  const alphabet = 'ab cde';
  for (let round = 0; round < 500; round++) {
    let base = '';
    for (let i = rand(30); i > 0; i--) base += alphabet[rand(alphabet.length)];
    const i = rand(base.length + 1);
    const j = rand(base.length + 1);
    const ours = `${base.slice(0, i)}OURS${base.slice(i)}`;
    const theirs = `${base.slice(0, j)}THEIRS${base.slice(j)}`;
    const { text, clean } = mergeText(base, ours, theirs);
    assert.ok(clean, `${JSON.stringify([base, ours, theirs])}`);
    assert.equal(text.length, base.length + 10);
    assert.equal(text.replace('OURS', '').replace('THEIRS', ''), base);
  }
});

// The page and the host must merge the same way: the carrier's copy is the
// package's server/merge-text.js, inlined. Skipped only on a branch that does
// not have that file yet (it arrives with sync/core).
test('the carrier merges with the host’s own mergeText', { skip: !fs.existsSync(path.join(ROOT, 'server', 'merge-text.js')) }, () => {
  const core = fs.readFileSync(path.join(ROOT, 'server', 'merge-text.js'), 'utf8').replace(/^export /gm, '');
  const squash = (s) => s.replace(/^\s+/gm, '').trim();
  assert.ok(squash(MERGE).includes(squash(core)), 'runtime/marble.js has a different mergeText than server/merge-text.js');
});

test('mapOffset carries a position through someone else’s change', () => {
  assert.equal(mapOffset('hello world', 'Hi, hello world', 5), 9);
  assert.equal(mapOffset('hello world', 'hello world!', 5), 5);
  assert.equal(mapOffset('abc', 'aXYZc', 2), 4);
});

// ------------------------------------------------------------------- versions

test('the page starts at the version it was served at, sends it as base, and marks looks', async (t) => {
  const host = await fakeHost();
  const { page, errors } = await open(t, host);
  assert.equal(await v(page), 7);

  await page.evaluate(() => {
    window.marble.op({ type: 'setAttr', id: 'p1', name: 'data-step', value: '2' }, { look: true });
    window.marble.op({ type: 'setAttr', id: 'p1', name: 'title', value: 'x' });
    return window.marble.flush();
  });
  assert.equal(host.posts.length, 1);
  assert.equal(host.posts[0].base, 7);
  assert.equal(host.posts[0].ops[0].look, true);
  assert.equal(host.posts[0].ops[1].look, undefined);
  await waitFor(async () => (await v(page)) === 8, { what: 'v 8' });
  assert.equal(host.reads, 1, 'no whole-document read');
  assert.deepEqual(errors, []);
});

test('frames out of order are caught up and applied in order', async (t) => {
  const host = await fakeHost();
  const { page, errors } = await open(t, host);
  await subscribed(host, '/events');

  const a = host.accept([{ type: 'setText', id: 'p1', text: 'one' }], { silent: true });
  const b = host.accept([{ type: 'setText', id: 'p1', text: 'one, two' }], { silent: true });
  const c = host.accept([{ type: 'setAttr', id: 'p1', name: 'data-n', value: '3' }], { silent: true });
  // The last one first: the page has to ask for the two before it.
  host.tell(c);
  await waitFor(async () => (await v(page)) === 10, { what: 'v 10' });
  host.tell(a);
  host.tell(b);
  await sleep(200);

  assert.deepEqual(await page.evaluate(() => window.applied), [8, 9, 10]);
  assert.equal(await text(page, 'p1'), 'one, two');
  assert.equal(await page.evaluate(() => window.marble.byId('p1').dataset.n), '3');
  assert.deepEqual(host.catchUps, [7]);
  assert.equal(host.reads, 1);
  assert.deepEqual(errors, []);
});

test('a frame missed while the socket was down is replayed after the last event id', async (t) => {
  const host = await fakeHost();
  const { page, errors } = await open(t, host);
  await subscribed(host, '/events');
  host.accept([{ type: 'setText', id: 'p1', text: 'first' }]);
  await waitFor(async () => (await v(page)) === 8);

  host.dropSockets();
  // Nobody is listening for this one.
  await waitFor(() => host.listeners.size === 0);
  host.accept([{ type: 'setText', id: 'p1', text: 'second' }]);

  await waitFor(async () => (await v(page)) === 9, { what: 'the replay' });
  assert.equal(await text(page, 'p1'), 'second');
  const resub = host.subs.filter((s) => s.url.startsWith('/events')).at(-1);
  assert.equal(resub.lastEventId, '8');
  assert.deepEqual(host.catchUps, [], 'replayed by the stream, not by a catch-up');
  assert.equal(host.upgrades, 2);
  assert.deepEqual(errors, []);
});

test('our own batch, met in the history before its answer, is not applied twice', async (t) => {
  const host = await fakeHost();
  const { page, errors } = await open(t, host);
  await subscribed(host, '/events');

  let release;
  host.hold = new Promise((r) => (release = r));
  await page.evaluate(() => {
    const op = { type: 'insert', parentId: 'root', beforeId: null, html: '<p data-marble-id="n1">mine</p>' };
    window.marble.apply(op);
    window.marble.op(op, { immediate: true });
  });
  await waitFor(() => host.posts.length === 1);
  // Someone else's batch lands after ours, and its frame arrives first: the page
  // sees a gap, catches up, finds its own batch at 8 and waits for the answer.
  host.accept([{ type: 'setText', id: 'p1', text: 'theirs' }]);
  await waitFor(() => host.catchUps.length === 1, { what: 'the catch-up' });
  await sleep(150);
  assert.equal(await v(page), 7, 'nothing after our batch is applied before its answer');

  host.hold = null;
  release();
  await waitFor(async () => (await v(page)) === 9, { what: 'v 9' });
  assert.equal(await page.evaluate(() => document.querySelectorAll('[data-marble-id="n1"]').length), 1);
  assert.equal(await text(page, 'p1'), 'theirs');
  assert.deepEqual(await page.evaluate(() => window.applied), [9]);
  assert.equal(host.reads, 1);
  assert.deepEqual(errors, []);
});

test('fixes replace elements in place and keep the caret', async (t) => {
  const host = await fakeHost();
  const { page, errors } = await open(t, host);
  await page.evaluate(() => {
    window.marble.pageOnly('data-picked');
    const p1 = window.marble.byId('p1');
    p1.setAttribute('data-picked', '');
    p1.classList.add('marble-hot');
    p1.marker = 'same node';
    p1.setAttribute('contenteditable', 'true');
    p1.focus();
    const range = document.createRange();
    range.setStart(p1.firstChild, 5); // hello| world
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });

  // The host answers with p1 as it now is: someone put words in front of it.
  host.rebase = (post) => ({ ops: post.ops, fixes: [{ id: 'p1', html: '<p data-marble-id="p1" title="t">Well, hello world</p>' }] });
  await page.evaluate(() => {
    window.marble.op({ type: 'setAttr', id: 'p2', name: 'data-x', value: '1' });
    return window.marble.flush();
  });
  await waitFor(async () => (await v(page)) === 8);

  const after = await page.evaluate(() => {
    const p1 = window.marble.byId('p1');
    const sel = getSelection();
    return {
      text: p1.textContent,
      same: p1.marker,
      title: p1.title,
      picked: p1.hasAttribute('data-picked'),
      hot: p1.classList.contains('marble-hot'),
      focused: document.activeElement === p1,
      caret: sel.focusOffset,
    };
  });
  assert.deepEqual(after, { text: 'Well, hello world', same: 'same node', title: 't', picked: true, hot: true, focused: true, caret: 11 });
  assert.equal(host.reads, 1, 'no whole-document read');
  assert.deepEqual(errors, []);
});

test('a fix for an element the page does not have reads the whole document', async (t) => {
  const host = await fakeHost();
  const { page } = await open(t, host);
  host.rebase = (post) => ({ ops: post.ops, fixes: [{ id: 'ghost', html: '<p data-marble-id="ghost">?</p>' }] });
  await page.evaluate(() => {
    window.marble.op({ type: 'setAttr', id: 'p2', name: 'data-x', value: '1' });
    return window.marble.flush();
  });
  await waitFor(() => host.reads === 2, { what: 'the whole read' });
  await waitFor(async () => (await v(page)) === 8);
});

test('someone else typing in the paragraph you are typing in: both stay', async (t) => {
  const host = await fakeHost();
  // Typing waits a long time before going out, so it is still unsent when the
  // other writer's text arrives.
  const { page, errors } = await open(t, host, { debounce: 60000, maxWait: 60000 });
  await subscribed(host, '/events');

  const p2 = page.locator('[data-marble-id="p2"]');
  await p2.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' four', { delay: 20 });
  assert.equal(host.posts.length, 0);

  // Meanwhile, someone else puts a word at the start.
  host.accept([{ type: 'setText', id: 'p2', text: 'zero one two three' }]);
  await waitFor(async () => (await v(page)) === 8, { what: 'their batch' });
  assert.equal(await text(page, 'p2'), 'zero one two three four');

  // The caret stayed where the typing was: the next keys land at the end.
  await page.keyboard.type(' five', { delay: 20 });
  assert.equal(await text(page, 'p2'), 'zero one two three four five');

  await page.evaluate(() => window.marble.flush());
  await waitFor(async () => (await v(page)) === 9);
  assert.equal(host.text('p2'), 'zero one two three four five');
  assert.equal(host.posts.at(-1).base, 8);
  assert.equal(host.reads, 1);
  assert.deepEqual(errors, []);
});

test('typing already on its way when theirs lands: the host merges, the fix agrees, more typing survives', async (t) => {
  const host = await fakeHost();
  const { page, errors } = await open(t, host, { debounce: 60000, maxWait: 60000 });
  await subscribed(host, '/events');

  const p2 = page.locator('[data-marble-id="p2"]');
  await p2.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' four', { delay: 10 });

  // Our batch goes out formed at 7, and the host holds its answer.
  let release;
  host.hold = new Promise((r) => (release = r));
  // Theirs is accepted first, at 8; ours lands at 9 and is merged with it.
  host.accept([{ type: 'setText', id: 'p2', text: 'zero one two three' }], { silent: true });
  page.evaluate(() => window.marble.flush());
  await waitFor(() => host.posts.length === 1);
  assert.equal(host.posts[0].base, 7);
  assert.equal(host.text('p2'), 'zero one two three four');
  // The person keeps typing while the answer is on its way.
  await page.keyboard.type(' five', { delay: 10 });

  host.log.at(-2) && host.tell(host.log.at(-2));
  host.hold = null;
  release();
  await waitFor(async () => (await v(page)) === 9, { what: 'v 9' });
  assert.equal(await text(page, 'p2'), 'zero one two three four five');
  await page.keyboard.type(' six', { delay: 10 });
  await page.evaluate(() => window.marble.flush());
  await waitFor(async () => (await v(page)) === 10);
  assert.equal(host.text('p2'), 'zero one two three four five six');
  assert.equal(host.reads, 1);
  assert.deepEqual(errors, []);
});

test('typing made while a batch is unanswered survives that batch’s fix', async (t) => {
  const host = await fakeHost();
  const { page, errors } = await open(t, host, { debounce: 60000, maxWait: 60000 });
  await subscribed(host, '/events');

  const p2 = page.locator('[data-marble-id="p2"]');
  await p2.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' four', { delay: 10 });

  // The host takes the batch but changes the paragraph as it does (as a merge
  // with something the page never heard about would), and holds its answer.
  let release;
  host.hold = new Promise((r) => (release = r));
  host.rebase = (post) => {
    const ops = post.ops.map((op) => (op.id === 'p2' ? { ...op, text: `Note: ${op.text}` } : op));
    return { ops, fixes: [{ id: 'p2', html: '<p data-marble-id="p2" data-marble-editable>Note: one two three four</p>' }] };
  };
  page.evaluate(() => window.marble.flush());
  await waitFor(() => host.posts.length === 1);
  assert.equal(host.posts[0].ops.at(-1).text, 'one two three four');

  // The person keeps typing while the answer is out.
  await page.keyboard.type(' five', { delay: 10 });
  host.rebase = null;
  host.hold = null;
  release();
  await waitFor(async () => (await v(page)) === 8, { what: 'the answer' });

  // The fix lands and the newer keystrokes stay on top of it, caret and all.
  assert.equal(await text(page, 'p2'), 'Note: one two three four five');
  await page.keyboard.type(' six', { delay: 10 });
  assert.equal(await text(page, 'p2'), 'Note: one two three four five six');
  await page.evaluate(() => window.marble.flush());
  await waitFor(async () => (await v(page)) === 9);
  assert.equal(host.text('p2'), 'Note: one two three four five six');
  assert.equal(host.reads, 1);
  assert.deepEqual(errors, []);
});

test('marble.client is the id the host hears, and cannot be changed', async (t) => {
  const host = await fakeHost();
  const { page } = await open(t, host);
  const client = await page.evaluate(() => {
    try {
      window.marble.client = 'someone else';
    } catch {
      // A getter without a setter, in strict code.
    }
    return window.marble.client;
  });
  assert.match(client, /^[0-9a-z]+$/);
  await page.evaluate(() => {
    window.marble.op({ type: 'setAttr', id: 'p2', name: 'data-x', value: '1' });
    return window.marble.flush();
  });
  assert.equal(host.posts[0].client, client);
});

test('an answer that says reset reads the whole document and takes its version', async (t) => {
  const host = await fakeHost();
  const { page, errors } = await open(t, host);
  await subscribed(host, '/events');
  // Something the page never heard about, then an answer rebuilt after a
  // restart that cannot say what came between.
  host.accept([{ type: 'setText', id: 'p1', text: 'unheard' }], { silent: true });
  host.answerExtra = { reset: true };
  await page.evaluate(() => {
    window.marble.op({ type: 'setAttr', id: 'p2', name: 'data-x', value: '1' });
    return window.marble.flush();
  });
  await waitFor(async () => (await v(page)) === 9, { what: 'the reset' });
  assert.equal(host.reads, 2);
  assert.equal(await text(page, 'p1'), 'unheard');
  assert.equal(await page.evaluate(() => window.marble.byId('p2').dataset.x), '1');

  host.answerExtra = undefined;
  host.accept([{ type: 'setText', id: 'p1', text: 'after' }]);
  await waitFor(async () => (await v(page)) === 10);
  assert.equal(await text(page, 'p1'), 'after');
  assert.deepEqual(errors, []);
});

for (const event of [null, 'changed']) {
  test(`a whole-document write heard as ${event ? 'a named' : 'a bare'} changed is caught up and converges`, async (t) => {
    const host = await fakeHost();
    const { page, errors } = await open(t, host);
    await subscribed(host, '/events');
    const started = Date.now();
    host.outside(host.source.replace('hello world', 'rewritten outside').replace('data-marble-id="p2"', 'data-marble-id="p2" title="new"'));
    await waitFor(async () => (await v(page)) === 8, { what: 'the catch-up', timeout: 4000 });
    assert.ok(Date.now() - started < 2500, `took ${Date.now() - started} ms`);
    assert.equal(await text(page, 'p1'), 'rewritten outside');
    assert.equal(await page.evaluate(() => window.marble.byId('p2').title), 'new');
    assert.deepEqual(host.catchUps, [7]);
    assert.equal(host.reads, 2, 'a batch with no ops is read from the document');

    // And the history goes on from there.
    host.accept([{ type: 'setText', id: 'p1', text: 'then a batch' }]);
    await waitFor(async () => (await v(page)) === 9);
    assert.equal(await text(page, 'p1'), 'then a batch');
    assert.deepEqual(errors, []);
  });
}

test('a catch-up the host cannot give resets from the whole document', async (t) => {
  const host = await fakeHost();
  const { page, errors } = await open(t, host);
  await subscribed(host, '/events');
  host.resetBelow = Infinity;
  host.accept([{ type: 'setText', id: 'p1', text: 'a' }], { silent: true });
  host.accept([{ type: 'setText', id: 'p1', text: 'ab' }], { silent: true });
  host.accept([{ type: 'setAttr', id: 'p1', name: 'data-n', value: 'c' }]);
  await waitFor(async () => (await v(page)) === 10, { what: 'the reset' });
  assert.equal(host.reads, 2);
  assert.equal(await text(page, 'p1'), 'ab');
  assert.equal(await page.evaluate(() => window.marble.byId('p1').dataset.n), 'c');

  // And it goes on from there in order.
  host.resetBelow = -1;
  host.accept([{ type: 'setText', id: 'p1', text: 'abc' }]);
  await waitFor(async () => (await v(page)) === 11);
  assert.equal(await text(page, 'p1'), 'abc');
  assert.equal(host.reads, 2);
  assert.deepEqual(errors, []);
});

test('a page served without a version sends no base, and takes one from the document when told', async (t) => {
  const host = await fakeHost();
  host.bare = true;
  const { page, errors } = await open(t, host);
  assert.equal(await v(page), 0);
  assert.equal(await page.evaluate(() => window.marble.stream.transport), 'eventsource');
  await waitFor(() => host.listeners.size === 1);

  host.bare = false;
  await page.evaluate(() => {
    window.marble.op({ type: 'setAttr', id: 'p2', name: 'data-x', value: '1' });
    return window.marble.flush();
  });
  assert.equal(host.posts[0].base, null);
  // The answer carries a version: the page reads the document once to learn it.
  await waitFor(async () => (await v(page)) === 8, { what: 'the version' });
  assert.equal(host.reads, 2);
  host.accept([{ type: 'setText', id: 'p1', text: 'counted' }]);
  await waitFor(async () => (await v(page)) === 9);
  assert.equal(await text(page, 'p1'), 'counted');
  assert.equal(host.reads, 2);
  assert.deepEqual(errors, []);
});

// ------------------------------------------------------------- one connection

test('streams share one socket, and each hears only its own events', async (t) => {
  const host = await fakeHost();
  const { page, errors } = await open(t, host);
  await page.evaluate(() => {
    window.heard = { a: [], b: [] };
    for (const name of ['a', 'b']) {
      const s = window.marble.stream(`/s/${name}`);
      s.onmessage = (e) => window.heard[name].push([e.data, e.lastEventId]);
    }
  });
  await waitFor(() => host.subs.filter((s) => s.url.startsWith('/s/')).length === 2);
  await sleep(100);
  host.tick('a');
  host.tick('b');
  host.tick('a');
  await waitFor(async () => (await page.evaluate(() => window.heard.a.length)) === 2);
  assert.deepEqual(await page.evaluate(() => window.heard), { a: [['a-1', '1'], ['a-2', '2']], b: [['b-1', '1']] });
  assert.equal(host.upgrades, 1);
  assert.equal(host.directStreams, 0);
  assert.equal(await page.evaluate(() => window.marble.stream.transport), 'socket');
  assert.deepEqual(errors, []);
});

test('a dropped socket comes back and every stream resumes after its last event', async (t) => {
  const host = await fakeHost();
  const { page } = await open(t, host);
  await page.evaluate(() => {
    window.heard = { a: [], b: [] };
    window.states = [];
    for (const name of ['a', 'b']) {
      const s = window.marble.stream(`/s/${name}`);
      s.addEventListener('message', (e) => window.heard[name].push(e.data));
      s.addEventListener('error', () => window.states.push(`${name}:${s.readyState}`));
    }
  });
  await waitFor(() => host.subs.filter((s) => s.url.startsWith('/s/')).length === 2);
  await sleep(100);
  host.tick('a');
  host.tick('a');
  host.tick('b');
  await waitFor(async () => (await page.evaluate(() => window.heard.a.length + window.heard.b.length)) === 3);

  host.dropSockets();
  host.tick('a');
  host.tick('b');
  await waitFor(async () => (await page.evaluate(() => window.heard.a.length + window.heard.b.length)) === 5, { what: 'the replay' });
  assert.deepEqual(await page.evaluate(() => window.heard), { a: ['a-1', 'a-2', 'a-3'], b: ['b-1', 'b-2'] });
  const again = host.subs.filter((s) => s.url.startsWith('/s/')).slice(2);
  assert.deepEqual(again.map((s) => [s.url, s.lastEventId]).sort(), [['/s/a', '2'], ['/s/b', '1']]);
  assert.ok((await page.evaluate(() => window.states)).includes('a:0'), 'a drop reads as reconnecting');
  assert.equal(host.upgrades, 2);
});

test('with no socket to be had, streams fall back to EventSource and move back later', async (t) => {
  const host = await fakeHost({ ws: 'refuse' });
  const { page, errors } = await open(t, host, { wsRetry: 1500 });
  await page.evaluate(() => {
    window.heard = [];
    window.marble.stream('/s/a').onmessage = (e) => window.heard.push(e.data);
  });
  await waitFor(async () => (await page.evaluate(() => window.marble.stream.transport)) === 'eventsource');
  assert.equal(host.upgrades, 3, 'three tries, then the fallback');
  await waitFor(() => host.streams.get('a')?.open.size === 1);
  host.tick('a');
  await waitFor(async () => (await page.evaluate(() => window.heard.length)) === 1);

  // The document channel fell back too, and still hears batches.
  host.accept([{ type: 'setText', id: 'p1', text: 'over EventSource' }]);
  await waitFor(async () => (await v(page)) === 8);

  // A minute later (here 1.5 s) the socket is tried again, and the streams move.
  host.ws = 'ok';
  await waitFor(async () => (await page.evaluate(() => window.marble.stream.transport)) === 'socket' && host.sockets.size === 1, { what: 'the move back' });
  await waitFor(() => host.streams.get('a').open.size === 1 && host.subs.some((s) => s.url === '/s/a'));
  assert.equal(host.subs.find((s) => s.url === '/s/a').lastEventId, '1');
  host.tick('a');
  await waitFor(async () => (await page.evaluate(() => window.heard.length)) === 2);
  assert.deepEqual(await page.evaluate(() => window.heard), ['a-1', 'a-2']);
  assert.deepEqual(errors, []);
});

test('a socket that does not open in time falls back at once', async (t) => {
  const host = await fakeHost({ ws: 'hang' });
  const { page } = await open(t, host, { wsOpenTimeout: 400 });
  await waitFor(async () => (await page.evaluate(() => window.marble.stream.transport)) === 'eventsource');
  assert.equal(host.upgrades, 1);
  host.accept([{ type: 'setText', id: 'p1', text: 'late' }]);
  await waitFor(async () => (await v(page)) === 8);
});

test('five streams and the document channel: one WebSocket for the tab', async (t) => {
  const host = await fakeHost();
  const { page, errors } = await open(t, host);
  await page.evaluate(() => {
    window.count = 0;
    for (const name of ['a', 'b', 'c', 'd', 'e']) window.marble.stream(`/s/${name}`).onmessage = () => (window.count += 1);
  });
  await waitFor(() => host.subs.filter((s) => s.url.startsWith('/s/')).length === 5);
  await sleep(100);
  for (const name of ['a', 'b', 'c', 'd', 'e']) host.tick(name);
  await waitFor(async () => (await page.evaluate(() => window.count)) === 5);
  assert.equal(host.upgrades, 1);
  assert.equal(host.sockets.size, 1);
  assert.equal(host.directStreams, 0, 'no stream opened a connection of its own');
  assert.equal(await page.evaluate(() => window.marble.stream.sockets), 1);
  assert.deepEqual(errors, []);
});

test('a stream the host refuses is closed; one that ends reconnects', async (t) => {
  const host = await fakeHost();
  const { page } = await open(t, host, { wsResubscribe: 100 });
  await page.evaluate(() => {
    const s = window.marble.stream('/s/missing');
    window.missing = s;
    s.onerror = () => (window.missingState = s.readyState);
  });
  await waitFor(async () => (await page.evaluate(() => window.missingState)) === 2);
  await sleep(300);
  assert.equal(host.subs.filter((s) => s.url === '/s/missing').length, 1, 'a refusal is not retried');

  await page.evaluate(() => {
    window.short = [];
    window.marble.stream('/s/short').onmessage = (e) => window.short.push(e.data);
  });
  await waitFor(async () => (await page.evaluate(() => window.short.length)) >= 3, { what: 'reconnects' });
  assert.deepEqual((await page.evaluate(() => window.short)).slice(0, 3), ['short-1', 'short-2', 'short-3']);
  assert.deepEqual(host.subs.filter((s) => s.url === '/s/short').slice(0, 3).map((s) => s.lastEventId), [undefined, '1', '2']);
});

test('resting closes the socket, waking resumes every stream after its last event', async (t) => {
  const host = await fakeHost();
  const { page } = await open(t, host);
  await page.evaluate(() => {
    window.heard = [];
    window.marble.stream('/s/a').onmessage = (e) => window.heard.push(e.data);
  });
  await waitFor(() => host.subs.some((s) => s.url === '/s/a'));
  await sleep(100);
  host.tick('a');
  await waitFor(async () => (await page.evaluate(() => window.heard.length)) === 1);

  await page.evaluate(() => window.marble.stream.rest());
  await waitFor(() => host.sockets.size === 0);
  assert.equal(await page.evaluate(() => window.marble.stream.transport), 'resting');
  host.tick('a');
  host.accept([{ type: 'setText', id: 'p1', text: 'while resting' }]);
  await sleep(200);
  assert.equal(await page.evaluate(() => window.heard.length), 1, 'nothing heard while resting');

  await page.evaluate(() => window.marble.stream.wake());
  await waitFor(async () => (await page.evaluate(() => window.heard.length)) === 2);
  await waitFor(async () => (await v(page)) === 8);
  assert.equal(await text(page, 'p1'), 'while resting');
  assert.equal(host.sockets.size, 1);
});
