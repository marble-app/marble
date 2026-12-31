// Working in one document together, over HTTP: versions of your own, parts
// somebody holds, and what becomes of changes to them. The rules themselves are
// in both.test.js; what a page draws is in together-browser.test.js.

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

import { readBoth } from '../server/both.js';
import { openDocument } from '../server/engine.js';
import { attrOfElement, textOfElement } from '../server/sync.js';
import { startHost, until, writer } from './helpers/host.js';

const DOC = `<!doctype html>
<html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="ti">Weekend</title></head>
<body data-marble-id="b">
  <h1 data-marble-id="t">Weekend away</h1>
  <section data-marble-id="food"><h2 data-marble-id="fh">Food</h2>
    <ul data-marble-id="fl">
      <li data-marble-id="milk" data-price="4"><span data-marble-id="mw">Milk</span></li>
      <li data-marble-id="eggs" data-price="6"><span data-marble-id="ew">Eggs</span></li>
      <li data-marble-id="bread" data-price="3"><span data-marble-id="bw">Bread</span></li>
    </ul>
  </section>
  <section data-marble-id="plan"><h2 data-marble-id="ph">Plan</h2><p data-marble-id="p1">Leave at nine.</p><p data-marble-id="p2">Lunch by the lake.</p></section>
</body></html>`;

let host;
before(async () => { host = await startHost({ MARBLE_TOGETHER_TICK: '200' }); });
after(() => host.end());

const say = (id, text) => ({ type: 'setText', id, text });
const set = (id, name, value) => ({ type: 'setAttr', id, name, value });
const doc = async (key) => { const d = openDocument(await (await fetch(`${host.url}/source?app=${encodeURIComponent(key)}`)).text()); return { text: (id) => textOfElement(d, id), attr: (id, n) => attrOfElement(d, id, n), has: (id) => d.has(id), both: (id) => readBoth(attrOfElement(d, id, 'data-marble-both')), source: d.source }; };
let n = 0;
const fresh = async (html = DOC) => { const name = `doc${n += 1}`; await host.make(name, html); return name; };

test('a clash over HTTP: each page hears both answers, and choosing settles it for both', async () => {
  const app = await fresh(), ana = writer(host, app, 'ana'), ben = writer(host, app, 'ben');
  await ana.read(); await ben.read();
  await ben.post(set('milk', 'data-price', '5'));
  const said = await ana.post(set('milk', 'data-price', '7'));
  assert.deepEqual(said.sides.map((s) => s.of), ['data-price']);
  assert.match(said.fixes[0].html, /data-price="5"/);
  let d = await doc(app);
  assert.deepEqual([d.attr('milk', 'data-price'), d.both('milk')[0].v, d.both('milk')[0].who], ['5', '7', 'ana']);
  await ben.read();
  await ben.post([set('milk', 'data-price', '7'), set('milk', 'data-marble-both', null)]);
  d = await doc(app);
  assert.deepEqual([d.attr('milk', 'data-price'), d.both('milk')], ['7', []]);
});

test('to yourself: nobody else sees it, you see everyone else, and sharing it lands it', async () => {
  const app = await fresh(), ana = writer(host, app, 'ana'), ben = writer(host, app, 'ben');
  const { draft } = await ana.ask('keep mine');
  ana.at = draft.key; await ana.read();
  await ana.post(say('t', 'Weekend at the lake'));
  await ana.post({ type: 'insert', parentId: 'fl', beforeId: null, html: '<li data-marble-id="jam" data-price="2">Jam</li>' });
  await ben.post(say('p1', 'Leave at ten.'));
  let all = await doc(app), hers = await doc(draft.key);
  assert.deepEqual([all.text('t'), all.has('jam'), all.text('p1')], ['Weekend away', false, 'Leave at ten.']);
  assert.deepEqual([hers.text('t'), hers.has('jam'), hers.text('p1')], ['Weekend at the lake', true, 'Leave at ten.']);
  await ana.ask('share', { draft: draft.id });
  all = await doc(app);
  assert.deepEqual([all.text('t'), all.has('jam'), all.text('p1')], ['Weekend at the lake', true, 'Leave at ten.']);
  assert.deepEqual((await ana.state()).drafts, []);
  const list = (await (await fetch(`${host.url}/changes?app=${app}`)).json()).changes;
  assert.equal(list[0].what.length, 2, 'sharing is one change in the list');
  assert.equal(list[0].who, 'ana');
});

