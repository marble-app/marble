// The checks between a model and the file.
//
// `intent.test.js` covers the schema — the ways an answer can be malformed. These
// are the ways it can be well-formed and still wrong: unaddressable markup, a
// control whose effect dies with the tab, a reused name. Most of the fixtures are
// lifted from `.marble/*.intents.jsonl`, because they are answers a model really gave.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SYSTEM,
  checkIdiom,
  collectSlices,
  correctionText,
  minter,
  repairOps,
  resolveIntent,
} from '../server/intent.js';
import stub from '../server/providers/stub.js';
import { watchdog } from '../server/providers/watchdog.js';
import { reference, REFERENCE } from '../scripts/carrier-surface.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SOURCE = `<!doctype html>
<html>
<head><style data-marble-id="css">:root{--accent:#9bb6cf}</style></head>
<body>
<main data-marble-id="root">
  <h1 data-marble-id="title">Hello</h1>
  <div data-marble-id="card"><p data-marble-id="body">Words.</p></div>
</main>
</body>
</html>
`;

const SLICES = collectSlices(SOURCE, ['root', 'title', 'card', 'css']);
const insert = (html) => [{ type: 'insert', parentId: 'root', beforeId: null, html }];
const ids = (html) => [...html.matchAll(/data-marble-id="([^"]+)"/g)].map((m) => m[1]);

// ---------------------------------------------------------------- minting names

test('an id is minted for every inserted element that lacks one', () => {
  // A real answer: the wrapper was named and nothing inside it was.
  const { ops, repaired } = repairOps(
    insert('<table class="cmp"><tr><td><span class="chip">Marble</span></td></tr></table>'),
    SOURCE,
    { slices: SLICES },
  );
  assert.equal(repaired, 4);
  assert.equal(ids(ops[0].html).length, 4);
});

test('the payload is spliced, not re-serialized', () => {
  // The formatting a human will read in the diff is the model's, and the only
  // difference between what went in and what came out is the attribute.
  const [op] = repairOps(insert('<p   class="lede">Hi &amp; hello</p>'), SOURCE, {
    slices: SLICES,
  }).ops;
  assert.match(op.html, /^<p data-marble-id="[a-z0-9]+"   class="lede">Hi &amp; hello<\/p>$/);
});

test('a minted id collides with neither the file nor its siblings', () => {
  const { ops } = repairOps(insert('<p>a</p><p>b</p><p>c</p>'), SOURCE, { slices: SLICES });
  const minted = ids(ops[0].html);
  assert.equal(new Set(minted).size, 3);
  for (const id of minted) assert.ok(!SOURCE.includes(`data-marble-id="${id}"`));
});

test('the minter never returns a name already taken', () => {
  const taken = new Set(['a']);
  const mint = minter(taken);
  const made = Array.from({ length: 50 }, mint);
  assert.equal(new Set(made).size, 50);
  assert.ok(!made.includes('a'));
});

test("an <svg> is named and its insides are not", () => {
  const { ops, repaired } = repairOps(
    insert('<figure><svg viewBox="0 0 9 9"><rect x="1"/><g><text>hi</text></g></svg></figure>'),
    SOURCE,
    { slices: SLICES },
  );
  assert.equal(repaired, 2); // the <figure> and the <svg>
  assert.match(ops[0].html, /<rect x="1"\/>/);
});

test('a transient subtree is left unaddressed, because that is what transient means', () => {
  const { repaired } = repairOps(
    insert('<div data-marble-transient><span>ghost</span></div>'),
    SOURCE,
    { slices: SLICES },
  );
  assert.equal(repaired, 0);
});

test('a <script> body is code, and markup inside a string literal there is not markup', () => {
  // Straight out of chat.mrbl: a tool that builds cells by concatenation. Minting
  // an id into that string would corrupt the program.
  const code = `window.marble.op({type:'insert',html:'<td data-marble-id="'+uid('td')+'"></td>',parentId:'r'});`;
  const ops = [{ type: 'setInner', id: 'css', html: code }];
  const { ops: out, repaired } = repairOps(ops, SOURCE, { slices: SLICES });
  assert.equal(repaired, 0);
  assert.equal(out[0].html, code);
});

test('a setInner whose target was never shown is left alone rather than guessed at', () => {
  const { repaired } = repairOps([{ type: 'setInner', id: 'nobody', html: '<p>x</p>' }], SOURCE, {
    slices: [],
  });
  assert.equal(repaired, 0);
});

test('an id the document already uses is refused, and so is one used twice at once', () => {
  assert.throws(
    () => repairOps(insert('<p data-marble-id="title">x</p>'), SOURCE, { slices: SLICES }),
    /already has an element with id "title"/,
  );
  assert.throws(
    () => repairOps(insert('<p data-marble-id="d">a</p><p data-marble-id="d">b</p>'), SOURCE, {
      slices: SLICES,
    }),
    /both claim id "d"/,
  );
});

// ------------------------------------------------------------------- the idiom

const script = (code) => insert(`<div data-marble-id="w"><script data-marble-id="s">${code}</script></div>`);

test('the carrier is reached defensively: marble?.op counts as filing the change', () => {
  // A document has to keep working opened with no host, where `window.marble`
  // never arrives — so `marble?.op(…)` is the spelling the guide asks for, and
  // reading it as a missing call refused the correct answer.
  for (const call of [
    'window.marble.op(op);',
    'window.marble?.op(op);',
    'window.marble ?. op(op);',
    'window.marble?.op?.(op);',
  ]) {
    assert.doesNotThrow(
      () => checkIdiom(script(`el.textContent = "changed"; ${call}`), { slices: SLICES }),
      `${call} should count as filing the change`,
    );
  }
});

test('a script that changes the page but never files an op is refused', () => {
  assert.throws(
    () => checkIdiom(script('el.textContent = "changed";'), { slices: SLICES }),
    /never calls window\.marble\.op/,
  );
  assert.throws(
    () => checkIdiom(script('el.classList.toggle("on");'), { slices: SLICES }),
    /dies with the tab/,
  );
});

// The mirror of the rule above, and the one that actually shipped: four controls in
// apps/chat.mrbl filed their ops and never touched the DOM, so picking a palette or
// adding a column wrote the file and changed nothing on screen until a reload.
test('a script that files a structural op but never shows it is refused', () => {
  const filed = `var op={type:'insert',parentId:'hrow',beforeId:null,html:'<th data-marble-id="x"></th>'};window.marble.op(op);`;
  assert.throws(() => checkIdiom(script(filed), { slices: SLICES }), /never puts the change on the page/);

  // The real one, near enough verbatim.
  const palette = `window.marble.op({type:'setInner', id:'paletteactivecss', html: btn.getAttribute('data-palette')});window.marble.flush && window.marble.flush();`;
  assert.throws(() => checkIdiom(script(palette), { slices: SLICES }), /an op is the record, not the mechanism/);
});

// How the conversation delete in apps/chat.mrbl shipped: it filed a remove for the
// sidebar row and one for the thread, and left both on the page until a reload.
test('a filed remove that never leaves the page is refused', () => {
  const filed = `window.marble.op({type:'remove', id: itemId});`;
  assert.throws(() => checkIdiom(script(filed), { slices: SLICES }), /never puts the change on the page/);
});

// Reading a class is not moving the page, and counting it as one is how the delete
// above slipped past a first version of this check.
test('asking classList a question does not count as moving the page', () => {
  const asks = `var was = item.classList.contains('is-active');window.marble.op({type:'remove', id:'x'});`;
  assert.throws(() => checkIdiom(script(asks), { slices: SLICES }), /never puts the change on the page/);

  const writes = `item.classList.remove('is-active');window.marble.op({type:'remove', id:'x'});`;
  assert.doesNotThrow(() => checkIdiom(script(writes), { slices: SLICES }));
});

test('reading a style value does not count either, but assigning one does', () => {
  const reads = `var w = el.style.width;window.marble.op({type:'insert',parentId:'p',beforeId:null,html:h});`;
  assert.throws(() => checkIdiom(script(reads), { slices: SLICES }), /never puts the change on the page/);

  const assigns = `el.style.width = w;window.marble.op({type:'insert',parentId:'p',beforeId:null,html:h});`;
  assert.doesNotThrow(() => checkIdiom(script(assigns), { slices: SLICES }));
});

test('applying it as well as filing it is accepted', () => {
  const both = `var op={type:'insert',parentId:'hrow',beforeId:null,html:'<th data-marble-id="x"></th>'};window.marble.apply(op);window.marble.op(op);`;
  assert.doesNotThrow(() => checkIdiom(script(both), { slices: SLICES }));

  // By hand rather than through the carrier is equally fine — the rule is that the
  // page moves, not how.
  const byHand = `row.append(cell);window.marble.op({type:'insert',parentId:'hrow',beforeId:null,html:h});`;
  assert.doesNotThrow(() => checkIdiom(script(byHand), { slices: SLICES }));
});

test('a setText filed from a typing handler needs no DOM write, because typing already moved the page', () => {
  const typing = `el.addEventListener('input',function(){window.marble.op({type:'setText',id:'title',text:el.textContent})});`;
  assert.doesNotThrow(() => checkIdiom(script(typing), { slices: SLICES }));
});

test('the same script is accepted once it writes the change down', () => {
  assert.doesNotThrow(() =>
    checkIdiom(
      script('el.setAttribute("data-view", v); window.marble.op({type:"setAttr",id:"title",name:"data-view",value:v});'),
      { slices: SLICES },
    ),
  );
});

test('a change that is honestly the page\'s is allowed, as long as it says so', () => {
  assert.doesNotThrow(() =>
    checkIdiom(script('marble.pageOnly("data-hover"); el.setAttribute("data-hover", "1");'), {
      slices: SLICES,
    }),
  );
});

test('a factory is left to checkFactory, which knows why it files nothing', () => {
  assert.doesNotThrow(() =>
    checkIdiom(script('sandbox.defineTool("t", (input) => { input.setAttribute("x","1"); return []; });'), {
      slices: SLICES,
    }),
  );
});

test('a control nothing can do anything with afterwards is refused', () => {
  assert.throws(
    () => checkIdiom(insert('<button data-marble-id="b">Go</button>'), { slices: SLICES }),
    /carries no Marble affordance/,
  );
  // Any of the three ways of being reachable is enough.
  for (const attr of ['data-marble-instruction="Adds a row."', 'data-marble-removable', 'data-marble-factory="f"']) {
    assert.doesNotThrow(
      () => checkIdiom(insert(`<button data-marble-id="b" ${attr}>Go</button>`), { slices: SLICES }),
      attr,
    );
  }
});

test('a <button> written inside a script is not a button being inserted', () => {
  // The script is a well-formed one — it moves the page and files the op — so that the
  // only thing this can fail on is the string being read as markup.
  assert.doesNotThrow(() =>
    checkIdiom(
      script('var h = "<button>go</button>"; row.remove(); window.marble.op({type:"remove",id:"body"});'),
      { slices: SLICES },
    ),
  );
});

test('an inline handler is worth mentioning and not worth refusing', () => {
  const { warnings } = checkIdiom(insert('<p data-marble-id="p" onclick="go()">x</p>'), {
    slices: SLICES,
  });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /inline onclick/);
});

// ------------------------------------------------------- being told, and trying again

const ask = (kind = 'instruct') =>
  resolveIntent({
    source: SOURCE,
    request: { kind, instruction: 'wire it up', targets: ['root'] },
    provider: stub,
  });

const REFUSED = { note: 'wired it', ops: insert('<button data-marble-id="b1">Go</button>') };
const FIXED = {
  note: 'wired it, reachably',
  ops: insert('<button data-marble-id="b2" data-marble-instruction="Go.">Go</button>'),
};

test('a refused answer is handed back once, and the second one is accepted', async () => {
  process.env.MARBLE_STUB = JSON.stringify(REFUSED);
  process.env.MARBLE_STUB_FIX = JSON.stringify(FIXED);

  const result = await ask();
  assert.equal(result.attempts, 2);
  assert.match(result.refused, /carries no Marble affordance/);
  assert.equal(result.note, 'wired it, reachably');
});

test('a second refusal is the run failing — one re-ask, not a loop', async () => {
  process.env.MARBLE_STUB = JSON.stringify(REFUSED);
  delete process.env.MARBLE_STUB_FIX;

  await assert.rejects(ask(), /carries no Marble affordance/);
});

test('an answer that needed nothing says so', async () => {
  process.env.MARBLE_STUB = JSON.stringify(FIXED);
  delete process.env.MARBLE_STUB_FIX;

  const result = await ask();
  assert.equal(result.attempts, 1);
  assert.equal(result.refused, null);
  assert.equal(result.repaired, 0);
});

test('ids minted on the way through are reported, not hidden', async () => {
  process.env.MARBLE_STUB = JSON.stringify({ note: 'a row', ops: insert('<p>one</p><p>two</p>') });
  delete process.env.MARBLE_STUB_FIX;

  const result = await ask();
  assert.equal(result.repaired, 2);
  assert.equal(ids(result.ops[0].html).length, 2);
});

test('the correction says what was wrong and asks for nothing else', () => {
  const text = correctionText({ error: 'op 1: no good', ops: [{ type: 'remove', id: 'x' }] });
  assert.match(text, /was refused/);
  assert.match(text, /op 1: no good/);
  assert.match(text, /"type": "remove"/);
  assert.match(text, /change nothing else/);
});

test('the model is told what a run streams, so the page can show it', async () => {
  process.env.MARBLE_STUB = JSON.stringify(FIXED);
  process.env.MARBLE_STUB_DELAY = '30';
  delete process.env.MARBLE_STUB_FIX;

  const seen = [];
  await resolveIntent({
    source: SOURCE,
    request: { kind: 'instruct', instruction: 'x', targets: ['root'] },
    provider: stub,
    onEvent: (event) => seen.push(event),
  });
  delete process.env.MARBLE_STUB_DELAY;

  assert.ok(seen.some((e) => e.type === 'status' && e.phase === 'requesting'));
  assert.ok(seen.some((e) => e.type === 'delta' && e.channel === 'thinking' && e.text));
});

// ------------------------------------------------ the prompt, and what it is made of

test('the system prompt is the skill file, so the two cannot disagree', () => {
  const skill = fs.readFileSync(path.join(ROOT, 'skills/build-in-marble/SKILL.md'), 'utf8');
  // The rule the logs show being broken most often has to survive the trip.
  assert.match(skill, /fresh `data-marble-id`/);
  assert.match(SYSTEM, /fresh `data-marble-id`/);
  // And the frontmatter has to not.
  assert.ok(!SYSTEM.includes('name: build-in-marble'));
  // The carrier travels with it, or a model has no documented way to persist.
  assert.match(SYSTEM, /marble\.pageOnly/);
  assert.match(SYSTEM, /Reply with strict JSON/);
});

test('the skill teaches growing a live page rather than rewriting it in one shot', () => {
  const skill = fs.readFileSync(path.join(ROOT, 'skills/build-in-marble/SKILL.md'), 'utf8');
  assert.match(skill, /^## Growing the open page$/m);
  assert.match(skill, /insert a stub/i);
  assert.match(skill, /surrounding/i);
  assert.match(SYSTEM, /Growing the open page/, 'the in-page prompt must get the ritual too');
  const recipes = fs.readFileSync(path.join(ROOT, 'skills/build-in-marble/recipes.md'), 'utf8');
  assert.match(recipes, /^## A stub that grows in stages$/m);
});

test('growing is staged: whole, continuous, named, and no filler at the end', () => {
  const skill = fs.readFileSync(path.join(ROOT, 'skills/build-in-marble/SKILL.md'), 'utf8');
  const section = skill.slice(skill.indexOf('## Growing the open page'), skill.indexOf('## The op vocabulary'));
  // The four properties of a stage, and the bound on how many there are. A
  // build that shows its progress is the point; a fragment that only makes
  // sense once the next op lands is what this replaced.
  assert.match(section, /three to six stages/i);
  assert.match(section, /\*\*Whole\.\*\*/);
  assert.match(section, /\*\*Continuous\.\*\*/);
  assert.match(section, /\*\*Named\.\*\*/);
  assert.match(section, /### Filler/);
  assert.match(section, /never `remove` an element to\s+reinsert its finished form/i);
  assert.match(section, /Stage 2 of 4/);
  // The page never says how far along it is; the note does, and the host puts
  // the note on the zone's label.
  assert.match(section, /The page never narrates;\s+the note does\./);
  assert.match(SYSTEM, /three to six stages/i, 'the in-page prompt must get the stages too');
});

test('the carrier reference matches the carrier', () => {
  // The SPEC's hand-written table had drifted by nine members. This one cannot.
  assert.equal(fs.readFileSync(REFERENCE, 'utf8'), reference());
});

// ------------------------------------------------------------------- how long to wait

test('silence is what runs out, not time', async () => {
  const idle = 40;
  let fired = null;
  const clock = watchdog({ idle, max: 10_000, onIdle: () => (fired = 'idle') });

  // Kept alive by activity for well past the idle bound.
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, idle / 2));
    clock.tick();
  }
  assert.equal(fired, null, 'a stream that keeps talking is never given up on');

  await new Promise((resolve) => setTimeout(resolve, idle * 3));
  assert.equal(fired, 'idle', 'one that stops is');
  clock.stop();
});

test('the ceiling is the backstop for something that streams forever', async () => {
  let fired = null;
  const clock = watchdog({ idle: 10_000, max: 30, onCeiling: () => (fired = 'ceiling') });
  const until = Date.now() + 90;
  while (Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    clock.tick();
  }
  assert.equal(fired, 'ceiling');
  clock.stop();
});

test('a stopped clock fires nothing', async () => {
  let fired = false;
  const clock = watchdog({ idle: 20, max: 20, onIdle: () => (fired = true), onCeiling: () => (fired = true) });
  clock.stop();
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(fired, false);
});
