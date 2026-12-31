// Where the documents are and where the record of them goes. Shared, because
// the host is no longer the only thing that reads it: `npm run rollback` has to
// find the same history the server writes, and two copies of this arithmetic
// would be two ways to disagree about which folder you are working in.

import path from 'node:path';
import fsp from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Read when asked rather than when imported. It looks like a constant and very
// nearly is — a running host is pointed at one folder for its whole life — but a
// test that sets MARBLE_APPS and then calls one of these had no way to be heard,
// because the import had already happened and the answer was already frozen. The
// symptom was a suite writing its throwaway history into the real .marble/.
export const appsDir = () =>
  process.env.MARBLE_APPS ? path.resolve(process.env.MARBLE_APPS) : path.join(ROOT, 'apps');

// The record belongs with the documents it is a record of. It matters because
// `scripts/audit-intents.js` reads this directory as evidence, and a host pointed
// at a temp folder full of canned answers — every e2e run — was appending to the
// same file as the one you actually work in.
export const logDir = () =>
  process.env.MARBLE_APPS ? path.join(appsDir(), '.marble') : path.join(ROOT, '.marble');

// `name~id` is somebody's own version of a document (server/drafts.js). It is a
// document like any other, kept with the host's notes and not in the folder.
export const appPath = (name) => (name.includes('~') ? path.join(logDir(), 'drafts', `${name}.mrbl`) : path.join(appsDir(), `${name}.mrbl`));
export const documentOf = (key) => key.split('~')[0];

// A path as it should be shown to a person. Relative is right when the file is
// under the directory they are standing in, and wrong the moment it is not:
// serving a folder from an installed copy printed `../../../tmp/docs/paper.mrbl`,
// which is longer than the absolute path, not clickable, and says nothing about
// where the document actually is. `~` because a home-relative path is the one
// abbreviation everyone reads without thinking.
export function displayPath(file) {
  const relative = path.relative(process.cwd(), file);
  if (!relative.startsWith('..')) return relative || '.';
  const home = process.env.HOME;
  const full = path.resolve(file);
  return home && full.startsWith(`${home}${path.sep}`) ? `~${full.slice(home.length)}` : full;
}

export const isValidName = (name) =>
  /^[a-z0-9][a-z0-9._-]*$/i.test(name) && !name.includes('..');
export const isValidKey = (key) => /^[^~]+(~[a-z0-9]{4,16})?$/.test(key) && isValidName(documentOf(key));

export const exists = (file) =>
  fsp
    .access(file)
    .then(() => true)
    .catch(() => false);
