// What has to be true for Marble to work somewhere that is not this repo.
//
// The failure this exists to catch is quiet and total: server/intent.js reads
// skills/build-in-marble/ with a synchronous readFileSync at module load, to
// build the system prompt. Leave `skills/` out of the published files and the
// host does not degrade — it throws on import, for everyone, always. The same
// goes the other way for `.env.local`, which sits in the working directory npm
// packs from and holds a real API key.
//
// So the manifest is asserted rather than assumed, and the scaffolder is held to
// the standard the doctor sets, because a starter document that fails the first
// check a recipient runs is worse than no starter document.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { compose, readParts } from '../bin/scaffold.js';
import { examine } from '../scripts/doctor.js';
import { main as init } from '../bin/adapters.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

const manifest = () => {
  const out = execFileSync('npm', ['pack', '--dry-run', '--json'], { cwd: ROOT, encoding: 'utf8' });
  // npm 11 and before answer with a list; npm 12 with an object keyed by name.
  const packed = JSON.parse(out);
  const entry = Array.isArray(packed) ? packed[0] : Object.values(packed)[0];
  return entry.files.map((f) => f.path);
};

test('the tarball carries everything the host reads at import time', () => {
  const files = manifest();
  for (const needed of [
    // Read synchronously by server/intent.js to build SYSTEM.
    'skills/build-in-marble/SKILL.md',
    'skills/build-in-marble/carrier.md',
    // Served to the page; the document is not editable without it.
    'runtime/marble.js',
    // Named by SKILL.md as the template documents copy from, and read by
    // `marble new`.
    'lib/affordances.js',
    'templates/blank.mrbl',
    'templates/app.mrbl',
    'lib/records/marble-records.js',
    'skills/build-in-marble/language.md',
    'docs/LANGUAGE.md',
    'bin/marble.js',
    'LICENSE',
    // @bdhmin/marble/sync, which the drive host rebases batches with, and the
    // merge the page inlines.
    'server/sync.js',
    'server/merge-text.js',
  ]) {
    assert.ok(files.includes(needed), `${needed} is missing from the package`);
  }
});

test('the tarball carries nothing private', () => {
  const files = manifest();
  for (const prefix of [
    '.env', // a real key lives in .env.local
    'apps/', // the author's documents, not the recipient's
    'atlases/',
    'test/',
    '.marble/',
    'tools/',
  ]) {
    const leaked = files.filter((file) => file.startsWith(prefix));
    assert.deepEqual(leaked, [], `${prefix} leaked into the package`);
  }
});

test('the sync core is importable by its package name', async () => {
  const sync = await import('@bdhmin/marble/sync');
  for (const name of ['applyBatch', 'rebaseBatch', 'mergeText', 'fixesFor']) assert.equal(typeof sync[name], 'function', name);
  const merge = await import('@bdhmin/marble/merge-text');
  assert.equal(merge.mergeText, sync.mergeText);
});

