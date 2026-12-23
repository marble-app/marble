// Id-tree merge for two sources of the same Marble document.
//
// A Write, an Edit, a pretty-print — anything that lands as whole-file bytes —
// is not an op. This is the translation: compare the two files per
// `data-marble-id`, emit the ops that turn `prior` into `incoming`, then
// (separately) decide which of those ops are live and which fork a
// `<marble-alt>`. Splicing itself stays in patcher.js; this file only names
// the differences.

import { applyOps, indexIds, parseSource } from './patcher.js';
import { keepDocument, parseTracked, peekDocument, takeDocument } from './engine.js';

const ID = 'data-marble-id';
const TRANSIENT = 'data-marble-transient';

const isElement = (node) => !node.nodeName.startsWith('#');
const hasAttr = (node, name) => (node.attrs || []).some((a) => a.name === name);
const getAttr = (node, name) => (node.attrs || []).find((a) => a.name === name)?.value ?? null;

function elementChildren(node) {
  return (node.childNodes || []).filter((c) => isElement(c) && !hasAttr(c, TRANSIENT));
}

function directText(node) {
  return (node.childNodes || [])
    .filter((c) => c.nodeName === '#text')
    .map((c) => c.value ?? '')
    .join('');
}

const norm = (text) => text.replace(/\s+/g, ' ').trim();

// A stylesheet and a script hold raw text: setText would entity-escape it, and
// the patcher refuses the op rather than corrupt the file. setInner is theirs.
const RAW_TEXT = new Set(['style', 'script']);

// The document itself rather than a piece of content in it. Two writers
// overlapping here is not two readings of the same passage, and there is no
// parent to hang a <marble-alt> from — so these are always last-write-wins.
const UNFORKABLE = new Set(['html', 'head', 'body']);

function htmlOf(source, node) {
  const loc = node.sourceCodeLocation;
  if (!loc) return '';
  return source.slice(loc.startOffset, loc.endOffset);
}

function inventory(source, tree = parseSource(source)) {
  const byId = new Map();

  const walk = (node, parentId) => {
    if (!isElement(node)) {
      for (const child of node.childNodes || []) walk(child, parentId);
      return;
    }
    const id = getAttr(node, ID);
    const kids = elementChildren(node);
    if (id) {
      byId.set(id, {
        parentId,
        tag: node.tagName,
        text: directText(node),
        html: htmlOf(source, node),
        childIds: kids.map((child) => getAttr(child, ID)).filter(Boolean),
        hasElements: kids.length > 0,
        attrs: Object.fromEntries((node.attrs || []).map((a) => [a.name, a.value])),
      });
    }
    const nextParent = id ?? parentId;
    for (const child of kids) walk(child, nextParent);
  };

  walk(tree, null);
  return byId;
}

function nextExisting(childIds, from, exists) {
  for (let i = from + 1; i < childIds.length; i++) {
    if (exists.has(childIds[i])) return childIds[i];
  }
  return null;
}

/** `to` learns that its node `b` is `from`'s node `a`: the same node under a
 *  new id. Its children then diff under `a`, which `from` knows, instead of
 *  under a parent no op could address. */
function aliasId(inv, b, a) {
  const node = inv.get(b);
  if (!node) return;
  inv.delete(b);
  inv.set(a, node);
  for (const n of inv.values()) {
    if (n.parentId === b) n.parentId = a;
    n.childIds = n.childIds.map((id) => (id === b ? a : id));
  }
}

export function diffSources(prior, incoming) {
  if (prior === incoming) return [];
  return diffTrees(prior, parseSource(prior), incoming, parseSource(incoming));
}

