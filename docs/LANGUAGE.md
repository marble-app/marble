# Marble 0.5: the language

In Marble, everything an element is lives on that element. Its values and
their types, the rules they must keep and the things that can be done to it are
written in its own tag, in the HTML of the page. So are how it is selected and
what gives way when it is squeezed. Because nothing about it is kept anywhere
else, any element can be saved, undone, versioned, merged, copied, moved or
resized by itself, on any page, and an app is only a larger element made of
smaller ones.

Version 0.4 is the first in which the element says all of this itself. In 0.3 a
list's schema was a JSON script elsewhere in the page, selecting was the
browser's text selection, only the whole file had versions, and layout was left
to each app. Pages written for 0.3 still run ([LANGUAGE-1.md](LANGUAGE-1.md)).

The first half of this document is the language, for a person or a model writing
a page. The second half is what a runtime and a host must do to keep its
promises.

## What a page gets

These hold for every page written in the language, without code in the page.

| Promise | On an ordinary day |
|---|---|
| 1. State is managed for you | You tick milk on the shopping list and close the tab. Tomorrow it is still ticked. |
| 2. The app is local first | There is no signal in the store and the list still works. What you ticked is sent when you are back online. |
| 3. Everything is versioned | Someone changed the electricity bill. You can see what it said before, and who changed it. |
| 4. People and agents can work together | You add eggs at home while your roommate ticks milk in the store. The list has both. |
| 5. State and versions belong to each element | You put the rent back to what it was yesterday, and the other bills stay as they are. |
| 6. Every element is responsive | On a phone the shopping list drops the aisle and the price, and keeps what to buy. |
| 7. Text makes room for UI, live | You drag the ingredients next to the step you are cooking, and the words move out of the way. |
| 8. UI can be copied and pasted | You copy three ingredients out of a recipe, and in your shopping list they are items you can tick. |
| 9. Each UI decides what selecting means | You drag from 1 to 3 on a calendar and hold those two hours, not the words between them. |
| 10. Answers in a chat are working UI | You ask how much to save each month, and the answer has numbers you can change. |
| 11. People and agents change it the same way | An agent gave every bill a tip and you do not want it. You take that one change back, and the rent you paid since stays paid. Next week you add a due date to every bill yourself. |

This is what each one asks of the page, and what keeps it:

| Promise | What the page writes | What keeps it | Checked by |
|---|---|---|---|
| 1. State | `data-marble-part`, `data-marble-field` | one change is one op on the element that holds the value | `language-browser` 1 |
| 2. Local first | nothing | the file carries its data, its rules and its runtime; edits made with no host wait in the browser | `language-browser` 2 |
| 3. Versions | nothing | the host keeps the document before each change, with who made it | `ledger` |
| 4. Together | nothing | every batch of edits has a number and is merged with what its sender had not seen; two answers to one question are both kept on the element | `language-browser` 4, `ledger`, `both`, and the `people-` tests |
| 5. Each element | nothing | an element's versions are the moments its own part of the file changed; going back is an edit to that element alone | `language-browser` 5 |
| 6. Responsive | `data-marble-hold`, `data-marble-fit` | the page measures each part where it sits and takes room from what matters least; everything else that does not fit is eased | `language-browser` 6, `each-fits` |
| 7. Words make room | nothing | a part dragged through words has the lines beside it wrap at every frame, and the drop is an edit | `language-browser` 7 |
| 8. Copy and paste | nothing | a copy is the element's own markup with what it leans on settled into it | `language-browser` 8 |
| 9. Selecting | `data-marble-select`, or nothing | a drag holds words, a value, an item, a list or a part, by where its ends are | `language-browser` 9 |
| 10. Answers | a part in the answer | the answer is checked and filed like any edit, and keeps what is done in it | `language-browser` 10 |
| 11. One way to change it | nothing | what a person does, what an agent does and what a part *is* are all ops in one numbered list, and any one of them can be taken back | `changes`, `panels`, `shape`, `unsaved` |

The numbers in the last column are the names of the tests in
`test/language-browser.test.js`, which drive a real browser against Marble's own
host. `test/ledger.test.js` covers the host by itself and
`test/language.test.js` the rules with no browser.

## A part

Two roommates keep their bills on one page. This is the rent:

```html
<li data-marble-part="bill {
      title: words, required;
      amount: money, currency USD, min 0;
      split: number, 1 to 6, default 2;
      settled: yes/no;
      each: calc(amount / split);
      must: amount <= 2500 'Check the amount. No bill here is over $2,500';
      do settle: settled = yes when amount > 0
    }" data-amount="1850" data-split="2">
  <span data-marble-field="title">Rent</span>
  <output data-marble-field="each"></output> each
  <input type="number" data-marble-field="amount">
  <button data-marble-do="settle">Settle</button>
</li>
```

`data-marble-part` holds the element's kind and its declaration. A kind is a
lowercase word. The declaration is a list of lines separated by semicolons, and
each line is one of four things: a value with its type, a value worked out from
others, something that must stay true, or an act.

Every part carries its declaration in full, including each item of a list and
the template new items are made from. This repeats text, and it is deliberate.
An item that relied on its list to say what it is would stop working the moment
it was dragged into a document. The checker reports items of one kind that
disagree.

What a kind of part has is changed for all of them at once, by the `declare`
gesture. A person, a script and an agent make the same one:

```js
marbleRecords.do({ do: 'declare', kind: 'bill', line: 'tip: money, min 0' })
marbleRecords.do({ do: 'declare', kind: 'bill', remove: 'tip' })
```

```sh
marble parts do <file or address> '{"do":"declare","kind":"bill","line":"tip: money, min 0"}'
```

