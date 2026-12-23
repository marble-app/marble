// `marble init` — teaching whichever coding agent a project uses what a .mrbl is.
//
// Five agents, five conventions, and one contract: skills/build-in-marble/. That
// contract is also the intent layer's system prompt (server/intent.js reads it at
// load), which is the reason it is one file and not several — a rule cannot be
// true of the model in the page and false of the model in the editor.
//
// So nothing here copies it. Each adapter is a pointer: a dozen lines saying what
// a .mrbl is, where the real contract lives, and what to run afterwards. Copying
// the 281-line skill into five files inside someone else's repo would recreate
// exactly the drift the single copy exists to prevent, and it would put the whole
// contract in front of every unrelated request in that repo — which is the
// failure server/providers/claude-cli.js documents at length and works to avoid.
//
// Everything written into a file the project already owns goes between markers,
// so hand-written content is never touched. The version in the opening marker is
// what makes an upgrade show up as stale rather than pass silently.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const fail = (message) => {
  throw Object.assign(new Error(message), { expected: true });
};

// The block as it should appear, markers included. `comment` is how the host file
// spells a comment: HTML for markdown, `#` for gitignore and gitattributes.
function blockOf(version, body, comment) {
  const mark = (text) => (comment === '#' ? `# ${text}` : `<!-- ${text} -->`);
  return `${mark(`marble:begin ${version}`)}\n${body}\n${mark('marble:end')}`;
}

// Replace the block if there is one, append it if there is not. Anything outside
// the markers is returned exactly as it came in.
function spliceBlock(existing, block, comment) {
  const pattern =
    comment === '#'
      ? /^# marble:begin[\s\S]*?^# marble:end$/m
      : /^<!-- marble:begin[\s\S]*?^<!-- marble:end -->$/m;

  if (pattern.test(existing)) return existing.replace(pattern, block);
  const gap = existing.trim() ? `${existing.replace(/\s*$/, '')}\n\n` : '';
  return `${gap}${block}\n`;
}

// What the agent is told. Deliberately short: the contract itself is one command
// away, and a pointer that restates it is a copy with extra steps.
function payload({ contract, command }) {
  return `## Marble documents (\`*.mrbl\`)

A \`.mrbl\` file is HTML5 that is its own source. What is on screen **is** the file:
editing the markup is editing the interface. There is no build step, no state
layer, and no separate "saved" copy — a change to the code is saved by definition.

**Before editing one**, read the contract:
${contract}

**After editing one**, check it:
\`\`\`bash
${command} doctor <file>
\`\`\`
It reports what costs the document content or addressability — a \`data-marble-id\`
used twice, an editable element holding addressed children, a fact written down
in two places that only one of them updates.

**On a large document**, read its shape before its bytes: \`${command} outline <file>\`.

Two rules that are easy to break without noticing:

- Make the smallest edit a direct-manipulation gesture could have produced. Never
  rewrite a whole \`.mrbl\` — the unit of change is what undo, diffing, merge and
  live reconcile are all built on.
- No \`render()\` that rebuilds a subtree, no state object, no \`localStorage\`, no
  framework owning a region of the page. If the file is not the truth, nothing
  else works.

**Always end by saying how to watch it happen.** A running host reconciles your
edit into the open page by node id — the change appears, scroll and caret stay put,
nothing reloads. Most people do not know that is on offer, because nothing else
works this way, so say it:

- If a host is already running, tell them the open page has already updated, and
  do not tell them to refresh. That is the commonest wrong thing to say here.
- If one is not, offer both routes in a line and let them choose — *"Want to see
  this live? I can start the host, or run \`${command} <file>\` yourself."*

Do not start a host unless they ask for it. It is a long-running process in their
terminal and it holds a port.`;
}

// The Claude Code skill is the one place a string has to be duplicated: skill
// discovery needs real frontmatter in a real file. It is copied from the source
// rather than written afresh, and --check is what keeps the two the same.
function descriptionOf(source) {
  const front = source.match(/^---\n([\s\S]*?)\n---/);
  const found = front?.[1].match(/^description:\s*(.+)$/m);
  return found ? found[1].trim() : 'How to build in Marble — the .mrbl format.';
}

