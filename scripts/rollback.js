#!/usr/bin/env node
// Going back, from a terminal.
//
// The routes on the host cover the ordinary case, and the ordinary case is not the
// one that matters here: a document whose own script throws on load cannot show you
// a list of restore points, and that is precisely the document you need one for. So
// this reads the same history the host writes and needs nothing running.
//
//   marble rollback <doc>                 what you can go back to
//   marble rollback <doc> --to <sha>      go back to it
//   marble rollback <doc> --back          go back one step
//   marble rollback <doc> --show <sha>    print it instead of writing it

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  bytesOf,
  checkpoint,
  listCheckpoints,
  readCheckpoint,
  shaOf,
  writeAtomic,
} from '../server/history.js';
import { appPath, appsDir, displayPath, isValidName } from '../server/paths.js';

const FLAGS = new Set(['--to', '--show']);

function parseArgs(argv) {
  const options = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (FLAGS.has(arg)) options[arg.slice(2)] = argv[++i];
    else if (arg.startsWith('--')) options[arg.slice(2)] = true;
    else rest.push(arg);
  }
  return { options, name: rest[0] };
}

// Thrown rather than exited, because this is no longer only a command: `marble
// rollback` dispatches to it in-process, and a `process.exit` here would take the
// CLI down mid-sentence instead of letting it report what went wrong. `expected`
// is what tells a caller this is a message for a person, not a bug to stack-trace.
function die(message) {
  throw Object.assign(new Error(message), { expected: true });
}

const ago = (t) => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
};

// A prefix is enough to name a checkpoint by hand, as long as it names one.
function resolveSha(entries, wanted) {
  const shas = [...new Set(entries.map((e) => e.sha))].filter((sha) => sha.startsWith(wanted));
  if (!shas.length) die(`no checkpoint starting "${wanted}"`);
  if (shas.length > 1) die(`"${wanted}" matches ${shas.length} checkpoints — say more of it`);
  return shas[0];
}

// A document can be named or pointed at. `marble serve` takes the folder as an
// argument, so `marble rollback` reading only the current directory meant the two
// halves of the same session disagreed about where you were working: serving
// /tmp/docs and then rolling one back needed a `cd` and a `--prefix`, and the
// failure was `no history for "x" yet` — which reads as "nothing to restore"
// rather than "looking in the wrong folder".
//
// Anything with a separator in it, or a .mrbl on the end, is a path. Splitting it
// and setting MARBLE_APPS is enough, because appsDir() and logDir() read the
// environment when asked rather than when imported, so the history follows the
// documents without anything else here knowing a path was involved.
function locate(given) {
  const looksLikePath = given.includes(path.sep) || given.endsWith('.mrbl') || given === '.';
  if (!looksLikePath) return given;

  const full = path.resolve(given.endsWith('.mrbl') ? given : `${given}.mrbl`);
  process.env.MARBLE_APPS = path.dirname(full);
  return path.basename(full, '.mrbl');
}

export async function main(argv) {
  const { options, name: given } = parseArgs(argv);
  const name = given ? locate(given) : given;
  // Echoed back in the hints rather than the bare name, or following the advice
  // would mean being in a directory you are not in.
  const asTyped = given ?? name;
  if (!name || !isValidName(name)) {
    die('usage: marble rollback <doc|path> [--to <sha> | --back | --show <sha>]');
  }

  const entries = await listCheckpoints(name);
  if (!entries.length) {
    // Naming the folder matters more than it looks. The commonest way to see this
    // is not an absent history but a present one somewhere else, and without the
    // path the message sends you looking for the wrong problem.
    const where = displayPath(appsDir());
    die(
      `no history for "${name}" in ${where} — history is written as the document ` +
        'changes, and lives beside it. Point at the document if it is elsewhere: ' +
        `marble rollback ${path.join(where, `${name}.mrbl`)}`,
    );
  }

  const file = appPath(name);
  const current = await fsp.readFile(file, 'utf8').catch(() => null);
  const currentSha = current === null ? null : shaOf(current);

  if (!options.to && !options.back && !options.show) {
    console.log(`${entries.length} restore point(s) for ${name}.mrbl, newest first:\n`);
    for (const entry of entries) {
      const what = entry.ops?.length ? ` — ${[...new Set(entry.ops)].join(', ')}` : '';
      const here = entry.sha === currentSha ? '   << on disk now' : '';
      console.log(
        `  ${entry.sha.slice(0, 12)}  ${ago(entry.t).padEnd(8)}  ` +
          `${String(entry.bytes).padStart(7)} bytes  ${entry.label}${what}${here}`,
      );
    }
    console.log(`\ngo back with: marble rollback ${asTyped} --to <sha>`);
    return 0;
  }

  // One step back walks the document's own history, not the record of you walking it.
  // Two exclusions make that true: the state already on disk, because going back to
  // where you are is not going back, and the states a previous --back preserved, or
  // pressing it twice would put you at the broken document you just escaped.
  const back = () => {
    const real = entries.filter((entry) => entry.label !== 'before-restore');
    // Where the document currently stands in its own history. A state that was never
    // checkpointed — the broken one you are trying to escape, most likely — is not in
    // the log at all, and then everything in it counts as earlier.
    const at = real.findIndex((entry) => entry.sha === currentSha);
    const earlier =
      at === -1 ? real.filter((entry) => entry.sha !== currentSha) : real.slice(at + 1);
    if (!earlier.length) {
      die(`${name}.mrbl is already at the earliest state there is a record of`);
    }
    return earlier[0].sha;
  };

  const target = options.show
    ? resolveSha(entries, String(options.show))
    : options.back
      ? back()
      : resolveSha(entries, String(options.to));

  const wanted = await readCheckpoint(name, target);
  if (wanted === null) {
    die(`checkpoint ${target.slice(0, 12)} is in the index but its contents are gone`);
  }

  if (options.show) {
    process.stdout.write(wanted);
    return 0;
  }

  if (current === wanted) {
    console.log(`${name}.mrbl is already at ${target.slice(0, 12)}`);
    return 0;
  }

  // The state being replaced becomes a restore point too, so a rollback you did not
  // mean is undone by rolling back again.
  if (current !== null) await checkpoint(name, current, { label: 'before-restore' });
  await writeAtomic(file, wanted);
  console.log(
    `${name}.mrbl restored to ${target.slice(0, 12)} (${bytesOf(wanted)} bytes).` +
      (current === null ? '' : ` The previous ${bytesOf(current)} bytes are still in the history.`),
  );
  return 0;
}

// Only when run as a command — the same guard scripts/doctor.js uses, and for the
// same reason now that `marble rollback` imports this rather than spawning it.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (err) {
    console.error(err.expected ? err.message : err);
    process.exit(1);
  }
}
