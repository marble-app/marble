# Interaction in Marble

[SKILL.md](SKILL.md) is about getting the write right. This file is about the
person doing the writing. They are not the same problem, and a document can pass
every item on that checklist and still be unusable.

## The audit that produced this file

Six documents built under the existing skill — a daily brief, a research paper
workspace, a travel plan, a team builder, a vision doc, a file browser:

| | across the six |
|---|---|
| `tabindex` on a bespoke control | **0** |
| `:hover` rules | **177** |
| `:focus-visible` rules | **8** |
| `data-marble-removable` elements | **487** |
| documents that copied the save indicator | **6 of 6** |
| documents that copied the undo binding | **3 of 6** |

Read the last two rows together. `affordances.js` records an inverse for every
gesture it wires — every edit, every delete, every reorder, every drag, every
version switch. The undo stack in these documents is **complete and correct**. In
half of them nothing binds a key to it, nothing draws a control for it, and no
one can reach it. The one document with 252 deletable elements is one of those.

That is not an oversight anyone made twice by accident. It is what the cut-point
comment at the top of `affordances.js` invites: *copy the parts an app uses.* When
you are composing a document you copy what makes the feature work. `history` is not
what makes a feature work — it is what makes it survivable — so it gets left
behind, and the indicator that tells you a change has already been written to disk
gets copied every time. Every document shipped the part that says *too late* and
half of them dropped the part that says *take it back*.

**Safety cannot be a cut point.** The rest of this file is the other half of the
doctrine.

## The wager

An ordinary web app puts a moat between the interface and the truth. The screen is
a view; a stray click costs you a rerender; the model is defended by a form, a save
button, a transaction. You can misread a control and lose nothing.

Marble spends that moat on purpose. The gesture *is* the commit. There is no save
step to catch a mistake at, no draft state to abandon, no confirmation between
a pointer coming down on a hover-revealed `×` and a subtree leaving a file that
the person is also editing in a text editor and versioning in git.

That is the format's best property and it is bought with the user's exposure. So:

> **If touching the interface edits the source, the interface owes the person
> foresight, feedback, and a way back — and owes them to every person, not just
> the one with a mouse.**

Foresight, feedback, a way back, reach. Four sections, in the order a gesture
happens.

---

## 1. Foresight — a control says what it will do before it does it

### Hover is not discovery

177 hover rules against 8 focus-visible ones is not a styling gap. It is a claim
about who the document is for: someone with a pointer, on a screen big enough to
rest it somewhere, who already knows the control is there. On a trackpad you find
these by accident. On a tablet you do not find them at all — a `:hover` rule on a
touch device fires on the tap that already committed the action, so the preview
and the commit are the same event and the preview is worthless.

A revealed control is a legitimate technique and it is over-used. The test:

- **Reveal on proximity** what a person already knows is there and does not need
  to be reminded of — a drag grip on a row, once rows are visibly draggable.
- **Show always** anything that is the only evidence its own capability exists.
  If the hover state is how you learn a row can be deleted, the row cannot be
  deleted by anybody who never hovers it.

When you do reveal, reveal on the whole family, not on the pointer alone:

```css
/* Wrong — a mouse is the only way in. */
.row:hover .row-actions { opacity: 1; }

/* Right — pointer, keyboard, and a touch device that has no hover at all. */
.row:hover .row-actions,
.row:focus-within .row-actions,
.row[data-marble-open] .row-actions { opacity: 1; }

@media (hover: none) { .row-actions { opacity: 1; } }
```

`:focus-within` is the cheapest correctness there is: one selector, and the row
opens for the keyboard exactly as it opens for the pointer. Eight of the 177
hover rules in the corpus had it.

### An abbreviation that only a pointer can expand is not a label

The daily brief carries 315 `data-tip` explanations behind `:hover`. They are good
explanations — the full event name, what a relevance grade means, an hour's
conditions. On an iPad every one of them is unreachable, and the interface reverts
to the thing rule 11 of that skill forbids: two-character labels that explain
nothing.

