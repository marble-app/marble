# How Marble works

This is the long version, for someone changing Marble or deciding whether to trust it:
how an edit reaches the file, what the format adds to HTML, and what the example apps in
this repository were built to find out. To use Marble you only need the
[README](../README.md) and the [quickstart](QUICKSTART.md).

![Two rows. Above: changing a generated interface means describing it in words, an agent rewriting the file, and a reload to find out what happened. Below: the interface and the file are one thing, so the gesture is the edit.](figures/leaving-the-app.svg)

## One drag, from your finger to the diff

Here is one drag, followed all the way from your finger to the diff:

![A single drag followed across six columns — the hand, the page, the carrier, the server, the file, and other open tabs. The element moves first, the carrier files a move op, the server guards it and splices it into the file by byte range, and every other tab reconciles from the file. The result is a git diff in which one element moved and every other byte is identical.](figures/one-drag.svg)

Two things in that picture are worth naming. **The element moves first** — the page
is not waiting for a round trip, so the drag feels like a drag. And the file is
edited *by byte range*, not rewritten, which is what makes the diff one element
instead of the whole document.

Three pieces do the work, and the middle one is the whole project.

**The app** (`paper.mrbl`) is valid HTML5, and it carries everything about
itself: content, styling, behaviour, and the affordances that let you change it. It
never names a server, a runtime, or a framework. That's what lets the same file run
under the local server today and a desktop app later.

**The carrier** (`runtime/marble.js`) is injected at serve time, and it is smaller
than you would expect. It can address nodes in the file, apply *semantic ops* —
`{type:'move', id, parentId, beforeId}` — and reconcile when the file changes
underneath. It draws nothing, wires nothing, and has no opinion about what a
gesture means. Two hosts providing that surface render the same document
identically, which is the property the whole format rests on.

Affordances therefore live in the document. `lib/affordances.js` is a template each
app copies rather than a library anything imports, because a host that shipped
drag-to-reorder would have decided, for every document it ever opened, what a drag
looks like and how it moves. The price is that the same code sits in
every app that took a copy.

**The patcher** (`server/patcher.js`) resolves each op to a byte range in the source
and splices it. It deliberately never calls `outerHTML`, because the serializer is a
fresh rendering of the parse tree, not a printer for your source: it renormalizes
quoting, rewrites character references, and materializes implied tags. Worse, a
whole-file rewrite gives you **no unit of change** — and the unit of change is what
undo, merge, sync, live reload, and readable diffs are all built from.

So the file is parsed with `parse5` and `sourceCodeLocationInfo`, chosen because it
implements the same HTML5 tree-construction algorithm the browser does, which makes
its tree isomorphic to the live DOM including parser fixups. Nodes carry stable
`data-marble-id` attributes **in the file**, so an op can address a node without
depending on structure.

An op costs the bytes it changes, not the size of the file (`server/engine.js`). The
file is parsed once into an index of every element's byte ranges; each op splices the
source and updates the index in place, and only the markup an op brings in is parsed,
in the context it lands in. Where that context is something the index cannot model
(a fragment that leans on the parser's error recovery, a document with implied or
unclosed elements), it falls back to a full parse, so the result is always the one a
re-parse per op would give. A host that keeps a document open can hold it with
`openDocument(source)` and pay no parse at all per batch; the stateless `applyOps`
and `guardOps` keep the index of the last few results, so reading back the file you
just wrote is a string comparison, not a parse.

```
direct manipulation  →  semantic op  →  byte-range splice  →  file
       (the app)          (the carrier)      (the host)
```

The reverse direction works too: edit `paper.mrbl` in your editor and the open
page reconciles by node id, keeping scroll, caret, and any transient state — no
reload, unless the change is one node identity can't account for.

## The intent layer

A hand has a narrow vocabulary. It can say *this element*, *here*, *this text*, and
not much else — so "make this denser" or "connect these two things" falls outside
what dragging can express. `lib/intent.js` closes that gap without giving up
direct manipulation — for the documents that choose to carry it. It is a template
apps copy into themselves, not something the carrier imposes: `test/fixtures/apps/sandbox.mrbl`
is where it is explored.