It is one step: the line on every bill and in the template, and a control on each
to fill it in with (`show: false` leaves that to you). A line that is there
already is replaced by one of the same name. Values already kept are put in the
new type's form. It is refused, in words, when a value cannot be read the new way
or when something else still reads the line being removed. In the page, ⌥E or a
button with `data-marble-do="show fields"` opens a panel that does this.
`marble parts declare <file> "bill { … }"` sets the whole declaration and touches
nothing else.

A part inside a list is an item of that list. A part anywhere else stands alone.
Both are read and changed the same way, and parts nest to any depth. A part is
also a wall: names are looked for inside it first and then in the parts around
it, so two copies of one checklist on a page stay two checklists.

### Types

| Type | Kept in the file as |
|---|---|
| `words`, `rich`, `code` | the text of an element in the part that has that `data-marble-field`; `rich` may hold `b i a code` |
| `number`, `money`, `percent`, `rating` | `data-amount="1234.5"`; 45% is `45` |
| `date`, `time`, `datetime`, `month` | `2026-05-02`, `09:30`, `2026-05-02T09:30`, `2026-05` |
| `duration` | a length of time as it is read: `data-length="3:42"` |
| `yes/no` | the attribute present and empty for yes, absent for no |
| `to-do \| doing \| 'In review'` | one option; a quoted one is kept as `in-review` |
| `ref person`, `refs person` | the `data-marble-key` of the item pointed at; `ref player where side = batting` offers only those |
| `tags`, `dates` | values separated by spaces |
| `any of mon \| tue \| wed` | the ones that hold, separated by spaces; `toggle days=tue` puts one in or takes it out |
| `person`, `email`, `url`, `string`, `color`, `place` | the words, `#3a6ea5`, `32.88,-117.23` |
| `image`, `file` | the `src` or `href` of the element with that field |
| `list of bill` | the element with that field, holding the items; `list of para \| table` holds several kinds, and `kind` is which one an item is |
| `calc(…)` | nothing: it is worked out each time it is drawn |

Settings follow the type, separated by commas: `min 0`, `max 10`, `1 to 4`,
`step 5`, `currency USD`, `default 1`, or `default lasts` (what another value of the part is, until this one is set), `required`, `locked` (only an act may
change it), `only one` (at most one item in the list has it on), `look` (where a
person is looking: it is kept, and undo passes over it), `latest` (where a song is, which slide is
up: of two changes made at once the last is right), `locked when paid`, `or none` (a choice that may
be empty), `short` (`12.4K`, and `4 h 29 min` for a length of time), `places 1`, `signed` (`+3`), and a label in quotes. A limit may be another value
(`qty: number, min 0, max stock`), two times (`start: time, 08:30 to 17:30, step 5`), or two days
(`start: date, opens to closes`, where the ends are other values). A choice
starts at its first option unless it says otherwise.

A value has one home and one written form. The file never holds `$1,850` or
`May 2`; those are drawn. This is why two devices and three agents that make the
same change write the same bytes.

### Showing and changing values

`data-marble-field` says which value an element carries, and the element's tag
says how. A control shows the value and changes it. An element with a `words`
field holds the words and takes typing. An element with a list field holds the
items. Anything else, an `<output>` by habit, is drawn and may give an expression:
`data-marble-field="count(bills where not settled)"`.

One list may be shown in several places, each with a filter. A job search has a
column for each stage, such as
`data-marble-field="applications where stage = interviewing"`, and an application
sits in the column whose filter holds for it. Changing its stage moves it, and
with `data-marble-drag` on the columns, dragging it to another one changes its stage. A place with no filter takes the items no other place
is for. Where nothing an item could be given makes a filter hold (`hours > 5`),
the drop is refused and the page says what the place is for.

A filter that reads the page around the list is a question, and the items that do not
answer it are out of sight until they do. A search box is a value and a list that asks
about it:

```html
<section data-marble-part="library { find: string, look; papers: list of paper }">
  <input data-marble-field="find">
  <ul data-marble-field="papers where title contains find">…</ul>
  <p data-marble-when="count(papers where title contains find) = 0">Nothing has that in its title.</p>
</section>
```

`data-marble-when` shows any element only while something holds, which is all that tabs
and empty states need: `data-marble-when="view = notes"`. What is out of sight stays in
the file, and nothing about it is written there.

`data-marble-do` says what a button does: `add bills`, `add bills paid-by=maya`,
`remove`, `set stage=2`, `toggle settled`, `cycle split 1 2`, `up`, `down`, `undo`,
`redo`, `show changes`, `show fields`, or an act by name. A button whose act cannot be done now is dimmed and
carries the reason in `data-marble-cannot`, and pressing it says that reason.

A change that would break a `must` that held before is refused, and the person is
told the words the rule gives. A value nobody has given yet neither keeps a rule
nor breaks it: a bill with no amount is not over the limit, and the first amount
given is held to it. A rule can also ask for a value. With
`must: stage = applied or interview-on 'Set the interview date first'`, an
application cannot be moved on until it has a date. Several changes made as one step are held to the rules together. A part that arrives already breaking a rule stays
editable and is marked with `data-marble-broken`, because refusing every edit to
it would leave no way to mend it.

A `must` holds wherever the change is made, and is asked once, when all that a press does is done. `must: taken <= chairs` on a table stops a guest
being sat there, though it is the guest that would change. A new item is let in empty, to be
filled in, and is refused when it is given everything a rule asks about and breaks it.

A `must`, a `lock` and the `when` of an act are asked again when a change lands, because somebody else
may have got there first. An order that was placed keeps the two mugs it was placed with, and the person who
was adding a third at that moment is told that it has been placed. What they did is kept beside it, and can be
done after all once whatever stopped it is over.

