# Marble language 1 (0.3)

This is the language as Marble 0.3 had it. Pages written in it still run in 0.4,
and the two spellings can sit in one page. Write new pages in the language of
[LANGUAGE.md](LANGUAGE.md).


Marble is a language for personal software in two layers. The first is the
floor every Marble file already stands on: the file is the app, every element
that matters has an id, every change is an op with an inverse, and the host keeps
history and merges writers. The second is records: the file says which of its
elements are the things a person keeps and where each of their values lives, so
every change has one meaning that every client agrees on. Everything about how
an app looks is outside the language. Each app, and the agent that writes it,
draws its records any way it likes. On top of the two, parts let a person copy
any element out of one app and paste it into another, where it keeps working.

This shape comes from asking which parts of Marble and DPML get more useful as
models get stronger and cheaper. The floor does: an agent that tries more
designs needs cheaper undo, more branches and more checks that need no person.
DPML's records hold too, because any renderer, written by hand or learned, needs
to know what a change is. DPML's patterns (the atlas, the views, the widths a
layout gives way at) are a fixed theory of interfaces, which is what stronger
models overtake. So the patterns leave the language and the records join it.
The note "Marble and DPML against the bitter lesson" in *DPML and Marble* has the
argument in full.

What the language adds over writing each app well is agreement. An agent can
build undo and saving into any one app. It cannot make a hundred apps, two
devices and three other agents agree on what a change is. Records are that
agreement, and the measurements at the end show what it buys.

## The promises

Every app written in the language gets these without code of its own.

- Its state lives in its file. A copy of the file is a copy of the app.
- Every change is a step anyone can undo, a person or an agent.
- Every device, tab and agent makes the same change with the same ops, because
  the ops are worked out from the file, not from whoever is making the change.
- A rewrite does not lose anything's identity. An agent may write the whole
  file again, and the host gives every element it kept its old id back.
- Any element can be copied out and pasted somewhere else, and it keeps its
  values, what it does and how it looks. What is done to the copy stays with
  the copy.

Responsiveness and native drawing on each device are not promises. An app can
have both; the language doesn't ask for them.

## Layer 1: the floor

The floor is Marble as it is (SPEC.md §3–§4). A `.mrbl` file is HTML. An
addressable element carries `data-marble-id`. A change is one of six ops:
`setText`, `setInner`, `setAttr`, `insert`, `move`, `remove`. The page works out
each op's inverse before it lands (`marble.invert`), files it (`marble.op`), and
records the pair as one undo step (`marble.record`). A look, meaning where one
person is looking, is filed with `{ look: true }` and is kept for each person.
What a script draws for the page alone is `data-marble-transient` or declared
with `marble.pageOnly`.

The language adds one behaviour to the floor.

**Identity is the host's job.** When a file is rewritten from outside, the host
matches each element of the new file to the element of the old one it came from
and puts the old id back (`server/reidentify.js`). It trusts ids the writer kept
when the tag agrees. Then it pairs whole parts that did not change, and then each
matched part's children in order. What is left it matches by likeness of words,
attributes, parent and children. Last, a container whose children came from one
old container is that container. What it cannot match is new and gets no id, for
the host to mint.
`rewriteOps(prior, rewrite)` also gives the fewest ops that turn one into the
other, moves included, and checks them by applying them with the patcher.

Before this, every agent was told to carry every id through by hand, and most of
the friction agents met came from that rule: forks, duplicated parts, refused
`setInner` calls. The rule asked agents to do bookkeeping that a diff does
better, and it would bind harder as models rewrite more freely. Marble's own host
(`server/index.js`) now keeps ids on every outside write.

## Layer 2: records

### The rules every record follows

These are DPML's rules for keeping a change, with its patterns taken out. They
say nothing about how anything looks, so they hold for a board, a table, a
canvas of sticky notes or a chart someone drags.

1. A thing a person keeps is a record, and a record is an element of the file.
2. Each value has one home. Words are an element inside the record. Every other
   value is one attribute on the record element.
3. Each value is written one way, whatever wrote it. The drawn form (`Dec 9`,
   `$1,200`, `Done`) is never in the file.
4. A value that can be worked out is never written.
5. Each gesture files the fewest ops that make it, as one undo step. The ops are
   a function of the file and the gesture, so every client files the same ops.
