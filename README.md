# Marble

Marble makes small apps out of single HTML files. Each `.mrbl` file is a whole app, and
using the app changes the file: tick an item, and the tick is written on that item, in
the file on your disk. There is no database and no save button.

You can build one by hand or ask a coding agent for it. Either way you can keep changing
it while it is open.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/bills-dark.webp">
  <img src="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/bills-light.webp" alt="A Marble app: household bills, with who paid each one, each person’s share, and who owes whom." width="620">
</picture>

## Get started

You need Node 22 or newer. There is no account and no API key.

```bash
npx @bdhmin/marble new home --starter bills   # writes home.mrbl
npx @bdhmin/marble home.mrbl                  # opens it in your browser
```

Change the rent, then look in `home.mrbl` with a text editor. The new number is in there.

To have your coding agent work on it too, tell the agent what the file is:

```bash
npx @bdhmin/marble init                       # Claude Code, Cursor, Codex, Copilot
```

Then ask for something, such as "add a column for the due date to home.mrbl", and leave
the page open. The change arrives in it without a reload.

To type `marble` instead of `npx @bdhmin/marble`, install it with
`npm install -g @bdhmin/marble`. The [quickstart](docs/QUICKSTART.md) goes further, one
step at a time.

## The problem

When you tick milk on a shopping list, most apps write that down four times: on the
screen, in the page's memory, in a message to a server and in a database. Somebody has to
write the code that keeps the four in agreement. Where that code misses a case, your tick
is gone after a reload, or your roommate never sees it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/four-copies-dark.webp">
  <img src="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/four-copies-light.webp" alt="Ticking milk. In most apps four things change: the screen, the page’s memory, a message to the server and a row in the database. In Marble one thing changes: the item in the file.">
</picture>

Undo, working offline, two people at once, and copying a thing from one app to another
each need more of that code. It is most of the work in a small app, and it is easy to
leave out, because none of it shows on the screen.

## How Marble solves it

In Marble the tick is written once, on the item itself. There is no second copy to
disagree with. Everything else an element needs is written on it too: what its values are,
what must stay true, what can be done to it, and what gives way when there is less room.

```html
<li data-marble-part="bill {
      title: words;
      amount: money, currency USD;
      settled: yes/no;
      must: amount <= 2500 'Check the amount';
      do settle: settled = yes when amount > 0
    }" data-amount="1850">
  <span data-marble-field="title" data-marble-hold="firm">Rent</span>
  <input type="number" data-marble-field="amount">
  <button data-marble-do="settle" data-marble-hold="yield">Settle</button>
</li>
```

That is the whole of a working bill. No other code runs it. Because Marble can read what
the element is, it can do the rest for every element of every app:

| You can | Because |
|---|---|
| Close the page at any time and lose nothing | Each change is written to its element in the file as you make it |
| Undo anything, or only the thing you picked | Every element keeps its own versions, with who made each |
| Trust the numbers | A rule sits on the element it is about, and a change that breaks it is refused with the reason |
| Work with someone else, or offline | Edits name one element each, so Marble can merge them |
| Select a value, an item or a whole list by dragging | Marble knows where each one starts and ends |
| Copy a part into another app, where it still works | Its values, rules and look travel with it |
| Use it at any width | Each piece says whether it holds firm or gives way |
| Have an agent change it while you use it | The agent edits the same file, and the open page takes in only what changed |
| Read it, search it, email it or keep it in git | It is one HTML file. To open a copy without Marble, end its name in `.html` |

## Six apps to start from

Each is one command, such as `npx @bdhmin/marble new list --starter groceries`. What you
get is a working app to change.

<table>
<tr>
<td width="33%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/bills-dark.webp">
  <img src="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/bills-light.webp" alt="A list of household bills, each with who paid, the share and a Settle button.">
</picture>

**Bills**<br>Split the rent and utilities, and see who owes whom<br>`--starter bills`

</td>
<td width="33%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/groceries-dark.webp">
  <img src="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/groceries-light.webp" alt="A grocery list with a tick, an amount, an aisle and a price on each item.">
</picture>

**Groceries**<br>Plan the list on a laptop, tick it off on a phone<br>`--starter groceries`

</td>
<td width="33%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/day-dark.webp">
  <img src="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/day-light.webp" alt="A day from nine o’clock with a dentist appointment and a team meeting on it.">
</picture>

**Day**<br>Drag across a free hour to book it<br>`--starter day`

</td>
</tr>
<tr>
<td width="33%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/jobs-dark.webp">
  <img src="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/jobs-light.webp" alt="Three columns of job applications: applied, interviewing and offer.">
</picture>

**Jobs**<br>Move an application along, once it has an interview date<br>`--starter jobs`

