---
name: build-in-marble
description: How to build in Marble — the .mrbl format, parts that declare their own state, selection and layout, the op vocabulary, the affordance vocabulary, and the window.marble carrier surface. Use when making a new app or an answer people can use, editing a .mrbl file, adding or changing an interaction in a Marble document, writing markup or scripts that land in one, answering an intent with ops, or adding UI to a document someone is looking at and should be able to watch take shape.
---

# Building in Marble

A `.mrbl` file is valid HTML5 that is its own source. What is on screen is not a
rendering of the file, it *is* the file: move an element on the page and you have
moved that element in the bytes on disk. There is no build step, no separate state
layer, and no boundary between using a document and authoring it.

Everything below follows from that one fact. Most mistakes in a Marble document are
made by reaching for a habit from a framework where it was not true.

## The rules that follow

1. **Changing the interface is changing the code.** Not a document with an edit
   feature that happens to save — the gesture *is* the source edit. Dragging a
   section and typing that same move into a text editor are two spellings of one
   operation.
2. **One file, one app.** Content, structure, style, behaviour, and the
   interactions that change them all live in the one file. It never names a
   server, a route, a framework, or a runtime, because the same file has to open
   under a different host tomorrow.
3. **The host is a carrier, not a framework.** It offers addressing and
   code-changing and nothing else. Any two hosts must render the same file
   identically, so an affordance belongs to the document, never to the host.
4. **The file stays readable and hand-editable.** A text editor is a first-class
   input path. "An agent can edit it", "a person can hand-edit it", and "the diff
   is legible" are one requirement.
5. **It is HTML.** No new syntax and no compile step. Opened with no host at all a
   `.mrbl` file is still a working document; opened with one it becomes editable.
6. **Edits are minimal ops, never whole-file rewrites.** The op is the unit of
   undo, merge, sync, review, and a readable diff. Nothing else works without it.
7. **Persistence is not a feature.** A change to the code is saved by definition.
   There is nothing for an interaction to opt into — and nothing that gets to
   opt out by keeping its state somewhere else.

The habits these rule out, specifically: no `render()` that rebuilds a subtree from
a model, because it destroys the very nodes Marble addresses; no state object, no
`localStorage`, no `<script id="state">` holding what the markup should hold; no
`outerHTML` round-trip; no framework component that owns a region of the page.
If the file is not the truth, none of the rest works.

## Start with parts

In a new app, and in anything you add to a page that already has parts, each
element that means something says what it is on itself:

```html
<li data-marble-part="task { title: words, required; due: date; done: yes/no }" data-due="2026-12-24">
  <input type="checkbox" data-marble-field="done" aria-label="Done">
  <span data-marble-field="title" data-marble-hold="firm">Book the train</span>
  <output data-marble-field="due"></output>
  <button data-marble-do="remove" data-marble-hold="yield">Remove</button>
</li>
```

Then you write no script for saving, undo, adding, dragging, selecting, copying or
fitting, and none of it can be left out by mistake. [language.md](language.md) is
the whole language on one page. Read it before writing the first part.

A person must be able to change and take back what you build, by the operations you
used. So add a feature as declared lines and ops (language.md, *Adding a feature*),
one batch with a note, and write a script only for what the language cannot say.

What makes an element selectable is that it is declared, so this is the order to
work in:

1. Name the things a person would point at: a bill, a person, the total, the
   month. Each is a part or a field of one. If someone could say "this one" about
   something, it should not be loose markup.
2. Declare each kind once and use the same words on every item and in the list's
   `<template>`.
3. Show every value with `data-marble-field`, so that selecting it gives the value
   and not the letters it is drawn with.
4. Say what a drag means only where it is not things in order: `along x` on a
   timeline, `box` on a canvas, `cells` on a grid, `whole` on a figure.
5. Say what holds and what yields. Leave widths and breakpoints out.
6. Run `marble parts check <file>`, then `marble parts runtime <file>`, which puts
   the script the parts need into the file.

In a conversation, answer with a part when the person could use the answer: a
number to change, a choice to make, a few rows to fill in. Put its HTML between
your paragraphs, declare it in full, and keep it small. Words are still the right
answer to a question that has one.

A person may ask about what they have selected. You are given its path, its kind
and its values, so change that element through its id and leave the rest of the
page alone.

The affordances further down are for pages made without parts, and for gestures
the language has no word for.

## One fact, one place