### Saying it once

A kind is declared on one element, and the others of its kind may only name it
(`data-marble-part="task"`). That is for the person or the agent writing the page. `marble parts runtime` and
every copy write the declaration out on each of them, so that in a finished file any element still says by
itself what it is and what can be done to it.

The same goes for what is inside an item. What one looks like is written once, in the list's `<template>`, and an
item may say only what it is worth: its values as attributes and its words as its text.

```html
<main data-marble-part="home { bills: list of bill }">
  <ul data-marble-field="bills">
    <li data-marble-part="bill" data-amount="1850">Rent</li>
    <li data-marble-part="bill" data-amount="64.20" data-settled>Electricity</li>
    <template><li class="bill" data-marble-part="bill { title: words; amount: money; settled: yes/no }">
      <b data-marble-field="title"></b> <input type="number" data-marble-field="amount">
      <button data-marble-do="toggle settled">Settled</button></li></template>
  </ul>
</main>
```

`marble parts runtime` writes each one out, and so does a page that is opened with a short one in it, into the
file. After that the item holds everything it is, as it always has, and the template is only what makes the next
one. An item that has an inside of its own is left as it is.

Some of a list can have a name: `late: tasks where not done and due < today by due`. It is shown with
`data-marble-field="late"`, counted with `count(late)`, and read by other lines. `seats: rooms.seats` is every
seat of every room.

A place that says `each` is drawn once for every one there is of something. In the row the name is that one
and the list is only what belongs to it:

```html
<main data-marble-part="diary { first: date; last: date; events: list of event }" data-first="2026-11-02" data-last="2026-11-08">
  <ul data-marble-field="events"><template><li data-marble-part="event { title: words; day: date }"><b data-marble-field="title"></b></li></template></ul>
  <div data-marble-field="each day in events">
    <template><section>
      <h3><output data-marble-field="day as 'Friday 2 November'"></output> (<output data-marble-field="count(events)"></output>)</h3>
      <ul data-marble-field="events"><template><li data-marble-field="title"></li></template></ul>
      <button data-marble-do="add events day=day">Add</button>
    </section></template>
  </div>
</main>
```

It may count out days, times or numbers that nothing has yet: `each day in first to last`,
`each at in 09:00 to 17:00 step 30`, `each n in 1 to seats`. A row is a part of its own that only the page
draws, so a button in it, a copy of it and a drop on it all know which day it is.

`as` says how a value reads by writing one: `due as 'Fri 2 Nov' or 'No date'`, `as '3 h ago'`, `as '12.3K'`,
`as '.500'`, `as 'Open | Closed'`. The value in the file stays what it was.

### What writes itself

`finished: datetime, stamped when done` is the time `done` came to be so, whoever or whatever changed it,
and it is empty again when that stops. A `ref` or a `string` stamped is who did it. A clock is
`at: duration, runs while playing, max length`, or `left: duration, runs down while cooking`. The file holds
where it was and when it started (`data-at`, `data-at-since`), so everybody who has the page open reads the
same time, and nothing is written as it goes. Either may wait on other parts (`runs while count(cells where wrong) > 0`).

### What happens by itself

`on left = 0: finish` does the act `finish` when `left = 0` comes to be so.

```html
<main data-marble-part="timer { running: yes/no; left: duration, runs down while running; rounds: number; on left = 0: finish; do finish: rounds = rounds + 1, running = no, left = 25:00 }" data-left="25:00" data-rounds="0">
  <output data-marble-field="left"></output>
  <button data-marble-do="toggle running">Start</button>
</main>
```

Where somebody's change makes it so (the last box is ticked), the act is part of that change and is taken back with
it. Where time does, every page that is open works out the same act and the same result, so it counts once however
many are watching. If no page was open, the next one to open does it, and `now` in the act is the moment it was due.
An act whose test is still so afterwards is noted on the element (`data-marble-did`), and waits until the test has
stopped being so before it is done again. What was so already in the file as written is left alone.

### One for each, and the first of them

An act may add an item for each item of a list. A name in what it sets is that item's, then the part's own:

```html
<main data-marble-part="rota { people: list of person; jobs: list of job, one per who; week: date; do deal once: add jobs who=key on=week for each people where not away }" data-week="2027-01-04">
  <button data-marble-do="deal">Share them out</button>
  <ul data-marble-field="people"><template><li data-marble-part="person { name: words, required; away: yes/no; do leave: remove }"><b data-marble-field="name"></b></li></template></ul>
  <ul data-marble-field="jobs"><template><li data-marble-part="job { who: ref person; on: date }"><output data-marble-field="who"></output></li></template></ul>
</main>
```

`one per who` makes a second press add only what is missing. `remove` with nothing after it is the item itself.

| | |
|---|---|
| `count(each day in start to today where count(entries where on = parent.day) > 0)` | how many days have an entry. `step 7` counts weeks |
| `count(each who in turns)` | how many different people took a turn |
| `first(loads by due)`, `last(turns where who = key by at)` | the first or last one in an order said there |
| `first(queue where wants = type).who` | a value of the one that was found |
| `nickname or name or 'No name'` | the first of them there is |
| `courses by term`, with `terms: list of term, by starts` | a `ref` goes in the order of the list it points into; `by term.name` goes by name |
| `do book: … when paid 'Pay first' and seats > 0 'No seats left'` | each condition says its own reason, and the first that does not hold is the one shown |
| `count(liked-by)`, `has(liked-by, me)` | with `liked-by: tags` and `toggle liked-by=me`: each person once, whoever presses first |
| `overlaps(start, ends)` | in the `where` of a list: whether the item is on at the same time as this one. Only touching is not overlapping |
| `rank(points)`, `rank(time up)` | its place among the items of its list, the most first or the least first. Equal ones share a place |
| `next.time`, `previous.time`, `on-now = on-now.next` | the item below or above this one, or the one a `ref` points at |
| `count(queue) * 5:00`, `start + 30 min`, `today + 3 days` | lengths of time are multiplied, added and compared as such |
| `received - (lost or 0)` | a difference from nothing is nothing, unless nothing is said to be 0 |

