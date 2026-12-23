// The engine against the patcher it replaced.
//
// test/oracle/patcher-0.2.4.js is the old patcher, frozen: one full parse per op.
// Every batch here is generated against the document as it stands, run through
// that oracle and through the engine (cold, and through a document kept open
// across batches), and the two must agree byte for byte — including which
// batches throw and what they say. The documents are synthetic ones built to
// carry the awkward parts of HTML (tables with implied bodies, SVG, templates,
// raw text, transient wrappers, duplicate ids) plus two real drive pages.
//
// MARBLE_ENGINE_SCALE=10 runs ten times as many batches; MARBLE_ENGINE_DOCS is a
// colon-separated list of extra .mrbl files to replay against.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as oracle from './oracle/patcher-0.2.4.js';
import { guardOps as oracleGuard } from './oracle/guard-0.2.4.js';
import { guardOps } from '../server/guard.js';
import { applyOps, openDocument } from '../server/patcher.js';
import { clearDocumentCache, engineStats } from '../server/engine.js';
import { rng, syntheticDoc } from './helpers/engine-docs.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCALE = Number(process.env.MARBLE_ENGINE_SCALE || 1);

// ------------------------------------------------------------ ops

// Markup a writer would plausibly send, which the engine should take on its fast path…
const FRAGMENTS = [
  'plain words',
  'words &amp; an &unknown; entity',
  '',
  '   ',
  'line one\r\nline two',
  '<b data-marble-id="@">bold</b> tail',
  '<ul data-marble-id="@"><li data-marble-id="@">a</li><li>b</li></ul>',
  '\n    <p data-marble-id="@">indented</p>\n  ',
  '<tr data-marble-id="@"><td data-marble-id="@">cell</td></tr>',
  '<table><tr><td data-marble-id="@">t</td></tr></table>',
  '<table data-marble-id="@"><tbody><tr><td>explicit</td></tr></tbody></table>',
  '<svg viewBox="0 0 1 1" data-marble-id="@"><path d="M0 0"/><circle r="1"></circle></svg>',
  '<!-- comment --><i data-marble-id="@">i</i>',
  '<template data-marble-id="@"><div data-marble-id="@">in template</div></template>',
  '<pre>\nline</pre>',
  '<textarea>a</textarea>',
  '<style>.x { color: blue; }</style>',
  '<script>if (a < b) {}</script>',
  '<div data-marble-transient><span data-marble-id="@">t</span></div>',
  '<select><option>1</option></select>',
  '<option data-marble-id="@">opt</option>',
  '<input type="text"><br>',
  '<div data-marble-id="DUP">dup</div>',
  '<marble-alt data-marble-id="@"><h1 data-marble-id="@">x</h1></marble-alt>',
  '<section data-marble-id="@">\n  <h2 data-marble-id="@">nested</h2>\n  <p data-marble-id="@">deep <em>em</em></p>\n</section>',
  '<noscript><b>n</b></noscript>',
  '<p data-marble-id="@">a</p><p data-marble-id="@">b</p>',
  '<li data-marble-id="@">item</li>',
  '<td data-marble-id="@">bare cell</td>',
  '<div data-marble-id="@"><p>para</p><p>para</p></div>',
];

// …and markup that leans on the parser's error recovery or context, which the
// engine has to notice and hand back to a full parse.
const AWKWARD = [
  '<p>unclosed',
  '<li>item',
  '</div>stray end',
  '</p>',
  '<td>bare cell</td>',
  '<!-- unterminated',
  '<script><!--<script></script>',
  '<a href="#">link <a>nested</a></a>',
  '<p><div>block in p</div></p>',
  '<body class="x">',
  '<html data-marble-id="@">',
  '<div/>',
  '<h1>h<h2>h2</h2></h1>',
  '<dl><dt>t<dd>d</dl>',
  '<form><form></form></form>',
  '<button><button>x</button></button>',
  '<math><mi>x</mi><annotation-xml encoding="text/html"><div>h</div></annotation-xml></math>',
  '<frameset>',
  '<image src=x>',
  '<b><i>misnested</b></i>',
  '<span data-marble-id="@" data-marble-id="@">dup attr</span>',
  '<caption>c</caption>',
  '<col>',
  '<head><title>t</title></head>',
  '<iframe><b></iframe>',
  '<div>open',
];


