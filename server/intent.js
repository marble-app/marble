// Turning a gesture into ops.
//
// The endpoint deliberately does not write the file. It reads the source the
// gesture referred to, asks a model what the gesture meant, checks the answer
// against the op schema and the ids that actually exist, and hands the result
// back to the page. Everything after that — preview, accept, reject — happens
// where the person is, and acceptance goes through the ordinary /ops path. A
// model gets no privileged route to disk.

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { parseFragment } from 'parse5';
import { sliceOf, outlineOf, containment, knownIds, styleIds } from './patcher.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'skills', 'build-in-marble');

// One element's source can be an entire SVG figure; past a few thousand
// characters the model is reading decoration rather than structure.
const SLICE_LIMIT = 12_000;
const TOTAL_LIMIT = 48_000;
const INNER_LIMIT = 2_000;
// What an element that does not fit is worth as a shape. Generous, because a
// shape is the only thing telling the model that the rest of the document
// exists at all — and cheap, because insides are what an outline drops.
const OUTLINE_LIMIT = 9_000;
// A stylesheet is the vocabulary an answer has to be written in, so it is worth
// more room than a subtree of markup and is the last thing to be shortened.
const RAW_LIMIT = 24_000;
// Chat fills an empty .reply with a whole message. That is additive in spirit
// (like an insert), so it gets a larger budget than a surgical rewrite.
const CHAT_INNER_LIMIT = 12_000;

const OP_SHAPES = {
  setText: ['id', 'text'],
  setInner: ['id', 'html'],
  setAttr: ['id', 'name', 'value'],
  insert: ['html', 'parentId'],
  move: ['id', 'parentId'],
  remove: ['id'],
};

const RAW_TEXT = new Set(['style', 'script']);

// Whether an op's payload is markup, which decides whether it may be parsed as
// markup at all. `insert` always is — parse5 treats a nested <script>'s contents
// as raw text, so a tag inside a string literal there stays a string. `setInner`
// depends on what it is replacing the insides of, and the honest answer when we
// were not shown the target is that we do not know: a <script> body full of
// `'<td data-marble-id="' + uid() + '">'` reads as markup to anything that looks at
// it that way, and minting ids into the middle of a program is worse than missing
// a few.
const payloadKind = (op, tags) => {
  if (op.type === 'insert') return 'markup';
  if (op.type !== 'setInner') return null;
  if (!tags.has(op.id)) return null;
  return RAW_TEXT.has(tags.get(op.id)) ? 'code' : 'markup';
};

// An element that does not fit is shown as a shape rather than as its first
// twelve thousand bytes — see `outlineOf`. Two consequences are worth naming
// here, because both used to be silent. A target that overruns no longer ends
// the loop, so pointing at a big thing and a small thing stops depending on
// which you pointed at first. And what got shortened is reported rather than
// inferred, so the caller can say so instead of the model quietly answering
// about a document it was shown a sixth of.
export function collectSlices(source, ids, { stub, recent, budget = TOTAL_LIMIT } = {}) {
  const shown = new Set(stub ?? []);
  const tails = new Set(recent ?? []);
  const slices = [];
  let left = budget;

  for (const id of ids) {
    const slice = sliceOf(source, id);
    const holds = [...shown].some((other) => other !== id && slice.html.includes(`data-marble-id="${other}"`));

    // A stylesheet has no structure to outline — its shape is one comment
    // saying how many characters of CSS were dropped, which is worse than
    // useless, because the vocabulary a restyling is supposed to be written in
    // is exactly what went missing. Raw text gets a longer leash and, past it,
    // a cut at the last rule that closed rather than mid-declaration.
    if (RAW_TEXT.has(slice.tag)) {
      let html = slice.html;
      if (html.length > RAW_LIMIT) {
        const cut = html.lastIndexOf('}', RAW_LIMIT) + 1 || RAW_LIMIT;
        html = `${html.slice(0, cut)}\n/* … ${slice.html.length - cut} more characters … */`;
      }
      if (html.length > left) continue;
      left -= html.length;
      slices.push({ ...slice, html, shape: false });
      continue;
    }

    if (slice.html.length <= SLICE_LIMIT && !holds) {
      if (slice.html.length > left) continue;
      left -= slice.html.length;
      slices.push({ ...slice, shape: false });
      continue;
    }

    const html = outlineOf(source, id, {
      budget: Math.min(OUTLINE_LIMIT, left),
      stub: shown,
      bias: tails.has(id) ? 'tail' : 'head',
    });
    if (html.length > left) continue;
    left -= html.length;
    slices.push({ ...slice, html, shape: true, of: slice.html.length });
  }
  return slices;
}

