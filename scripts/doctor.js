#!/usr/bin/env node
// Checks a .mrbl document against the invariants that keep it addressable.
//
// The intent layer already refuses a badly built change on the way in from a model
// (`checkIdiom` in server/intent.js), and that is the only writer it has ever
// checked. A hand at a text editor and a coding agent editing the file directly are
// the other two, and between them they wrote most of what is in `apps/`. So this
// asks the same kind of question of the file itself.
//
// Every finding names a line and what to do about it. An error is something that
// costs the document content or addressability; a warning is something that will
// quietly stop working. Errors fail the run, because `npm test` calls this.
//
//   npm run doctor                    every document in apps/
//   npm run doctor -- docs/tour.mrbl  one of them
//   npm run doctor -- --quiet         errors and a summary, nothing else

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseSource } from '../server/patcher.js';
import { check } from '../lib/records/node.js';
import { checkIdiom } from '../server/intent.js';
import { appsDir, displayPath } from '../server/paths.js';

const ID = 'data-marble-id';
const TRANSIENT = 'data-marble-transient';

const attrOf = (node, name) => node.attrs?.find((a) => a.name === name)?.value;
const lineOf = (node) => node.sourceCodeLocation?.startLine ?? 0;
const textOf = (node) => node.childNodes?.map((c) => c.value ?? '').join('') ?? '';
const classesOf = (node) => (attrOf(node, 'class') ?? '').split(/\s+/).filter(Boolean);

function* walk(node) {
  for (const child of node.childNodes ?? []) {
    if (!child.nodeName.startsWith('#')) yield child;
    // <template> content is a separate document fragment in parse5, and the
    // markup a factory clones is very much part of the file.
    if (child.content) yield* walk(child.content);
    yield* walk(child);
  }
}

// A document, read once, with everything the checks want to ask about it.
function read(file, source) {
  const tree = parseSource(source);
  const elements = [...walk(tree)];
  const transient = new Set();
  // parse5 gives no parent pointers into template content, so descent is tracked
  // on the way down rather than looked up on the way out.
  (function mark(node, inside) {
    for (const child of node.childNodes ?? []) {
      if (child.nodeName.startsWith('#')) continue;
      const here = inside || attrOf(child, TRANSIENT) !== undefined;
      if (here) transient.add(child);
      if (child.content) mark(child.content, here);
      mark(child, here);
    }
  })(tree, false);

  return {
    file,
    source,
    elements,
    isTransient: (node) => transient.has(node),
    scripts: elements.filter((el) => el.tagName === 'script'),
  };
}

// ---------------------------------------------------------------------- checks

// Ids are indexed into a Map on both sides of the boundary, so the loser of a
// collision is unreachable and every op naming it edits the winner instead. Nothing
// reports this today; it just stops working for one of the two.
function duplicateIds({ elements }) {
  // One finding per name rather than one per repeat: a name used forty times is one
  // mistake, and forty lines saying so buries everything else.
  const places = new Map();
  for (const el of elements) {
    for (const name of [ID, 'id']) {
      const value = attrOf(el, name);
      if (!value) continue;
      const key = `${name}="${value}"`;
      if (!places.has(key)) places.set(key, []);
      places.get(key).push(lineOf(el));
    }
  }

  const found = [];
  for (const [key, lines] of places) {
    if (lines.length < 2) continue;
    const where =
      lines.length > 4
        ? `lines ${lines.slice(0, 4).join(', ')} and ${lines.length - 4} more`
        : `lines ${lines.join(', ')}`;
    found.push({
      level: 'error',
      line: lines[1],
      message:
        `${key} is used ${lines.length} times — ${where}. Ids are indexed into a map, so ` +
        `only the first is ever addressable and every op naming it edits that one.`,
    });
  }
  return found;
}

