// The patcher's index, kept between ops instead of rebuilt for each one.
//
// The patcher used to parse the whole file for every op: find the node, splice
// its byte range, throw the tree away, parse again for the next op. That keeps
// offsets honest for free, and it costs a full parse per op — a second for an
// 11 MB document, fourteen seconds for a ten-op batch, and the same again in
// the guard before and after. The work an op does is proportional to the bytes
// it changes; this file makes the cost proportional to that too.
//
// One parse builds an index of every element: its byte ranges (start tag, end
// tag, each attribute), its id, its parent and children. An op resolves against
// the index, splices the source, and then updates the index in place: offsets
// after the splice move by its length (lazily, through an edit log), removed
// subtrees leave, and only the markup an op brings in is parsed — in the context
// it lands in, so it comes out as the whole file's parse would see it.
//
// That last clause is the whole difficulty. HTML parsing is context sensitive: a
// `<tr>` means something different inside a table than inside a div, an
// unclosed `<p>` swallows what follows it, `</div>` can close an element the
// fragment never opened. So a fragment is parsed behind the start tags of the
// elements it lands inside (their real bytes), followed by the element it lands
// before (or its parent's end tag), and its result is only trusted when it is
// self-contained: every element closed by its own end tag, nothing placed
// outside the parent, the parent still open where the fragment ends, no parse
// error. A document whose own parse is not like that — implied or unclosed
// elements, foster parenting, parse errors — is "unclean", and falls back to
// re-parsing per op exactly as before. Correctness never depends on the fast
// path being taken; when in doubt, the index is dropped and rebuilt from a parse.
//
// The output is byte-identical to applying the ops one at a time with a re-parse
// between each, which test/engine.test.js checks against a frozen copy of that
// implementation over thousands of random batches.

import { parse } from 'parse5';

export const ID = 'data-marble-id';
export const TRANSIENT = 'data-marble-transient';
const HTML_NS = 'http://www.w3.org/1999/xhtml';