If the eye cannot read it, *some* input must be able to expand it — a pointer, a
key, and a tap. A tip that is content rather than decoration belongs in the file
where a `<details>`, a second line, or an expandable panel can hold it.

### Destructive controls look destructive, and irreversible ones say so

A delete that files a `remove` op and a toggle that files a `setAttr` are the same
shape, the same size, and the same colour in most of these documents. They are not
the same act: one of them takes a subtree out of a file. Weight the control to the
size of what it does — and put the destructive one where a pointer does not land
on it while travelling to the common one.

### Say it in the file, not in the handler

`data-marble-instruction` is how a control tells the intent layer what it is for.
It is also, free, how it tells a person: an `aria-label` and a tooltip can both be
derived from the sentence already sitting in the markup. A control whose purpose
lives only inside its click handler is one a model cannot reason about and a
screen reader cannot announce.

---

## 2. Feedback — the third way to half-build a control

SKILL.md names two ways a control can look finished and not be. There is a third,
and it is the one the corpus actually has:

| What it does | What happens | How it looks |
|---|---|---|
| Mutates the DOM, no op | the change dies with the tab | works, then silently forgets |
| Files an op, no DOM change | the file is right, the screen is stale | looks broken until a reload |
| **Both, and says nothing** | **the file is right, the screen is right** | **like nothing happened** |

The third is the hardest to see from the inside, because when you are the person
who wrote the handler you know what it did. The person clicking a star does not.
They see a star that was grey and is now slightly less grey, and no evidence
whatsoever that a byte moved on disk. So they click it again.

Marble already reports the write. `marble:status` fires `saving` → `saved`, and
every document in the corpus draws it, which is the one piece of good news in the
audit. But a fixed pill in the bottom-right corner answers *did the file save* —
it does not answer *did my click do the thing I meant*, because it is nowhere near
the thing that was clicked and it says the same word for all of them.

So there are two channels and a document needs both:

- **Document-level: did the file take it.** The `marble-status` pill. Copy it
  every time. It is the only surface that can ever say `error`, and a Marble
  document that fails to write silently has lied about its central promise.
- **Control-level: did *this* change.** Local, immediate, at the control. A
  toggle that visibly moves. A row that visibly leaves. A count that goes up.
  On `pointerdown`, not on the round trip — the state change is yours to make
  and you already made it before the op left.

The four kinds of feedback all have a place here, and marble gives each a real
event rather than a guess:

| kind | in Marble | say it as |
|---|---|---|
| status | `marble:status` `saving` | the pill, ambient |
| completion | `marble:status` `saved` | the pill, then fade |
| warning | `window.marble` is absent | *see below* |
| error | `marble:status` `error` | the pill, red, and it stays |

`state` is only ever `saving`, `saved` or `error`, so a pill written for those keeps
working. `detail.sync` says which kind of not-saved an `error` is, and the pill in
`lib/affordances.js` words each one: `retrying` (the host failed or did not answer;
the edit is kept and sent again), `offline` (with `pending`, the edits waiting),
`signed-out` (kept until the host lets it in), `refused` (with `reason`; the change
is dropped and the page put back to the file) and `held` (edits from an earlier
visit over a week old, kept and not sent; `marble.outbox` sends or discards them).
Only `refused` loses anything, and it says so.

### No host is a user-visible state, not just a guard

`const id = window.marble?.id(el); if (!id) return;` keeps the page working with no
host. It also produces an interface where every control is fully operable, moves
the page exactly as it should, and forgets all of it — with no sign that this is
happening. That is a worse failure than a broken button, because the person
believes they have done work.

Guard the write, and once, at the top, say what the document is:

```js
if (!window.marble) document.body.setAttribute('data-marble-readonly', '');
```

