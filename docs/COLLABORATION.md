# Working together in one file

Ada and Ben share a page of household bills. Ada is on her laptop and Ben is on his
phone. Ben renames the internet bill while Ada changes the electricity, and an agent is
adding a column for due dates. Each of them sees the others' changes as they are made,
nobody loses a word, and nobody has to stop.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="figures/together-typing-dark.webp">
  <img src="figures/together-typing-light.webp" alt="Ada’s page of bills while Ben types “and phone” after Internet. His words are tinted, with his caret behind them and a small B." width="620">
</picture>

This page explains how that works: what the language gives a merge to work with, what
happens to a change on its way to the other screens, and what each person sees. The app
on the page has no code for any of it. Everything below holds for any page written in
[the language](LANGUAGE.md), served by a host that supports it, and Marble's own does.

## Why the file makes this possible

Most apps that several people can use keep the document in a structure built for merging,
and draw the page from it. Marble has no second structure. In a Marble file every fact is
written on the element it is about, and every element has an id:

```html
<li data-marble-id="water" data-marble-part="bill { title: words; amount: money }"
    data-amount="48"><span data-marble-id="w1" data-marble-field="title">Water</span> …</li>
```

So a change can be small enough to say in one line. `{ type: 'setAttr', id: 'water', name:
'data-amount', value: '52' }` is Ben setting the price of one bill, and it says nothing
about the rest of the page. Marble calls this an op. Three things follow from it:

- **Most changes made at the same time do not meet.** Ticking the milk and changing the
  number of eggs are two facts on two elements, so both are simply done.
- **Where two do meet, Marble knows what they are about.** A price, a sentence, a place in
  a list and an element's existence each have their own way of being merged.
- **Everything about working together is made of the same ops.** A choice between two
  prices, a private version, a preview and taking a change back are all lists of ops,
  so one merge serves all of them.

The work is shared out like this:

| Layer | What it does for people working together | Where |
|---|---|---|
| The file | Says what each thing is, and holds an open choice until somebody settles it | the `.mrbl` file |
| The parts runtime | Draws other people's changes, offers choices, shows what each comes to, and draws the history | `lib/records/` (`marks.js`, `together.js`, `preview.js`, `diff.js`), copied into the file |
| The carrier | Sends what you type, takes in what others do, and keeps your line and caret where they are | `runtime/marble.js`, added when the page is served |
| The host | Numbers each batch, merges it, writes the file, and keeps private versions in step | `server/` (`sync.js`, `both.js`, `merge-text.js`, `drafts.js`) |

## One change, from one screen to the other

Ben types "and phone" after Internet.

1. **On his page** the letters appear as he types. Every 70 milliseconds or so the
   carrier sends the sentence as one op, with the number of the last change it has seen
   and which letters he is in the middle of.
2. **The host** compares that number with its own. If something landed in between, it
   works out what Ben's change comes to on top of it, writes only those bytes in the
   file, and gives the batch the next number.
3. **Every other open page** hears the batch as it lands, and changes that one element.
   95 letters in 100 reach the other screen within 300 milliseconds of the key.
4. **Ada's page** keeps her line at the height it was, by scrolling the same distance if
   something above it grew. Her caret, her selection and anything she is dragging are left
   alone.
5. **The parts runtime** tints the words that changed and puts a B beside them, then takes
   both away.

An edit made with no connection waits in the browser and goes through the same steps
later, with the number it was made at. An agent or a text editor that rewrites the whole
file takes part too: the host compares the file with what it had, works out the ops, and
sends those.

## Two changes at the same moment

"At the same moment" means that neither writer had seen the other's change. It may be a
tenth of a second or a day offline.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="figures/together-rules-dark.webp">
  <img src="figures/together-rules-light.webp" alt="What two changes made at once become. Two different things: both. One line, two places: both. One line, the same place: one after the other. Adding one to a number twice: both counted. Two prices: one in effect, the other beside it. Removed and changed: it stays, and says who removed it." width="620">
</picture>

| What the two changed | What everyone then has |
|---|---|
| Different things, or different values of one thing | Both |
| Words in different places of one line | Both, merged letter by letter, bold and links included |
| New words typed in the same place | Both, one after the other |
| The same words, rewritten two ways | Both kept, and somebody chooses |
| A number each added to with a button | The sum |
| The same value, set two ways | Both kept |
| Classes, styles, or what a part declares | Brought together piece by piece, and both kept only for the same piece |
| The place of one item, moved two ways | It stands where it was put first, and the other place is offered |
| One moved it to another list, the other moved it within the old one | It is in the other list |
| Moved to two different lists | It is in the first, and the second is offered, state and place together |
| One press each, that break a rule of the page between them | The first stands. The second is offered whole, with the rule's words |
| One shut it (an order placed, a check started again), the other changed it or pressed what waited for it | What shut it stands. The other is told why theirs was not done, and it is kept for when it can be |
| Both did the same thing (two people approve it) | It is done once |
| One removed it, the other changed it | It stays, and says who removed it |
| One removed it, the other started using it | It stays, and says what uses it |
| One rebuilt a part, the other worked inside it | The work is done again in the new part, and where it has no place there, both kept |