### Whole apps

An item lives in one list. What shows it again somewhere else, such as the open message beside
an inbox or the songs up next, is a **view**: a place for a list or a `ref` whose
`<template>` is not a part. The page draws a row for each item, and a button or a box in the row
works on the item itself. Nothing about a view is written in the file.

```html
<main data-marble-part="inbox { selected: ref mail, look; draft: string, look; mails: list of mail }">
  <div data-marble-field="mails">
    <template><p data-marble-part="mail { subject: words, required; starred: yes/no }"><b data-marble-field="subject"></b></p></template>
  </div>
  <section data-marble-field="selected">
    <template><article><h2 data-marble-field="subject"></h2>
      <button data-marble-do="toggle starred">Star</button></article></template>
  </section>
</main>
```

A view goes through lists in lists by their path: `data-marble-field="rows.seats where mine by price"`.
A list, or a place for one, is kept in order with `by` and cut with `keep`:
`teams: list of team, by points down, by name`. `by sort` reads the order from a choice on the page.
A list that holds one of each says so: `stops: list of stop, one per place`, or `one per day and hour`.
A second one is refused, and two people who add the same one at once have added one.

A press can do several things, which are undone together: `add messages text=draft; set draft=none when draft`.
`add picked.plantings` adds to the list of what is picked, and `add teams.scores` to the list of each team.
In it a value may be one from around the button (`at=now`, `from=me`, `item=key`), and `added` is the
item the press has just made. An act can do the same, and can add:
`do bid: add bids by=me amount=next at=now when live`. A whole list changes at once with
`set tasks.done=yes where due = today` or `remove tasks where done`, and in an act each item is given its own:
`do raise: lights.level = level + 1 where room = key` goes by the level of each light, in the rooms that ask. What is in brackets is worked out
(`add shifts start=at end=(at + 30)`), and an act can set what a `ref` points at (`room.state = dirty`).
Two people who press it at the same moment have both pressed it, which is right for votes. Where they
mean one thing both of them saw, the act says so: `do ball once: balls = balls + 1`.

`me` is whoever is here. Beside a `ref person` it is their item in that list, so
`mine: calc(author = me)` and `liked: calc(has(liked-by, me))` need nothing else. A copy keeps whose it was.

An act can do the first of several things that it can:
`do tap: state = paused when state = playing else state = playing`. `copy` on a button makes the same item again below it.
`spot: ref spot, removed with it` is removed when its spot is.

`data-marble-drag` on a list or a view lets what is in it be picked up, with a mouse, a finger or the arrow keys, and put down
in any other place that takes that kind. The place says what becomes of it: a card dropped on
`tasks where status = done` is done, and an event dropped on a day is on that day.

An item stands where its values say with `data-marble-place="day=across start=down lasts=tall"`: `across` and `down` are where it
starts, `wide` and `tall` how long it is or where it ends, each as a share of its range, so what it stands on can be any size. Where
something is placed by a value, a drag and a press go by the same scale. What is put down there from a list takes its
values from the spot: an errand dropped on a day at 13:00 starts at 13:00.
`data-marble-drag="add clips source=key"` puts down a new one and leaves what was picked up, and `start=across length=narrower` on the first
edge of a bar trims it there. Chance belongs in an act: `do throw: die = random(1, 6)`.

Places and lines need no script either. `data-marble-drag="x=across y=down"` lets an item be
dragged, with the arrow keys as well (a day along its range, `start=across`), and `data-marble-points="days by on: count(before) * 20, 100 - left"`
on a `<polyline>` runs a line through the items of a list. In CSS `var(--marble-share)` is a part’s
number, and `[data-marble-is~="late"]` matches a part whose yes/no is on.

### Expressions

A space only parts one word from the next, as in a sentence, and so does a line break. Two
spaces mean what one does. The meaning is in the words between: in
`papers where title contains find`, `where` and `contains` belong to the language, and
`papers`, `title` and `find` are names the page has given. A label with a space in it goes
in quotes. Two names with nothing between them say nothing about each other, and the
checker points that out.

Arithmetic, comparisons, `and`, `or`, `not`, `if(c, a, b)`, `round`, `min`, `max`,
`days`, `has`, `today`, `now` and `me`, and over a list `count`, `sum`,
`avg`, `min`, `max`, `any`, `all` and `join` (`join(people.name)` is Ann, Ben and Cal), each with an optional `where`. `different(home, away)` is that no two are the same. `title contains find` is true when one
text has the other in it, whatever the capitals, and `contains(title, find)` is the same. A name means the part's own
value first and then a value of the parts around it, nearest first. Inside a
list's `where` a name is the item's before it is anybody else's, and
`parent.name` is the part that is asking. An option is compared by its word or, in
quotes, by its label: `status = in-review` and `status = 'In review'` are the
same. The checker reports a name that finds nothing.
`paid-by.name` follows a reference.

## Selection

People select by dragging. What the drag holds depends on where its two ends are,
and the page works that out from the parts:

| The drag starts and ends in | It holds |
|---|---|
| the same words | those letters |
| one value | the value |
| one item | the item |
| two items of a list | every item between them, and both of those |
| two different lists | the part that holds both |

