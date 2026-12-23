// A frozen copy of server/patcher.js as of 0.2.4: one full parse per op. The
// engine tests replay random batches through this and through the engine and
// require byte-identical results. Do not edit it to match new behaviour.

// Source-mapped patcher.
//
// The whole point of this file: never re-serialize the document. `outerHTML` is
// a fresh rendering of the parse tree, not a printer for the source, so writing
// it back reformats the file and leaves you with no unit of change. Instead we
// parse with source locations, resolve each op to a byte range, and splice.
// Untouched regions stay byte-identical.

import { parse } from 'parse5';

const TRANSIENT = 'data-marble-transient';
const ID = 'data-marble-id';

// Raw text in HTML5: character references are never decoded inside these, so
// the escaping `setText` performs would leave a literal `&lt;` in a stylesheet
// or a program. `<textarea>` and `<title>` are *escapable* raw text and do
// decode entities, so they are not listed. Writes here must use `setInner`.
const RAW_TEXT = new Set(['style', 'script']);

export function parseSource(source) {
  return parse(source, { sourceCodeLocationInfo: true });
}

const isElement = (node) => !node.nodeName.startsWith('#');

// Elements only, minus transient subtrees. The client computes paths the same
// way, so the two agree on what the Nth child is.
function elementChildren(node) {
  return (node.childNodes || []).filter(
    (c) => isElement(c) && !hasAttr(c, TRANSIENT),
  );
}

function hasAttr(node, name) {
  return (node.attrs || []).some((a) => a.name === name);
}

function getAttr(node, name) {
  const attr = (node.attrs || []).find((a) => a.name === name);
  return attr ? attr.value : null;
}

function documentElement(tree) {
  return (tree.childNodes || []).find((n) => n.nodeName === 'html');
}

export function resolvePath(tree, path) {
  let node = documentElement(tree);
  for (const index of path) {
    if (!node) return null;
    node = elementChildren(node)[index];
  }
  return node || null;
}

export function indexIds(tree) {
  const byId = new Map();
  (function walk(node) {
    if (isElement(node)) {
      const id = getAttr(node, ID);
      if (id) byId.set(id, node);
    }
    for (const child of node.childNodes || []) walk(child);
  })(tree);
  return byId;
}

function mustFind(tree, id) {
  const node = indexIds(tree).get(id);
  if (!node) throw new Error(`no node with ${ID}="${id}"`);
  return node;
}