const CSS = ['.a { color: red; }', 'a > b { x: y }', '</style><b>escape</b>', '', '/* <!-- --> */', '</STYLE >'];
const TEXTS = ['hello', '<b>not markup</b> & stuff', '', 'multi\nline', '  spaced  ', 'quote " and \' apostrophe'];
const ATTR_NAMES = ['class', 'data-x', 'data-marble-transient', 'data-marble-id', 'style', 'Data-State', 'hidden', 'title', 'DATA-MARBLE-ID', 'bad name', 'aria-label'];
const ATTR_VALUES = ['v', 'a "quoted" & amp', '', null, 'x>y', 'with\nnewline'];

const markup = (r) => r.pick(r.chance(0.1) ? AWKWARD : FRAGMENTS);

function view(source) {
  const tree = oracle.parseSource(source);
  const els = [];
  const byId = oracle.indexIds(tree);
  (function walk(node, depth) {
    for (const c of node.childNodes ?? []) {
      if (c.nodeName.startsWith('#')) continue;
      els.push({ node: c, depth });
      walk(c, depth + 1);
    }
  })(tree, 0);
  return { tree, els, byId, ids: [...byId.keys()] };
}

function makeOp(r, source, fresh) {
  const v = view(source);
  const anyId = () => (v.ids.length && r.chance(0.97) ? r.pick(v.ids) : 'missing-id');
  const fill = (html) => {
    let out = html.replace(/@/g, () => fresh());
    if (out.includes('DUP')) out = out.replace('DUP', v.ids.length ? r.pick(v.ids) : 'x');
    return out;
  };
  const kind = r.int(13);
  switch (kind) {
    case 0:
    case 1: {
      return { type: 'setText', id: anyId(), text: r.pick(TEXTS) };
    }
    case 2:
    case 3: {
      const id = anyId();
      const tag = v.byId.get(id)?.tagName;
      const html = tag === 'style' || tag === 'script' ? r.pick(CSS) : fill(markup(r));
      return { type: 'setInner', id, html };
    }
    case 4:
    case 5: {
      let name = r.pick(ATTR_NAMES);
      let value = r.pick(ATTR_VALUES);
      if (name.toLowerCase() === 'data-marble-id' && value !== null) value = r.chance(0.7) ? fresh() : r.pick(v.ids) ?? 'x';
      if (name === 'data-marble-transient' && r.chance(0.5)) value = null;
      return { type: 'setAttr', id: anyId(), name, value };
    }
    case 6:
    case 7:
    case 8: {
      const html = fill(markup(r));
      if (r.chance(0.5)) return { type: 'insert', html, parentId: anyId(), beforeId: null };
      // A child of a real parent, or any id at all (beforeId wins over parentId).
      const parent = anyId();
      const node = v.byId.get(parent);
      const kids = (node?.childNodes ?? []).filter((c) => c.attrs?.some((a) => a.name === 'data-marble-id' && a.value));
      const before = kids.length && r.chance(0.7) ? r.pick(kids).attrs.find((a) => a.name === 'data-marble-id').value : anyId();
      return { type: 'insert', html, parentId: parent, beforeId: before };
    }
    case 9:
    case 10: {
      const id = anyId();
      const parent = anyId();
      const node = v.byId.get(parent);
      const kids = (node?.childNodes ?? []).filter((c) => c.attrs?.some((a) => a.name === 'data-marble-id' && a.value));
      let beforeId = null;
      if (kids.length && r.chance(0.5)) beforeId = r.pick(kids).attrs.find((a) => a.name === 'data-marble-id').value;
      else if (r.chance(0.2)) beforeId = anyId();
      return { type: 'move', id, parentId: parent, beforeId };
    }
    case 11: {
      return { type: 'remove', id: anyId() };
    }
    default: {
      // A path to some element, the way a gesture names one before it has an id.
      const html = (v.tree.childNodes ?? []).find((c) => c.nodeName === 'html');
      const path = [];
      let node = html;
      for (let depth = 0; node && depth < 1 + r.int(5); depth++) {
        const kids = (node.childNodes ?? []).filter((c) => !c.nodeName.startsWith('#') && !c.attrs?.some((a) => a.name === 'data-marble-transient'));
        if (!kids.length) break;
        const i = r.chance(0.95) ? r.int(kids.length) : kids.length + 3;
        path.push(i);
        node = kids[i];
      }
      return { type: 'assignId', path, id: fresh() };
    }
  }
}

