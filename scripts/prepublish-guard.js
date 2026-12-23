// What has to be true about the repository before a version leaves it.
//
// The 0.1.0 tarball on npm happens to be byte-identical to the commit tagged
// v0.1.0. Nothing arranged that — `npm publish` packs the working directory, so
// it would as happily have shipped a half-finished edit, and the result is a
// version on the registry that no commit in the history produces. That is not
// recoverable after 72 hours: the version number is burned whether or not what
// it holds was intended.
//
// So this asks three questions, in the order they go wrong:
//
//   1. Is every *packed* file committed?  — else the tarball is not any commit.
//   2. Are those commits pushed?          — else it is a commit nobody has.
//   3. Is this version unpublished?       — else it fails at the registry anyway,
//                                           after prepublishOnly ran the tests.
//
// "Packed" is doing real work in 1 and 2. The first version of this file asked
// whether the tree was clean at all, and blocked a release over an untracked
// `apps/draft.mrbl` — a document in a folder the files allowlist excludes,
// which cannot change a byte of the tarball. A guard that fires on things that do
// not matter is a guard people learn to bypass, and then it is not protecting the
// thing it was written for. So both questions are scoped to the file list `npm
// pack` actually produces, and anything outside it is reported as a note.
//
// It deliberately does not check for a tag. Tagging before publishing means
// tagging a version that might yet fail to publish, and a tag pointing at a
// version that does not exist is worse than a late one. Tag after; `npm view`
// is the record that matters.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// trimEnd, not trim. `git status --porcelain` puts the staged/unstaged status in
// the first two columns, so an unstaged edit begins with a space — and trimming
// the front of the output shifts that first line two characters left, which is
// enough to make a modified packed file look like a path nobody recognises. It
// read as "nothing to worry about", which is the worst way for this to be wrong.
const git = (...args) =>
  execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trimEnd();

// The status lines, as lines. Exported so a test can assert the *shape* git gives
// back rather than only the parsing of it — the `.trim()` bug lived here, in the
// helper, and pathOf was correct throughout. A test of the pure function alone
// passes while the guard silently waves everything through.
export const porcelain = () => git('status', '--porcelain').split('\n').filter(Boolean);

// Two status characters then a space, for every line, always. This is the shape
// pathOf's offset depends on.
export const WELL_FORMED = /^[ MADRCU?!]{2} /;

// Every path `npm pack` would put in the tarball. The question this file asks is
// only ever about these: `apps/` and `test/` are excluded by the files allowlist,
// so a document written there cannot change a byte of what gets published.
const packed = () => {
  const out = execFileSync('npm', ['pack', '--dry-run', '--json'], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 16 * 1024 * 1024,
  });
  return new Set(JSON.parse(out)[0].files.map((f) => f.path));
};

// `git status --porcelain` is two status characters, a space, then the path —
// except for a rename, which is `old -> new`, and paths with awkward characters,
// which come back quoted. Exported because the alignment here is what the bug
// above turned on, and an off-by-two is invisible by inspection.
export const pathOf = (line) => {
  const raw = line.slice(3);
  const moved = raw.includes(' -> ') ? raw.slice(raw.indexOf(' -> ') + 4) : raw;
  return moved.startsWith('"') ? JSON.parse(moved) : moved;
};

// Which of these porcelain lines name a file that would be published.
export const packedAmong = (lines, inTarball) =>
  lines.filter((line) => inTarball.has(pathOf(line)));

export function main() {
  const problems = [];
  const notes = [];

  // 1. A dirty *packed* file means the tarball corresponds to no commit at all.
  try {
    const dirty = porcelain();
    if (dirty.length) {
      const matters = packedAmong(dirty, packed());

      if (matters.length) {
        const shown = matters.slice(0, 8).join('\n    ');
        problems.push(
          'these files go in the tarball and are uncommitted, so the published version\n' +
            `    would match no commit:\n    ${shown}` +
            (matters.length > 8 ? `\n    … and ${matters.length - 8} more` : ''),
        );
      }

      // Worth saying out loud rather than blocking on: it is normal for this repo
      // to have work in progress under apps/ at publish time.
      const rest = dirty.length - matters.length;
      if (rest) notes.push(`${rest} uncommitted change(s) outside the tarball — not blocking`);
    }
  } catch {
    problems.push(
      'not a git repository, or git is unavailable — cannot tell what is being published',
    );
  }

  // 2. Unpushed changes to packed files mean the published source exists only here.
  try {
    const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
    const upstream = git('rev-parse', '--abbrev-ref', `${branch}@{upstream}`);
    const ahead = git('rev-list', '--count', `${upstream}..HEAD`);
    if (ahead !== '0') {
      // Same distinction as above: commits that only touch apps/ are not this
      // version's source, so they are not this check's business.
      const inTarball = packed();
      const changed = git('diff', '--name-only', `${upstream}..HEAD`)
        .split('\n')
        .filter((file) => file && inTarball.has(file));

      if (changed.length) {
        problems.push(
          `${changed.length} packed file(s) changed in ${ahead} unpushed commit(s) — the source for\n` +
            `    this version would exist only on this machine:\n` +
            `    ${changed.slice(0, 8).join('\n    ')}` +
            (changed.length > 8 ? `\n    … and ${changed.length - 8} more` : '') +
            `\n\n    git push origin ${branch}`,
        );
      } else {
        notes.push(`${ahead} unpushed commit(s), none touching the tarball — not blocking`);
      }
    }
  } catch {
    // No upstream is a legitimate state for a first publish from a fresh clone;
    // it is not worth blocking on, and problem 1 already covers the worse case.
  }

  // 3. Catch a duplicate version here rather than after the test suite has run.
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  try {
    const published = execFileSync('npm', ['view', `${pkg.name}@${pkg.version}`, 'version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (published === pkg.version) {
      problems.push(
        `${pkg.name}@${pkg.version} is already on the registry. Bump the version in package.json\n` +
          '    and in .claude-plugin/marketplace.json, which carries its own copy.',
      );
    }
  } catch {
    /* 404 is the ordinary case: this version has not been published */
  }

  for (const note of notes) console.log(`[marble] ${note}`);

  if (problems.length) {
    console.error(`\n[marble] not publishing ${pkg.name}@${pkg.version}:\n`);
    for (const problem of problems) console.error(`  - ${problem}\n`);
    return 1;
  }

  console.log(
    `[marble] ${pkg.name}@${pkg.version} — every packed file committed and pushed, version free`,
  );
  return 0;
}

// Importable so the porcelain parsing above can be tested without the checks
// running — an off-by-two there reads as "nothing to worry about".
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