### When both are kept

Some pairs cannot be merged: a bill is $52 or it is $45. The one that reached the host
first stays in effect, so the page always works. The other is written beside it, in one
attribute on the same element:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="figures/together-both-dark.webp">
  <img src="figures/together-both-light.webp" alt="Three steps. The water bill holds 52 and, beside it, that Ada said 45. The page offers Use Ada’s: $45 or Keep this. Choosing is two ordinary ops: the value, and the attribute taken off." width="620">
</picture>

The rest of the page does not move. A list is still a list, and a row is still a row. The
choice is in the file, so every screen shows the same one, an agent can read it, and it is
still there tomorrow. Choosing is an ordinary edit with its own line in the history. It
can be taken back like any other, and that brings the choice back with it.

Resting the pointer on an answer shows the page as it would be, with everything that
follows from it: the shares, the totals, the row that comes or goes. The keyboard does the
same on focus, and a finger does it while it is held down.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="figures/together-choice-dark.webp">
  <img src="figures/together-choice-light.webp" alt="Two people renamed the internet bill, one to Fiber and one to Broadband. The pointer is on Keep both, and the bill reads Fiber / Broadband." width="620">
</picture>

The preview is a copy of the page, laid over the page, with the answer's ops run on it. The
press then runs those same ops on the page, which is why the two agree. Nothing is written
by looking.

### Several people in one line

A merge usually compares the text before with the text after and guesses what was typed.
That guess fails while two people are typing at the same place. If Ada has typed the "t" of
tea and Ben the "t" of toast, the two texts are equal, and a comparison sees one letter
where there were two.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="figures/together-letters-dark.webp">
  <img src="figures/together-letters-light.webp" alt="Ada types tea and Ben types toast after Milk. Comparing texts takes their first letters for one letter and ends with Milk teaoast. Marble keeps Milk tea toast." width="620">
</picture>

So an op that carries typing also says which stretch of the line its writer has written
without a break. The host merges by those stretches, and the page uses the same ones to keep
your caret behind the word somebody else is still in the middle of. Bold and links are
carried through the same merge.

## What you see of other people

Reading, scrolling and selecting are never shown. A change is shown only where it happened,
in the form the change has, and it goes by itself.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="figures/together-screen-dark.webp">
  <img src="figures/together-screen-light.webp" alt="What is drawn for what somebody else does. Reading: nothing. Typing: their words and caret with a letter. A number: the new value and what it was. Something removed: a line. Something further down: a letter in the corner. New contents for what you are typing in: your line stays." width="620">
</picture>

- At most three marks are on the screen at once, however many people are working.
- What your own phone does is drawn without a letter on your laptop, because it is you.
- An agent has a color of its own, and what it is about to change has a thin dashed edge.
- A change you cannot see from where you are becomes one letter in the corner. Pressing it
  takes you there.
- The same corner control, or ⌥P, sets whose changes are drawn: as they happen, only near
  you, or never. Folding somebody away hides their marks. Their changes still arrive.

If somebody gives the sentence you are typing in new contents, your line stays as you have
it. The page says so beside the line and brings the new one in when you ask, or half a
second after you leave. If you had both written, both are kept.

## A version of your own

Ada wants to see what the month looks like if the electricity comes to $200, without
changing it for Ben. She turns on "Keep my changes to myself" in the same panel.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="figures/together-own-dark.webp">
  <img src="figures/together-own-light.webp" alt="Ada’s own version. Her electricity is 200, and under each number that differs is what everyone sees: 907 and 48. In the corner: Only you see your changes, Share, Use everyone’s." width="620">
</picture>

Every number that comes out differently says what everyone else has. This is a second
document, and the host keeps the two in step:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="figures/together-copies-dark.webp">
  <img src="figures/together-copies-light.webp" alt="Everyone’s home and Ada’s own home~k3f9. Ben’s edits go into Ada’s as they land, merged over what she has changed. Ada’s go to everyone’s when she shares, each still the edit it was, on the version she saw." width="620">
</picture>

- **Coming in**, each change that lands for everyone is done in her copy as well, merged over
  what she has changed. Where they differ, her copy keeps hers and notes what everyone has.
- **Going out**, her changes land one by one as the edits they were, each on the version of
  the page she had when she made it. Sharing is therefore the merge an edit made offline
  already goes through. What cannot be merged is offered as a choice, and nothing is dropped.