test('every bin the manifest promises is in the manifest', () => {
  const files = manifest();
  for (const target of Object.values(pkg.bin)) {
    assert.ok(files.includes(target.replace(/^\.\//, '')), `${target} is missing`);
  }
});

// --- the scaffolder ---------------------------------------------------------

const affordances = () => fs.readFileSync(path.join(ROOT, 'lib', 'affordances.js'), 'utf8');

test('the package exports the collab merge next to the patcher', () => {
  assert.equal(pkg.exports['./collab'], './server/collab.js');
});

test('the package exports the guard, which takes a document a host keeps open', () => {
  assert.equal(pkg.exports['./guard'], './server/guard.js');
});

test('unknown marble-alt names still show via a derived class', () => {
  const src = affordances();
  assert.match(src, /marble-alt > \.marble-alt-shown \{ display: block; \}/);
  assert.match(src, /classList\.toggle\('marble-alt-shown'/);
});

test('every part the scaffolder offers still exists in lib/affordances.js', () => {
  // The cut markers became an interface the moment `marble new` read them, and
  // renaming one in lib/ would otherwise fail at scaffold time in someone
  // else's project rather than here.
  const names = new Set(readParts(affordances()).map((part) => part.name));
  for (const part of ['shared', 'grip', 'editable', 'sortable', 'removable', 'status', 'tail']) {
    assert.ok(names.has(part), `lib/affordances.js no longer has a "${part}" part`);
  }
});

test('composing pulls in the parts a part depends on', () => {
  const { chosen } = compose(affordances(), ['sortable']);
  assert.ok(chosen.has('grip'), 'sortable draws its handle with grip');
  assert.ok(chosen.has('shared') && chosen.has('tail'), 'the closure needs both ends');
});

test('composing refuses a document nothing can address', () => {
  // `tail` ends in querySelectorAll(addressable.join(', ')), and an empty
  // selector throws. The document would look right and break on load.
  assert.throws(() => compose(affordances(), ['status']), /at least one of/);
});

test('composing refuses a part that does not exist', () => {
  assert.throws(() => compose(affordances(), ['sortible']), /no affordance "sortible"/);
});

test('a scaffolded document passes the doctor with nothing to report', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-new-'));
  const { main: scaffold } = await import('../bin/scaffold.js');
  await scaffold({ flags: { dir }, rest: ['notes'] }, ROOT);

  const file = path.join(dir, 'notes.mrbl');
  const found = examine(file, await fsp.readFile(file, 'utf8'));

  assert.deepEqual(
    found.map((f) => `${f.level} ${f.line}: ${f.message}`),
    [],
    'the first thing a recipient runs must not fail',
  );
});

test('the app starter passes the doctor and the checker, and carries its runtime', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-app-'));
  execFileSync(process.execPath, [BIN, 'new', 'my-week', '--starter', 'app', '--dir', dir]);
  const file = path.join(dir, 'my-week.mrbl');
  const source = fs.readFileSync(file, 'utf8');
  assert.deepEqual(examine(file, source), []);
  const { check, withRuntime } = await import('../lib/records/node.js');
  assert.deepEqual(check(source), { errors: [], warnings: [] });
  assert.equal(withRuntime(source), source, 'the runtime in it is this version of it');
  const bare = source.replace(/<script[\s\S]*<\/script>/, '');
  assert.match(examine(file, bare).map((f) => f.message).join(), /marble parts runtime/);
  assert.equal((withRuntime(bare).match(/Marble records runtime 2/g) || []).length, 1);
  assert.throws(() => execFileSync(process.execPath, [BIN, 'new', 'x', '--starter', 'nope', '--dir', dir], { stdio: 'pipe' }));
});

test('every starter passes the doctor and the checker', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-starters-'));
  const { STARTERS } = await import('../bin/scaffold.js');
  const { check } = await import('../lib/records/node.js');
  for (const starter of STARTERS) {
    execFileSync(process.execPath, [BIN, 'new', `my-${starter}`, '--starter', starter, '--dir', dir]);
    const file = path.join(dir, `my-${starter}.mrbl`);
    const source = fs.readFileSync(file, 'utf8');
    assert.deepEqual(examine(file, source), [], starter);
    assert.deepEqual(check(source), { errors: [], warnings: [] }, starter);
    assert.doesNotMatch(source, /__(ID|TITLE|TODAY|SCRIPT)__/, starter);
  }
});

test('the skill teaches the language the primer does, and every example in it is right', async () => {
  const primer = fs.readFileSync(path.join(ROOT, 'lib/records/PRIMER.md'), 'utf8');
  assert.equal(fs.readFileSync(path.join(ROOT, 'skills/build-in-marble/language.md'), 'utf8'), primer, 'run node scripts/build-records.js');
  const { check } = await import('../lib/records/node.js');
  for (const file of ['lib/records/PRIMER.md', 'docs/LANGUAGE.md', 'skills/build-in-marble/SKILL.md', 'README.md']) {
    for (const [, html] of fs.readFileSync(path.join(ROOT, file), 'utf8').matchAll(/```html\n([\s\S]*?)```/g)) {
      if (!/data-marble-part="[^"]*\{/.test(html)) continue;
      assert.deepEqual(check(/<!doctype/i.test(html) ? html : `<body>${html}</body>`).errors.filter((e) => !(file === 'README.md' && e.code === 'field')), [], `${file}: ${html.slice(0, 60)}`);
    }
  }
});

// npm shows the README and nothing beside it, so its pictures are named by an address
// anyone can load. That address is this repository's main branch.
test('every picture in the documentation is here, and the README names it in full', () => {
  const RAW = 'https://raw.githubusercontent.com/marble-app/marble/main/';
  const pictures = (page) => [...fs.readFileSync(path.join(ROOT, page), 'utf8')
    .matchAll(/(?:src|srcset)="([^"]+)"|!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => m[1] ?? m[2]);
  const readme = pictures('README.md');
  assert.ok(readme.length);
  for (const url of readme) {
    assert.ok(url.startsWith(RAW) && fs.existsSync(path.join(ROOT, url.slice(RAW.length))), url);
  }
  for (const file of pictures('docs/HOW-IT-WORKS.md')) assert.ok(fs.existsSync(path.join(ROOT, 'docs', file)), file);
});

test('a scaffolded document is valid JavaScript inside valid HTML', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-new-'));
  const { main: scaffold } = await import('../bin/scaffold.js');
  await scaffold({ flags: { dir }, rest: ['notes'] }, ROOT);

  const html = await fsp.readFile(path.join(dir, 'notes.mrbl'), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'the composed affordances are missing');

  const js = path.join(dir, 'composed.mjs');
  await fsp.writeFile(js, script);
  // node --check parses without running, which is the question being asked.
  execFileSync(process.execPath, ['--check', js]);
});