export function plan({ version, contract, command, description, has }) {
  const body = payload({ contract, command });
  const short = `## Marble documents (\`*.mrbl\`)

This project contains \`.mrbl\` files — HTML5 documents that are their own source.
Before editing one, read \`.claude/skills/build-in-marble/SKILL.md\`; after editing
one, run \`${command} doctor <file>\`. Never rewrite a whole \`.mrbl\` file.`;

  const files = [
    {
      path: '.claude/skills/build-in-marble/SKILL.md',
      kind: 'owned',
      for: 'Claude Code',
      content: `---\nname: build-in-marble\ndescription: ${description}\n---\n\n${body}\n`,
    },
    {
      path: 'CLAUDE.md',
      kind: 'block',
      comment: '<!--',
      for: 'Claude Code',
      content: short,
    },
    {
      path: '.cursor/rules/marble.mdc',
      kind: 'owned',
      for: 'Cursor',
      // The glob is the point: it attaches when a .mrbl is in context and costs
      // nothing on every other request in the repo.
      content: `---\ndescription: How to edit .mrbl documents\nglobs: ["**/*.mrbl"]\nalwaysApply: false\n---\n\n${body}\n`,
    },
    {
      path: '.github/instructions/marble.instructions.md',
      kind: 'owned',
      for: 'GitHub Copilot',
      content: `---\napplyTo: "**/*.mrbl"\n---\n\n${body}\n`,
    },
    {
      path: 'AGENTS.md',
      kind: 'block',
      comment: '<!--',
      for: 'Codex, and the generic convention',
      content: body,
    },
    {
      path: '.gitignore',
      kind: 'block',
      comment: '#',
      for: 'the history the host writes',
      // Not incidental. logDir() puts .marble/ inside the documents folder
      // whenever MARBLE_APPS is set, which is always true for an installed
      // copy — so without this the first commit carries gzipped snapshots.
      content: '.marble/',
    },
    {
      path: '.gitattributes',
      kind: 'block',
      comment: '#',
      for: 'treating .mrbl as the HTML it is',
      content: '*.mrbl linguist-language=HTML diff=html',
    },
  ];

  // Only if it is already there. Creating it would put Marble in front of every
  // request in the repo, which is what the scoped instructions file above exists
  // to avoid.
  if (has('.github/copilot-instructions.md')) {
    files.push({
      path: '.github/copilot-instructions.md',
      kind: 'block',
      comment: '<!--',
      for: 'GitHub Copilot',
      content: short,
    });
  }

  return { files, version };
}

// Rendered form of one entry: the exact bytes it should have on disk, given
// whatever is there now.
function render(entry, existing, version) {
  if (entry.kind === 'owned') return entry.content;
  return spliceBlock(existing ?? '', blockOf(version, entry.content, entry.comment), entry.comment);
}

const VSCODE = '.vscode/settings.json';

// JSON has no comments to hang markers off, so this one is a key merge rather
// than a block, and --check asks only whether the key is right.
function vscodeSettings(existing) {
  let current = {};
  if (existing) {
    try {
      current = JSON.parse(existing);
    } catch {
      return null; // hand-edited into something we should not rewrite
    }
  }
  const associations = { ...(current['files.associations'] ?? {}), '*.mrbl': 'html' };
  return `${JSON.stringify({ ...current, 'files.associations': associations }, null, 2)}\n`;
}

