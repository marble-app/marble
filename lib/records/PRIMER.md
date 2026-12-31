# Writing a Marble app

A Marble app is one HTML file, and the file is the app's state. Each element that
means something to a person says what it is in one attribute, `data-marble-part`:
its kind, the values it holds, what must stay true of it, and what can be done to
it. From that the page saves, undoes, checks, syncs, selects, copies, moves and
fits every element without any code of yours. The look is entirely up to you.

## A whole app

```html
<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>December bills</title>
  <style>
    ul { list-style: none; padding: 0; }
    .bill { display: flex; gap: 12px; align-items: baseline; padding: 8px; border-bottom: 1px solid #ddd; }
    .bill .title { flex: 1; }
    .bill[data-settled] .title { opacity: .5; }
  </style>
</head>
<body>
<main data-marble-part="home {
        name: words;
        budget: money, currency USD, default 2200;
        people: list of person;
        bills: list of bill;
        spent: calc(sum(bills.amount));
        left: calc(budget - spent);
        must: spent <= budget 'That is more than you set aside this month'
      }" data-budget="2200">
  <h1 data-marble-field="name">December bills</h1>
  <p>Spent <output data-marble-field="spent"></output>,
     <output data-marble-field="left"></output> left of
     <input type="number" data-marble-field="budget" aria-label="Budget"></p>

  <ul data-marble-field="people">
    <li data-marble-part="person { name: words, required; paid: calc(sum(bills.amount where paid-by = parent.key)) }" data-marble-key="maya">
      <b data-marble-field="name">Maya</b> paid <output data-marble-field="paid"></output></li>
    <template><li data-marble-part="person { name: words, required; paid: calc(sum(bills.amount where paid-by = parent.key)) }">
      <b data-marble-field="name"></b> paid <output data-marble-field="paid"></output></li></template>
  </ul>

  <ul data-marble-field="bills">
    <li class="bill" data-marble-part="bill { title: words, required; amount: money, currency USD, min 0; paid-by: ref person; kind: rent | utilities | food; settled: yes/no; do settle: settled = yes when amount > 0 }"
        data-amount="1850" data-paid-by="maya" data-kind="rent" data-marble-fit="full compact line">
      <span class="title" data-marble-field="title" data-marble-hold="firm">Rent</span>
      <select data-marble-field="kind" data-marble-hold="yield"></select>
      <input type="number" data-marble-field="amount">
      <button data-marble-do="settle">Settle</button>
      <button data-marble-do="remove" data-marble-hold="yield">Remove</button>
    </li>
    <template><li class="bill" data-marble-part="bill { title: words, required; amount: money, currency USD, min 0; paid-by: ref person; kind: rent | utilities | food; settled: yes/no; do settle: settled = yes when amount > 0 }" data-marble-fit="full compact line">
      <span class="title" data-marble-field="title" data-marble-hold="firm"></span>
      <select data-marble-field="kind" data-marble-hold="yield"></select>
      <input type="number" data-marble-field="amount">
      <button data-marble-do="settle">Settle</button>
      <button data-marble-do="remove" data-marble-hold="yield">Remove</button>
    </li></template>
  </ul>
  <button data-marble-do="add bills">Add a bill</button>
</main>
</body>
</html>
```

Write no script for any of this. `marble parts runtime <file>` puts the page's
runtime in the file, where nobody has done it for you.

## Saying what an element is

`data-marble-part="kind { line; line; … }"`. A kind is a lowercase word. Every
part carries its declaration in full, every item of a list and the template
included, word for word the same. That is what lets any one of them be copied
into another app and still work.

A line is one of these:

| Line | Says |
|---|---|
| `title: words` | a value and its type |
| `left: calc(budget - spent)` | a value worked out from others, never saved |
| `must: spent <= budget 'That is more than you set aside this month'` | what must stay true, and what a person is told when a change is refused |
| `do settle: settled = yes, settled-on = today when amount > 0` | an act: values set together, and when it can be done |

Types: `words`, `rich` (words that may hold `b i a code`), `code`, `number`,
`money`, `percent`, `rating`, `date`, `time`, `datetime`, `month`, `dates`,
`yes/no`, `tags`, `person`, `email`, `url`, `color`, `place`, `string`, `image`,
`file`, a choice written as its options (`to-do | doing | done`, quoted when an
option has a space: `'In review'`), `ref person` or `refs person` (points at
items of that kind), and `list of bill`.