const outcome = (fn) => {
  try {
    return { ok: true, value: fn() };
  } catch (err) {
    return { ok: false, value: `${err.constructor.name}: ${err.message}` };
  }
};

// Runs `batches` random batches starting from `source`, comparing the engine
// with the oracle. Returns counts for the summary.
function replay(name, source, { seed, batches, maxOps = 8, verifyEvery = 5 }) {
  const r = rng(seed);
  let counter = 0;
  const fresh = () => `n${seed}x${(counter++).toString(36)}`;
  let kept = openDocument(source);
  let guarded = openDocument(source);
  let current = source;
  let ok = 0;
  let failed = 0;
  const guards = { accepted: 0, refused: 0 };
  let ops = 0;

  for (let b = 0; b < batches; b++) {
    // Ops are generated one at a time against the oracle's view of the state
    // the batch has reached, so most of a batch is valid and later ops see
    // what earlier ones made.
    const batch = [];
    let state = current;
    const k = 1 + r.int(r.chance(0.2) ? maxOps * 3 : maxOps);
    for (let i = 0; i < k; i++) {
      const op = makeOp(r, state, fresh);
      batch.push(op);
      const step = outcome(() => oracle.applyOp(state, op));
      if (step.ok) state = step.value;
      else if (r.chance(0.7)) {
        batch.pop(); // mostly keep batches valid; sometimes leave the failing op in
      } else break;
    }
    ops += batch.length;

    const expected = outcome(() => oracle.applyOps(current, batch));
    clearDocumentCache();
    const cold = outcome(() => applyOps(current, batch));
    const warmSame = outcome(() => applyOps(current, batch)); // second call: cache of `current` was consumed, so cold again
    const kept0 = kept.source;
    const live = outcome(() => kept.apply(batch));

    // The guard: same refusals, same messages, same results — stateless and open.
    const warn = console.warn;
    console.warn = () => {};
    const guardExpected = outcome(() => oracleGuard(current, batch));
    const guardCold = outcome(() => guardOps(current, batch));
    const guarded0 = guarded.source;
    const guardOpen = outcome(() => guardOps(guarded, batch));
    console.warn = warn;

    const where = `${name} batch ${b}: ${JSON.stringify(batch).slice(0, 2000)}`;
    assert.deepEqual(guardCold, guardExpected, `guardOps differs — ${where}`);
    assert.deepEqual(guardOpen, guardExpected, `guardOps on an open document differs — ${where}`);
    if (!guardExpected.ok) assert.equal(guarded.source, guarded0, `a refused batch changed the open document — ${where}`);
    if (guardExpected.ok) guards.accepted += 1;
    else guards.refused += 1;
    assert.deepEqual(cold, expected, `cold applyOps differs — ${where}`);
    assert.deepEqual(warmSame, expected, `repeat applyOps differs — ${where}`);
    assert.deepEqual(live, expected, `open document differs — ${where}`);
    if (!expected.ok) {
      assert.equal(kept.source, kept0, `a failed batch changed the open document — ${where}`);
      failed += 1;
      continue;
    }
    ok += 1;
    if (b % verifyEvery === 0) kept.verify();
    current = expected.value;
    // Once awkward markup has made the document unclean every later op takes the
    // slow path, which is equivalent by construction and so tests little. Start
    // over from the original now and then to keep the fast path under test.
    if (guarded.source !== current) guarded = openDocument(current); // the guard refused what apply took
    if (kept._unclean && r.chance(0.5)) {
      current = source;
      kept = openDocument(source);
      guarded = openDocument(source);
    }
  }
  // The stateless path with a warm cache: apply to the last result again.
  clearDocumentCache();
  applyOps(current, []);
  return { ok, failed, ops, guardAccepted: guards.accepted, guardRefused: guards.refused };
}