test('to yourself, and the same fact changed by both: yours is in effect in yours, it says what everyone has, and sharing keeps both', async () => {
  const app = await fresh(), ana = writer(host, app, 'ana'), ben = writer(host, app, 'ben');
  const { draft } = await ana.ask('keep mine');
  ana.at = draft.key; await ana.read();
  await ana.post(set('milk', 'data-price', '7'));
  await ben.post(set('milk', 'data-price', '5'));
  const hers = await doc(draft.key);
  assert.equal(hers.attr('milk', 'data-price'), '7');
  assert.deepEqual(hers.both('milk').map((e) => [e.of, e.v, e.client, e.who]), [['data-price', '5', 'everyone', 'ben']]);
  // Going on with it does not make it less of a disagreement.
  await ana.read(); await ana.post(set('milk', 'data-price', '8'));
  const seen = await ana.see(draft.id);
  await ana.ask('share', { draft: draft.id });
  const all = await doc(app);
  assert.deepEqual([all.attr('milk', 'data-price'), all.both('milk').map((e) => [e.v, e.who])], ['5', [['8', 'ana']]]);
  assert.ok(!all.source.includes('everyone'), 'what is only true in a copy does not leave it');
  assert.deepEqual(seen.sides.map((s) => s.of).at(-1), 'data-price', 'and it was said beforehand');
});

test('to yourself, having seen what everyone has and used it: nothing is left to choose', async () => {
  const app = await fresh(), ana = writer(host, app, 'ana'), ben = writer(host, app, 'ben');
  const { draft } = await ana.ask('keep mine');
  ana.at = draft.key; await ana.read();
  await ana.post(set('milk', 'data-price', '7'));
  await ben.post(set('milk', 'data-price', '5'));
  await ana.read();
  await ana.post([set('milk', 'data-price', '5'), set('milk', 'data-marble-both', null)]);
  await ana.post(set('milk', 'data-price', '9'));
  await ana.ask('share', { draft: draft.id });
  const all = await doc(app);
  assert.equal(all.attr('milk', 'data-price'), '9');
  assert.deepEqual(all.both('milk'), []);
});

test('letting go of a version of your own leaves the document as everyone has it', async () => {
  const app = await fresh(), ana = writer(host, app, 'ana'), was = (await doc(app)).source;
  const { draft } = await ana.ask('keep mine');
  ana.at = draft.key; await ana.read();
  await ana.post(say('t', 'Never mind'));
  await ana.ask('drop', { draft: draft.id });
  assert.equal((await doc(app)).source, was);
  assert.equal(await host.read(app), was);
  const late = await ana.post(say('t', 'Still typing'));
  assert.deepEqual([late.moved, late.dropped[0].reason], [app, 'let go']);
  assert.deepEqual((await fs.readdir(`${host.dir}/.marble/drafts`)).filter((f) => f.startsWith(`${app}~`)), []);
});