// Elements the parser appends without pushing, which therefore never have an
// end tag and are complete on their own.
const VOID = new Set([
  'area', 'base', 'basefont', 'bgsound', 'br', 'col', 'embed', 'frame', 'hr', 'img',
  'input', 'keygen', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

// The patcher's own rule: setText escapes, which would corrupt these.
const RAW_TEXT = new Set(['style', 'script']);

// HTML elements whose content the tokenizer reads as text until its own end
// tag: markup inside them is characters, so it cannot change the tree.
const TEXT_CONTENT = new Set([
  'style', 'script', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'textarea', 'title',
]);

// Elements where plain text is not just text: it closes <head>, it is fostered
// out of a table, it ends a <colgroup>. Text there goes through a context parse.
const TEXT_UNSAFE = new Set(['html', 'head', 'table', 'tbody', 'thead', 'tfoot', 'tr', 'colgroup', 'frameset']);

// The document's own elements. Removing or moving one makes the parser imply a
// replacement, which is not an edit the index models, so those ops re-parse.
const STRUCTURAL = new Set(['html', 'head', 'body']);

// Markup that merges into existing elements rather than creating new ones
// (`<body x>` inside a body adds x to the body), or replaces the body outright.
const MERGING_TAGS = /<(?:html|head|body|frameset)[\s/>]/i;

const ATTR_NAME = /^[a-zA-Z][\w:-]*$/;

// Edit-log entries kept before every node's offsets are brought up to date in
// one pass and the log is cleared.
const COMPACT_AT = 256;

// How often each path ran, for tests and benchmarks to confirm which one did.
export const engineStats = { parses: 0, fragments: 0, refusedFragments: 0, reparsedOps: 0 };

// ------------------------------------------------------------ shared helpers

export const splice = (src, start, end, text) => src.slice(0, start) + text + src.slice(end);

export const escapeText = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

// Indentation of the line containing `offset`.
export function indentAt(src, offset) {
  const lineStart = src.lastIndexOf('\n', offset - 1) + 1;
  return /^[ \t]*/.exec(src.slice(lineStart, offset))[0];
}

// Absorb the whitespace and newline preceding a node so removing it doesn't
// leave a blank line behind.
export function expandRemoval(src, start, end) {
  let s = start;
  while (s > 0 && (src.charAt(s - 1) === ' ' || src.charAt(s - 1) === '\t')) s--;
  if (s > 0 && src.charAt(s - 1) === '\n') s--;
  return [s, end];
}

export function parseSource(source) {
  return parse(source, { sourceCodeLocationInfo: true });
}

// The same parse, counting the errors parse5 reports. A clean index needs none.
export function parseTracked(source) {
  engineStats.parses += 1;
  let errors = 0;
  const tree = parse(source, {
    sourceCodeLocationInfo: true,
    onParseError: () => {
      errors += 1;
    },
  });
  return { tree, errors };
}

// ------------------------------------------------- the original, per-op path
//
// Kept verbatim (modulo names) as the fallback for anything the index does not
// model: unclean documents, unusual op shapes whose errors must read exactly as
// before, ops on <html>/<head>/<body>.

const isP5Element = (node) => !node.nodeName.startsWith('#');

function p5ElementChildren(node) {
  return (node.childNodes || []).filter((c) => isP5Element(c) && !p5HasAttr(c, TRANSIENT));
}

function p5HasAttr(node, name) {
  return (node.attrs || []).some((a) => a.name === name);
}

function p5GetAttr(node, name) {
  const attr = (node.attrs || []).find((a) => a.name === name);
  return attr ? attr.value : null;
}

export function resolvePath(tree, path) {
  let node = (tree.childNodes || []).find((n) => n.nodeName === 'html');
  for (const index of path) {
    if (!node) return null;
    node = p5ElementChildren(node)[index];
  }
  return node || null;
}

export function indexIds(tree) {
  const byId = new Map();
  (function walk(node) {
    if (isP5Element(node)) {
      const id = p5GetAttr(node, ID);
      if (id) byId.set(id, node);
    }
    for (const child of node.childNodes || []) walk(child);
  })(tree);
  return byId;
}

function p5MustFind(tree, id) {
  const node = indexIds(tree).get(id);
  if (!node) throw new Error(`no node with ${ID}="${id}"`);
  return node;
}

function p5InnerRange(node) {
  const loc = node.sourceCodeLocation;
  if (!loc?.startTag || !loc?.endTag) return null;
  return [loc.startTag.endOffset, loc.endTag.startOffset];
}

function p5AttrInsertPos(node) {
  return node.sourceCodeLocation.startTag.startOffset + 1 + node.tagName.length;
}

function reparseInsertInto(source, html, parentId, beforeId) {
  const tree = parseSource(source);

  if (beforeId) {
    const target = p5MustFind(tree, beforeId);
    const at = target.sourceCodeLocation.startOffset;
    return splice(source, at, at, `${html}\n${indentAt(source, at)}`);
  }

  const parent = p5MustFind(tree, parentId);
  const endTag = parent.sourceCodeLocation?.endTag;
  if (!endTag) throw new Error(`parent "${parentId}" has no end tag`);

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

export function reparseApplyOp(source, op) {
  const tree = parseSource(source);

  switch (op.type) {
    case 'assignId': {
      const node = resolvePath(tree, op.path);
      if (!node) {
        throw new Error(
          `assignId: no node at path ${op.path.join('.')} — the page has an ` +
            `element the file does not; mark generated nodes ${TRANSIENT}`,
        );
      }
      if (p5GetAttr(node, ID)) return source;
      const at = p5AttrInsertPos(node);
      return splice(source, at, at, ` ${ID}="${escapeAttr(op.id)}"`);
    }

    case 'setText': {
      const node = p5MustFind(tree, op.id);
      if (RAW_TEXT.has(node.tagName)) {
        throw new Error(`setText would corrupt <${node.tagName}> — use setInner`);
      }
      const range = p5InnerRange(node);
      if (!range) throw new Error(`setText: "${op.id}" has no inner range`);
      return splice(source, range[0], range[1], escapeText(op.text));
    }

    case 'setInner': {
      const range = p5InnerRange(p5MustFind(tree, op.id));
      if (!range) throw new Error(`setInner: "${op.id}" has no inner range`);
      return splice(source, range[0], range[1], op.html);
    }

    case 'setAttr': {
      const node = p5MustFind(tree, op.id);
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
      const at = p5AttrInsertPos(node);
      return splice(source, at, at, ` ${text}`);
    }

    case 'remove': {
      const loc = p5MustFind(tree, op.id).sourceCodeLocation;
      const [s, e] = expandRemoval(source, loc.startOffset, loc.endOffset);
      return splice(source, s, e, '');
    }

    case 'move': {
      const loc = p5MustFind(tree, op.id).sourceCodeLocation;
      const slice = source.slice(loc.startOffset, loc.endOffset);
      const [s, e] = expandRemoval(source, loc.startOffset, loc.endOffset);
      return reparseInsertInto(splice(source, s, e, ''), slice, op.parentId, op.beforeId);
    }

    case 'insert':
      return reparseInsertInto(source, op.html, op.parentId, op.beforeId);

    default:
      throw new Error(`unknown op type "${op.type}"`);
  }
}

// ------------------------------------------------------ the text in a batch
//
// A batch splices the source once per op. As one string, every splice after the
// first copies the whole document (slicing a concatenation flattens it), which
// at 11 MB is a few milliseconds and 11–22 MB of garbage per op. So within a
// batch the text is a list of pieces, slices of the original and of what ops
// inserted; a splice touches only the pieces at its two ends, reads look up the
// piece an offset falls in, and the batch's result is joined once at the end.

class Pieces {
  constructor(text) {
    this.p = [text];
    this.at = [0];
    this.length = text.length;
  }

  // The piece holding offset i (0 <= i < length).
  find(i) {
    const at = this.at;
    let lo = 0;
    let hi = at.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (at[mid] <= i) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  charAt(i) {
    if (i < 0 || i >= this.length) return '';
    const k = this.find(i);
    return this.p[k].charAt(i - this.at[k]);
  }

  slice(start, end = this.length) {
    start = Math.max(0, Math.min(start, this.length));
    end = Math.max(start, Math.min(end, this.length));
    if (start === end) return '';
    let k = this.find(start);
    if (end <= this.at[k] + this.p[k].length) return this.p[k].slice(start - this.at[k], end - this.at[k]);
    const parts = [];
    for (let pos = start; pos < end; k++) {
      const from = pos - this.at[k];
      const to = Math.min(this.p[k].length, end - this.at[k]);
      parts.push(this.p[k].slice(from, to));
      pos = this.at[k] + to;
    }
    return parts.join('');
  }

  // As String.prototype.lastIndexOf for one character.
  lastIndexOf(ch, from) {
    if (!this.length) return -1;
    let pos = Math.min(Math.max(from, 0), this.length - 1);
    for (let k = this.find(pos); k >= 0; k--) {
      const found = this.p[k].lastIndexOf(ch, pos - this.at[k]);
      if (found >= 0) return this.at[k] + found;
      pos = this.at[k] - 1;
      if (pos < 0) break;
    }
    return -1;
  }

  // Index of the piece boundary at offset x, splitting a piece if needed.
  split(x) {
    if (x >= this.length) return this.p.length;
    const k = this.find(x);
    const off = x - this.at[k];
    if (off === 0) return k;
    const piece = this.p[k];
    this.p.splice(k, 1, piece.slice(0, off), piece.slice(off));
    this.at.splice(k + 1, 0, x);
    return k + 1;
  }

  splice(start, end, text) {
    const a = this.split(start);
    const b = this.split(end);
    const replace = text ? [text] : [];
    this.p.splice(a, b - a, ...replace);
    this.at.splice(a, b - a, ...replace.map(() => start));
    this.length += text.length - (end - start);
    for (let k = a + replace.length; k < this.at.length; k++) this.at[k] = k ? this.at[k - 1] + this.p[k - 1].length : 0;
    if (this.p.length > 512) this.toString();
  }

  toString() {
    if (this.p.length === 1) return this.p[0];
    const joined = this.p.join('');
    this.p = [joined];
    this.at = [0];
    return joined;
  }
}

// ----------------------------------------------------------------- the index

class El {
  constructor(tag, html) {
    this.tag = tag; // parse5's tagName (adjusted case for SVG)
    this.html = html; // in the HTML namespace
    this.id = null;
    this.ei = false; // has an id attribute that is empty, which is no id
    this.tr = false; // carries data-marble-transient
    this.p = null; // parent El, null for <html>
    this.c = []; // element children in tree order (template content excluded)
    this.loc = false; // has source bytes (implied elements do not)
    this.v = 0; // epoch the offsets below are valid at
    this.s = -1; // element start
    this.e = -1; // element end
    this.ts = -1; // start tag
    this.te = -1;
    this.es = -1; // end tag, -1 when there is none
    this.ee = -1;
    this.a = null; // attribute ranges: [lowercased name, start, end, ...]
    this.seq = 0; // pre-order position at build time (unclean indexes only)
    // Only while the lean parser is building the tree (see leanAdapter).
    this.ns = null;
    this.attrs = null;
    this.childNodes = null;
    this.parentNode = null;
    this.content = null;
  }
}

const selfClosed = (text, startTagEnd) => text.charCodeAt(startTagEnd - 2) === 47; // '/'

// parse5 element → El subtree. `off` maps the parse's offsets to the document's;
// `text` is the string the parse's offsets refer to. Anything the index cannot
// model sets ctx.bad, which makes a document unclean or a fragment untrusted.
function convert(p5, parent, off, text, ctx) {
  const el = new El(p5.tagName, p5.namespaceURI === HTML_NS);
  el.p = parent;
  el.v = ctx.epoch;
  el.seq = ctx.seq++;
  for (const attr of p5.attrs) {
    if (attr.name === ID) {
      if (attr.value) el.id = attr.value;
      else el.ei = true;
    } else if (attr.name === TRANSIENT) el.tr = true;
  }

  const loc = p5.sourceCodeLocation;
  if (loc && loc.startTag) {
    el.loc = true;
    el.s = loc.startOffset + off;
    el.e = loc.endOffset + off;
    el.ts = loc.startTag.startOffset + off;
    el.te = loc.startTag.endOffset + off;
    if (loc.endTag) {
      el.es = loc.endTag.startOffset + off;
      el.ee = loc.endTag.endOffset + off;
    } else if (
      !(el.html ? VOID.has(el.tag) : selfClosed(text, loc.startTag.endOffset)) &&
      !(el.html && (el.tag === 'html' || el.tag === 'body') && ctx.document)
    ) {
      // Closed by something other than its own end tag: what follows it in the
      // source decides where it ends, so nothing can be spliced near it safely.
      ctx.bad = true;
    }
    if (loc.attrs) {
      const a = [];
      for (const name in loc.attrs) a.push(name, loc.attrs[name].startOffset + off, loc.attrs[name].endOffset + off);
      el.a = a;
    }
  } else if (!(el.html && (el.tag === 'tbody' || (el.tag === 'html' && ctx.document)))) {
    // An implied element other than <html> or a table's <tbody>: the parser made
    // it up from context, and a splice near it could make it up differently.
    ctx.bad = true;
  }

  let prevEnd = el.loc ? el.te : -1;
  const limit = el.loc && el.es >= 0 ? el.es : Infinity;
  for (const child of p5.childNodes) {
    if (!isP5Element(child)) continue;
    const kid = convert(child, el, off, text, ctx);
    if (kid.loc) {
      // Out of source order or outside the parent's bytes: foster parenting, or
      // content after </body> moved inside it.
      if (kid.s < prevEnd || kid.e > limit) ctx.bad = true;
      prevEnd = kid.e;
    }
    el.c.push(kid);
  }
  return el;
}

// ------------------------------------------------------- the lean parse
//
// parse5 builds whatever tree its adapter tells it to. Its default tree keeps
// every text node, every attribute and a location object per node, which for an
// 11 MB document is ~200 MB retained and ~700 MB at peak, all of it thrown away
// once the index is read off it. This adapter builds the index's own elements
// directly and keeps text and comments as bare placeholders (the parser still
// needs them as siblings, to place things relative to). The tree comes out the
// same — the adapter answers every question the parser asks the same way the
// default one does — and `verify()` checks it against a default parse in tests.

class Holder {
  constructor(kind) {
    this.nodeName = kind;
    this.childNodes = [];
    this.mode = 'no-quirks';
  }
}

class Leaf {
  constructor(kind) {
    this.nodeName = kind;
    this.parentNode = null;
    this.s = -1;
    this.e = -1;
  }
}

const WITH_END = Object.freeze({ endTag: true });
const WITHOUT_END = Object.freeze({ endTag: undefined });

function leanAppend(parent, node) {
  parent.childNodes.push(node);
  node.parentNode = parent;
}

function leanInsertBefore(parent, node, ref) {
  parent.childNodes.splice(parent.childNodes.indexOf(ref), 0, node);
  node.parentNode = parent;
}

const leanAdapter = {
  createDocument: () => new Holder('#document'),
  createDocumentFragment: () => new Holder('#document-fragment'),
  createElement(tagName, namespaceURI, attrs) {
    const el = new El(tagName, namespaceURI === HTML_NS);
    el.ns = namespaceURI;
    el.attrs = attrs;
    el.childNodes = [];
    return el;
  },
  createCommentNode: () => new Leaf('#comment'),
  createTextNode: () => new Leaf('#text'),
  appendChild: leanAppend,
  insertBefore: leanInsertBefore,
  setTemplateContent(template, content) {
    template.content = content;
  },
  getTemplateContent: (template) => template.content,
  setDocumentType(document) {
    if (!document.childNodes.some((n) => n.nodeName === '#documentType')) leanAppend(document, new Leaf('#documentType'));
  },
  setDocumentMode(document, mode) {
    document.mode = mode;
  },
  getDocumentMode: (document) => document.mode,
  detachNode(node) {
    if (node.parentNode) {
      const kids = node.parentNode.childNodes;
      kids.splice(kids.indexOf(node), 1);
      node.parentNode = null;
    }
  },
  insertText(parent, _text) {
    const kids = parent.childNodes;
    if (kids.length && kids[kids.length - 1].nodeName === '#text') return;
    leanAppend(parent, new Leaf('#text'));
  },
  insertTextBefore(parent, _text, ref) {
    const prev = parent.childNodes[parent.childNodes.indexOf(ref) - 1];
    if (prev && prev.nodeName === '#text') return;
    leanInsertBefore(parent, new Leaf('#text'), ref);
  },
  adoptAttributes(recipient, attrs) {
    const names = new Set(recipient.attrs.map((attr) => attr.name));
    for (const attr of attrs) if (!names.has(attr.name)) recipient.attrs.push(attr);
  },
  getFirstChild: (node) => node.childNodes[0],
  getChildNodes: (node) => node.childNodes,
  getParentNode: (node) => node.parentNode,
  getAttrList: (el) => el.attrs,
  getTagName: (el) => el.tag,
  getNamespaceURI: (el) => el.ns,
  getTextNodeContent: () => '',
  getCommentNodeContent: () => '',
  getDocumentTypeNodeName: () => '',
  getDocumentTypeNodePublicId: () => '',
  getDocumentTypeNodeSystemId: () => '',
  isTextNode: (node) => node.nodeName === '#text',
  isCommentNode: (node) => node.nodeName === '#comment',
  isDocumentTypeNode: (node) => node.nodeName === '#documentType',
  isElementNode: (node) => node instanceof El,
  setNodeSourceCodeLocation(node, loc) {
    if (!loc) return;
    if (node instanceof El) {
      node.loc = Boolean(loc.startTag);
      node.s = loc.startOffset;
      node.e = loc.endOffset;
      if (loc.startTag) {
        node.ts = loc.startTag.startOffset;
        node.te = loc.startTag.endOffset;
      }
      if (loc.endTag) {
        node.es = loc.endTag.startOffset;
        node.ee = loc.endTag.endOffset;
      }
      if (loc.attrs) {
        const a = [];
        for (const name in loc.attrs) a.push(name, loc.attrs[name].startOffset, loc.attrs[name].endOffset);
        node.a = a;
      }
    } else if (node.nodeName === '#documentType') {
      node.s = loc.startOffset;
      node.e = loc.endOffset;
    }
  },
  getNodeSourceCodeLocation(node) {
    if (!(node instanceof El) || !node.loc) return null;
    return node.es >= 0 ? WITH_END : WITHOUT_END;
  },
  updateNodeSourceCodeLocation(node, end) {
    if (!(node instanceof El)) return;
    if (end.endTag) {
      node.es = end.endTag.startOffset;
      node.ee = end.endTag.endOffset;
    }
    if (end.endOffset !== undefined) node.e = end.endOffset;
  },
};

// The index's elements for a whole document, straight from the parser.
function parseLean(source) {
  engineStats.parses += 1;
  let errors = 0;
  const document = parse(source, {
    sourceCodeLocationInfo: true,
    treeAdapter: leanAdapter,
    onParseError: () => {
      errors += 1;
    },
  });
  let doctype = '';
  let root = null;
  for (const node of document.childNodes) {
    if (node.nodeName === '#documentType' && node.s >= 0) doctype = source.slice(node.s, node.e);
    else if (node instanceof El && node.tag === 'html') root = node;
  }
  const ctx = { seq: 0, bad: errors > 0 };
  if (root) finishLean(root, null, source, ctx);
  return { root, doctype, bad: ctx.bad };
}

// From the parser's working tree to the index's: element children only, ids and
// flags read from the attributes, the same cleanliness checks `convert` makes.
function finishLean(root, parentEl, source, ctx) {
  const stack = [[root, parentEl]];
  while (stack.length) {
    const [el, parent] = stack.pop();
    el.p = parent;
    el.seq = ctx.seq++;
    for (const attr of el.attrs) {
      if (attr.name === ID) {
        if (attr.value) el.id = attr.value;
        else el.ei = true;
      } else if (attr.name === TRANSIENT) el.tr = true;
    }
    if (el.loc) {
      if (
        el.es < 0 &&
        !(el.html ? VOID.has(el.tag) : selfClosed(source, el.te)) &&
        !(el.html && (el.tag === 'html' || el.tag === 'body'))
      ) ctx.bad = true;
    } else if (!(el.html && (el.tag === 'tbody' || el.tag === 'html'))) {
      ctx.bad = true;
    }
    const kids = [];
    let prevEnd = el.loc ? el.te : -1;
    const limit = el.loc && el.es >= 0 ? el.es : Infinity;
    for (const child of el.childNodes) {
      if (!(child instanceof El)) continue;
      kids.push(child);
      if (child.loc) {
        if (child.s < prevEnd || child.e > limit) ctx.bad = true;
        prevEnd = child.e;
      }
    }
    el.c = kids;
    el.ns = null;
    el.attrs = null;
    el.childNodes = null;
    el.parentNode = null;
    el.content = null;
    for (let i = kids.length - 1; i >= 0; i--) stack.push([kids[i], el]);
  }
}

class Index {
  // From the lean parse (the usual way), or from a parse5 tree a caller already has.
  static parse(source) {
    const { root, doctype, bad } = parseLean(source);
    return new Index(root, doctype, bad);
  }

  static fromTree(source, tree, errors) {
    const ctx = { epoch: 0, seq: 0, bad: errors > 0, document: true };
    let doctype = '';
    let root = null;
    for (const node of tree.childNodes) {
      if (node.nodeName === '#documentType' && node.sourceCodeLocation) {
        doctype = source.slice(node.sourceCodeLocation.startOffset, node.sourceCodeLocation.endOffset);
      } else if (node.nodeName === 'html') {
        root = convert(node, null, 0, source, ctx);
      }
    }
    return new Index(root, doctype, ctx.bad);
  }

  constructor(root, doctype, bad) {
    this.byId = new Map(); // id → El[] (more than one is a duplicate)
    this.dups = new Set();
    this.log = []; // [start, end, delta, ...] per edit since `base`
    this.base = 0;
    this.epoch = 0;
    this.doctype = doctype;
    this.root = root;
    this.journal = null; // id → present before the batch, while a batch runs
    if (!root) bad = true;
    else {
      const head = root.c.find((c) => c.tag === 'head' && c.html);
      const body = root.c.find((c) => c.tag === 'body' && c.html);
      // An implied <head> closes wherever body content starts, so a splice there
      // could land inside it. Asking for both tags keeps that question away.
      if (!head?.loc || head.es < 0 || !body?.loc) bad = true;
      this.register(root);
    }
    this.clean = !bad;
  }

  // ------------------------------------------------------------- ids

  register(el) {
    const stack = [el];
    while (stack.length) {
      const n = stack.pop();
      if (n.id !== null) this.addId(n);
      for (let i = n.c.length - 1; i >= 0; i--) stack.push(n.c[i]);
    }
  }

  unregister(el) {
    const stack = [el];
    while (stack.length) {
      const n = stack.pop();
      if (n.id !== null) this.dropId(n);
      for (const kid of n.c) stack.push(kid);
    }
  }

  addId(n) {
    const arr = this.byId.get(n.id);
    if (this.journal && !this.journal.has(n.id)) this.journal.set(n.id, Boolean(arr));
    if (!arr) this.byId.set(n.id, [n]);
    else {
      arr.push(n);
      this.dups.add(n.id);
    }
  }

  dropId(n) {
    const arr = this.byId.get(n.id);
    if (!arr) return;
    if (this.journal && !this.journal.has(n.id)) this.journal.set(n.id, true);
    const at = arr.indexOf(n);
    if (at >= 0) arr.splice(at, 1);
    if (!arr.length) this.byId.delete(n.id);
    else if (arr.length === 1) this.dups.delete(n.id);
  }

  // The element an id resolves to: the last one in document order, which is
  // what a Map filled by a pre-order walk ends up holding.
  resolve(id) {
    const arr = this.byId.get(id);
    if (!arr) return null;
    if (arr.length === 1) return arr[0];
    let best = null;
    for (const n of arr) {
      if (this.clean) {
        this.bring(n);
        if (!best || n.s > best.s) best = n;
      } else if (!best || n.seq > best.seq) best = n;
    }
    return best;
  }

  mustFind(id) {
    const node = this.resolve(id);
    if (!node) throw new Error(`no node with ${ID}="${id}"`);
    return this.bring(node);
  }

  // Ids in document order of first appearance, as `indexIds(...).keys()` lists them.
  orderedIds() {
    const out = new Set();
    const stack = [this.root];
    while (stack.length) {
      const n = stack.pop();
      if (n.id !== null) out.add(n.id);
      for (let i = n.c.length - 1; i >= 0; i--) stack.push(n.c[i]);
    }
    return out;
  }

  idsUnder(el) {
    const ids = new Set();
    const stack = [...el.c].reverse();
    while (stack.length) {
      const n = stack.pop();
      if (n.id !== null) ids.add(n.id);
      for (let i = n.c.length - 1; i >= 0; i--) stack.push(n.c[i]);
    }
    return ids;
  }

  // ---------------------------------------------------------- offsets

  edit(start, end, delta) {
    this.log.push(start, end, delta);
    this.epoch += 1;
  }

  // Offsets that start something move when they sit at or after the end of the
  // replaced range; offsets that end something move only when they are past its
  // start too, so an insertion exactly where an element ends leaves it alone.
  bring(el) {
    if (el.v === this.epoch) return el;
    const log = this.log;
    for (let k = (el.v - this.base) * 3; k < log.length; k += 3) {
      const s = log[k];
      const e = log[k + 1];
      const d = log[k + 2];
      if (el.e <= s) continue;
      if (el.s >= e && el.e > s) {
        el.s += d;
        el.e += d;
        el.ts += d;
        el.te += d;
        if (el.es >= 0) {
          el.es += d;
          el.ee += d;
        }
        if (el.a) for (let i = 1; i < el.a.length; i += 3) {
          el.a[i] += d;
          el.a[i + 1] += d;
        }
        continue;
      }
      if (el.s >= e) el.s += d;
      if (el.e > s && el.e >= e) el.e += d;
      if (el.ts >= e) el.ts += d;
      if (el.te > s && el.te >= e) el.te += d;
      if (el.es >= 0) {
        if (el.es >= e) el.es += d;
        if (el.ee > s && el.ee >= e) el.ee += d;
      }
      if (el.a) for (let i = 1; i < el.a.length; i += 3) {
        if (el.a[i] >= e) el.a[i] += d;
        if (el.a[i + 1] > s && el.a[i + 1] >= e) el.a[i + 1] += d;
      }
    }
    el.v = this.epoch;
    return el;
  }

  compact() {
    if (this.log.length < COMPACT_AT * 3) return;
    const stack = [this.root];
    while (stack.length) {
      const n = stack.pop();
      if (n.loc) this.bring(n);
      else n.v = this.epoch;
      for (const kid of n.c) stack.push(kid);
    }
    this.base = this.epoch;
    this.log = [];
  }

  attrRange(el, lower) {
    if (!el.a) return null;
    for (let i = 0; i < el.a.length; i += 3) if (el.a[i] === lower) return i;
    return null;
  }

  // ------------------------------------------------- parsing in context

  chainOf(el) {
    const chain = [];
    for (let n = el; n; n = n.p) chain.push(n);
    return chain.reverse();
  }

  // Parses `frag` as the markup between the start tags of `chain` (root to the
  // parent it lands in) and `follower` — the element it lands before — or the
  // parent's own end tag. Returns the new children, offset to start at `at`, or
  // null when the result is not something the whole file's parse would agree with.
  parseInContext(src, chain, frag, at, follower) {
    engineStats.fragments += 1;
    const kids = this._parseInContext(src, chain, frag, at, follower);
    if (!kids) engineStats.refusedFragments += 1;
    return kids;
  }

  _parseInContext(src, chain, frag, at, follower) {
    if (MERGING_TAGS.test(frag)) return null;
    const parent = chain[chain.length - 1];
    let prefix = this.doctype;
    for (const n of chain) {
      if (!n.loc) continue;
      this.bring(n);
      prefix += src.slice(n.ts, n.te);
    }
    let tail;
    if (follower) {
      this.bring(follower);
      tail = src.slice(follower.ts, follower.te) + (follower.es >= 0 ? `</${follower.tag}>` : '');
    } else {
      if (!parent.loc || parent.es < 0) return null;
      tail = `</${parent.tag}>`;
    }
    const mini = prefix + frag + tail;
    const F0 = prefix.length;
    const F1 = F0 + frag.length;
    const F2 = F1 + tail.length;
    let erred = false;
    const tree = parse(mini, {
      sourceCodeLocationInfo: true,
      onParseError: (err) => {
        if (err.startOffset >= F0 && err.startOffset < F2) erred = true;
      },
    });
    if (erred) return null;

    // Walk the parse down the same chain of tags.
    let cur = tree;
    for (const n of chain) {
      let found = null;
      const kids = cur.childNodes;
      for (let i = kids.length - 1; i >= 0; i--) {
        const k = kids[i];
        if (!isP5Element(k)) continue;
        const kl = k.sourceCodeLocation;
        if (kl && kl.startOffset >= F0) continue;
        if (k.tagName === n.tag && (k.namespaceURI === HTML_NS) === n.html) {
          found = k;
          break;
        }
      }
      if (!found) return null;
      cur = found;
    }

    const kids = cur.childNodes.filter(isP5Element);
    if (follower) {
      const last = kids.pop();
      const ll = last?.sourceCodeLocation;
      if (!ll || ll.startOffset !== F1 || last.tagName !== follower.tag) return null;
    } else if (cur.sourceCodeLocation?.endTag?.startOffset !== F1) {
      return null;
    }

    const ctx = { epoch: this.epoch, seq: 0, bad: false, document: false };
    const off = at - F0;
    const out = [];
    let located = 0;
    let prevEnd = F0;
    for (const k of kids) {
      const kl = k.sourceCodeLocation;
      if (!kl || kl.startOffset < prevEnd || kl.endOffset > F1) return null;
      prevEnd = kl.endOffset;
      const el = convert(k, parent, off, mini, ctx);
      if (ctx.bad) return null;
      out.push(el);
    }
    for (const el of out) {
      const stack = [el];
      while (stack.length) {
        const n = stack.pop();
        if (n.loc) located += 1;
        for (const kid of n.c) stack.push(kid);
      }
    }

    // Every element that starts inside the fragment has to be one of the ones
    // just collected; anything else was put somewhere outside the parent.
    let inside = 0;
    const stack = [tree];
    while (stack.length) {
      const n = stack.pop();
      for (const c of n.childNodes ?? []) {
        if (!isP5Element(c)) continue;
        const cl = c.sourceCodeLocation;
        if (cl && cl.startOffset >= F0 && cl.startOffset < F1) inside += 1;
        stack.push(c);
      }
    }
    if (inside !== located) return null;
    return out;
  }
}

const attrKey = (a) => {
  const triples = [];
  for (let i = 0; a && i < a.length; i += 3) triples.push(`${a[i]}:${a[i + 1]}:${a[i + 2]}`);
  return triples.sort().join(' ');
};

// Text that cannot change the tree wherever it lands inside `el`.
function textIsInert(el, text) {
  if (el.html && TEXT_CONTENT.has(el.tag)) {
    if (new RegExp(`</${el.tag}`, 'i').test(text)) return false;
    if (el.tag === 'script' && text.includes('<!--')) return false;
    return true;
  }
  if (text.includes('<')) return false;
  return !(el.html && TEXT_UNSAFE.has(el.tag));
}

function isPlainString(value) {
  return typeof value === 'string';
}

// ------------------------------------------------------------------ the doc

export class MarbleDocument {
  constructor(source, parsed) {
    this._src = source;
    this._buf = null; // the text while a batch runs
    this._ix = null;
    this._unclean = false;
    if (parsed) {
      this._ix = Index.fromTree(source, parsed.tree, parsed.errors);
      this._unclean = !this._ix.clean;
    }
  }

  get source() {
    return this._src;
  }

  // The index, parsed now if it is not already warm.
  index() {
    if (!this._ix) {
      this._ix = Index.parse(this._buf ? this._buf.toString() : this._src);
      this._unclean = !this._ix.clean;
    }
    return this._ix;
  }

  get warm() {
    return Boolean(this._ix);
  }

  // The index if it is built, without building it.
  get liveIndex() {
    return this._ix;
  }

  has(id) {
    return Boolean(this.index().resolve(id));
  }

  ids() {
    return this.index().orderedIds();
  }

  slice(id) {
    const ix = this.index();
    const node = ix.mustFind(id);
    return { id, tag: node.tag, html: this._src.slice(node.s, node.e) };
  }

  // Back to these bytes, with the index rebuilt on next use.
  reset(source) {
    this._src = source;
    this._ix = null;
    this._unclean = false;
  }

  // Applies a batch and returns the new source. A batch that throws leaves the
  // document as it was (its index is rebuilt on next use).
  apply(ops) {
    if (!Array.isArray(ops)) {
      this._src = ops.reduce(reparseApplyOp, this._src);
      this._ix = null;
      return this._src;
    }
    const before = this._src;
    this._buf = new Pieces(before);
    try {
      for (let i = 0; i < ops.length; i++) {
        if (!(i in ops)) continue;
        this.applyOne(ops[i]);
        if (this._ix) this._ix.compact();
      }
      this._src = this._buf.toString();
    } catch (err) {
      this._src = before;
      this._ix = null;
      this._unclean = false; // whatever the batch learned was about another text
      throw err;
    } finally {
      this._buf = null;
    }
    return this._src;
  }

  // Same, recording which ids went missing and whether any are now doubled, for
  // the guard. Returns { source, lost, duplicates } or throws as apply does.
  applyTracked(ops) {
    const ix = this.index();
    const journal = new Map();
    ix.journal = journal;
    try {
      const source = this.apply(ops);
      // The index was dropped mid-batch (an op it does not model): the caller
      // compares the two sources the old way.
      if (this._ix !== ix) return { source, exact: false };
      const lost = [];
      for (const [id, was] of journal) if (was && !ix.byId.has(id)) lost.push(id);
      return { source, lost, duplicates: ix.dups.size > 0, exact: true };
    } finally {
      ix.journal = null;
    }
  }

  // ------------------------------------------------------------ sessions
  //
  // A batch whose next op depends on what the last one did — a rebase, which
  // decides each op against the document as the ops before it left it — runs as
  // a session: the same piece buffer and index as `apply`, with reads between
  // ops, and the text joined once at `commit`. An op that throws in `step` is
  // undone on its own (the buffer is restored and the index rebuilt on next use),
  // so the caller can drop it and go on, or `rollback` the whole session.

  get inSession() {
    return Boolean(this._buf);
  }

  begin() {
    if (this._buf) throw new Error('a batch is already open on this document');
    this._sessionBefore = this._src;
    this._buf = new Pieces(this._src);
  }

  step(op) {
    const buf = this._buf;
    const snap = [buf.p.slice(), buf.at.slice(), buf.length];
    try {
      this.applyOne(op);
      if (this._ix) this._ix.compact();
    } catch (err) {
      // applyOne may have replaced the buffer (a reparse) or spliced half an op.
      const restored = new Pieces('');
      [restored.p, restored.at, restored.length] = snap;
      this._buf = restored;
      this._ix = null;
      this._unclean = false;
      throw err;
    }
  }

  // A point in a session to come back to: the text as it is. Coming back
  // rebuilds the index on next use (a parse), so this is for rare paths.
  mark() {
    const buf = this._buf;
    return [buf.p.slice(), buf.at.slice(), buf.length];
  }

  restore(mark) {
    const restored = new Pieces('');
    [restored.p, restored.at, restored.length] = [mark[0].slice(), mark[1].slice(), mark[2]];
    this._buf = restored;
    this._ix = null;
    this._unclean = false;
  }

  commit() {
    this._src = this._buf.toString();
    this._buf = null;
    this._sessionBefore = null;
    return this._src;
  }

  rollback() {
    this._src = this._sessionBefore ?? this._src;
    this._buf = null;
    this._sessionBefore = null;
    this._ix = null;
    this._unclean = false;
  }

  // The text as it stands, inside a session or out of one.
  read(start, end) {
    return this._buf ? this._buf.slice(start, end) : this._src.slice(start, end);
  }

  get length() {
    return this._buf ? this._buf.length : this._src.length;
  }

  // Offset of the first character of the line holding `p`.
  lineStart(p) {
    const text = this._buf ?? this._src;
    return p <= 0 ? 0 : text.lastIndexOf('\n', p - 1) + 1;
  }

  // Offset of the newline ending the line holding `p` (or the end of the text).
  lineEnd(p) {
    if (!this._buf) {
      const at = this._src.indexOf('\n', p);
      return at < 0 ? this._src.length : at;
    }
    const n = this._buf.length;
    for (let from = p; from < n; from += 512) {
      const chunk = this._buf.slice(from, Math.min(n, from + 512));
      const at = chunk.indexOf('\n');
      if (at >= 0) return from + at;
    }
    return n;
  }

  // An element of the index, its offsets brought up to date; null when absent.
  node(id) {
    const ix = this.index();
    const node = ix.resolve(id);
    return node ? ix.bring(node) : null;
  }

  outerOf(id) {
    const node = this.node(id);
    return node?.loc ? this.read(node.s, node.e) : null;
  }

  _splice(start, end, text) {
    this._buf.splice(start, end, text);
    if (this._ix) this._ix.edit(start, end, text.length - (end - start));
  }

  _reparse(op) {
    engineStats.reparsedOps += 1;
    this._buf = new Pieces(reparseApplyOp(this._buf.toString(), op));
    this._ix = null;
  }

  applyOne(op) {
    if (this._unclean || !op || typeof op !== 'object') return this._reparse(op);
    const ix = this.index();
    if (!ix.clean) return this._reparse(op);

    switch (op.type) {
      case 'assignId':
        return this._assignId(ix, op);
      case 'setText':
        return this._setText(ix, op);
      case 'setInner':
        return this._setInner(ix, op);
      case 'setAttr':
        return this._setAttr(ix, op);
      case 'remove':
        return this._remove(ix, op);
      case 'move':
        return this._move(ix, op);
      case 'insert':
        return this._insert(ix, op.html, op.parentId, op.beforeId);
      default:
        throw new Error(`unknown op type "${op.type}"`);
    }
  }

  _assignId(ix, op) {
    if (!Array.isArray(op.path) || !isPlainString(op.id) || /[\r\0]/.test(op.id)) return this._reparse(op);
    let node = ix.root;
    for (const index of op.path) {
      if (!node) break;
      node = node.c.filter((c) => !c.tr)[index];
    }
    if (!node) return this._reparse(op); // throws the path message
    if (node.id !== null) return undefined;
    // An element with no id attribute but an empty one still has the attribute.
    if (!node.loc || ix.attrRange(node, ID) !== null) return this._reparse(op);
    ix.bring(node);
    const at = node.ts + 1 + node.tag.length;
    const text = ` ${ID}="${escapeAttr(op.id)}"`;
    this._splice(at, at, text);
    ix.bring(node);
    node.a = node.a ?? [];
    node.a.push(ID, at + 1, at + text.length);
    if (op.id) {
      node.id = op.id;
      ix.addId(node);
    } else node.ei = true;
    return undefined;
  }

  _setText(ix, op) {
    const node = ix.mustFind(op.id);
    if (RAW_TEXT.has(node.tag)) throw new Error(`setText would corrupt <${node.tag}> — use setInner`);
    if (!node.loc || node.es < 0) throw new Error(`setText: "${op.id}" has no inner range`);
    this._replaceInner(ix, node, escapeText(op.text));
  }

  _setInner(ix, op) {
    const node = ix.mustFind(op.id);
    if (!node.loc || node.es < 0) throw new Error(`setInner: "${op.id}" has no inner range`);
    if (!isPlainString(op.html)) return this._reparse(op);
    this._replaceInner(ix, node, op.html);
  }

  _replaceInner(ix, node, text) {
    const start = node.te;
    this._splice(start, node.es, text);
    for (const kid of node.c) ix.unregister(kid);
    node.c = [];
    if (textIsInert(node, text)) return;
    const kids = ix.parseInContext(this._buf, ix.chainOf(node), text, start, null);
    if (!kids) {
      this._ix = null;
      return;
    }
    node.c = kids;
    for (const kid of kids) ix.register(kid);
  }

  _setAttr(ix, op) {
    if (!isPlainString(op.name) || !ATTR_NAME.test(op.name)) return this._reparse(op);
    const node = ix.mustFind(op.id);
    if (!node.loc || (node.tag === 'annotation-xml' && !node.html)) return this._reparse(op);
    const lower = op.name.toLowerCase();
    const at = ix.attrRange(node, lower);
    if (op.value === null) {
      if (at === null) return undefined;
      const s = node.a[at + 1];
      const e = node.a[at + 2];
      const from = this._buf.charAt(s - 1) === ' ' ? s - 1 : s;
      this._splice(from, e, '');
      node.a.splice(at, 3);
      ix.bring(node);
      this._attrChanged(ix, node, lower, null);
      return undefined;
    }
    if (lower === ID && (!isPlainString(op.value) || /[\r\0]/.test(op.value))) return this._reparse(op);
    const text = `${op.name}="${escapeAttr(op.value)}"`;
    if (at !== null) {
      this._splice(node.a[at + 1], node.a[at + 2], text);
      ix.bring(node);
    } else {
      const pos = node.ts + 1 + node.tag.length;
      this._splice(pos, pos, ` ${text}`);
      ix.bring(node);
      node.a = node.a ?? [];
      node.a.push(lower, pos + 1, pos + 1 + text.length);
    }
    this._attrChanged(ix, node, lower, op.value);
    return undefined;
  }

  _attrChanged(ix, node, lower, value) {
    if (lower === ID) {
      if (node.id !== null) ix.dropId(node);
      node.id = value ? String(value) : null;
      node.ei = value === '';
      if (node.id !== null) ix.addId(node);
    } else if (lower === TRANSIENT) {
      node.tr = value !== null;
    }
  }

  _detach(ix, node) {
    let parent = node.p;
    parent.c.splice(parent.c.indexOf(node), 1);
    ix.unregister(node);
    // An implied element (a table's <tbody>) exists only for what the parser put
    // in it: with its last child gone, a parse has no such element either.
    while (parent && !parent.loc && !parent.c.length && parent.p) {
      const up = parent.p;
      up.c.splice(up.c.indexOf(parent), 1);
      ix.unregister(parent);
      parent = up;
    }
  }

  _remove(ix, op) {
    const node = ix.mustFind(op.id);
    if (!node.loc || !node.p || STRUCTURAL.has(node.tag)) return this._reparse(op);
    const [s, e] = expandRemoval(this._buf, node.s, node.e);
    this._splice(s, e, '');
    this._detach(ix, node);
    return undefined;
  }

  _move(ix, op) {
    const node = ix.mustFind(op.id);
    if (!node.loc || !node.p || STRUCTURAL.has(node.tag)) return this._reparse(op);
    const slice = this._buf.slice(node.s, node.e);
    const [s, e] = expandRemoval(this._buf, node.s, node.e);
    this._splice(s, e, '');
    this._detach(ix, node);
    return this._insert(ix, slice, op.parentId, op.beforeId);
  }

  // Finishing the old way: the same string-level insert, then a fresh parse.
  _reparseInsert(html, parentId, beforeId) {
    this._buf = new Pieces(reparseInsertInto(this._buf.toString(), html, parentId, beforeId));
    this._ix = null;
  }

  _insert(ix, html, parentId, beforeId) {
    if (!isPlainString(html)) return this._reparseInsert(html, parentId, beforeId);
    if (beforeId) {
      const target = ix.mustFind(beforeId);
      if (!target.loc || !target.p) return this._reparseInsert(html, parentId, beforeId);
      const at = target.s;
      const text = `${html}\n${indentAt(this._buf, at)}`;
      this._splice(at, at, text);
      const parent = target.p;
      const kids = ix.parseInContext(this._buf, ix.chainOf(parent), text, at, target);
      if (!kids) {
        this._ix = null;
        return undefined;
      }
      parent.c.splice(parent.c.indexOf(target), 0, ...kids);
      for (const kid of kids) ix.register(kid);
      return undefined;
    }

    const parent = ix.mustFind(parentId);
    if (!parent.loc || parent.es < 0) throw new Error(`parent "${parentId}" has no end tag`);

    const src = this._buf;
    const at = parent.es;
    let wsFrom = at;
    while (wsFrom > 0 && (src.charAt(wsFrom - 1) === ' ' || src.charAt(wsFrom - 1) === '\t')) wsFrom--;
    const pad = indentAt(src, parent.s);

    let start;
    let end;
    let text;
    if (wsFrom > 0 && src.charAt(wsFrom - 1) === '\n') {
      const closeIndent = src.slice(wsFrom, at);
      [start, end, text] = [wsFrom, at, `${closeIndent}  ${html}\n${closeIndent}`];
    } else {
      [start, end, text] = [at, at, `\n${pad}  ${html}\n${pad}`];
    }
    this._splice(start, end, text);
    const kids = ix.parseInContext(this._buf, ix.chainOf(parent), text, start, null);
    if (!kids) {
      this._ix = null;
      return undefined;
    }
    parent.c.push(...kids);
    for (const kid of kids) ix.register(kid);
    return undefined;
  }

  // A parse of one element's subtree, in its context, with offsets into the
  // returned `text` — what outlineOf needs, without parsing the whole file.
  subtree(id) {
    const ix = this.index();
    const node = ix.mustFind(id);
    if (!ix.clean || !node.loc || !node.p) return null;
    const chain = ix.chainOf(node.p);
    let prefix = ix.doctype;
    for (const n of chain) {
      if (!n.loc) continue;
      ix.bring(n);
      prefix += this._src.slice(n.ts, n.te);
    }
    const text = prefix + this._src.slice(node.s, node.e);
    const tree = parseSource(text);
    let cur = tree;
    for (const n of chain) {
      const found = [...cur.childNodes].reverse().find((k) => isP5Element(k) && k.tagName === n.tag && !(k.sourceCodeLocation?.startOffset >= prefix.length));
      if (!found) return null;
      cur = found;
    }
    const el = cur.childNodes.find((k) => isP5Element(k) && k.sourceCodeLocation?.startOffset === prefix.length);
    if (!el || el.tagName !== node.tag || el.sourceCodeLocation.endOffset !== text.length) return null;
    return { node: el, text };
  }

  // Test hook: the index rebuilt from a fresh parse must match the live one.
  verify() {
    if (!this._ix) return true;
    // Built the other way (parse5's own tree, then converted), so this also
    // checks the lean parse against the default one.
    const fresh = Index.fromTree(this._src, parseTracked(this._src).tree, 0);
    const live = this._ix;
    const a = [live.root];
    const b = [fresh.root];
    while (a.length) {
      const x = live.bring(a.pop());
      const y = b.pop();
      if (!y) throw new Error('verify: live index has extra elements');
      const same =
        x.tag === y.tag && x.html === y.html && x.id === y.id && x.ei === y.ei && x.tr === y.tr && x.loc === y.loc &&
        (!x.loc || (x.s === y.s && x.e === y.e && x.ts === y.ts && x.te === y.te && x.es === y.es && x.ee === y.ee)) &&
        x.c.length === y.c.length && attrKey(x.a) === attrKey(y.a);
      if (!same) {
        throw new Error(
          `verify: <${x.tag}> ${JSON.stringify({ id: x.id, s: x.s, e: x.e, ts: x.ts, te: x.te, es: x.es, kids: x.c.length, a: x.a })} vs ` +
            `<${y.tag}> ${JSON.stringify({ id: y.id, s: y.s, e: y.e, ts: y.ts, te: y.te, es: y.es, kids: y.c.length, a: y.a })}`,
        );
      }
      for (const kid of x.c) a.push(kid);
      for (const kid of y.c) b.push(kid);
    }
    if (b.length) throw new Error('verify: live index is missing elements');
    const ids = (ix) => JSON.stringify([...ix.byId].map(([id, arr]) => [id, arr.length]).sort());
    if (ids(live) !== ids(fresh)) throw new Error('verify: id maps differ');
    return true;
  }
}

// ------------------------------------------------------------ the warm cache
//
// A host that writes what applyOps returned and reads it back on the next
// request hands the same bytes in again. Keeping the index of the last few
// results means that request costs a string comparison instead of a parse.
// Bounded by count and by total characters; the oldest goes first, and the
// newest is always kept even when it alone is over the character budget.

const CACHE_ENTRIES = 4;
const CACHE_CHARS = 24_000_000;
const cache = [];

function findCached(source) {
  for (let i = cache.length - 1; i >= 0; i--) {
    const doc = cache[i];
    if (doc._src.length === source.length && doc._src === source) return i;
  }
  return -1;
}

// The document for these bytes, taken out of the cache (the caller is about to
// change it and will put it back) or freshly made.
export function takeDocument(source, parsed) {
  const at = findCached(source);
  if (at >= 0) return cache.splice(at, 1)[0];
  return new MarbleDocument(source, parsed);
}

// The document for these bytes, left in the cache, for read-only questions.
export function peekDocument(source) {
  const at = findCached(source);
  if (at >= 0) {
    const doc = cache[at];
    if (at !== cache.length - 1) {
      cache.splice(at, 1);
      cache.push(doc);
    }
    return doc;
  }
  const doc = new MarbleDocument(source);
  keepDocument(doc);
  return doc;
}

export function keepDocument(doc) {
  const at = cache.indexOf(doc);
  if (at >= 0) cache.splice(at, 1);
  cache.push(doc);
  let chars = 0;
  for (const d of cache) chars += d._src.length;
  while (cache.length > 1 && (cache.length > CACHE_ENTRIES || chars > CACHE_CHARS)) {
    chars -= cache.shift()._src.length;
  }
}

export function clearDocumentCache() {
  cache.length = 0;
}

export function openDocument(source) {
  if (typeof source !== 'string') throw new TypeError('openDocument expects the document source as a string');
  return new MarbleDocument(source);
}