```css
[data-marble-readonly] .commits::after { content: ' (not saved — no host)'; }
```

One attribute, derived from a fact, styled by the document — the pattern SKILL.md
already requires for everything else.

---

## 3. A way back — the alternative to asking

Apple's phrasing is *agency backed by forgiveness*: keep people in control by
offering an easy undo for slips, and reserve a confirmation dialog for what is
genuinely destructive and irreversible — because a dialog on everything trains
people to dismiss dialogs.

Marble is unusually well placed to take that trade. `marble.invert(op)` captures
the inverse against the page as it stands; `marble.record({redo, undo})` pushes it;
`affordances.js` already calls one or both on every gesture it wires. **The work is
done.** What is missing is any way to reach it.

Three things, in order of how much they buy:

**Bind the keys, always.** The `history` part of `affordances.js` is not optional
and should stop being presented as a cut point. A document that wires a single
`remove` and does not bind Mod+Z has made deletion permanent.

**Draw the state.** `marble.canUndo` is a live fact about the document and belongs
in the interface the same way any other fact does — derived into a class, not
mirrored into a variable:

```js
marble.register(() => {
  document.body.classList.toggle('marble-can-undo', marble.canUndo);
});
```

**Offer the reversal where the loss happened.** A pill in the corner saying
*saved* after a row vanished is precisely the wrong message. What the moment wants
is the row's own space saying what left and offering it back:

```js
function removeWithReversal(item) {
  const op = { type: 'remove', id: marble.id(item) };
  const undo = marble.invert(op);          // captured before the node goes
  marble.apply(op);
  marble.op(op);
  marble.record({ redo: [op], undo: [undo] });
  offerUndo(`Removed “${marble.text(item).slice(0, 40)}”`);   // transient, 6s
}
```

`offerUndo` draws a `data-marble-transient` strip that calls `marble.undo()`. It is
page chrome, it never reaches the file, and it converts the most frightening
gesture in the format into an ordinary one.

**Then confirm almost nothing.** With Mod+Z bound, its state drawn, and a
reversal offered at the site of the loss, a confirm dialog is left with one honest
use: an act whose inverse the document genuinely cannot capture. Those are rare.
If you are reaching for a confirm on a `remove`, you are reaching for it because
you skipped the three steps above.

---

## 4. Reach — the same document for everyone

Zero bespoke controls in six documents are keyboard-reachable. That is not an
accessibility footnote; it is half the interface being missing for anyone using a
keyboard, a screen reader, a switch, or voice control — and for the person who
just prefers not to move their hand.

The rule is one sentence: **any affordance a pointer can reach, a key and a finger
can reach.** In practice it is four habits.

**Make it a button.** The overwhelmingly common failure is a `<div>` or `<span>`
with a click handler. A real `<button>` is focusable, announces itself, fires on
Enter and Space, and takes `aria-pressed` — for free, in fewer bytes than the
`tabindex`/`role`/`keydown` triple you would otherwise write. The daily brief gets
this right for its row actions and wrong for its view switcher, which is a
`<span class="seg">` wrapping real buttons with no `role="group"` and no
`aria-pressed` — so the buttons are reachable and which one is *on* is announced
to nobody.

Reserve the manual path for when there is no native element: then it is
`tabindex="0"` **and** a role **and** Enter/Space **and** the ARIA state, all four,
or it is furniture with a cursor.

**Draw the focus ring.** Never `outline: none` without a replacement. `:focus-visible`
is the selector — it does not fire on a mouse click, so a visible focus style costs
pointer users nothing. Every reveal rule gets its `:focus-within` twin.

**Announce the state, not just the styling.** A toggle whose only "on" is a
background colour is off to a screen reader and to anyone who cannot separate the
two colours. `aria-pressed`, `aria-expanded`, `aria-current` are one attribute
each, and each is a fact the document already holds — so derive them from the same
attribute the CSS reads, never as a second copy.