The commonest way a Marble document breaks is not a missing op. It is the same fact
written down twice — once where it belongs, and once more as a copy some script
recomputes — with nothing keeping the two honest.

It arrives looking reasonable. A shell carries `data-active-convo="c2"`; a script
walks the list and puts `class="is-active"` on the matching row. Now the answer is
in the file in two forms, and only one of them is written when it changes. The file
keeps the stale copy, and the next time anything reads the file back over the page —
an edit in an editor, an agent's write, another tab saving — the stale copy wins and
the interface changes underneath you. It looks like a rendering bug and it is a
storage bug.

So: **one fact lives in one attribute, and every other appearance of it is derived.**

Derive it in CSS where CSS can. A selector reads from the element that holds the
fact, which is why the `<marble-alt>` pairing below is written against
`data-marble-active` rather than maintained by a script.

Where CSS cannot — it has no way to compare a child's attribute against an
ancestor's, so *which of these rows matches that value* is not a selector — derive
it in script, into a class named `marble-…`. That prefix is not decoration: the
carrier treats a `marble-` class as belonging to the page, so it is merged back after
a reconcile instead of being replaced by the file's idea of it, and `cleanClone`
keeps it out of every source slice. A derived class without the prefix is content,
and content that a script rewrites is the bug above.

- Deriving a class is not a change, so it files no op. If you find yourself wanting
  to file one, the value is a fact rather than a derivation — keep it in one
  attribute and derive from that instead.
- Re-derive through `marble.register(fn)`. The carrier hands newly inserted subtrees
  to what a document registered, and hands it the whole body after reconciling
  against the file, which is exactly when a derived value has just been lost.
- A document must still read correctly with no host at all, where nothing derives
  anything because `window.marble` never arrives. If the file needs a starting
  appearance, write it as a static default and scope it so a live answer overrides
  it — `.app:not(.marble-derived) .row.is-active` — rather than leaving two rules
  that can both be true.

## Two ways to write, one set of rules

**Answering an intent.** You are handed the exact source of the elements a person
pointed at, and you reply with operations against them. You never rewrite the
document, and nothing you emit reaches disk until the person accepts it.

**Editing the file in a text editor.** You change `apps/<name>.mrbl` directly.
The op vocabulary is not your write path, but it is still your budget: make the
edit a human would recognise as one change, keep the surrounding bytes identical,
and leave the file in a state a gesture could have produced.

Either way the document has to hold up afterwards. The rest of this file is what
that means.

## Growing the open page

When a person is looking at the document you are editing, the next change should
appear in the app itself — not arrive as a finished block they never saw being
built.

That is rule 6 (edits are minimal ops) and rule 1 (changing the interface is
changing the code) applied to a live view. A whole-file rewrite of an open page
is the same class of mistake as `outerHTML`: the page jumps, undo is a blob, and
the person cannot watch the thing they asked for take shape.

A stub says *where* the work is; the host draws its zone around it. It says
nothing about *how far along* the work is, and a stub filled in whatever order the
layout reads is a page that is half-rendered until the last op lands — a heading
with no body, a body with no controls. So the growth is planned as **stages**: the
interface is built as a short sequence of whole interfaces, each a plainer version
of the one after it, until the last one is the interface that was asked for.

### Decide the destination, then the stages

Decide the finished interface first — exactly what you would produce in one write.
Then decide the order it is revealed in, as three to six stages. Only the order is
yours to choose; the destination is not, and a stage is never a reason to build a
different interface. Fewer than three stages shows nothing; more than six is noise.

The order that fits most interfaces is coarse to fine:

1. **What exists** — the sections and their names, in the neighbors' markup.
2. **How it is arranged** — the layout, its slots empty.
3. **What each slot holds** — content and data.
4. **What it can do** — controls, affordances, script.
5. **How it looks** — the finishing style, as a small inserted `<style>`.

Pick a different order when it explains *this* interface better: a chart is data
before layout, a form is fields before arrangement. The test is whether a person
watching would understand what is being built at every stop.

### What a stage is

- **Whole.** At every stop the page reads as a finished interface, plainer than
  the next. Nothing dangles, nothing only makes sense once the next stage lands,
  and `check_document` is clean. If you stop here, the person keeps something
  that works.
- **Continuous.** The element that stands for a section in the first stage *is*
  that section in the last: same `data-marble-id`, refined in place — `setAttr`
  on it, `setInner` on its leaves, `insert` into it. Never `remove` an element to
  reinsert its finished form. That is a cut in the thread, and the zone jumps.
