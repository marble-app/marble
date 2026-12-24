#!/usr/bin/env node
// The command.
//
// Marble is a folder of documents and a host that serves them, and until this
// file existed the only way to reach either was to clone the repo and run an npm
// script from inside it. Every subcommand here is a thin front for something that
// was already there — `scripts/doctor.js`, `scripts/rollback.js`, the server — so
// what this adds is reach, not behaviour.
//
// The one thing it decides on its own is *which folder*. `MARBLE_APPS` is the
// seam the rest of the codebase already reads (server/paths.js), and it must
// always be set here: unset, `appsDir()` falls back to the package's own `apps/`,
// which for an installed copy is a directory inside node_modules. Documents and
// their history would go there and never be seen again.

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

// `.env.local` first, and the order is not cosmetic. `--env-file`, which the npm
// scripts used to pass, is LAST-wins; `process.loadEnvFile` is FIRST-wins. Porting
// the flags in the order they were written would silently have made `.env`
// override `.env.local` — the file you keep a key in losing to the file you check
// in. Each call throws when the file is absent, hence the empty catch.
//
// `process.loadEnvFile` does not exist on Bun, which runs this file whenever the
// machine has no Node for the shebang to find. Bun loads `.env.local` and `.env`
// itself before the script starts, so the loop below was already a silent no-op
// there and the right thing happened by accident — but an accident is not a
// mechanism, so it falls back to reading the files. Both paths are first-wins and
// neither overwrites a variable already in the environment, which makes the
// fallback a no-op under Bun rather than a second, differing opinion.
const loadEnv = (file) => {
  if (typeof process.loadEnvFile === 'function') return process.loadEnvFile(file);
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    // A comment line cannot match: `#` is not in the key class.
    const found = line.match(/^\s*(?:export\s+)?([\w.-]+)\s*=\s*(.*)$/);
    if (!found) continue;
    const [, key, raw] = found;
    if (key in process.env) continue;
    const value = raw.trim();
    const quoted = value.match(/^(['"])([\s\S]*)\1$/);
    process.env[key] = quoted ? quoted[2] : value.replace(/\s+#.*$/, '');
  }
};

for (const file of ['.env.local', '.env']) {
  try {
    loadEnv(path.resolve(process.cwd(), file));
  } catch {
    /* not there is the ordinary case */
  }
}

// Long flags only, `--flag` or `--flag value`, plus positional arguments. Enough
// for what is here, and small enough to read.
// Every flag that takes a value has to be listed, or its value is read as a
// positional argument and the flag becomes a bare `true`. That fails quietly:
// `marble new notes --dir docs` wrote `./notes.mrbl` and said so, because
// scaffold.js asks for `typeof flags.dir === 'string'` and got a boolean.
const VALUED = new Set([
  '--port',
  '--app',
  '--parts',
  '--starter',
  '--dir',
  '--to',
  '--show',
  '--id',
  '--budget',
]);

function parseArgs(argv) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (VALUED.has(arg)) flags[arg.slice(2)] = argv[++i];
    else if (arg.startsWith('--')) flags[arg.slice(2)] = true;
    else rest.push(arg);
  }
  return { flags, rest };
}

// A message for a person, as opposed to a bug. The dispatcher prints these
// without a stack; anything else keeps its stack, because it is one.
const fail = (message) => {
  throw Object.assign(new Error(message), { expected: true });
};

const HELP = `marble — documents that are their own source

  marble <file.mrbl>          open one document in a browser
  marble <dir>                open a folder of them
  marble .                    open the folder you are in
      --no-open                 run the host but do not open a browser

  marble serve [dir]          the same thing, without opening a browser
      --port N                  which port (default 4321)
      --app name                which document / is the shortcut for
      --open                    open a browser at it

  marble new <name>           write a new .mrbl document
      --starter bills           a working app to change: app, bills, groceries,
                                day, jobs, recipe or savings
      --parts a,b,c             or a page of affordances, and which it carries
      --dir d                   where to put it (default: .)

  marble doctor [paths…]      check documents against the invariants
      --quiet                   errors and a summary, nothing else

  marble parts <verb> <file>  read and change a document's parts
      check                     what its declarations get wrong
      runtime                   put the script its parts need into the file
      read | do | declare       and copy, paste, reply, versions, rewind
      changes | takeback        what was done to an open page, and undoing any of it

  marble rollback <doc|path>  what a document can be taken back to
      --back                    take it back a step
      --to <sha>                take it back to one
      --show <sha>              print it instead of writing it

  marble outline <file>       the shape of a document, without its bytes
      --id X                    outline from one element down
      --budget N                roughly how many characters to spend

  marble init                 teach this project's coding agent about .mrbl
      --check                   fail if what it writes is missing or stale
      --hooks                   also add a Claude Code hook that runs doctor

  marble skill                the contract: what a .mrbl is and may not do
      --path                    print where it is instead of printing it

A document is HTML5 that is its own source: editing it is editing the interface.
Nothing here needs an API key — an agent editing the file with its ordinary tools
is the whole loop, and a running host reconciles the open page as the file moves.
`;

// --- serve -----------------------------------------------------------------

async function serve({ flags, rest }) {
  let target = path.resolve(rest[0] ?? '.');
  if (!fs.existsSync(target)) fail(`no such file or folder "${rest[0] ?? '.'}"`);

  // A document rather than a folder. The host serves folders, so serve the one
  // it is in and make it the document `/` lands on — which is what someone
  // naming a single file meant, and saves them naming its folder as well.
  if (fs.statSync(target).isFile()) {
    if (!target.endsWith('.mrbl')) fail(`"${rest[0]}" is not a .mrbl document`);
    if (!flags.app) flags.app = path.basename(target, '.mrbl');
    target = path.dirname(target);
  }

  const dir = target;

  // Set before the import, never after: server/index.js reads PORT, MARBLE_APP
  // and MARBLE_HOME at module scope, so an assignment afterwards is read by
  // nothing.
  process.env.MARBLE_APPS = dir;
  if (flags.port) process.env.PORT = String(flags.port);
  if (flags.app) process.env.MARBLE_APP = String(flags.app);

  // `--no-open` parses as its own flag rather than as `open: false`, so it has
  // to be read as one. It exists for the bare-path form — `marble notes.mrbl`
  // opens a browser by default, and this is how you say not to.
  //
  // The host does the opening rather than this file, because this file cannot
  // know the address: an unclaimed port walks up until it finds a free one, so
  // guessing here — as a timer and a hardcoded 4321 used to — would open a tab
  // pointed at whatever else is listening.
  if (flags.open && !flags['no-open']) process.env.MARBLE_OPEN = '1';

  await import('../server/index.js');
  return null; // the host runs until it is stopped; nothing to exit with
}

// --- the rest --------------------------------------------------------------

async function doctor({ flags, rest }) {
  // Point the default — "every document in the folder" — at the user's folder
  // rather than the package's own.
  process.env.MARBLE_APPS = path.resolve(process.env.MARBLE_APPS ?? '.');
  const { main } = await import('../scripts/doctor.js');
  return (await main([...rest, ...(flags.quiet ? ['--quiet'] : [])])) ? 1 : 0;
}

async function rollback({ rest }) {
  process.env.MARBLE_APPS = path.resolve(process.env.MARBLE_APPS ?? '.');
  const { main } = await import('../scripts/rollback.js');
  // Hand it back the argv it parses itself, flags included.
  return main(process.argv.slice(3));
}

async function skill({ flags }) {
  const dir = path.join(ROOT, 'skills', 'build-in-marble');
  if (flags.path) {
    console.log(dir);
    return 0;
  }
  // The whole contract, in the order it is meant to be read. `--print` is the
  // default because the reason to run this is to read it. Frontmatter is dropped
  // the same way server/intent.js drops it: it addresses whatever is deciding to
  // load the skill, not whoever is reading it.
  for (const file of ['SKILL.md', 'language.md', 'carrier.md', 'recipes.md']) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    process.stdout.write(text.replace(/^---\n[\s\S]*?\n---\n/, '').trimEnd());
    process.stdout.write('\n\n');
  }
  return 0;
}