6. A rule refuses a change only when the rule held before it. A record that
   arrives broken stays editable and is marked; nothing repairs it.
7. Two writers' edits come to what the records say, and only real clashes fork.
8. Versions only add. A reader that meets an element or attribute it doesn't
   know reads its words and children and files nothing on it.

### Spelling

Records go on any element, so the look can be any markup:

```html
<ul data-marble-records="tasks" data-marble-where="status = todo" data-marble-drag>
  <li data-marble-record data-status="todo" data-due="2026-12-20" data-cost="420">
    <b data-marble-field="title">Book flights</b>
    <small data-marble-show="due"></small>
    <button data-marble-do="set status=done">Done</button>
  </li>
  <template><li data-marble-record><b data-marble-field="title"></b></li></template>
</ul>
<script type="application/json" data-marble-schema="tasks">
  {"fields": {"title": "text", "status": {"type": "choice", "options": ["todo", "doing", "done"]},
              "due": "date", "cost": {"type": "money", "min": 0}}}
</script>
```

Attributes were chosen over DPML's custom elements because a custom element
cannot sit inside a table body, a select or an SVG: the HTML parser moves it
out. `data-*` attributes work everywhere, and models know them well. The schema
is JSON for the same reason. A collection is every element with one
`data-marble-records` name, so a board's three columns are one collection whose
records sit in the column whose `data-marble-where` holds for them.

| Part | Spelled |
|---|---|
| a collection | `data-marble-records="name"` on one or more containers; `data-marble-where` places records among them |
| a record | `data-marble-record` on any element inside a container |
| a words field | an element in the record with `data-marble-field="name"` |
| any other field | `data-name` on the record element; every `data-*` on a record is a field |
| the schema | `<script type="application/json" data-marble-schema="name">` |
| a new record's shape | a `<template>` in the container holding one record |
| a key | `data-marble-key`, minted when a reference points at the collection |
| a value drawn for reading | `data-marble-show="field"` in a record |
| a value worked out | `data-marble-calc="expression"` on any element, usually `<output>` |
| a bound control | `data-marble-bind="field"` on an input, select or textarea in a record |
| a button | `data-marble-do="add"`, `"remove"`, `"set f=v"`, `"toggle f"`, `"move up"`, `"undo"` |
| dragging | `data-marble-drag` on a collection's containers |
| an app's own script | `marbleRecords.do(gesture)`; `marbleRecords.table()` reads every collection |

DPML 2.x files are read as records unchanged: `dp-collection` is a collection
named by its `id`, `dp-field` children are its schema, `dp-item` is a record, and
scalar fields are bare attributes. All 45 example files in DPML 2.4 read as the
same collections, records and fields that DPML's own reader finds.

### Fields and values

| Type | Kept as | Written as |
|---|---|---|
| text, long-text, code | element | its words; long-text may hold `b i a code` |
| choice | attribute | one option's `value` |
| toggle | attribute | present and empty, or absent |
| number, money, range, rating | attribute | `1234.5` |
| date, datetime, time, month | attribute | `2026-12-09`, `2026-12-09T14:30`, `09:00`, `2026-12` |
| person, email, url, string | attribute | the words |
| tags, refs, dates | attribute | values separated by spaces |
| color, place | attribute | `#3a6ea5`, `32.88,-117.23` |
| ref | attribute | another record's key or id; `of` names the collection |
| referrers | worked out | records of `of` whose `by` names this one |
| records | a collection inside the record | the nested records |
| image, file | element | `src`, `href` |

A field may carry `label`, `required`, `min`, `max`, `step`, `currency`, `one`,
`calc`, `of` and `by`. A collection's schema may carry `rules` (each a `test`,
`says`, and optionally `refuse` and `for: "all"`), `unique`, `log`, `key` and
`title`. Expressions are DPML's grammar (`lib/records/expr.js`, unchanged from
2.4), with `#name` naming a collection.

### The gesture contract

`plan(model, gesture)` in `lib/records/core.js` is the whole contract. The page's
runtime, `lib/records/node.js` for agents and command lines, and any future
client call it, so no client has its own idea of what a change is.

