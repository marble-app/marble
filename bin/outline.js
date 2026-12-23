// `marble outline` — the shape of a document without its bytes.
//
// A .mrbl document can get big. The largest in this repo is 1.3MB, and "read the
// file, then edit it" stops being a strategy well before that: an agent spends
// its whole context on markup it was never going to touch. The host already
// solves this for the intent layer — `outlineOf` in server/patcher.js renders a
// budgeted skeleton with ids and elides the rest — and there was no way to ask
// for it except by being the intent layer.
//
// So this is that, on the command line, for whoever is editing the file.

import fsp from 'node:fs/promises';
import { indexIds, outlineOf, parseSource } from '../server/patcher.js';

const fail = (message) => {
  throw Object.assign(new Error(message), { expected: true });
};

// The outermost addressed elements — the ones with no addressed ancestor. A
// document has no single root id to start from, so these are where a walk down
// begins.
function topIds(source) {
  const index = indexIds(parseSource(source));
  const nodes = new Set(index.values());
  const roots = [];
  for (const [id, node] of index) {
    let parent = node.parentNode;
    let nested = false;
    while (parent && !nested) {
      if (nodes.has(parent)) nested = true;
      parent = parent.parentNode;
    }
    if (!nested) roots.push(id);
  }
  return roots;
}

export async function main({ flags, rest }) {
  const file = rest[0];
  if (!file) fail('usage: marble outline <file> [--id X] [--budget N]');

  const source = await fsp.readFile(file, 'utf8').catch(() => fail(`cannot read ${file}`));
  const budget = Number(flags.budget) || 6000;

  const ids = flags.id ? [String(flags.id)] : topIds(source);
  if (!ids.length) fail(`${file} has no addressed elements — is it a .mrbl document?`);

  // Split the budget across them rather than giving each the whole thing, so
  // `--budget` means what it says about the output as a whole.
  const each = Math.max(400, Math.floor(budget / ids.length));

  for (const id of ids) {
    try {
      process.stdout.write(`${outlineOf(source, id, { budget: each })}\n`);
    } catch (err) {
      fail(err.message);
    }
  }
  return 0;
}