- **Named.** The `note` of every `apply_ops` call names the stage and what it
  adds — `Stage 2 of 4: lay out the three columns, empty.` The host writes the
  note on the zone's label, so the page itself says how far along the work is.
  Keep a note to one sentence; the label is small. Say the plan once, in one
  line of your own reply, before the first op — not in a note.
- **Free of filler at the end.** See below.

### Filler

Sometimes a stage is not whole without something the final interface does not
have: the document's own empty-state line under a heading with nothing yet, a
plain list a later stage turns into a grid, a count of `0`. That is filler. It is
allowed when it is what keeps a stage whole, and it comes with a debt: every piece
is revised or removed by a named later stage, and the last stage leaves none.
Write it in the document's own idiom — the neighbors' placeholder, the empty state
the document already uses — never as a marker. No *loading*, no *coming soon*, no
stage numbers in the page. The page never narrates; the note does. Keep the list
of what you planted, and walk it before you say you are done.

**The stage that retires a piece of filler says so in its note** — *replacing the
plain readout*, *in place of the empty line*. This is the one case where a stage
may `remove` something an earlier stage put in, so it is the one case where a
reader cannot tell a cut from a debt being paid by looking at the ops. The
sentence is what tells them apart.

### The steps

1. Read the neighbors of where the new UI will sit — tag, classes, and any empty
   state the document already uses.
2. Say the plan in your reply: one line, the stages in order.
3. Stage one: insert a stub that matches the surrounding markup — the same kind of
   element, empty or with that document's own placeholder. No banner. No marker
   that is not the UI.
4. Each later stage: one or a few `apply_ops` calls, each with the stage in its
   note, each refining what the earlier stages put there rather than replacing it.
5. The last stage retires every piece of filler. Then `check_document`.
6. Stop whenever. An unfinished stage is the work. Undo takes it back — a stage at
   a time, because each stage landed as its own write.

A rewrite of the file is still right when nobody is looking, when the file is not
a document, or when you are restructuring — restyle the whole page, move large
subtrees, repair ids. It is wrong as the first move on a live view.

See [recipes.md](recipes.md) — *A stub that grows in stages*.

## The op vocabulary

The only way to change anything:

```
{"type":"setText","id":"ID","text":"plain text"}
    Replaces an element's children with text. Never on <style> or <script> —
    their contents would be entity-escaped and corrupted.
{"type":"setInner","id":"ID","html":"raw markup, CSS or JS"}
    Replaces an element's children verbatim. This is the op for <style>.
{"type":"setAttr","id":"ID","name":"class","value":"…"}
    value: null removes the attribute.
{"type":"insert","html":"<div …>…</div>","parentId":"ID","beforeId":"ID or null"}
    beforeId null appends.
{"type":"move","id":"ID","parentId":"ID","beforeId":"ID or null"}
{"type":"remove","id":"ID"}
```

- Only reference ids that appear in the source you were given.
- Prefer the smallest set of ops that accomplishes the intent. Two or three is
  usually right; more than eight means you have misread the request.
- Prefer changing a class or a custom property over rewriting markup, because a
  human reads the resulting diff.
- Never rewrite a whole stylesheet. If a change needs new CSS, insert a small new
  `<style data-marble-id="…">` containing only the new rules. `setInner` on an
  existing stylesheet is for a block small enough that replacing all of it is
  still a legible edit.
- Preserve the document's existing idiom: its class names, its custom properties,
  its indentation, its voice.
- Never invent an id for an element you were not shown.

## Identity — every element you add gets a fresh `data-marble-id`

An op addresses a node by `data-marble-id`, and that attribute lives **in the file**.
An element without one is unaddressable: it cannot be selected, dragged, edited,
regenerated, or pointed at by a later instruction. It is furniture.

So every element you insert carries its own id — short, lowercase, unique in the
document. Not just the wrapper: the `<span>` inside the cell, the `<td>`, the
`<button>`, the `<li>`. If you would not bother giving it an id, ask whether it
should be an element at all.

Two exceptions, both narrow. An `<svg>` is addressable as a whole and its hundreds
of internal nodes are not, so it gets one id and its insides get none — a piece is
addressable only if it really is a piece. And anything under
`data-marble-transient` is outside addressing by definition.

When an op you return introduces an id, mint it with `window.marble.newId()` rather
than inventing one, so it cannot collide with what is already in the file.

## Affordances — what makes a thing manipulable

