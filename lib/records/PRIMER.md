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
    <li data-marble-part="person" data-marble-key="maya">Maya</li>
    <li data-marble-part="person" data-marble-key="theo">Theo</li>
    <template><li data-marble-part="person { name: words, required; paid: calc(sum(bills.amount where paid-by = parent.key)) }">
      <b data-marble-field="name"></b> paid <output data-marble-field="paid"></output></li></template>
  </ul>

  <ul data-marble-field="bills">
    <li data-marble-part="bill" data-amount="1850" data-paid-by="maya" data-kind="rent">Rent</li>
    <li data-marble-part="bill" data-amount="64.20" data-paid-by="theo" data-kind="utilities" data-settled>Electricity</li>
    <template><li class="bill" data-marble-fit="full compact line" data-marble-part="bill { title: words, required; amount: money, currency USD, min 0; paid-by: ref person; kind: rent | utilities | food; settled: yes/no; do settle: settled = yes when amount > 0 'Say how much it was first' }">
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

## Writing the items

Say what one looks like once, in the list's `<template>`, and write each item as its values: the attributes it
has, and its words as its text. Where an item has several words fields, its text is the first of them and the others are
attributes: `<li data-marble-part="song" data-artist="Bill Evans" data-length="5:37">Peace Piece</li>`. A table row cannot hold
loose words, so there they are all attributes: `<tr data-marble-part="player" data-name="Dag Moreno" data-shirt="5"></tr>`. Items in an item go
inside it, and go to the list that takes their kind:

```html
<section data-marble-part="column" data-name="To do">
  <article data-marble-part="card" data-points="3">Fix the seat map</article>
  <article data-marble-part="card" data-points="1">Ring the venue</article>
</section>
```

(An `<li>` in an `<li>` needs its `<ol>` or `<ul>` round it, as ever in HTML, and what is in a `<tr>` its `<td>`.) Marble fills them in from the template, in the file, so each one carries everything it is and works wherever it is copied. An
item that should look unlike the others is written out by hand, and is left as you wrote it. One `<template>` of a kind
anywhere is enough for all the lists that hold it.

## Saying what an element is

`data-marble-part="kind { line; line; … }"`. A kind is a lowercase word. Say what a kind is
once, on the template or the first one in the page, and only name it on the others
(`data-marble-part="bill"`). Marble writes it out in full on each of them when it saves the
page's runtime and whenever one is copied, so any one of them still works in another app.

A line is one of these:

| Line | Says |
|---|---|
| `title: words` | a value and its type |
| `left: calc(budget - spent)` | a value worked out from others, never saved |
| `late: tasks where not done and due < today by due, keep 5` | some of a list, by a name: show it, count it (`count(late)`), or use it in another line. `seats: rows.seats` is the seats of every row |
| `must: spent <= budget 'That is more than you set aside this month'` | what must stay true, and what a person is told when a change is refused. It holds wherever the change is made: `must: taken <= chairs` on a table stops a guest being given a seat there |
| `do settle: settled = yes, settled-on = today when amount > 0` | an act: values set together, and when it can be done. It may set a value of a part around it: `do pick: chosen = key`, and many items at once: `do all-off: lights.on = no where room = key`, `do tidy: remove tasks where done` (`remove turns` is all of them, `remove` alone is this one). Each of them is given its own: `do raise: lights.level = level + 1` goes by the level of each light, `parent.level` is that of the part that asks, and a `key` beside a `ref` is the asking part's too. It may add an item: `do bid: add bids by=me amount=next at=now when live`, or one for each of a list: `do deal: add shares who=key for each people where not away`; and it may set what a `ref` of its own points at, a worked-out one too: `do leave: out = yes, room.state = dirty`, `do try: now-on.tries = now-on.tries + 1`. `do tap: state = paused when state = playing else state = playing` does the first it can (either may be an `add`). A word that is meant as a word is in quotes: `do reset: note = 'None yet'`. Chance is an act's too: `do throw: die = random(1, 6)`, `do draw: who = random(players where not out)`, and `cards.at = random(1, 1000000)` shuffles `cards by at`. Every step reads the values as they were before the press. Two people who each press one are counted twice; where both mean the one thing they saw, `do ball once: balls = balls + 1` counts it once (an `add` too). Words after the `when` say why not, and each condition may have its own: `when paid 'Pay first' and seats > 0 'No seats left'` |
| `on left = 0: finish` | an act done by itself when a test comes to be so: a timer that runs out, the last box ticked, a day gone by (`on today > day: new-day`). It is done once each time, at the moment it was so, also when nobody had the page open |
| `should: load <= 20 'A lot for one week'` | the same without refusing: the change is made, and the part is marked `data-marble-broken` with the words (show them with `content: attr(data-marble-broken)`) |
| `lock: stage = 'Picture lock' 'The picture is locked'` | while this holds nothing in the part changes, and what a person is told. Its own acts still work |