// --- the adapters -----------------------------------------------------------

async function inTempProject(fn) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-init-'));
  const was = process.cwd();
  process.chdir(dir);
  try {
    return await fn(dir);
  } finally {
    process.chdir(was);
  }
}

test('init is idempotent and --check agrees with it', async () => {
  await inTempProject(async (dir) => {
    assert.equal(await init({ flags: {} }, ROOT, pkg), 0);

    const read = async () => {
      const files = await fsp.readdir(dir, { recursive: true, withFileTypes: true });
      const out = {};
      for (const entry of files) {
        if (!entry.isFile()) continue;
        const file = path.join(entry.parentPath ?? entry.path, entry.name);
        out[path.relative(dir, file)] = await fsp.readFile(file, 'utf8');
      }
      return out;
    };

    const first = await read();
    assert.ok(Object.keys(first).length >= 7, 'init wrote almost nothing');
    assert.equal(await init({ flags: { check: true } }, ROOT, pkg), 0, '--check should pass');

    await init({ flags: {} }, ROOT, pkg);
    assert.deepEqual(await read(), first, 'a second init changed something');
  });
});

test('init leaves hand-written content alone', async () => {
  await inTempProject(async (dir) => {
    const mine = '# My project\n\nSomething I wrote and care about.\n';
    await fsp.writeFile(path.join(dir, 'CLAUDE.md'), mine);
    await fsp.writeFile(path.join(dir, '.gitignore'), 'node_modules/\n');

    await init({ flags: {} }, ROOT, pkg);

    const claude = await fsp.readFile(path.join(dir, 'CLAUDE.md'), 'utf8');
    assert.ok(claude.startsWith(mine), 'the text above the block moved');
    assert.match(claude, /marble:begin/);

    const ignore = await fsp.readFile(path.join(dir, '.gitignore'), 'utf8');
    assert.match(ignore, /^node_modules\/$/m);
    // logDir() puts .marble/ beside the documents, so without this a recipient
    // commits gzipped history on their first commit.
    assert.match(ignore, /^\.marble\/$/m);
  });
});

test('--check fails on an adapter that was edited by hand', async () => {
  await inTempProject(async (dir) => {
    await init({ flags: {} }, ROOT, pkg);
    const rule = path.join(dir, '.cursor', 'rules', 'marble.mdc');
    await fsp.appendFile(rule, '\nsomething someone added\n');
    assert.equal(await init({ flags: { check: true } }, ROOT, pkg), 1);
  });
});

