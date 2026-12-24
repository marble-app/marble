# Marble — Spec

A file format and runtime for apps that are their own source.

---

## 1. Thesis

HTML is a transmission format. It sends a *copy* of a document to a reader, and the
running page has no path back to the bytes it came from. Every web page is a fork
that dies with the tab.

A `.mrbl` file closes that loop. The thing on screen is not a rendering of the file
— it *is* the file. Mutating the interface mutates the app. There is no
separate state layer, no build step, and no boundary between authoring and viewing.

The artifact is a single file you can open, reshape with your hands, hand to someone
else, and open again to find their changes.

## 2. Problem

Three observations that point at the same gap.

**People are building real software as single HTML files.** With coding agents this
is now the default for personal tools — one file, no dependencies, no install. But
the only way to change one is to describe the change in prose to a chat window and
wait for the file to come back. A researcher keeps a directory of HTML tools and
asks an agent to find the right file, then asks the agent to change what's inside
it. The interface is right there and he still has to leave it.

**Interfaces have no memory.** Build a tool that lets you drag things into an
arrangement, and the arrangement dies on close unless you separately implement
persistence. Every feature has to opt into surviving, and the ones you forget look
like they work until they don't.

**Direct manipulation and language are both incomplete alone.** "Move this section
up" is a paragraph of prose and a round trip when it should be a drag. "Restructure
this into three columns and rewrite the headers" is miserable by hand. Neither
channel is the answer; nobody has built a substrate where both write to the same
thing.

## 3. Principles

Five that carry the design, and two that fall out of the first. Violating any one
collapses a chunk of the value.

1. **Modifying the UI is modifying the code.** Not an app with an edit feature that
   happens to write a file — the gesture *is* the source edit. Dragging a section
   and typing that same move into a text editor are two spellings of one operation.
   Everything below is downstream of taking that literally.
2. **One file, one app.** Everything about the app is in the file: content,
   structure, style, behavior, and the interactions that change it — including how
   each interaction maps to a code change. The file never names its host.
3. **The host is a carrier, not a framework.** It provides reading and
   code-changing, and nothing else: no UI, no interaction, no opinion about what a
   gesture means. *Any two hosts must render the same file identically.* That is the
   test, and passing it is what makes web, desktop, and future hosts interchangeable.
4. **The file stays human-readable and hand-modifiable as code.** A text editor is a
   first-class input path, not a debugging escape hatch. "An agent can edit it," "a
   person can hand-edit it," and "git diffs are legible" are the same requirement.
5. **It's HTML.** No new syntax, no compilation step. Opened without marble, a `.mrbl`
   file is a working document you can read and interact with; opened with marble, it
   becomes editable. That degradation is not a fallback bolted on — it is what
   compatibility with HTML means once you follow it through.

Two more are worth stating because they are easy to violate by accident, but they
are consequences of (1) rather than independent commitments:

6. **Edits are minimal ops, never whole-file rewrites.** A code change needs a
   representation, and the op is the unit of undo, merge, sync, review, and legible
   diffs. Nothing else works without it.
7. **Persistence is not a feature.** A change to the code is saved by definition.
   There is nothing for an interaction to opt into.

Principle 5 is also forced by principle 1. A gesture can only *be* a code change if
every element on screen maps to bytes in the source, which holds exactly when
rendering is the identity function. Introduce a real compile step and some gestures
stop having any source-side meaning: drag the fifth row of a list expanded from a
template and there is no byte range to splice, because those rows are not in the
file — one template is. "No build step" is therefore load-bearing rather than a
preference, and source maps would not rescue it, since the edit is inexpressible
rather than merely hard to locate.

### Why 2 and 3 are separate

They look like one claim from two sides, and they are not: a file can contain
everything about its app while a host still injects opinionated defaults on top of
it. Then two hosts disagree about what the file looks like, and the file stopped
being the app. (2) is a completeness requirement on the file; (3) is a minimality
requirement on the host, and each is violable without the other.

The consequence that bites is that "drag-to-reorder" is not generic. An app may want
the same reorder with different chrome, a different animation, or no visible handle
at all — so a host that ships one has taken a design position on every document it
will ever open. The affordances therefore live in the app, and what the host offers
is the ability to address the file and change it.

