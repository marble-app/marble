// Restore points, and the one guarantee this file exists to make: no sequence of
// ops, no external edit, and no crash mid-write can put a document in a state you
// cannot get back out of.
//
// The op log next door is a record of what happened, not a way back. Replaying it
// from the beginning would mean trusting every op in it to still apply, which is
// exactly the assumption that fails when the thing you want to undo is an op that
// went wrong. A snapshot assumes nothing.
//
// Snapshots are content-addressed, so a document saved a hundred times while
// nothing changed costs one blob, and gzipped, because a .mrbl document is mostly
// markup and compresses about tenfold. The index is a separate append-only log:
// blobs are the states, index lines are the events, and several events can point
// at the same state.

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

import { logDir } from './paths.js';

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// Full granularity while you are still working — the hour in which you break
// something is the hour you need every intermediate state from. Past that the
// value of a restore point is that it exists at all, not that it is precise.
const KEEP_EVERY = HOUR;
const KEEP_HOURLY = DAY;
const MAX_ENTRIES = 400;

const historyDir = (name) => path.join(logDir(), 'history', name);
const indexPath = (name) => path.join(logDir(), `${name}.history.jsonl`);
const blobPath = (name, sha) => path.join(historyDir(name), `${sha}.mrbl.gz`);

export const shaOf = (source) =>
  crypto.createHash('sha256').update(source, 'utf8').digest('hex');

// How big a document is, in the unit everything outside this process measures it
// in. A JS string's `.length` counts UTF-16 code units, and a `.mrbl` file is
// written as UTF-8 — so an em dash, a curly quote or a box-drawing character is one
// there and two or three on disk. `.length` did not report a size that was slightly
// off; it reported a number no `ls`, `wc -c` or `git diff` would ever agree with,
// understating one 240 KB document by 1,943 bytes and making the figures in
// `marble rollback` useless for the question they exist to answer.
export const bytesOf = (source) => Buffer.byteLength(source, 'utf8');

// A crash between truncate and write leaves a document half its length, and a
// .mrbl file is the only copy of the app. Write beside it and rename, which is
// atomic on every filesystem we care about — the same trick the text editors use,
// and the reason the host watches the directory rather than the file.
export async function writeAtomic(file, contents) {
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fsp.writeFile(temp, contents, 'utf8');
    await fsp.rename(temp, file);
  } catch (err) {
    await fsp.rm(temp, { force: true }).catch(() => {});
    throw err;
  }
}

export async function readIndex(name) {
  const log = await fsp.readFile(indexPath(name), 'utf8').catch(() => '');
  const entries = [];
  for (const line of log.split('\n')) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      // A truncated last line is what an interrupted append looks like. The rest
      // of the history is still good, so skipping it beats refusing to read.
    }
  }
  return entries;
}

// Newest first, which is the order anything asking "what can I go back to" wants.
export async function listCheckpoints(name) {
  return (await readIndex(name)).reverse();
}

export async function readCheckpoint(name, sha) {
  const blob = await fsp.readFile(blobPath(name, sha)).catch(() => null);
  if (!blob) return null;
  return (await gunzip(blob)).toString('utf8');
}

// `source` is the state being preserved, so callers checkpoint *before* they
// write. `label` says what was about to happen to it, which is the only thing
// that makes a list of forty snapshots navigable.
export async function checkpoint(name, source, { label = 'ops', ops = [], by = null } = {}) {
  const sha = shaOf(source);
  const entries = await readIndex(name);

  // Nothing has changed since the last restore point, so there is nothing new to
  // be able to get back to.
  if (entries.at(-1)?.sha === sha) return { sha, saved: false };

  await fsp.mkdir(historyDir(name), { recursive: true });
  const blob = blobPath(name, sha);
  try {
    // wx: content-addressed, so a blob that exists already holds these exact
    // bytes and rewriting it would be work for nothing.
    await fsp.writeFile(blob, await gzip(source), { flag: 'wx' });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }

  const entry = {
    t: Date.now(),
    sha,
    bytes: bytesOf(source),
    label,
    ops: ops.map((op) => op?.type).filter(Boolean),
    // Who was about to change it, which is who the next state is by.
    ...(by ? { by } : {}),
  };
  await fsp.appendFile(indexPath(name), `${JSON.stringify(entry)}\n`);

  // Kept in bounds here rather than by whoever remembers to ask. A drag files a
  // batch every few hundred milliseconds, so an afternoon in one document is
  // thousands of states, and the band policy only applies to the ones it is run over.
  if (entries.length > MAX_ENTRIES * 1.25 && thin([...entries].reverse()).length < entries.length - MAX_ENTRIES / 4) await prune(name);
  return { sha, saved: true };
}

// Newest-first entries thinned to one per band. Kept separate from the file
// handling so the policy can be argued with in a test.
export function thin(entries, now = Date.now()) {
  const kept = [];
  const seen = new Set();
  // A drag files a batch several times a second, so the last hour has a limit of
  // its own. The hours and days before it are few, and are what an older version
  // of anything is found in.
  let recent = 0;
  for (const entry of entries) {
    const age = now - entry.t;
    if (age <= KEEP_EVERY && ++recent > MAX_ENTRIES) continue;
    const bucket =
      age <= KEEP_EVERY
        ? `t:${entry.t}`
        : age <= KEEP_HOURLY
          ? `h:${Math.floor(entry.t / HOUR)}`
          : `d:${Math.floor(entry.t / DAY)}`;
    if (seen.has(bucket)) continue;
    seen.add(bucket);
    kept.push(entry);
  }
  return kept;
}

// Rewrites the index to what survives thinning, then drops the blobs nothing
// points at any more. Blobs are collected rather than deleted alongside their
// entry because two entries can share one.
export async function prune(name, now = Date.now()) {
  const entries = await readIndex(name);
  if (!entries.length) return { kept: 0, dropped: 0 };

  const kept = thin([...entries].reverse(), now).reverse();
  if (kept.length === entries.length) return { kept: kept.length, dropped: 0 };

  const lines = kept.map((entry) => `${JSON.stringify(entry)}\n`).join('');
  await writeAtomic(indexPath(name), lines);

  const live = new Set(kept.map((entry) => entry.sha));
  const files = await fsp.readdir(historyDir(name)).catch(() => []);
  let dropped = 0;
  for (const file of files) {
    const sha = file.endsWith('.mrbl.gz') ? file.slice(0, -'.mrbl.gz'.length) : null;
    if (!sha || live.has(sha)) continue;
    await fsp.rm(path.join(historyDir(name), file), { force: true }).catch(() => {});
    dropped += 1;
  }
  return { kept: kept.length, dropped };
}
