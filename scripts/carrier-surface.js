// The carrier surface, read off the carrier.
//
// `skills/build-in-marble/carrier.md` is what a model is told the contract is, and
// the SPEC table it replaces had already drifted from the code by nine members.
// So the member list is not written by hand: it is extracted from the object
// literal at the end of runtime/marble.js, and the descriptions are keyed by name.
// Adding something to the carrier without documenting it fails the test.
//
//   node scripts/carrier-surface.js          rewrite carrier.md
//   node scripts/carrier-surface.js --check   fail if it is out of date

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CARRIER = path.join(ROOT, 'runtime', 'marble.js');
export const REFERENCE = path.join(ROOT, 'skills', 'build-in-marble', 'carrier.md');

// Signature and one line, per member. The order here is the order they are read
// in, which is by what a document reaches for first rather than alphabetical.
const DOCS = {
  op: ['op(op, {immediate, look, sum, note, change})', 'Queue a code change. The only write path to the file, and what every affordance ends in. `look: true` says it only moves where someone is looking (a step, a tab, the open note): filed like any op here, so the page opens where its owner left it, while a host that lets someone else open the page keeps theirs in their own tab. Unlike pageOnly, which nobody files. `sum: true` says a number was added to rather than set, so two people adding to it at once both count. `note` says what the change is in a few words, for the list `changes()` gives; `change` is a name that makes several calls one change in it.'],
  flush: ['flush()', 'Send what is waiting now. Resolves once each batch is saved, refused, or waiting to retry, never later; check `status.pending` after it.'],
  status: ['status', 'The last `marble:status`, as an object: `state` (saving, saved, error), `sync` (saved, saving, retrying, offline, refused, signed-out, held, unsaved), `pending` edits, the host\'s last `sha` for the document, and `v`, the version of the document this page has applied (0 on a host that does not number them).'],
  outbox: ['outbox.held() / .send() / .discard()', 'Edits from an earlier visit over a week old, kept rather than sent on their own. List them, send them, or let them go.'],
  newId: ['newId()', 'Mint an id nothing in the document is using. Use this for every id an op introduces.'],
  id: ['id(el)', "The element's data-marble-id, or null if it has none."],
  byId: ['byId(id)', 'The element carrying that id, or null.'],
  address: ['address(els)', 'Give these elements ids now, queueing the assignments. Synchronous, so a drag can name its pieces before it moves them.'],
  ensureIds: ['ensureIds(els)', 'Give whole subtrees ids and wait until they are in the file. What you await before asking a model about something pointed at.'],
  apply: ['apply(op)', 'Mirror an op into the live DOM without filing it.'],
  invert: ['invert(op)', 'The op that undoes this one, captured against the page as it stands.'],
  record: ['record({redo, undo}, {coalesce})', 'Push one session-local undo step. For a gesture whose inverse only the document knows.'],
  versions: ['versions(el)', 'What this one element has been, newest first: `{ sha, t, by, now }`, where `by` lists who made it so (`person`, `agent:claude`, `outside` for a write nobody signed). Takes an element or an id, so a removed one can be asked about too. Rejects on a host that keeps only whole documents.'],
  versionAt: ['versionAt(el, sha)', 'The markup of that version, to show beside the present one.'],
  rewind: ['rewind(el, sha)', 'Make this element what it was, and nothing else on the page. Ordinary ops, filed and one undo step. A piece that has since moved elsewhere stays there; a removed element is put back.'],
  changes: ['changes({of, limit})', 'What has been changed in this document and by whom, newest first: `{ id, vs, t, by, what, note, ids, takenBack }`, where `by` is `person`, `agent:claude`, `page` for an edit this page\'s own script made, or `outside`, and `what` says it in words. `of` is an element, for what happened to it.'],
  takeBack: ['takeBack(change, {plan})', 'Take one change back, whoever made it and whenever. What was done since stays, and what somebody changed over it is left and listed in `kept`. Resolves to `{ changed, kept }`, or `{ refused, says, needs }` when later changes lean on it: `needs` are the versions to take back with it. Taking that back again does the change over. `plan: true` only says what it would come to, as `ops`, and changes nothing.'],
  unsaved: ['unsaved', 'What the person made on this page that is not in the file and will be gone when it is opened again: `[{ el, words }]`. Also a `marble:unsaved` event, and `status.sync` says "unsaved". It should always be empty; when it is not, a script changed the page without `op`.'],
  undo: ['undo()', 'Reverse the last recorded step.'],
  redo: ['redo()', 'Re-apply the last reversed step.'],
  canUndo: ['canUndo', 'Whether there is a step to reverse.'],
  canRedo: ['canRedo', 'Whether there is a step to re-apply.'],
  register: ['register(fn)', 'Run fn(root) over the document now and over every subtree inserted later. Returns a function that unregisters. This is how an affordance gets wired, since the carrier will not wire it for you.'],
  adopt: ['adopt(root)', 'Run the registered wirers over a subtree, and revive its scripts. For markup you inserted yourself.'],
  clone: ['clone(el)', 'A copy with transient nodes and page-only attributes stripped — the element as the file holds it.'],
  text: ['text(el)', "The element's text, ignoring transient children."],
  source: ['source.outer(el) / source.inner(el)', "The markup for a node as the file would hold it, rather than as the browser would serialize it."],
  transient: ['transient(el)', 'Mark a node as belonging to the page and not the file.'],
  pageOnly: ['pageOnly(...names)', 'Declare attributes that belong to the page, so writing them is never filed.'],
  stream: ['stream(url, {lastEventId})', 'Open a server-sent event stream on this host, like `new EventSource(url)` and with the same events, handlers, `readyState` and `close()`. Every stream of a tab shares one connection, falls back to an EventSource where that connection cannot open, and picks up after its last event when it reconnects. `stream.rest()` / `stream.wake()` close and reopen them all.'],
  patch: ['patch()', 'Refetch the file and reconcile the page against it by node id, keeping scroll, caret and transient state.'],
  app: ['app', "The document's name, as the host knows it."],
  client: ['client', 'This tab\'s id, as the host hears it in `client=` (read-only). How a page tells its own edits from someone else\'s, as in a fork\'s "Your edit".'],
  together: ['together', 'Working in one document with other people, on a host that keeps both sides of a clash (`together.available`). The carrier keeps the books and draws nothing: `marble-parts` draws it. Set `together.shows = true` only if the page draws two answers (`data-marble-both`) itself. `state` is `{ areas, drafts, own, who }`; `keepMine()`, `share()` and `drop()` are "only me"; `hold(els, {label})` and `letGo()` are "I am working on this"; `see(id)`, `take(id, {pieces})`, `leave(id)`, `everyone()` (the document as everybody has it), `offer()` and `withdraw()` are a version made for a held part; `waiting` lists what has a newer version that waits because somebody is in the middle of it, and `show()` lets it in; `name(text)` signs this browser\'s edits. Said as `marble:together`, `marble:waiting`, `marble:landing` and `marble:shifted`; `tell()` says the first two again, for something that starts listening late.'],
  docs: ['docs()', 'What .mrbl documents exist beside this one: name, title, addressable nodes, bytes, when. A document may not read a directory, so it asks.'],
  href: ['href(name)', 'Where that name resolves to from here. A route is the host\'s to know, so it is never spliced into the file.'],
};