// What a person points at is usually nested — a message, the conversation it is
// in, and the shell that holds both. Sending all three as bytes sends the
// message three times and calls it context. So the smallest ones are sent
// whole, and anything that contains one of them is sent as a shape with that
// child stubbed out, which is how the model gets both the detail it is being
// asked about and the map it sits in.
export function planContext(source, targets, { kind } = {}) {
  const holders = containment(source, targets);
  const containers = new Set();
  for (const [, inside] of holders) for (const holder of inside) containers.add(holder);

  const focus = targets.filter((id) => !containers.has(id));
  const around = targets.filter((id) => containers.has(id));

  // A conversation is append-ordered, and its end is the part being talked
  // about. That is the whole of what went wrong before: a thread past the
  // budget was cut from the front, so the model kept the oldest exchanges and
  // lost the ones the person had just had with it — which reads, from the
  // outside, exactly like a model that does not remember what you just said.
  //
  // Which container is the conversation is answerable rather than declared: it
  // is the one nearest what was pointed at. The shell holding it is not a
  // conversation and keeps its head, where the sidebar and the composer are.
  const nested = around.filter((id) => holders.get(id)?.length);
  const inner = nested.length ? nested : around;

  return { focus, around, recent: kind === 'chat' ? inner : [] };
}

// What Marble is, and what building in it may not do, is not written here. It is
// `skills/build-in-marble/`, which an agent working in an editor reads as a skill
// and this file reads as a system prompt — so a rule cannot be true of one and
// not the other, which is how the prompt and the repo drifted apart before.
const frontmatterless = (md) => md.replace(/^---\n[\s\S]*?\n---\n/, '').trimEnd();

// Two audiences read the same file, and a little of it is only true for one. A
// model editing `.mrbl` files on disk should offer to start a host so the person
// can watch the page move; a model *inside* a served page is already in the thing
// it would be offering, and has no terminal to offer it from. That part is fenced
// off in the skill and dropped here rather than being written twice — the same
// trade the frontmatter above gets, and for the same reason.
const pageOnly = (md) =>
  md.replace(/^<!-- outside-the-page:begin -->[\s\S]*?^<!-- outside-the-page:end -->\n?/m, '');

const read = (file) => pageOnly(frontmatterless(fs.readFileSync(path.join(SKILL, file), 'utf8')));

// Only the role and the wire format belong to this endpoint. Everything between
// them is the shared document.
export const SYSTEM = `You are the intent layer of Marble. You are given the exact source of the elements a person pointed at, plus what they did, and you answer with operations against them — never with rewritten HTML for the whole document.

${read('SKILL.md')}

${read('language.md')}

${read('carrier.md')}

---

Reply with strict JSON and nothing else:

{"note":"one sentence, in plain language, describing what you decided to do and why","ops":[…]}`;

// A shape says so. A model told "the source of the elements, exactly as it
// appears in the file" and handed an outline will believe the elided parts are
// not there — which is how you get an answer that rebuilds something the
// document already has.
// Every `--name: value` a stylesheet defines, last definition winning, in the
// order they were first declared. Declarations only — a `var(--x)` in a rule is
// a use, and listing uses would describe the document's plumbing rather than
// its dials.
export function customProperties(slices) {
  const found = new Map();
  for (const slice of slices) {
    if (slice.tag !== 'style') continue;
    for (const [, name, value] of slice.html.matchAll(/(--[\w-]+)\s*:\s*([^;}]{1,120})[;}]/g)) {
      found.set(name, value.trim().replace(/\s+/g, ' '));
    }
  }
  return [...found].map(([name, value]) => ({ name, value }));
}

const listSlices = (slices) =>
  slices
    .map((s) => {
      const what = s.shape
        ? `--- <${s.tag}> id="${s.id}" — SHAPE ONLY: ${s.of} characters, insides elided to their structure. Every id below is real and addressable; anything marked elided is still in the file ---`
        : `--- <${s.tag}> id="${s.id}" ---`;
      return `${what}\n${s.html}`;
    })
    .join('\n\n');

