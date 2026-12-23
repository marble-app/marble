# Configuration

Everything is an environment variable, and everything has a default that works.
`marble` reads `.env.local` and then `.env` from the directory you run it in, so a
key can live beside the documents rather than in your shell.

> The order matters and is the opposite of what it looks like. `process.loadEnvFile`
> is first-wins, where node's `--env-file` flag is last-wins, so `.env.local` is
> loaded **first** in order to win. Anything already in your shell beats both.

## Installing it

```bash
npm i -D @bdhmin/marble      # or: bun add -d @bdhmin/marble
npx marble --version         #     bunx marble --version
```

Or run it without installing anything: `npx @bdhmin/marble .`. Installing it
into the project is worth the step anyway — it is what lets `marble init` point the
agent rules at `node_modules/@bdhmin/marble/skills/build-in-marble/`, a path in the
repository rather than a command, and it pins the contract to a version.

### Node, Bun, and which one actually runs

Node 22 or newer, for `process.loadEnvFile` and the built-in test runner.

Bun works, and works as more than a package manager. `bin/marble.js` opens with
`#!/usr/bin/env node`, so on a machine that has Node, `bunx marble` honours the
shebang and Bun never executes a line of Marble — it installed the package and got
out of the way. On a machine with **only** Bun, there is no `node` for the shebang
to find and Bun runs the code itself. Everything works there: `new`, `doctor`,
`outline`, `init`, `skill`, and `serve` with its file watcher and its live
reconcile over SSE.

The one thing that differs is invisible: `process.loadEnvFile` does not exist on
Bun, so Marble parses `.env.local` and `.env` itself when it is missing. Both paths
are first-wins and neither overwrites a variable already in your shell, so the
precedence above is the same on either runtime. Bun also loads those two files on
its own before the process starts, which means it used to come out right by
accident — the fallback is there so it comes out right on purpose.

## Where the documents are

| | |
|---|---|
| `MARBLE_APPS` | The folder of `.mrbl` documents. `marble serve [dir]` sets it; the default is the directory you are in. |
| | Naming a path with no verb — `marble notes.mrbl`, `marble .` — serves it and opens a browser. Naming a file also sets `MARBLE_APP` to it. `--no-open` runs the host without the browser. |
| `MARBLE_APP` | Which document `/` lands on. Falls back to the most recently modified one. |
| `MARBLE_HOME` | A document to treat as the index, if the folder carries one. |
| `PORT` | Default `4321`. `marble . --port N` sets it. |
| | Unset, a busy port is not an error: the host walks up from 4321 until it finds a free one and prints the address it actually got. Asking for a port by name means that port, and it fails rather than moving. |

`MARBLE_APPS` is the seam the rest of the system reads. It decides two things, not
one: where the documents are, and where the record of them goes. **The history
lives beside the documents** — `<your-folder>/.marble/` — holding a gzipped
snapshot of every state each document has been in. `marble init` adds it to
`.gitignore`; without that, your first commit carries the snapshots.

Running the host without `MARBLE_APPS` set points it at the package's own `apps/`
directory, which for an installed copy is inside `node_modules`. The `marble`
command always sets it, so this only comes up if you run `server/index.js`
directly.

## The intent layer

Only the chat box *inside* a document needs any of this. Direct manipulation,
editing the file by hand, agent edits, live reconcile, doctor, and rollback all
work with nothing configured.

The first of these that applies wins:

| | |
|---|---|
| `MARBLE_PROVIDER` | Name one explicitly: `cli`, `anthropic`, `openai`, `claude-cli`. |
| `MARBLE_CLI_CMD` | Any agent CLI you already have. |
| `ANTHROPIC_API_KEY` | The Messages API. |
| `OPENAI_API_KEY` | Chat completions. |
| `claude` on `PATH` | The Claude CLI, with no tools and no working directory. |

Explicit configuration beats ambient discovery on purpose: if you set
`MARBLE_CLI_CMD` and also happen to have a stale key in your shell, you meant the
former.

With none of them set, the host says so at boot and says that direct manipulation
still works, and `POST /intent` answers `503` with `{"hint": "no-provider"}` and
the same message.

### Using the agent CLI you already have

```bash
MARBLE_CLI_CMD="codex exec -"                    # Codex
MARBLE_CLI_CMD="copilot -p"                      # Copilot
MARBLE_CLI_CMD="cursor-agent -p"                 # Cursor
MARBLE_CLI_CMD="claude -p --allowedTools '' --safe-mode"
```

These are a starting point rather than a lookup table, and Marble deliberately
does not go looking for them on your `PATH`: vendors move their flags, and a host
that silently picked a CLI whose flags had changed would fail as a mystery rather
than as a message.

The prompt goes to the command on **stdin**, never in its arguments, and it is run
without a shell — a document's text is arbitrary bytes and a command line is not
a safe place to put them. It runs in a temp directory by default, because an agent
CLI started inside a repository reads that repository's `AGENTS.md`, skills, hooks
and MCP servers, and hands all of it to a process being used here as a text box.

| | |
|---|---|
| `MARBLE_CLI_SYSTEM` | Where the contract goes: `prepend` (default), `flag:--system-prompt`, or `env:NAME`. |
| `MARBLE_CLI_CWD` | Override the temp directory. |
| `MARBLE_CLI_JSONL` | `1` if the command emits one JSON event per line. |
| `MARBLE_CLI_TEXT` | `1` to also use it for the semantic-zoom fast path. Off by default: that path wants the reply to *be* the phrase, and a chatty CLI answers "Here's your phrase: …". |
| `MARBLE_CLI_ATTEMPTS` | Retries on a transient failure, default 2. |

The reply does not have to be bare JSON. A command that opens with "Sure! Here's
the change:" and then a fenced block works, because the JSON is found inside
whatever prose came with it.

### An OpenAI-compatible endpoint

| | |
|---|---|
| `OPENAI_API_KEY` | Omitted entirely when the server wants no key. |
| `MARBLE_OPENAI_BASE_URL` | Default `https://api.openai.com/v1`. Point it at Ollama or anything else speaking that shape. |
| `MARBLE_OPENAI_MODEL` | Default `gpt-4o`. |

### Tuning

| | |
|---|---|
| `MARBLE_MODEL` | Which model answers an intent. |
| `MARBLE_FALLBACK_MODEL` | Used when the first is unavailable. |
| `MARBLE_ZOOM_MODEL` | The text fast path, where latency matters more than depth. |
| `MARBLE_THINKING_BUDGET` | Thinking tokens, default 4000. |
| `MARBLE_MAX_TOKENS` | Ceiling on the answer. |
| `MARBLE_CLAUDE_BIN` | Where the Claude CLI is, if not on `PATH`. |
| `MARBLE_CLAUDE_EFFORT` | Default `high`. An answer nobody is watching wants more thinking and less wandering. |
| `MARBLE_CLAUDE_ATTEMPTS` | Retries on a transient failure, default 2. |

## Working in this repository

`npm run dev` runs `server/index.js` directly rather than going through
`bin/marble.js`, and deliberately. The command always sets `MARBLE_APPS`, which
would move a folder's history from `.marble/` to `apps/.marble/` and split it
from where `npm run rollback` looks. Installed copies have no such history to
move.