// setText replaces an element's children with a text node, and its own inverse is
// another setText — so an element it destroys cannot be brought back by undo. An
// editable element holding addressed children is therefore one keystroke away from
// losing them permanently. The write guard refuses this at runtime; finding it here
// means finding it before anyone types.
function editableHoldsElements(doc) {
  const found = [];
  for (const el of doc.elements) {
    if (attrOf(el, 'data-marble-editable') === undefined) continue;

    if (el.tagName === 'style' || el.tagName === 'script') {
      found.push({
        level: 'error',
        line: lineOf(el),
        message: `<${el.tagName}> cannot be data-marble-editable — setText would entity-escape its contents and corrupt it.`,
      });
      continue;
    }

    const inside = [...walk(el)].filter((child) => attrOf(child, ID) && !doc.isTransient(child));
    if (!inside.length) continue;
    const self = attrOf(el, ID) ? ` ${ID}="${attrOf(el, ID)}"` : '';
    found.push({
      level: 'error',
      line: lineOf(el),
      message:
        `<${el.tagName}${self}> is data-marble-editable and holds ${inside.length} addressed ` +
        `element(s) (${inside.slice(0, 3).map((c) => attrOf(c, ID)).join(', ')}). Typing files a ` +
        `setText, which replaces them with plain text — and a setText's inverse is another ` +
        `setText, so undo cannot bring an element back. Make the innermost text editable instead.`,
    });
  }
  return found;
}

// A node carrying both a name and a declaration that it belongs to the page is
// making two claims that disagree. It resolves — `indexIds` does not filter on
// transience, so an op naming it works — but everything that reads the file for
// meaning skips it: `cleanClone` drops it from any source slice, so the id vanishes
// from what a model is shown and from the insert that `invert` builds to undo a
// removal. Not a loss on its own, which is why it is a warning: it is a name that
// will not survive being handed to anything.
function transientAddressing(doc) {
  const found = [];
  for (const el of doc.elements) {
    if (!doc.isTransient(el) || !attrOf(el, ID)) continue;
    found.push({
      level: 'warning',
      line: lineOf(el),
      message:
        `<${el.tagName}> is named ${ID}="${attrOf(el, ID)}" and declared ${TRANSIENT}. ` +
        `Drop one: the page's own chrome does not need a name in the file, and anything ` +
        `worth naming is not the page's.`,
    });
  }
  return found;
}

// Which alternative shows is one attribute, which is what makes switching cost the
// file no bytes. It also means a value naming no candidate renders nothing at all.
function altConsistency(doc) {
  const found = [];
  for (const el of doc.elements) {
    if (el.tagName !== 'marble-alt') continue;
    const active = attrOf(el, 'data-marble-active');
    const names = (el.childNodes ?? [])
      .filter((c) => !c.nodeName.startsWith('#'))
      .map((c) => attrOf(c, 'data-marble-alt'))
      .filter(Boolean);

    if (!names.length) {
      found.push({
        level: 'error',
        line: lineOf(el),
        message: '<marble-alt> has no children carrying data-marble-alt, so it can show nothing.',
      });
      continue;
    }
    if (active === undefined) {
      found.push({
        level: 'warning',
        line: lineOf(el),
        message: `<marble-alt> has no data-marble-active, so which of ${names.join(', ')} shows is undecided.`,
      });
      continue;
    }
    if (!names.includes(active)) {
      found.push({
        level: 'error',
        line: lineOf(el),
        message:
          `data-marble-active="${active}" names no candidate here — the children are ` +
          `${names.join(', ')}. Nothing will display.`,
      });
    }
  }
  return found;
}

// An adder pointing at a template that is not there is a button that throws.
function danglingReferences(doc) {
  const found = [];
  const htmlIds = new Set(doc.elements.map((el) => attrOf(el, 'id')).filter(Boolean));
  for (const el of doc.elements) {
    for (const name of ['data-marble-add', 'data-marble-into']) {
      const value = attrOf(el, name);
      if (!value?.startsWith('#')) continue;
      if (htmlIds.has(value.slice(1))) continue;
      found.push({
        level: 'error',
        line: lineOf(el),
        message: `${name}="${value}" points at no element in this document.`,
      });
    }
  }
  return found;
}

// ------------------------------------------------------------ one fact, one place