An affordance is an attribute in the file, and the document's own script is what
wires it. `lib/affordances.js` is the template most documents copy; the host ships
nothing.

| Attribute | What it says | What a gesture files | At Read only |
|---|---|---|---|
| `data-marble-editable` | this text can be typed over | `setText` | change |
| `data-marble-sortable="group"` | these children reorder; items move freely between containers sharing the group name | `move` | change |
| `data-marble-canvas` / `="off"` | these children are dragged freely, position written as an inline `style` on the child | `setAttr` on `style` | change |
| `data-marble-resizable="w\|h\|wh"` | this is pulled to a size, written as an inline `style` on it | `setAttr` on `style` | change |
| `data-marble-removable` | this can be deleted | `remove` | change |
| `data-marble-add="#tpl" data-marble-into="#list"` | this button clones a template into a list | `insert` | change |
| `data-marble-selectable` | this is worth pointing at as a whole | nothing on its own | — |
| `data-marble-toggle="attr:on\|off"` | this flips between two values | `setAttr` | change; look with `data-marble-look` |
| `data-marble-choose="group"` | one of these is current | `setAttr` | look; change with `data-marble-look="off"` |
| `data-marble-expand` | this has a second reading | `setAttr` | look |
| `data-marble-step="min:max"` | this is a number you nudge | `setAttr` | look |
| `data-marble-note` | this can be annotated without changing it | `setText` / `insert` | change |