test('the engine matches the per-op patcher on random batches over synthetic documents', () => {
  const before = { ...engineStats };
  let totals = { ok: 0, failed: 0, ops: 0, guardAccepted: 0, guardRefused: 0 };
  const docs = 30 * SCALE;
  for (let d = 0; d < docs; d++) {
    const r = rng(1000 + d);
    const source = syntheticDoc(r, { sections: 3 + r.int(6), unclean: d % 10 === 9 });
    const result = replay(`synthetic ${d}`, source, { seed: 1000 + d, batches: 50 });
    for (const key of Object.keys(totals)) totals[key] += result[key];
  }
  const fragments = engineStats.fragments - before.fragments;
  const refused = engineStats.refusedFragments - before.refusedFragments;
  // The fast path has to actually be the one being tested.
  assert.ok(fragments > 500 * SCALE, `only ${fragments} fragments were parsed in context`);
  assert.ok(refused < fragments, 'every fragment fell back');
  console.log(`[engine] synthetic: ${totals.ok} batches equal (${totals.failed} failing batches equal), ${totals.ops} ops, ` +
    `${fragments} fragments in context, ${refused} sent back to a full parse; ` +
    `guard accepted ${totals.guardAccepted}, refused ${totals.guardRefused}, all as before`);
});

const realDocs = [
  path.join(here, 'fixtures', 'design-system.mrbl'),
  path.join(here, 'fixtures', 'design-donts.mrbl'),
  ...(process.env.MARBLE_ENGINE_DOCS ? process.env.MARBLE_ENGINE_DOCS.split(':') : []),
];

for (const file of realDocs) {
  test(`the engine matches the per-op patcher on random batches over ${path.basename(file)}`, () => {
    const source = fs.readFileSync(file, 'utf8');
    const result = replay(path.basename(file), source, { seed: 7, batches: 8 * SCALE, verifyEvery: 3 });
    console.log(`[engine] ${path.basename(file)}: ${result.ok} batches equal, ${result.failed} failing batches equal, ${result.ops} ops; ` +
      `guard accepted ${result.guardAccepted}, refused ${result.guardRefused}, all as before`);
  });
}

test('an open document answers from its index without parsing again', () => {
  const source = syntheticDoc(rng(5), { sections: 6 });
  const doc = openDocument(source);
  const ids = [...doc.ids()];
  assert.deepEqual(ids, [...oracle.knownIds(source)]);
  const parses = engineStats.parses;
  for (const id of ids.slice(0, 20)) {
    assert.deepEqual(doc.slice(id), oracle.sliceOf(source, id));
    assert.equal(doc.has(id), true);
  }
  assert.equal(doc.has('nope'), false);
  doc.apply([{ type: 'setText', id: ids.at(-1), text: 'changed' }]);
  doc.apply([{ type: 'insert', html: '<p data-marble-id="new1">new</p>', parentId: ids.at(-1), beforeId: null }]);
  assert.equal(doc.has('new1'), true);
  assert.equal(engineStats.parses, parses, 'no full parse after the first');
  doc.verify();
});

