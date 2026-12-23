// Source-mapped patcher.
//
// The whole point of this file: never re-serialize the document. `outerHTML` is
// a fresh rendering of the parse tree, not a printer for the source, so writing
// it back reformats the file and leaves you with no unit of change. Instead we
// parse with source locations, resolve each op to a byte range, and splice.
// Untouched regions stay byte-identical.

import {
  ID,
  indexIds,
  keepDocument,
  openDocument,
  parseSource,
  peekDocument,
  reparseApplyOp,
  resolvePath,
  takeDocument,
} from './engine.js';

export { indexIds, openDocument, parseSource, resolvePath };

// Raw text in HTML5: character references are never decoded inside these, so
// the escaping `setText` performs would leave a literal `&lt;` in a stylesheet
// or a program. `<textarea>` and `<title>` are *escapable* raw text and do
// decode entities, so they are not listed. Writes here must use `setInner`.
const RAW_TEXT = new Set(['style', 'script']);

const isElement = (node) => !node.nodeName.startsWith('#');

function getAttr(node, name) {
  const attr = (node.attrs || []).find((a) => a.name === name);
  return attr ? attr.value : null;
}

function mustFind(tree, id) {
  const node = indexIds(tree).get(id);
  if (!node) throw new Error(`no node with ${ID}="${id}"`);
  return node;
}

// The exact bytes of one element, which is what a model has to see before it
// can be asked to change it. The same source locations that drive splicing.
//
// Answered from the warm index when these bytes were seen recently, so asking
// for twenty slices of one document costs one parse, not twenty.
export function sliceOf(source, id) {
  return peekDocument(source).slice(id);
}

// A structure-preserving view of an element too large to send whole.
//
// The obvious alternative is to cut the bytes at a character count, and it is
// worse than it looks. It keeps the head and discards the tail, so a model is
// handed the top of a document and told it is the whole of one — for a
// conversation that means the oldest turns survive and the newest, the ones the
// person is talking about, do not. And it cuts wherever the count lands, which
// is routinely the middle of an attribute value, so what arrives is not even
// well-formed markup.
//
// An outline elides *insides* instead. Every element keeps its own start tag
// verbatim, because the attributes are what an op addresses and a paraphrased
// id is a wrong id, and only the contents of the elements too big to carry are
// replaced with a count of what is in them. The shape of the whole thing
// survives, nothing is cut mid-token, and every name stays addressable.
const SMALL = 400; // an element this size travels whole rather than as a shape
const PEEK = 90; // how much of a text node an outline shows

const summarize = (text) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > PEEK ? `${clean.slice(0, PEEK - 1)}…` : clean;
};

export function outlineOf(source, id, options = {}) {
  // Only the element's own subtree is parsed (in its context) when the index
  // can place it; otherwise the whole file, as before.
  const part = peekDocument(source).subtree(id);
  if (part) return outlineNode(part.text, part.node, options);
  return outlineNode(source, mustFind(parseSource(source), id), options);
}