The cost, taken deliberately: nobody can assume they know how to edit an unfamiliar
`.mrbl` file any more, because each document decides what its own controls look like
and `lib/affordances.js` is a convention rather than a guarantee. Browsers make the
same trade for custom form controls. It is worth it only if the default is good
enough that most documents start from it.

### The carrier surface

This is the core of the contract (`skills/build-in-marble/carrier.md` lists every
member). A host is anything that provides it; an app is anything
that uses it. Nothing else crosses the boundary.

| | |
|---|---|
| `marble.op(op, {immediate, note, change})` | queue a code change, and say what it is |
| `marble.flush()` | force the queue out now |
| `marble.record({redo, undo}, {coalesce})` | push one session-local undo step |
| `marble.undo()` / `marble.redo()` | reverse or re-apply a recorded step |
| `marble.canUndo` / `marble.canRedo` | whether the rings have an entry |
| `marble.id(el)` / `marble.byId(id)` | address a node |
| `marble.ensureIds(els)` | make a subtree addressable before writing to it |
| `marble.apply(op)` / `marble.invert(op)` | mirror an op into the DOM, and its inverse |
| `marble.source.outer(id)` / `.inner(id)` | read the file's own bytes for a node |
| `marble.transient(el)` | mark a node as belonging to the page, not the file |
| `marble.register(fn)` | run `fn(root)` whenever a subtree is inserted |
| `marble.versions(el)` / `marble.versionAt(el, sha)` | what one element has been, and who made it so |
| `marble.rewind(el, sha)` | make one element that again, as an ordinary edit |
| `marble.changes({of})` | what has been changed here and by whom: people, agents, the page's own script |
| `marble.takeBack(change)` | take one of them back, whoever made it, and keep what came after |
| `marble.unsaved` | what the person can see that the file does not hold |

`marble.register` is what keeps (3) honest: the carrier cannot know what an affordance
is, so it does not wire anything. It hands newly inserted subtrees to whatever the
app registered, in registration order.

This applies to authoring tools as much as to affordances. The intent layer in §7 —
selection, gestures, review — was briefly served by the host, and that was a
mistake: what is worth pointing at is a claim about a particular document, not
about documents in general. It is a template in `lib/`, copied into the apps that
want it, and `test/fixtures/apps/sandbox.mrbl` is where it is worked out. A host that shipped it
would be answering for every document it ever opened.

## 4. What a `.mrbl` file is

HTML plus six things HTML structurally lacks once a page is editable in place.

| Addition | Why HTML lacks it | Surface | Status |
|---|---|---|---|
| Identity | Pages were immutable in transit | `data-marble-id` | built |
| Transience | Content and interface were always separate files | `data-marble-transient` | built |
| Affordances | Direct manipulation was always a scripting concern | `data-marble-editable`, `data-marble-sortable`, `data-marble-canvas`, `data-marble-removable`, `data-marble-add`, `data-marble-resizable` | built |
| Meaning | A page was read, never asked what its parts are | `data-marble-part`, `data-marble-field`, `data-marble-do`, `data-marble-hold`, `data-marble-select` | built |
| Alternatives | HTML represents exactly one state | `<marble-alt>`, `data-marble-alt`, `data-marble-active` | built |
| Capabilities | Trust was origin-based, not file-based | `<meta name="marble:capabilities">` | declared, not enforced |

```html
<!doctype html>
<html data-marble="1">
<head>
  <meta name="marble:capabilities" content="storage; net=none">
  <style>/* the app's own styles */</style>
</head>
<body>
  <main data-marble-sortable>
    <section data-marble-id="k3f9" data-marble-editable>Motivation</section>
    <section data-marble-id="p2ax" data-marble-editable>Design Space</section>
  </main>
  <div data-marble-transient id="drag-ghost"></div>
  <script type="module">/* the app's own behavior */</script>
</body>
</html>
```

Note what is absent: any reference to a runtime, server, or framework.

Meaning is a language of its own, small enough to be written on each element.
[docs/LANGUAGE.md](docs/LANGUAGE.md) specifies it: what a part declares, how its
values are kept, and how selecting, fitting, copying, versions and merging follow
from the declaration.

### Reserved surface