test('a warm applyOps reads back its own result without a parse', () => {
  const source = syntheticDoc(rng(6), { sections: 6 });
  clearDocumentCache();
  const ids = [...oracle.knownIds(source)];
  const once = applyOps(source, [{ type: 'setText', id: ids.at(-2), text: 'one' }]);
  const parses = engineStats.parses;
  // A different string with the same bytes, as a host reading its file back gets.
  const readBack = `${once}`.split('').join('');
  const twice = applyOps(readBack, [{ type: 'setAttr', id: ids.at(-2), name: 'class', value: 'x' }]);
  assert.equal(engineStats.parses, parses);
  assert.equal(twice, oracle.applyOps(once, [{ type: 'setAttr', id: ids.at(-2), name: 'class', value: 'x' }]));
});

// ------------------------------------------------------------ merging

import * as oldCollab from './oracle/collab-0.2.4.js';
import { classifyOverlap, diffSources, idsOfOps, mergeOps, mergeWrite } from '../server/collab.js';

// The head and the unaddressed blocks in <body>: what a rebuilt merge now
// carries from the incoming bytes and the old one dropped.
function unaddressed(source) {
  const tree = oracle.parseSource(source);
  const html = tree.childNodes.find((n) => n.nodeName === 'html');
  const kid = (tag) => html?.childNodes.find((n) => n.nodeName === tag);
  const bytes = (n) => source.slice(n.sourceCodeLocation.startOffset, n.sourceCodeLocation.endOffset);
  const head = kid('head');
  const hl = head?.sourceCodeLocation;
  const inner = hl?.endTag ? source.slice(hl.startTag.endOffset, hl.endTag.startOffset) : '';
  const blocks = (kid('body')?.childNodes ?? [])
    .filter((n) => (n.nodeName === 'style' || n.nodeName === 'script') && !n.attrs.some((a) => a.name === 'data-marble-id'))
    .map(bytes);
  return `${inner}|${blocks.join('')}`;
}

test('merges fork where they did before, and a merge that forks nothing is the incoming bytes', () => {
  let compared = 0;
  let replayFailures = 0;
  let forked = 0;
  let exact = 0;
  for (let d = 0; d < 12 * SCALE; d++) {
    const r = rng(5000 + d);
    const prior = syntheticDoc(r, { sections: 3 + r.int(5) });
    let counter = 0;
    const fresh = () => `w${d}x${(counter++).toString(36)}`;
    for (let b = 0; b < 25; b++) {
      const batch = [];
      let state = prior;
      for (let i = 0, k = 1 + r.int(5); i < k; i++) {
        const op = makeOp(r, state, fresh);
        const step = outcome(() => oracle.applyOp(state, op));
        if (!step.ok) continue;
        batch.push(op);
        state = step.value;
      }
      if (!batch.length) continue;
      const incoming = state;
      const ids = [...oracle.knownIds(prior)];
      const touchedIds = Array.from({ length: r.int(4) }, () => r.pick(ids));
      const mint = () => {
        let n = 0;
        return () => `z${n++}`;
      };
      const where = `doc ${d} batch ${b}: ${JSON.stringify({ batch, touchedIds }).slice(0, 1500)}`;
      const forkAt = classifyOverlap(idsOfOps(diffSources(prior, incoming)), touchedIds, prior).forkAt;

      for (const [name, before, after] of [
        ['mergeWrite', () => oldCollab.mergeWrite(prior, incoming, { touchedIds, newId: mint() }), () => mergeWrite(prior, incoming, { touchedIds, newId: mint() })],
        ['mergeOps', () => oldCollab.mergeOps(prior, batch, { touchedIds, newId: mint() }), () => mergeOps(prior, batch, { touchedIds, newId: mint() })],
      ]) {
        const was = outcome(before);
        const now = outcome(after);
        if (!was.ok && now.ok && !forkAt.length && now.value.source === incoming) {
          // The old merge replayed the diff onto prior even when nothing forked,
          // and some diffs do not replay (an insert placed before an element the
          // diff removed). Now that case is the incoming bytes and cannot fail.
          replayFailures += 1;
          continue;
        }
        assert.equal(now.ok, was.ok, `${name} throws differently — ${where}: ${was.value}`);
        if (!was.ok) {
          assert.equal(now.value, was.value, `${name} error differs — ${where}`);
          continue;
        }
        compared += 1;
        assert.deepEqual(now.value.forks, was.value.forks, `${name} forks differ — ${where}`);
        assert.deepEqual(now.value.ops, was.value.ops, `${name} ops differ — ${where}`);
        if (!forkAt.length) {
          assert.equal(now.value.source, incoming, `${name} with no fork is not the incoming bytes — ${where}`);
        } else {
          forked += 1;
          if (unaddressed(prior) === unaddressed(incoming)) {
            exact += 1;
            assert.equal(now.value.source, was.value.source, `${name} rebuilt differently — ${where}`);
          } else if (openDocument(incoming).index().clean && !/<head[^>]*>[\s\S]*<marble-alt[\s\S]*<\/head>/.test(now.value.source)) {
            // (A fork inside <head> keeps the rebuilt head: the fork is the answer there.)
            assert.equal(unaddressed(now.value.source), unaddressed(incoming), `${name} lost the unaddressed parts — ${where}`);
          }
        }
      }
    }
  }
  console.log(`[engine] merges: ${compared} compared, ${forked} rebuilt with forks (${exact} byte-compared with the old merge), ` +
    `${replayFailures} that used to throw replaying a diff now land as written`);
  assert.ok(forked > 20, 'the random writes rarely forked');
});

