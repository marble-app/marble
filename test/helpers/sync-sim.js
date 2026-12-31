// A host and N copies of one document, editing at once over a network that
// reorders everything, for the convergence test (test/convergence.test.js).
//
// Each copy is an engine document standing in for a tab or an agent. It makes a
// batch of random ops against the version it has (stale, as often as not),
// applies them locally at once, and sends them with that version as the base. It
// has at most one batch in flight, as the carrier's outbox does. The host orders
// batches as they arrive, rebases each with rebaseBatch against the records of
// what other clients did since its base, and keeps the records. Every other copy
// receives the canonical ops as a frame; the sender receives its fixes. Copies
// apply frames strictly in version order, holding any that arrive early, and
// apply their own response once every version before it is in.
//
// What is checked, at the end: every copy's bytes equal the host's; every word
// of content any batch put in (each edit carries a unique marker word) is still
// in the host's document, unless a writer who had seen it took it out, or a
// documented rule dropped or overrode it.

import { openDocument } from '../../server/engine.js';
import { guardOps } from '../../server/guard.js';
import { rebaseBoth } from '../../server/both.js';
import { fixesFor, rebaseBatch, textOfElement } from '../../server/sync.js';
import { rng } from './engine-docs.js';

const ID = 'data-marble-id';
// Fixed width and a terminator, so a deletion that cuts one never leaves
// another behind.
const MARK = /Q\d+x\d{5}Z/g;

const NO_TEXT = new Set(['html', 'head', 'body', 'table', 'tbody', 'thead', 'tfoot', 'tr', 'colgroup', 'select', 'style', 'script', 'template', 'marble-alt', 'svg', 'ul', 'ol', 'dl']);
const NO_KIDS = new Set(['html', 'head', 'table', 'tbody', 'thead', 'tfoot', 'tr', 'colgroup', 'select', 'style', 'script', 'template', 'textarea', 'title', 'option', 'pre', 'marble-alt']);
const PHRASING = new Set(['p', 'span', 'a', 'b', 'em', 'i', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'button', 'label', 'summary', 'code', 'small', 'strong', 'dt', 'dd', 'td', 'th']);
const STRUCTURAL = new Set(['html', 'head', 'body']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

// Ids in synthetic documents that appear twice (the guard refuses every batch on
// a document with a duplicate id, so a simulation on one would only test that).
export function dedupe(source) {
  const seen = new Set();
  let n = 0;
  return source.replace(/data-marble-id="([^"]*)"/g, (m, id) => {
    if (!id) return m;
    if (!seen.has(id)) {
      seen.add(id);
      return m;
    }
    return `data-marble-id="${id}-u${n++}"`;
  });
}

function elements(doc) {
  const ix = doc.index();
  const out = [];
  const stack = [[ix.root, false, false]];
  while (stack.length) {
    const [n, inHead, foreign] = stack.pop();
    const head = inHead || n.tag === 'head';
    const fo = foreign || !n.html;
    if (n.id !== null && !n.tr) out.push({ node: n, inHead: head, foreign: fo });
    if (!n.tr) for (let i = n.c.length - 1; i >= 0; i--) stack.push([n.c[i], head, fo]);
  }
  return out;
}

function inAlt(n) {
  for (let p = n; p; p = p.p) if (p.tag === 'marble-alt') return true;
  return false;
}

function hasAddressedInside(doc, n) {
  return doc.index().idsUnder(n).size > 0;
}

class Copy {
  constructor(index, source, by) {
    this.index = index;
    this.client = `c${index}`;
    this.by = by;
    this.doc = openDocument(source);
    this.v = 0;
    this.inbox = new Map(); // v → frame
    this.inflight = null;
    this.response = null;
    this.seq = 0;
    this.n = 0;
  }
}