`must`, `lock` and the `when` of an act are asked again when two people act at the same moment: what came
first stands, and the other is told why theirs was not done. So say what has to be true of a press in its act
(`do merge: state = merged when checks = passed`), not only on its button.

Types: `words`, `rich` (words that may hold `b i a code`), `code`, `number`,
`money`, `percent`, `rating`, `date`, `time`, `duration` (`3:42`, `1:02:03`, or plain seconds; counts in
seconds), `datetime` (`data-at="2027-01-01T09:30"`), `month`, `dates`,
`yes/no`, `tags` (`data-tags="red blue"`), `person`, `email`, `url`, `color`, `place`, `string`, `image`,
`file`, a choice written as its options (`to-do | doing | done`, quoted when an
option has a space: `'In review'`; `km 'Nearest' | price 'Cheapest'` says what each is called), `any of mon | tue | wed` (several of them, kept with a space between: `data-days="mon wed"`; `toggle days=tue`, `days contains tue`), `ref person` or `refs person` (points at
items of that kind), and `list of bill`. `batter: ref player where side = batting` offers only some of
them: a name there is the player's, or else this item's.

A list may hold several kinds, and each item says which it is:
`blocks: list of para | checklist | table`. Its `<template>` holds one empty item of each
kind, `add blocks checklist` adds one of them, and `kind` is which one an item is:
`count(blocks where kind = checklist)`.

Settings follow a comma: `min 0`, `max 10`, `1 to 4`, `step 5`, `currency USD`,
`default 1` (also `default today`, `default me`, and another value until this one is set: `left: duration, default lasts, runs down while on`, `price: money, default service.price`), `required`, `locked` (only an
act may change it; `words, locked` are not typed into), `locked when paid`, `only one` (at most one item has this yes/no on),
`look` (where somebody is looking: a tab, a search, what is open, a draft being written), `latest` (where a
song is, which slide is up: when two people change it at once the last is right, and nobody is asked),
and a label in quotes (`goal: number 'Minutes a day', 5 to 180`; without one the name is the label). A limit may be another value:
`qty: number, min 0, max stock`. A time has one too: `start: time, 08:30 to 17:30, step 5` (minutes; a `duration` steps by `step 5:00`)
(minutes; a whole day is `00:00 to 24:00`), and so have a length (`lasts: duration, 30:00 to 4:00:00`) and a day (`start: date, opens to closes`, where the ends are two other values).
Options may be numbers (`start: 301 | 501 | 701`) and are then counted with. A choice starts at its first option, or empty with `or none` (`or none 'All rooms'` is what the empty one is called, for a `ref` too).

Some values are written by themselves. `finished: datetime, stamped when done` is the time `done` came to be so, and empty again
when it is not; a `ref person` or a `string` stamped is who did it, and `stamped when letter changes` is the last who did. A clock is `at: duration, runs while playing, max length`, or
`left: duration, runs down while cooking`: press whatever sets `playing`, set `at` to jump, and say what comes at the end: `on at = length: next`. What the file says it is at is where it goes on from.
Both may wait on other parts (`runs while count(cells where wrong) > 0`). Write no start time of your own.

