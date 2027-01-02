# Changes

## Not released

Less to write, and less to say twice. [The language](docs/LANGUAGE.md#saying-it-once) has the lines.

- A kind is declared once, and the other items only name it: `data-marble-part="task"`. `marble parts runtime` and
  every copy write it out in full.
- An item is written as its values: `<li data-marble-part="bill" data-amount="1850">Rent</li>`. What one looks like is
  said once, in the `<template>`, and Marble writes each item out from it, in the file.
- `on left = 0: finish` does an act by itself when a test comes to be so: a timer that runs out, the last box ticked. It is
  done once however many people have the page open, and at the right moment if nobody had.
- Lengths of time are written as such in an expression: `left < 5:00`, `now + left`. Plain seconds in the file are one too.
- `data-marble-let="n: count(events)"` on a row says what it works out for itself.
- A list may be declared around the parts that show it, so a column of a board shows `cards where stage = parent.key`. A `ref`
  finds its item in whichever list holds it, and `sum(extras.price)` goes through `refs`.
- `week-start`, `month-start`, `month-end`, `add-months`, `day`, `initial`; `or 'words'` after any value; `'+£1,234.50'`; an act's
  `when` may end with the words that say why not.
- An act adds one for each of a list (`add shares who=key for each people where not away`), and an item can remove itself
  (`do drop: remove`).
- Days are counted without a list: `count(each day in start to today where …)`. `first(loads by due)` says what it goes by, and
  `first(queue where wants = type).who` reads a value of the one it finds.
- `nickname or name or 'No name'` is the first there is, written the way its value is, and `lost or 0` is a number.
- Each condition of an act may say its own reason: `when paid 'Pay first' and seats > 0 'No seats left'`.
- A default may be another value: `left: duration, default lasts, runs down while on`.
- `by term` goes in the order of the terms' own list, as a choice goes in the order its words are written. `by term.name` is by name.
- `data-marble-place="day=across start=down lasts=tall"`: an item stands where its values say, to the scale a drag and a press go by.
- A press adds to a list elsewhere: `add picked.plantings crop=key`, `add teams.scores round=added`. `added` is understood in an act.
- A `must`, and how many an option holds, are asked once, when all that a press does is done. "Only one sings" used to refuse `next`, which ends
  one and starts another.
- A new item starts as its first options say and stands where those are shown, not in the first place on the page.
- `overlaps(start, end)`, `rank(points)`, `rank(time up)`, `next` and `previous`; `30 min`, `2 h`, `3 days`; `count(queue) * 5:00` is a length, and so is a sum of them.
- Words no element shows are kept on the item (`data-note`). A label may come right after a `ref`, `or none` without a comma, and either end of a range be
  written out or named.
- An item written as its heading and its own items takes the rest from the template.
- A button may say why it cannot be pressed: `add heats when count(heats) < 6 'The day is full'`. Half an hour after no time is no time.
- `today` and `now` may be shown as they are, and the latest of some months is a month.
- A mistake in a declaration is told of once, and not again wherever the name is used. `boss.agee` is told of too.
- What runs a few pixels over is drawn that little smaller before anything around it is laid out again, and a table that scrolls keeps its numbers close.
- A button that waits for words can be pressed the moment they are typed. A row can be put down in the same list shown under another item.
- An act over many items gives each its own value: `lights.level = level + 1`, `works.x = even`. It used to work the value out once, for the part
  that asks. `parent.level` is that one.
- `lights where room = key` is the lights of the room that asks. It used to be none, as `key` was read as the light's own.
- Two people who each press something that adds to a value around the part, or to what a `ref` points at, are both counted.
- An act that would put a word in because nothing is called that is warned about.
- What is put down on a day whose items stand by `data-marble-place` takes its time from the spot. A drag may begin on a button in the item.
- A value one kind of item works out is nothing on an item of another kind. `has(liked-by, me)` is no while nobody is known.
- `last(turns by at)` is never one that has no time. `24 h - bed` is a length. A day may go on to `24:00`.
- What a row works out with `data-marble-let` keeps its type, so a sum of lengths reads as one, and a colour can be used in CSS.
- An option found in a list (`last(climbs by route.grade).route.grade`) is shown by its label.
- Bars that stand by their values, and rows drawn out past their column, are not laid out again when space is short.
- A copy keeps how a thing looks while it is ticked, and its columns where it took them from around it.
- `turn.next or first(players)` is the first there is. Between two refs, `or` used to answer yes or no.
- `random(1, 6)` and `random(cards where not held)` in an act. `cards.at = random(1, 1000000)` shuffles them, each getting its own.
- `data-marble-drag="add clips source=key"` puts down a new one where it is let go: a clip from a bin onto a track, a dish from a menu onto an order.
- `data-marble-drag="start=across length=narrower"` on the first edge of a bar moves its start and leaves its end.
- `data-marble-place` on a list is for the items there, so the same bookings can stand on a day and also be in a plain list. A width in the page's CSS wins over
  that of a day. Pins that are groups, paths or words in a drawing stand where they say, and so do rows of numbers and of lengths (`each s in 0:00 to 3:00 step 0:10`).
- `price: money, default service.price` is that of the service until it is given its own.
- `lock: stage = 'Picture lock' 'The picture is locked'` reads, and `data-marble-points="stages.legs: x, y"` runs through a list in lists.
- Items that are equal in what a list is sorted by stay in the order they stand. A length kept in seconds reads as one in a box.
- A wrong default is told of once, and not again for every item.
- A number shown `as '0:42'` is so many seconds, and a length `as '07'` or `as '0.4'` is a plain number.
- What a shown row lists from elsewhere on the page comes with a copy of it, where the copy used to be blank.
- The check says so when a like is a number that goes up by 1 when not liked: of two people pressing at once, only one would count.
- `data-marble-drag="court=across start=down"`: a choice and a `ref` have places too.
- `<a data-marble-field="site">Read it</a>` goes where the value says, and only to a web page, a mail address or a number.
- A checkbox with a `value` is one of several (`days: any of mon | tue`), and a `select multiple` shows several `refs`.
- What a smaller form leaves out stays out when the page gives it a `display` of its own, and a label on two lines no longer
  costs a tile its buttons.
- Some of a list has a name of its own: `late: tasks where not done and due < today`.
- `each day in events`, `each kind in spends`, `each day in first to last`, `each n in 1 to seats` draw one for each,
  and `<template data-marble-each="day">` puts a heading into a list.
- `as 'Fri 2 Nov'` says how a value reads by writing one.
- `at: duration, runs while playing` is a clock, and `finished: datetime, stamped when done` writes itself.
- `data-marble-drag` on a list or a view lets items be picked up and put down in another, which gives them its values.
- A lock and the `when` of an act hold for a change that lands after somebody else has shut them. It used to be
  made all the same.
- `do tap: … when … else …`, a `copy` button, `ref spot, removed with it`, `any`, `all`, `join`, `different`,
  `start >= 18:00`, and `or none 'All rooms'`.

Something taken out of a page goes on working by itself, and can stay in step with where it came
from. [The language](docs/LANGUAGE.md#copying) has the lines.

- A copy brings what it reads. A sum brings the values it is made of, a choice from a list left
  behind keeps its names, and scripts, buttons and rules bring what they need.
- A copied list goes on working out its dates and totals from what was around it, and a copied column still counts its own
  cards. A count of what stayed behind starts at 0 for a new item.
- An act goes along without the steps that change what stayed behind: `pay` still marks a booking paid in a copy that has
  no seats to count.
- On a phone, a change near the end of a page is shown above the list of changes and no longer behind it.
- Two people who each choose something that cannot both be had see the same lists afterwards.
- A copy brings how a thing looks in every way it may be: late, pressed, saved, out of order. It used to
  bring only what held when it was copied, and nothing that asked for `data-marble-is`.
- Icons and pieces drawn once and used by name (`<use href="#knight">`, `fill="url(#sky)"`) come with a copy
  that uses them. A bar taken off a timeline is as wide as where it is put.
- One press that sets several things and breaks a rule with somebody else's press is one answer, taken or left
  whole. An item whose change was held back stays in its own list. It used to say “waiting” and sit with the
  seated ones, where a list shows one state.
- Which list something is in counts for more than where in the list. Started by one person while another
  puts it first, it is with the started ones. Two lists for one thing are one choice, which takes the state and
  the place together.
- The check tells you when a second list of the same items stays empty because its template is a part, and what
  to leave out to show them there too.
- An item that moves with a drop-down inside it is no longer said to be “Not saved”. The choices drawn in
  the drop-down were read as words missing from the file.
- `days: any of mon | tue | wed` is several out of a few. A copy uses it to keep who liked something, where
  `refs person` became words and its button stopped.
- A card whose button adds to a list around it brings a place to add to when it stays the same as the
  original, and something placed by its middle no longer stands outside its own copy.
- What is picked comes along when a figure read through it (`open.monthly`) is worked out from
  something that can be changed in the copy. A view through a path brings every list on the path,
  and a list in an order the page chooses brings the order.
- A promise, an act or a button that reads through something left behind stays behind too, so a copy
  no longer says a promise is broken when it cannot tell.
- A copy keeps the size, weight, colour and line height its words had, when a rule around them only
  said `inherit`, gave a share (`.8em`), or lost to a stronger rule. It used to write down that rule.
- `data-marble-link="with Home bills#rent"` keeps a copy the same thing as the original, both ways,
  or `from` one way. One value can say otherwise in its declaration: `spent: money, from
  Home#home.spent`. Changes made apart are put together, and two answers to one value are both kept.
  This takes the place of `data-marble-copied-from`, which is still read.
- Every part fits the width it is given, and the height when it is alone in a tile, with nothing
  written. `data-marble-hold="fixed"` keeps one as it is. `data-marble-fit="each"` is still read and
  only needed on what is not a part. **This changes pages that never asked for it**: in a narrow
  column a row may wrap or a table become blocks. Rows made to scroll are left to scroll.
  A place that is only as tall as the part in it is not a tile, and a part told to keep its size
  while the page is open has it back at once.
- `data-marble-fit="tight"` and `"fill"` set words to their room, and words go round a thing laid
  over them.
- `data-marble-when="view = notes"` shows an element while something holds, so tabs and empty states
  need no script. `title contains find` asks for one text in another, so neither does a search box.
  A list whose `where` reads the page around it hides the items that do not match.
- Two people who see one thing happen and each enter it have entered it once, where the page says so:
  `do ball once: balls = balls + 1` for an act, and `stops: list of stop, one per place` for a list,
  which also refuses a second one. Without either, two presses are still two.
- The checker points out two words with nothing between them, which used to be read as "and".
- A list can have its rows in a CSV, TSV or JSON file: `list of ride, from 'rides.csv' where …`.
- A list or a `ref` can be shown again somewhere else with a `<template>` that is not a part: an open
  message, a queue, a basket. Its rows are drawn and never written, and work on the item itself.
  Views go through lists in lists by their path (`rows.seats where mine`).
- Lists hold several kinds (`list of para | checklist | table`), are kept in order (`by points down,
  by name`), and are cut (`keep 5`). `before` and `after` read the items above and below one.
- A press can do several things, add an item and open it (`add notes; set open=added`), or change a
  whole list (`remove tasks where done`). An act can add, and can set what is around it.
- `me` is a person in a list, so `calc(author = me)` and `toggle liked-by=me` work. On a page served by
  Marble’s own host `me` used to be empty unless the page named somebody itself.
- `duration`, `latest`, `locked when`, `or none`, `short`, `places`, limits that are other values, and
  times with a range. `now` goes on by itself while the page is open.
- `data-marble-drag` and `data-marble-points` place things and draw lines without a script.
- A `must` holds wherever the change is made, not only on the item that says it, and for a new item that
  is given what it asks about.
- `ref player where side = batting`, days with a range that can be dragged, choices that are worked out,
  `signed`, `end=(at + 30)` on a button, `room.state = dirty` in an act, and `sqrt`, `pow`, `letters`, `plural`
  and `weekday`.
- A new item starts with what its template’s own lists are written with.
- Layout: a button made tall for a finger no longer counts as two lines, which sent whole lists to their
  smallest form. Words cut on purpose on a timeline, and what its edge hides, are left as they are.
- Two people who each add one to a number add two, also when both arrive at the same answer.
- Something removed that somebody else has since pointed at comes back, and says who removed it.
- A page that was away while somebody wrote in what it had removed no longer stops hearing others.
- A change made just before somebody else’s was heard of is no longer sent as if it had seen it: a
  removal took their new words with it, and a value was set over theirs without asking.
- For hosts: `marble.page(name)` and `marble.file(path)`. Marble's own host does not answer them yet,
  so links work within one page, and a file is fetched by its path.
- Two people who each log what is in a box only they see are both counted. Whether an act could be pressed is asked again with what
  the one who pressed it saw, where it used to be asked with somebody else's empty box.
- A copy of a chart by days or hours brings what its bars count, and nothing they never would. A line through a list of lists copies
  whole, and an act on a list that stayed behind stays behind too.
- A list copied out brings the blank item a new one is made from, where that is said once for many lists.

## 0.5.2

- What was typed just before a page is left is in the file. A box somebody was still in never
  said what was written in it, and words typed while an earlier save was unanswered waited for
  the next visit, or were lost when the browser had no time to keep them. This is in the
  carrier, so it works for every page the host serves, parts or not.
- What cannot be sent as the page goes (no network, or more than the 64 KB a browser will
  deliver for a closed page) is kept and sent on the next visit.
- After a reload, words that land a moment later are shown, not only filed, when the host
  answers that it already has them.
- Taking a page out of the page around it, a frame removed while a save was on its way, no
  longer stops the whole tab.
- A box with something half written in it is filed when the page is put away, as words
  already were. This one is in the parts runtime: `marble parts runtime <file>` brings it to a
  document made earlier.
- A host of your own: `POST /ops?app=&client=&several=1` takes a list of
  `{ as, ops }`, batches in the order they were made, `as` being the query each would have been
  sent with. A host that refuses it loses nothing; those batches come again on the next visit.

## 0.5.1

- Typing goes on in words a page's own script made editable (`contentEditable`) when the host
  corrects them or the page moves to a version of your own. The caret used to drop out.
- Two people on one line that has bold or a link in it: both sets of words are joined as they
  are in a plain line, where the line was kept twice if those parts had ids.
- In a note that is one editable area, what you have hold of is the paragraph the caret is in.
  Others' words for it come in when you leave it or stop, and the document is read once for it.
- A host giving parts their ids is no longer taken for somebody changing the page.

## 0.5.0

Several people and agents work in one page, live, without getting in each other's way.
[Working together](docs/COLLABORATION.md) explains how, with pictures. A document carries its
own copy of the parts runtime, so one made earlier gets this from
`marble parts runtime <file>`. Until then it works as it did.

What people see:

- What somebody types is on the other screens within a third of a second, where it took up
  to two. The line you are on stays at its height and your caret is never moved.
- Reading is no longer drawn. A change is marked only on what changed, in its own form, with
  a letter, three at most, and it goes within three and a half seconds. ⌥P, or
  `data-marble-do="show people"`, folds anybody away.
- Two answers to one thing are both kept, on the element, and offered there. Resting on an
  answer shows the whole page as it would be, and pressing gives exactly that.
- A new version of what you are typing in waits until you ask for it or leave.
- "Keep my changes to myself" gives you a version of your own that still gets everybody
  else's changes. Numbers that come out differently say what everyone sees.
- "Pick a part only you change" holds a part still while others go on. What they change there
  is offered to you.
- Pointing at a line in the list of changes draws that change on the page: words, values,
  places, sizes, what was rebuilt. Taking it back can be for everyone or only for you.

A host of your own can have all of this. Its three pieces are exported (`@bdhmin/marble/both`,
`/ledger`, `/drafts`), and `lib/records/marble-people.js` shows other people's work on pages
that have no parts runtime. [Working together](docs/COLLABORATION.md#in-a-host-of-your-own)
says what such a host has to do.

What changed underneath:

- `data-marble-both` on an element holds the answers nobody has chosen between. For a page that
  sends `both=1` this replaces last-value-wins, last-move-wins, dropping an edit to
  something removed, and the `<marble-alt>` around two versions of a sentence. Other pages and
  hosts keep the old rules.
- An op that carries typing says which letters its writer is in the middle of (`run`), and
  the text merge goes by that instead of comparing texts. Two people typing at one place keep
  every letter. Formatted sentences merge the same way.
- `sum: true` on an op that adds to a number: two at once are both counted. A stepping act
  sets it.
- `/together` on the host, `marble.together` in the page, and the events `marble:together`,
  `marble:waiting`, `marble:landing` and `marble:shifted`. A private version is a document
  named `name~id` beside the first, with its own history.
- `<meta name="marble-version">` says what the host can do (`data-marble-live`,
  `data-marble-together`). A host that says neither is treated as before.
- The parts runtime in a document is 113 KB larger (33 KB when compressed).

## 0.4.4

Every element answers for itself: it fits the room it is in, it can be held at every
level a reader sees, and taken somewhere else it is still the same thing. A document
carries its own copy of the parts runtime, so one made earlier gets this from
`marble parts runtime <file>`.

- `data-marble-fit="each"` on a container eases whatever in it does not fit, by that
  element's own width and not the window's: columns become fewer, a row wraps, a table
  turns into blocks with each value beside its column's name, a drawing keeps its words
  readable. With room again there is no trace of it. `marble-ease.js` does this alone,
  for a page with no parts.
- A selection has the levels that have no element of their own: a heading and what is
  under it, one row of a flat grid, a run of links. They are lit as one, stepped through
  with ⌥↑ and ⌥↓, and `selection().over` lists what they hold.
- What is held is named by what it says ("The row “Leeks”", "Sow indoors, Sweetcorn"),
  not by its tag.
- A drag from one thing to another keeps both ends, takes whole rows of a grid, and may
  start on a button however quick the hand.
- A copy asks about its own width where the page asked about the window's, leaves its
  place on the page behind, and keeps the tracks of a grid it was lined up with, the
  type it really had, and the rules that depended on being first or third.

## 0.4.3

Long lists of parts are quick to type in, change and select. Nothing in the language
or the commands is different. A document carries its own copy of the parts runtime, so
one made earlier gets this from `marble parts runtime <file>`.

- A key in a list of 1,000 parts reaches the screen in about 15 ms, where it took 160;
  in one of 300, 9 ms where it took 49. On a page that takes longer than a frame to draw, what is
  worked out from the words being typed follows at the next pause.
- Pressing a button, changing a value, undoing and taking in someone else's edit each
  take half the time or less.
- Dragging over things and picking one with ⌥ no longer has the browser style the whole
  page again.
- The skill says how a page's own script keeps a long list quick.

## 0.4.2

People, agents and the page's own script change a document by the same ops, and
now any of those changes can be seen and taken back by any of them.

- `marble.changes()` lists what was done to a document, by whom and in words.
  `marble.takeBack(change)` takes one back, whoever made it and however long ago,
  and keeps what came after. In a page of parts it is ⌥H, or a button with
  `data-marble-do="show changes"`. For an agent it is `marble parts changes` and
  `marble parts takeback`.
- The `declare` gesture changes what every part of a kind has, in one step: a line
  added, changed or removed, with its values and its control. In the page it is ⌥E or
  `data-marble-do="show fields"`.
- A page no longer says "saved" when it is not. What a person can see that is not
  in the file is in `marble.unsaved`, and `marble.status` says `unsaved`.
- An edit the page's script makes with nobody's hand on it is signed `page`, not
  `person`.
- A file rewritten from outside is filed as the ops that make it, including when
  it adds elements with no ids. It used to be one "whole document" change.
- Whatever can be seen can be selected, declared or not: a card, a row of links, a
  link in a sentence, a cell, a bar of a chart. What is a thing is worked out from the
  layout instead of a list of tags. A selection has a new level, `group`, for things
  that sit together. A drag may begin on a link or a button, and what is held is lit
  also when it is solid.
- `marble.op` takes a `note` and a `change`. The host's routes are `GET /changes`, and `note`,
  `change` and `back` on `POST /ops`.

## 0.4.1

Documentation only; the language, the host and the commands are those of 0.4.0.

- The pictures show on npm. The README names them by their address on GitHub.
- The pictures, the diagrams, `docs/tour.mrbl` and the starters are set in one clean
  sans: the system's on Apple, Geist where there is none. The recipe starter is no longer
  in a serif.
- The source is public, at github.com/marble-app/marble.

## 0.4.0

An element now says everything about itself in its own tag: its values and their
types, what must stay true, what can be done to it, how it is selected and what
gives way. `docs/LANGUAGE.md` is the specification.

New in the language

- `data-marble-part="bill { title: words; amount: money, min 0; … }"` declares a
  part in full. It takes the place of `data-marble-records`,
  `data-marble-record` and the JSON schema.
- `data-marble-field` covers what `data-marble-show`, `data-marble-bind` and
  `data-marble-calc` did, by the element it is on. It takes a filter for lists and an
  expression for outputs.
- Acts (`do settle: settled = yes when amount > 0`) and rules (`must: … 'why not'`).
- Selecting by dragging holds words, a value, an item, a list or a part.
  `data-marble-select` changes what a drag means on an element. Along a line it holds
  a stretch even when nothing is in it, such as a free hour on a calendar.
- `data-marble-hold` and `data-marble-fit` say what gives way when there is less room.
- A selected part can be dragged through the words of a page, which make room for it.
- An answer may hold working parts (`marbleRecords.reply`, `marble parts reply`).

New in the host

- Every batch of edits has a number. Pages merge with what they had not seen, catch
  up on what they missed, and a batch sent twice lands once.
- One element has versions of its own, with who made each, and can be taken back
  alone: `marble.versions`, `marble.versionAt`, `marble.rewind`, and ⌥Z in the page.
- `/ops` takes `by`, `batch` and `base`. New routes: `GET /ops?since=`,
  `GET /element`, `GET /source`.

New commands

- `marble new <name> --starter bills`: a working app to change. The others are
  `groceries`, `day`, `jobs`, `recipe`, `savings` and `app`.
- `marble parts check|read|do|declare|copy|paste|reply|runtime|versions|rewind`
- `marble doctor` checks declared parts, and says when a page lacks their runtime.

Fixed

- A drag from the words of one item to the words of another holds both whole. It held
  the first in part when a checkbox came before its words, and copied loose letters.
- Two edits landing within 80 ms of each other: one page could miss the other's.
- A value an agent set on an item made a second version of it when somebody had only
  pressed a button inside that item.
- Words typed just before leaving a page are filed. Going back to the first words
  after a pause is filed too, and one undo takes back one stretch of typing in rich
  words as it did in plain ones.
- Enter in rich words and in code is a line break, and stays one in the file.
- A number or a date half typed is left alone while something else on the page
  changes. Radio buttons and lists that take several values work as controls.
- A paste or an answer written to read as one thing when it is checked and as
  another when the file is opened is taken apart or refused.
- A shape removed from a drawing is drawn again when it comes back.
- Edits made while an answer was on its way survive a correction from the host
  and end up where the file has them.
- A part that declares itself, put into a page that carries the 0.3 runtime, brings the
  newer one. It landed and did nothing.
- A value nobody has given yet does not break a rule about it: a new bill with no amount
  is empty, not wrong.
- A full disk or a restart in the middle of a save loses nothing that was answered.

New in the documentation

- A README to start from, with pictures. The long version is `docs/HOW-IT-WORKS.md`, and
  `docs/tour.mrbl` is the same story as a page you can try.

Pages written for 0.3 run as they did. A host written against 0.3 keeps working with
the 0.4 page runtime. Reading `/events` directly has changed: edits come as
`event: batch` with a number, and the `ops` and `changed` events are gone.