test('a part somebody holds: others’ changes to it become theirs, the rest goes to everyone at once', async () => {
  const app = await fresh(), ana = writer(host, app, 'ana'), ben = await writer(host, app, 'ben').listen();
  await ana.ask('hold', { ids: ['food'], label: 'Food' });
  await ben.read();
  const said = await ben.post(set('milk', 'data-price', '5'));
  assert.ok(said.drafted, 'he is told he has a version of his own');
  await ben.post([say('p2', 'Lunch at the café.'), say('ew', 'Eggs, a dozen')]);
  let all = await doc(app), his = await doc(ben.at);
  assert.deepEqual([all.attr('milk', 'data-price'), all.text('ew'), all.text('p2')], ['4', 'Eggs', 'Lunch at the café.']);
  assert.deepEqual([his.attr('milk', 'data-price'), his.text('ew'), his.text('p2')], ['5', 'Eggs, a dozen', 'Lunch at the café.']);
  // Ana goes on in her part, and Ben sees it where he has not changed it.
  await ana.read(); await ana.post([set('bread', 'data-price', '9'), set('milk', 'data-price', '6')]);
  his = await doc(ben.at);
  assert.deepEqual([his.attr('bread', 'data-price'), his.attr('milk', 'data-price')], ['9', '5']);
  const s = await ana.state();
  assert.deepEqual(s.drafts.map((d) => [d.who, d.kind, d.n, d.offered]), [['ben', 'area', 2, null]]);
  ben.leave();
});

test('offered, looked at, taken in piece by piece', async () => {
  const app = await fresh(), ana = writer(host, app, 'ana'), ben = await writer(host, app, 'ben').listen();
  await ana.ask('hold', { ids: ['food'] });
  await ben.post(set('milk', 'data-price', '5'));
  await ben.post(say('mw', 'Oat milk'));
  await ben.post(say('ew', 'Eggs, a dozen'));
  await ben.post({ type: 'insert', parentId: 'fl', beforeId: 'eggs', html: '<li data-marble-id="jam"><span data-marble-id="jw">Jam</span></li>' });
  await ben.post(say('jw', 'Plum jam'));
  const id = (await ana.state()).drafts[0].id;
  await assert.rejects(ana.ask('take', { draft: id }), /not offered/);
  await ben.ask('offer', { draft: id });
  const { pieces } = await ana.see(id);
  assert.deepEqual(pieces.map((p) => p.id).sort(), ['eggs', 'jam', 'milk'], 'a row with its price and its words is one piece');
  const plan = await ana.see(id, 'milk');
  await ana.ask('take', { draft: id, pieces: ['milk'] });
  let all = await doc(app);
  assert.deepEqual([all.attr('milk', 'data-price'), all.text('mw'), all.text('ew'), all.has('jam')], ['5', 'Oat milk', 'Eggs', false]);
  assert.deepEqual(plan.ops.map((o) => o.id), ['milk', 'mw'], 'and what it showed is what it did');
  assert.deepEqual((await ana.see(id)).pieces.map((p) => p.id).sort(), ['eggs', 'jam']);
  // What was taken in is Ana’s now as well: her changing it is news to Ben, not a clash.
  await ana.read(); await ana.post(set('milk', 'data-price', '8'));
  assert.equal((await doc(ben.at)).attr('milk', 'data-price'), '8');
  await ana.ask('take', { draft: id });
  all = await doc(app);
  assert.deepEqual([all.text('ew'), all.text('jw')], ['Eggs, a dozen', 'Plum jam']);
  assert.match(all.source, /jam[\s\S]*data-marble-id="eggs"/);
  assert.deepEqual((await ana.state()).drafts, [], 'nothing is left of it');
  ben.leave();
});

test('left out: it stays its writer’s, who can let it go or keep it', async () => {
  const app = await fresh(), ana = writer(host, app, 'ana'), ben = await writer(host, app, 'ben').listen();
  await ana.ask('hold', { ids: ['food'] });
  await ben.post(set('milk', 'data-price', '5'));
  const { id } = (await ana.state()).drafts[0];
  await ben.ask('offer', { draft: id });
  await ana.ask('leave', { draft: id });
  const d = (await ben.state()).drafts[0];
  assert.ok(d.left && !d.offered);
  assert.equal((await doc(app)).attr('milk', 'data-price'), '4');
  assert.equal((await doc(ben.at)).attr('milk', 'data-price'), '5');
  await ben.ask('drop', { draft: id });
  assert.deepEqual((await ana.state()).drafts, []);
  ben.leave();
});