What a calc comes to is worked out from what it reads; say it where that is not enough:
`share: percent, calc(votes / parent.votes * 100)`. It may be a choice (`side: white | black, calc(piece.side)`), or come to an item:
`winner: ref player, calc(if(home-score > away-score, home, away))`, and then `winner.name` reads on through it.

When an item is removed, a `ref` to it is emptied. `ref person, required` keeps the item from being removed while anything
points at it, and `ref spot, removed with it` goes when it goes.

## How a value reads

Write one as it should look, after `as`, in the declaration or where it is shown:
`due: date, as 'Today or Fri 2 Nov'`, `data-marble-field="due as 'Friday, 2 November' or 'No date'"` (the last is for when it is empty).

| | |
|---|---|
| days and times | `'Fri 2 Nov'`, `'Nov 2, 2026'`, `'Fri'`, `'2'`, `'31/12/2026'`, `'14:05'`, `'2:05 pm'`, `'November 2026'`, `'Today 14:05 or 2 Nov'`, `'3 h ago'`, `'3 min ago or 2 Nov'`, `'in 3 days'` |
| numbers | `'1,234'`, `'$1,234.50'`, `'+£1,234.50'`, `'.500'`, `'12.3K'`, `'+1.0%'`, `'2nd'`, `'12 km'`, `'007'`, `'●●○'` (so many of three) |
| lengths of time | `'1 h 5 min'`, `'90 min'`, `'0:42'`, `'1:05:09'`, `'0:39.4'`, `'1:02.45'`, `'+0:42'` or `'+0.00'` (ahead or behind, in seconds) |
| yes/no | `'Open | Closed'` |

Without one, money is `$120`, a day is `May 2` and a length of time `3:42`. `or 'words'` alone says what stands where there is nothing:
`data-marble-field="now-on.next.title or 'That was the last'"`. `as '2019'` has no comma, `as '2,019'` one. `today as 'Friday 1 January'` and `now as '14:05'` may be shown as they are.

## Where a value is kept

- `words`, `rich` and `code` are the text of an element with that
  `data-marble-field`, inside the part.
- Words that no element in the item shows (a note read only in a detail) are an attribute too: `data-note="Ask first"`.
- Everything else is one attribute on the part element: `amount` is
  `data-amount="120"`. Write it plainly: `120.5`, `2026-05-02`, `09:30`,
  `45` for 45%. Never write `$120` or `May 2` in the file.
- `yes/no` is `data-settled=""` for yes and no attribute for no.
- A choice is the option as written; `'In review'` is kept as `in-review`.
- A `ref` holds the other item's `data-marble-key`, and `refs` the keys with a space between. Give items that are pointed
  at a key.

## Showing and changing a value

`data-marble-field="amount"` does what suits the element it is on:

- an `input`, `select` or `textarea` shows the value and changes it. A `select`
  left empty fills itself with the options, or with the items a `ref` can point
  at. An `img` shows an `image`, in a view too, and an `a` goes to a `url` or an `email`: `<a data-marble-field="site">Read it</a>` keeps its own words,
  and an empty one shows the address. Use `type="checkbox"` for yes/no, and with a `value` for one of several (`any of`, `tags`, `refs`; a `select multiple` shows them all), `type="radio"` with a `value` for a choice, and `type="range"`, `date`, `number`.
- a heading, `span`, `p` or `b` with a `words` field holds the words, and
  people type into it.
- a `ul`, `div`, `tbody` or `g` with a `list of` field holds the items. Give it a
  `<template>` with one empty item (a list nobody adds to needs none); what you write in the template's own lists is what a new one starts with
  (a pattern with its sixteen steps). A list shown in several places filters:
  `data-marble-field="tasks where status = doing"`; an item moves between them
  as its value changes. A filter that
  reads the page around it hides what does not match, so a search box is
  `find: string, look`, an `input` for it, and `data-marble-field="papers where title contains find"`.