- `data-marble` — format marker and version, on `<html>`
- `data-marble-id` — stable node identity, written lazily on first mutation
- `data-marble-transient` — subtree excluded from persistence and from addressing
- `data-marble-*` affordances — declarative direct-manipulation behaviors
- `<marble-*>` custom elements
- `<meta name="marble:*">` — app metadata and capability declarations
- `window.marble` — the carrier surface, absent when no host is present

### Alternatives

HTML says what a thing *is*. It has no way to say what a thing might have been,
so the two phrasings of a heading you were choosing between live in your head, in
a comment, or in a file you never open again. `<marble-alt>` holds them as siblings
and shows one:

```html
<marble-alt data-marble-id="title" data-marble-active="v2">
  <h1 data-marble-alt="v1" data-marble-editable>Marble: Self-Modifying Documents</h1>
  <h1 data-marble-alt="v2" data-marble-editable>Marble: Self-Modifying User Interfaces</h1>
</marble-alt>
```

The choice is an attribute, so switching is one `setAttr` and costs the file no
bytes — the alternative was already there, unshown. Nothing is generated and
nothing is thrown away: the versions you rejected are ordinary editable nodes,
which is what makes coming back to one cheap enough to be worth doing.

Three things fall out of the choice living in the document rather than beside it.
Switching survives the tab, because there was never any state to lose. The control
is not the only writer — an editor or a model changing `data-marble-active` moves the
page, since every writer sets the attribute and the render reads it, and there is no
second path. And the choice renders with no host at all, because showing one version
is display rather than editing, so the rules that do it are the app's own:

```css
marble-alt > [data-marble-alt] { display: none; }
marble-alt[data-marble-active="v2"] > [data-marble-alt="v2"] { display: block; }
```

CSS cannot compare a child's `data-marble-alt` against its parent's
`data-marble-active`, so the pairing is written out once per version name — which is
the price of keeping the choice in one attribute, and cheap next to making a switch
two ops instead of one.

The same element holds a disagreement. When two writers change one passage at
once and their changes cannot be merged (both rewrote the same words, or one
replaced or removed what the other was editing), the host keeps both instead of
picking one. It wraps the passage in a `<marble-alt>` with a fresh id. The version
already in the document keeps its own id and every id inside it, so whatever
pointed at it still does. The incoming version gets fresh ids. Each version says who
wrote it:

```html
<marble-alt data-marble-id="k3x9q1zt" data-marble-active="person:tab-7">
  <p data-marble-id="intro" data-marble-alt="person:tab-7" data-marble-by="person" data-marble-client="tab-7">…</p>
  <p data-marble-id="w8d2mm0c" data-marble-alt="agent:agent:c41" data-marble-by="agent" data-marble-client="agent:c41">…</p>
</marble-alt>
```

A removal that met an edit inside the removed part comes out the same way. The
edited content stays as the active version, and an empty element of the same tag
carrying `data-marble-removed` stands for the removal. Nothing inside an existing
`<marble-alt>` is forked again; edits there are last-write-wins.
`server/sync.js` has the rules.

## 5. Architecture

```
              serve + inject the carrier
  app.mrbl  ───────────────────────────────▶  host
     ▲                                          │
     │                                          ▼
     │                                     window.marble
     │                                          ▲
     │                                          │  marble.op(...)
     │                          the app's own affordances, in the file
     │                                          ▲
     │         byte-range splice                │  gesture
     └────────────────────────────────────  DOM = the app

  external edit → structural diff → patch the live DOM
```

Two things cross the boundary and nothing else: the carrier goes in, ops come out.
The host never learns what a drag is, and the file never learns where the ops go.

### The patcher

The naive move is `fs.write(document.documentElement.outerHTML)`. It works, and it's
a trap: the serializer is a fresh rendering of the parse tree, not a printer for the
source. Attribute quoting normalizes, `<br/>` becomes `<br>`, character references
get rewritten, implied tags materialize. The file gets quietly reformatted on first
save and re-churned on every agent edit.

The deeper problem is that whole-file serialization gives you **no unit of change**,
and the unit of change is what undo, merge, sync, live reload, and readable diffs
are all built from.

So:

