// Everything between an op batch arriving and the file being written.
//
// `POST /ops` used to check that the body was an array and hand the rest to the
// patcher, which is fine for the ops a gesture files and not fine at all for the
// ops a generated control, a replayed factory, or an agent files. The patcher
// splices byte ranges; it has no opinion about whether the ranges it was pointed at
// were the ones anybody meant. So a `setText` aimed at a container quietly replaced
// forty addressed elements with a sentence, and the only sign was that a later op
// could not find anything.
//
// The rule the checks here share: an op may destroy what it names, and nothing
// else. What separates that from the intent layer's validation next door is what
// each is for — `validateOps` asks whether an answer is a surgical edit a model
// should have produced (and caps it at 24 ops, and does not know `assignId`,
// because a model must never emit one). This asks whether a write will cost the
// document content nobody asked to lose, which is a question about every writer.

import { indexIds, parseSource } from './patcher.js';
import { MarbleDocument, keepDocument, takeDocument } from './engine.js';

const ID = 'data-marble-id';

// The patcher's own vocabulary, which is wider than the one a model is given:
// `assignId` is how a gesture names what it is about to point at.
const WRITE_SHAPES = {
  assignId: ['path', 'id'],
  setText: ['id', 'text'],
  setInner: ['id', 'html'],
  setAttr: ['id', 'name', 'value'],
  insert: ['html', 'parentId'],
  move: ['id', 'parentId'],
  remove: ['id'],
};

// Anything past this and a setInner is replacing a region large enough that
// nobody could have reviewed it. Not a refusal — undoing an insert that added a
// large subtree legitimately destroys every id in it — but worth saying out loud.
const LOUD_SUBTREE = 12;

const attrOf = (node, name) => node.attrs?.find((a) => a.name === name)?.value;

function* walk(node) {
  for (const child of node.childNodes ?? []) {
    if (!child.nodeName.startsWith('#')) yield child;
    yield* walk(child);
  }
}

export function checkShapes(ops) {
  ops.forEach((op, index) => {
    const where = `op ${index + 1}`;
    if (!op || typeof op !== 'object') throw new Error(`${where} is not an object`);

    const shape = WRITE_SHAPES[op.type];
    if (!shape) throw new Error(`${where}: unknown type "${op.type}"`);
    for (const field of shape) {
      if (op[field] === undefined) throw new Error(`${where}: missing "${field}"`);
    }

    for (const field of ['id', 'parentId', 'beforeId']) {
      const value = op[field];
      if (value === undefined || value === null) continue;
      if (typeof value !== 'string' || !value) {
        throw new Error(`${where}: "${field}" is not an id`);
      }
    }

    // Spliced verbatim, so anything that is not a string splices the word
    // "undefined" into the document and there is no way back from that but this.
    for (const field of ['html', 'text']) {
      if (op[field] !== undefined && typeof op[field] !== 'string') {
        throw new Error(`${where}: "${field}" must be a string`);
      }
    }

    if (op.type === 'setAttr') {
      // The patcher interpolates the name into the tag without escaping it, so an
      // unchecked name is arbitrary text inside `<…>`.
      if (typeof op.name !== 'string' || !/^[a-z][\w:-]*$/i.test(op.name)) {
        throw new Error(`${where}: "${op.name}" is not an attribute name`);
      }
      if (op.value !== null && typeof op.value !== 'string') {
        throw new Error(`${where}: setAttr value must be a string or null`);
      }
    }

    if (op.type === 'assignId') {
      if (!Array.isArray(op.path) || op.path.some((i) => !Number.isInteger(i) || i < 0)) {
        throw new Error(`${where}: "path" must be an array of element indexes`);
      }
      if (typeof op.id !== 'string' || !op.id) throw new Error(`${where}: "id" is not an id`);
    }
  });
}

// Which ids this batch is entitled to cost the document. An op may destroy what it
// names and what lives inside what it names — a `remove` takes its subtree, a
// `setInner` replaces its children — and nothing outside that. Computed against the
// document as it stands before the batch, because that is the tree the ops describe.
// Read from the document's index, which is the same tree without a parse.
function accountableLoss(ix, ops) {
  const accountable = new Set();
  const notes = [];

  for (const op of ops) {
    const node = op.id ? ix.resolve(op.id) : null;
    if (!node) continue;

    if (op.type === 'remove') {
      accountable.add(op.id);
      for (const id of ix.idsUnder(node)) accountable.add(id);
      continue;
    }

    if (op.type === 'setInner' || op.type === 'setText') {
      const inside = ix.idsUnder(node);
      // A setText's own inverse is a setText, which restores the words that were
      // there and cannot restore an element. So this one is unrecoverable by the
      // means the document has, which makes refusing it the only honest answer.
      if (op.type === 'setText' && inside.size) {
        throw new Error(
          `setText on "${op.id}" would replace ${inside.size} addressed element(s) with plain text, ` +
            `and undo cannot bring an element back from a sentence — use setInner, ` +
            `or remove them by name first`,
        );
      }
      if (inside.size >= LOUD_SUBTREE) {
        notes.push(`setInner on "${op.id}" replaces ${inside.size} addressed elements`);
      }
      for (const id of inside) accountable.add(id);
    }
  }

  return { accountable, notes };
}