const COMMANDS = {
  serve,
  dev: serve,
  start: serve,
  doctor,
  rollback,
  skill,
  new: async (args) => (await import('./scaffold.js')).main(args, ROOT),
  init: async (args) => (await import('./adapters.js')).main(args, ROOT, pkg),
  outline: async (args) => (await import('./outline.js')).main(args),
};

const [name, ...argv] = process.argv.slice(2);

// The parts tool reads its own arguments, which are not flags of this one.
if (name === 'parts') {
  process.argv.splice(2, 1);
  await import('../scripts/records.js');
  process.exit(process.exitCode ?? 0);
}

if (!name || name === 'help' || name === '--help' || name === '-h') {
  process.stdout.write(HELP);
  process.exit(0);
}

if (name === '--version' || name === '-v') {
  console.log(pkg.version);
  process.exit(0);
}

// `marble ideas.mrbl`, `marble .`, `marble ./notes` — a path where a verb was
// expected. Naming a document can only mean one thing, and serving was the
// longest thing to type for the thing people do most often, so the verb is
// optional. It implies --open, because someone who typed a path and no verb
// means "show me this"; `marble serve` is still there for when it is not.
const looksLikePath = (arg) => !arg.startsWith('-') && fs.existsSync(path.resolve(arg));

const [command, args] = COMMANDS[name]
  ? [COMMANDS[name], parseArgs(argv)]
  : looksLikePath(name)
    ? [serve, { ...parseArgs([name, ...argv]), opened: true }]
    : [null, null];

if (!command) {
  console.error(`marble: no command "${name}", and no file or folder by that name\n\n${HELP}`);
  process.exit(1);
}

if (args.opened && args.flags.open === undefined) args.flags.open = true;

try {
  const code = await command(args);
  if (code !== null) process.exit(code ?? 0);
} catch (err) {
  console.error(err?.expected ? `marble: ${err.message}` : err);
  process.exit(1);
}