// The same, over trees the caller has already parsed.
function diffTrees(prior, priorTree, incoming, incomingTree) {
  const from = inventory(prior, priorTree);
  const to = inventory(incoming, incomingTree);
  const ops = [];

  // The document's own nodes — html, head, body — are the same node whatever
  // id a rewrite gave them. Matched by tag, a re-identified body diffs as its
  // children; matched by id it was a `remove` of the body with no insert to
  // follow, because <html> carries no id to insert under. An open tab applied
  // that removal and wrote the document back headless.
  for (const tag of ['html', 'head', 'body']) {
    const a = [...from].find(([, node]) => node.tag === tag)?.[0];
    const b = [...to].find(([, node]) => node.tag === tag)?.[0];
    if (a && b && a !== b) aliasId(to, b, a);
  }

  for (const [id, node] of from) {
    if (to.has(id)) continue;
    let ancestor = node.parentId;
    let covered = false;
    while (ancestor) {
      if (!to.has(ancestor) && from.has(ancestor)) {
        covered = true;
        break;
      }
      ancestor = from.get(ancestor)?.parentId;
    }
    if (!covered) ops.push({ type: 'remove', id });
  }

  for (const [id, node] of to) {
    if (from.has(id)) continue;
    if (!node.parentId || !from.has(node.parentId)) continue;
    const siblings = to.get(node.parentId)?.childIds ?? [];
    const at = siblings.indexOf(id);
    ops.push({
      type: 'insert',
      html: node.html,
      parentId: node.parentId,
      beforeId: nextExisting(siblings, at, from),
    });
  }

  for (const [id, priorNode] of from) {
    const incomingNode = to.get(id);
    if (!incomingNode) continue;
    const names = new Set([...Object.keys(priorNode.attrs), ...Object.keys(incomingNode.attrs)]);
    for (const name of names) {
      if (name === ID) continue;
      const next = incomingNode.attrs[name] ?? null;
      const prev = priorNode.attrs[name] ?? null;
      if (prev !== next) ops.push({ type: 'setAttr', id, name, value: next });
    }
    if (priorNode.hasElements || incomingNode.hasElements) continue;
    if (norm(priorNode.text) !== norm(incomingNode.text)) {
      ops.push(
        RAW_TEXT.has(priorNode.tag)
          ? { type: 'setInner', id, html: incomingNode.text }
          : { type: 'setText', id, text: incomingNode.text },
      );
    }
  }

  return ops;
}

function parentMap(tree) {
  if (typeof tree === 'string') tree = parseSource(tree);
  const parents = new Map();
  const walk = (node, parentId) => {
    if (!isElement(node)) {
      for (const child of node.childNodes || []) walk(child, parentId);
      return;
    }
    if (hasAttr(node, TRANSIENT)) return;
    const id = getAttr(node, ID);
    if (id) parents.set(id, parentId);
    const next = id ?? parentId;
    for (const child of node.childNodes || []) walk(child, next);
  };
  walk(tree, null);
  return parents;
}

function tagMap(tree) {
  if (typeof tree === 'string') tree = parseSource(tree);
  const tags = new Map();
  const walk = (node) => {
    if (isElement(node)) {
      const id = getAttr(node, ID);
      if (id) tags.set(id, node.tagName);
    }
    for (const child of node.childNodes || []) walk(child);
  };
  walk(tree);
  return tags;
}

// The id itself or anything beneath it lives inside an existing fork.
function insideAlt(parents, tags, id) {
  let cur = id;
  while (cur) {
    if (tags.get(cur) === 'marble-alt') return true;
    cur = parents.get(cur);
  }
  return false;
}

function isAncestor(parents, ancestor, id) {
  let cur = parents.get(id);
  while (cur) {
    if (cur === ancestor) return true;
    cur = parents.get(cur);
  }
  return false;
}

function contains(parents, a, b) {
  return a === b || isAncestor(parents, a, b);
}

export function classifyOverlap(changedIds, touchedIds, tree) {
  if (typeof tree === 'string') tree = parseSource(tree);
  return classifyWith(changedIds, touchedIds, parentMap(tree), tagMap(tree));
}