1. Parse the file with a spec-compliant parser reporting source locations — `parse5`
   with `sourceCodeLocationInfo`, chosen specifically because it implements the same
   HTML5 tree-construction algorithm the browser does, so its tree is isomorphic to
   the live DOM including parser fixups.
2. Resolve each op to a byte range via `data-marble-id`.
3. Splice. Untouched regions stay byte-identical.

Ops are *semantic*, not byte offsets — `{type:'move', id, parentId, beforeId}`. That
keeps the browser runtime dependency-free, puts the parser in Node where it belongs,
and makes the op the readable, mergeable, reviewable primitive everything else needs.

Element index paths are used in exactly one place: initial id assignment, when the
page and the file are known to agree. Everything afterwards is id-addressed, because
paths break under concurrent editing.

### Reverse direction

Watch the file, re-parse, structurally diff against the last known tree keyed on
`data-marble-id`, and apply minimal DOM patches instead of reloading. Currently a
scroll-preserving reload; the structural patch is the next step. This is what makes
agent editing feel live rather than destructive.

## 6. MVP (v0) — built

Scope: one app, one local server, no editor chrome. The app is served *as
the page*; editor affordances render as transient nodes inside it.

- [x] Local host serving one `.mrbl` file with the carrier injected
- [x] Source-mapped patcher: `assignId`, `setText`, `setInner`, `setAttr`, `move`, `remove`, `insert`
- [x] Ops posted to `POST /ops`; server splices the file on disk
- [x] `data-marble-id` assignment, written into the file
- [x] `data-marble-transient` exclusion from persistence and addressing
- [x] `data-marble-editable` (plaintext-only contenteditable) and `data-marble-sortable` (drag-reorder)
- [x] Grouped sortables, so lists nest and items cross between containers
- [x] `data-marble-removable` and template-based `data-marble-add`; inserted subtrees carry
      their own ids, since a node not yet in the app can't be addressed by path
- [x] Op log at `.marble/<doc>.ops.jsonl`
- [x] External-edit detection → scroll-preserving reload
- [x] Beacon flush on tab close, so a debounced edit isn't lost
- [x] Unit tests for the patcher, e2e test driving a real browser

Explicitly out of v0: accounts, multiple apps, iframe isolation, per-app
storage, sharing, collaboration, capability enforcement, the desktop app, the agent.

**Success criterion.** Open `paper.mrbl`, drag a section, hard refresh — the order
persisted. `git diff` shows a single element moved, everything else byte-identical.
Covered by `test/e2e.test.js`.

### The worked example

The first real app was a port of a tool that used the competing
architecture — a JSON state blob in a sentinel-delimited `<script>` block, written
back through the File System Access API, mirrored to `localStorage`, with a
`render()` rebuilding the DOM from the model on every change.

The port deletes the state block, the file handle, the IndexedDB handle cache, the
save button, the export path, the undo snapshots, and every render function, and
replaces them with markup. The two architectures cannot coexist: a `render()` that
rebuilds innerHTML destroys the nodes marble addresses. Either the model is the truth
or the app is.

One view did not survive the port. The original's elicitation × GenUI-property
matrix is a sparse cross-product with a note per cell, which has no natural
representation as app structure — it wants a derived view over two lists, and
derived views belong in the transient layer with nothing to persist. It's a useful
marker for where principle 1 stops being the obvious answer: manipulating a derived
cell is not a code change, because there is no code the change belongs to.

### Known gaps in v0

- Direct editing is plaintext-only, so that `textContent` is the whole truth and
  browsers can't inject `<div>`/`<br>` soup. `setInner` exists for everything richer
  and is what the intent layer in §7 writes through.
- Form controls keep `value`/`checked` as properties, not attributes. A reflection
  pass is needed before any app uses inputs.
- Concurrent writers (two tabs) will clobber. Guard by comparing against the last
  known file state before applying.
- An app that generates DOM must mark it `data-marble-transient`, or structural paths
  stop agreeing with the file. The patcher says so when it happens, but nothing
  prevents it.
- Capabilities are declared but not enforced.
- Affordances are duplicated across apps, because principle 3 forbids the host from
  supplying them. `lib/affordances.js` is a template each app copies, so a fix to
  reorder logic is one edit per app that took a copy. Accepted for now: it is not
  yet clear which parts of an affordance genuinely differ per app and which never
  do, and that is what you would need to know to deduplicate well. 