</td>
<td width="33%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/recipe-dark.webp">
  <img src="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/recipe-light.webp" alt="A recipe for chicken tacos with a card of ingredients set into the words.">
</picture>

**Recipe**<br>Change how many it serves, and drag the ingredients to the step you are on<br>`--starter recipe`

</td>
<td width="33%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/savings-dark.webp">
  <img src="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/savings-light.webp" alt="A calculator with a price, the amount saved so far and the months to go.">
</picture>

**Savings**<br>See what to put away each month<br>`--starter savings`

</td>
</tr>
</table>

`--starter app` is a plain task list, the shortest one to read.

## Under the hood

A change travels as one small edit, called an op, that names one element. Here is a tick
on its way from your finger to the file and to your roommate's phone.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/a-change-travels-dark.webp">
  <img src="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/a-change-travels-light.webp" alt="A tick in five steps. The page changes the element at once, sends an op naming it, Marble writes only those bytes in the file, the edit gets a number, and every open copy of the page is told.">
</picture>

If your roommate added eggs in the same moment, their edit also carries a number, so
Marble knows neither of you had seen the other's and keeps both. When an agent or a text
editor changes the file directly, Marble compares it with what it had, works out the ops,
and sends them on like anyone else's.

| Piece | What it does | Where it is |
|---|---|---|
| The file | Holds the app: its words, look, values and rules | `home.mrbl` |
| The parts runtime | Reads what each element says about itself, and does the rules, selecting, copying and fitting | Inside the file |
| The carrier | Sends ops, takes in other people's, and keeps undo | Added when the page is served |
| The host | Merges ops, writes the file and keeps its versions | The `marble` command on your computer |

[How Marble works](docs/HOW-IT-WORKS.md) is the long version.

## Working with other people

Open the page from another computer or a phone on your network, at your computer's address
and the same port, and both of you can use it at once. What they change appears as they change it, with their letter on it for a
moment. Reading is never shown, and your own line and caret stay where they are.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/together-choice-dark.webp">
  <img src="https://raw.githubusercontent.com/marble-app/marble/main/docs/figures/together-choice-light.webp" alt="Two people renamed one bill. The page offers Use yours, Keep this and Keep both, and shows the bill as it would be with Keep both." width="620">
</picture>

If two of you change the same thing, both answers are kept, and pointing at one shows the
page with it. You can keep your changes to yourself until you share them, work on a part
while others go on, and point at any line of the history (⌥H) to see what it changed and
take it back. [Working together](docs/COLLABORATION.md) shows how it works.

## Working with a coding agent

`marble init` writes the rules for `.mrbl` files where your agent already looks for them.
The agent then edits the file with its ordinary tools. It can check its work with
`marble doctor`, and you can take back a bad change with `marble rollback`.

In Claude Code there is also a plugin, which adds `/marble:new` and `/marble:doctor`:

```
/plugin marketplace add marble-app/marble
/plugin install marble@bdhmin
```

## Commands

| | |
|---|---|
| `marble <file or folder>` | Open one app, or a folder of them |
| `marble new <name> --starter bills` | Write a new app from a starter |
| `marble init` | Tell this project's coding agent about `.mrbl` files |
| `marble doctor <file>` | Check a file, and say what is wrong with it |
| `marble rollback <name> --back` | Take back the last change |
| `marble outline <file>` | Print the shape of a large file, for an agent to read first |
| `marble parts check <file>` | Check what the elements say about themselves |
| `marble skill` | Print the rules for writing one |

`marble --help` lists every option.

## What it suits, and what it does not

Marble suits an app for yourself, a household or a small team: a list, a tracker, a plan,
notes, a calculator.

It does not suit a public site with accounts, because its host believes whoever can reach
it. It does not suit more data than one page can hold, because the app is one file. And it
is early: the format can still change between versions, so keep anything you cannot lose
in git as well. Apps made with 0.3 and 0.4 still run in 0.5.

## More to read

- [Quickstart](docs/QUICKSTART.md): your first app, your agent, and undo
- [The language](docs/LANGUAGE.md): everything an element can say about itself
- [Working together](docs/COLLABORATION.md): how changes are merged, shown, kept back and taken back
- [How Marble works](docs/HOW-IT-WORKS.md): the edit path, the format and the example apps
- [Configuration](docs/CONFIG.md): ports, folders, and a model for the chat box inside a page
- [Specification](SPEC.md): the principles, the roadmap and the open questions
- [Changes](CHANGELOG.md)

The figures above can be tried rather than looked at. Clone the repository, run
`npm install`, then `node bin/marble.js docs/tour.mrbl`.

## Working on Marble

```bash
npm install
npm run dev        # opens docs/, with the tour in it
npm test           # unit tests, then the browser tests
```

MIT licence.