- lists are kept in an order with `by` and cut with `keep`, in the declaration or in one place:
  `teams: list of team, by points down, by name`, or `data-marble-field="stories where not read by time down, keep 5"`. What has none of it comes last either way, and equal ones stay as they stand in the file.
  `by` may name a value of the page that holds the order (`sort: name | price, look`, then `by sort`), and another
  may turn it round: `by sort down when newest-first`. A `ref` goes in the order its own list is kept in, so with
  `terms: list of term, by starts`, `by term` is the order the terms start, and with none the order they stand in; `by term.name` is by name.
  `stops: list of stop, one per place` holds one of each: a second is refused, and the same one added by two people
  at the same moment is one. Yes is more than no: `by pinned down` puts what is pinned first.
- an item is kept in one list. To show it somewhere else too (a detail beside the list, a queue, a cart, a
  summary), write a **view**: a place for a list or a `ref` whose `<template>` is **not** a part.
  The page draws one row for each item, and a control or a button in it works on the item itself.
  Lists in lists are shown as one by their path: `data-marble-field="rows.seats where mine by price"`:

  ```html
  <section data-marble-field="selected">        <!-- selected: ref mail, look -->
    <template><article><h2 data-marble-field="subject"></h2><p data-marble-field="body"></p>
      <button data-marble-do="toggle starred">Star</button></article></template>
  </section>
  ```

  A `ref` that is worked out may be shown like this too (`up-next: ref song, calc(first(queue))`), and it finds its item in whichever
  list holds it. In a view's `where`, a plain name is the item's, then that of the part the view is in; `parent.name` is the latter.
- **one for each**: a place that says `each` draws its `<template>` once for every day, kind, hour or number there is.
  `each day in events`, `each kind in spends by sum(spends.amount) down` (every option of a choice, also one with nothing in it),
  `each tag in posts` (by what is in their `tags`), `each day in first to last` (`first to last step 7`), `each at in 09:00 to 17:00 step 30`,
  `each n in 1 to seats` (`1 to 0` draws none). In the row the name is that one, and the list holds only what belongs to it:

  ```html
  <div data-marble-field="each day in events">
    <template><section>
      <h3><output data-marble-field="day as 'Friday 2 November'"></output> · <output data-marble-field="count(events)"></output></h3>
      <ul data-marble-field="events by start"><template><li><b data-marble-field="title"></b></li></template></ul>
      <button data-marble-do="add events day=day">Add</button>
    </section></template>
  </div>
  ```

  `key` in a row is that of the part the row is in: under a person, `add shifts on=day who=key`. What a row works out for itself goes on its
  element: `data-marble-let="n: count(events); full: n > 3"`, and is then read by name, in CSS too (`var(--marble-n)`; a colour as well: `tint: who.colour`). A month is `each day in week-start(month-start(on)) to month-end(on)` in a grid of
  seven, with `events where day = parent.day` in each square. To put a heading into one list as it goes from
  day to day, give the list a second template: `<template data-marble-each="day"><h3 data-marble-field="day"></h3></template>`.
  Use `each` instead of writing out the same box for every day, seat or hour.
- in a drawing, `data-marble-points` runs a line through the items of a list, in their order:
  `<polyline data-marble-points="days by on: count(before) * 20, 100 - left">` (also `<path>`, `<polygon>`). After the
  colon is how far across and how far down each item goes; a third number is the floor an area stands on.