Undo is a bounded ring of inverses on the carrier (`marble.record` / `marble.undo` /
`marble.redo`), deliberately kept out of the file so history doesn't bloat the app.
A new `record` clears the redo ring; an external file patch clears both. Keyboard
bindings live in the affordances template, not the carrier.

## 7. The intent layer

v0 gives a hand a way to write to the file. That hand has a narrow vocabulary: it can
say *this element*, *here*, *this text*, and little else. Everything a person actually
wants — make this denser, connect these two things, give me a control for this — is
outside what dragging can express. The intent layer is the part of Marble that closes
that gap without giving up direct manipulation.

It is not part of the carrier. It lives in `lib/intent.js` as a template and is
copied into the documents that want it, the same way affordances are, because every
question it answers is local: the sandbox says its blocks, notes, widgets and
anything a model generated are worth pointing at, and a different app would draw
that line somewhere else. What the carrier contributes is the ability to write the
answer down. `test/fixtures/apps/sandbox.mrbl` carries the whole layer and is where the gestures
below are worked out.

### Four levels of durability

| | Expressiveness | Cost | Determinism |
|---|---|---|---|
| **Gesture** | narrow — location, extent, magnitude | free | exact |
| **Instruction** | unbounded | seconds | re-decided each run |
| **Capability** | whatever was generated | free | exact |
| **Generator** | emits capabilities | free | exact |

**Promotion** moves a change up: a gesture becomes an instruction because the gesture
underdetermines what was meant, and an instruction becomes a capability because it
proved worth keeping. **Demotion** works because a generated tool carries the prose
that produced it in `data-marble-instruction`, so editing the sentence regenerates the
code.

### The act of promoting is promotable

A tool that calls a model every time it is pressed is not a capability at all. It is an
instruction wearing a button: still priced in seconds, still re-decided on each run. The
row above is only earned by code that runs offline, which is why the fourth row is
possible at all — building an adder from an example is *mechanical*. Clone the node into
a `<template>`, blank its text, put a `data-marble-add` button beside its container. Nothing
in that needs judgement a second time.

So the expensive nondeterministic step can happen once, at construction time, and
produce a **factory**: a control plus a registered function from an example element to
ops. Pressing it makes a real tool with no model involved. `test/fixtures/apps/sandbox.mrbl` keeps the
registry — `sandbox.defineTool`, `runTool`, `hasTool` — deliberately outside
`window.marble`, since which tools one document has been taught is not a fact about
documents in general.

Everything a factory makes carries `data-marble-made-by` and `data-marble-from`: which
factory, and from what. That lineage is in the file, so editing the factory's sentence
can **cascade** — the rewritten factory is replayed over each offspring's recorded input,
and every replacement is staged as one proposal for the same in-place review as any other
answer. Regeneration can produce different code than before, which is exactly why it is
reviewed rather than applied. The replay is worked out when the proposal goes onto the
page rather than when the answer arrives, because an answer can wait in the tray (below)
while other work lands: the family a rewrite has to cover is the one the page has at the
moment it is judged.

Two constraints keep this from becoming §7's macro-virus concern squared:

- **A cap of two generations,** measured by walking the `data-marble-made-by` chain in the
  file rather than by a counter someone has to maintain. Past the first generation the
  step is confirmed explicitly, and there is no third.
- **A determinism lint,** because determinism is otherwise merely asserted. A factory
  whose script reaches for `fetch`, `/intent`, `XMLHttpRequest`, `EventSource` or a
  dynamic `import` is refused outright — that tool would be the instruction it was
  supposed to replace. Parse-checking under `node:vm` is necessary and nowhere near
  sufficient; the review step showing the actual handler is the real mitigation.

What makes this tractable here rather than anywhere else is that all three write
through one interface. A drag emits ops, a model emits ops, and generated code emits
ops via `window.marble.op`. The decision in §5 to make ops semantic rather than
byte-level is what buys this: the op vocabulary is a shared action space, so the three
kinds of author are interchangeable and a single review-and-undo path covers all of
them.

### Design space

The families are separated by what the gesture fails to communicate.