Settings follow a comma: `min 0`, `max 10`, `1 to 4`, `step 5`, `currency USD`,
`default 1` (also `default today`, `default me`), `required`, `locked` (only an
act may change it), `only one` (at most one item has this yes/no on), and a label
in quotes. A choice starts at its first option.

## Where a value is kept

- `words`, `rich` and `code` are the text of an element with that
  `data-marble-field`, inside the part.
- Everything else is one attribute on the part element: `amount` is
  `data-amount="120"`. Write it plainly: `120.5`, `2026-05-02`, `09:30`,
  `45` for 45%. Never write `$120` or `May 2` in the file.
- `yes/no` is `data-settled=""` for yes and no attribute for no.
- A choice is the option as written; `'In review'` is kept as `in-review`.
- A `ref` holds the other item's `data-marble-key`. Give items that are pointed
  at a key.

## Showing and changing a value

`data-marble-field="amount"` does what suits the element it is on:

- an `input`, `select` or `textarea` shows the value and changes it. A `select`
  left empty fills itself with the options, or with the items a `ref` can point
  at. Use `type="checkbox"` for yes/no, and `type="range"`, `date`, `number`.
- a heading, `span`, `p` or `b` with a `words` field holds the words, and
  people type into it.
- a `ul`, `div`, `tbody` or `g` with a `list of` field holds the items. Give it a
  `<template>` with one empty item. A list shown in several places filters:
  `data-marble-field="tasks where status = doing"`; an item moves between them
  as its value changes, and dragging it between them sets the value. A filter that
  reads the page around it hides what does not match, so a search box is
  `find: string, look`, an `input` for it, and `data-marble-field="papers where title contains find"`.
- an `output` (or any other element) is drawn: `$120`, `May 2`, a ref's name. It
  may be an expression: `data-marble-field="count(tasks where not done)"`. Leave
  its content empty in the file.

`data-marble-when="view = notes"` shows an element only while that holds: tabs, steps,
"nothing here yet". Declare `view: list | notes, look`. No script hides anything.

`data-marble-do` on a button: `add bills`, `add bills kind=food`, `remove`,
`set stage=2`, `toggle settled`, `cycle split 1 2`, `up`, `down`, `undo`, `redo`,
`show changes`, `show fields`, or an act by its name (`settle`).

Expressions: `+ - * /`, `=`, `!=`, `<`, `<=`, `and`, `or`, `not`, `if(c, a, b)`,
`round(x, 1)`, `min(a, b)`, `max(a, b)`, `days(due)`, `today`, `has(tags, "x")`,
`title contains find`, `count(bills)`, `sum(bills.amount where settled)`,
`avg`, `min`, `max` of a list. A name is looked for on the part, then on the
parts around it. Spaces only separate words: put `and`, `=` or `contains` between two
names. Inside a list's `where`, a name is the item's own and
`parent.name` is the asking part's. `paid-by.name` reads through a ref.

## Selecting

People select by dragging, and what they get is things: words within one line,
then the item, several items, the list, the part. ⌥-click takes the one thing under
the pointer, and again what holds it: a cell, its row, the table, the section its
heading begins, the part. Whatever can be seen can be held, declared
or not, as long as it is there in the markup:

- one element round all of a thing: a card holds its picture, words and links;
- words in an element of their own, never loose beside boxes;
- a row of a grid is an element holding its cells (`grid-column: 1 / -1; display: grid;
  grid-template-columns: subgrid`), and a heading with what is under it a `<section>`;
- a heading or an `aria-label` in each group, which is what it is called;
- in a drawing, a `<g>` with a `<title>` for each bar, dot or label;
- nothing worth holding drawn only by CSS (a background picture, `::before`).

Say so when an element means something else by a drag:

- `data-marble-select="along x"` or `"along y"` on a timeline or an axis;
- `"box"` on a canvas or a scatter of items, `"cells"` on a grid;
- `"whole"` on what makes no sense in pieces (a chart, a figure);
- `"none"` on what is not content.

A page can answer to it: `document.addEventListener('marble:select', (e) => …)`,
where `e.detail` has `what` ("2 bills"), `path` and `things` with their values,
or is null. A drag along a line also has a `span` (`from` and `to`, 0 to 1), with no
`things` when that stretch is empty, so a calendar can offer to book a free hour.

## What gives way

A part may be put anywhere at any width, so say what matters instead of
breakpoints. `data-marble-hold="yield"` gives way first, `"firm"` last, `"fixed"`
never. `data-marble-fit="full compact line"` lists the forms a part or an item can
take. In compact form the pieces that yield are gone; on one line only what holds
firm stays. Style a form with `[data-marble-form="compact"]`. Never write
`data-marble-form` in the file.