Nothing has to be declared to be held. What is declared has a name and values.
Everything else is found by how the page is laid out, so whatever can be seen can
be selected:

| On the page | What it is |
|---|---|
| a box with words, a picture, a control or an edge of its own | a thing |
| a box that only wraps one other | that other thing |
| boxes that sit together | a group, called by its heading ("Friday") or by what it is made of ("3 links") |
| cards beside each other, rows of a table | taken whole when a drag goes from one to another, as items are |
| a link, a tag or a bit of code in a sentence | letters to a drag, a thing to ⌥-click |
| a bar, a line or a label in a drawing | the drawing to a drag, a thing to ⌥-click |
| a closed `details` | one thing, with what is folded in it |
| a heading and what is under it, up to the next one | a section, between the heading and what holds them all, whether or not an element is around it |
| the cells of a grid set one after another (a name, a bar, an amount) | a row, taken whole when a drag goes from one to another |

A drag may begin anywhere, on a link or a button too. Once it leaves the control it
is a selection and no press. A control the page itself drags (it takes the pointer,
or has `touch-action: none`) is left alone.

So what helps is ordinary good markup. Put all of one thing in one element: a
card holds its picture, its words and its links. Give words an element of their own
rather than leaving them loose beside boxes. In a chart, make each datum a `<g>`
with a `<title>`. Draw nothing a person would want with CSS alone, since a
background or a `::before` cannot be held.

⌥-click takes the element under the pointer and again the one around it. On another
thing inside what is held, it takes that one. ⌥↑ and
⌥↓ widen and narrow from the keyboard, and Esc lets go. A plain click still puts
the caret in the words.

What is held has a name a person would use: a cell is its row and its column
("Weight, X1 Carbon"), a line or a paragraph its first words, a drawing its label.
A drag that goes from one thing to another counts a short label at either end whole,
and counts the thing it was pressed in even past its last letter. `over` in the
description is every thing the drag went over, which is what a copy of the interface
takes; `text` is the words.

Letters held inside one field can be typed over or
deleted like any others. Delete removes whole items as one step, and copy takes
what is held.

Some elements mean something else by a drag, and say so with
`data-marble-select`: `along x` and `along y` for a timeline or an axis, where the
drag holds a span of it; `box` for a canvas, where it holds what it surrounds;
`cells` for a grid; `whole` for a figure that makes no sense in pieces; and `none`
for what is not content. A stretch may be empty, since a free hour is what most
people drag a calendar for.

A page can act on what is held. The `marble:select` event and
`marbleRecords.selection()` give the level (`text`, `field`, `group`, `item`,
`list`, `part` or `page`), a phrase for it ("2 bills"), the
path from the page down to it, and each thing with its kind and its values. A
drag along a line also gives its `span`, as two numbers from 0 to 1. An agent
asked about "this" is handed the same description, so "move the report here" has
a time in it.

This is how a calendar that says `data-marble-select="along y"` offers to add an
event to the half hours that were dragged over, on a day that runs from 9 to 5. Here `book` is a button in an element marked
`data-marble-transient`, so pressing it does not let go of what is held:

```js
const clock = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${h % 1 ? '30' : '00'}`;
document.addEventListener('marble:select', ({ detail }) => {
  const free = detail?.span && !detail.things.length;
  book.hidden = !free;
  if (!free) return;
  const from = 9 + Math.round(detail.span.from * 16) / 2;
  const to = Math.max(from + 0.5, 9 + Math.round(detail.span.to * 16) / 2);
  book.onclick = () => marbleRecords.do({ do: 'add', collection: 'events', values: { from: clock(from), to: clock(to) } });
});
```

Pages with no declared part keep the browser's selection. On a touch screen the
system's own selection stays, since the finger's drag already scrolls.

## What gives way

Breakpoints describe one window. A part can be dropped into any column of any
page, so instead of widths it says how much it matters. On a laptop a shopping
list has room for the aisle and the price of everything on it. In the store, on a
phone, what counts is what to get and how much.

`data-marble-hold` takes `yield` for what gives way first, `firm` for last, and
`fixed` for never. An element that says nothing comes in between.
`data-marble-fit="full compact line"` lists the forms a part or an item can take,
widest first, and a form may be given a least width: `full 28rem compact line`.

The page measures each place where things sit side by side or in a list. While
something there does not fit, the thing that matters least takes its next form.
"Does not fit" means its contents run past its edge, a value or button breaks
onto a second line, words are squeezed into a sliver, or one piece lies over
another. In `compact` form the pieces that yield are gone. On one `line`, only
what holds firm is left. All the items of one list change together, and nothing
is ever fuller than something that matters more than it does. The same rule
applies inside each part, so an app fits by its parts fitting.

The form a part is in is written on the page as `data-marble-form`, so a
stylesheet can answer to it, and never in the file.
`marbleRecords.fit.lens(true)` shades the page by what will go first, and
`marbleRecords.fit.hold(el, 'firm')` changes it as an ordinary edit.

### Everything else

Saying what matters is for the parts an author thought about. Most of a page is
not that, and it has to work in a column a third as wide all the same. So every
part fits the room it is in, with nothing written for it. The page looks at each
thing where it sits, never at the window, and where one runs past its edge, breaks
its words or sets a few letters to a line, it is given the least that puts it
right, from the outside in:

| Relief | For |
|---|---|
| `room` | a thing wider than what holds it |
| `wrap` | things in a row |
| `cols` | a grid, down to one column |
| `stack` | a table of up to five columns: a row becomes a block, each value beside its column's heading |
| `scroll` | a wide table, a week, a drawing whose labels would be too small: it keeps its shape and moves sideways |
| `words` | a word longer than its line |

What was done is `data-marble-eased` on the element, on the page and never in the
file, and it is worked out again from nothing when a width changes. Items of one list
change shape together. A row its author made to scroll goes on scrolling, and a part
that says `data-marble-hold="fixed"` is left as it is. A page needs the parts runtime
for this, or `lib/records/marble-ease.js` alone, which leans on nothing. What is not a
part can ask for the same with `data-marble-fit="each"`.

A part alone in a place that has a height, a tile or a pane, fits the height too. What does
not fit is put right in order, each step only while it is needed: two columns where it is wide and
short, less room around things, what yields left out, a long list cut to the rows there is room for
with a count of the rest, type no smaller than four fifths, and scrolling last. What holds firm is
never left out.

Words can be fitted closer. `data-marble-fit="tight"` makes them as wide as their longest line, for a
bubble, and `"fill"` as large as there is room for, for a headline. Words go round a thing laid over
them that says `data-marble-hold="fixed"`. Each word is measured once, so finding a width or a size
is arithmetic and not a new layout. The file keeps one element with its text in it.

It is a net. Columns that fold (`repeat(auto-fit, …)`), rows that wrap and
`@container` say it better, and a copy takes them along: a rule that asked how wide
the window was asks, in the copy, how wide the copy is.

## Moving, and words that make room

A selected element can be dragged. An item moves within its list and between
lists of its kind. Any other element moves through the page, and the words around
it make room as it goes: it floats at the side it is nearest, at the height of
the pointer, and each line beside it wraps to what is left. The ingredients of a recipe can follow
the cook down the page this way, from one step to the next. The element under the
pointer is the element itself, still working, not a picture of it.

The drop is one edit, made of a move and the styles that hold the place
(`float`, `margin-top`, `shape-outside`), so the browser keeps the wrap at every
width with no script. Where too little room is left for words beside it, it takes
a row of its own. Esc during the drag puts it back.

## Copying

A copy is the element's markup, so it can go through any clipboard. What it
leaned on outside itself is settled first. A name found in a part around it
becomes a value of its own, so a recipe's "1.5 lb of chicken" is still right away
from the recipe that says it serves four. A sum brings the values it is made of, so "left to
spend" comes with the budget and goes on being worked out. A total over a list left behind is
written down as it read. A choice from a list left behind stays a choice: the names come along,
as `paid-by: maya 'Maya' | sam 'Sam', or none`, with the word only where it differs from the key.
Scripts, buttons and rules bring what they read. The page's styles that reached it are brought
along, scoped to it. A
copied item keeps its values and its acts. Its history stays with the original,
and `data-marble-link="was Recipes#k3x9"` says where it came from.

A paste is one edit with fresh ids. It joins a list of its kind when the selection
or the caret is in one, or when the page has only one. Anywhere else it lands as
a part beside what is selected. When an agent pastes into a
file that has no runtime, `marble parts paste` adds it. A copy from somewhere
else is checked first: handlers, frames and scripts that would run by themselves
are taken out, and a script that draws a part is held until the person allows
it. The markup is written down, read again and checked until it stays the same,
so what is checked is what the file will hold; markup that never settles is
refused.

### Staying in step

A copy holds all it needs, so it works alone and offline. Where it belongs is said on top of that,
in `data-marble-link`, one line for the whole part:

| Line | Means |
|---|---|
| `with Home bills#rent` | the same bill in both places: a change on either side reaches the other |
| `from Home bills#rent` | follows the other side, and is not changed here |
| `was Home bills#rent` | came from there, and no longer follows it |

One value that differs says so where it is declared, in the same words, and `own` keeps it here:

`home { budget: money; spent: money, from Home bills#home.spent; note: words, own }`

A place is a page and the id or key of an element in it, or `#rent` on this page. It may end in the
value's name there. Items of one list can come from different places and are still one kind. A linked
list has the same items on both sides: added, removed, moved and changed. A value the other side
works out can only be followed.

`data-marble-seen` holds what both sides said when they last met, first written when the copy is
made. It shows which side changed. If one did, its value is taken. If both changed a sentence in
different places, both edits stand. If both changed one value, the original's holds and the other is
kept beside it in `data-marble-both`, to choose. Something removed on one side and changed on the
other stays. A change the other side's rules refuse is not made there, and the copy is told the
rule's words. When the other side is away or gone, the copy goes on with what it has. Both of these
attributes are written by the page, never by an author.

## Rows in a file

A list too long for a page, or one other things use too, can stay in its file:

`rides: list of ride, from 'data/rides.csv' where borough = parent.borough, by fare down, keep 20`

`from` takes CSV, TSV or JSON. `where` picks rows, `by` puts them in order and `keep` says how many
are shown. An answer about the list, such as `avg(rides.fare)`, is worked out over every row that
passes and not only those shown. The rows shown are items in the page. The answers are written beside
them in `data-marble-seen`, with the time they were read, so the page says the same when the file is
out of reach. The file is asked again when the question changes. Its columns
are not changed from the page. A field the file has no column for is the page's own. A copy of the
list, or of one answer about it, brings the question along.

## Answers

An answer in a conversation may hold parts between its paragraphs. Asked whether
a trip is affordable, an assistant can answer with the sum it did, and the person
can put in what they really have saved. The host or
the page turns it into elements with `marble parts reply <file or address>
<parent-id>` or `marbleRecords.reply(text, { parent })`. Paragraphs become
paragraphs, parts are checked as a paste is, and all of it is one edit by whoever
answered. From then on it is part of the page. A person can change a number in
it, drag it through the words, take back what they did to it, or copy it into a
document.