// `parents` and `tags` are anything with a Map's `get`: id → nearest addressed
// ancestor (transient subtrees left out), id → tag name.
function classifyWith(changedIds, touchedIds, parents, tags) {
  const fork = new Set();
  for (const changed of changedIds) {
    for (const touched of touchedIds) {
      if (contains(parents, changed, touched)) fork.add(changed);
      else if (contains(parents, touched, changed)) fork.add(touched);
    }
  }
  // An attribute on <body> is the page's layout, not a passage of it, and the
  // only thing containing everything the other writer touched proves is that
  // it is the page. Dropping it here lets both edits land instead.
  for (const id of [...fork]) {
    if (UNFORKABLE.has(tags.get(id))) fork.delete(id);
  }
  // A <marble-alt> is a disagreement already on the page. Picking a side,
  // dropping a version or editing inside one is somebody settling it, not a
  // second disagreement — so nothing under a fork is ever a fork point again.
  for (const id of [...fork]) {
    if (insideAlt(parents, tags, id)) fork.delete(id);
  }
  const forkAt = [...fork].filter(
    (id) => ![...fork].some((other) => other !== id && isAncestor(parents, other, id)),
  );
  const roots = new Set(forkAt);
  const insideFork = (id) => {
    if (roots.has(id)) return true;
    let cur = parents.get(id);
    while (cur) {
      if (roots.has(cur)) return true;
      cur = parents.get(cur);
    }
    return false;
  };
  return {
    apply: [...changedIds].filter((id) => !insideFork(id)),
    forkAt,
  };
}

function defaultNewId() {
  return Math.random().toString(36).slice(2, 10);
}

function remintIds(html, newId) {
  return html.replace(/data-marble-id="[^"]*"/g, () => `data-marble-id="${newId()}"`);
}

function withStartAttrs(html, attrs) {
  return html.replace(/^<([a-zA-Z][\w:-]*)/, (match, tag) => {
    const extra = Object.entries(attrs)
      .map(([name, value]) => ` ${name}="${value}"`)
      .join('');
    return `<${tag}${extra}`;
  });
}