| Gesture | Ops |
|---|---|
| type in a words field | `setText` on the field element (`setInner` when it holds markup) |
| set a value | `setAttr data-<field>` in its one form |
| tick a toggle | `setAttr` `""` or null |
| turn on a `one` toggle | `setAttr` on, and null on the record that had it, in one step |
| set a value that decides where the record sits | `setAttr`, then `move` into the container whose `where` holds |
| add | `insert` the template filled in, an id on every element |
| remove | `remove` |
| reorder | `move` |
| drag to another group | `setAttr` the group's values, then `move` |
| any change to a collection with a `log` | the change, then `insert` a log record (what, at, who, why) |
| a change that breaks a rule that held | nothing; the rule's words are shown |

### Many writers

A host that knows nothing of records forks any write to an element another open
tab has touched. On Marble's own host that turned a phone marking a card done,
after a laptop had edited it, into a "Yours / The new one" fork. Records say
which of those writes are clashes (`lib/records/merge.js`), and the host now
leaves the rest out of its clash test.

| Two writers at once | The file comes to hold |
|---|---|
| set the same scalar field | the value that reached the host last |
| move the same record | the move that reached the host last |
| add records | both |
| change one list field | both lists merged as sets (`mergeList`), where the host knows the base |
| type in the same words field | a clash: the host's text merge, or a fork |
| remove a record another changed | a clash: a fork |

### Versions

A file may name the version it was written for with
`<meta name="marble" content="records 1">`. Versions only add, as in DPML §15:
a later version may add types, settings, gestures and functions, and may give
something a new name only if the old one is still read.

## Layer 3: parts

A person can pick any element of a Marble app, a figure, one row of a table, a
number in a sentence or a whole answer, copy it, and paste it into another app.
What lands is the element itself, still working: at the values it had, its
buttons doing what they did, saving into the file it now sits in, and looking
the way it looked. Nobody had to mark it as copyable first.

A widget made of its own script and style cannot do this. Only its author can
say where it begins and ends, because what the script touches and reads is
written in its code, and nothing can read that back out. A widget that keeps its
data in a database of its own carries the program but not the data: the paste
starts empty, or on the same site shares the original's data. That database
lives in one browser, so a phone sees nothing and an agent reading the file sees
nothing. Two copies on one page share globals and fight, and a pasted
`<script>` does not run; making it run means running someone else's code with
the page's access. Marble can copy any element because every value, every name a
formula reads and every gesture is declared on the elements, so what a selection
needs can be worked out when it is copied.

Three things make that work: a part is a scope, a part can keep values of its
own, and the scripts a part runs keep four rules. Copying and pasting are then
two functions over the file (`lib/records/parts.js`), and the page's runtime
wires them to the clipboard.

### A part is a scope

`data-marble-part="name"` on any element makes it a part. Names are looked up
in the part they are written in first, then in the parts around it, then on the
page: collection names, schema names, `#name` in an expression, a ref's `of`, a
log. A part is also a wall. No record or collection outside it owns anything
inside it, so a record pasted into the middle of another app's list does not
join that list.

That is what keeps two pasted copies apart. Before parts, collections were found
by name across the whole file, so pasting one checklist twice into a note made
one list holding both sets of rows, and the checker reported two schemas of one
name. Now each copy is its own list. A file with no parts is one part, the page,
so every app written before parts reads exactly as it did. From outside, a
collection inside a part is named by its path (`trip/tasks`, or `trip@<id>/tasks`
when one part sits beside another of the same name), and that is the name
`records.js read` prints and a gesture may use.

### What a part keeps of its own

The `data-*` attributes on a part element are the part's own values, the way
they are a record's. An unnamed schema inside the part types them:

```html
<figure data-marble-part="heat-loop" data-marble-kind="loop@1" data-air="-25" data-stage="3">
  <p>Outside air <output data-marble-calc="air"></output> °C</p>
  <button data-marble-do="set stage=2">Stage 2</button>
  <script type="application/json" data-marble-schema>
    {"fields": {"air": {"type": "number", "min": -40, "max": 20},
                "stage": {"type": "choice", "options": ["1", "2", "3", "4"]}}}
  </script>
</figure>
```

The part reads, checks and changes like one record. `data-marble-bind`,
`data-marble-show`, `data-marble-do` and `data-marble-calc` inside it, outside
any record, read its values. Setting one is the same gesture with the same op
(`setAttr data-air` on the part) and the same refusal when a value is out of
range. Each value has one home here too. A part that kept its state as one JSON
blob (`data-state='{"air":-25,"stage":3}'`) would make two people changing the
temperature and the stage at once lose one of the changes, undo both together,
and leave nothing for the checker to read.

