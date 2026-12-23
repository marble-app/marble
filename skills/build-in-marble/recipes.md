# Recipes

Things worth copying. The first four are lifted from real documents rather than
invented for the page. The last is the live-page reading of SKILL.md. Read
[SKILL.md](SKILL.md) first; this is what its rules look like once they are markup.

## A control whose effect persists

From a long document that uses it to remember which view you are on.
The pattern is the whole of "persistence is not a feature": there is no save, and
the thing being remembered is an attribute in the file rather than an entry in a
store.

```html
<div data-marble-id="stage" data-view="figures">…</div>
<button data-marble-id="viewbtn" data-marble-instruction="Switch the stage's view.">
  figures
</button>
<script data-marble-id="viewwire">
(() => {
  const stage = document.querySelector('[data-marble-id="stage"]');
  const button = document.querySelector('[data-marble-id="viewbtn"]');

  button.addEventListener('click', () => {
    const next = stage.getAttribute('data-view') === 'figures' ? 'notes' : 'figures';
    // The page moves first. The op is the record, not the mechanism.
    stage.setAttribute('data-view', next);
    button.textContent = next;

    // With no carrier the view still switches — that is the app running. It
    // simply is not remembered, because remembering is a change to the file.
    const id = window.marble?.id(stage);
    if (!id) return;
    window.marble.op({ type: 'setAttr', id, name: 'data-view', value: next });
  });
})();
</script>
```

What makes it right: it guards on `window.marble`, it writes the attribute itself
rather than waiting for the op to come back, it files one op on the gesture rather
than one per event, and the thing it changes is addressable so a model or a text
editor can change it the same way.

For a drag, compose the value instead of reading it back — `piece.getAttribute('style')`
is yours, `getComputedStyle` and `el.style.cssText` are the browser's — and file
the op on release:

```js
const style = position(piece.getAttribute('style'), at.x, at.y);
piece.setAttribute('style', style);
window.marble.op(
  { type: 'setAttr', id: window.marble.id(piece), name: 'style', value: style },
  { immediate: true },
);
```

## A `<marble-alt>` and its switch

From a document whose title is still being chosen, so it carries three.
All of them stay in the file, so the ones you did not pick are still there
tomorrow.

```html
<marble-alt data-marble-id="title" data-marble-active="v2">
  <h1 data-marble-alt="v1" data-marble-editable>Marble: Self-Modifying Documents</h1>
  <h1 data-marble-alt="v2" data-marble-editable>Marble: Self-Modifying User Interfaces</h1>
</marble-alt>
```

Which one displays is the document's own stylesheet, because showing one version
is rendering rather than editing and has to work with no host at all. CSS cannot
compare a child's `data-marble-alt` against its parent's `data-marble-active`, so the
pairing is spelled out once per name — the price of keeping the choice in one
attribute, and cheap beside making a switch two ops instead of one:

```css
marble-alt > [data-marble-alt] { display: none; }
marble-alt[data-marble-active="v1"] > [data-marble-alt="v1"],
marble-alt[data-marble-active="v2"] > [data-marble-alt="v2"] { display: block; }
/* Hand-edited into disagreement, or never chosen: show the first rather than nothing. */
marble-alt:not([data-marble-active]) > [data-marble-alt]:first-child { display: block; }
```

Switching is one op, and every writer takes the same path — which is why an
editor or a model setting `data-marble-active` moves the page exactly as a click
does:

```js
marble.op({ type: 'setAttr', id: marble.id(alt), name: 'data-marble-active', value: name },
        { immediate: true });
```

Adding a candidate is additive: insert a sibling carrying the next `data-marble-alt`
name and leave the existing versions alone.

## A sortable list

From an outline of a paper. Note what is absent: no list state, no key, no
render. The order in the file *is* the order, and a drag files one `move`.

```html
<ul data-marble-id="outline" data-marble-sortable="sections">
  <li class="card" data-marble-id="s1" data-marble-removable>
    <h3 data-marble-id="s1h" data-marble-editable>Abstract</h3>
    <ul class="beats" data-marble-id="s1b" data-marble-sortable="beats">
      <li data-marble-id="s1b1" data-marble-editable>Generated UIs arrive finished and are left alone</li>
    </ul>
  </li>
</ul>
```

The group name is what makes this nest. `sections` and `beats` are different
groups, so dragging a beat does not let the outer list steal the drop, and any two
containers sharing a name exchange items freely.

Every level has an id, including the leaf `<li>`. That is what lets a later
instruction say *this beat* rather than *the list*.

## A factory

From `.marble/sandbox.intents.jsonl` — a real one, generated once and then free
forever. A factory is a control plus a deterministic function: pressing it costs
nothing and asks nobody.

