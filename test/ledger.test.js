// The host's promises about edits: each has a number, lands once, is heard by
// everyone else, says who made it, and one element can be asked what it was.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { thin } from '../server/history.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3981;
const U = `http://localhost:${PORT}`;
const DOC = '<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title>t</title></head><body data-marble-id="b"><h1 data-marble-id="t">Title</h1><p data-marble-id="p">one two three</p><ul data-marble-id="l"><li data-marble-id="a">A</li><li data-marble-id="c">C</li></ul></body></html>';
let dir, host;

const start = async () => {
  host = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), MARBLE_APPS: dir }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { if (await fetch(`${U}/docs`).then((r) => r.ok).catch(() => false)) return; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error('the host did not start');
};
const stop = async () => { host.kill(); await new Promise((r) => host.once('exit', r)); };
const file = (n) => path.join(dir, `${n}.mrbl`);
const read = (n) => fs.readFile(file(n), 'utf8');
const make = async (n, html = DOC) => { await fs.writeFile(file(n), html); return version(n); };
const version = async (n) => Number((await fetch(`${U}/a/${n}`)).headers.get('x-marble-version'));
const post = async (n, ops, q = {}) => {
  const res = await fetch(`${U}/ops?${new URLSearchParams({ app: n, client: 'one', ...q })}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ops) });
  return { status: res.status, ...(await res.json()) };
};
const get = async (route, q) => (await fetch(`${U}${route}?${new URLSearchParams(q)}`)).json();
const text = (id, t) => ({ type: 'setText', id, text: t });
const li = (id, t, beforeId = null) => ({ type: 'insert', parentId: 'l', beforeId, html: `<li data-marble-id="${id}">${t}</li>` });
const listen = async (n, client, since) => {
  const stop = new AbortController();
  const res = await fetch(`${U}/events?${new URLSearchParams({ app: n, client, ...(since === undefined ? {} : { since }) })}`, { signal: stop.signal });
  const got = [];
  (async () => { let buf = ''; const dec = new TextDecoder(); for await (const c of res.body) { buf += dec.decode(c, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const m = buf.slice(0, i).match(/^event: batch\ndata: (.*)$/m); buf = buf.slice(i + 2); if (m) got.push(JSON.parse(m[1])); } } })().catch(() => {});
  return { got, close: () => stop.abort(), until: async (k) => { for (let i = 0; i < 100 && got.length < k; i++) await new Promise((r) => setTimeout(r, 30)); return got; } };
};

before(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-ledger-')); await start(); });
after(async () => { await stop(); await fs.rm(dir, { recursive: true, force: true }); });

test('every batch has a number, and two in one breath are both heard, each by everyone but its sender', async () => {
  const v = await make('two');
  const one = await listen('two', 'one'), two = await listen('two', 'two');
  await Promise.all([post('two', [text('t', 'New')], { client: 'one', base: v, batch: 'b1' }), post('two', [li('x', 'X')], { client: 'two', base: v, batch: 'b2' })]);
  await one.until(1); await two.until(1);
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(one.got.map((f) => [f.batch, f.client]), [['b2', 'two']]);
  assert.deepEqual(two.got.map((f) => [f.batch, f.client]), [['b1', 'one']]);
  assert.deepEqual([one.got[0].v, two.got[0].v].sort(), [v + 1, v + 2]);
  one.close(); two.close();
});

test('a batch sent twice lands once, also after the host has restarted', async () => {
  const v = await make('once');
  const first = await post('once', [li('x', 'X')], { base: v, batch: 'same' });
  const again = await post('once', [li('x', 'X')], { base: v, batch: 'same' });
  assert.deepEqual([first.v, again.v, again.replay], [v + 1, v + 1, true]);
  await stop(); await start();
  assert.equal(await version('once'), v + 1, 'the number goes on from where it was');
  const third = await post('once', [li('x', 'X')], { base: v, batch: 'same' });
  assert.deepEqual([third.v, third.replay], [v + 1, true]);
  assert.equal((await read('once')).match(/>X</g).length, 1);
});

test('a page made late catches up, by asking and by its stream', async () => {
  const v = await make('late');
  await post('late', [text('t', 'A')], { base: v });
  await post('late', [text('t', 'B')], { base: v + 1 });
  const { batches, v: now } = await get('/ops', { app: 'late', since: v });
  assert.deepEqual([now, batches.map((b) => b.ops[0].text)], [v + 2, ['A', 'B']]);
  const s = await listen('late', 'other', v);
  assert.deepEqual((await s.until(2)).map((f) => f.v), [v + 1, v + 2]);
  s.close();
  assert.equal((await get('/ops', { app: 'late', since: v + 9 })).reset, true);
});

test('words typed in two places of one paragraph both stay; the same words forked, neither lost', async () => {
  const v = await make('words');
  await post('words', [text('p', 'zero one two three')], { client: 'one', base: v });
  const r = await post('words', [text('p', 'one two three four')], { client: 'two', base: v });
  assert.match(await read('words'), /zero one two three four/);
  assert.deepEqual(r.fixes.map((f) => f.id), ['p'], 'and the second sender is told how it came out');
  const at = r.v;
  await post('words', [text('p', 'ALPHA')], { client: 'one', base: at });
  const f = await post('words', [text('p', 'BETA')], { client: 'two', base: at });
  assert.equal(f.forks.length, 1);
  const s = await read('words');
  assert.ok(s.includes('ALPHA') && s.includes('BETA') && s.includes('<marble-alt'));
});

test('a file saved by something else is heard as what it changed, and one saved while the host was off is noticed', async () => {
  const v = await make('out');
  const s = await listen('out', 'one');
  await fs.writeFile(file('out'), DOC.replace('one two three', 'from an editor'));
  const [f] = await s.until(1);
  assert.deepEqual([f.v, f.by, f.ops], [v + 1, 'outside', [text('p', 'from an editor')]]);
  s.close();
  // Written over at once by an edit: the outside change is taken in first.
  await fs.writeFile(file('out'), DOC.replace('one two three', 'again'));
  await post('out', [text('t', 'Mine')], { base: v + 1 });
  const src = await read('out');
  assert.ok(src.includes('again') && src.includes('Mine'));
  const at = await version('out');
  await stop();
  await fs.writeFile(file('out'), src.replace('again', 'while off'));
  await start();
  assert.equal(await version('out'), at + 1);
  assert.deepEqual((await get('/ops', { app: 'out', since: at })).batches.map((b) => [b.v, b.by, b.ops]), [[at + 1, 'outside', [text('p', 'while off')]]]);
});

test('one element has versions of its own, with who made each, and a plan to go back that touches nothing else', async () => {
  const v = await make('el');
  await post('el', [text('a', 'A2')], { base: v, by: 'person:Ada' });
  await post('el', [text('c', 'C2')], { base: v + 1, by: 'agent:claude' });
  await post('el', [text('a', 'A3')], { base: v + 2, by: 'agent:claude' });
  const { versions } = await get('/element', { app: 'el', id: 'a' });
  assert.deepEqual(versions.map((x) => x.by), [['agent:claude'], ['person:Ada'], []]);
  assert.deepEqual((await get('/element', { app: 'el', id: 'c' })).versions.map((x) => x.by), [['agent:claude'], []]);
  const plan = await get('/element', { app: 'el', id: 'a', sha: versions[2].sha, plan: '' });
  assert.deepEqual(plan.ops, [text('a', 'A')]);
  assert.deepEqual(plan.undo, [text('a', 'A3')]);
  assert.equal((await get('/element', { app: 'el', id: 'a', sha: 'nope' })).error, 'bad version');
  assert.equal((await get('/element', { app: 'el', id: '../x' })).error, 'bad element id');
});

test('going back to a whole version is heard by every page, and is itself a version', async () => {
  const v = await make('back');
  await post('back', [text('t', 'Changed')], { base: v });
  const s = await listen('back', 'one');
  const [cp] = await get('/history', { app: 'back' });
  const r = await fetch(`${U}/restore?${new URLSearchParams({ app: 'back', sha: cp.sha, client: 'one' })}`, { method: 'POST' });
  assert.equal(r.status, 200);
  const [f] = await s.until(1);
  assert.deepEqual([f.v, f.ops], [v + 2, [text('t', 'Title')]]);
  assert.match(await read('back'), />Title</);
  s.close();
});

test('a batch made before the last one was answered is measured from what that one said', async () => {
  const cases = [['one two three fo', 'one two three four five', 'zero one two three four five'], ['one two three four', 'one two three', 'zero one two three'], ['one two three red', 'one two three blue', 'zero one two three blue']];
  for (const [i, [first, then, want]] of cases.entries()) for (const early of [true, false]) {
    const n = `quick${i}${early}`, v = await make(n);
    const ben = () => post(n, [text('p', 'zero one two three')], { client: 'two', base: v });
    if (early) await ben();
    await post(n, [text('p', first)], { base: v });
    if (!early) await ben();
    const r = await post(n, [text('p', then)], { base: v });
    assert.ok((await read(n)).includes(`>${want}<`), `${n}: ${(await read(n)).match(/<p.*<\/p>/)[0]}`);
    assert.deepEqual(r.forks, []);
  }
});

test('after a clash, what its sender sends next goes to the sender’s own version', async () => {
  const v = await make('clash');
  await post('clash', [text('p', 'Ben wrote this')], { client: 'ben', base: v });
  assert.deepEqual((await post('clash', [text('p', 'Ada typed')], { client: 'ada', base: v })).forks, ['p']);
  await post('clash', [text('p', 'Ada typed this instead')], { client: 'ada', base: v });
  const src = await read('clash');
  assert.match(src, /data-marble-id="p"[^>]*>Ben wrote this</);
  assert.match(src, /data-marble-client="ada"[^>]*>Ada typed this instead</);
});

test('a document only ever read is still watched while the host is off, and an edit is merged with what changed', async () => {
  const v = await make('quiet');
  await stop();
  await fs.writeFile(file('quiet'), DOC.replace('one two three', 'one two three, says the agent'));
  await start();
  await post('quiet', [text('p', 'zero one two three')], { base: v });
  assert.ok((await read('quiet')).includes('>zero one two three, says the agent<'));
});

test('a row of a table is not removed from under somebody working in it', async () => {
  const v = await make('table', DOC.replace(/<ul.*<\/ul>/, '<table data-marble-id="g"><tbody data-marble-id="gb"><tr data-marble-id="r"><td data-marble-id="d">old</td></tr></tbody></table>'));
  await post('table', [text('d', 'Ada was here')], { client: 'ada', base: v });
  const r = await post('table', [{ type: 'remove', id: 'r' }], { client: 'ben', base: v });
  assert.deepEqual([r.dropped.map((d) => d.reason), r.fixes.length], [['conflict'], 1]);
  assert.match(await read('table'), /Ada was here/);
});

test('versions are of the element, also when a style names it first', async () => {
  const v = await make('styled', DOC.replace('</head>', '<style>[data-marble-id="p"] { color: red }</style></head>'));
  await post('styled', [text('p', 'two')], { base: v });
  await post('styled', [text('p', 'three')], { base: v + 1 });
  const { versions } = await get('/element', { app: 'styled', id: 'p' });
  assert.equal(versions.length, 3);
  assert.match((await get('/element', { app: 'styled', id: 'p', sha: versions[0].sha })).html, /three/);
});

test('an address that is none is answered, and the host stays up', async () => {
  const said = await new Promise((resolve, reject) => { const s = net.connect(PORT, 'localhost', () => s.end('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')); let t = ''; s.on('data', (d) => (t += d)); s.on('end', () => resolve(t)); s.on('error', reject); });
  assert.match(said, /^HTTP\/1.1 400/);
  assert.ok((await fetch(`${U}/docs`)).ok);
});

test('an edit that cannot be numbered changes nothing, and lands once when it is sent again', async () => {
  const v = await make('full');
  const ledger = path.join(dir, '.marble', 'full.batches.jsonl');
  await fs.rename(ledger, `${ledger}.kept`); await fs.mkdir(ledger);
  const r = await post('full', [li('x', 'X')], { base: v, batch: 'b' });
  assert.equal(r.status, 503);
  assert.doesNotMatch(await read('full'), />X</);
  await fs.rmdir(ledger); await fs.rename(`${ledger}.kept`, ledger);
  assert.equal((await post('full', [li('x', 'X')], { base: v, batch: 'b' })).status, 200);
  assert.equal((await read('full')).match(/>X</g).length, 1);
});

test('a line cut short by a crash costs its number, not a change', async () => {
  const v = await make('torn');
  await post('torn', [text('t', 'Two')], { base: v });
  await stop();
  const ledger = path.join(dir, '.marble', 'torn.batches.jsonl');
  await fs.appendFile(ledger, '{"v":2,"batch":"half');
  await start();
  const at = await version('torn');
  assert.equal(at, v + 2);
  assert.equal((await get('/ops', { app: 'torn', since: v + 1 })).reset, true);
  await stop(); await start();
  assert.equal(await version('torn'), at);
});

test('a batch numbered but never written can be sent again', async () => {
  const v = await make('half');
  await post('half', [li('x', 'X')], { base: v, batch: 'b' });
  await stop();
  await fs.writeFile(file('half'), DOC);
  await start();
  await post('half', [li('x', 'X')], { base: v, batch: 'b' });
  assert.equal((await read('half')).match(/>X</g).length, 1);
});

test('a busy hour does not cost the days before it', () => {
  const now = Date.UTC(2026, 11, 22, 12), minute = 60_000;
  const entries = [...Array.from({ length: 450 }, (_, i) => ({ t: now - i * 7000 })), ...Array.from({ length: 20 }, (_, i) => ({ t: now - (i + 2) * 24 * 60 * minute }))];
  const kept = thin(entries, now);
  assert.equal(kept.filter((e) => now - e.t > 24 * 60 * minute).length, 20);
  assert.equal(kept.length, 420);
});

test('an edit that would destroy what it does not name is refused whole, and takes no number', async () => {
  const v = await make('no');
  const r = await post('no', [text('l', 'gone')], { base: v });
  assert.equal(r.status, 400);
  assert.equal(await version('no'), v);
  assert.match(await read('no'), />A</);
});

test('a document with no head is still served with its number', async () => {
  await make('bare', '<!doctype html><p data-marble-id="p">Hi</p>');
  assert.match(await (await fetch(`${U}/a/bare`)).text(), /^<!doctype html><meta name="marble-version" content="0"/);
});