export async function main({ flags }, ROOT, pkg) {
  const cwd = process.cwd();
  const version = pkg.version;
  const check = Boolean(flags.check);

  const skillDir = path.join(ROOT, 'skills', 'build-in-marble');
  const description = descriptionOf(await fsp.readFile(path.join(skillDir, 'SKILL.md'), 'utf8'));

  // Where to tell the agent the contract is. A path inside the project is worth
  // more than a command — it is committable and costs no tool call to read — but
  // it only exists when Marble is installed here rather than run through npx.
  const rel = path.relative(cwd, ROOT);
  const installedHere = Boolean(rel) && !rel.startsWith('..') && rel.includes('node_modules');
  // Installed here, `marble` is already a bin on the local path, so the short name
  // resolves. Run through npx from anywhere else it has to be the full package
  // name — and that name is read from package.json rather than written out, so a
  // rename cannot leave a stale command in someone else's repository.
  const command = installedHere ? 'npx marble' : `npx ${pkg.name}`;

  const contract = installedHere
    ? ['SKILL.md — the rules and the op vocabulary', 'carrier.md — the window.marble surface', 'recipes.md — worked examples']
        .map((line) => {
          const [file, ...why] = line.split(' — ');
          return `- \`${path.join(rel, 'skills', 'build-in-marble', file)}\` — ${why.join(' — ')}`;
        })
        .join('\n')
    : `\`\`\`bash\n${command} skill\n\`\`\``;

  const has = (file) => fs.existsSync(path.join(cwd, file));
  const { files } = plan({ version, contract, command, description, has });

  const stale = [];
  const wrote = [];

  for (const entry of files) {
    const file = path.join(cwd, entry.path);
    const existing = await fsp.readFile(file, 'utf8').catch(() => null);
    const wanted = render(entry, existing, version);

    if (existing === wanted) continue;
    if (check) {
      stale.push(`${entry.path} ${existing === null ? 'is missing' : 'is out of date'}`);
      continue;
    }
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, wanted);
    wrote.push(`${entry.path}  — ${entry.for}`);
  }

  // VS Code settings, merged rather than blocked.
  const vsFile = path.join(cwd, VSCODE);
  const vsExisting = await fsp.readFile(vsFile, 'utf8').catch(() => null);
  const vsWanted = vscodeSettings(vsExisting);
  if (vsWanted !== null && vsExisting !== vsWanted) {
    if (check) stale.push(`${VSCODE} ${vsExisting === null ? 'is missing' : 'is out of date'}`);
    else {
      await fsp.mkdir(path.dirname(vsFile), { recursive: true });
      await fsp.writeFile(vsFile, vsWanted);
      wrote.push(`${VSCODE}  — .mrbl reads as HTML in the editor`);
    }
  }

  if (flags.hooks && !check) await writeHook(cwd, command, wrote);

  if (check) {
    if (!stale.length) {
      console.log('[marble] agent adapters are current');
      return 0;
    }
    for (const line of stale) console.error(`[marble] ${line}`);
    console.error('[marble] run: marble init');
    return 1;
  }

  if (!wrote.length) console.log('[marble] agent adapters are already current');
  for (const line of wrote) console.log(`  ${line}`);

  if (!installedHere) {
    console.log(
      `\n  These point at \`${command}\`. Run \`npm i -D ${pkg.name}\` (or \`bun add -d\n` +
        `  ${pkg.name}\`) and \`marble init\` again to point them at a path in this\n` +
        '  project instead — committable, and it pins the contract to a version.',
    );
  }
  return 0;
}

// Opt-in, and never otherwise: this writes the project's own Claude Code
// configuration. Worth offering because it is the one mechanism here that does
// not depend on a model choosing to follow an instruction — the check runs
// whether or not anything remembered to ask for it.
async function writeHook(cwd, command, wrote) {
  const file = path.join(cwd, '.claude', 'settings.json');
  const existing = await fsp.readFile(file, 'utf8').catch(() => null);

  let settings = {};
  if (existing) {
    try {
      settings = JSON.parse(existing);
    } catch {
      fail(`${path.relative(cwd, file)} is not valid JSON — not touching it`);
    }
  }

  const hook = {
    matcher: 'Edit|Write|MultiEdit',
    hooks: [{ type: 'command', command: `${command} doctor "$CLAUDE_FILE_PATHS" 2>&1 || true` }],
  };

  const post = settings.hooks?.PostToolUse ?? [];
  const already = post.some((entry) =>
    entry.hooks?.some((h) => typeof h.command === 'string' && h.command.includes('marble doctor')),
  );
  if (already) return;

  settings.hooks = { ...settings.hooks, PostToolUse: [...post, hook] };
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, `${JSON.stringify(settings, null, 2)}\n`);
  wrote.push('.claude/settings.json  — runs doctor after every edit');
}