function outlineNode(source, node, { budget = 6_000, whole, stub, bias = 'head' } = {}) {
  const asSet = (value) => (value instanceof Set ? value : new Set(value ?? []));
  const keep = asSet(whole);
  // An element whose own bytes are being sent elsewhere in the same prompt.
  // Descending into it here would spend the outline's budget on a second copy
  // of something already shown in full, so it keeps its tag and loses its
  // insides — the model still sees where in the shape it sits.
  const elsewhere = asSet(stub);
  const bytes = (n) => source.slice(n.sourceCodeLocation.startOffset, n.sourceCodeLocation.endOffset);
  const openTag = (n) => {
    const tag = n.sourceCodeLocation?.startTag;
    return tag ? source.slice(tag.startOffset, tag.endOffset) : `<${n.tagName}>`;
  };

  let left = budget;
  const line = (depth, text) => {
    const written = `${'  '.repeat(depth)}${text}`;
    left -= written.length + 1;
    return written;
  };

  // Each element renders to its own block of lines rather than into one shared
  // list, which is what makes `bias` a two-line change: reversing whole blocks
  // reorders subtrees, where reversing lines would only scramble them.
  const walk = (el, depth, cap) => {
    const loc = el.sourceCodeLocation;
    if (!loc) return [];
    const size = loc.endOffset - loc.startOffset;
    const named = getAttr(el, ID);

    if (!elsewhere.has(named) && size <= cap && (size <= SMALL || keep.has(named))) {
      return [line(depth, bytes(el))];
    }

    const open = line(depth, openTag(el));
    const close = loc.endTag ? [line(depth, `</${el.tagName}>`)] : [];

    if (elsewhere.has(named)) return [open, line(depth + 1, '<!-- shown in full above -->'), ...close];

    // Raw text has no structure to outline and its own slice is where it gets
    // read, so say how much there is rather than showing the first line of it.
    if (RAW_TEXT.has(el.tagName)) {
      const length = (el.childNodes ?? []).reduce((n, c) => n + (c.value?.length ?? 0), 0);
      const what = el.tagName === 'style' ? 'CSS' : 'JavaScript';
      return [open, ...(length ? [line(depth + 1, `<!-- ${length} characters of ${what} -->`)] : []), ...close];
    }

    const children = el.childNodes ?? [];
    const total = children.filter(isElement).length;
    // Which end of a list survives is the whole question for an append-ordered
    // container: the last turns of a conversation are the ones being talked
    // about, so those are walked first and the blocks put back in order after.
    const blocks = [];
    const opened = left;
    let seen = 0;
    let elided = 0;

    for (const child of bias === 'tail' ? [...children].reverse() : children) {
      if (!isElement(child)) {
        const text = summarize(child.value ?? '');
        if (text && left > 0) blocks.push([line(depth + 1, text)]);
        continue;
      }
      seen += 1;
      // A stub costs three lines and is the most useful three lines in the
      // outline: it is what joins something shown in full to the place it
      // actually sits. Eliding one to save room would drop exactly the element
      // the person is asking about.
      if (elsewhere.has(getAttr(child, ID))) {
        blocks.push(walk(child, depth + 1, 0));
        continue;
      }
      // The allowance is what bounds a subtree, not what is left overall.
      // Without it one deep branch drains the budget and every element after it
      // — the composer, the shelf, the whole bottom of the document — is elided
      // as though it were not there.
      const spent = opened - left;
      if (left <= 0 || spent >= cap) {
        elided += 1;
        continue;
      }
      // A share of what remains rather than all of it, so the first child
      // cannot eat the budget the last one needed. What a child does not spend
      // flows on to its siblings.
      const remaining = Math.min(left, cap - spent);
      const share = Math.max(160, Math.floor(remaining / Math.max(1, total - seen + 1)));
      blocks.push(walk(child, depth + 1, Math.min(remaining, share)));
    }

    // Head-first walking runs out of budget among the last children; tail-first
    // among the first. Either way the marker lands where the gap actually is.
    const where = bias === 'tail' ? 'earlier' : 'further';
    if (elided) blocks.push([line(depth + 1, `<!-- … ${elided} ${where} element(s) elided … -->`)]);
    if (bias === 'tail') blocks.reverse();

    return [open, ...blocks.flat(), ...close];
  };

  return walk(node, 0, budget).join('\n');
}

export function knownIds(source) {
  return peekDocument(source).ids();
}

// Which of these ids sit inside which others. Sending a container's bytes and
// then its child's again is not context, it is the same context twice, and the
// budget it costs is taken from something the model has not been shown at all.
export function containment(source, ids) {
  const ix = peekDocument(source).index();
  const spans = new Map();
  for (const id of ids) {
    const node = ix.resolve(id);
    if (node?.loc) {
      ix.bring(node);
      spans.set(id, [node.s, node.e]);
    }
  }
  const inside = new Map();
  for (const [id, [start, end]] of spans) {
    const holders = [];
    for (const [other, [s, e]] of spans) {
      if (other !== id && s <= start && e >= end) holders.push(other);
    }
    inside.set(id, holders);
  }
  return inside;
}

// A restyling request is unanswerable without the vocabulary it is meant to be
// written in, so an addressable stylesheet travels with every intent.
export function styleIds(source) {
  const ix = peekDocument(source).index();
  const ids = [];
  for (const id of ix.orderedIds()) {
    if (ix.resolve(id).tag === 'style') ids.push(id);
  }
  return ids;
}

// One op. The same as a batch of one, which is how it gets the warm index.
export function applyOp(source, op) {
  return applyOps(source, [op]);
}

// A batch, in one pass: the document is parsed at most once (not at all when
// these bytes are still warm from the last call), each op splices the source and
// updates the index, and only markup an op brings in is parsed. The result is
// byte-identical to applying the ops one at a time with a fresh parse between
// each, which is what this did until documents stopped being small.
export function applyOps(source, ops) {
  if (!Array.isArray(ops) || !ops.length || typeof source !== 'string') {
    return ops.reduce(reparseApplyOp, source);
  }
  const doc = takeDocument(source);
  const next = doc.apply(ops);
  keepDocument(doc);
  return next;
}