test('letting go of a part lands what was offered for it, both answers kept where they differ', async () => {
  const app = await fresh(), ana = writer(host, app, 'ana'), ben = await writer(host, app, 'ben').listen();
  await ana.ask('hold', { ids: ['food'] });
  await ben.post([set('milk', 'data-price', '5'), say('ew', 'Eggs, a dozen')]);
  await ana.read(); await ana.post(set('milk', 'data-price', '6'));
  await ben.ask('offer', { draft: (await ana.state()).drafts[0].id });
  await ana.ask('let go');
  const all = await doc(app);
  assert.deepEqual([all.attr('milk', 'data-price'), all.text('ew'), all.both('milk').map((e) => [e.v, e.who])], ['6', 'Eggs, a dozen', [['5', 'ben']]]);
  assert.deepEqual(await ana.state(), { areas: [], drafts: [] });
  ben.leave();
});

test('whoever was there first holds it, also from an agent, and nobody can let go of it for them', async () => {
  const app = await fresh(), ana = writer(host, app, 'ana'), ben = writer(host, app, 'ben');
  await ana.ask('hold', { ids: ['fl'] });
  const got = await ben.ask('hold', { ids: ['food', 'plan'] });
  assert.equal(got.taken.length, 1);
  assert.deepEqual((await ana.state()).areas.map((a) => [a.who, a.ids]), [['ana', ['fl']], ['ben', ['plan']]]);
  await assert.rejects(ben.ask('let go', { part: (await ana.state()).areas[0].id }), /Only whoever/);
});

test('an agent in a held part: its change is offered by the host, and it is told where it went', async () => {
  const app = await fresh(), ana = await writer(host, app, 'ana').listen();
  await ana.ask('hold', { ids: ['food'] });
  const bot = writer(host, app, 'helper', { who: 'Claude', by: 'agent' });
  const said = await bot.post([set('milk', 'data-price', '5'), say('p1', 'Leave at eight.')]);
  assert.equal(said.drafted.by, 'ana');
  assert.equal((await doc(app)).text('p1'), 'Leave at eight.');
  const d = await until(async () => (await ana.state()).drafts.find((x) => x.offered), { says: 'the offer' });
  assert.deepEqual([d.who, d.by, d.n], ['Claude', 'agent', 1]);
  await until(() => ana.together?.drafts.some((x) => x.offered), { says: 'Ana hearing of it' });
  await ana.ask('take', { draft: d.id });
  assert.equal((await doc(app)).attr('milk', 'data-price'), '5');
  ana.leave();
});

test('a file changed by something else, in a held part: the part keeps what it said and the change is offered', async () => {
  const app = await fresh(), ana = await writer(host, app, 'ana').listen();
  await ana.ask('hold', { ids: ['food'] });
  await fs.writeFile(host.file(app), (await host.read(app)).replace('>Eggs<', '>Duck eggs<').replace('Leave at nine.', 'Leave at noon.'));
  const d = await until(async () => (await ana.state()).drafts.find((x) => x.offered), { says: 'the offer' });
  const all = await doc(app);
  assert.deepEqual([all.text('ew'), all.text('p1')], ['Eggs', 'Leave at noon.']);
  assert.match(await host.read(app), />Eggs</);
  await ana.ask('take', { draft: d.id });
  assert.equal((await doc(app)).text('ew'), 'Duck eggs');
  ana.leave();
});

test('kept to yourself, then shared while somebody holds part of it: the rest lands and that part is offered', async () => {
  const app = await fresh(), ana = writer(host, app, 'ana'), ben = await writer(host, app, 'ben').listen();
  const { draft } = await ben.ask('keep mine');
  ben.at = draft.key; await ben.read();
  await ben.post([say('t', 'Two days away'), set('milk', 'data-price', '5')]);
  await ana.ask('hold', { ids: ['food'] });
  const did = await ben.ask('share', { draft: draft.id });
  assert.ok(did.offered);
  const all = await doc(app);
  assert.deepEqual([all.text('t'), all.attr('milk', 'data-price')], ['Two days away', '4']);
  await ana.ask('take', { draft: draft.id });
  assert.equal((await doc(app)).attr('milk', 'data-price'), '5');
  ben.leave();
});

