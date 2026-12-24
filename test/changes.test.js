// One list of changes, a person's and an agent's together, and taking any one of
// them back: whoever made it, whenever, and whatever has happened since.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, records } from '../lib/records/node.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3982;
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

before(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-changes-')); await start(); });
after(async () => { await stop(); await fs.rm(dir, { recursive: true, force: true }); });


const PERSON = { client: 'tab', by: 'person' }, AGENT = { client: 'tool', by: 'agent:claude' };
// An edit by somebody who has the page as it is now.
const edit = async (n, ops, who) => { const r = await post(n, ops, { base: await version(n), ...who }); assert.equal(r.status, 200, r.error); return r; };
const changes = async (n, q = {}) => (await get('/changes', { app: n, ...q })).changes;
const plan = (n, vs) => get('/changes', { app: n, take: [vs].flat().join(',') });
const takeBack = async (n, vs, who = PERSON) => { const p = await plan(n, vs); if (p.refused) return p; await edit(n, p.ops, { ...who, back: p.vs.join(',') }); return p; };
const attr = (id, name, value) => ({ type: 'setAttr', id, name, value });
const squash = (s) => s.replace(/\s+/g, '');

const BILL = 'bill { title: words; amount: money, min 0 }';
const BILL_TIP = 'bill { title: words; amount: money, min 0; tip: money, min 0 }';
const HOME = 'home { bills: list of bill; spent: calc(sum(bills.amount)) }';
const bill = (id, title, amount, decl = BILL, more = '') => `<li data-marble-id="${id}" data-marble-part="${decl}" data-amount="${amount}"${more}><span data-marble-id="${id}t" data-marble-field="title">${title}</span></li>`;
const BILLS = `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title>Bills</title></head><body data-marble-id="b"><main data-marble-id="m" data-marble-part="${HOME}"><ul data-marble-id="l" data-marble-field="bills">${bill('r', 'Rent', 1850)}${bill('w', 'Water', 40)}</ul></main></body></html>`;

test('a person and an agent are in one list, newest first, in words', async () => {
  await make('list', BILLS);
  await edit('list', [attr('r', 'data-amount', '1900')], PERSON);
  await edit('list', [{ type: 'insert', parentId: 'l', beforeId: null, html: bill('i', 'Internet', 60) }], { ...AGENT, note: 'Added the internet bill' });
  const [two, one] = await changes('list');
  assert.deepEqual([one.by, one.what], ['person', ['bill “Rent”: amount 1850 → 1900']]);
  assert.deepEqual([two.by, two.what, two.note], ['agent:claude', ['Added bill “Internet”'], 'Added the internet bill']);
  assert.deepEqual((await changes('list', { id: 'r' })).map((c) => c.id), [one.id], 'one element can be asked about');
});

test('a person takes back what an agent did in one step, and what they did since stays', async () => {
  await make('feature', BILLS);
  const before = await read('feature');
  // An agent's feature: every bill has a tip, in one batch, with a note at the top.
  await edit('feature', [attr('r', 'data-marble-part', BILL_TIP), attr('w', 'data-marble-part', BILL_TIP), { type: 'insert', parentId: 'm', beforeId: 'l', html: '<p data-marble-id="n">Tips are shared.</p>' }], AGENT);
  const [feature] = await changes('feature');
  assert.ok(feature.what.includes('Every bill has tip: money, min 0'), JSON.stringify(feature.what));
  // Then the person goes on with their day, in the very elements it changed.
  await edit('feature', [attr('r', 'data-amount', '1900')], PERSON);
  await edit('feature', [text('wt', 'Water and gas')], PERSON);
  const p = await takeBack('feature', feature.vs);
  assert.deepEqual(p.kept, []);
  const after = await read('feature');
  assert.equal(squash(after), squash(before.replace('data-amount="1850"', 'data-amount="1900"').replace('>Water<', '>Water and gas<')));
  assert.equal((await changes('feature')).find((c) => c.id === feature.id).takenBack, true);
});

test('an agent takes back what a person did, by the same way', async () => {
  await make('person', BILLS);
  await edit('person', [{ type: 'remove', id: 'w' }], PERSON);
  const [gone] = await changes('person');
  assert.deepEqual(gone.what, ['Removed bill “Water”']);
  await takeBack('person', gone.vs, AGENT);
  assert.deepEqual(records(await read('person')).home.records[0].bills.map((b) => b.title), ['Rent', 'Water']);
  assert.equal((await changes('person'))[0].by, 'agent:claude');
});

test('taking a take-back back does the change again', async () => {
  await make('again', BILLS);
  await edit('again', [attr('r', 'data-amount', '1900')], AGENT);
  const [c] = await changes('again');
  await takeBack('again', c.vs);
  assert.match(await read('again'), /data-amount="1850"/);
  assert.equal((await plan('again', c.vs)).refused, true, 'it cannot be taken back twice');
  const [b] = await changes('again');
  assert.deepEqual(b.back, c.vs);
  await takeBack('again', b.vs);
  assert.match(await read('again'), /data-amount="1900"/);
  const now = await changes('again');
  assert.equal(now.find((x) => x.id === c.id).takenBack, false, 'the change stands again');
  assert.equal((await plan('again', c.vs)).ops.length, 1, 'and can be taken back again');
});

test('what somebody changed over it since stays theirs, and is said', async () => {
  await make('over', BILLS);
  await edit('over', [attr('r', 'data-amount', '1900'), attr('w', 'data-amount', '45')], AGENT);
  const [c] = await changes('over');
  await edit('over', [attr('r', 'data-amount', '2000')], PERSON);
  const p = await takeBack('over', c.vs);
  assert.deepEqual(p.kept.map((k) => [k.id, k.why, k.by]), [['r', 'changed since', 'person']]);
  const [r, w] = records(await read('over')).home.records[0].bills;
  assert.deepEqual([r.amount, w.amount], ['2000', '40']);
});

test('words, scripts and declarations somebody changed elsewhere since lose only what the change put in', async () => {
  const CODE = 'const a = 1;\nconst b = 2;\nconst c = 3;\n';
  await make('merge', BILLS.replace('</body>', `<p data-marble-id="p">one two three four</p><script data-marble-id="s">${CODE}</script></body>`));
  await edit('merge', [text('p', 'ONE two three four'), { type: 'setInner', id: 's', html: CODE.replace('a = 1', 'a = 10') }, attr('r', 'data-marble-part', BILL_TIP), attr('w', 'data-marble-part', BILL_TIP)], AGENT);
  const [c] = await changes('merge');
  const PAID = BILL_TIP.replace(' }', '; paid: yes/no }');
  await edit('merge', [text('p', 'ONE two three FOUR'), { type: 'setInner', id: 's', html: CODE.replace('a = 1', 'a = 10').replace('c = 3', 'c = 30') }, attr('r', 'data-marble-part', PAID), attr('w', 'data-marble-part', PAID)], PERSON);
  const p = await takeBack('merge', c.vs);
  assert.deepEqual(p.kept, []);
  const src = await read('merge');
  assert.match(src, /one two three FOUR/);
  assert.ok(src.includes(CODE.replace('c = 3', 'c = 30')));
  assert.ok(src.includes('data-marble-part="bill { title: words; amount: money, min 0; paid: yes/no }"'));
  assert.deepEqual(check(src).errors, []);
});

test('an element somebody else has worked in is not taken from under them', async () => {
  await make('worked', BILLS);
  await edit('worked', [{ type: 'insert', parentId: 'm', beforeId: null, html: '<section data-marble-id="notes"><p data-marble-id="np"></p></section>' }, attr('m', 'title', 'home')], AGENT);
  const [c] = await changes('worked');
  await edit('worked', [text('np', 'Ask about the deposit')], PERSON);
  const p = await takeBack('worked', c.vs);
  assert.deepEqual(p.kept.map((k) => [k.id, k.why]), [['notes', 'worked in']]);
  const src = await read('worked');
  assert.match(src, /Ask about the deposit/);
  assert.doesNotMatch(src, /title="home"/);
});

test('a change that later ones lean on names them, and goes with them', async () => {
  await make('lean', BILLS);
  await edit('lean', [attr('r', 'data-marble-part', BILL_TIP), attr('w', 'data-marble-part', BILL_TIP)], AGENT);
  const [c] = await changes('lean');
  await edit('lean', [attr('r', 'data-tip', '5')], PERSON);
  await edit('lean', [attr('r', 'data-amount', '1900')], { ...PERSON, client: 'phone' });
  const p = await plan('lean', c.vs);
  assert.equal(p.refused, true);
  assert.equal(p.needs.length, 1, 'only the tip leans on it, not the new amount');
  await takeBack('lean', [...c.vs, ...p.needs]);
  const src = await read('lean');
  assert.doesNotMatch(src, /tip/);
  assert.match(src, /data-amount="1900"/);
  assert.deepEqual(check(src).errors, []);
});

test('typing in one field is one change, and several batches under one name are one', async () => {
  await make('sitting', BILLS);
  for (const t of ['R', 'Re', 'Rent, D', 'Rent, December']) await edit('sitting', [text('rt', t)], PERSON);
  await edit('sitting', [text('wt', 'Gas')], PERSON);
  const list = await changes('sitting');
  assert.deepEqual(list.map((c) => c.what), [['“Water” → “Gas”'], ['“Rent” → “Rent, December”']]);
  const p = await takeBack('sitting', list[1].vs);
  assert.equal(p.ops.length, 1);
  assert.match(await read('sitting'), />Rent</);
  assert.equal(p.undo.length, 1);
  assert.equal(p.undo[0].text, 'Rent, December');
  await edit('sitting', [attr('r', 'data-amount', '1')], { ...AGENT, change: 'job-1', note: 'Tidied the bills' });
  await edit('sitting', [{ type: 'remove', id: 'w' }], { ...AGENT, change: 'job-1' });
  const [job] = await changes('sitting');
  assert.equal(job.vs.length, 2);
  await takeBack('sitting', job.vs);
  assert.deepEqual(records(await read('sitting')).home.records[0].bills.map((b) => [b.title, b.amount]), [['Rent', '1850'], ['Gas', '40']]);
});

test('a moved, removed or replaced piece goes back where it was, without a second copy of what has moved out', async () => {
  await make('moves', BILLS);
  await edit('moves', [{ type: 'move', id: 'r', parentId: 'l', beforeId: null }], AGENT);
  const [m] = await changes('moves');
  await takeBack('moves', m.vs);
  assert.deepEqual(records(await read('moves')).home.records[0].bills.map((b) => b.title), ['Rent', 'Water']);
  await make('out', DOC);
  await edit('out', [{ type: 'move', id: 'a', parentId: 'b', beforeId: 'l' }, { type: 'remove', id: 'l' }], AGENT);
  await edit('out', [text('a', 'A, kept')], PERSON);
  const [o] = await changes('out').then((l) => l.filter((c) => c.by !== 'person'));
  const p = await takeBack('out', o.vs);
  assert.deepEqual(p.kept, []);
  assert.equal(squash(await read('out')), squash(DOC.replace('>A<', '>A, kept<')));
});

test('a change survives the host restarting, and one written straight to the file is in the list too', async () => {
  await make('restart', BILLS);
  await edit('restart', [attr('r', 'data-amount', '1900')], AGENT);
  await fs.writeFile(file('restart'), (await read('restart')).replace('</ul>', `${bill('g', 'Gas', 30)}</ul>`));
  await version('restart');
  await stop(); await start();
  const [outside, agent] = await changes('restart');
  assert.deepEqual([outside.by, outside.what], ['outside', ['Added bill “Gas”']]);
  await takeBack('restart', agent.vs);
  await takeBack('restart', outside.vs);
  assert.deepEqual(records(await read('restart')).home.records[0].bills.map((b) => [b.title, b.amount]), [['Rent', '1850'], ['Water', '40']]);
});

test('a file an agent rewrote, without naming what it added, is a change that can be taken back', async () => {
  const PLAIN = '<!doctype html>\n<html><head><title>List</title></head>\n<body>\n<h1>Groceries</h1>\n<ul>\n  <li>milk</li>\n  <li>eggs</li>\n</ul>\n<script>let n = 1;</script>\n</body></html>\n';
  await make('plain', PLAIN);
  const next = PLAIN.replace('<h1>Groceries</h1>', '<h1>Groceries for Friday</h1>').replace('  <li>eggs</li>\n', '  <li>eggs</li>\n  <li>bread</li>\n').replace('let n = 1;', 'let n = 2;');
  await fs.writeFile(file('plain'), next);
  await version('plain');
  const strip = (x) => x.replace(/ data-marble-id="[^"]*"/g, '');
  assert.equal(strip(await read('plain')), next, 'the writer finds the file as they left it, but for a few names');
  assert.ok((await read('plain')).match(/data-marble-id/g).length <= 5);
  const [c] = await changes('plain');
  assert.equal(c.by, 'outside');
  assert.ok(!c.whole && c.what.some((w) => /bread/.test(w)), JSON.stringify(c));
  await takeBack('plain', c.vs);
  assert.equal(squash(strip(await read('plain'))), squash(PLAIN));
});

test('an address that is none is answered', async () => {
  await make('bad');
  assert.ok((await get('/changes', { app: 'bad', take: 'x' })).error);
  assert.equal((await plan('bad', 999)).refused, true);
  assert.ok((await get('/changes', { app: 'nope' })).error);
});