## State, undo and versions

Every change is a batch of ops, each naming one element: `setAttr`, `setText`,
`setInner`, `insert`, `move`, `remove`. The page works out each batch's inverse
before it is applied, so undo is the inverse filed as another change. Ops come
from the file and the gesture and nothing else (`plan` in `lib/records/core.js`),
which is why a press on a phone, a script and an agent asking for the same thing
write the same edit.

The host keeps the document as it was before each batch, together with who made
the batch. An element's versions are worked out from that: they are the moments
its own slice of the document changed. So a field, an item, a list and an app all
have versions, and nothing has to be declared for it.

Taking an element back changes that element and nothing else. The host works out
the fewest ops that make it what it was. A piece that has since moved out of it
stays where it is now, a piece that moved in returns to where it was, and an
element that was removed comes back in its place. The result is an ordinary edit,
merged and undone like any other. In the page, ⌥Z with one thing selected takes
it back a version and ⌥⇧Z brings it forward, and the page says when that version
was made and by whom.

| | |
|---|---|
| `marble.versions(el)` | `[{ sha, t, by, now, gone }]`, newest first |
| `marble.versionAt(el, sha)` | the element's markup then |
| `marble.rewind(el, sha)` | make it that again |
| `marbleRecords.back()`, `marbleRecords.forward()` | what ⌥Z and ⌥⇧Z do to what is selected |
| `marble parts versions <address> <id>`, `marble parts rewind <address> <id> <sha>` | the same for an agent |

`by` is a list of everyone who made that version: `person`, `person:<name>`,
`agent:<name>`, or `outside` for a file changed by a program that did not say. It
is empty where the host has no record. The page's own `html`, `head` and `body` go
back with the whole document rather than one at a time.

### The list of changes

An element's versions answer what one thing was. The list of changes answers what
has been done to the document, by whom, and takes any of it back:

| | |
|---|---|
| `marble.changes({ of, limit })` | `[{ id, vs, t, by, what, note, ids, takenBack }]`, newest first |
| `marble.takeBack(change)` | take that one back, and keep what came after |
| ⌥H, or a button with `data-marble-do="show changes"` | the list in the page, each with Take back |
| `marble parts changes <address> [id]`, `marble parts takeback <address> <v,…>` | the same for an agent |

Undo belongs to one tab and goes in order. Taking back does not: it works on
another person's change, on an agent's, after a reload, and out of order. The host
works out ops that undo what that change did where it still stands. A value
somebody has changed since is left as it is and named in `kept`. Words, scripts,
styles, classes and declarations are merged, so an agent's paragraph can go while
your sentence in it stays. When later changes cannot do without it (you filled in
tips, and are taking back the tip) it is refused and `needs` lists the changes to
take back with it. Taking back is itself a change, and can be taken back.

`by` is `person`, `person:<name>`, `agent:<name>`, `outside`, or `page` for an edit
the page's own script filed with nobody's hand on it. A writer can say what a
change was with `note` (`marble.op(op, { note })`, `--note`).

### What is not in the file

A page's script can still change the page and file nothing. After a person has used
the page, the carrier looks for what they can see in the file's own bytes. What is
missing is in `marble.unsaved`, a `marble:unsaved` event names it, and
`marble.status` says `unsaved` instead of `saved`. What a page only draws belongs in
an element marked `data-marble-transient`, and is not counted.

## Many writers

Each batch that lands gives the document its next number. A page is served with
the number its bytes have. It sends that number with each batch, and hears every
other batch with the number it made. A page that finds a gap in the numbers asks
for what it missed. The host knows from a batch's number what its sender had not
seen, and merges the two:

| At the same time | The result |
|---|---|
| different values of one item | both |
| the same value | the one that reached the host first stays in effect, and the other is kept beside it, for a person to choose |
| a number each added to (`sum: true` on the op, which a stepping act sets) | the sum |
| a class list, a style, a declaration | brought together piece by piece; both kept where the same piece changed |
| words in different places of one paragraph, or new words typed at one place | both, merged letter by letter, with bold and links |
| the same words | both kept, for a person to choose |
| items added to one list | both |
| the same item added to a list that is `one per` something, or by an act that is done `once` | one, with what the first was given |
| an item moved twice | it stands where it was put first, and the other place is offered |
| an item removed by one and changed by the other, in either order | it stays, and says who removed it |
| an item removed by one and named by the other (a `ref` to it) | it comes back, and says who removed it |
| both add one to the same number, and get the same answer | two are added |
| both press an act that is done `once`: `do ball once: balls = balls + 1` | one is added |
| a value that is `latest` | the last one, and nobody is asked |
| a press of an act that locks its own part | the act’s own changes are all made |
| a part given new contents while somebody worked in it | their work is done again on the new contents; where some of it has no place there, both kept |

What is kept is in the file, in one attribute on the element it is about:

```html
<li data-marble-id="water" data-amount="52"
    data-marble-both='[{ "of": "data-amount", "v": "45", "by": "person", "who": "Ada" }]'>
```

`of` is an attribute's name, or `words`, `inside`, `place`, `gone` or `left`. Choosing is an
ordinary edit: the value, and the attribute without that entry. The page offers it, and
shows what each answer comes to before it is pressed. A page that does not say `both=1` when
it sends gets the older rules: the last value wins, and two versions of the same words stand
side by side in a `<marble-alt>`.

A person can also keep their changes to themselves until they share them, or say that they are
working on a part, in which case what others change there is offered to them. Both are a second
document that the host keeps in step with the first. [Working together](COLLABORATION.md)
explains all of it, with pictures.