"Use everyone's" lets go of the copy. Both buttons show their result first. Her phone is in
the same version as her laptop, and the version is still there after the host restarts.

## A part somebody is working on

Working on the whole page together is the ordinary way, and nothing has to be selected for
it. Somebody who wants a part to hold still presses "Pick a part only you change" in the
panel under ⌥P. That is a separate tool: press a thing, press a heading for everything
under it, or sweep over several.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="figures/together-part-dark.webp">
  <img src="figures/together-part-light.webp" alt="Ada holds Electricity and Internet, with a dashed edge and a grip at each end. A label says Ben changed one thing here, with Take in, See each and Leave out. The pointer is on Take in, and the bill shows 200." width="620">
</picture>

What Ben then changes inside it becomes a version of his, by the same means as above. He
sees his change at once, and Ada is offered it when he leaves the part: all of it, one
thing at a time, or not. If she leaves it out he is told, and it is still his to keep or
drop. Outside the part, everything lands for everyone as usual.

This is not a lock. The person who was there first has the first say, others can go on
working, and a part is let go of by itself two minutes after its holder has closed the page
(ten for an agent).

## Agents

An agent takes part in the same way as a person, whichever way it works. It can send ops,
write the file with its ordinary tools, or run `marble parts do`. Its changes are signed with
its name, are drawn in its own color, and can be taken back one at a time. If it changes a part
Ada holds, the host makes its change an offer and tells the agent where the change went. An
agent can also hold a part while it rebuilds it, and what Ada does there in the meantime
is offered to the agent.

## The history

⌥H, or a button with `data-marble-do="show changes"`, lists what has changed and who changed
it. Pointing at a line shows that change on the page itself.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="figures/together-history-dark.webp">
  <img src="figures/together-history-light.webp" alt="The list of changes beside the page. The line electricity 96 to 120 is pointed at, and the page shows 120 with was 96, and 48 struck beside 60." width="620">
</picture>

Each kind of change is drawn as what it is: words struck and added, a value beside the one it
was, a row that came or the gap one left, the place a thing moved from, its old edges when it
was resized, and the old one beside the new when it was rebuilt. "Before" and "After" show the
page as it was on either side of it.

"Take back" undoes that one change and leaves everything done since, on every screen, with a
line of its own that can be put back. "Only for me" does it in a version of your own. The host
works out the ops for this, and the picture is those ops run on a copy, so what you are
shown is what you get.

## Which part does what

| Working together as | What carries it |
|---|---|
| One person on a laptop and a phone | The same ops. Marks are unsigned, and a private version is on both |
| Several people reading | Nothing is drawn. The panel under ⌥P says who has the page open |
| Several people writing in one sentence | Typing stretches, merged letter by letter |
| Several people changing values, order, layout | One op per fact, merged by what the fact is |
| Two people meaning different things | `data-marble-both` on the element, a preview of each answer, an ordinary edit to settle it |
| Somebody trying something out | A second document kept in step, shared as the edits it was made of |
| Somebody taking charge of a part | A held part, with others' changes to it offered as versions |
| People and agents | The same ops, or a rewritten file turned into ops |
| Somebody offline | The edits wait with the number they were made at, and merge later |
| Numbers worked out from other numbers | Never stored. Each page works them out from its own facts, and says what everyone has where they differ |
| Looking back, and undoing | The numbered list of changes, drawn on a copy, taken back by new ops |

## In a page you are writing

Nothing has to be added. These are there for a page that wants the controls in its own
place, or wants none:

| | |
|---|---|
| `data-marble-do="show people"` | a button that opens who is here and what is drawn |
| `data-marble-do="keep mine"`, `"share"`, `"use everyone's"` | into a version of your own, and out of it |
| `data-marble-do="pick an area"` | the area tool |
| `<html data-marble-together="off">` | draws nothing and offers nothing. Changes still arrive |
| `marble.together` | the same from a script: `state`, `keepMine()`, `share()`, `drop()`, `hold(elements)`, `letGo()`, `take(id)`, `leave(id)`, `name(text)` |
| `marble:together`, `marble:waiting`, `marble:landing`, `marble:shifted` | events on `document`: who is here changed, something waits, a change is about to land, your line moved this far |

A script that sends a number somebody adds to, such as a count of votes, can put `sum: true`
on the op, and two people adding at once are both counted. An `insert` with `once: true` whose first
element has an id that is there already changes nothing.

## How it is tested

The design was made as 153 small examples of people and agents in everyday apps, judged by 24
checks. Each check has a limit, and a test that measures it on real pages on a real host, with
two to six people in them.