### Kinds: scripts that stay copyable

Some parts need more than the declared affordances can say, like a figure that
redraws as the air gets colder. Those parts run a kind: a script kept in the file
under a name and a version, and used by name.

```html
<script type="marble/kind" data-marble-defines="loop@1">
  const layer = part.layer('div');
  for (const b of root.querySelectorAll('[data-step]'))
    b.addEventListener('click', () => part.set('air', part.get('air') + Number(b.dataset.step)));
  part.on(() => { layer.innerHTML = `<svg …><circle cx="${50 + part.get('air')}" …/></svg>`; });
</script>
```

The runtime runs the body once for each element with
`data-marble-kind="loop@1"`, handing it that element as `root` and a `part`:

| `part.` | does |
|---|---|
| `get(field)`, `values()` | reads the part's values, typed (numbers as numbers, toggles as true or false) |
| `set(field, value)`, `toggle(field)` | files the change through the gesture contract: the same ops, one undo step |
| `calc(expression)` | works out an expression in the part's scope |
| `on(fn)` | calls `fn` now and after every change, an undo, another tab or an agent |
| `layer(tag)` | a child of `root` the file never holds, to draw in |

A kind keeps four rules, so anything made with it can still be copied at any
level. Its state lives on elements, never in a store of its own: `part.set`
files it, and the checker warns on a kind that uses `localStorage`, `indexedDB`
or `fetch`. It works only inside the element it is handed: what it draws goes in
`part.layer()`, and the checker warns on `document` and `window`. It is kept by
name and version, so every copy on a page shares one; a name without a version
is an error, and two scripts that define one name and version differently are an
error too, because a changed kind needs a new number. What it reads from outside
its element comes through the part's own worked-out fields (a `calc` in its
schema), which is the dependency a copy can see and settle.

### Copying

`copyOut(model, el)` copies any element and works out what it leans on:

| What was picked | What the copy brings or settles |
|---|---|
| a record | arrives in a list of one: its container (without the other records), its seed and its schema |
| something inside a record or a part with values | keeps those values itself, as a part with its own fields and schema |
| a list | brings its schema and its seed if they sat elsewhere in the file |
| rows whose list is outside the selection | the element that holds them becomes their list |
| a nested list, without its parent record | its fields come from the parent's schema |
| an element using a kind | the kind's script, once |
| a worked-out value reading something left behind | written down as it read when copied, with `data-marble-settled` holding the expression it came from |
| a ref into a list left behind | the title it showed |
| a ref by id into a list the copy holds | the same ref by key, since the paste changes every id |
| a log left behind | dropped from the copy's schema, and the copy says its changes are not logged |

The test for settling is plain: the copy is read on its own, and anything that
would come out different there is written down. The copy reads the page as the
person sees it, so where they were looking (the stage a figure shows, the tab a
card is open on) becomes the copy's starting values. What only the page draws
stays behind. A copy carries no ids, and the paste mints new ones. Where it came
from is kept in `data-marble-copied-from` ("Heat pumps#k3x9"). Versions kept
inside a part, in `<template data-marble-versions>`, travel with it unless the
copy is made with `history: false`.

In a page, the copy also carries the part's look. Every style rule in the page
that reaches an element of the copy is cut down to the shortest ending of its
selector that still picks out exactly the same elements inside the copy, padded
back to the specificity it had (`:not(.marble-none)` adds a class's weight and
matches everything), and written into one `<style data-marble-look>@scope { … }</style>`
as the part's first child, so it holds for the part and nothing else. Tokens stay
the receiving page's: `var(--ink)` becomes `var(--ink, #1d2430)`, so a page with
its own `--ink` draws the part in its palette, and one without falls back to the
colour it had. What the part inherited from around it (font, colour, line
height) is written on `:scope`, and the `@keyframes` and `@font-face` it uses come
along.

### Pasting

`pasteIn(model, html, { parent, before })` pastes a part as one insert with a
fresh id on every element, so one undo takes the whole part out. A kind the page
already defines the same way is not added twice. One it defines differently is
kept and reported, and the checker says a new version needs a new number.

