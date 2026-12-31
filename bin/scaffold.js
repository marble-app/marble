// `marble new` — a document composed from the affordance template.
//
// The obvious way to do this would be a starter document with the affordances
// already written into it, and that would make a fourth copy of
// `lib/affordances.js` — one nobody would remember to update. The cut markers in
// that file (`// ==== part: shared ====`) already describe how to take pieces of
// it, and its header already says which pieces need which. Nothing read them
// until now. So this reads them, and the starter document holds only markup.
//
// The output is still a copy living inside the document, which is the point
// rather than a compromise: a host that shipped these would have decided what a
// drag looks like for every document it ever opened.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { displayPath } from '../server/paths.js';

const MARKER = /^[ \t]*\/\/ ==== part: ([a-z-]+) ====[ \t]*$/gm;

// From the header of lib/affordances.js. `shared` opens the closure and `tail`
// closes it, so neither is optional; `grip` draws the handle that `sortable` and
// `removable` hang their gestures on.
const ALWAYS = ['shared', 'tail'];
const NEEDS = { sortable: ['grip'], removable: ['grip'] };

// Only these push a selector into `addressable`, and `tail` ends with
// `querySelectorAll(addressable.join(', '))` — which throws on an empty string.
// A document composed of nothing but `shared` and `tail` would look fine and
// break on load, so it is refused instead.
const ADDRESSING = ['editable', 'removable', 'sortable', 'canvas', 'alternatives'];

// Which markup in templates/blank.mrbl belongs to which part. A part that was
// not asked for should not leave its attribute behind in the file.
const ATTRIBUTES = {
  editable: ['data-marble-editable'],
  sortable: ['data-marble-sortable'],
  removable: ['data-marble-removable'],
};

// Parts whose behaviour keys off markup the starter does not carry. Asking for
// one is fine; silently handing back a document where it does nothing is not.
const NEEDS_MARKUP = {
  add: 'data-marble-add on a button, data-marble-into naming the container',
  canvas: 'data-marble-canvas on a positioned container',
  alternatives: '<marble-alt> wrapping the variants',
};

const DEFAULT_PARTS = ['shared', 'grip', 'editable', 'sortable', 'status', 'tail'];

// The same shape the carrier's newId() makes, so an id written here and an id
// written by a gesture are not two kinds of thing.
const newId = () => Math.random().toString(36).slice(2, 10);

const fail = (message) => {
  throw Object.assign(new Error(message), { expected: true });
};

// Every part in the template, in file order, as {name, text}. Order is what
// makes the result compile: the segments are pieces of one closure.
export function readParts(source) {
  const found = [...source.matchAll(MARKER)];
  return found.map((match, i) => ({
    name: match[1],
    text: source.slice(match.index + match[0].length, found[i + 1]?.index ?? source.length),
  }));
}

export function compose(source, wanted) {
  const parts = readParts(source);
  const known = new Set(parts.map((part) => part.name));

  for (const name of wanted) {
    if (!known.has(name)) {
      fail(`no affordance "${name}" — there is ${[...known].sort().join(', ')}`);
    }
  }

  const chosen = new Set(wanted);
  for (const name of ALWAYS) chosen.add(name);
  for (const [name, needs] of Object.entries(NEEDS)) {
    if (chosen.has(name)) for (const need of needs) chosen.add(need);
  }

  if (!ADDRESSING.some((name) => chosen.has(name))) {
    fail(
      `a document needs at least one of ${ADDRESSING.join(', ')} — ` +
        'without one there is nothing for the carrier to address',
    );
  }

  // File order, not the order they were asked for.
  const text = parts
    .filter((part) => chosen.has(part.name))
    .map((part) => part.text.replace(/^\n+|\n+$/g, ''))
    .join('\n\n');

  return { chosen, text };
}

// What `--starter` can write, each a file in templates/.
export const STARTERS = ['app', 'bills', 'groceries', 'day', 'jobs', 'recipe', 'savings'];

// A starter with this document's name, ids and script in it.
export function fillIn(template, name, script) {
  // A title from the file name: `weekly-notes` reads as "Weekly notes".
  const title = name.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const d = new Date(), two = (n) => String(n).padStart(2, '0');
  return template
    .replace('__SCRIPT__', () => script.replace('__ID__', newId()))
    .replaceAll('__TITLE__', title)
    .replaceAll('__TODAY__', `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`)
    // Each placeholder gets its own id. Doing it in one pass rather than a
    // global replace is what keeps them distinct — the doctor's first check is
    // that no id is used twice.
    .replace(/__ID__/g, () => newId());
}

export async function main({ flags, rest }, ROOT) {
  const name = rest[0];
  if (!name) fail('usage: marble new <name> [--starter bills | --parts a,b,c]');
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(name) || name.includes('..')) {
    fail(`"${name}" is not a usable document name`);
  }

  const dir = path.resolve(typeof flags.dir === 'string' ? flags.dir : '.');
  const file = path.join(dir, `${name}.mrbl`);
  if (fs.existsSync(file)) fail(`${displayPath(file)} already exists`);

  // `--starter bills`: a page of parts that declare themselves (docs/LANGUAGE.md). It
  // carries the language's runtime rather than pieces of the affordance file.
  if (flags.starter !== undefined) {
    if (!STARTERS.includes(flags.starter)) fail(`the starters are: ${STARTERS.join(', ')}`);
    if (flags.parts) fail('a starter carries everything its parts need, so it takes no --parts');
    const [template, runtime] = await Promise.all([`templates/${flags.starter}.mrbl`, 'lib/records/marble-records.js'].map((f) => fsp.readFile(path.join(ROOT, f), 'utf8')));
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(file, fillIn(template, name, `<script data-marble-id="__ID__">\n${runtime}\n</script>`));
    console.log(`${displayPath(file)} — an app whose parts keep their own state\n\n  marble ${displayPath(file)}`);
    return 0;
  }

  const wanted =
    typeof flags.parts === 'string'
      ? flags.parts
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean)
      : DEFAULT_PARTS;

  const source = await fsp.readFile(path.join(ROOT, 'lib', 'affordances.js'), 'utf8');
  const { chosen, text } = compose(source, wanted);

  const template = await fsp.readFile(path.join(ROOT, 'templates', 'blank.mrbl'), 'utf8');

  let html = fillIn(template, name, `<script>\n${text}\n</script>`);

  // Markup for a part nobody asked for is markup that does nothing.
  for (const [part, attrs] of Object.entries(ATTRIBUTES)) {
    if (chosen.has(part)) continue;
    for (const attr of attrs) html = html.replaceAll(` ${attr}`, '');
  }

  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(file, html);

  const where = displayPath(file);
  console.log(`${where} — ${[...chosen].join(', ')}`);

  const missing = Object.entries(NEEDS_MARKUP).filter(([part]) => chosen.has(part));
  for (const [part, needs] of missing) {
    console.log(`  note: ${part} needs markup this starter has none of — ${needs}`);
  }
  if (missing.length) console.log('  see: marble skill');

  // The document, not the folder it is in: naming a path is the whole command,
  // and the one it names should be the one just written rather than whatever
  // else happens to share the directory.
  console.log(`\n  marble ${where}`);
  return 0;
}