// The bookkeeping a version carries, dropped so that two versions saying the
// same thing compare equal however they were minted or marked.
const bare = (html) =>
  norm(html.replace(/\s*data-marble-(?:id|alt|by|active)="[^"]*"/g, ''));

// The same attributes, removed from a start tag that is about to be re-marked.
function withoutStartAttrs(html, names) {
  return html.replace(/^<[a-zA-Z][\w:-]*[^>]*>/, (tag) =>
    names.reduce((out, name) => out.replace(new RegExp(`\\s*${name}="[^"]*"`), ''), tag),
  );
}

function rootAlt(source) {
  let found = null;
  const walk = (node) => {
    if (found) return;
    if (isElement(node) && node.tagName === 'marble-alt') {
      found = node;
      return;
    }
    for (const child of node.childNodes || []) walk(child);
  };
  walk(parseSource(source));
  return found;
}

// A writer that re-saves a forked document hands the whole <marble-alt> back,
// wrapper and all. What it means by that is one of the versions inside, so
// this reads them out — through any number of wrappers a previous round of
// this mistake left nested — rather than treating the wrapper as content.
function carriedVersions(subtree) {
  const out = [];
  const visit = (html) => {
    const trimmed = html.trim();
    if (!/^<marble-alt\b/.test(trimmed)) {
      out.push(trimmed);
      return;
    }
    const node = rootAlt(trimmed);
    const kids = node ? elementChildren(node) : [];
    if (!kids.length) {
      out.push(trimmed);
      return;
    }
    for (const kid of kids) visit(htmlOf(trimmed, kid));
  };
  visit(subtree);
  return out;
}

export function forkAlt(source, id, incomingSubtree, options = {}) {
  return forkAltIn(peekDocument(source), id, incomingSubtree, options);
}

// What forking `id` needs to know about it, read from the document's index when
// the index can say exactly what the inventory would: the element's tag and its
// nearest addressed parent. A fork of a fork reads its versions, so that, an id
// on more than one element, and anything under a transient wrapper go the long
// way round through a parse.
function forkTarget(doc, id) {
  const ix = doc.index();
  if (!ix.clean || ix.dups.has(id)) return null;
  const node = ix.resolve(id);
  if (!node) throw new Error(`no node with ${ID}="${id}"`);
  for (let n = node; n; n = n.p) if (n.tr) return null;
  if (node.tag === 'marble-alt') return null;
  let parentId = null;
  for (let n = node.p; n; n = n.p) {
    if (n.id !== null || n.ei) {
      parentId = n.id ?? '';
      break;
    }
  }
  return { tag: node.tag, parentId };
}

function forkAltIn(doc, id, incomingSubtree, { you = 'you', agent = 'agent', newId = defaultNewId } = {}) {
  let nodes = null;
  let target = forkTarget(doc, id);
  if (!target) {
    nodes = inventory(doc.source);
    target = nodes.get(id);
  }
  if (!target) throw new Error(`no node with ${ID}="${id}"`);

  if (target.tag === 'marble-alt') {
    // Forking a fork. Nesting the incoming wrapper here would make the next
    // save nest again and double the subtree each round, so the wrapper is
    // read for the versions it carries and only genuinely new content lands.
    const present = target.childIds
      .map((childId) => nodes.get(childId))
      .filter(Boolean)
      .map((child) => bare(child.html));
    const fresh = carriedVersions(incomingSubtree).find(
      (html) => !present.includes(bare(html)),
    );
    // Every version it carries is already here: the writer round-tripped the
    // fork without taking a side. There is nothing to fork against.
    if (!fresh) return [];
    const clean = withoutStartAttrs(fresh, ['data-marble-alt', 'data-marble-by', 'data-marble-active']);
    return [
      {
        type: 'insert',
        parentId: id,
        beforeId: null,
        html: withStartAttrs(remintIds(clean, newId), {
          'data-marble-alt': agent,
          'data-marble-by': 'agent',
        }),
      },
    ];
  }

  // A fork wraps the element in a <marble-alt> beside it, so an element with
  // no addressed parent has nowhere for the wrapper to go. Say so here rather
  // than emit an insert with no parent and fail somewhere downstream.
  if (!target.parentId) {
    throw new Error(`<${target.tag}> ${ID}="${id}" has no addressed parent to fork under`);
  }

  const youId = newId();
  const youMark = [
    { type: 'setAttr', id, name: ID, value: youId },
    { type: 'setAttr', id: youId, name: 'data-marble-alt', value: you },
    { type: 'setAttr', id: youId, name: 'data-marble-by', value: 'person' },
  ];
  const wrap = {
    type: 'insert',
    parentId: target.parentId,
    beforeId: youId,
    html: `<marble-alt ${ID}="${id}" data-marble-active="${you}"></marble-alt>`,
  };
  const move = { type: 'move', id: youId, parentId: id, beforeId: null };
  const theirs = {
    type: 'insert',
    parentId: id,
    beforeId: null,
    html: withStartAttrs(remintIds(incomingSubtree, newId), {
      'data-marble-alt': agent,
      'data-marble-by': 'agent',
    }),
  };
  return [...youMark, wrap, move, theirs];
}

function idsInHtml(html) {
  return [...html.matchAll(/data-marble-id="([^"]+)"/g)].map((match) => match[1]);
}

export function idsOfOps(ops) {
  // A Set rather than a list spread into push: one insert can carry a document's
  // worth of ids, and `push(...ids)` passes every one as an argument — which is
  // a stack overflow long before it is a slow loop.
  const ids = new Set();
  for (const op of ops) {
    if (op.type === 'insert') for (const id of idsInHtml(op.html)) ids.add(id);
    else if (op.id) ids.add(op.id);
  }
  return [...ids];
}

function insideSet(parents, id, roots) {
  if (!id) return false;
  if (roots.has(id)) return true;
  let cur = parents.get(id);
  while (cur) {
    if (roots.has(cur)) return true;
    cur = parents.get(cur);
  }
  return false;
}

// Folds a whole-file write into the document, forking where it overlaps what
// another writer is in the middle of.
//
// When nothing overlaps, the incoming bytes are the result, exactly as written:
// the ops returned describe the change for open pages, but the file is what the
// writer wrote, including the parts no op can address — the <head>, stylesheets
// and scripts without ids, wrappers without ids, the order of siblings. (This
// used to rebuild the result from `prior` by replaying the diff, which dropped
// all of those, and re-parsed the whole file once per op doing it.)
//
// When something does fork, the result is rebuilt from `prior`: the non-
// overlapping changes are replayed onto it (one pass over one index) and each
// fork point is wrapped in a <marble-alt>. What the diff cannot express is then
// carried over from the incoming bytes: the contents of <head> (unless a fork
// sits in it) and the stylesheets and scripts without ids that sit directly in
// <body>. What is still lost on this path, because the diff has no op for it and
// carrying it would mean guessing where it goes in a rebuilt tree: attribute
// changes on elements without ids (including <html> and <body> when they have
// none), text beside child elements in mixed content, reordered siblings,
// comments, and anything else outside an addressed element that is not one of
// the blocks above.
export function mergeWrite(prior, incoming, { touchedIds = [], you = 'you', agent = 'agent', newId = defaultNewId } = {}) {
  if (prior === incoming) return { source: incoming, ops: [], forks: [] };
  const priorParsed = parseTracked(prior);
  const incomingTree = parseSource(incoming);
  const ops = diffTrees(prior, priorParsed.tree, incoming, incomingTree);
  if (!ops.length) return { source: incoming, ops: [], forks: [] };

  const changedIds = idsOfOps(ops);
  const parents = parentMap(priorParsed.tree);
  const { apply, forkAt } = classifyWith(changedIds, touchedIds, parents, tagMap(priorParsed.tree));
  const applySet = new Set(apply);
  const forkSet = new Set(forkAt);

  const live = ops.filter((op) => {
    const ids = op.type === 'insert' ? idsInHtml(op.html) : op.id ? [op.id] : [];
    if (ids.some((id) => insideSet(parents, id, forkSet))) return false;
    return ids.some((id) => applySet.has(id));
  });

  if (!forkAt.length) return { source: incoming, ops: live, forks: [] };

  const doc = takeDocument(prior, priorParsed);
  let source = doc.apply(live);
  const incomingIds = indexIds(incomingTree);
  const forkOps = [];
  const forks = [];
  for (const id of forkAt) {
    const node = incomingIds.get(id);
    if (!node) continue;
    const loc = node.sourceCodeLocation;
    const incomingHtml = incoming.slice(loc.startOffset, loc.endOffset);
    const generated = forkAltIn(doc, id, incomingHtml, { you, agent, newId });
    source = doc.apply(generated);
    forkOps.push(...generated);
    forks.push(id);
  }
  const carried = carryUnaddressed(source, doc, incoming, incomingTree, forks);
  if (carried === source) keepDocument(doc);
  return { source: carried, ops: [...live, ...forkOps], forks };
}

// The parts of `incoming` the diff has no op for, put into a document rebuilt
// from the prior one. See mergeWrite for what this covers and what it does not.
// `doc` is the rebuilt document; its index says where things are without a parse.
function carryUnaddressed(result, doc, incoming, incomingTree, forks) {
  const ours = layoutOf(result, doc);
  const html = (incomingTree.childNodes ?? []).find((n) => n.nodeName === 'html');
  const child = (tag) => (html?.childNodes ?? []).find((n) => n.nodeName === tag);
  const range = (node) => {
    const loc = node?.sourceCodeLocation;
    return loc?.startTag && loc?.endTag ? { inner: [loc.startTag.endOffset, loc.endTag.startOffset], end: loc.endTag.startOffset } : null;
  };
  const theirHead = range(child('head'));
  const theirBlocks = (child('body')?.childNodes ?? [])
    .filter((n) => (n.nodeName === 'style' || n.nodeName === 'script') && !n.attrs.some((a) => a.name === ID) && n.sourceCodeLocation)
    .map((n) => [n.sourceCodeLocation.startOffset, n.sourceCodeLocation.endOffset]);
  const edits = [];

  // The head as written, unless a fork lives in it: then it is a passage two
  // writers disagree about, and the fork is the answer.
  if (ours.head && theirHead) {
    const forked = forks.some((id) => ours.headIds.has(id));
    const text = incoming.slice(...theirHead.inner);
    if (!forked && text !== result.slice(...ours.head)) edits.push([...ours.head, text]);
  }

  // Unaddressed <style> and <script> blocks directly in <body>. Paired in order
  // when there are as many on both sides; otherwise ours go and theirs are put at
  // the end of the body, which is where a script usually wants to be anyway.
  if (ours.blocks.length === theirBlocks.length) {
    ours.blocks.forEach(([start, end], i) => {
      const text = incoming.slice(...theirBlocks[i]);
      if (text !== result.slice(start, end)) edits.push([start, end, text]);
    });
  } else if (ours.bodyEnd >= 0) {
    for (const [start, end] of ours.blocks) edits.push([start, end, '']);
    const text = theirBlocks.map((r) => `${incoming.slice(...r)}\n`).join('');
    if (text) edits.push([ours.bodyEnd, ours.bodyEnd, text]);
  }

  edits.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  let out = result;
  for (const [start, end, text] of edits) out = out.slice(0, start) + text + out.slice(end);
  return out;
}

// Where the rebuilt document's head, body end and unaddressed body blocks are:
// from its index when that is warm and clean, from a parse otherwise.
function layoutOf(result, doc) {
  const ix = doc.liveIndex;
  if (ix?.clean && doc.source === result) {
    const head = ix.root.c.find((n) => n.html && n.tag === 'head');
    const body = ix.root.c.find((n) => n.html && n.tag === 'body');
    for (const n of [head, body]) if (n) ix.bring(n);
    const headIds = new Set(head ? [...ix.idsUnder(head)] : []);
    const blocks = (body?.c ?? [])
      .filter((n) => n.html && (n.tag === 'style' || n.tag === 'script') && n.id === null && !n.ei && n.loc)
      .map((n) => {
        ix.bring(n);
        return [n.s, n.e];
      });
    return {
      head: head?.loc && head.es >= 0 ? [head.te, head.es] : null,
      headIds,
      blocks,
      bodyEnd: body?.loc && body.es >= 0 ? body.es : -1,
    };
  }
  const tree = parseSource(result);
  const html = (tree.childNodes ?? []).find((n) => n.nodeName === 'html');
  const child = (tag) => (html?.childNodes ?? []).find((n) => n.nodeName === tag);
  const head = child('head');
  const body = child('body');
  const hl = head?.sourceCodeLocation;
  const bl = body?.sourceCodeLocation;
  return {
    head: hl?.startTag && hl?.endTag ? [hl.startTag.endOffset, hl.endTag.startOffset] : null,
    headIds: head ? new Set(indexIds(head).keys()) : new Set(),
    blocks: (body?.childNodes ?? [])
      .filter((n) => (n.nodeName === 'style' || n.nodeName === 'script') && !n.attrs.some((a) => a.name === ID) && n.sourceCodeLocation)
      .map((n) => [n.sourceCodeLocation.startOffset, n.sourceCodeLocation.endOffset]),
    bodyEnd: bl?.endTag ? bl.endTag.startOffset : -1,
  };
}

// A batch of ops from one writer, folded in the same way a whole-file write from
// it would be. The ops are applied once, on the document's index; while they are,
// every id they could have changed is collected — a superset of what diffing the
// two versions would report. Forks only shrink as the set of changed ids does, so
// when that superset forks nothing, the exact answer forks nothing either, and the
// result is the applied batch with no parse and no diff. The `ops` of that result
// (the diff, which the host only reads when something forked) is worked out if
// and when it is read.
export function mergeOps(prior, ops, options = {}) {
  if (!ops.length) return { source: prior, ops: [], forks: [] };
  if (!Array.isArray(ops) || ops.some((op) => !op || typeof op !== 'object')) {
    return mergeWrite(prior, applyOps(prior, ops), options);
  }

  const touchedIds = options.touchedIds ?? [];
  const doc = takeDocument(prior);
  const ix = doc.index();
  let quick = ix.clean && !touchedIds.some((id) => ix.dups.has(id));

  // classifyOverlap's view of the prior tree, read off the index.
  const parents = new Map();
  const tags = new Map();
  if (quick) {
    const stack = [[ix.root, null, false]];
    while (stack.length) {
      const [n, parentId, transient] = stack.pop();
      const hidden = transient || n.tr;
      if (n.id !== null) {
        tags.set(n.id, n.tag);
        if (!hidden) parents.set(n.id, parentId);
      }
      // An empty id is still an id attribute, and parentMap passes it down.
      const next = n.id ?? (n.ei ? '' : parentId);
      for (let i = n.c.length - 1; i >= 0; i--) stack.push([n.c[i], next, hidden]);
    }
  }

  const changed = new Set();
  const journal = new Map();
  if (quick) ix.journal = journal;
  let source = prior;
  try {
    for (const op of ops) {
      if (quick && doc.liveIndex !== ix) quick = false;
      let flipped = null;
      if (quick) {
        if (typeof op.id === 'string') changed.add(op.id);
        const target = op.type !== 'assignId' && typeof op.id === 'string' ? ix.resolve(op.id) : null;
        // The document's own elements alias across writes in the diff; not modelled here.
        if (target && target.html && ['html', 'head', 'body'].includes(target.tag)) quick = false;
        if (op.type === 'insert' || op.type === 'move') {
          // Text-only markup into a leaf changes its text.
          const parent = op.beforeId ? ix.resolve(op.beforeId)?.p : ix.resolve(op.parentId);
          if (parent?.id != null) changed.add(parent.id);
        }
        if (op.type === 'setAttr' && typeof op.name === 'string' && op.name.toLowerCase() === 'data-marble-transient' && target) {
          // Hiding or showing a subtree removes or inserts all of it in the diff.
          for (const id of ix.idsUnder(target)) changed.add(id);
          flipped = op.id;
        }
      }
      source = doc.apply([op]);
      if (quick && flipped && doc.liveIndex === ix) for (const id of idsInHtml(doc.slice(flipped).html)) changed.add(id);
    }
  } finally {
    ix.journal = null;
  }

  if (quick && doc.liveIndex === ix) {
    for (const [id, was] of journal) {
      changed.add(id);
      // An element new in this batch is an insert in the diff, whose ids are
      // read from its markup — text inside it that looks like an id included.
      if (!was && ix.byId.has(id)) for (const inner of idsInHtml(doc.slice(id).html)) changed.add(inner);
    }
    if ([...changed].some((id) => ix.dups.has(id))) quick = false;
  } else quick = false;

  keepDocument(doc);
  if (!quick || classifyWith([...changed], touchedIds, parents, tags).forkAt.length) {
    return mergeWrite(prior, source, options);
  }

  const result = { source, forks: [] };
  let diffOps = null;
  Object.defineProperty(result, 'ops', {
    enumerable: true,
    get() {
      diffOps ??= mergeWrite(prior, source, options).ops;
      return diffOps;
    },
  });
  return result;
}

// Undo of a turn is the same writer as the turn. Inverse ops must not fork
// against the ids that turn already noted as its own work.
function sameWriter(a, b) {
  if (!a || !b) return a === b;
  if (a === b) return true;
  const conversation = (client) => {
    if (client.startsWith('agent-undo:')) return client.slice('agent-undo:'.length);
    if (client.startsWith('agent:')) return client.slice('agent:'.length);
    return null;
  };
  const left = conversation(a);
  const right = conversation(b);
  return Boolean(left && right && left === right);
}

export function createTouched() {
  const docs = new Map();

  const clientsOf = (doc) => {
    if (!docs.has(doc)) docs.set(doc, new Map());
    return docs.get(doc);
  };

  const setFor = (doc, client) => {
    const clients = clientsOf(doc);
    if (!clients.has(client)) clients.set(client, new Set());
    return clients.get(client);
  };

  return {
    note(doc, client, ids) {
      if (!client) return;
      const set = setFor(doc, client);
      for (const id of ids) if (id) set.add(id);
    },
    except(doc, client) {
      const union = new Set();
      for (const [id, ids] of clientsOf(doc)) {
        if (sameWriter(id, client)) continue;
        for (const x of ids) union.add(x);
      }
      return [...union];
    },
    all(doc) {
      return this.except(doc, null);
    },
    drop(doc, client) {
      clientsOf(doc).delete(client);
    },
    // A writer that has gone away is not touching anything anywhere. Leaving
    // its ids behind would fork every later write against a tab that closed.
    forget(client) {
      if (!client) return;
      for (const clients of docs.values()) {
        for (const id of [...clients.keys()]) {
          if (sameWriter(id, client)) clients.delete(id);
        }
      }
    },
  };
}
