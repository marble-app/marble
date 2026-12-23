// A frozen copy of server/collab.js as of 0.2.4, wired to the frozen patcher, so
// the merge tests can check forks still form where they used to.

// Id-tree merge for two sources of the same Marble document.
//
// A Write, an Edit, a pretty-print — anything that lands as whole-file bytes —
// is not an op. This is the translation: compare the two files per
// `data-marble-id`, emit the ops that turn `prior` into `incoming`, then
// (separately) decide which of those ops are live and which fork a
// `<marble-alt>`. Splicing itself stays in patcher.js; this file only names
// the differences.

import { applyOps, parseSource, sliceOf } from './patcher-0.2.4.js';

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

function inventory(source) {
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

  walk(parseSource(source), null);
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

  const from = inventory(prior);
  const to = inventory(incoming);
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
  const parents = parentMap(tree);
  const tags = tagMap(tree);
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

export function forkAlt(source, id, incomingSubtree, { you = 'you', agent = 'agent', newId = defaultNewId } = {}) {
  const nodes = inventory(source);
  const target = nodes.get(id);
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

export function mergeWrite(prior, incoming, { touchedIds = [], you = 'you', agent = 'agent', newId = defaultNewId } = {}) {
  const ops = diffSources(prior, incoming);
  if (!ops.length) return { source: incoming, ops: [], forks: [] };

  const changedIds = idsOfOps(ops);
  const { apply, forkAt } = classifyOverlap(changedIds, touchedIds, prior);
  const applySet = new Set(apply);
  const forkSet = new Set(forkAt);
  const parents = parentMap(prior);

  const live = ops.filter((op) => {
    const ids = op.type === 'insert' ? idsInHtml(op.html) : op.id ? [op.id] : [];
    if (ids.some((id) => insideSet(parents, id, forkSet))) return false;
    return ids.some((id) => applySet.has(id));
  });

  let source = applyOps(prior, live);
  const forkOps = [];
  const forks = [];
  for (const id of forkAt) {
    let incomingHtml;
    try {
      incomingHtml = sliceOf(incoming, id).html;
    } catch {
      continue;
    }
    const generated = forkAlt(source, id, incomingHtml, { you, agent, newId });
    source = applyOps(source, generated);
    forkOps.push(...generated);
    forks.push(id);
  }
  return { source, ops: [...live, ...forkOps], forks };
}

export function mergeOps(prior, ops, options) {
  if (!ops.length) return { source: prior, ops: [], forks: [] };
  return mergeWrite(prior, applyOps(prior, ops), options);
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