**Size the target.** ~44px of hittable area, and hysteresis around a tap so a
2px travel does not become a miss. Padding on the button, not margin on its
neighbour — and never a 12px `×` sitting next to a 12px `⋮`.

---

## 5. Motion — what the apple-design skill means under this constraint

Springs, velocity handoff, projection, interruptibility: all of it applies, with
one Marble-specific inversion.

**Motion is never how a commit is reported.** Under `prefers-reduced-motion` your
animations are gone, and if the animation was the only evidence that a file was
written, the reduced-motion user gets an interface with no feedback at all. Motion
decorates a state change that is already legible without it.

**The thing being dragged is the source.** A CSS `transition` on an element a
pointer is moving fights the pointer — the element lags the finger, the visual
position stops matching the value you are about to write, and the gesture cannot be
grabbed and reversed mid-flight. Transitions on gesture-driven properties are wrong
in the same way `render()` is wrong. Track 1:1 during, spring on release, and file
the op once, on release, from the composed value — never from `getComputedStyle`,
which is the browser's number and not your source.

**Reveal-on-scroll is not interaction.** `animation-timeline: view()` is decoration
on arrival. It must never gate a control: a document where a button cannot be
pressed until its entrance finishes has put a latency in the input path, which is
the one thing *Designing Fluid Interfaces* says never to do.

**Reversal is spatial.** A panel that opens downward closes upward; an item dragged
out of a list animates back into the gap it came from. The file already holds the
spatial truth — the node's position in the DOM — so the return path is not
something you have to invent.

---

## 6. The vocabulary — five interactions that had to be hand-rolled

The affordance table in SKILL.md has six entries and covers structure: what can be
typed over, reordered, positioned, deleted, added, pointed at. Every document in
the corpus needed more than that and each one built its own, differently, at a
different quality bar. That is the mechanism behind the audit numbers: a named
affordance is written well once, and a hand-rolled control is written well only if
whoever wrote it remembered to.

Five earned a name, each hand-rolled at least twice in six documents:

| Attribute | What it says | Files | Was hand-rolled as |
|---|---|---|---|
| `data-marble-toggle="attr:on\|off"` | this flips between two values | `setAttr` | done/undone rows, pins, stars, saves |
| `data-marble-choose="group"` | one of these is current | `setAttr` | segmented view switchers, relevance pills |
| `data-marble-expand` | this has a second reading | `setAttr` | disclosure chevrons, stage panels |
| `data-marble-step="min:max"` | this is a number you nudge | `setAttr` | zoom levels, week counts, counters |
| `data-marble-note` | this can be annotated | `setText` / `insert` | the daily brief's whole feedback channel |

Each is an ordinary attribute, so each can be granted or withdrawn with a
`setAttr`, and each comes with the bar already met: a real `<button>`, the matching
ARIA state derived from the same attribute the CSS reads, keyboard operation,
`marble.record` for the inverse, one op on commit.

`data-marble-note` is the one worth arguing for. In the daily brief, a note typed
under a row is how its author files a bug against his own dashboard — the highest-
value interaction in the document — and it is bespoke markup that a later run has
to go hunting for with a regex. An annotation is a general thing: a person wants to
say something about a row without changing the row. Naming it makes the note
addressable, which makes it findable, which is what turns it from a comment into
an instruction.

### Where per-viewer state actually goes

One document reaches for `localStorage` — deliberately, with a comment, to remember
which suggestions this viewer dismissed. SKILL.md forbids `localStorage` absolutely
and offers nowhere else to put it, and an absolute rule with no sanctioned
alternative is a rule that gets quietly broken. So, the test:

**Would you want this on your other machine, or in the diff?**

- **Yes** — it is a fact about the document. It goes in the file, in an attribute,
  like every other fact. Which suggestions you dismissed is usually this.