The last column is [Sharing](#sharing--looking-is-not-changing): what someone
who may only read the page can still do with it.

A sortable answers *in what order*, which is all a list needs. A canvas answers
*where*, which a list cannot say. A resizable answers *how big*, which neither of
them does. All three are ordinary attributes, so withdrawing an affordance is an
ordinary `setAttr`.

The first seven describe structure — what can be typed over, reordered, positioned,
sized, deleted, added, pointed at. The last five are the interactions every real document
turned out to need and, before they were named, hand-rolled: a checkable row, a
view switcher, a disclosure, a counter, a note. They are named so they are written
well once. Each arrives with a real `<button>`, its ARIA state derived from the
same attribute the CSS reads, keyboard operation, and a recorded inverse — see
[interaction.md](interaction.md) §6.

These names are a *template*, not a guarantee: a document is free to invent its
own. But because most do not, a host may serve `runtime/affords.js` beside the
carrier, and then anything — its own chrome, an agent, a tool you write — can
ask what an element allows instead of assuming:

```js
const can = globalThis.marbleVocabulary?.affords(el);
// { move: { kind: 'sortable', group, container, op: 'move' } | { kind: 'canvas', … } | null,
//   size: { kind: 'resizable', axes: 'wh', op: 'setAttr', name: 'style' } | null,
//   text, remove, pick, attrs: [{ kind, name }] }
```

It stands beside `window.marble` rather than joining it — that surface is the
contract, and a reader for one vocabulary is not part of it. It reads; it wires
nothing. Every answer is null for a document with a
vocabulary of its own, and a caller that offers the gesture anyway knows it is
doing so undeclared. `marbleVocabulary.styleWith(el, { width: "320px" })` comes with it:
the inline style composed rather than read back, which is what keeps the bytes
in the page and the bytes in the file the same bytes.

A control you generate is not finished when it works. Give it the affordances that
let the next person keep changing it without you — an editable label, a removable
row, a sortable list — or you have handed back a dead end.

## Alternatives — `<marble-alt>`

HTML says what a thing is and has no way to say what it might have been.

```html
<marble-alt data-marble-id="title" data-marble-active="v2">
  <h1 data-marble-alt="v1" data-marble-editable>Self-Modifying Documents</h1>
  <h1 data-marble-alt="v2" data-marble-editable>Self-Modifying User Interfaces</h1>
</marble-alt>
```

Which one shows is one attribute, so switching is a single `setAttr` and costs the
file no bytes — the alternative was already in it. Which one *displays* is the
app's own stylesheet, pairing each version name against `data-marble-active`, so the
document opened with no host shows the version it was left on rather than all of
them stacked.

Candidates are additive. When a request is for other ways something could read
rather than for a replacement, add siblings inside the `<marble-alt>` carrying
`data-marble-alt="vN"` and leave the existing versions alone. If it is not in a
`<marble-alt>` yet, insert one holding a copy of the element plus the new versions,
with `data-marble-active` naming the one to show, then remove the original.

## Transience — what belongs to the page

`data-marble-transient` marks a subtree as the page's and not the file's: excluded
from persistence and from addressing. Drag ghosts, hover handles, status lines,
toolbars, anything you would be annoyed to find in `git diff`.

An attribute can be page-only too, but the carrier keeps no list of which, so a
document that invents one says so: `marble.pageOnly('data-marble-selected')`.

Use it deliberately and sparingly. Reaching for transience because a change felt
too small to keep is how a document ends up with state again.

## Sharing — looking is not changing

A host may let someone else open a page at a level that changes less than its
owner can: Marble Drive's share links read only, or change only what carries a
marker. What a level decides is *changing*: the words, the ticks, the rows, an
answer. It never decides *looking*: which step, tab, slide or note is open, a
row expanded. Everyone may look, and a visitor's looking stays in their tab,
while the owner's is filed like any op, so the page opens where they left it.
`marble.pageOnly` is different: nobody files a page-only attribute, owner
included.

So every control you write has one more question: when someone moves it, does
the page change, or only where they are looking? Most of the answer is the
defaults in the table above. The exceptions are yours to say:

- A choose that records a decision (an answer, a vote, a status) is a change:
  `data-marble-look="off"` on the `data-marble-choose` element.
- A toggle that only changes the view (hide what's done) is a look:
  `data-marble-look` on it.
- A view your own script switches is a look:
  `window.marble.op(op, { look: true })`. Keep the attribute on the element it
  is about, not on `<body>` or `<html>`.

```js
notes.setAttribute('data-current', id);   // the page moves
window.marble.op({ type: 'setAttr', id: window.marble.id(notes), name: 'data-current', value: id },
                 { immediate: true, look: true });   // filed for the owner, kept in a visitor's tab
```

## Persistence — a control moves the page *and* files an op

**An op is the record, not the mechanism.** `window.marble.op` writes the change to
the file and does not touch the screen. Nothing else does it for you: the host
suppresses the change notification for a page's own writes, precisely so that a
document is never reconciled against itself mid-gesture.

So there are two ways to half-build a control, and both look finished:

| What it does | What happens | How it looks |
|---|---|---|
| Mutates the DOM, no op | the change dies with the tab | works, then silently forgets |
| Files an op, no DOM change | the file is right, the screen is stale | looks broken until a reload |
| Both, and says nothing | the file is right, the screen is right | like nothing happened |

The second is the easier one to write and the harder one to notice, because the
file really does say the right thing. If you find yourself explaining that a
control works but you have to refresh, this is why.

The third is the one you ship. Both halves are correct and the person has no
evidence either happened — so they press it again. Everything about that failure,
and the rest of what a control owes the person operating it, is
[interaction.md](interaction.md).

Do both:

```js
button.addEventListener('click', () => {
  const id = window.marble?.id(el);
  if (!id) return;                 // no host: the page still works, it just forgets
  el.setAttribute('data-view', next);   // the page moves
  window.marble.op({ type: 'setAttr', id, name: 'data-view', value: next });  // and is recorded
});
```

When the change is structural — inserting a row, replacing a stylesheet's
contents — write the op once and hand it to both halves. `marble.apply` performs an
op against the live DOM without filing it, and it `adopt`s what it inserts, so new
markup comes out with its affordances already wired:

```js
const op = { type: 'insert', parentId: 'hrow', beforeId: null,
             html: `<th data-marble-id="${window.marble.newId()}" data-marble-editable>New</th>` };
window.marble.apply(op);   // the column appears
window.marble.op(op);      // the column is in the file
```

Three more things the first block is doing on purpose. It guards on the carrier,
because the same file has to open with no host. It sets the attribute itself rather
than waiting for the op to come back. And it composes the value rather than reading
it back off the element, because the browser's serialization is not your source.

One op per gesture, not one per `pointermove`: file it on release.

## Long lists — keep typing quick

A page of a few hundred rows is quick without any care. Past that, what slows a
page down is nearly always work done for every row when one thing changed. A list
of parts already avoids it; a script of your own has to.

- **Draw what is shown.** A row that is filtered out or folded away can be an empty
  element with its id and its `data-*`, filled the first time it is shown. Its
  words still have to be in the file, so keep them there if nothing else holds them.
- **Search once.** `querySelectorAll` over the page inside a `keydown`, `input` or
  `pointermove` listener runs at every one of them. Look from the element the event
  came from, or find the rows once and keep them.
- **Draw a burst once.** Streamed words and several ops arriving together are one
  redraw, in the next frame, not one each.
- **Write only what differs.** Setting an attribute to the value it has still wakes
  every observer.
- **Keep page-wide rules off things that change.** `:has([contenteditable]:focus)`
  is worked out again each time any field is made editable; ask
  `:has([data-marble-editable]:focus)`. A class on `body` with a rule for
  everything under it (`.busy *`, `.busy ::selection`) styles the whole page again;
  put the class on the thing it is about.

## The checklist

Before you hand anything back:

- [ ] Everything a person could point at is a part or a field, items of one kind declare
      the same thing, and `marble parts check` finds nothing.
- [ ] Every element added carries a fresh `data-marble-id`, and no id appears twice.
- [ ] Nothing references an id that is not in the file or introduced by this batch.
- [ ] No fact is written down twice. Anything mirrored is derived in CSS, or into a
      `marble-`prefixed class, and re-derived from `marble.register`.
- [ ] No `setText` target holds an addressed element — its inverse is another
      `setText`, so undo cannot bring an element back from a sentence.
- [ ] Every control that should outlive the tab calls `window.marble.op`.
- [ ] Every control that only moves the view says so: by its marker's default,
      `data-marble-look`, or `{ look: true }`; and a choose that records an answer
      says `data-marble-look="off"`.
- [ ] Every control that files an `insert`, `setInner` or `remove` also moves the page —
      `marble.apply(op)`, or the DOM change by hand. An op alone needs a reload to show.
- [ ] Every generated control carries the affordances that let it be changed by hand.
- [ ] Nothing names a server, a route, or `/intent`.
- [ ] No `render()`, no state object, no `localStorage`, no `outerHTML` round-trip.
- [ ] Page-only chrome is `data-marble-transient`; page-only attributes are `marble.pageOnly`.
- [ ] New CSS is a small inserted `<style>`, not a rewritten stylesheet.
- [ ] The diff a human would read is the change they asked for, and nothing else.
- [ ] If someone was watching: it landed in named stages, every element kept the id
      the stage that introduced it gave it, and no filler is left in the page.

And before you call a control finished, the other checklist — the one that asks
whether the person can operate it, see that it worked, and take it back — at the
end of [interaction.md](interaction.md). Its four load-bearing items:

- [ ] Every control is a real `<button>`, or has `tabindex` + role + Enter/Space + ARIA state.
- [ ] Every `:hover` that reveals or explains has a `:focus-within` twin and a `hover: none` answer.
- [ ] Mod+Z is bound, and every destructive gesture recorded a real inverse.
- [ ] The commit is legible at the control, not only in the corner pill.

<!-- outside-the-page:begin -->

## Say how to watch it happen

*This section is for a model editing `.mrbl` files on disk. It is stripped from the
prompt the intent layer inside a running document is given, which is already in a
page and has nowhere to send anybody.*

A host watches the folder it serves, so when you write the file the open page moves
under the person: the change appears, their scroll position and text cursor stay
put, and nothing reloads. That is the whole point of the format — and they only get
it if they know it is on offer. Most people do not, because no other tool works
this way.

So whenever you have edited a `.mrbl`, end by telling them, in one line:

- **If a host is already running** — say the open page has already updated, and do
  not tell anyone to refresh. It is the commonest wrong instruction to give here.
- **If one is not** — offer both routes and let them pick:

  > Want to see this live? I can start the host, or you can run
  > `npx @bdhmin/marble ideas.mrbl` yourself — the page updates as I edit, no reload.

  If Marble is installed in the project, that command is the shorter
  `npx marble ideas.mrbl`. Naming the file opens that document; naming a folder, or
  `.`, opens the folder.

**Do not start a host unless they ask.** It is a long-running process in their
terminal and it holds a port. Offering costs them a line; starting one they did not
want costs them a terminal.

<!-- outside-the-page:end -->

## Reference

- [language.md](language.md) — the language on one page: declaring parts, showing and
  changing values, selection, what gives way, and answers that are parts.
- [carrier.md](carrier.md) — every member of `window.marble`, which is the whole
  contract between a document and its host.
- [interaction.md](interaction.md) — the other half of the doctrine: what a
  control owes the person operating it, given that every gesture is a commit.
  Foresight, feedback, a way back, and reach.
- [recipes.md](recipes.md) — worked examples: a control that persists, a
  `<marble-alt>` and its switch, a sortable list, a factory, and a stub that grows
  in stages.