function describeGesture({ kind, gesture, instruction, where, slices, context = [] }) {
  const listed = listSlices(slices);

  const preamble = {
    scale: () => {
      const x = Math.round((gesture?.x ?? 1) * 100);
      const y = Math.round((gesture?.y ?? 1) * 100);
      const axis =
        Math.abs(x - y) < 12
          ? `to ${x}% of its size in both directions`
          : `to ${x}% of its width and ${y}% of its height`;
      const direction = x < 95 || y < 95 ? 'smaller' : 'larger';
      return `The person selected the element(s) below and dragged a corner handle inward or outward, resizing the selection ${axis}.

This is a request to restyle, not to transform pixels. Do not add a CSS transform, and do not set explicit widths in pixels. Decide what "${direction}" ought to mean for this particular content — it might be type size, spacing, the number of columns, the presence of secondary lines, or the density of a layout — and express that decision as ops. Say which reading you chose in the note.`;
    },
    dtrt: () =>
      `The person selected the ${slices.length} element(s) below and pressed a button labelled "Do The Right Thing". They have given you the operands and left the verb to you.

Infer the single most useful relationship between these elements and make it real. If two independent controls plainly belong together, wire them: give one an event listener that acts on the other, and, where the change should outlive the page, have it call window.marble.op({...}) with the op that writes it into the file. Any <script> you insert will be executed when it lands.

Choose one thing and do it well. Say what you inferred in the note.`,
    instruct: () =>
      `The person selected the element(s) below and typed this instruction:

  "${instruction}"

Carry it out with ops.`,
    chat: () =>
      `The person is chatting in this Marble document — the HTML file is the live app.
They typed:

  "${instruction}"

Reply in the empty assistant .reply among the targets. Keep it short and useful.
Always put something there, including when the answer is a change made somewhere
else — say in one sentence what you changed. The person is looking at a chat: an
empty bubble under their question reads as a failure of the thing that worked.

What you are reading. There is no transcript kept anywhere outside this prompt:
the conversation *is* the <ol class="thread"> below, and its turns are the whole
of what was said before. Read it before answering — "do that again", "undo
that", "it didn't work" and "make it bigger" all refer to what is in it. When
the thread is shown as a shape, the most recent turns are the ones kept whole.

Things the person says are often about the app they are saying them in. "Make
the sidebar wider", "the button doesn't work", "put this at the top" are edits
to the shell around the conversation, not descriptions of a table to draw. The
shell's shape is below, with real ids; change it where it is.

This is Marble, not a normal chatbot:
- Prefer interactive HTML in the reply over long prose: checklists, tables, forms,
  chips, score pickers, <marble-alt> of competing UIs, editable fields.
- Mark controls with Marble affordances so the person can keep editing without you:
  data-marble-editable, data-marble-sortable, data-marble-removable, data-marble-selectable.
- Every new element needs a fresh data-marble-id.
- When a control should change something that survives reload, its script must call
  window.marble.op({...}) (and marble.flush when needed) — never only mutate the DOM,
  never only set temporary CSS variables, never fetch or call /intent.
- Shell layout lives on #chatshell (data-convo-w) and #chatcss. To change the chat
  chrome (width, spacing, theme), prefer setAttr / small <style> inserts that write
  into the file — not a one-off script that only updates page memory.
- The composer width is independent (--composer-w); do not stretch the message box
  just because the conversation column got wider.

How to write the reply (validation):
- Prefer insert ops into the empty .reply (parentId = its data-marble-id), each with
  its own data-marble-id — a <p>, then a list/table/control, etc.
- Avoid one huge setInner. Plain prose is fine when no UI is needed.
- Reuse .checks, .chip, .field, .val. If you invent a class, insert a small
  <style data-marble-id="…"> with only those rules.
- Prefer few ops.

Say in the note what you replied with, in one short sentence.`,
    promote: () =>
      `An instruction was run against the element(s) below and proved worth keeping:

  "${instruction}"

Turn it into durable code. Insert a real control — a button, a widget, a listener — whose behaviour is that instruction, so it no longer needs a model to run. The generated element must carry data-marble-instruction with the original prose, so it can be read back and regenerated later. Changes it makes that should persist go through window.marble.op({...}).`,
    factory: () => {
      if (!where?.shelf || !where?.bench) {
        throw new Error('a factory needs somewhere to put what it makes: send where.shelf and where.bench');
      }
      // Rewriting an existing factory has to keep its name, or the tools it
      // already made stop being recognisable as its own and the cascade that
      // remakes them finds nothing.
      const remaking = slices.some((s) => /data-marble-factory=/.test(s.html));

      return `The element(s) below are an example, and the person typed this description of a tool that should make more things like it:

  "${instruction}"

Do not carry that out once. Write the thing that carries it out on demand — a factory — so this is the last time a model is involved here.

${
  remaking
    ? `One of the elements below is a factory you wrote earlier, now being rewritten, together with the <script> that registers it.

Keep the control's data-marble-id and its data-marble-factory name exactly as they are. Whatever that factory has already made is found by that name, and renaming it orphans those tools. Update the control in place: setAttr for the new data-marble-instruction, setText if the label should read differently.

Replace the function by removing that old <script> and inserting a new one into "${where.bench}" calling sandbox.defineTool with the same name. Do not use setInner on it: a script that is already in the document has run, and rewriting its text does not run it again, so your new function would never be registered.`
    : `Emit exactly two things:

1. An insert op adding a control into the element with id "${where.shelf}": a <button> carrying
     - data-marble-instruction — the description above, verbatim;
     - data-marble-factory — a short name for the factory it triggers;
     - data-marble-from — the data-marble-id of the example element below, which is the input it will be run on;
     - data-marble-source — the data-marble-id you give the <script> in point 2, so the function behind this control can be found and replaced when the description is edited.
   Its visible label should be a short imperative.
2. An insert op adding a <script> into the element with id "${where.bench}" calling sandbox.defineTool('<that same factory name>', (input) => [ …ops… ]).`
}

The registered function takes an element as its argument and returns an array of ops in the vocabulary above. It must be deterministic: the same input gives the same ops, every time, forever. The one permitted exception is window.marble.newId(), which you must use for every id the returned ops introduce — never a random or time-based id of your own, and never a hardcoded one, which would collide on the second use.

It must not call fetch, must not request /intent, and must not consult a model when it runs. A control that asks a model every time it is pressed is the instruction you were asked to replace, wearing a button — the entire point is that pressing it is free and its result is exact.

Every element the returned ops introduce must carry two attributes recording where it came from: data-marble-made-by with the factory name, and data-marble-from with the data-marble-id of the element it was built from. That lineage is what lets this description be edited later and everything made from it remade.

Say in the note what the factory makes, in one sentence.`;
    },
  }[kind];

  if (!preamble) throw new Error(`unknown intent kind "${kind}"`);

  // "Reuse the custom properties" is advice nobody can follow while the
  // properties are spread over fourteen stylesheets. Listed, it is a lookup —
  // and the difference shows up as the answer to "make the sidebar wider"
  // being `--sidebar-w`, which is the knob, rather than a `width` on the
  // element, which fights the grid track the knob controls.
  const vocabulary = customProperties(context);
  const stylesheets = context.length
    ? `${
        vocabulary.length
          ? `

The custom properties this document is built out of. When a request names
something one of these controls, change the property — that is what it is for,
and an override that works around it will disagree with the next one:

${vocabulary.map(({ name, value }) => `  ${name}: ${value};`).join('\n')}`
          : ''
      }

The document's stylesheets, for reference. Reuse the custom properties and class
names they already define rather than introducing a parallel vocabulary. If you
give an element a class, define that class in the same reply — as an inserted
<style> element, not by rewriting one of these:

${listSlices(context)}`
    : '';

  return `${preamble()}

The source of the selected element(s), exactly as it appears in the file:

${listed}${stylesheets}`;
}