- **No** — it belongs to this tab: a drag ghost, an open menu, a hover state, a
  scroll position. It goes in the DOM under `data-marble-transient`, or in an
  attribute declared with `marble.pageOnly`, and it dies with the tab. That is
  not a limitation to work around; a document that survives its own reload by
  hiding state in the browser has a second source of truth, which is the exact
  failure "one fact, one place" exists to prevent.

There is no third case. `localStorage` is the answer to a question Marble does not
have.

---

## 7. Anatomy of a control

One toggle, written to the full bar. Everything in it is a rule from above.

```html
<li class="task" data-marble-id="t1" data-done="no">
  <button class="task-check"
          data-marble-id="t1c"
          data-marble-toggle="data-done:yes|no"
          data-marble-instruction="Mark this task done or not done."
          aria-pressed="false">
    <span class="task-box" aria-hidden="true"></span>
  </button>
  <span class="task-title" data-marble-id="t1t" data-marble-editable>Book flights</span>
</li>
```

```js
button.addEventListener('pointerdown', () => button.classList.add('is-pressing'));

button.addEventListener('click', () => {
  const [name, values] = button.dataset.marbleToggle.split(':');
  const [on, off] = values.split('|');
  const next = row.getAttribute(name) === on ? off : on;

  row.setAttribute(name, next);                        // the page moves, now
  button.setAttribute('aria-pressed', String(next === on));  // and announces it

  const id = window.marble?.id(row);
  if (!id) return;                                     // no host: works, forgets
  const op = { type: 'setAttr', id, name, value: next };
  window.marble.op(op);
  window.marble.record({
    redo: [op],
    undo: [{ type: 'setAttr', id, name, value: next === on ? off : on }],
  });
});
```

```css
.task-check { padding: .5rem; }                  /* the target, not the glyph */
.task-check:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.task-check.is-pressing .task-box { transform: scale(.92); }
.task[data-done="yes"] .task-title { opacity: .55; text-decoration: line-through; }

@media (prefers-reduced-motion: reduce) { .task-box { transition: none; } }
```

Nine lines of handler. It is a real button, so it is reachable and works on Enter
and Space. The visible state and the announced state derive from one attribute, so
they cannot disagree. Press feedback is on `pointerdown`. The op is recorded with
its inverse, so Mod+Z takes it back. With no host it still ticks. And the "done"
appearance is a CSS rule reading the attribute — not a class a script maintains, so
the file reopened tomorrow looks exactly like the file that was left.

---

## The interaction checklist

SKILL.md's checklist asks whether the file is right. This one asks whether the
person is.

- [ ] Every control is a real `<button>`/`<a>`, or has all four of `tabindex`, a
      role, Enter/Space, and its ARIA state.
- [ ] Every `:hover` rule that reveals or explains has a `:focus-within` or
      `:focus-visible` twin, and something for `@media (hover: none)`.
- [ ] Focus is visible everywhere; no `outline: none` without a replacement.
- [ ] Toggle/expand/choose state is announced (`aria-pressed`, `aria-expanded`,
      `aria-current`), derived from the same attribute the CSS reads.
- [ ] Nothing is explained only by a pointer — no hover-only tooltip carries a
      fact the interface needs.
- [ ] Mod+Z is bound, `canUndo` is visible, and every destructive gesture calls
      `marble.record` with a real inverse.
- [ ] A gesture that removes something offers it back where it was.
- [ ] Every commit is legible at the control, not only in the corner pill.
- [ ] `marble-status` is present, including its `error` state.
- [ ] With no host, the document says so once, rather than silently forgetting.
- [ ] Press feedback is on `pointerdown`; nothing gates input on an animation.
- [ ] Dragged elements track 1:1 with no transition; one op on release.
- [ ] Nothing communicates a commit through motion alone.
- [ ] Hit targets ~44px; destructive controls are not adjacent to common ones.
- [ ] No `localStorage` — the fact is in the file, or it is transient and dies.