// The exact bytes of one element, which is what a model has to see before it
// can be asked to change it. The same source locations that drive splicing.
export function sliceOf(source, id) {
  const node = mustFind(parseSource(source), id);
  const loc = node.sourceCodeLocation;
  return {
    id,
    tag: node.tagName,
    html: source.slice(loc.startOffset, loc.endOffset),
  };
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

export function outlineOf(source, id, { budget = 6_000, whole, stub, bias = 'head' } = {}) {
  const node = mustFind(parseSource(source), id);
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
  return new Set(indexIds(parseSource(source)).keys());
}

// Which of these ids sit inside which others. Sending a container's bytes and
// then its child's again is not context, it is the same context twice, and the
// budget it costs is taken from something the model has not been shown at all.
export function containment(source, ids) {
  const byId = indexIds(parseSource(source));
  const spans = new Map();
  for (const id of ids) {
    const loc = byId.get(id)?.sourceCodeLocation;
    if (loc) spans.set(id, [loc.startOffset, loc.endOffset]);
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
  const ids = [];
  for (const [id, node] of indexIds(parseSource(source))) {
    if (node.tagName === 'style') ids.push(id);
  }
  return ids;
}

const splice = (src, start, end, text) =>
  src.slice(0, start) + text + src.slice(end);

const escapeText = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const escapeAttr = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

// Indentation of the line containing `offset`.
function indentAt(src, offset) {
  const lineStart = src.lastIndexOf('\n', offset - 1) + 1;
  return /^[ \t]*/.exec(src.slice(lineStart, offset))[0];
}

// Absorb the whitespace and newline preceding a node so removing it doesn't
// leave a blank line behind.
function expandRemoval(src, start, end) {
  let s = start;
  while (s > 0 && (src[s - 1] === ' ' || src[s - 1] === '\t')) s--;
  if (s > 0 && src[s - 1] === '\n') s--;
  return [s, end];
}

// The region between the start and end tags.
function innerRange(node) {
  const loc = node.sourceCodeLocation;
  if (!loc?.startTag || !loc?.endTag) return null;
  return [loc.startTag.endOffset, loc.endTag.startOffset];
}

// Just past the tag name, where a new attribute can go.
function attrInsertPos(node) {
  return node.sourceCodeLocation.startTag.startOffset + 1 + node.tagName.length;
}

function insertInto(source, html, parentId, beforeId) {
  const tree = parseSource(source);

  if (beforeId) {
    const target = mustFind(tree, beforeId);
    const at = target.sourceCodeLocation.startOffset;
    return splice(source, at, at, `${html}\n${indentAt(source, at)}`);
  }

  const parent = mustFind(tree, parentId);
  const endTag = parent.sourceCodeLocation?.endTag;
  if (!endTag) throw new Error(`parent "${parentId}" has no end tag`);

  // Insert just before the closing tag. Only consume whitespace that actually
  // sits immediately before that tag — never the line's leading indent when the
  // end tag is glued to the start tag (`<div …></div>`), which would chew into
  // the opening tag and corrupt attributes.
  const at = endTag.startOffset;
  let wsFrom = at;
  while (wsFrom > 0 && (source[wsFrom - 1] === ' ' || source[wsFrom - 1] === '\t')) wsFrom--;
  const pad = indentAt(source, parent.sourceCodeLocation.startOffset);

  if (wsFrom > 0 && source[wsFrom - 1] === '\n') {
    const closeIndent = source.slice(wsFrom, at);
    return splice(source, wsFrom, at, `${closeIndent}  ${html}\n${closeIndent}`);
  }

  return splice(source, at, at, `\n${pad}  ${html}\n${pad}`);
}

export function applyOp(source, op) {
  const tree = parseSource(source);

  switch (op.type) {
    // Paths are only used here, at id-assignment time, when the client and the
    // file are known to agree. Everything afterwards is addressed by id.
    case 'assignId': {
      const node = resolvePath(tree, op.path);
      // The page and the file disagreed about structure, which almost always
      // means the page generated an element without marking it transient.
      if (!node) {
        throw new Error(
          `assignId: no node at path ${op.path.join('.')} — the page has an ` +
            `element the file does not; mark generated nodes ${TRANSIENT}`,
        );
      }
      if (getAttr(node, ID)) return source;
      const at = attrInsertPos(node);
      return splice(source, at, at, ` ${ID}="${escapeAttr(op.id)}"`);
    }

    case 'setText': {
      const node = mustFind(tree, op.id);
      if (RAW_TEXT.has(node.tagName)) {
        throw new Error(`setText would corrupt <${node.tagName}> — use setInner`);
      }
      const range = innerRange(node);
      if (!range) throw new Error(`setText: "${op.id}" has no inner range`);
      return splice(source, range[0], range[1], escapeText(op.text));
    }

    case 'setInner': {
      const range = innerRange(mustFind(tree, op.id));
      if (!range) throw new Error(`setInner: "${op.id}" has no inner range`);
      return splice(source, range[0], range[1], op.html);
    }

    case 'setAttr': {
      const node = mustFind(tree, op.id);
      const loc = node.sourceCodeLocation;
      const existing = loc.attrs?.[op.name.toLowerCase()];
      if (op.value === null) {
        if (!existing) return source;
        const [s, e] = [existing.startOffset, existing.endOffset];
        const from = source[s - 1] === ' ' ? s - 1 : s;
        return splice(source, from, e, '');
      }
      const text = `${op.name}="${escapeAttr(op.value)}"`;
      if (existing) return splice(source, existing.startOffset, existing.endOffset, text);
      const at = attrInsertPos(node);
      return splice(source, at, at, ` ${text}`);
    }

    case 'remove': {
      const loc = mustFind(tree, op.id).sourceCodeLocation;
      const [s, e] = expandRemoval(source, loc.startOffset, loc.endOffset);
      return splice(source, s, e, '');
    }

    // A move is a removal plus an insertion of the *original source slice*, so
    // the moved element's own formatting survives the trip.
    case 'move': {
      const loc = mustFind(tree, op.id).sourceCodeLocation;
      const slice = source.slice(loc.startOffset, loc.endOffset);
      const [s, e] = expandRemoval(source, loc.startOffset, loc.endOffset);
      return insertInto(splice(source, s, e, ''), slice, op.parentId, op.beforeId);
    }

    case 'insert':
      return insertInto(source, op.html, op.parentId, op.beforeId);

    default:
      throw new Error(`unknown op type "${op.type}"`);
  }
}

// Re-parsing per op keeps offsets honest without an offset-shifting index.
// Documents are small; revisit if that stops being true.
export function applyOps(source, ops) {
  return ops.reduce(applyOp, source);
}