The file carries everything it runs. An agent pasting into a file with
`paste(source, html, at)` (or `records.js paste`) adds the records runtime as
`<script data-marble-runtime="records@1">` when the file has none and the part
needs one. In a page that carries the runtime, a person picks any element with
⌥-click (again to take the element around it, Esc to let go), or selects all of
an element's words, and copies. Both clipboard flavours hold the part's markup,
so pasted into a code file or an email it arrives as markup, which opens as the
part again in any page with the runtime. Pasting into a place marked
`data-marble-paste`, or into a page's only such place, lands the part after the
block the caret is in.

### Checking a paste

A part can carry code: a kind's script, a button that starts an agent, or
markup that runs script by itself. So a paste is checked before it lands, unless
it is a copy the owner made on this drive and they have left the check off for
their own copies, which is the default.

| What the check finds | What happens |
|---|---|
| anything that would run by itself: an inline `on…` handler (the seed's too), a `javascript:` or `data:text/html` link, a `<script>` that is not a kind or JSON, `<iframe>`, `<object>`, `<embed>`, `<base>`, `<meta>`, `<link>`, a form's `action`, an `@import` or CSS expression | taken out, and the page says how many things were left out |
| a kind | kept as `type="marble/kind-held"`, which nothing runs |
| a button that starts an agent, and its schedule | kept as `data-marble-held-run` and `data-marble-held-on` |
| a picture, media or CSS `url()` on another site | reported by site, and kept |

A kind the page already runs, word for word, is the page's own code, so the
pasted copy uses that one and nothing is held. A part that holds something says
so on itself, page-only, with what it brings, including the words a held agent
button would hand an agent, and one press that allows it. Allowing is a change to
the file: the held script becomes a kind again and the held attributes get their
names back, as one undo step, so it is still allowed after a reload. The checker
reports a held kind (`kind-held`) rather than a missing one.

Whose copy it is comes from the copy itself: the runtime keeps a hash of each
copy made on a page of this drive (this browser, the last week), and a paste
that matches one is the owner's. A copy edited by hand, made in another drive or
on another device is checked. `marbleRecords.checkOwnCopies(true)` checks the
owner's copies too; a host can set it for the owner instead
(`window.marble.settings.paste.own`). An agent's `paste` is checked unless it
passes `trust: 'trust'` (`records.js paste --trust`), and `records.js inspect`
reports what a part would bring without pasting it.

### What parts do not do yet

A page that does not carry the records runtime takes a paste through its
host's own tools. `lib/records/marble-parts.js` is the same copy and paste
without the runtime: it wires nothing and starts nothing, and gives
`window.marbleParts` (`copy`, `paste`, `inspect`). A host loads it when someone
copies or pastes, and a paste that needs the runtime adds it to the file and
starts it, so the host still injects no affordance and the file still carries
everything it runs. Marble Drive does this; Marble's own host does not yet. A page's own bare selectors (`p`,
`button`) still reach into a pasted part wherever the part's own rules do not set
the same property. The host's history of a part is not written into the part
when it is copied; versions travel only when they are already inside it.

Within one person's drive the check is enough. Among many people it is not. An
allowed kind runs with the page's full access; "works only inside its element" is
a warning, not a wall. Whose copy it is rests on a hash in one browser, not on who
made it. And the words in a part can still be written to steer an agent that
reads them later, which no check of markup can catch. A community needs parts
signed by their authors, kinds that run in a sandbox with only the part's API
(a worker, drawing through the layer), allow-lists of kinds vetted by hash, and
agents that read pasted words as data rather than instructions. And
behaviour a page's own scripts give an element does not travel. Only what
records declare and what kinds do comes with a copy, which is the reason for the
four rules.

## Checks that need no person

A stronger agent makes more attempts, and more attempts are only worth something
when each can be checked cheaply. The language gives an agent four checks that
cost no model call.

`validate` reads a file and reports two kinds of finding. Errors are what only
an author writes wrong: a value not in its one form, a field kept in the wrong
place, a worked-out value written down, a name that points at nothing. Warnings
are what use can bring, such as a rule broken by a merge. `change(source,
gesture)` plans a gesture against a file and returns the ops, their inverse and
the file they make. It lands nothing, so an agent can try a change and check the
result first. `node scripts/records.js read|check|plan <file>` does the same from
a command line, and `records.js copy <file> <id>` and `records.js paste <file>
<parent-id>` copy any element out of a file as a part and paste one in, reporting
what came along and what was settled; the copy's own `check` comes back with it.
`rewriteOps` tells an agent whether its rewrite of a
file kept each part's identity. And `test/records-browser.test.js` drives a real
page on Marble's own host to show that gestures in two looks, on a desk and on a
phone, and from an agent outside any page, all file the same ops.

## What was measured

Each claim below has a test in this repo, or was measured by a bench that is not part of
it (those rows say "bench").

| Claim | Where | Result (10 December 2026) |
|---|---|---|
| the core reads, plans, refuses and undoes as the contract says | `test/records-core.test.js` | 10 tests pass |
| two looks, two devices and an agent agree on one file; a whole-file rewrite keeps every id; typed words undo | `test/records-browser.test.js` | passes on Marble's own host |
| parts: names inside a part first; two pasted copies stay two lists; a part's own values checked and changed by the contract; copy brings or settles what it leans on; kinds carried once and checked | `test/records-parts.test.js` | 12 tests pass (11 December), including a paste checked for handlers, scripts, `javascript:` links, frames, imports, held kinds and held agent buttons |
| a working figure copied from one page and pasted into another keeps its look (radius, padding, type, caption colour), values and behaviour, saves to the new file, survives a reload; ⌥-click, copy and paste work from the keyboard; one list pasted twice stays two lists; a part from elsewhere lands with nothing running, says what it brings, and runs once allowed, also after a reload | `test/records-parts-browser.test.js` | passes on Marble's own host (11 December) |
| a copied element looks the same where it is pasted | bench (copy-look) | 20 real documents, 250 elements copied at three depths, 10,208 elements compared on 39 computed properties. Pasted into a blank page: 93.4% identical, 75% of copied roots; with the look left out, 0%. No copy threw or failed its own check; a copy takes 6 ms and is 8 KB on average. Pasted into a page with its own styles: 56%, mostly because that page's tokens (`--ink`, `--line`) win, as they are meant to. What does not travel is mainly looks that hang on `marble-` classes a page's script toggles (294 of 731 rules in one app), which are page-only by design |
| nothing else in Marble broke | `npm run test:unit` | 265 of 265 run pass (11 December, with the parts tests) |
| the host finds elements again after a rewrite | bench (identity) | 40 real documents, 9 kinds of rewrite: 89–100% of ids back, at most 9% put on the wrong element; ops reproduce the rewrite in 355 of 360 |
| a person's change in a model-written app survives a reload | bench (agree) | Opus 5.5 writing: records 100% (128/128), floor alone 60% (47/78); Sonnet 5.5: 100% (130/130) and 59% (56/95) |
| one undo takes it back | same | Opus: 99% and 59%; Sonnet: 100% and 60% |
| an outside agent's change shows in the app | same | Opus: 100% and 98%; Sonnet: 97% and 92% |
| two agents asked for one change leave the same file | same | Opus: 99% and 99%; Sonnet: 100% and 99% |
| what an outside agent reads to make a change | same | about 1,600 characters for a records app, 14,000–19,000 for a floor app |
| existing apps can be lifted into records | bench (lift) | 4 of 5 existing apps passed every check; the fifth (a toggle kept as `"1"` that its own script counts) was caught by the check on the words the page shows |

The two rows where records and the floor come out level are the ones the
bitter lesson predicts: today's models edit a plain file well from outside. What
they do not do on their own is make every control in an app they write save and
undo its change, and that is the work records take off them.

## Rerunning it with the next model

The bitter lesson predicts which parts of a language lose value as models
improve, so the language should be measured against free writing with every new
model. Three commands do it, and the bench skips whatever is already done, so a
run can stop and go on:

```sh
node scripts/build-records.js
SLOTS=off WRITER=claude-opus-5-5 AGENT=claude-sonnet-5-5 RUNS=3 \
  node bench/language/agree.mjs ~/.cache/marble-language/agree-<model> all
node bench/language/identity.mjs "<a drive folder>" identity.json 40
```

bench (lift) asks a model to declare the records of existing apps
and checks the result the same way.

If the floor condition catches up with records on "a person's change survives
reload" and "one undo takes it back", models have learned to keep those promises
on their own, and the records layer is buying only agreement. If it also catches
up on "two agents make the same change", agreement has come from somewhere other
than the language, and the language should shrink to what still makes a
difference.