// ------------------------------------------------ the index and what reads it

import { containment, knownIds, outlineOf, sliceOf, styleIds } from '../server/patcher.js';

const readDocs = () => [
  ...realDocs.map((file) => [path.basename(file), fs.readFileSync(file, 'utf8')]),
  ...Array.from({ length: 12 }, (_, d) => [`synthetic ${d}`, syntheticDoc(rng(300 + d), { sections: 8, unclean: d === 11 })]),
];

test('the lean parse builds the same index as parse5\'s own tree', () => {
  for (const [name, source] of readDocs()) {
    const doc = openDocument(source);
    const ix = doc.index();
    assert.ok(doc.verify(), name);
    // Every one of these is clean except the one built not to be.
    assert.equal(ix.clean, name !== 'synthetic 11', `${name} cleanliness`);
  }
});

test('knownIds, sliceOf, containment, styleIds and outlineOf answer as they did', () => {
  for (const [name, source] of readDocs()) {
    clearDocumentCache();
    const ids = [...oracle.knownIds(source)];
    assert.deepEqual([...knownIds(source)], ids, `${name} ids`);
    assert.deepEqual(styleIds(source), oracle.styleIds(source), `${name} styleIds`);
    const r = rng(name.length);
    const some = Array.from({ length: Math.min(30, ids.length) }, () => r.pick(ids));
    assert.deepEqual(containment(source, some), oracle.containment(source, some), `${name} containment`);
    for (const id of some) {
      assert.deepEqual(sliceOf(source, id), oracle.sliceOf(source, id), `${name} slice ${id}`);
      for (const options of [{}, { budget: 800 }, { budget: 3000, bias: 'tail', stub: some.slice(0, 3) }]) {
        assert.equal(outlineOf(source, id, options), oracle.outlineOf(source, id, options), `${name} outline ${id}`);
      }
    }
    assert.throws(() => sliceOf(source, 'nope'), /no node with data-marble-id="nope"/);
  }
});

test('removing the last row of an implied <tbody> takes the implied <tbody> out of the index too', () => {
  const src = '<!doctype html><html><head></head><body data-marble-id="b"><table data-marble-id="t"><tr data-marble-id="r"><td>x</td></tr><thead data-marble-id="h"><tr><th>h</th></tr></thead></table></body></html>';
  const doc = openDocument(src);
  doc.index();
  doc.apply([{ type: 'remove', id: 'r' }]);
  assert.equal(doc.source, oracle.applyOps(src, [{ type: 'remove', id: 'r' }]));
  assert.ok(doc.verify());
});