Drag a box around some elements, or shift-click them. Then either type an
instruction, drag a corner of the selection, or press **Do The Right Thing** and
let the selection be the question. The server reads the source of what you pointed
at, asks a model what you meant, and returns *ops* — never a rewritten file.

```
selection + gesture  →  POST /intent  →  ops  →  applied to the page as proposed
                                                    ↳ Keep    → POST /ops → the file
                                                    ↳ Discard → inverse ops
```

Nothing is written until you accept, and accepting takes the same route to disk that
your keyboard does. Rejection is free because each op's inverse is captured before
the change is shown.

An answer takes seconds and a selection does not last that long, so asking opens a
**run** — what was asked, of what, how long it has been going — and runs live in a
tray in the corner that belongs to no selection at all. Let go of the elements, scroll
off, ask something else: the question is still there to come back to, and what it is
working on keeps a `data-marble-pending` mark in the page so its subject outlives the box
that framed it. Two questions can be in the air at once. Only one proposal is ever on
the page, and the second waits in the tray until you ask for it rather than reverting
the one you were judging to make room for itself. A refusal stays as a card you can
read and ask again from, instead of a sentence in a chip that vanished with the
selection.

A change can then move between four levels of durability. A **gesture** is
promoted to an **instruction** because a drag underdetermines what it meant; an
instruction is promoted to a **capability** — real generated code in the file —
because it proved worth keeping. Generated tools carry `data-marble-instruction`, so
selecting one and pressing `prose` reads it back as the sentence that made it, which
you can edit and regenerate. Everything a model touches is tagged `data-marble-intent`,
pointing at a record in `.marble/<app>.intents.jsonl`.

The fourth level is a **generator**: rather than promote one instruction, `Make a tool`
pays a model once for a *factory* — a control plus a deterministic function — and every
tool it makes afterwards is free and involves no model at all. What a factory makes
records `data-marble-made-by` and `data-marble-from`, so editing the factory's sentence
replays it over everything it already made and stages the lot for one review.

The provider is a module (`server/providers/`), so the choice stays reversible: the
Claude CLI is used when it's on `PATH` and needs no key, the Messages API is preferred
when `ANTHROPIC_API_KEY` is set because it validates ops as tool calls.

## The format

A `.mrbl` file is an ordinary HTML file, and everything it needs is inside it:

![The layers of a .mrbl file as an exploded stack — one stylesheet that is the whole look, named content where every element carries a data-marble-id, marble-alt holding the versions that lost, the document's own behaviour scripts, and affordances copied from lib/affordances.js. Off to one side, the carrier: a script tag injected at serve time and never written into the file.](figures/anatomy.svg)

The one thing in that drawing that is *not* in the file is the carrier — a single
`<script>` the host injects when it serves the document. Open the same file with no
host at all and it still renders and still reads; it just has nothing to edit with.
That is the property everything else rests on.

`.mrbl` is HTML plus six things HTML lacks once a page is editable in place.

| Addition | Why HTML lacks it | Surface |
|---|---|---|
| Identity | Pages were immutable in transit | `data-marble-id` |
| Transience | Content and interface were always separate files | `data-marble-transient` |
| Affordances | Direct manipulation was always a scripting concern | `data-marble-editable`, `data-marble-sortable`, `data-marble-canvas`, `data-marble-removable`, `data-marble-add`, `data-marble-selectable` |
| Provenance | Nothing used to write to a page but its author | `data-marble-intent`, `data-marble-instruction` |
| Alternatives | HTML represents exactly one state | `<marble-alt>`, `data-marble-alt`, `data-marble-active` |
| Capabilities | Trust was origin-based, not file-based | `<meta name="marble:capabilities">` |

Sortable containers take a group name — `data-marble-sortable="beats"` — and items move
freely between containers sharing it. That makes sortables nest (beats inside sections)
and makes cross-list drags work without the outer list stealing the drop.

A sortable answers *in what order*, which is all a list needs. `data-marble-canvas`
answers *where*, which a list has no way to say: its children are dragged freely and
the position is an inline `style` on the child itself, so the arrangement is one
attribute per piece in the file rather than a coordinate table kept beside it. The
attribute's value says whether the canvas currently accepts drags, which makes
withdrawing the affordance an ordinary `setAttr` too.

`<marble-alt>` holds candidate versions of the same node and shows one of them:

```html
<marble-alt data-marble-id="title" data-marble-active="v2">
  <h1 data-marble-alt="v1" data-marble-editable>Marble: Self-Modifying Documents</h1>
  <h1 data-marble-alt="v2" data-marble-editable>Marble: Self-Modifying User Interfaces</h1>
</marble-alt>
```

Which one is showing is that one attribute, so switching is a single `setAttr` and
costs the file no bytes — the alternative was already in it. Which one *displays* is
the app's own stylesheet, pairing each name against `data-marble-active`, so a document
opened with no host shows the version it was left on rather than all of them stacked.
The control for switching is the app's too: `lib/affordances.js` offers a segmented
pill, and another document can replace it with a line of small caps that suits the
rest of the page. Both write the same attribute, so an editor or a model changing it
moves the page the same way a click does.

All of it is expressible in attributes the HTML parser already handles, so a `.mrbl`
file hand-edits like any other HTML, and a copy named `.html` opens in any browser.

### Working together

Every edit names one element, so two people's edits seldom meet, and where they do the
host knows what they are about. [Working together](COLLABORATION.md) follows a change from
one screen to another and shows what is merged, what is asked and what is drawn.

### Parts

An element can also say what it is: its kind, its values and their types, what must
stay true, and what can be done to it. The [README](../README.md#how-marble-solves-it)
shows one, and [LANGUAGE.md](LANGUAGE.md) is the specification. Pages written for 0.3
([its language](LANGUAGE-1.md)) still run.

## Layout

```
templates/                 the starters `marble new` writes from
docs/tour.mrbl             the language, with working parts to try
lib/records/               the language: reading, checking and running parts
lib/affordances.js         the default affordances — a template apps copy, never served
lib/intent.js              selection, gestures, review — also a template, also copied
runtime/marble.js            the carrier: addressing, ops, reconciliation. Draws nothing
skills/build-in-marble/      how to build in Marble — the system prompt and the agent skill
server/patcher.js          source-mapped splicing (the core)
server/engine.js           the patcher's index, kept warm between ops and batches
server/sync.js             what a late batch comes to, on what landed before it
server/both.js             keeping two answers on the element they are about
server/merge-text.js       two people's typing in one line
server/drafts.js           versions of your own, and parts somebody holds
server/intent.js           source slices, prompts, repair, validation, one re-ask
server/providers/          swappable models behind one interface
server/index.js            the host: serve, list, inject, apply, watch
scripts/audit-intents.js   replays every logged answer through the checks
test/                      unit tests for the patcher and validator, e2e in a browser
```

## Teaching a model to build in Marble

The rules a `.mrbl` document has to hold to are written once, in
[skills/build-in-marble/SKILL.md](../skills/build-in-marble/SKILL.md). The intent layer
loads it as its system prompt and a coding agent in an editor loads it as a skill,
so there is no second copy to drift — which is what had happened to the carrier
table the spec used to carry, nine members out of date. `carrier.md` beside it is
generated from `runtime/marble.js` for that reason, and a test fails if it is stale.

Asking is not a mechanism, though. A third of the elements a model inserted arrived
with no `data-marble-id` despite the prompt always having demanded one, which made
them furniture — unaddressable, so nothing could select, drag or regenerate them. So
the server mints the missing ones by splicing the attribute into the answer, and
refuses the two things it cannot mend for you: a script that changes the page but
never files an op, and a control carrying no affordance. A refusal is handed back to
the model once, with the reason, before it becomes the run's failure.

```bash
node scripts/audit-intents.js     # what the checks catch, across every answer ever given
```

## Tests

```bash
npm test                          # patcher unit tests + browser e2e
node --test test/e2e.test.js      # just the browser tests
```

The e2e tests are the MVP success criterion, automated: launch Chromium, drag a
section, and assert the file on disk reordered without changing size — then add,
edit, drag between nested lists, and delete, asserting against the file each time.

One of them guards the boundary rather than the plumbing: it asserts the carrier
contributes no stylesheet and no DOM, which is where a regression on "any two hosts render the same file identically"
would surface first.