// Top-level keys of `window.marble = { … }`, which is the only place the surface is
// declared. Depth tracking rather than a line regex, because members are nested
// objects, getters and arrow functions with bodies of their own.
export function surfaceOf(source) {
  const open = source.indexOf('window.marble = {');
  if (open < 0) throw new Error('runtime/marble.js no longer assigns window.marble to an object literal');

  const body = source.slice(source.indexOf('{', open) + 1);
  const names = [];
  let depth = 0;
  // A member's line is the one that *starts* at the top level. Testing the depth
  // at the newline instead would miss `get canUndo() {`, which opens a block.
  let opened = 0;
  let line = '';

  const take = () => {
    if (opened !== 0) return;
    const member = /^\s*(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*(?:[:(,]|$)/.exec(line);
    if (member) names.push(member[1]);
  };

  for (const char of body) {
    if (char === '\n') {
      take();
      line = '';
      opened = depth;
      continue;
    }
    line += char;
    if ('{(['.includes(char)) depth += 1;
    else if ('})]'.includes(char)) {
      if (depth === 0) {
        take(); // a one-line literal, or the last member before the close
        break;
      }
      depth -= 1;
    }
  }

  return [...new Set(names)];
}

export function render(names) {
  const undocumented = names.filter((name) => !DOCS[name]);
  if (undocumented.length) {
    throw new Error(
      `the carrier gained ${undocumented.join(', ')} — describe them in scripts/carrier-surface.js`,
    );
  }
  const stale = Object.keys(DOCS).filter((name) => !names.includes(name));
  if (stale.length) {
    throw new Error(`the carrier no longer has ${stale.join(', ')} — drop them from scripts/carrier-surface.js`);
  }

  const rows = Object.entries(DOCS)
    .filter(([name]) => names.includes(name))
    .map(([, [signature, gloss]]) => `| \`marble.${signature}\` | ${gloss} |`);

  return `<!-- Generated by scripts/carrier-surface.js from runtime/marble.js. Do not edit by hand. -->

# The carrier surface

This is the whole contract between a document and its host. A host is anything
that provides it; an app is anything that uses it. Nothing else crosses the
boundary, which is what makes two hosts render the same file identically.

\`window.marble\` is absent when there is no host. A document that reaches for it
without checking has decided it only runs in one place, so guard:
\`const id = window.marble?.id(el); if (!id) return;\` — the page still works, it
just stops remembering.

| | |
|---|---|
${rows.join('\n')}

Note what is not here. There is no way to write a file other than an op, no way
to ask what a gesture means, and nothing that draws. \`marble.register\` is what
keeps that honest: the carrier cannot know what an affordance is, so it hands
newly inserted subtrees to whatever the document registered, in registration
order, and the document decides the rest.

## What a host may add beside it

\`runtime/affords.js\` is not part of this surface. It is a reader for the
*default* vocabulary — the one \`lib/affordances.js\` templates — and a host may
serve it beside the carrier, where it stands on its own as \`marbleVocabulary\`:
\`affords(el)\` and \`styleWith(el, declarations)\`. It writes nothing and wires nothing: it
answers what the attributes in this file already say, so a host’s own chrome or
an agent can offer a drag without re-implementing the vocabulary or guessing at
it. A document that invented a vocabulary of its own gets null for every
question, which is the true answer. Check for it rather than assuming it:

    const can = globalThis.marbleVocabulary?.affords(el);
`;
}

export function reference() {
  return render(surfaceOf(fs.readFileSync(CARRIER, 'utf8')));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const wanted = reference();
  const check = process.argv.includes('--check');
  const current = readOrEmpty();

  if (check) {
    if (current === wanted) console.log('[marble] carrier.md is current');
    else {
      console.error('[marble] carrier.md is out of date — run node scripts/carrier-surface.js');
      process.exitCode = 1;
    }
  } else {
    fs.mkdirSync(path.dirname(REFERENCE), { recursive: true });
    fs.writeFileSync(REFERENCE, wanted, 'utf8');
    console.log(`[marble] wrote ${path.relative(ROOT, REFERENCE)}`);
  }
}

function readOrEmpty() {
  try {
    return fs.readFileSync(REFERENCE, 'utf8');
  } catch {
    return '';
  }
}