What nobody said anything about has to fit too. Write layouts that fold by
themselves: `repeat(auto-fit, minmax(min(100%, 12rem), 1fr))`, `flex-wrap: wrap`,
`max-width: 100%`. No width `@media`, no fixed pixel widths, no margin kept empty
for something else. Where a layout must change shape, put
`container-type: inline-size` on what holds it and ask with `@container`, so the
answer is right in any column and goes along when the element is copied. Under
that is a net, and it needs nothing written: whatever in a part is too wide or too
tight for its place is eased. A row wraps, a grid has fewer columns, a table's rows
become blocks with its `<th>`s beside the values, a week or a drawing keeps its
shape and scrolls. A row with `overflow-x: auto` is left to scroll, and a part with
`data-marble-hold="fixed"` is left alone. Never write `data-marble-eased` in the file.

A part alone in a tile or a pane fits its height too. Mark what must stay `data-marble-hold="firm"`
and what may go `"yield"`. For words, `data-marble-fit="tight"` suits a chat bubble and `"fill"` a
headline. A preview of three lines is CSS (`-webkit-line-clamp`).

## Copies and links

Copy with `marbleRecords.copy` or `marble parts copy`, never by hand: it brings what the element
reads. A copy stands alone. To keep it the same thing as the original, copy with a link, which writes
`data-marble-link="with Home bills#rent"` on the part. `with` goes both ways, `from` only follows, `was`
lets go. A value that differs says so in the declaration: `spent: money, from Home bills#home.spent`, or
`note: words, own`. Never write `data-marble-seen` or `data-marble-both`.

## Rows in a file

Do not paste a large dataset into a page. Name it, and ask about it:
`rides: list of ride, from 'rides.csv' where borough = parent.borough, by fare down, keep 20`.
`count(rides)` and `avg(rides.fare)` are worked out over every row that passes. Put a `<template>`
for a row in the list element and no rows.

## Answers that are parts

In a conversation, put a part in the answer as HTML, between paragraphs, when the
person could use it, not only read it: a figure they can change, a choice they
can make, a small table they can fill. Declare it like any part, make it small,
and give it the values you mean. It is live where the answer lands, keeps what is
done to it, and can be dragged into the words or copied into a document.

```html
<aside data-marble-part="split { people: number, 1 to 8; total: money, currency USD; each: calc(total / people) }" data-people="2" data-total="120">
  Between <input type="number" data-marble-field="people"> people, each pays <output data-marble-field="each"></output>.
</aside>
```

## When you need a script

For a drawing or gesture the language has no word for, change values only with
`marbleRecords.do({ do: 'set', record: el, field: 'x', value: 120 })` (also `add`
with `collection` and `values`, `remove`, `move` with `before`), read them with
`marbleRecords.table()`, and redraw in `marbleRecords.on(fn)`. Put what you draw
in an element marked `data-marble-transient`.

## Other people

Nothing to write. What others change is drawn where it lands, two answers to one thing are
both kept on the element in `data-marble-both` and offered there, and ⌥P has the rest: whose
changes are shown, keeping yours to yourself, and working on a part. Leave a
`data-marble-both` you find in a file for the people to settle, unless they ask you to: then
set the value they want and take that entry out. To put the controls on the page, use
`data-marble-do="show people"`, `"keep mine"`, `"share"`, `"use everyone's"` or
`"pick an area"`. Your own changes are signed with the name you give (`--as claude`). A tool that
says a change was offered has not failed: somebody is working on that part and will decide.

## Adding a feature

Build it out of what a person using the page could change afterwards. A tip on
every bill is a line in the declaration and a control, not a script:

```sh
marble parts do <address> '{"do":"declare","kind":"bill","line":"tip: money, min 0"}' --as claude
```

That is the same change the page's own ⌥E panel makes, so the person can rename
it, remove it or take it back without you. Prefer, in this order: a field, a
`calc`, a rule, an act with a button, and a script only for what none of these can
say. Send one feature as one batch with a `--note` saying what it is, because that
is the line they will see in the list of changes (⌥H) beside Take back.

## Don't

- keep state in a variable, `localStorage` or a hidden JSON script;
- write a drawn or worked-out value into the file;
- leave the declaration off some items of a list, or let two items of a kind
  declare different things;
- put a `data-*` attribute on a part that it does not declare. Use a class for
  looks;
- write a button that does nothing, or a field name the part does not declare;
- write your own code for saving, undo, dragging, selecting, copying or resizing.