test('--check fails when an adapter is missing entirely', async () => {
  await inTempProject(async () => {
    assert.equal(await init({ flags: { check: true } }, ROOT, pkg), 1);
  });
});

test('the Claude skill description is the source description, verbatim', async () => {
  await inTempProject(async (dir) => {
    await init({ flags: {} }, ROOT, pkg);

    // The one string that has to be duplicated, because skill discovery needs
    // real frontmatter in a real file. This is what keeps the copy honest.
    const source = await fsp.readFile(
      path.join(ROOT, 'skills', 'build-in-marble', 'SKILL.md'),
      'utf8',
    );
    const wanted = source.match(/^description:\s*(.+)$/m)[1].trim();
    const written = await fsp.readFile(
      path.join(dir, '.claude', 'skills', 'build-in-marble', 'SKILL.md'),
      'utf8',
    );
    assert.match(
      written,
      new RegExp(`^description: ${wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'),
    );
  });
});

test('no adapter copies the contract instead of pointing at it', async () => {
  await inTempProject(async (dir) => {
    await init({ flags: {} }, ROOT, pkg);
    const source = await fsp.readFile(
      path.join(ROOT, 'skills', 'build-in-marble', 'SKILL.md'),
      'utf8',
    );
    // A sentence from deep inside the contract. If it turns up in a generated
    // adapter, something started copying the skill — which is the drift the
    // single copy exists to prevent.
    const deep = 'The commonest way a Marble document breaks';
    assert.ok(source.includes(deep), 'the canary moved; pick another sentence');

    for (const file of ['AGENTS.md', 'CLAUDE.md', '.cursor/rules/marble.mdc']) {
      const written = await fsp.readFile(path.join(dir, file), 'utf8');
      assert.ok(!written.includes(deep), `${file} carries a copy of the contract`);
    }
  });
});

test('an adapter names the package the way a recipient can install it', async () => {
  await inTempProject(async (dir) => {
    await init({ flags: {} }, ROOT, pkg);
    const agents = await fsp.readFile(path.join(dir, 'AGENTS.md'), 'utf8');
    // Not run from inside node_modules, so the pointer has to be the command —
    // and the scoped name in it is the one thing that breaks silently on a
    // rename, because `npx marble` resolves to a *different* package on npm.
    assert.ok(
      agents.includes(`npx ${pkg.name}`),
      `AGENTS.md should tell the agent to run npx ${pkg.name}`,
    );
  });
});

// --- the Claude Code plugin -------------------------------------------------

// This repository is itself the plugin, which is what lets the plugin ship the
// real skills/build-in-marble/ instead of a pointer to it. The cost is that the
// layout is load-bearing in a way nothing else here checks.
const readJson = (...parts) => JSON.parse(fs.readFileSync(path.join(ROOT, ...parts), 'utf8'));

test('the plugin components are at the plugin root, not inside .claude-plugin', () => {
  // Claude Code loads commands/, skills/, agents/ and hooks/ from the plugin
  // root and ignores anything nested under .claude-plugin/, silently. The first
  // version of this plugin had them nested and loaded nothing at all.
  for (const dir of ['commands', 'skills']) {
    assert.ok(fs.existsSync(path.join(ROOT, dir)), `${dir}/ should be at the repository root`);
    assert.ok(
      !fs.existsSync(path.join(ROOT, '.claude-plugin', dir)),
      `.claude-plugin/${dir}/ is invisible to Claude Code — move it to ${dir}/`,
    );
  }
});

test('skills/ holds only what the plugin should hand somebody', () => {
  // Everything under skills/ becomes a plugin skill. The design-space skill is
  // research tooling and lives in tools/ for exactly this reason.
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'skills')), ['build-in-marble']);
});

test('the marketplace version tracks the package version', () => {
  // marketplace.json carries its own version rather than reading package.json,
  // so the two drift the first time only one of them is bumped.
  const market = readJson('.claude-plugin', 'marketplace.json');
  const entry = market.plugins.find((p) => p.name === 'marble');
  assert.ok(entry, 'the marketplace no longer lists the marble plugin');
  assert.equal(entry.version, pkg.version, 'bump .claude-plugin/marketplace.json too');
  assert.equal(readJson('.claude-plugin', 'plugin.json').version, pkg.version);
});

// --- the command line -------------------------------------------------------

const BIN = path.join(ROOT, 'bin', 'marble.js');

// A subcommand, run the way a recipient runs it: as a process, through the argv
// parser, with an environment we control. Several of the bugs this file exists to
// catch are only reachable that way — `parseArgs` and the `.env` loading both run
// before any function a test could import.
const run = (args, { cwd, env, node = process.execPath } = {}) =>
  execFileSync(node, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, MARBLE_APPS: undefined, ...env },
  });

test('a flag that takes a value is parsed as one', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-flags-'));
  await fsp.mkdir(path.join(dir, 'docs'));

  // `--dir` was documented in the help and read by scaffold.js, but missing from
  // VALUED — so its value fell through to the positional list, `flags.dir` came
  // out `true`, and the document was written to the current folder instead. It
  // printed success either way, which is what makes it worth a test.
  run(['new', 'notes', '--dir', 'docs'], { cwd: dir });

  assert.ok(fs.existsSync(path.join(dir, 'docs', 'notes.mrbl')), '--dir was ignored');
  assert.ok(!fs.existsSync(path.join(dir, 'notes.mrbl')), 'the document went to the wrong folder');
});

// Start the host, read until it prints the address, then stop it. Waiting for the
// URL rather than for the first newline matters: the URL sits on a line of its own
// so terminals make it clickable, and several lines are printed before it.
function boot(args, cwd, { port } = {}) {
  return new Promise((resolve, reject) => {
    const argv = [BIN, ...args, '--no-open'];
    if (port !== undefined) argv.push('--port', String(port));
    const child = spawn(process.execPath, argv, {
      cwd,
      // PORT unset, or the host treats the port as asked-for and stops roaming.
      env: { ...process.env, MARBLE_APPS: undefined, PORT: undefined },
    });
    let out = '';
    const done = (fn, value) => {
      child.kill();
      fn(value);
    };
    const timer = setTimeout(
      () => done(reject, new Error(`no address printed; saw: ${out}`)),
      15_000,
    );
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (/http:\/\/localhost:\d+/.test(out)) {
        clearTimeout(timer);
        done(resolve, out);
      }
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      done(reject, err);
    });
  });
}

// No port, deliberately. These assert what the host serves, not where — and a
// hardcoded number is a number some other process on the machine may already
// hold, which is not a bug in Marble but does fail the test. Left unasked, the
// host walks up from 4321 until it finds a free one, which is the behaviour a
// person gets and cannot collide.
const bootLine = (args, cwd) => boot(args, cwd);

test('the address is on a line of its own, so a terminal can link it', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-url-'));
  run(['new', 'ideas'], { cwd: dir });

  const out = await bootLine(['.'], dir);
  // Terminals stop a link at whitespace and start it at the scheme, so anything
  // before `http://` on the same line costs you the click.
  const line = out.split('\n').find((l) => l.includes('http://localhost:'));
  assert.match(line, /^\s*http:\/\/localhost:\d+\S*$/, `"${line}" is not a bare URL`);
});

test('a port already in use moves to the next one instead of failing', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-port-'));
  run(['new', 'ideas'], { cwd: dir });

  // Occupy the default so the host has to walk. If something else already holds
  // it the point is made for us — a browser helper squats 4321 on some machines,
  // which is how this behaviour came to be wanted in the first place.
  const squatter = http.createServer(() => {});
  const held = await new Promise((done) => {
    squatter.once('error', () => done(false));
    squatter.listen(4321, () => done(true));
  });

  try {
    const out = await boot(['.'], dir);
    const port = Number(out.match(/http:\/\/localhost:(\d+)/)[1]);
    assert.notEqual(port, 4321, 'it served on a port something else is holding');
    assert.match(out, /port 4321 was in use — using \d+/, 'it moved without saying so');
  } finally {
    if (held) squatter.close();
  }
});

test('a port asked for by name is not silently swapped', async () => {
  // Roaming is right for a port nobody chose. An explicit --port may be what
  // something else is configured to reach, so it fails with a message instead.
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-port-'));
  run(['new', 'ideas'], { cwd: dir });

  // Port 0 so the OS hands back one that is free, then hold that and ask for it
  // by name. A hardcoded number is a number another process on the machine may
  // already hold, and the bind below has no error handler to fall back to: the
  // EADDRINUSE arrives as an unhandled 'error' event and fails the test without
  // saying anything about Marble.
  const squatter = http.createServer(() => {});
  await new Promise((done) => squatter.listen(0, done));
  const taken = squatter.address().port;

  try {
    await assert.rejects(
      () => boot(['.'], dir, { port: taken }),
      /no address printed/,
      'it roamed off a port that was asked for by name',
    );
  } finally {
    squatter.close();
  }
});

test('a path where a verb was expected serves it', async () => {
  // `marble ideas.mrbl` and `marble .` — the shortest way to look at a document.
  // The verb can be dropped only because naming a document cannot mean anything
  // else, so this asserts the argument actually reached the host.
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-bare-'));
  run(['new', 'ideas'], { cwd: dir });

  assert.match(await bootLine(['ideas.mrbl'], dir), /\/a\/ideas/);
  assert.match(await bootLine(['.'], dir), /\/a\/ideas/);
  // And the long form still behaves as it did.
  assert.match(await bootLine(['serve', '.'], dir), /\/a\/ideas/);
});

test('a path that is not there says so instead of serving the wrong thing', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-bare-'));
  assert.throws(
    () => run(['nope.mrbl'], { cwd: dir }),
    /no command "nope.mrbl", and no file or folder/,
  );
});

// --- the publish guard ------------------------------------------------------

test('porcelain paths are read at the right offset', async () => {
  const { pathOf } = await import('../scripts/prepublish-guard.js');

  // The two status columns come first, so an *unstaged* edit begins with a space
  // and a staged one does not. Trimming the front of git's output shifted the
  // first line two characters left, and the guard then failed to recognise a
  // modified packed file — reporting "nothing to worry about".
  assert.equal(pathOf(' M scripts/doctor.js'), 'scripts/doctor.js');
  assert.equal(pathOf('M  scripts/doctor.js'), 'scripts/doctor.js');
  assert.equal(pathOf('?? apps/draft.mrbl'), 'apps/draft.mrbl');
  assert.equal(pathOf('MM server/index.js'), 'server/index.js');
  // A rename is judged by where the file landed, not where it came from.
  assert.equal(pathOf('R  commands/old.md -> commands/new.md'), 'commands/new.md');
  // Awkward characters come back quoted and JSON-escaped.
  assert.equal(pathOf('?? "apps/a b.mrbl"'), 'apps/a b.mrbl');
});

test('git hands the guard the shape pathOf expects', async () => {
  const { porcelain, WELL_FORMED } = await import('../scripts/prepublish-guard.js');

  // The bug was not in pathOf, which was right all along — it was `.trim()` on
  // the helper that runs git, which ate the leading space of the first line only.
  // Testing the pure function passes while the guard waves everything through, so
  // this asserts what git actually returns. It needs the repo to be dirty to say
  // anything, which during a release it reliably is; when clean there is nothing
  // to check and nothing to get wrong.
  const lines = porcelain();
  for (const line of lines) {
    assert.match(line, WELL_FORMED, `"${line}" is not two status columns and a space`);
  }
  // And the first line specifically, since that is the only one trimming touched.
  if (lines.length) assert.match(lines[0], WELL_FORMED);
});

test('the guard blocks on packed files and ignores the rest', async () => {
  const { packedAmong } = await import('../scripts/prepublish-guard.js');
  const inTarball = new Set(['server/index.js', 'bin/marble.js']);

  // apps/ and test/ are outside the files allowlist, so work in progress there
  // cannot change a byte of the tarball and must not block a release.
  const lines = [
    ' M server/index.js',
    '?? apps/draft.mrbl',
    ' M test/e2e.test.js',
    'R  bin/a.js -> bin/marble.js',
  ];
  assert.deepEqual(packedAmong(lines, inTarball), [
    ' M server/index.js',
    'R  bin/a.js -> bin/marble.js',
  ]);
  assert.deepEqual(packedAmong(['?? apps/x.mrbl'], inTarball), []);
});

// --- what each audience is told ---------------------------------------------

test('the in-page prompt does not carry the section written for an editor', async () => {
  // skills/build-in-marble/SKILL.md is read by two things: an agent editing files
  // on disk, and server/intent.js as the system prompt for the model inside a
  // served page. The part telling it to offer to start a host is nonsense to the
  // second — it is already in the page and has no terminal.
  const { SYSTEM } = await import('../server/intent.js');
  assert.ok(!SYSTEM.includes('Say how to watch it happen'), 'the editor-only section leaked');
  assert.ok(!/outside-the-page/.test(SYSTEM), 'the fence itself leaked');
  // And the rest of the skill is still there, so the strip is not eating the file.
  assert.ok(SYSTEM.includes('The op vocabulary'), 'the strip took too much');
});

test('the section is fenced in the skill, and `marble skill` keeps it', () => {
  const source = fs.readFileSync(path.join(ROOT, 'skills', 'build-in-marble', 'SKILL.md'), 'utf8');
  assert.match(
    source,
    /^<!-- outside-the-page:begin -->$/m,
    'the fence is gone; the strip is now a no-op',
  );
  assert.match(source, /^<!-- outside-the-page:end -->$/m);

  // `marble skill` prints for the audience the section is addressed to.
  const printed = execFileSync(process.execPath, [BIN, 'skill'], { encoding: 'utf8' });
  assert.match(printed, /Say how to watch it happen/);
});

test('every adapter tells the agent to offer the host rather than start it', async () => {
  await inTempProject(async (dir) => {
    await init({ flags: {} }, ROOT, pkg);
    for (const file of ['AGENTS.md', '.cursor/rules/marble.mdc']) {
      const written = await fsp.readFile(path.join(dir, file), 'utf8');
      assert.match(written, /watch it happen/i, `${file} does not mention it`);
      assert.match(written, /Do not start a host unless they ask/, `${file} does not gate it`);
    }
  });
});

// A folder holding `count` documents, and the two env files pointing at one each.
async function envFixture() {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-env-'));
  for (const [folder, names] of [
    ['local', ['one']],
    ['base', ['one', 'two']],
  ]) {
    await fsp.mkdir(path.join(dir, folder));
    for (const name of names) run(['new', name, '--dir', folder], { cwd: dir });
  }
  await fsp.writeFile(path.join(dir, '.env.local'), `MARBLE_APPS=${path.join(dir, 'local')}\n`);
  await fsp.writeFile(path.join(dir, '.env'), `MARBLE_APPS=${path.join(dir, 'base')}\n`);
  return dir;
}

// One document means `.env.local` was read; two means `.env` overrode it.
const documentsSeen = (output) => Number(output.match(/(\d+) document\(s\)/)[1]);

test('.env.local beats .env', async () => {
  const dir = await envFixture();
  assert.equal(
    documentsSeen(run(['doctor', '--quiet'], { cwd: dir })),
    1,
    '.env overrode .env.local — the file holding the key lost to the file in git',
  );
});

test('rollback finds a document that is not in the current directory', async () => {
  // `marble serve <dir>` takes the folder; `marble rollback <doc>` used to read
  // only the current one, so the two halves of a session disagreed about where
  // you were working and the symptom was "no history yet" — which reads as
  // nothing to restore rather than looking in the wrong place.
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-elsewhere-'));
  const docs = path.join(home, 'docs');
  await fsp.mkdir(docs);
  run(['new', 'notes', '--dir', docs], { cwd: home });

  const file = path.join(docs, 'notes.mrbl');
  const before = await fsp.readFile(file, 'utf8');
  const { checkpoint } = await import('../server/history.js');
  const was = process.env.MARBLE_APPS;
  process.env.MARBLE_APPS = docs;
  await checkpoint('notes', before, { label: 'opened' });
  if (was === undefined) delete process.env.MARBLE_APPS;
  else process.env.MARBLE_APPS = was;

  await fsp.writeFile(file, before.replace('</body>', '<p>changed</p></body>'));

  // Run from `home`, which is the parent — the document is one level down.
  const listed = run(['rollback', path.join('docs', 'notes.mrbl')], { cwd: home });
  assert.match(listed, /restore point\(s\) for notes\.mrbl/);

  run(['rollback', path.join('docs', 'notes.mrbl'), '--back'], { cwd: home });
  assert.equal(await fsp.readFile(file, 'utf8'), before, 'the document did not come back');
});

test('rollback says which folder it looked in when it finds nothing', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-nohist-'));
  run(['new', 'notes'], { cwd: dir });
  try {
    run(['rollback', 'notes'], { cwd: dir });
    assert.fail('expected a non-zero exit');
  } catch (err) {
    const said = `${err.stdout ?? ''}${err.stderr ?? ''}`;
    assert.match(said, /no history for "notes" in/);
    assert.match(said, /marble rollback/, 'it should show what to type instead');
  }
});

test('a path outside the current directory is shown as a path, not a climb', async () => {
  // `path.relative` from an installed copy produced `../../../tmp/docs/x.mrbl` —
  // longer than the absolute path, not clickable, and no help in locating it.
  const { displayPath } = await import('../server/paths.js');
  const here = path.join(process.cwd(), 'inside', 'doc.mrbl');
  assert.equal(displayPath(here), path.join('inside', 'doc.mrbl'));

  const away = path.resolve(path.sep, 'somewhere', 'else', 'doc.mrbl');
  assert.ok(!displayPath(away).startsWith('..'), 'a path outside cwd should not be relative');
  assert.equal(displayPath(away), away);

  if (process.env.HOME) {
    const mine = path.join(process.env.HOME, 'notes', 'doc.mrbl');
    assert.equal(displayPath(mine), path.join('~', 'notes', 'doc.mrbl'));
  }
});

// --- Bun --------------------------------------------------------------------

// Bun honours the `#!/usr/bin/env node` shebang when Node is on the path, so
// `bunx marble` normally *is* Node and none of this is exercised. It matters on a
// machine with Bun and no Node, where Bun runs this code itself — which is a
// supported way to arrive here, and a different runtime than anything else tests.
const bun = (() => {
  try {
    return execFileSync('command', ['-v', 'bun'], { shell: true, encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
})();

test('Bun runs the commands that do not need a server', { skip: !bun && 'no bun' }, async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-bun-'));

  run(['new', 'notes'], { cwd: dir, node: bun });
  assert.ok(fs.existsSync(path.join(dir, 'notes.mrbl')), 'bun did not write the document');

  assert.match(run(['doctor', '--quiet'], { cwd: dir, node: bun }), /0 error\(s\)/);
  assert.match(run(['outline', 'notes.mrbl'], { cwd: dir, node: bun }), /data-marble-id/);
  assert.match(run(['skill'], { cwd: dir, node: bun }), /Building in Marble/);
  assert.equal(
    run(['init'], { cwd: dir, node: bun }) && fs.existsSync(path.join(dir, 'AGENTS.md')),
    true,
  );
});

test('Bun reads .env.local first too', { skip: !bun && 'no bun' }, async () => {
  // `process.loadEnvFile` does not exist on Bun. The call sat in a try/catch, so
  // it was a silent no-op there and only worked because Bun loads the same two
  // files itself — which is a coincidence, not a contract. This asserts the
  // outcome rather than the mechanism, so it holds whichever one is doing it.
  const dir = await envFixture();
  assert.equal(documentsSeen(run(['doctor', '--quiet'], { cwd: dir, node: bun })), 1);
});