// The check the rest of this file exists for. Ids are how everything addresses
// everything: a node whose id is gone from the file is not merely changed, it is
// unreachable by the page, by the next op, and by the person who was pointing at
// it. So the id set is the invariant, and a batch that shrinks it beyond what it
// declared has destroyed content nobody asked to lose.
export function checkIntegrity(before, next, accountable) {
  const tree = parseSource(next);

  const seen = new Set();
  const duplicates = new Set();
  let root = null;
  for (const el of walk(tree)) {
    if (el.tagName === 'html') root = el;
    const id = attrOf(el, ID);
    if (!id) continue;
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  if (!root) throw new Error('the result would have no <html> element');

  if (duplicates.size) {
    // Ids are indexed into a Map, so the loser of a collision is silently
    // unreachable and every later op about it edits the winner instead.
    throw new Error(
      `this batch would put ${[...duplicates].map((id) => `"${id}"`).join(', ')} in the file twice, ` +
        `and only one of each would ever be addressable again`,
    );
  }

  const unaccounted = [...indexIds(before).keys()].filter(
    (id) => !seen.has(id) && !accountable.has(id),
  );
  if (unaccounted.length) {
    const named = unaccounted.slice(0, 6).map((id) => `"${id}"`).join(', ');
    const rest = unaccounted.length > 6 ? ` and ${unaccounted.length - 6} more` : '';
    throw new Error(
      `this batch would take ${unaccounted.length} addressed element(s) out of the file ` +
        `without removing them: ${named}${rest}`,
    );
  }
}

// Applies a batch to the source and hands back the result, or throws with a reason
// the page can show. Nothing is written here — the caller decides that — so a
// refusal costs the document nothing at all.
//
// `source` is the document's bytes, or a document from `openDocument` that a host
// keeps open — then nothing is parsed at all, and on success the document has
// moved on to the result. A refused batch leaves an open document at its old
// bytes (its index is rebuilt on next use, which is a parse).
//
// The index the batch runs on is the one the checks read: what each op may cost is
// worked out from it before the batch, and the batch keeps a ledger of every id
// that left and whether any id now appears twice. Those are the same questions the
// old parse-before-and-after answered. The message for a refusal is still written
// from the two parses, so it reads exactly as it did; that only happens on the way
// to throwing.
export function guardOps(source, ops) {
  checkShapes(ops);

  const open = source instanceof MarbleDocument;
  const doc = open ? source : takeDocument(source);
  const prior = doc.source;
  const ix = doc.index();
  // What the batch is entitled to destroy, worked out before anything is spliced, so
  // an op that is destructive on its face is refused without the work.
  let accountable;
  let notes;
  try {
    ({ accountable, notes } = accountableLoss(ix, ops));
  } catch (err) {
    if (!open) keepDocument(doc);
    throw err;
  }

  // The patcher is the authority on whether an op resolves: it throws for an id the
  // file does not have, a parent with no end tag, a path that no longer agrees with
  // the page. Running it before the integrity check means that check works on a real
  // result rather than a guess about one.
  const result = doc.applyTracked(ops);
  const next = result.source;
  if (next === prior) {
    if (!open) keepDocument(doc);
    return next;
  }

  const refused = result.exact
    ? result.duplicates || result.lost.some((id) => !accountable.has(id))
    : true; // no ledger (the batch needed a full parse somewhere): check the old way
  if (refused) {
    try {
      checkIntegrity(parseSource(prior), next, accountable);
    } catch (err) {
      if (open) doc.reset(prior);
      else keepDocument(doc);
      throw err;
    }
    // The full parse is the authority; a ledger that disagrees with it is a bug in
    // the index, worth hearing about but not worth refusing a good batch over.
    if (result.exact) console.warn('[marble] guard: the batch ledger refused what a full parse accepts');
  }

  if (!open) keepDocument(doc);
  for (const note of notes) console.warn(`[marble] large replacement — ${note}`);
  return next;
}