export function buildPrompt(request, slices, context = []) {
  return { system: SYSTEM, user: describeGesture({ ...request, slices, context }) };
}

// Determinism is the one claim a factory makes that cannot be checked by reading
// the schema, and it is the claim the whole rung rests on: a generator is worth
// more than an instruction only because running it costs nothing and decides
// nothing. Asking a model at click time would be indistinguishable from the
// thing it replaced, so it is refused here rather than noticed later.
const AT_A_DISTANCE = /\bfetch\s*\(|\/intent\b|\bXMLHttpRequest\b|\bEventSource\b|\bimport\s*\(/;

export function checkFactory(ops) {
  for (const op of ops) {
    if (typeof op.html !== 'string') continue;

    // Either the code arrived wrapped in a <script>, or it is a setInner whose
    // whole payload is a function body being written over an existing one.
    const bodies = [...op.html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
    if (op.type === 'setInner') bodies.push(op.html);

    for (const body of bodies) {
      const reaching = AT_A_DISTANCE.exec(body);
      if (reaching) {
        throw new Error(
          `a factory may not call ${reaching[0].trim()} — a tool that consults a model when it runs is an instruction, not a tool`,
        );
      }
    }
  }
}

// An id that nothing in the document is using. The same shape the carrier mints
// client-side, seeded from the file and from what this batch has already claimed,
// so a repaired id can collide with neither.
export function minter(taken) {
  return () => {
    let id;
    do id = Math.random().toString(36).slice(2, 10);
    while (taken.has(id));
    taken.add(id);
    return id;
  };
}

const isElement = (node) => Boolean(node.tagName);

// Where a `data-marble-id` goes: straight after the tag name, which is where the
// documents already put it, and which needs no opinion about the attributes that
// follow. Read off the bytes rather than off `node.tagName`, so the case the
// model wrote survives.
function afterTagName(html, startOffset) {
  let at = startOffset + 1;
  while (at < html.length && /[a-zA-Z0-9-]/.test(html[at])) at += 1;
  return at;
}

// Thirty per cent of the elements a model inserts arrive with no `data-marble-id`,
// which makes them furniture: unaddressable, so nothing can be selected, dragged,
// regenerated or pointed at again. The prompt has always asked for one. Asking
// harder is not a mechanism, so it is minted here instead.
//
// The payload is spliced rather than re-serialized, for the same reason
// `server/patcher.js` refuses to call `outerHTML`: parse5's serializer is a fresh
// rendering of the tree, not a printer for the bytes, and the model's formatting
// is part of what a human will read in the diff.
export function repairOps(ops, source, { slices = [] } = {}) {
  // Not an array at all is `validateOps`'s complaint to make, and it words it
  // better than a TypeError from here would.
  if (!Array.isArray(ops)) return { ops, repaired: 0 };

  const taken = knownIds(source);
  const tags = new Map(slices.map((s) => [s.id, s.tag]));
  const mint = minter(taken);
  const introduced = new Set();
  let repaired = 0;

  const next = ops.map((op) => {
    if (!op || typeof op.html !== 'string') return op;
    if (payloadKind(op, tags) !== 'markup') return op;

    const html = op.html;
    const fragment = parseFragment(html, { sourceCodeLocationInfo: true });
    const splices = [];

    (function walk(node, underSvg, underTransient) {
      for (const child of node.childNodes ?? []) {
        if (!isElement(child)) continue;
        const attrs = child.attrs ?? [];
        const has = (name) => attrs.some((a) => a.name === name);
        const transient = underTransient || has('data-marble-transient');
        const id = attrs.find((a) => a.name === 'data-marble-id')?.value;

        if (id) {
          // Two nodes answering to one name: `indexIds` is a Map, so the loser is
          // silently unreachable and every later op about it edits the winner.
          if (taken.has(id) && !introduced.has(id)) {
            throw new Error(
              `the document already has an element with id "${id}" — a new element needs a new id`,
            );
          }
          if (introduced.has(id)) {
            throw new Error(`two inserted elements both claim id "${id}"`);
          }
          introduced.add(id);
          taken.add(id);
        } else if (!underSvg && !transient) {
          // An <svg> is addressable as a whole and its insides are not, which is
          // the rule `marble.ensureIds` follows. An implied element — a <tbody> the
          // parser materialized — has no bytes to splice.
          const startTag = child.sourceCodeLocation?.startTag;
          if (startTag) {
            splices.push({ at: afterTagName(html, startTag.startOffset), id: mint() });
            repaired += 1;
          }
        }

        walk(child, underSvg || child.tagName === 'svg', transient);
      }
    })(fragment, false, false);

    if (!splices.length) return op;

    // Back to front, so an earlier offset is still the offset it was.
    let patched = html;
    for (const { at, id } of splices.sort((a, b) => b.at - a.at)) {
      patched = `${patched.slice(0, at)} data-marble-id="${id}"${patched.slice(at)}`;
    }
    return { ...op, html: patched };
  });

  return { ops: next, repaired };
}

// Beyond the schema there is idiom, and the two failures worth refusing are the
// ones that produce something that looks finished and is not: a control whose
// effect dies with the tab, and a control nothing can do anything with afterwards.
// Deliberately narrow. Every rule here is one the logs show a model actually
// breaking, and every one has a cheap way to comply that the message names.

// A write to the live DOM. Reads are not listed, because reading is how a
// document composes the value it is about to file.
const DOM_WRITES = [
  /\.setAttribute\s*\(/,
  /\.removeAttribute\s*\(/,
  /\.textContent\s*=(?!=)/,
  /\.innerHTML\s*=(?!=)/,
  /\.classList\s*\.\s*(?:add|remove|toggle|replace)\s*\(/,
  /\.style\s*\.\s*setProperty\s*\(/,
  /\.style\s*\.\s*[\w-]+\s*=(?!=)/,
  /\.dataset\s*\.\s*\w+\s*=(?!=)/,
];

// `window.marble` is not there when a document is opened with no host, and a
// document has to keep working then — so the spelling this guide asks for is the
// defensive one, `marble?.op(…)`. A pattern that matched only `marble.op(` read
// that as a missing call and refused the very idiom it recommends.
const carrier = (member) => String.raw`marble\s*\??\.\s*${member}\s*(?:\?\.)?\s*\(`;

// Saying so is the escape hatch: a change that is genuinely the page's rather
// than the file's is allowed, as long as the document declares it.
const DECLARED_PAGE_ONLY = new RegExp(`${carrier('pageOnly')}|${carrier('transient')}|data-marble-transient`);

// The other half of a change: something that puts it on the screen. `marble.op` does
// not — it writes the file and the host deliberately does not echo a page's own
// writes back to it — so a control that only files an op is invisible until a
// reload. Anything here counts as moving the page.
const MOVES_THE_PAGE = [
  new RegExp(carrier('apply')),
  new RegExp(carrier('patch')),
  /\.append(?:Child)?\s*\(/,
  /\.prepend\s*\(/,
  /\.insertBefore\s*\(/,
  /\.insertAdjacent(?:HTML|Element)\s*\(/,
  /\.replaceChildren\s*\(/,
  /\.replaceWith\s*\(/,
  /\.innerHTML\s*=(?!=)/,
  /\.outerHTML\s*=(?!=)/,
  /\.textContent\s*=(?!=)/,
  /\.remove\s*\(\s*\)/,
  /\.setAttribute\s*\(/,
  /\.removeAttribute\s*\(/,
  // Writes only. `classList.contains` and a read of `style.width` are questions, and
  // counting them as answers is how a control that only files ops slips through.
  /\.classList\s*\.\s*(?:add|remove|toggle|replace)\s*\(/,
  /\.style\s*\.[A-Za-z-]+\s*=(?!=)/,
  /\.style\s*\.\s*setProperty\s*\(/,
];

// Only structural ops. A `setText` filed from a `contenteditable` input handler is
// correct with no DOM write in sight — the typing already moved the page — but
// nothing types an element into existence or out of it, so an `insert`, `setInner`
// or `remove` that never reaches the DOM can only be a control that appears to do
// nothing.
//
// `setAttr` is deliberately not here, and it is the gap: a script that files one
// while writing some *other* attribute for its own pressed state looks identical to
// a correct one from the outside, and telling them apart means knowing that the id
// the op names is not the element being written to. That is dataflow, not a regex.
// The rule in SKILL.md covers what this cannot.
const FILES_STRUCTURE = /type\s*:\s*['"`](?:insert|setInner|remove)['"`]/;

const AFFORDED =
  /data-marble-(?:editable|sortable|removable|selectable|canvas|add|instruction|factory)\b/;

const INTERACTIVE = new Set(['button', 'input', 'select', 'textarea']);

export function checkIdiom(ops, { slices = [] } = {}) {
  const tags = new Map(slices.map((s) => [s.id, s.tag]));
  const warnings = [];

  for (const [index, op] of ops.entries()) {
    if (typeof op?.html !== 'string') continue;
    const where = `op ${index + 1}`;

    // Unclassifiable is not a verdict. Skipped rather than guessed at.
    const kind = payloadKind(op, tags);
    if (!kind) continue;

    const bodies =
      kind === 'code'
        ? [op.html]
        : [...op.html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);

    for (const body of bodies) {
      if (!body.trim()) continue;
      // A factory returns ops for its caller to file rather than filing them, so
      // the absence of a `marble.op` call is the point. checkFactory has it.
      if (/defineTool\s*\(/.test(body)) continue;

      if (new RegExp(carrier('op')).test(body)) {
        // Files a change but has no way of showing it. The file ends up correct and
        // the control looks broken, which is the harder of the two to spot.
        if (FILES_STRUCTURE.test(body) && !MOVES_THE_PAGE.some((p) => p.test(body))) {
          throw new Error(
            `${where}: this script files a structural op (insert, setInner or remove) but never puts the change on the page, so nothing happens until a reload — an op is the record, not the mechanism. Build the op once, pass it to window.marble.apply(op) to move the page, and to window.marble.op(op) to write it down`,
          );
        }
        continue;
      }

      if (DECLARED_PAGE_ONLY.test(body)) continue;

      const write = DOM_WRITES.find((pattern) => pattern.test(body));
      if (write) {
        throw new Error(
          `${where}: this script changes the page but never calls window.marble.op, so the change dies with the tab — file the change as an op, or mark what it touches data-marble-transient if it really is the page's and not the file's`,
        );
      }
    }

    if (kind !== 'markup') continue;

    const fragment = parseFragment(op.html);
    (function walk(node) {
      for (const child of node.childNodes ?? []) {
        if (!child.tagName) continue;
        if (child.tagName === 'script' || child.tagName === 'style') continue;
        const attrs = child.attrs ?? [];
        const names = attrs.map((a) => a.name).join(' ');

        if (INTERACTIVE.has(child.tagName) && !AFFORDED.test(names)) {
          throw new Error(
            `${where}: the <${child.tagName}> you are inserting carries no Marble affordance, so nothing can be done with it afterwards — give it data-marble-instruction saying what it does, or the affordance that lets it be edited or removed`,
          );
        }
        if (attrs.some((a) => /^on[a-z]+$/i.test(a.name))) {
          warnings.push(
            `${where}: <${child.tagName}> uses an inline ${attrs.find((a) => /^on[a-z]+$/i.test(a.name)).name} handler; a <script> the document can read is easier to edit by hand`,
          );
        }
        walk(child);
      }
    })(fragment);
  }

  return { warnings };
}

// A model's answer is untrusted input that is about to be spliced into a file
// you keep, so it is checked against the schema and against reality before the
// page ever sees it.
export function validateOps(ops, source, { slices = [], innerLimit = INNER_LIMIT } = {}) {
  if (!Array.isArray(ops)) throw new Error('the model did not return an array of ops');
  if (!ops.length) throw new Error('the model returned no ops');
  if (ops.length > 24) throw new Error(`${ops.length} ops is not a surgical edit`);

  const ids = knownIds(source);
  const tags = new Map(slices.map((s) => [s.id, s.tag]));
  // Ids the model is introducing itself, which become valid once inserted.
  for (const op of ops) {
    if (op?.type !== 'insert' || typeof op.html !== 'string') continue;
    for (const [, id] of op.html.matchAll(/data-marble-id="([^"]+)"/g)) ids.add(id);
  }

  return ops.map((op, index) => {
    const where = `op ${index + 1}`;
    if (!op || typeof op !== 'object') throw new Error(`${where} is not an object`);

    const shape = OP_SHAPES[op.type];
    if (!shape) throw new Error(`${where}: unknown type "${op.type}"`);

    for (const field of shape) {
      if (op[field] === undefined) throw new Error(`${where}: missing "${field}"`);
    }
    for (const field of ['id', 'parentId', 'beforeId']) {
      const value = op[field];
      if (value === undefined || value === null) continue;
      if (!ids.has(value)) throw new Error(`${where}: no element with id "${value}"`);
    }
    if (op.type === 'setText' && RAW_TEXT.has(tags.get(op.id))) {
      throw new Error(`${where}: setText would corrupt <${tags.get(op.id)}> — use setInner`);
    }
    // Replacing more than a screenful of source is not a surgical edit, and the
    // same result is available as an insert that reads as an addition.
    if (op.type === 'setInner' && op.html.length > innerLimit) {
      throw new Error(
        `${where}: setInner of ${op.html.length} characters is a rewrite, not an edit — insert a new element instead`,
      );
    }
    if (op.type === 'setAttr' && !/^[a-z][\w:-]*$/i.test(op.name)) {
      throw new Error(`${where}: "${op.name}" is not an attribute name`);
    }
    if (typeof op.html === 'string') {
      try {
        checkScripts(op.html);
        // setInner on a <script> is the one op whose payload is code without
        // being wrapped in a tag, so checkScripts would look straight past it.
        if (op.type === 'setInner' && tags.get(op.id) === 'script' && op.html.trim()) {
          new vm.Script(op.html);
        }
      } catch (err) {
        throw new Error(`${where}: ${err.message}`);
      }
    }

    // Keep only the fields the patcher reads, so nothing else rides along.
    const clean = { type: op.type };
    for (const field of [...shape, 'beforeId']) {
      if (op[field] !== undefined) clean[field] = op[field];
    }
    return clean;
  });
}

// Models bracket JSON with prose and fences no matter how firmly you ask them
// not to, so meet them halfway.
// Generated JavaScript that lands in a document you keep is the macro-virus
// problem with a shorter fuse, and the cheapest part of that problem to remove
// is the code that was never going to run. Compiling without executing catches
// it before the insert op is ever offered.
export function checkScripts(html) {
  for (const [, code] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (!code.trim()) continue;
    try {
      new vm.Script(code);
    } catch (err) {
      throw new Error(`the generated script does not parse: ${err.message}`);
    }
  }
}

export function extractJson(text) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object in the model reply');
  return JSON.parse(body.slice(start, end + 1));
}

// Being refused and being told why are different things, and until now only the
// person was told. A rejected answer is handed back to the model once, with the
// reason, because most of what the checks catch is a slip rather than a
// misunderstanding — and the model is the only party that can fix it.
export function correctionText({ error, ops }) {
  return `You already answered this, and the answer was refused before it reached the page.

Your answer:

${JSON.stringify({ ops }, null, 2)}

Why it was refused:

  ${error}

Answer again. Fix exactly that and change nothing else — the rest of your reading was accepted. Do not apologise or explain; reply with the same JSON shape as before.`;
}

export async function resolveIntent({ source, request, provider, onEvent, signal }) {
  const targets = (request.targets ?? []).filter(Boolean);
  if (!targets.length) throw new Error('an intent needs at least one target');

  // The pointed-at things first, then what holds them — so the containers are
  // outlined against a set of ids already sent whole, and the model reads the
  // detail before the map it belongs to.
  const { focus, around, recent } = planContext(source, targets, { kind: request.kind });
  const inFull = collectSlices(source, focus);
  if (!inFull.length) throw new Error('none of the targets are in the file yet');

  // Outermost last, and each shape stubbing everything already sent — so the
  // shell does not spend its allowance re-describing the conversation that was
  // laid out in full three paragraphs earlier.
  const shown = new Set(inFull.map((s) => s.id));
  const shapes = [];
  for (const id of [...around].sort((a, b) => sliceOf(source, a).html.length - sliceOf(source, b).html.length)) {
    const [slice] = collectSlices(source, [id], { stub: shown, recent });
    if (!slice) continue;
    shapes.push(slice);
    shown.add(id);
  }
  const slices = [...inFull, ...shapes];

  const context = collectSlices(
    source,
    styleIds(source).filter((id) => !targets.includes(id)),
  );

  const prompt = buildPrompt(request, slices, context);
  const known = [...slices, ...context];
  const innerLimit = request.kind === 'chat' ? CHAT_INNER_LIMIT : INNER_LIMIT;

  // Everything after the model and before the page. Repair first, because a
  // missing id is not a disagreement; then the schema, then the idiom.
  const check = (reply) => {
    const { ops: mended, repaired } = repairOps(reply.ops, source, { slices: known });
    const ops = validateOps(mended, source, { slices: known, innerLimit });
    const { warnings } = checkIdiom(ops, { slices: known });
    if (request.kind === 'factory') checkFactory(ops);
    return { ops, note: reply.note ?? '', repaired, warnings };
  };

  const first = await provider.complete({ ...prompt, onEvent, signal });
  try {
    return { ...check(first), prompt, provider: provider.name, attempts: 1, refused: null };
  } catch (refusal) {
    onEvent?.({ type: 'status', phase: 'correcting', error: refusal.message });

    const correction = { error: refusal.message, ops: first.ops };
    const second = await provider.complete({ ...prompt, correction, onEvent, signal });
    // A second failure is the run's failure. One re-ask, not a loop: past that
    // the model is not slipping, it has misread, and asking again in the same
    // words will keep producing the same answer.
    const result = check(second);
    return {
      ...result,
      prompt,
      provider: provider.name,
      attempts: 2,
      refused: refusal.message,
    };
  }
}