| Check | Limit | Measured in |
|---|---|---|
| Your place holds when something lands above | 2 px | `together-browser`, `people-long-list-browser` |
| Your caret, selection and drag are left alone | never taken | `together-browser`, `people-typing-browser` |
| Nothing is lost without telling you | 0 words | `people-sessions-browser`, `both`, `drafts`, `convergence` |
| Everyone ends with the same page | same bytes | `people-sessions-browser`, `both`, `convergence` |
| Looking stays silent | nothing drawn | `people-marks-browser` |
| Little is drawn away from your hands | 1.5% of the screen | `people-marks-browser` |
| Never a crowd | 3 marks | `people-marks-browser` |
| Marks leave by themselves | 3.5 s | `people-marks-browser` |
| Other people can be folded away | nothing drawn | `people-marks-browser` |
| Only what changed is marked | 3 times its size | `people-marks-browser` |
| Nothing you need is covered | 20 px² | `people-marks-browser`, `people-choices-browser` |
| Changes arrive live | 300 ms for 95 keys in 100 | `together-browser` |
| A change is shown in its own form | every kind | `people-marks-browser` |
| It says whose it is | every one | `people-marks-browser` |
| A choice is settled quickly | 2 presses | `people-choices-browser` |
| Every choice shows its result first | equal to the result | `people-choices-browser` |
| Every change in the history can be seen | every kind | `people-history-browser` |
| Looking changes nothing | 0 bytes | `people-choices-browser`, `people-history-browser` |
| Taking back is exact | 0 differences | `people-history-browser` |
| Taking back shows on both screens | every one | `people-history-browser` |
| A held part holds still | 0 changes | `people-versions-browser`, `together` |
| The first sweep takes the right part | 1 gesture | `people-versions-browser` |
| A number that differs says so | every one | `people-versions-browser` |
| Merging loses nothing | 0 words | `people-versions-browser`, `drafts` |

The browser tests run in Chromium, Firefox and WebKit. Beside them are simulations with no
browser: two to four writers, thousands of random edits, late and out of order, where every
copy has to end with the same bytes and every typed word has to be in them. `MARBLE_SYNC_SCALE=10`
runs ten times as many. A run that fails prints its seed.

```bash
node --test test/both.test.js test/drafts.test.js test/convergence.test.js test/merge-text.test.js
npm run test:e2e        # MARBLE_TEST_BROWSER=firefox for the others
```

## In a host of your own

Marble's own host does all of this in `server/index.js`. Another host needs:

- **The meta.** `<meta name="marble-version" content="12" data-marble-live="70" data-marble-together data-marble-transient>`
  on the page as served. `data-marble-live` is how many milliseconds typing may wait before it is
  sent. `data-marble-together` says the host keeps both sides of a clash, private versions and held
  parts. Add `data-marble-streams="events"` when it has no WebSocket. `<meta name="marble-me">` and
  `<meta name="marble-who">` name somebody the host has signed in.
- **Both answers.** A batch sent with `both=1` goes through `rebaseBoth` (`@bdhmin/marble/both`) in
  place of `rebaseBatch`, over what `missedIn` and `ownIn` (`@bdhmin/marble/ledger`) say its sender
  had not seen.
- **Private versions and held parts.** `createDrafts` (`@bdhmin/marble/drafts`) needs a ledger, a way
  to read and write a document, and somebody to tell. `files` says where its notes go when documents
  are not laid out as they are here:

  ```js
  createDrafts({ ledger, take, write, checkpoint, heard, changed,
    files: { logDir, appPath, documentOf, noteName } });
  ```

- **The people layer.** A page of parts brings its own. For any other page, put
  `lib/records/marble-people.js` into it as you serve it, transiently, like the carrier. It wires
  nothing of the page's and stands aside where the page has it already. It can come late, when
  somebody else opens the page: until then set `marble.together.shows = true`, which is the promise
  that two answers will be shown.
- **Agents.** A host that draws its agents' work itself says `data-marble-draws="agents"` on the same
  meta, and the layer draws only people.

## Limits

- The host decides the order. Two pages with no host between them cannot merge.
- A page's own script that draws outside the parts language is not run in a preview. What it
  draws stays as it was until the choice is made.
- Two people who rewrite the same words are asked. Marble does not decide which is better.
- Who somebody is comes from what their page says. A host for more people than you know has to
  sign them in and set the name itself.
- A host that does not know about any of this gives the older behavior: the last value wins, and
  two versions of one sentence stand side by side in a `<marble-alt>`.
- Phones were tested as small touch screens in a desktop browser, not on a phone in the hand.

## Drawing these pictures again

`node scripts/together-pictures.js` opens the bills starter for two people and photographs what
happens. The drawings are in `docs/diagrams/together.html`.