**Underdetermined gestures.** The hand indicates *where* and *how much*; the model
supplies *what*. Scale-to-restyle: marquee a region, drag a corner inward, and the
model decides whether "less" means smaller type, tighter spacing, one column instead
of two, or a dropped subtitle. Also: squeeze-to-responsive, tear-off into a floating
panel, drop one section onto another to merge, lasso scattered elements into a real
container.

**Selection as a question.** The selection names the operands and leaves the verb
open. *Do The Right Thing* over N elements asks what these should have to do with each
other. Also: drag one widget onto another to wire them; hand-edit one list item, select
its siblings, and let the diff be the prompt.

**Prose and code, interchangeable.** Promote an instruction into a generated button.
Read a generated tool back as the prose that made it. A `<marble-instruction>` element
that deliberately stays prose and re-runs on demand, when re-deciding is the point.
Speculate: run one instruction three ways, keep one.

**Self-reference.** Only reachable because the document is its own source. "Let me drag
these" adds `data-marble-sortable`, which changes not the app but which changes the app
permits. "Make me a button for this" generates an adder and a template.

**Trust.** Not a feature but a precondition, once a model writes to a file you keep.
Proposals rendered in place with accept and reject attached to the region that changed;
provenance on every AI-touched node; rewind of a single subtree through the op log.

### Pipeline

```
selection + gesture ─▶ POST /intent ─▶ source slices by id (parse5 locations)
                                    ─▶ provider (Claude CLI | Anthropic API | stub)
                                    ─▶ validate ops against schema + known ids
                    ◀─ ops ─────────┘
applyOpToDom, staged as proposed ─▶ accept ─▶ POST /ops ─▶ splice the file
                                 ─▶ reject ─▶ apply inverse ops
```

`POST /intent` returns ops rather than writing the file. The page therefore stages them
for review with no reload, and the accept path is the ordinary `POST /ops` path — the
model gets no privileged route to disk.

### Work in progress

A gesture is instantaneous and an answer is not, and everything the layer draws — the
box, the handles, the toolbar — is anchored to a selection that will not survive the
wait. So asking opens a **run**, and the run rather than the selection is what is
waited on: kind, sentence, targets, elapsed, status, and eventually the ops. Runs are
listed in a tray fixed to the viewport, the one piece of this layer's chrome that is
not anchored to a selection, because it is the only piece that has to outlive one.
Targets carry `data-marble-pending` while a run thinks and while its card is hovered,
which is what lets the subject of a question be found again after the box is gone.

Three consequences follow from runs being first class, and all three were bugs before:

- **Concurrency.** More than one question can be in flight. The toolbar no longer
  disables itself while thinking, because the thing it would be protecting — a single
  global "busy" — no longer exists.
- **One page, many answers.** A proposal is reviewed *in place*, so only one can be on
  the page at a time: two overlaid answers cannot be judged, and the second's inverses
  would have been captured against a page the first had already changed. An answer that
  arrives while another is being judged waits as `ready`; asking for it **parks** the
  one on the page — reverting it and returning it to the tray with its ops intact —
  rather than discarding it. The single review slot is a queue, not a race.
- **Staleness is a run's problem, not the page's.** Ops are validated against the file
  as it stood when the question was asked, so a parked answer can be applied against a
  file that has since moved on. Applying a batch is all-or-nothing, and a batch that
  fails halfway is reverted and its run marked `failed` with the reason.

Failure is a status rather than a message, which is what makes it retryable: the same
question can be asked again, or handed back — selection and sentence both — to be
edited. Runs are page-lifetime; a reload loses them, and the record of any that were
answered is still in `.marble/<app>.intents.jsonl`.

None of it is history until it is kept, which is what keeps runs and the undo ring from
overlapping. A proposal on the page is not an undo step — `Mod+Z` takes it off instead
of popping the ring — and parking one writes nothing at all. The only thing that reaches
`marble.record` is a Keep, as a single step covering the ops and the provenance together.

Providers live behind `server/providers/` so the choice is reversible. The Claude CLI
provider works with no key configured and writes better code, which suits promotion;
the API provider is faster and validates ops as tool calls, which suits the
latency-sensitive gesture techniques. Generating HTML and diffing it was rejected: it
requires a tree differ that emitting ops directly does not.