An edit made with no connection waits in the browser and is sent when the host is
back, with the number it was made at. A batch has an id of its own and lands once,
however often it is sent. The answer to a batch says what became of it: `over`
names the elements where its value took the place of one its sender had not seen,
and `dropped` lists the edits that had nowhere to land, with a reason. The page
raises `marble:dropped` for the second. A program that writes the file directly takes part too:
the host compares the file with what it knew, gives the elements the rewrite kept
their ids back, and tells the open pages what changed.

## What a host provides

The page needs very little, so it is useful to say what is lost with less.

- **No host**, the file opened from disk with a name ending in `.html`:
  everything works except saving, which lasts until the tab closes, and versions.
- **A host that takes ops** (`window.marble` with `op`, `apply`, `record`, `id`):
  saving and undo.
- **A host that numbers batches**: work together and offline without losing
  anything.
- **A host that answers `GET /element`**: versions of each element.
- **A host that answers `GET /changes`**: the list of changes, and taking one back.
- **A host that answers `/together`** and says `data-marble-together` on
  `<meta name="marble-version">`: versions of your own, and parts somebody holds. With
  `data-marble-live="70"` on it, typing is sent every 70 ms; without it, every 400.

Marble's own host does all of these. Two more things are asked of a host by
copies and files. Marble's own host does not answer them yet:

- **`marble.page(name)`** gives another page's side of a link, or null when it cannot be reached.
  Links between two parts of one page need nothing. A host that hears another page change calls
  `marbleRecords.links.step()`.
- **`marble.file(path)`** gives a file's text. Without it the page fetches the path itself.

The routes are:

| | |
|---|---|
| `GET /a/<name>` | the page, with its number in `X-Marble-Version` and `<meta name="marble-version">` |
| `GET /source?app=` | the file's own bytes, with the number |
| `POST /ops?app=&client=&batch=&base=&by=&note=&change=&back=&who=&me=&both=&unseen=&typing=` | ops → `{ v, ops, forks, over, dropped, fixes, … }`; `fixes` are the elements the sender must replace because the merge differed from what it shows. `who` is a name to sign with, `me` a private id of this browser that no other page is told, `both=1` that this page can show two answers, `unseen` changes it is holding back from what the person is typing in, `typing=1` that the person is still at it |
| `POST /ops?app=&client=&several=1` | what a page still had waiting as it closed: `[{ as, ops }]`, in the order they were made, `as` being the query each would have been sent with → `{ results }`. One that is refused does not hold up the rest. A host without this may refuse it: they come again on the next visit |
| `GET /ops?app=&since=` | the batches after a number, or `{ reset: true }` when the page has to read the document again |
| `GET /events?app=&client=&since=` | each batch as it lands: `event: batch`, `id: <number>` |
| `GET /element?app=&id=` | one element's versions; with `&sha=` its markup then; with `&plan` the ops that make it that again |
| `GET /together?app=` | who holds which part, and whose versions there are: `{ areas, drafts }`; with `&draft=` one version's ops, to look at it |
| `POST /together?app=&client=&me=&who=` | `{ do }`: `keep mine`, `share`, `drop`, `offer`, `withdraw`, `hold` with `ids`, `let go`, `take` and `leave` with `draft` and perhaps `pieces` |
| `GET /changes?app=&id=&limit=` | the list of changes, or those that touched one element; with `&take=v,v` the ops that take those back, for the asker to file with `back=` |

A host may leave `by` to the page only where everyone who can reach it is
trusted. One that serves more than its owner has to set `by` from who is signed
in.

## Limits

- A script is one piece of text to Marble. Rewriting a page's code is one change
  that can be taken back and is merged with other edits to it, but the list says
  only that the code changed. What a part has, does and must keep is better
  declared, where each line is a change of its own.
- What lives outside the file (a sign-in, a payment, another service's data) is not
  in the list and cannot be taken back.
- Looking for what is unsaved is a check on what a person can see. It does not find
  a value kept in a variable that nothing on the page shows.

- An element's versions reach as far back as the host's kept documents. Those are
  every change for the last hour, up to 400 of them, one an hour for the last day, and one a day
  before that.
- Who changed something is only as true as what the writer said. Marble's own
  host has one owner and takes a page or an agent at its word.
- Words wrap around one side of an element, since that is what `float` can do. A
  part in the middle of a column takes a row of its own.
- Dragging to select is for a mouse or a pen. On a touch screen the page can be
  read, edited and used, and what is selected there is the system's text.
- A copy is a new element. There is no live view of an element that belongs to
  another file.
- What a page's own script draws outside the parts language is not run in a preview: it stays
  as it was until the choice is made.
- A script that keeps its state off the elements gets none of this. The checker
  warns about the usual ways of doing it.

## Checking a page

`marble parts check <file>` reports declarations that do not read,
fields nothing declares, values in the wrong form, references to nothing, items
of one kind that disagree and rules that do not hold. It needs no browser and
should pass before a page is handed over. `marble doctor` checks the file itself.

`marble skill` prints this language on one page for a model, which is
`lib/records/PRIMER.md`. To see whether that page is enough, `node
bench/language/write.mjs` has a model write six apps from it alone, then tries
each in a browser. On 22 December 2026 claude-opus-5-6 wrote six pages that
passed the checker as first written. They showed a fault in how the runtime
selected rows made only of controls. With that fixed, all six kept a change
across a reload, undid it, selected by dragging, took one element back to an
earlier version, pasted a working copy, and fitted a phone's width. Written
again the same day, after the examples on that page had changed, six new pages
did all of it with nothing to fix. That is two runs of each brief by one model,
so it shows the page can be enough, not how often it is.