// Random edits to a copy `{ doc, client, index, n }`, of every kind of op, that its
// document will take. Each new word is `Q<index>x<number>Z`, so it can be found.
export function editsOf({ r, stats, maxOps = 4, keepClean = true }) {
  // ----------------------------------------------------- a copy's edits

  const word = (c) => `Q${c.index}x${String(c.n++).padStart(5, '0')}Z`;

  function randomOp(c) {
    const doc = c.doc;
    const els = elements(doc);
    const body = els.filter((e) => !e.inHead && !STRUCTURAL.has(e.node.tag));
    const pick = (list) => (list.length ? r.pick(list) : null);
    const roll = r.int(100);
    if (roll < 30) {
      const e = pick(body.filter((e) => !e.foreign && e.node.loc && e.node.es >= 0 && !NO_TEXT.has(e.node.tag) && !hasAddressedInside(doc, e.node)));
      if (!e) return null;
      const cur = textOfElement(doc, e.node.id) ?? '';
      const w = ` ${word(c)} `;
      const kind = r.int(10);
      let text;
      if (kind < 6 || !cur.length) {
        const at = r.int(cur.length + 1);
        text = cur.slice(0, at) + w + cur.slice(at);
      } else if (kind < 9) {
        const at = r.int(cur.length);
        const len = 1 + r.int(Math.min(6, cur.length - at));
        text = cur.slice(0, at) + w + cur.slice(at + len);
      } else {
        const at = r.int(cur.length);
        text = cur.slice(0, at) + cur.slice(at + 1 + r.int(4));
      }
      return { type: 'setText', id: e.node.id, text };
    }
    if (roll < 42) {
      const e = pick(els.filter((e) => e.node.tag !== 'html'));
      if (!e) return null;
      const name = r.pick(['class', 'title', 'data-x', 'data-state']);
      return { type: 'setAttr', id: e.node.id, name, value: r.chance(0.2) ? null : `${name[0]}${r.int(5)}` };
    }
    if (roll < 52) {
      const e = pick(body);
      if (!e) return null;
      return { type: 'setAttr', id: e.node.id, name: r.pick(['data-view', 'data-open']), value: `v${r.int(4)}`, look: true };
    }
    if (roll < 66) {
      const e = pick(els.filter((e) => !e.foreign && e.node.loc && e.node.es >= 0 && !NO_KIDS.has(e.node.tag) && !e.inHead));
      if (!e) return null;
      const kids = e.node.c.filter((k) => k.id !== null && !k.tr);
      const before = kids.length && r.chance(0.5) ? r.pick(kids).id : null;
      return { type: 'insert', parentId: e.node.id, beforeId: before, html: fragment(c, e.node.tag) };
    }
    if (roll < 74) {
      const e = pick(body.filter((e) => !(e.node.p && STRUCTURAL.has(e.node.p.tag) && r.chance(0.7))));
      if (!e) return null;
      return { type: 'remove', id: e.node.id };
    }
    if (roll < 83) {
      const e = pick(body.filter((e) => e.node.p && !STRUCTURAL.has(e.node.tag)));
      if (!e) return null;
      const ptag = e.node.p.tag;
      const dests = els.filter((d) => d.node.tag === ptag && d.node.es >= 0 && !isInside(d.node, e.node));
      const d = pick(dests);
      if (!d) return null;
      const kids = d.node.c.filter((k) => k.id !== null && k !== e.node && !k.tr);
      const before = kids.length && r.chance(0.6) ? r.pick(kids).id : null;
      return { type: 'move', id: e.node.id, parentId: d.node.id, beforeId: before };
    }
    if (roll < 94) {
      const inHead = r.chance(0.1);
      if (inHead) {
        const e = pick(els.filter((e) => e.node.tag === 'style'));
        if (e) return { type: 'setInner', id: e.node.id, html: `.${word(c)} { color: red; }` };
      }
      const e = pick(body.filter((e) => !e.foreign && e.node.loc && e.node.es >= 0 && !NO_KIDS.has(e.node.tag)));
      if (!e) return null;
      return { type: 'setInner', id: e.node.id, html: fragment(c, e.node.tag) + (r.chance(0.5) ? fragment(c, e.node.tag) : '') };
    }
    // assignId on an element with no id
    const ix = doc.index();
    const pool = [];
    (function walk(n, path) {
      const kids = n.c.filter((k) => !k.tr);
      kids.forEach((k, i) => {
        const p = [...path, i];
        if (k.id === null && !k.ei && k.loc && k.html && !inAlt(k) && k.tag !== 'head' && k.tag !== 'body') pool.push(p);
        walk(k, p);
      });
    })(ix.root, []);
    if (!pool.length) return null;
    return { type: 'assignId', path: r.pick(pool), id: `${c.client}n${c.n++}` };
  }

  function isInside(a, b) {
    for (let n = a; n; n = n.p) if (n === b) return true;
    return false;
  }

  function newId(c) {
    // Now and then an id from a small pool every copy draws from, so that two
    // copies insert the same id and the host has to re-mint one.
    if (r.chance(0.04)) return `k${r.int(12)}`;
    return `${c.client}e${c.n++}`;
  }

  function fragment(c, tag) {
    const w = word(c);
    if (tag === 'ul' || tag === 'ol') return `<li ${ID}="${newId(c)}">${w}</li>`;
    if (tag === 'dl') return `<dt ${ID}="${newId(c)}">${w}</dt>`;
    if (PHRASING.has(tag)) return r.chance(0.2) ? ` ${w} ` : `<span ${ID}="${newId(c)}">${w}</span>`;
    if (r.chance(0.3)) return `<div ${ID}="${newId(c)}"><span ${ID}="${newId(c)}">${w}</span></div>`;
    return `<p ${ID}="${newId(c)}">${w}</p>`;
  }

  function editsBy(c) {
    const ops = [];
    const want = 1 + r.int(maxOps);
    for (let tries = 0; ops.length < want && tries < want * 3; tries++) {
      const op = randomOp(c);
      if (!op) continue;
      const prior = c.doc.source;
      const wasClean = keepClean && c.doc.index().clean;
      try {
        guardOps(c.doc, [op]);
        if (wasClean && !c.doc.index().clean) {
          c.doc.reset(prior);
          stats.localRefused += 1;
          continue;
        }
        ops.push(op);
        // Sometimes name an element and write in it in the same batch.
        if (op.type === 'assignId' && r.chance(0.5)) {
          const n = c.doc.node(op.id);
          if (n && n.es >= 0 && !NO_TEXT.has(n.tag) && n.html && !hasAddressedInside(c.doc, n)) {
            const follow = { type: 'setText', id: op.id, text: ` ${word(c)} ` };
            guardOps(c.doc, [follow]);
            ops.push(follow);
          }
        }
      } catch {
        stats.localRefused += 1;
      }
    }
    return ops;
  }
  return { editsBy };
}