```html
<button data-marble-id="fct1btn"
        data-marble-factory="noteadder"
        data-marble-from="sbxboard"
        data-marble-source="fct1src"
        data-marble-instruction="A button that adds another note.">Make an adder</button>
```

```html
<script data-marble-id="fct1src">
  sandbox.defineTool('noteadder', (input) => {
    const id = window.marble.newId();
    const from = window.marble.id(input);
    return [{
      type: 'insert',
      parentId: 'sbxshelf',
      beforeId: null,
      html: '<button data-marble-id="' + id + '"'
        + ' data-marble-made-by="noteadder" data-marble-from="' + from + '"'
        + ' data-marble-add="#tpl-note" data-marble-into="#board"'
        + ' data-marble-instruction="Add a note.">Add a note</button>',
    }];
  });
</script>
```

Five things that function is required to get right:

- It **returns ops** and writes nothing. The caller decides whether they reach the
  file, which is what lets the same call serve a click and a replay.
- It is **deterministic**: the same input gives the same ops, forever. The one
  permitted exception is `window.marble.newId()`, which every introduced id must use
   — a hardcoded id collides on the second press.
- It **never consults a model**. No `fetch`, no `/intent`, no dynamic `import`. A
  control that asks a model every time it is pressed is the instruction it was
  supposed to replace, wearing a button.
- Everything it makes records **lineage**: `data-marble-made-by` naming the factory
  and `data-marble-from` naming the element it was built from. That is what lets the
  factory's sentence be edited later and everything made from it remade.
- What it makes is itself **manipulable** — here, an ordinary `data-marble-add`
  button that the affordances wire like any other.

Rewriting a factory keeps its `data-marble-factory` name and its control's
`data-marble-id`, because what it has already made is found by that name. Replace
the function by removing the old `<script>` and inserting a new one: a script
already in the document has run, and rewriting its text does not run it again.

## A stub that grows in stages

Not copied from one document: this is [SKILL.md](SKILL.md) *Growing the open page*
as markup. A person is looking. The finished card is never the first write, and
neither is a fragment of it: every write leaves a whole, plainer interface.

The ask: a *Team* column on a board that has *To do*, *Doing*, *Done* — one card
per member with a name, a role, and a *Message* button.

Wrong — a notice that is not the UI, or the finished component in one insert:

```html
<section class="col">Hang on — adding this</section>
<section class="col">the entire finished column with heading, cards, roles, buttons and style</section>
```

Also wrong — pieces in reading order, so that between writes the page shows a card
with a name and nothing else, then a role with no button, and the last write is
the first moment it reads as a column.

Right — the plan first, in one line, then four stages, each a whole interface.

**Plan.** `Four stages: the column, its members, their roles, then messaging.`

**Stage 1 of 4 — what exists.** The column, in the neighbors' markup, holding the
document's own empty state. The `.cards` list is the element that will carry the
team from here to the end.

```html
<section class="col" data-marble-removable>
  <header class="col-head"><h2 data-marble-editable>Team</h2></header>
  <ol class="cards" data-marble-sortable="cards"></ol>
</section>
```

note: `Stage 1 of 4: add the Team column, empty.`

The page now has four columns and reads as a board with an empty one. Stop here and
the person has a column they can drag cards into.

**Stage 2 of 4 — what it holds.** One card per member, name only, inserted into
*that same* `.cards` — its id from stage 1, not a new list.

```html
<li class="card" data-marble-removable><h3 data-marble-editable>Ada</h3></li>
<li class="card" data-marble-removable><h3 data-marble-editable>Grace</h3></li>
```

note: `Stage 2 of 4: the three members, by name.`

Now the count is visible and the layout is settled. The cards are plain, but they
are cards.

**Stage 3 of 4 — what each slot says.** A `<p>` into each existing card, using the
class the neighbors' cards already use for their second line.

note: `Stage 3 of 4: each member's role.`

**Stage 4 of 4 — what it can do.** The *Message* button into each card, a real
`<button>` with its affordance, and the one small `<style>` for it.

note: `Stage 4 of 4: a Message button on every card.`

Every element from stage 1 and 2 still carries the id it was born with — the person
watching saw one column become a team, not four columns come and go. There was no
filler to retire: the empty `.cards` in stage 1 was the board's own empty state.
Had stage 1 needed a line like *No one yet.* under the heading, stage 2's note
would have said so and its ops would have removed it.

Stop after any stage. An unfinished stage is the work. Undo takes it back a stage
at a time.

A rewrite of the whole file is still right when nobody is looking, or when you are
restructuring. It is the wrong first move on a live view.
