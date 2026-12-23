# Quickstart

This makes an app, has your coding agent change it while you watch, and takes a change
back. It needs Node 22 or newer, and no account or API key.

```bash
mkdir home && cd home
npx @bdhmin/marble new bills --starter bills   # writes ./bills.mrbl
npx @bdhmin/marble init                        # tells your agent what a .mrbl is
npx @bdhmin/marble bills.mrbl                  # opens http://localhost:4321/a/bills
```

The other starters are `groceries`, `day`, `jobs`, `recipe`, `savings` and `app`, a plain
task list.

The rest of this page writes `marble` for `npx @bdhmin/marble`. To type it that way too,
run `npm install -g @bdhmin/marble`.

## 1. Use it

Change the rent, press Settle on a bill, or click a bill's name and type. Then type a zero
too many on the rent. It is refused, and the page says why, because the rule is written on
the bill.

## 2. Look at what that did

Open `bills.mrbl` in a text editor and find Rent. The number you typed is on that line, in
`data-amount`. If the folder is in git, `git diff` shows that line and no other.

There is no save button, because each change is written as you make it.

## 3. Let your agent edit it

Open your agent in that folder and ask for something:

> add a due date to every bill in bills.mrbl

`marble init` has already told it what a `.mrbl` is, where the full contract lives,
and to run `marble doctor` when it is done. It edits the file with its ordinary
tools.

## 4. Watch the open page while it does

Do not reload. When the agent writes the file, the page takes in only what changed: the
due dates appear, and your scroll position and text cursor stay where they were.

The same is true if you edit `bills.mrbl` in your own editor. Try it with the page
open.

## 5. Undo, when something goes wrong

While the host is running, every write is preceded by a snapshot — including writes
from outside, whether that is a text editor, an agent, or another tab. It takes a
baseline of the folder when it starts, so an edit made before you ever opened the
browser is recoverable too. Edits made with no host running are not recorded.

```bash
marble rollback bills          # what it can go back to
marble rollback bills --back   # go back one step
```

In the page, ⌘Z takes back your last change and ⌥Z takes back only the part you have
selected. On Windows and Linux they are Ctrl+Z and Alt+Z.

## Opening one app, or a folder of them

A path is the whole command:

```bash
marble bills.mrbl        # one app
marble ./notes           # every .mrbl in that folder
marble .                 # the folder you are in
```

Any of those starts the host, finds a free port, and opens your browser. Naming a
file also makes that file the one `/` lands on; naming a folder, `/` goes to a
`home.mrbl` if the folder has one and the most recently changed document if not.

Three flags matter:

```bash
marble . --no-open       # run the host, leave the browser alone
marble . --port 5000     # insist on a port instead of taking the first free one
marble . --app bills     # which document `/` lands on, for a folder
```

`marble serve [dir]` is the same without opening the browser.

## Per agent

`marble init` writes one adapter per convention, so this works wherever you already
are:

| | |
|---|---|
| **Claude Code** | `CLAUDE.md` plus a real skill at `.claude/skills/build-in-marble/`. Add `--hooks` to also run the doctor automatically after every edit. Or skip `init` entirely and install the plugin — see below. |
| **Cursor** | `.cursor/rules/marble.mdc`, scoped to `**/*.mrbl` so it attaches only when one is open. |
| **Codex** | `AGENTS.md`. |
| **Copilot** | `.github/instructions/marble.instructions.md`, scoped the same way. |
| **Anything else** | `AGENTS.md`, and `marble skill` prints the whole contract to stdout. |

Run `marble init --check` in CI to catch adapters that have gone stale against
a newer Marble.

### Claude Code, without `init`

```
/plugin marketplace add marble-app/marble
/plugin install marble@bdhmin
```

That installs the contract as a skill — the real one, not a pointer to it — plus
`/marble:new` and `/marble:doctor`. It costs about 110 tokens of session context
until a `.mrbl` is actually in play, because a skill loads only its description
until something invokes it.

The plugin and `marble init` are alternatives, not steps. Use `init` when the
project has more than one kind of agent working in it, or when you want the rules
committed to the repository where a teammate gets them too; use the plugin when
Claude Code is what you use and you would rather not add files to someone's repo.
Nothing breaks if you do both.

## Large documents

`.mrbl` files can get big, and "read the whole file, then edit it" stops working
well before they do. Give the agent the shape instead:

```bash
marble outline bills.mrbl
marble outline big.mrbl --id some-element --budget 2000
```

## The chat box inside a document

Optional, and the one part that needs a model. See [CONFIG.md](CONFIG.md) — one env
var pointing at whatever agent CLI you already have, or an API key. Everything
above works without it.