- a list in an item of its own kind (a reply's `replies: list of reply`) needs no template there: one
  `<template>` of that kind anywhere on the page is enough, however deep it goes.
- an `output` (or any other element) is drawn: `$120`, `May 2`, a ref's name. It
  may be an expression: `data-marble-field="count(tasks where not done)"`. Leave
  its content empty in the file. A `<meter>` or `<progress>` stands at its value.

A value can set how something looks. In CSS, `var(--marble-share)` on a part, and on what is in it, is its number
(a time in minutes, a duration in seconds, a colour as it is, a choice as its place among its options, from 1), so a bar is `width: calc(var(--marble-share) * 1%)` and an
event is `top: calc(var(--marble-start) * 1px)`. `[data-marble-is~="late"]` matches a part whose yes/no `late` is on, worked out or
not, and `~="tab=notes"` one whose choice is that.

`data-marble-when="view = notes"` shows an element only while that holds: tabs, steps,
"nothing here yet". Declare `view: list | notes, look`. No script hides anything.

`data-marble-do` on a button: `add bills`, `add bills kind=food`, `remove`, `copy` (the same again, below it),
`set stage=2`, `toggle settled`, `cycle split 1 2`, `up`, `down`, `undo`, `redo`,
`show changes`, `show fields`, or an act by its name (`settle`). Steps in one press are kept apart by `;` and undone
together: `add messages text=draft; set draft=none`. In `add` and `set`, a value may name one from here:
`add lines item=key`, `set selected=key`, `at=now`, `from=me`, `none` empties it, and after an `add` in the same press `added` is the
new item: `add notes; set open=added` (in an act too: `do new: add rounds, add teams.scores round=added, open = added`). A path goes to
a list elsewhere: `add picked.plantings crop=key` in the one that is picked, `add teams.scores` in the list of each team. A new item starts
as its first options say and stands where those are shown. In brackets it is worked out: `add shifts start=at end=(at + 30)`. `toggle liked-by=me` puts one thing into `refs` or `tags`, or takes it out, so what each person does once is `liked-by: tags`, `count(liked-by)` and `has(liked-by, me)`, and never a number that goes up by 1. End it with `when` and it can be pressed only then: `add messages text=draft; set draft=none when draft`, and say why not as an act does: `add heats when count(heats) < 6 'The day is full'`.
A whole list changes with `remove tasks where done` or `set tasks.done=yes where due = today`. A button that sets what is set
already, or that does first, is marked pressed by the page (`[aria-pressed="true"]`, or `[aria-selected="true"]` on a `role="tab"`). The values belong
to the nearest part that has them, so a button in an item can set what the app shows.

`data-marble-drag` with nothing after it, on a list or a view, lets people pick up what is in it and put it down in any other
list or view of the same kind, or elsewhere in this one (also with a finger, and by the arrow keys on an item with `tabindex="0"`).
A place with a `where` gives it the values that make the `where` hold: a card dropped on `tasks where status = done` is done, and
an event dropped on a day is on that day. Where items stand by `data-marble-place`, the spot it is put down on gives those values too. On a handle in an item, only the handle picks it up.
`data-marble-drag="add clips source=key"` leaves what is picked up where it is and puts down a new one: a clip from a bin, a dish from a menu. Give it a button as well, for the keyboard.

Place can set values too. `data-marble-drag="x=across y=down"` on an item, or on a handle in it, lets people drag it
(`start=down` alone on a calendar; the arrow keys work when it has focus), and a press can say where it was:
`add shots x=across y=down` on a court, `set at=across` on a seek bar. A choice and a `ref` have places too:
`data-marble-drag="court=across start=down"` takes a game from the first court on the left to the last on the right, and `var(--marble-court)` is which one it is, from 1. A value with a range (`percent`, or `0 to 50`) goes from one
side of what it is in to the other; a day needs one (`start: date, opens to closes`),
and any other without counts pixels, or the drawing's units. On the edge of a bar,
`data-marble-drag="length=wider"` (or `taller`) sets how long it is: the bar is as wide as its value says. On its first edge, `data-marble-drag="start=across length=narrower"` (or `down` and `shorter`)
moves the start and leaves the end.

`data-marble-place` is the other way round: the item stands where its values say, to the same scale, and no CSS works it out.
`data-marble-place="day=across start=down lasts=tall"` is a calendar, `"room=down from=across to=wide"` bars on a timeline, `"x=across y=down"` pins
on a map. `across` and `down` are where it starts; `wide` and `tall` are how long it is, or the time or day it ends. Each value needs its
range (`start: time, 08:00 to 18:00`, `day: date, opens to closes`; a choice or a `ref` has one), a day, a choice and a `ref` are as wide as their share unless your CSS gives a width, and one with no
value is not shown. Written on a list, or on a place that shows one, it is for the items there and nowhere else, so that the same kind can also be in a plain list. Give what it stands on a size and `position: relative`, and lay hour lines over the same range: `each at in 08:00 to 18:00`
with `data-marble-place="at=down"` on each (`each s in 0:00 to 3:00 step 0:10` along a length, `each n in 0 to 100 step 10` along a number). What is not an item may be placed as well: the line of `now-at: time, 08:00 to 18:00, calc(now)`. An item that leaves a filtered
list has to have another place on the page that shows it.

Expressions: `+ - * /`, `=`, `!=`, `<`, `<=`, `and`, `or`, `not`, `if(c, a, b)`,
`%` (what is left over, never below zero), `round(x, 1)`, `floor`, `ceil`, `abs`, `sqrt`, `pow(x, 2)`, `min(a, b)`, `max(a, b)`, `days(due)`, `month(due)`, `weekday(due)` (`Fri`),
`week-start(on)` (its Monday), `month-start(on)`, `month-end(on)`, `add-months(on, 1)`, `due + 7`, `day(on)` (`31`), `initial(name)` (`A`), `upper`, `lower`,
`letters(text)` (`len` counts its words), `plural(n, 'guest')` (`2 guests`; a third word for `children`), `today`, `has(tags, "x")`,
`title contains find`, `different(home, away)`, `start >= 18:00`, `count(bills)`, `sum(bills.amount where settled)`,
`any(tasks where late)`, `all(tasks where done)` (no for an empty list), `join(people.name)` (`Ann, Ben and Cal`),
`avg`, `min`, `max`, `first`, `last` of a list (`first(loads by due)`, `last(turns where who = key by at)` say what they go by, one without it being neither, and `first(queue where wants = type).who` reads a value of it), through lists in lists too (`sum(orders.lines.amount)`) and through `refs` (`sum(extras.price)`), where a `where` asks
the last list named: `count(groups.parts where state = down)`. `song != none` asks whether there is one; 0 is one.
Days and hours are counted without a list: `count(each day in start to today where count(entries where on = parent.day) > 0)` is the days with an entry,
and `count(each who in turns)` is how many different people took one. That no two bookings overlap is a count too:
`must: count(others where court = parent.court and overlaps(start, ends)) = 0 'That court is taken then'` (`others` are the other items of
its list, and only touching is not overlapping). A `must` is asked once, when all that a press does is done.
In an item, `before` and `after` are the items above and below it: a running total is
`sum(before.amount) + amount`, its place is `count(before) + 1`, and the one above is `previous.time`, the one below `next.time` (`on-now = on-now.next` in an act). `rank(points)` is its place among them, the
most first, and `rank(time up)` the least; equal ones share a place.
`start + 90` is a time 90 minutes on, `end - start` is minutes, and a `duration` can be added to a time or to `now`. A length is written
as one: `left < 5:00`, `start + 30 min`, `count(queue) * 5:00`, `end - start > 2 h`, `today + 3 days`. Words are compared whatever their capitals. `nickname or name or 'No name'` is the first there is, and `turn.next or first(players)` goes round a table. `+` joins words: `who.name + ' gave ' + n + ' salt'`.
`km * 12 min` is a length, and a length over another is a plain number: `floor(at / 1:00)` is the minutes in it. What is empty adds nothing to a `sum`,
but a difference from nothing is nothing: `received - (lost or 0)` says it is none. One `date` or
`datetime` less another is days; declared a length of time, `open-for: duration, calc(now - opened)`, it is that, and it counts while the page is
open: `now` and `today` go on by themselves. Declared a `time`, `calc(now)` is the time of day. The `min` or `max` of dates or times is
the first or the last of them. `me` is whoever is here; beside a `ref person` it is the item in that list with
their key or name (`mine: calc(author = me)`, `liked: calc(has(liked-by, me))`), and while nobody is known nothing is theirs. A name is looked for on the part, then on the
parts around it. A word
that is an option of the choice it is compared with is that option (`due = today`). Spaces only separate words: put `and`, `=` or `contains` between two
names. Inside a list's `where`, a name is the item's own and
`parent.name` is the asking part's. `paid-by.name` reads through a ref.

## Selecting

People select by dragging, and what they get is things: words within one line,
then the item, several items, the list, the part. Whatever can be seen can be held, as long as it is there in the markup:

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

## What gives way

A part may be put anywhere at any width, so say what matters instead of
breakpoints. `data-marble-hold="yield"` gives way first, `"firm"` last, `"fixed"`
never. `data-marble-fit="full compact line"` lists the forms a part or an item can
take. In compact form the pieces that yield are gone; on one line only what holds
firm stays, so a button that must stay there is `"firm"` too. The next form is taken only when something in this one is cut off, overlaps or is broken over lines that
should be one, and the items of a list take the same one. Style a form with `[data-marble-form="compact"]` (a grid needs
its columns said again there, since a piece has gone). Never write
`data-marble-form` in the file.

What nobody said anything about has to fit too. Write layouts that fold by
themselves: `repeat(auto-fit, minmax(min(100%, 12rem), 1fr))`, `flex-wrap: wrap`,
`max-width: 100%`. No width `@media`, no fixed pixel widths, no margin kept empty
for something else. Where a layout must change shape, put
`container-type: inline-size` on what holds it and ask with `@container`. What is
still too wide for its place is eased by the page: a row wraps, a grid has fewer columns, a table's rows
become blocks with its `<th>`s beside the values, a week or a drawing keeps its
shape and scrolls. Put `data-marble-hold="fixed"` on the rows of a chart or a timeline to
leave them alone. `marbleRecords.fit.eased()` says what was changed and which words did not fit.

A part alone in a tile or a pane fits its height too. Mark what must stay `data-marble-hold="firm"`
and what may go `"yield"`. For words, `data-marble-fit="tight"` suits a chat bubble and `"fill"` a
headline. A preview of three lines is CSS (`-webkit-line-clamp`).

## Copies and links

Copy with `marbleRecords.copy` or `marble parts copy`, never by hand: it brings what the element
reads. A copy stands alone. To keep it the same thing as the original, copy with a link, which writes
`data-marble-link="with Home bills#rent"` on the part. `with` goes both ways, `from` only follows, `was`
lets go. A value that differs says so in the declaration: `spent: money, from Home bills#home.spent`, or
`note: words, own`, and `people: list of person, some` holds only those its views show. Never write `data-marble-seen` or `data-marble-both`.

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

Nothing to write. What others change is drawn where it lands, and two answers to one thing are
both kept on the element in `data-marble-both` and offered there. Leave one you find in a file for the
people to settle, unless they ask you to: then set the value they want and take that entry out. To put the
controls on the page, use `data-marble-do="show people"`, `"keep mine"`, `"share"`, `"use everyone's"` or
`"pick an area"`. A tool that says a change was offered has not failed: somebody is working on that part and will decide.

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
- let two items of a kind declare different things;
- put a `data-*` attribute on a part that it does not declare. Use a class for
  looks;
- call a field `must`, `do`, `parent`, `key`, `today`, `now`, `me`, `where`, `and`, `or`, `not`, `true` or `false`, or give two
  kinds in one list a field of the same name that means different things;
- write a button that does nothing, or a field name the part does not declare;
- write your own code for saving, undo, dragging, selecting, copying or resizing.