// Still there, with another word typed into the middle of it.
const split = (text, word) => text.replace(/ ?Q\d+x[0-9a-z]+Z ?/g, (w) => (w.includes(word) ? w : '')).includes(word);

// `keepClean`: a copy does not make an edit that leaves a clean document
// unclean (nesting the parser rewrites), which every later op on it would then
// pay a whole parse for. A document that starts unclean stays as it is.
// `both`: every copy can show two answers, so the host keeps both sides of a
// clash (server/both.js). Then every word a batch leaves on its sender's copy
// has to be in the host's document as soon as the batch has landed, whatever
// anybody else did meanwhile: `unlanded` lists the ones that are not.
// A word somebody typed another word into the middle of is still all there.
// `verify`: check the host's live index against a fresh parse at every version.
export function simulate({ seed, source, copies = 4, batches = 200, maxOps = 4, log = null, trace = false, keepClean = true, verify = trace, both = false }) {
  const r = rng(seed);
  const host = { doc: openDocument(source), v: 0, log: [] };
  const fleet = Array.from({ length: copies }, (_, i) => new Copy(i, source, i === 0 ? 'agent' : 'person'));
  const net = [];
  const stats = {
    seed, copies, batches: 0, versions: 0, opsSent: 0, opsCanonical: 0, dropped: {}, forks: 0, lww: 0,
    fixes: 0, fixBytes: 0, fixMissing: 0, copySkips: 0, refused: 0, refusals: [], localRefused: 0,
    stale: 0, concurrentRecords: 0, markers: 0, markersLost: 0, markersExplained: 0, unexplained: [],
    emptyBumps: 0, reloads: 0, indexDrift: null, sides: 0, unlanded: [],
  };
  const markers = new Map(); // marker → { v, client, el }
  // With `trace`, the host's bytes at every version, and the first place a copy
  // that has caught up to a version holds anything else.
  const at = trace ? [source] : null;
  let firstSplit = null;
  const checkCopy = (c, how) => {
    if (!at || firstSplit || c.inflight) return;
    if (c.doc.source !== at[c.v]) firstSplit = { copy: c.client, v: c.v, how, source: c.doc.source };
  };
  let sent = 0;

  const { editsBy } = editsOf({ r, stats, maxOps, keepClean });
  function makeBatch(c) {
    const first = c.n;
    const ops = editsBy(c);
    if (!ops.length) return;
    const batch = `${c.client}-b${c.seq++}`;
    c.inflight = { batch, base: c.v, ops };
    const words = both ? [...new Set(ops.flatMap((o) => `${o.text ?? ''}${o.html ?? ''}`.match(MARK) ?? []))].filter((w) => w.startsWith(`Q${c.index}x`) && Number(w.slice(-6, -1)) >= first && c.doc.source.includes(w)) : null;
    net.push({ to: 'host', from: c.index, batch, base: c.v, ops, client: c.client, by: c.by, words });
    stats.opsSent += ops.length;
    sent += 1;
  }

  // ----------------------------------------------------- the host

  function serve(msg) {
    const concurrent = host.log.filter((e) => e.v > msg.base && e.client !== msg.client).map((e) => e.record);
    if (host.v > msg.base) stats.stale += 1;
    stats.concurrentRecords += concurrent.length;
    let result;
    try {
      result = (both ? rebaseBoth : rebaseBatch)(host.doc, msg.ops, { client: msg.client, by: msg.by, batch: msg.batch, concurrent });
    } catch (err) {
      stats.refused += 1;
      stats.refusals.push(`${msg.batch}: ${err.message}`);
      if (log) log(host.v, msg, null, err, concurrent);
      net.push({ to: msg.from, kind: 'refused' });
      return;
    }
    for (const d of result.dropped) stats.dropped[d.reason] = (stats.dropped[d.reason] ?? 0) + 1;
    stats.forks += result.forks.length;
    stats.lww += result.lww.length;
    stats.sides += result.sides?.length ?? 0;
    for (const w of msg.words ?? []) if (!host.doc.source.includes(w) && !split(host.doc.source, w)) stats.unlanded.push(`${w} in ${msg.batch}: ${JSON.stringify(msg.ops.map((o) => [o.type, o.id ?? o.parentId, (o.text ?? o.html ?? '').slice(0, 90)]))} ${JSON.stringify(result.dropped)} ${JSON.stringify(result.ops.map((o) => [o.type, o.id ?? o.parentId, (o.text ?? o.html ?? o.value ?? '').slice(0, 90)]))} ${JSON.stringify(concurrent.flatMap((r) => r.changes).filter((ch) => msg.ops.some((o) => [o.id, o.parentId].includes(ch.id) || ch.ids?.includes(o.id ?? o.parentId))).map((ch) => [ch.kind, ch.id, ch.parent, (ch.before ?? '').slice(0, 80)]))}`);
    const fixes = fixesFor(host.doc, result.fixIds);
    stats.fixes += fixes.length;
    stats.fixBytes += fixes.reduce((n, f) => n + f.html.length, 0);
    // A batch that applied nothing takes no version, unless it has fixes: then
    // it takes one with no ops, so the sender knows where they apply.
    const bump = result.ops.length > 0 || fixes.length > 0 || Boolean(result.reload);
    if (bump) {
      if (!result.ops.length) stats.emptyBumps += 1;
      host.v += 1;
      stats.versions += 1;
      if (at) at.push(host.doc.source);
      if (verify) {
        // The host's live index against a fresh parse of the same bytes.
        try {
          host.doc.verify();
        } catch (err) {
          stats.indexDrift ??= `v${host.v} after ${msg.batch}: ${err.message.slice(0, 200)}`;
        }
      }
      stats.opsCanonical += result.ops.length;
      host.log.push({ v: host.v, client: msg.client, base: msg.base, record: result.record, lww: result.lww, ops: result.ops });
      noteMarkers(result, msg);
      for (const c of fleet) {
        if (c.index !== msg.from) net.push({ to: c.index, kind: 'frame', v: host.v, ops: result.ops, client: msg.client });
      }
    }
    if (result.reload) stats.reloads += 1;
    net.push({ to: msg.from, kind: 'response', v: host.v, applied: bump, fixes, reload: result.reload ? host.doc.source : null });
    stats.batches += 1;
    if (log) log(host.v, msg, result, null, concurrent);
  }

  function noteMarkers(result, msg) {
    const src = host.doc.source;
    const ix = host.doc.index();
    for (const op of result.ops) {
      const text = op.text ?? op.html ?? (both ? op.value : '') ?? '';
      for (const m of text.match(MARK) ?? []) {
        if (markers.has(m)) continue;
        const at = src.indexOf(m);
        if (at < 0) continue; // put in and taken out within the batch
        // The innermost addressed element holding it (implied elements, like a
        // table's <tbody>, have no bytes of their own: look through them).
        let el = null;
        const holds = (n) => (n.loc ? ix.bring(n).s <= at && at < n.e : n.c.some(holds));
        let n = ix.root;
        for (;;) {
          if (n.loc) ix.bring(n);
          if (n.id !== null) el = n.id;
          const kid = n.c.find(holds);
          if (!kid) break;
          n = kid;
        }
        markers.set(m, { v: host.v, client: msg.client, el });
      }
    }
  }

  // ----------------------------------------------------- a copy's inbox

  function applyOps(c, ops) {
    try {
      c.doc.apply(ops);
    } catch {
      for (const op of ops) {
        try {
          c.doc.apply([op]);
        } catch {
          stats.copySkips += 1;
        }
      }
    }
  }

  function applyFixes(c, fixes) {
    if (!fixes.length) return;
    const doc = c.doc;
    const ix = doc.index();
    const ranges = [];
    for (const f of fixes) {
      const node = doc.node(f.id);
      if (!node?.loc) {
        stats.fixMissing += 1;
        (stats.missingFixes ??= []).push(`${f.id} for ${c.client} after v${c.v}`);
        continue;
      }
      ranges.push([node.s, node.e, f.html]);
    }
    ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    const keep = [];
    for (const rg of ranges) {
      const last = keep[keep.length - 1];
      if (last && rg[0] < last[1]) continue; // inside one already replaced
      keep.push(rg);
    }
    void ix;
    let src = doc.source;
    for (let i = keep.length - 1; i >= 0; i--) src = src.slice(0, keep[i][0]) + keep[i][2] + src.slice(keep[i][1]);
    doc.reset(src);
  }

  function drain(c) {
    for (;;) {
      const resp = c.response;
      if (resp && resp.kind === 'refused') {
        // What the page does on a refusal: fetch the whole document as it is now.
        c.doc.reset(host.doc.source);
        c.v = host.v;
        for (const v of [...c.inbox.keys()]) if (v <= c.v) c.inbox.delete(v);
        c.inflight = null;
        c.response = null;
        continue;
      }
      if (resp && (resp.applied ? resp.v === c.v + 1 : true)) {
        if (resp.reload != null) c.doc.reset(resp.reload);
        else applyFixes(c, resp.fixes);
        if (resp.applied) c.v = resp.v;
        c.inflight = null;
        c.response = null;
        if (resp.applied) checkCopy(c, 'response');
        continue;
      }
      const frame = c.inbox.get(c.v + 1);
      if (frame && !(resp?.applied && resp.v === c.v + 1)) {
        c.inbox.delete(frame.v);
        applyOps(c, frame.ops);
        c.v = frame.v;
        checkCopy(c, `frame from ${frame.client}`);
        continue;
      }
      break;
    }
  }

  function deliver(msg) {
    if (msg.to === 'host') return serve(msg);
    const c = fleet[msg.to];
    if (msg.kind === 'frame') {
      if (msg.v > c.v) c.inbox.set(msg.v, msg);
    } else c.response = msg;
    drain(c);
  }

  // ----------------------------------------------------- the run

  while (sent < batches || net.length) {
    const idle = fleet.filter((c) => !c.inflight);
    if (sent < batches && idle.length && (r.chance(0.35) || !net.length)) {
      makeBatch(r.pick(idle));
      continue;
    }
    if (!net.length) {
      // Every idle copy tried and made nothing; let one try again.
      if (sent < batches && idle.length) continue;
      break;
    }
    // Reordered delivery: any message, not the oldest. (The host still sees each
    // copy's batches in order: a copy has one in flight.)
    const at = r.chance(0.5) ? r.int(net.length) : r.int(Math.min(3, net.length));
    deliver(net.splice(at, 1)[0]);
  }

  // ----------------------------------------------------- the verdict

  const final = host.doc.source;
  const diverged = fleet.filter((c) => c.doc.source !== final || c.v !== host.v).map((c) => c.client);
  stats.stuck = fleet.filter((c) => c.v !== host.v).map((c) => `${c.client}@${c.v}/${host.v} inbox ${[...c.inbox.keys()].slice(0, 3)} resp ${c.response ? c.response.v + (c.response.applied ? "a" : "") : "-"}`);
  for (const [m, info] of markers) {
    stats.markers += 1;
    if (final.includes(m) || (both && split(final, m))) continue;
    stats.markersLost += 1;
    const explained = host.log.some((e) => {
      if (e.v <= info.v) return false;
      const saw = e.base >= info.v || e.client === info.client;
      const destroys = e.record.changes.some(
        (ch) => (both && ch.kind === 'attr' && ch.name === 'data-marble-both' && ch.id === info.el && e.client === info.client) || ((ch.kind === 'text' || ch.kind === 'inner' || ch.as === 'text' || ch.as === 'inner') && ch.id === info.el) || ch.ids?.includes(info.el),
      );
      if (!destroys) return false;
      return saw || e.lww.length > 0;
    });
    if (explained) stats.markersExplained += 1;
    else stats.unexplained.push({ marker: m, ...info });
  }
  return { stats, diverged, final, copies: fleet.map((c) => c.doc.source), firstSplit, at, log: host.log };
}