A third provider, `stub`, answers from `MARBLE_STUB` instead of from a model. It is
reachable only by naming it, and exists so the gesture-to-file loop can be tested
without a key: the prompt is still built and the ops are still validated against the
real source, and only the sentence a model would have written is canned. `MARBLE_STUB_DELAY`
makes it answer as slowly as a real one, because what the page does during those seconds
— whether a question survives letting go of the selection, whether two can be in the air
at once — is itself worth testing.

### What this required of the carrier

- **`applyOpToDom(op)`** — the mirror of the patcher, so ops can be previewed in the
  page before they reach the file. It also replaces the full reload on external edits
  and is the basis for undo.
- **`invert(op)`** — prior state captured at apply time, which gives reject and undo
  for free.
- **Naming that either happened or didn't.** `flush()` resolving only once the ops
  queued as of the call have reached the file — which undo needed too — is what lets
  concurrent runs mint ids without racing each other. `ensureIds` throws when the names
  did not land, since asking a model about ids the file has not taken is a failure
  worth naming rather than a question that mysteriously refers to nothing.
- **Addressability on demand.** v0 only assigns ids to elements carrying affordances,
  so a model could not target a plain `<div class="figframe">`. Before an intent runs,
  the selected subtree is walked and `assignId` ops are emitted through the existing
  path mechanism. No new op type. A consequence worth stating: pointing at something
  writes to the file, and those names outlive a rejected answer. Rejecting a proposal
  undoes the proposal, not the naming.
- **Script re-execution.** A `<script>` arriving via `innerHTML` never runs, so the
  carrier clones script descendants into fresh nodes and a promoted tool is alive
  immediately. This is carrier work rather than affordance work: it is part of
  applying an insert, not an opinion about interaction.
- **A patcher guard.** `setText` escapes `<`, `>`, and `&`, which corrupts `<style>`
  and `<script>` — raw-text elements in HTML5. Writes into those must use `setInner`,
  and the patcher now rejects the mistake rather than silently producing `&lt;`.

### Safety

Generated JavaScript landing in a document you keep is the macro-virus problem with a
shorter fuse. Three mitigations: promotion shows the code and requires explicit
confirmation; generated scripts are parse-checked before the insert op is sent; and
every AI-touched node carries `data-marble-intent` pointing at an entry in
`.marble/<app>.intents.jsonl`, so any change can be traced to the sentence that caused
it and reverted.

## 8. Roadmap

**v1 — Workspace.** Multiple apps, an app browser, the "Google Docs for
apps" shape. Iframe isolation becomes mandatory here: apps get served from a
separate wildcard domain (`<id>.marbledocs.app`) so each has its own origin, mirroring
`googleusercontent.com` and `observableusercontent.com`. A sandboxed iframe served
from your *own* origin is not a boundary — the frame can remove its own sandbox
attribute. Capability enforcement lands. Per-app storage (`marble.data`,
`marble.blob`) lands **after** origin isolation, since origin-scoped storage is
painful to migrate. Accounts and sharing.

Note a consequence of cross-origin framing: the editor chrome cannot touch the
app's DOM, so the carrier and patcher must live inside the frame and talk out
over `postMessage`. That is already the shape of the code.

**v2 — Collaboration and versions.** WebSocket op broadcast, presence, version
history. `<marble-alt>` landed early (§4) and gives a node its candidates; what v2
adds is comparison at document scale — several alternatives on screen at once
rather than one at a time, and a set of choices across many nodes swapped
together as a named variant of the whole app. Async merge via three-way
structural merge keyed on node ids, which covers send-it-and-send-it-back
without requiring a CRDT.

**v3 — Local and agent.** Desktop host via Tauri or Swift + `WKWebView`, with
`.mrbl` registered as an exported UTI conforming to `public.html` so double-clicking
in Finder opens it as an app. Apps served over a custom scheme for a real
origin — which makes `localStorage`, `IndexedDB`, and modules work, all of which
`file://` blocks. The agent joins as a third op-emitting client alongside the running
UI and your keyboard: same pipeline, same merge.

Because the file is the source and the DOM is the file, an agent editing a `.mrbl`
app reads exactly what you see. In a normal codebase an agent reasons about
code and guesses at the rendering; here there is no gap to guess across.

