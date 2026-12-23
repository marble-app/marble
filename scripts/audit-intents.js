// What the model actually produced, replayed through the checks.
//
// The point of a rule is that it changes something, and the only way to know
// whether it did is to count. Every intent ever answered is in
// `.marble/<app>.intents.jsonl`, so this replays each one through `repairOps` and
// `checkIdiom` and reports what they catch. Run it before a change to the prompt
// and after, and the difference is the argument.
//
//   node scripts/audit-intents.js            every app
//   node scripts/audit-intents.js chat       one
//   node scripts/audit-intents.js --verbose  with an example of each

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkIdiom, repairOps } from '../server/intent.js';
import { indexIds, parseSource } from '../server/patcher.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOGS = path.join(ROOT, '.marble');
const APPS = path.join(ROOT, 'apps');

// The checks will not judge a `setInner` whose target they were not shown, and
// they are right not to — but the app is on disk, so it can be shown. Without
// this the report quietly understates by every op that rewrote an element's
// insides.
const tagsOf = (app) => {
  try {
    const tree = parseSource(fs.readFileSync(path.join(APPS, `${app}.mrbl`), 'utf8'));
    return [...indexIds(tree)].map(([id, node]) => ({ id, tag: node.tagName }));
  } catch {
    return [];
  }
};

// Replayed against an empty document on purpose. These ops have already been
// applied, so their ids are in the app file now, and checking them against it
// would report every insert as a collision with itself.
const NOTHING = '<!doctype html><html><head></head><body></body></html>';

function load(only) {
  const files = fs
    .readdirSync(LOGS)
    .filter((file) => file.endsWith('.intents.jsonl'))
    .filter((file) => !only || file === `${only}.intents.jsonl`);

  return files.flatMap((file) =>
    fs
      .readFileSync(path.join(LOGS, file), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => ({ app: file.replace('.intents.jsonl', ''), ...JSON.parse(line) })),
  );
}

const CHECKS = [
  'minted ids',
  'duplicate ids',
  'never writes to the file',
  'never shows on the page',
  'no affordance',
  'inline handler',
];

// Which complaint this is, from the message the check threw. Reading the message
// rather than carrying a code, so a check cannot grow a category the report
// silently drops.
function classify(message) {
  if (/already has an element with id|both claim id/.test(message)) return 'duplicate ids';
  if (/never calls window\.marble\.op/.test(message)) return 'never writes to the file';
  if (/never puts the change on the page/.test(message)) return 'never shows on the page';
  if (/carries no Marble affordance/.test(message)) return 'no affordance';
  return null;
}

function audit(entries) {
  const totals = new Map(CHECKS.map((check) => [check, { intents: 0, count: 0, example: null }]));
  const kinds = new Map();
  const note = (check, entry, count = 1, example = null) => {
    const row = totals.get(check);
    row.intents += 1;
    row.count += count;
    row.example ??= example;
    const kind = kinds.get(entry.kind) ?? { intents: 0, flagged: 0 };
    kind.flagged += 1;
    kinds.set(entry.kind, kind);
  };

  let refused = 0;
  const slicesFor = new Map();

  for (const entry of entries) {
    if (!slicesFor.has(entry.app)) slicesFor.set(entry.app, tagsOf(entry.app));
    const slices = slicesFor.get(entry.app);

    const kind = kinds.get(entry.kind) ?? { intents: 0, flagged: 0 };
    kind.intents += 1;
    kinds.set(entry.kind, kind);

    if (entry.status === 'refused') {
      refused += 1;
      continue;
    }

    const ops = entry.ops ?? [];
    let mended = ops;

    try {
      const result = repairOps(ops, NOTHING, { slices });
      mended = result.ops;
      if (result.repaired) {
        note('minted ids', entry, result.repaired, `${entry.id}: ${result.repaired} element(s)`);
      }
    } catch (err) {
      const check = classify(err.message);
      if (check) note(check, entry, 1, `${entry.id}: ${err.message}`);
      continue;
    }

    try {
      const { warnings } = checkIdiom(mended, { slices });
      for (const warning of warnings) note('inline handler', entry, 1, `${entry.id}: ${warning}`);
    } catch (err) {
      const check = classify(err.message);
      if (check) note(check, entry, 1, `${entry.id}: ${err.message}`);
    }
  }

  return { totals, kinds, refused };
}

const args = process.argv.slice(2);
const verbose = args.includes('--verbose');
const only = args.find((arg) => !arg.startsWith('--'));

const entries = load(only);
const { totals, kinds, refused } = audit(entries);

console.log(
  `\n${entries.length} intent(s)${only ? ` in ${only}` : ''}` +
    `${refused ? `, ${refused} of them refused` : ''}\n`,
);

const width = Math.max(...CHECKS.map((check) => check.length));
for (const check of CHECKS) {
  const { intents, count, example } = totals.get(check);
  console.log(
    `  ${check.padEnd(width)}  ${String(count).padStart(4)}  ` +
      `across ${intents} intent${intents === 1 ? '' : 's'}`,
  );
  if (verbose && example) console.log(`  ${' '.repeat(width)}  → ${example}`);
}

console.log('\n  by kind');
for (const [kind, { intents, flagged }] of [...kinds].sort((a, b) => b[1].intents - a[1].intents)) {
  console.log(
    `    ${(kind ?? 'unknown').padEnd(10)} ${String(intents).padStart(4)} intent(s), ` +
      `${flagged} flagged`,
  );
}
console.log();