const TOGGLE =
  /\.classList\s*\.\s*(?:add|remove|toggle|replace)\s*\(\s*['"`]([A-Za-z][\w-]*)['"`]/g;
const FILES_CLASS = /name\s*:\s*['"`]class['"`]/;

// The bug this whole check exists for, in its general form: the same fact written
// down twice — once in the file, once recomputed by a script at runtime — with
// nothing keeping the copies honest.
//
// The carrier already has the answer and documents say so by using it: a class
// prefixed `marble-` is chrome rather than content, so `syncAttrs` merges it back
// after a reconcile and `cleanClone` keeps it out of the source. A class without
// that prefix is content. Toggling one at runtime without filing it means the file
// still says what it said before, and the next reconcile against the file — an
// external edit, an agent's write, another tab saving — puts the stale value back
// on screen underneath you.
// Marble's own runtime draws other people's marks and previews in a shadow root
// of the page's, on purpose, with classes that are nowhere in the file.
const OWN = (script) => /^\s*\/\/ Marble (records runtime|parts tools|easing) /.test(textOf(script).slice(0, 200));
function derivedClasses(doc) {
  const found = [];

  // Which classes the file itself asserts, on nodes an op can address. A class here
  // is a fact the document is keeping, which is what makes recomputing it drift.
  const inMarkup = new Map();
  for (const el of doc.elements) {
    if (!attrOf(el, ID) || doc.isTransient(el)) continue;
    for (const name of classesOf(el)) {
      if (!inMarkup.has(name)) inMarkup.set(name, lineOf(el));
    }
  }

  for (const script of doc.scripts) {
    const body = textOf(script);
    if (!body.trim() || OWN(script)) continue;
    // A script that files the class as an op is writing it down, not merely
    // showing it, which is the whole requirement.
    const files = FILES_CLASS.test(body);
    const base = script.sourceCodeLocation?.startTag?.endLine ?? lineOf(script);
    const seen = new Set();

    for (const match of body.matchAll(TOGGLE)) {
      const name = match[1];
      if (name.startsWith('marble-') || seen.has(name)) continue;
      seen.add(name);
      const line = base + (body.slice(0, match.index).match(/\n/g)?.length ?? 0);

      if (inMarkup.has(name)) {
        found.push({
          level: 'error',
          line,
          message:
            `"${name}" is in the file's markup (line ${inMarkup.get(name)}) and this script ` +
            `recomputes it at runtime, so the two disagree the moment it changes. ` +
            (files
              ? `Some writer here files class as an op, but not this one — `
              : `Nothing files it, so the file keeps the old value and a reconcile puts it back. `) +
            `Either rename it marble-${name}, which the carrier treats as the page's, ` +
            `or derive it in CSS from the one attribute that holds the fact.`,
        });
      } else if (!files) {
        found.push({
          level: 'warning',
          line,
          message:
            `"${name}" is toggled at runtime, is not prefixed marble-, and is never filed as an op. ` +
            `The change dies with the tab, and a reconcile drops it. Rename it marble-${name} if it ` +
            `belongs to the page.`,
        });
      }
    }
  }
  return found;
}

// -------------------------------------------------------------- the idiom checks

// `checkIdiom` reads one handler and asks whether it is built the way a Marble control
// has to be: does it move the page, does it write the change down, is the button it
// inserts something anybody can change afterwards. That is a question about a
// handler, not about a library — run over the 750-line affordances template it only
// ever finds a `marble.op` somewhere in there and passes. So the scripts it is given
// are the small ones, which are the generated ones: what a model wrote into this
// document months ago and nobody has re-read since.
const HANDLER_LINES = 120;

function idiom(doc) {
  const found = [];
  for (const script of doc.scripts) {
    const body = textOf(script);
    const id = attrOf(script, ID);
    if (!id || !body.trim()) continue;
    if (body.split('\n').length > HANDLER_LINES) continue;

    const line = lineOf(script);
    const ops = [{ type: 'setInner', id, html: body }];
    const slices = [{ id, tag: 'script' }];
    try {
      const { warnings } = checkIdiom(ops, { slices });
      for (const warning of warnings) {
        found.push({ level: 'warning', line, message: warning.replace(/^op \d+: /, '') });
      }
    } catch (err) {
      found.push({ level: 'error', line, message: err.message.replace(/^op \d+: /, '') });
    }
  }
  return found;
}

// A control that survives a git diff and its twin that doesn't are two answers to
// one question, and only one of them can be right.
function transientTwins(doc) {
  const found = [];
  const groups = new Map();
  for (const el of doc.elements) {
    if (el.tagName === 'script' || el.tagName === 'style') continue;
    const cls = attrOf(el, 'class');
    if (!cls) continue;
    const key = `${el.tagName}.${cls}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(el);
  }

  for (const [key, group] of groups) {
    if (group.length < 2) continue;
    const marked = group.filter((el) => attrOf(el, TRANSIENT) !== undefined);
    if (!marked.length || marked.length === group.length) continue;
    const bare = group.find((el) => attrOf(el, TRANSIENT) === undefined);
    found.push({
      level: 'warning',
      line: lineOf(bare),
      message:
        `<${key}> is ${TRANSIENT} on line ${lineOf(marked[0])} and not here. ` +
        `One of the two is kept in the file and the other is not.`,
    });
  }
  return found;
}

// Two people's answers to the same thing are kept on the element until somebody
// chooses. One that cannot be read is one nobody can choose, and what was in it
// is lost without a word.
const ANSWERS = 'data-marble-both';
function openAnswers(doc) {
  const found = [];
  for (const el of doc.elements) {
    const value = attrOf(el, ANSWERS);
    if (value === undefined) continue;
    let list = null;
    try { list = JSON.parse(value); } catch { /* said below */ }
    const bad = !Array.isArray(list) ? 'is not a JSON list'
      : !list.length ? 'is an empty list, and should not be there at all'
        : list.some((x) => !x || typeof x.of !== 'string') ? 'holds an answer that does not say what it is about ("of")'
          : list.some((x) => x.of !== 'gone' && x.of !== 'place' && !('v' in x)) ? 'holds an answer with nothing in it ("v")'
            : list.some((x) => x.of === 'place' && !x.to?.parent) ? 'holds a place that does not say where ("to")'
              : !attrOf(el, ID) ? `is on an element with no ${ID}, so nobody can choose` : null;
    if (bad) found.push({ level: 'error', line: lineOf(el), message: `<${el.tagName}${attrOf(el, ID) ? ` ${ID}="${attrOf(el, ID)}"` : ''}>: ${ANSWERS} ${bad}. It is written by the merge and taken off when somebody chooses; do not write it by hand.` });
  }
  return found;
}

// A template nothing clones is markup that has stopped being checked by anything —
// and it drifts, so the next person to reach for it gets an older idea of what the
// thing it makes looks like.
function deadTemplates(doc) {
  const found = [];
  const bodies = doc.scripts.map(textOf).join('\n');
  const referencing = doc.elements
    .flatMap((el) => ['data-marble-add', 'data-marble-into'].map((n) => attrOf(el, n)))
    .filter(Boolean)
    .join(' ');

  for (const el of doc.elements) {
    if (el.tagName !== 'template') continue;
    const name = attrOf(el, 'id') ?? attrOf(el, ID);
    if (!name) continue;
    if (referencing.includes(`#${name}`)) continue;
    if (new RegExp(`['"\`#]${name}\\b`).test(bodies)) continue;
    // A template inside a records collection is the shape its new records take.
    const parent = el.parentNode;
    if (parent && (attrOf(parent, 'data-marble-records') !== undefined || attrOf(el, 'data-marble-seed') !== undefined)) continue;
    // The same in a list a part holds.
    if (parent && attrOf(parent, 'data-marble-field') !== undefined) continue;
    found.push({
      level: 'warning',
      line: lineOf(el),
      message: `<template ${attrOf(el, 'id') ? 'id' : ID}="${name}"> is referenced by nothing — remove it or wire it up.`,
    });
  }
  return found;
}

// ------------------------------------------------------------- nothing is wired

// An affordance is an attribute, and the document's own script is what makes it do
// anything: the host ships no affordances, so `data-marble-editable` on a heading
// with nothing in the file reading that name is a heading nobody can type into. It
// looks finished, which is why it ships. A document built from a starter carries
// the parts of `lib/affordances.js` it uses; one written from scratch has to copy
// them in, and this is how anybody finds out it did not.
//
// Every part of that template names its attribute in full, and so does any
// vocabulary a document writes for itself, so a script that never mentions the
// name is not wiring it. A `<script src>` could be, and cannot be read from here,
// so a document that has one is given the benefit of the doubt.
const AFFORDANCES = [
  'editable', 'sortable', 'canvas', 'resizable', 'removable', 'add',
  'toggle', 'choose', 'expand', 'step', 'note',
];

function unwiredAffordances(doc) {
  if (doc.scripts.some((s) => attrOf(s, 'src') !== undefined)) return [];
  const bodies = doc.scripts.map(textOf).join('\n');
  const found = [];
  for (const kind of AFFORDANCES) {
    const name = `data-marble-${kind}`;
    const dataset = `marble${kind[0].toUpperCase()}${kind.slice(1)}`;
    if (bodies.includes(name) || bodies.includes(dataset)) continue;
    const marked = doc.elements.filter((el) => attrOf(el, name) !== undefined && !doc.isTransient(el));
    if (!marked.length) continue;
    found.push({
      level: 'warning',
      line: lineOf(marked[0]),
      message:
        `${marked.length} element(s) carry ${name} and no script in this document reads it, ` +
        `so none of them does anything — the host ships no affordances. Copy the "${kind}" ` +
        `part of lib/affordances.js (with shared, history, reversal and tail) into the ` +
        `document's own <script>, or start the document from a starter that has it.`,
    });
  }
  return found;
}

// ------------------------------------------------------------- parts that declare themselves

function parts(doc, source) {
  const first = doc.elements.find((el) => (attrOf(el, 'data-marble-part') ?? '').includes('{'));
  if (!first) return [];
  const found = [];
  if (!doc.scripts.some((s) => /^\s*\/\/ Marble records runtime ([2-9]|\d\d)/.test(textOf(s).slice(0, 200)))) {
    found.push({ level: 'warning', line: lineOf(first), message: 'This document has parts that declare themselves and not the runtime that runs them, so nothing in it works. `marble parts runtime <file>` puts it in.' });
  }
  const { errors, warnings } = check(source);
  for (const e of [...errors, ...warnings]) found.push({ level: 'warning', line: lineOf(first), message: e.msg });
  return found;
}

// A shadow root is a second document the file cannot see. Nothing drawn into one is
// addressable, nothing a person does in one can be filed, and a reload brings it
// back as the script's idea of it rather than the file's. That is the right home
// for a throwaway demo and the wrong one for anything a person means to keep, and
// the two look identical until the tab closes.
function shadowRoots(doc) {
  const found = [];
  for (const script of doc.scripts) {
    const body = textOf(script);
    const at = body.indexOf('attachShadow');
    if (at < 0 || OWN(script)) continue;
    const base = script.sourceCodeLocation?.startTag?.endLine ?? lineOf(script);
    found.push({
      level: 'warning',
      line: base + (body.slice(0, at).match(/\n/g)?.length ?? 0),
      message:
        `This script draws into a shadow root, which is outside the file: nothing in it can ` +
        `be addressed, and nothing a person does in it is kept. If what it draws is meant to ` +
        `be changed and kept, draw it in the document's own markup and file each change as ` +
        `an op. If it is a stand-in on purpose, say so where the person reads it.`,
    });
  }
  return found;
}

// `idiom` asks the small scripts whether each handler files what it changes. The
// large ones it skips, because somewhere in 750 lines there is always a
// `marble.op`. But a large script with none at all, answering a person's click by
// changing the page, has settled the question: every gesture it serves is gone
// when the tab closes, and a reconcile against the file takes it back sooner.
const LISTENS = /addEventListener\s*\(\s*['"`](?:click|input|change|keydown|pointerup|pointerdown|drop|submit)['"`]/;
const CHANGES = /\.innerHTML\s*=|\.textContent\s*=|\.(?:append|appendChild|prepend|replaceChildren|insertBefore|insertAdjacentHTML|setAttribute|removeAttribute|remove)\s*\(/;
const FILES = /\.op\s*(?:\?\.)?\s*\(/;

// A <script> a browser runs. JSON, a records schema and a kind
// (type="marble/kind", run by the records runtime through part.set, which files
// its own ops) are not page code.
const CODE_TYPES = new Set(['', 'text/javascript', 'module', 'application/javascript', 'text/ecmascript', 'application/ecmascript']);
const isCode = (script) => CODE_TYPES.has(String(attrOf(script, 'type') ?? '').trim().toLowerCase());

function unfiledScripts(doc) {
  const found = [];
  for (const script of doc.scripts) {
    if (!isCode(script)) continue;
    const body = textOf(script);
    if (body.split('\n').length <= HANDLER_LINES) continue;
    if (!LISTENS.test(body) || !CHANGES.test(body) || FILES.test(body)) continue;
    found.push({
      level: 'warning',
      line: lineOf(script),
      message:
        `This script answers a person's input by changing the page and never calls ` +
        `window.marble.op, so nothing they do here outlives the tab. Each gesture meant to ` +
        `last should move the page and file the same change as an op. What only the page ` +
        `should hold belongs under data-marble-transient or in a marble- class.`,
    });
  }
  return found;
}

const CHECKS = [
  duplicateIds,
  editableHoldsElements,
  transientAddressing,
  altConsistency,
  danglingReferences,
  derivedClasses,
  idiom,
  transientTwins,
  deadTemplates,
  unwiredAffordances,
  shadowRoots,
  unfiledScripts,
  openAnswers,
];

// ------------------------------------------------------------------------- cli

export function examine(file, source) {
  const doc = read(file, source);
  const found = [...CHECKS.flatMap((look) => look(doc)), ...parts(doc, source)];
  return found.sort((a, b) => a.line - b.line);
}

// Every .mrbl directly inside a folder, sorted. Both the no-arguments case and a
// directory named on the command line want this, and they used to want it in one
// place each.
const documentsIn = async (dir) =>
  (await fsp.readdir(dir))
    .filter((f) => f.endsWith('.mrbl'))
    .sort()
    .map((f) => path.join(dir, f));

export async function main(args) {
  const quiet = args.includes('--quiet');
  const named = args.filter((arg) => !arg.startsWith('--'));

  // A directory argument expands to the documents in it. `marble doctor .` is
  // the obvious thing to type from a folder of documents, and before this it
  // was an EISDIR read error reported as "cannot read".
  const files = named.length
    ? (
        await Promise.all(
          named.map(async (arg) =>
            (await fsp.stat(arg).catch(() => null))?.isDirectory() ? documentsIn(arg) : [arg],
          ),
        )
      ).flat()
    : await documentsIn(appsDir());

  let errors = 0;
  let warnings = 0;

  for (const file of files) {
    const source = await fsp.readFile(file, 'utf8').catch(() => null);
    if (source === null) {
      console.error(`${file}: cannot read`);
      errors += 1;
      continue;
    }

    const found = examine(file, source);
    const bad = found.filter((f) => f.level === 'error');
    errors += bad.length;
    warnings += found.length - bad.length;

    const shown = quiet ? bad : found;
    if (!shown.length) continue;

    console.log(`\n${displayPath(file)}`);
    for (const { level, line, message } of shown) {
      const tag = level === 'error' ? 'error' : ' warn';
      console.log(`  ${tag}  ${String(line).padStart(4)}  ${message}`);
    }
  }

  console.log(
    `\n${files.length} document(s): ${errors} error(s), ${warnings} warning(s)` +
      (errors ? '' : ' — nothing that costs the file content.'),
  );
  return errors;
}

// Only when run as a command. The checks are importable, and a test importing them
// used to run the whole survey and call process.exit in the middle of the suite.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit((await main(process.argv.slice(2))) ? 1 : 0);
}