test('two devices of one person are in one version', async () => {
  const app = await fresh();
  const laptop = await writer(host, app, 'ben').listen(), phone = await writer(host, app, 'ben', { client: 'ben-2' }).listen();
  const { draft } = await laptop.ask('keep mine');
  assert.equal((await phone.ask('keep mine')).draft.id, draft.id);
  await until(() => phone.together?.drafts.some((d) => d.me === 'ben'), { says: 'the phone hearing of it' });
  phone.leave(); phone.at = laptop.at = draft.key; await phone.read(); await laptop.read(); await phone.listen();
  await laptop.post(say('t', 'Ours'));
  await until(() => phone.heard.some((f) => f.type === 'batch' && f.ops[0].text === 'Ours'), { says: 'the phone hearing the words' });
  laptop.leave(); phone.leave();
});

test('a version and a held part are still there after the host restarts', async () => {
  const app = await fresh(), ana = writer(host, app, 'ana'), ben = writer(host, app, 'ben');
  await ana.ask('hold', { ids: ['plan'] });
  const { draft } = await ben.ask('keep mine');
  ben.at = draft.key; await ben.read();
  await ben.post(say('t', 'Mine'));
  await host.stop();
  await fs.writeFile(host.file(app), (await host.read(app)).replace('>Bread<', '>Rye bread<'));
  await host.start();
  const s = await ben.state();
  assert.deepEqual([s.areas[0].who, s.drafts[0].id, s.drafts[0].n], ['ana', draft.id, 1]);
  assert.deepEqual([(await doc(draft.key)).text('t'), (await doc(draft.key)).text('bw')], ['Mine', 'Rye bread'], 'and what changed meanwhile is in it');
  await ben.ask('share', { draft: draft.id });
  assert.equal((await doc(app)).text('t'), 'Mine');
});

test('a holder who has gone does not hold it for ever', async () => {
  const app = await fresh(), ana = await writer(host, app, 'ana').listen();
  await ana.ask('hold', { ids: ['food'] });
  ana.leave();
  await until(async () => !(await ana.state()).areas.length, { within: 40_000, every: 500, says: 'the part to be free (120 ticks)' });
});

test('taking something back in a version of your own is only for you; of everyone’s, for everyone', async () => {
  const app = await fresh(), ana = writer(host, app, 'ana'), ben = writer(host, app, 'ben');
  await ben.post(set('milk', 'data-price', '9'));
  const { draft } = await ana.ask('keep mine');
  ana.at = draft.key; await ana.read();
  const { changes } = await (await fetch(`${host.url}/changes?app=${encodeURIComponent(draft.key)}`)).json();
  assert.equal(changes[0].who, 'ben');
  const plan = await (await fetch(`${host.url}/changes?app=${encodeURIComponent(draft.key)}&take=${changes[0].vs}`)).json();
  await ana.post(plan.ops, { back: plan.vs.join(',') });
  assert.equal((await doc(draft.key)).attr('milk', 'data-price'), '4');
  assert.equal((await doc(app)).attr('milk', 'data-price'), '9');
});

test('an address that is none is answered', async () => {
  const app = await fresh();
  for (const [route, want] of [[`/a/${app}~zzzz99`, 404], ['/a/..~abcd', 400], [`/source?app=${app}~../x`, 400], [`/together?app=${app}~abcd`, 400]]) assert.equal((await fetch(`${host.url}${route}`)).status, want, route);
  const ana = writer(host, app, 'ana');
  await assert.rejects(ana.ask('dance', { draft: 'none' }).then((r) => { if (r.gone) throw new Error('gone'); }), /gone/);
});