## 9. Open questions

These are the research contributions, not engineering tasks.

**The transience boundary.** When the app and its source are the same artifact,
what principled rule separates "editing the app" from "the interface breathing"?
Principle 1 improves the question without answering it: the line is no longer
"which DOM mutations are state," which only a runtime can adjudicate, but "is the
user operating this interface or changing it," which people answer correctly all day
without thinking about it. The goal is to erase the *mode*, not the answer —
seamless to the hand, decided in the code, because intermittent persistence reads as
a bug rather than as fluidity.

Worth noting where the difficulty actually sits. No DOM mutation persists on its
own; every write originates in an explicit `marble.op` call, so an app's own script
can do as it likes to the page and nothing reaches disk. `data-marble-transient` is
therefore load-bearing for *addressing* rather than persistence — ids are assigned
by element index path, so an unmarked generated node desynchronizes the page from
the file. Two mechanical routes would retire that hazard without settling the
question above: assign ids eagerly so paths are never walked, or render generated UI
into a shadow root, which both walkers structurally cannot see into.

**Rendered diffs.** If an agent proposes a change, what is a diff when the source
*is* the interface? A unified text diff asks someone who's been dragging sections to
context-switch out of the medium. What you want is the interface as it would become,
changes highlighted in place, accepted or rejected spatially. No good prior art.

**Two-channel composition.** How do direct manipulation and language editing compose
over a shared substrate? When does each win, how do they interleave, what happens
when they conflict?

**The malleability gradient.** Content → structure → style → behavior as one
continuous activity rather than four modes. Where do users stop, and what makes them
stop?

**Generated UI that admits its own modifiability.** An app whose rendered surface
is identical to its source is the limit case of that claim.

## 10. Non-goals

Not a website builder or CMS. Not a general app platform with server-side execution
— all app code runs client-side. No syntax requiring compilation. Not
multiplayer-first. Not a replacement for real databases at scale; large or
multi-user data lives in host storage, not inline.

## 11. Risks

**The patcher is the hardest piece and it's load-bearing.** If source-mapped
splicing proves too fragile, the fallback is whole-file serialization with
normalization — which degrades diffs and eliminates merge.

**Executable apps are the macro-virus problem, rebuilt.** A `.mrbl` file
someone sends you is a program your runtime opens on double-click. The capability
model must land before sharing does, not after: default-deny, per-app grants,
read-only for unknown provenance. macOS sets a quarantine attribute on downloaded
files, which is a usable provenance signal.

**Retrofit-expensive decisions.** Node ids in the file, and ops as the edit
primitive. Everything else in this spec is additive.

**Scope creep into building a web framework.** The temptation to add reactivity,
templating, and component systems is constant. HTML already has `<template>` and
custom elements. Resist.

## 12. Prior art

**Webstrates** (Klokmose et al., UIST 2015) — the DOM as persistent shared document,
so mutating the DOM edits the file. Closest system to this one.
**Codestrates** (UIST 2017) — extends it so the document carries and can reprogram
its own code.
**TiddlyWiki** — twenty years of a single self-modifying HTML file, and the source
of the pluggable-saver architecture, having lost its save mechanism to browser
security changes repeatedly.
**Feather Wiki** — a small, readable modern take on the same idea.
**HyperCard** — a document that is an application, with no separate authoring mode.
**Smalltalk images** — the fully committed version of self-modification.
**Ink & Switch** — malleable software and local-first, approaching the same question
from data ownership.
**Observable, Val Town** — the user-content-origin isolation pattern.

## 13. Glossary

**App** — a `.mrbl` file; the canonical artifact.
**Host** — whatever opens an app (local server today, desktop app later).
**Carrier** — the injected code providing `window.marble`: addressing, the op
pipeline, and file reconciliation. Draws nothing and interprets no gesture.
**Affordance** — a declared, directly manipulable behavior, and the app's own code
translating that manipulation into ops. Lives in the file.
**Op** — one minimal, semantic edit to the app.
**Transient node** — a subtree excluded from persistence and addressing.
**Alternative** — a named candidate version of a subtree.
**Capability** — a permission the app declares and the host grants.
