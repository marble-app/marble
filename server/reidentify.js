// Identity is the host's job.
//
// An agent that rewrites a whole file should not have to carry every
// data-marble-id through by hand: that rule is most of the friction agents meet
// (forks, duplicated parts, refused setInners), and a stronger model rewriting
// more freely would only meet it more. So the host takes a rewrite as it is and
// works out which element of the new file is which element of the old one, the
// way a person reading both would: the ids the writer kept, then whole parts
// that did not change, then each part's children in order, then what is left by
// likeness. The matched elements get their old ids back, so links, comments,
// history and forks all survive; what is new gets none, for the host to mint.
//
// `reidentify(prior, incoming)` → { source, matched, kept, ... }
// `rewriteOps(prior, incoming)` → the same, plus the fewest ops that turn the
// prior file into the rewrite (moves included), checked by applying them.

import { parseHTML, serialize } from '../lib/records/dom-lite.js';
import { applyOps } from './patcher.js';

const ID = 'data-marble-id';
const TRANSIENT = 'data-marble-transient';
const SKIP_ATTRS = new Set([ID]);
const KEY_ATTRS = ['id', 'data-marble-field', 'data-marble-records', 'data-marble-schema', 'data-marble-part', 'data-marble-kind', 'data-marble-defines', 'name', 'for', 'href', 'src', 'data-marble-calc', 'data-marble-do', 'type', 'role'];

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const tokens = (s) => new Set(norm(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
function dice(a, b) {
  if (!a.size && !b.size) return 1;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return (2 * n) / (a.size + b.size);
}
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

// Everything about an element that says what it is, without its id.
function index(doc) {
  const nodes = [];
  const walk = (el, parent, depth) => {
    if (el.hasAttribute?.(TRANSIENT)) return null;
    const attrs = el.attributes.filter((a) => !SKIP_ATTRS.has(a.name)).map((a) => `${a.name}=${a.value}`).sort();
    const n = {
      el, parent, depth, tag: el.localName, attrs, kids: [],
      own: norm(el.childNodes.filter((c) => c.nodeType === 3).map((c) => c.data).join(' ')),
      id: el.getAttribute(ID), match: null, size: 1,
    };
    n.key = n.tag + '|' + KEY_ATTRS.map((k) => el.getAttribute(k) ?? '').join('|');
    nodes.push(n);
    const children = el.localName === 'template' && el.content ? el.content.children : el.children;
    for (const c of children) { const k = walk(c, n, depth + 1); if (k) { n.kids.push(k); n.size += k.size; } }
    // A subtree's content, for finding parts that did not change at all.
    n.text = el.localName === 'script' || el.localName === 'style' ? el.textContent : norm(el.textContent).slice(0, 4000);
    n.sig = hash(n.tag + '\u0001' + attrs.join('\u0002') + '\u0001' + n.text + '\u0001' + n.kids.map((k) => k.sig).join(','));
    n.toks = null;
    return n;
  };
  const root = walk(doc.documentElement, null, 0);
  return { root, nodes };
}
const toksOf = (n) => n.toks || (n.toks = tokens(n.text.slice(0, 1500)));
const attrSim = (a, b) => dice(new Set(a.attrs), new Set(b.attrs));

function similarity(a, b) {
  if (a.tag !== b.tag) return 0;
  const t = a.text === b.text ? 1 : dice(toksOf(a), toksOf(b));
  const at = attrSim(a, b);
  const parent = a.parent && b.parent && a.parent.match === b.parent ? 1 : 0;
  // Two leaves have the same (empty) structure.
  let kids = a.kids.length || b.kids.length ? 0 : 1;
  if (a.kids.length || b.kids.length) {
    let n = 0;
    for (const k of a.kids) if (k.match && k.match.parent === b) n++;
    kids = (2 * n) / (a.kids.length + b.kids.length);
  }
  const key = a.key === b.key ? 1 : 0;
  return 0.4 * t + 0.2 * at + 0.15 * parent + 0.15 * kids + 0.1 * key;
}

function pair(a, b) { a.match = b; b.match = a; }

// Match two whole subtrees that are the same, element by element.
function pairDeep(a, b) {
  pair(a, b);
  for (let i = 0; i < a.kids.length && i < b.kids.length; i++) if (!a.kids[i].match && !b.kids[i].match) pairDeep(a.kids[i], b.kids[i]);
}

// Longest common subsequence of two lists, by a test.
function lcs(A, B, eq) {
  const n = A.length, m = B.length;
  if (n * m > 250000) return [];
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = eq(A[i], B[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (eq(A[i], B[j])) { out.push([A[i], B[j]]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return out;
}

export function reidentify(prior, incoming, opts = {}) {
  const threshold = opts.threshold ?? 0.5;
  const P = index(parseHTML(prior));
  const N = index(parseHTML(incoming));
  const stats = { prior: P.nodes.length, incoming: N.nodes.length, kept: 0, same: 0, aligned: 0, liked: 0, up: 0, dropped: 0 };
  const byId = new Map(P.nodes.filter((n) => n.id).map((n) => [n.id, n]));

  // 0. The document's own three are always themselves.
  const docNode = (I, tag) => I.nodes.find((n) => n.tag === tag && n.depth <= 1);
  for (const tag of ['html', 'head', 'body']) { const a = docNode(N, tag), b = docNode(P, tag); if (a && b && !a.match && !b.match) pair(a, b); }

  // 1. Ids the writer kept: trusted when the tag agrees and the id is used once.
  const seen = new Map();
  for (const n of N.nodes) if (n.id) seen.set(n.id, (seen.get(n.id) || 0) + 1);
  for (const n of N.nodes) {
    if (!n.id || n.match) continue;
    const p = byId.get(n.id);
    if (p && !p.match && p.tag === n.tag && seen.get(n.id) === 1) { pair(n, p); stats.kept++; }
  }

  // 2. Whole parts that did not change, largest first.
  const bySig = new Map();
  for (const p of P.nodes) { if (p.match) continue; if (!bySig.has(p.sig)) bySig.set(p.sig, []); bySig.get(p.sig).push(p); }
  for (const n of [...N.nodes].sort((a, b) => b.size - a.size)) {
    if (n.match || n.size < 1) continue;
    const cands = (bySig.get(n.sig) || []).filter((p) => !p.match);
    if (!cands.length) continue;
    let best = cands[0];
    if (cands.length > 1) {
      // Several identical parts: the one under the same parent, then the nearest in place.
      const under = cands.filter((p) => n.parent && p.parent && n.parent.match === p.parent);
      const pool = under.length ? under : cands;
      const at = n.parent ? n.parent.kids.indexOf(n) : 0;
      best = pool.reduce((x, y) => (Math.abs((y.parent?.kids.indexOf(y) ?? 0) - at) < Math.abs((x.parent?.kids.indexOf(x) ?? 0) - at) ? y : x));
      if (!under.length && cands.length > 1 && n.text.length < 2 && n.kids.length === 0) continue; // an empty part says nothing about which it is
    }
    const before = stats.same;
    const count = (a) => { stats.same++; for (const k of a.kids) if (!k.match) count(k); };
    count(n);
    pairDeep(n, best);
    void before;
  }

  // 3. Each matched part's children, in order: a common subsequence by tag and
  // what names them, then by likeness for what is left at the same place.
  const queue = N.nodes.filter((n) => n.match);
  const done = new Set();
  while (queue.length) {
    const a = queue.shift();
    if (done.has(a)) continue;
    done.add(a);
    const b = a.match;
    const A = a.kids.filter((k) => !k.match), B = b.kids.filter((k) => !k.match);
    if (A.length && B.length) {
      for (const [x, y] of lcs(A, B, (x, y) => x.key === y.key && (x.text === y.text || similarity(x, y) >= threshold))) {
        if (!x.match && !y.match) { pair(x, y); stats.aligned++; }
      }
      const A2 = A.filter((k) => !k.match), B2 = B.filter((k) => !k.match);
      for (const x of A2) {
        let best = null, score = threshold;
        for (const y of B2) { if (y.match || y.tag !== x.tag) continue; const s = similarity(x, y); if (s > score) { best = y; score = s; } }
        if (best) { pair(x, best); stats.aligned++; }
      }
    }
    for (const k of a.kids) if (k.match && !done.has(k)) queue.push(k);
  }

  // 4. What is left, anywhere in the file, by likeness: a part moved under a
  // new wrapper, or into another section.
  const left = P.nodes.filter((p) => !p.match);
  const byTag = new Map();
  for (const p of left) { if (!byTag.has(p.tag)) byTag.set(p.tag, []); byTag.get(p.tag).push(p); }
  const pending = N.nodes.filter((n) => !n.match).sort((a, b) => b.size - a.size);
  for (const n of pending) {
    if (n.match) continue;
    const pool = (byTag.get(n.tag) || []).filter((p) => !p.match);
    if (!pool.length || pool.length > 3000) continue;
    let best = null, score = Math.max(threshold, 0.55);
    for (const p of pool) {
      if (!n.text && !p.text && n.kids.length === 0) continue;
      const s = similarity(n, p);
      if (s > score) { best = p; score = s; }
    }
    if (best) {
      pair(n, best);
      stats.liked++;
      // and its children, in order
      const q = [n];
      while (q.length) {
        const a = q.shift(), b = a.match;
        const A = a.kids.filter((k) => !k.match), B = b.kids.filter((k) => !k.match);
        for (const [x, y] of lcs(A, B, (x, y) => x.key === y.key)) { pair(x, y); stats.liked++; q.push(x); }
      }
    }
  }

  // 5. Up from the children: a container whose children nearly all came from
  // one old container is that container, though its own attributes changed.
  for (const n of [...N.nodes].sort((a, b) => b.depth - a.depth)) {
    if (n.match || n.kids.length < 2) continue;
    const parents = new Map();
    for (const k of n.kids) if (k.match?.parent && !k.match.parent.match) parents.set(k.match.parent, (parents.get(k.match.parent) || 0) + 1);
    for (const [p, c] of parents) if (p.tag === n.tag && c / Math.max(n.kids.length, p.kids.length) >= 0.6) { pair(n, p); stats.up++; break; }
  }

  // Write the ids back. A kept id that now names something else is dropped; one
  // the writer made up for something new is that thing's name from here on.
  const edits = [];
  for (const n of N.nodes) {
    const want = n.match ? n.match.id : null;
    if (want === n.id) continue;
    if (!want && n.id && !byId.has(n.id) && seen.get(n.id) === 1) continue;
    if (!want && n.id) stats.dropped++;
    edits.push({ n, want });
  }
  const source = spliceIds(incoming, edits);
  stats.matched = N.nodes.filter((n) => n.match && n.match.id).length;
  stats.unmatchedNew = N.nodes.filter((n) => !n.match).length;
  stats.lost = P.nodes.filter((p) => !p.match).length;
  return { source, stats, mapping: N.nodes.filter((n) => n.match && n.match.id).map((n) => [n.match.id, n]) };
}

// Put (or take out) an id on each element's start tag, in the source as written.
function spliceIds(source, edits) {
  const at = [];
  for (const { n, want } of edits) {
    const loc = n.el.loc;
    if (!loc || !loc.startTag) continue;
    const idLoc = loc.attrs?.[ID];
    if (idLoc) at.push({ start: idLoc.startOffset, end: idLoc.endOffset, text: want ? `${ID}="${want}"` : '' });
    else if (want) {
      const nameEnd = loc.startTag.startOffset + 1 + n.el.localName.length;
      at.push({ start: nameEnd, end: nameEnd, text: ` ${ID}="${want}"` });
    }
  }
  at.sort((a, b) => b.start - a.start);
  let out = source;
  for (const e of at) {
    let { start, end } = e;
    // Taking an attribute out takes its space with it.
    if (!e.text && out[start - 1] === ' ') start--;
    out = out.slice(0, start) + e.text + out.slice(end);
  }
  return out;
}

// ------------------------------------------------------------------ the ops
// The fewest ops that turn prior into the rewrite, now that both name their
// elements the same way. Checked by applying them with the patcher and
// comparing what they make with the rewrite.
export function rewriteOps(prior, incoming, opts = {}) {
  // Elements the host has not addressed yet get ids first, as Marble does
  // lazily, so every part of the old file can be named by an op.
  prior = addressAll(prior, opts.mintId);
  // `exact`: the incoming file is the host's own (a version it kept), so its
  // ids are right as they stand, including ones the prior file no longer has.
  const re = opts.exact ? { source: incoming, stats: { matched: 0 } } : reidentify(prior, incoming, opts);
  // Every element gets an id for the ops to address (new ones are minted here).
  let mint = 0;
  const mintId = opts.stampId || (() => `n${Date.now().toString(36)}${(mint++).toString(36)}`);
  const target = parseHTML(re.source);
  const stamp = (el) => { if (el.hasAttribute(TRANSIENT)) return; if (!el.getAttribute(ID)) el.setAttribute(ID, mintId()); for (const c of el.children) stamp(c); };
  stamp(target.documentElement);
  const priorDoc = parseHTML(prior);
  const P = new Map(); const Pi = new Map();
  const walkP = (el) => { if (el.hasAttribute(TRANSIENT)) return; const id = el.getAttribute(ID); if (id) P.set(id, el); for (const c of el.children) walkP(c); };
  walkP(priorDoc.documentElement);
  const T = new Map();
  const walkT = (el) => { if (el.hasAttribute(TRANSIENT)) return; T.set(el.getAttribute(ID), el); for (const c of el.children) walkT(c); };
  walkT(target.documentElement);
  void Pi;

  const ops = [];
  // Removed: in prior, not in the rewrite; only the topmost of each removed
  // part, and only after whatever it held that stays has moved out.
  const removals = [];
  for (const [id, el] of P) {
    if (T.has(id)) continue;
    // Removed where its nearest addressed ancestor stays: anything deeper goes
    // with it, and anything that stays has moved out first.
    let up = el.parentElement;
    while (up && !up.getAttribute(ID)) up = up.parentElement;
    if (!up || T.has(up.getAttribute(ID))) removals.push({ type: 'remove', id });
  }
  // Placed: top-down, each parent's children left to right. Children that keep
  // their order stay; the rest are moved or inserted before the next one that
  // stays. A new part arrives without the old parts it holds; they move in after.
  const setInnerIds = new Set();
  const holdsOld = (el) => el.children.some((k) => P.has(k.getAttribute(ID)) || holdsOld(k));
  const place = (tel) => {
    const pid = tel.getAttribute(ID);
    const tkids = tel.children.filter((c) => !c.hasAttribute(TRANSIENT));
    const pel = P.get(pid);
    if (!pel) {
      for (let i = 0; i < tkids.length; i++) {
        const id = tkids[i].getAttribute(ID);
        if (!P.has(id)) continue;
        const next = tkids.slice(i + 1).find((x) => !P.has(x.getAttribute(ID)));
        ops.push({ type: 'move', id, parentId: pid, beforeId: next ? next.getAttribute(ID) : null });
      }
    } else {
      const pkids = pel.children.filter((c) => !c.hasAttribute(TRANSIENT) && T.has(c.getAttribute(ID)) && T.get(c.getAttribute(ID)).parentElement === tel);
      const order = lcs(tkids.filter((c) => P.has(c.getAttribute(ID)) && P.get(c.getAttribute(ID)).parentElement === pel).map((c) => c.getAttribute(ID)), pkids.map((c) => c.getAttribute(ID)), (a, b) => a === b);
      const stable = new Set(order.map(([a]) => a));
      for (let i = 0; i < tkids.length; i++) {
        const c = tkids[i];
        const id = c.getAttribute(ID);
        if (stable.has(id)) continue;
        const next = tkids.slice(i + 1).find((x) => stable.has(x.getAttribute(ID)));
        const beforeId = next ? next.getAttribute(ID) : null;
        if (P.has(id)) ops.push({ type: 'move', id, parentId: pid, beforeId });
        else {
          const shell = c.cloneNode(true);
          const strip = (x) => { for (const k of [...x.children]) { if (P.has(k.getAttribute(ID))) x.removeChild(k); else strip(k); } };
          strip(shell);
          ops.push({ type: 'insert', parentId: pid, beforeId, html: serialize(shell) });
        }
      }
    }
    for (const c of tkids) if (P.has(c.getAttribute(ID)) || holdsOld(c)) place(c);
  };
  place(target.head);
  place(target.body);
  ops.push(...removals);

  // Changed: attributes, then words.
  for (const [id, tel] of T) {
    const pel = P.get(id);
    if (!pel) continue;
    const names = new Set([...pel.attributes.map((a) => a.name), ...tel.attributes.map((a) => a.name)]);
    for (const name of names) {
      if (name === ID) continue;
      const a = pel.getAttribute(name), b = tel.getAttribute(name);
      if (a !== b) ops.push({ type: 'setAttr', id, name, value: b });
    }
    const pText = pel.childNodes.filter((c) => c.nodeType === 3).map((c) => c.data);
    const tText = tel.childNodes.filter((c) => c.nodeType === 3).map((c) => c.data);
    const leaf = !pel.children.length && !tel.children.length;
    if (tel.localName === 'template') {
      if (canon(`<template>${pel.innerHTML}</template>`) !== canon(`<template>${tel.innerHTML}</template>`)) ops.push({ type: 'setInner', id, html: tel.innerHTML });
    } else if (leaf) {
      if (pel.textContent !== tel.textContent && norm(pel.textContent) !== norm(tel.textContent) || (['script', 'style', 'pre', 'textarea'].includes(tel.localName) && pel.textContent !== tel.textContent)) {
        ops.push(['script', 'style'].includes(tel.localName) ? { type: 'setInner', id, html: tel.textContent } : { type: 'setText', id, text: tel.textContent });
      }
    } else if (mixedOf(pel) !== mixedOf(tel) && (/t:/.test(mixedOf(pel)) || /t:/.test(mixedOf(tel)))) {
      // Words between parts changed, or the parts moved among the words: the
      // parts keep their ids inside the new inner.
      ops.push({ type: 'setInner', id, html: tel.innerHTML });
      setInnerIds.add(id);
    }
  }
  // Check: the ops must make the rewrite.
  let faithful = false, applied = null, why = null;
  try {
    applied = applyOps(prior, ops);
    faithful = canon(applied) === canon(serialize(target));
    if (!faithful) why = 'the ops do not make the rewrite';
  } catch (e) { why = e.message; }
  return { ...re, prior, target, ops, faithful, why };
}

// A file somebody rewrote without naming what they added or changed, said as
// ops all the same: the elements the ops are about are named first, by place,
// the way a page names what it is about to change. Only those get a name, so the
// writer finds the rest of the file as they left it.
//
// namedOps(prior, incoming) → { ops, source } or null when ops cannot say it.
export function namedOps(prior, incoming, mintId) {
  const minted = new Set();
  const fresh = () => { const id = mintId(); minted.add(id); return id; };
  const r = rewriteOps(prior, incoming, { mintId: fresh, stampId: fresh });
  if (!r.faithful || !r.ops.length) return null;
  const used = new Set(r.ops.flatMap((o) => [o.id, o.parentId, o.beforeId, o.type === 'insert' ? o.html.match(/^\s*<[^>]*?\sdata-marble-id="([^"]+)"/)?.[1] : null]).filter((x) => minted.has(x)));
  const bare = (html) => html.replace(/ data-marble-id="([^"]+)"/g, (all, id) => (minted.has(id) && !used.has(id) ? '' : all));
  const ops = [];
  const walk = (el, path) => {
    if (used.has(el.getAttribute(ID))) ops.push({ type: 'assignId', path, id: el.getAttribute(ID) });
    el.children.filter((c) => !c.hasAttribute(TRANSIENT)).forEach((c, i) => walk(c, [...path, i]));
  };
  walk(parseHTML(r.prior).documentElement, []);
  for (const o of r.ops) ops.push(o.html === undefined ? o : { ...o, html: bare(o.html) });
  const edits = [r.target.documentElement, ...r.target.documentElement.querySelectorAll(`[${ID}]`)].filter((el) => used.has(el.getAttribute(ID)) && !el.loc?.attrs?.[ID]).map((el) => ({ n: { el }, want: el.getAttribute(ID) }));
  return { ops, source: bare(spliceIds(r.source, edits)) };
}

// Words and parts in order, for an element that holds both.
function mixedOf(el) {
  return el.childNodes.map((c) => (c.nodeType === 3 ? (norm(c.data) ? `t:${norm(c.data)}` : '') : c.nodeType === 1 && !c.hasAttribute(TRANSIENT) ? `e:${c.getAttribute(ID)}` : '')).filter(Boolean).join('\u0001');
}

// Every element of a file given an id, as the host would mint them lazily.
export function addressAll(source, mintId) {
  let n = 0;
  const mint = mintId || (() => `a${(n++).toString(36)}`);
  const doc = parseHTML(source);
  const taken = new Set([doc.documentElement, ...doc.documentElement.querySelectorAll('[data-marble-id]')].map((e) => e.getAttribute(ID)).filter(Boolean));
  const edits = [];
  const walk = (el) => {
    if (el.hasAttribute(TRANSIENT)) return;
    if (!el.getAttribute(ID)) { let id; do id = mint(); while (taken.has(id)); taken.add(id); edits.push({ n: { el }, want: id }); }
    for (const c of el.children) walk(c);
  };
  walk(doc.documentElement);
  return edits.length ? spliceIds(source, edits) : source;
}

// Two files are the same when their elements, attributes and words are, in order.
export function canon(source) {
  const doc = typeof source === 'string' ? parseHTML(source) : source;
  const out = [];
  const walk = (n) => {
    if (n.nodeType === 3) { const t = norm(n.data); if (t) out.push(JSON.stringify(t)); return; }
    if (n.nodeType !== 1) return;
    if (n.hasAttribute(TRANSIENT)) return;
    out.push(`<${n.localName} ${n.attributes.map((a) => `${a.name}=${a.value}`).sort().join(' ')}>`);
    for (const c of (n.content ? n.content.childNodes : n.childNodes)) walk(c);
    out.push(`</${n.localName}>`);
  };
  walk(doc.documentElement);
  return out.join('');
}
