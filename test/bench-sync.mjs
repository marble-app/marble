// rebaseBatch on big documents: a ten-op batch against fifty concurrent
// records, on a warm document of about 2 MB and about 11 MB.
//
//   node test/bench-sync.mjs            (targets: < 30 ms and < 100 ms)
//
// Three of the ten ops are on what the others touched (one of them a setInner,
// which forks), the rest elsewhere. The documents are the Design System page's body repeated with its ids made
// unique per copy, so they have the shape of a real drive page.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { engineStats, openDocument } from '../server/engine.js';
import { applyBatch, rebaseBatch, textOfElement } from '../server/sync.js';
import { rng } from './helpers/engine-docs.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = fs.readFileSync(path.join(here, 'fixtures/design-system.mrbl'), 'utf8');

function bigDoc(targetBytes) {
  const open = fixture.indexOf('>', fixture.indexOf('<body')) + 1;
  const close = fixture.lastIndexOf('</body>');
  const body = fixture.slice(open, close);
  const parts = [];
  let size = fixture.length;
  for (let k = 0; size < targetBytes; k++) {
    const copy = body.replace(/data-marble-id="([^"]+)"/g, (m, id) => `data-marble-id="${id}~${k}"`);
    parts.push(`<section data-marble-id="copy~${k}">${copy}</section>`);
    size += copy.length + 40;
  }
  return fixture.slice(0, open) + body + parts.join('\n') + fixture.slice(close);
}

function leaves(doc) {
  const ix = doc.index();
  const out = [];
  const stack = [ix.root];
  while (stack.length) {
    const n = stack.pop();
    if (n.id !== null && n.html && n.loc && n.es >= 0 && !n.c.length && !['style', 'script', 'title', 'head', 'html', 'body'].includes(n.tag)) out.push(n.id);
    for (const c of n.c) stack.push(c);
  }
  return out;
}

function randomBatch(r, doc, pool, n, tag) {
  const ops = [];
  for (let i = 0; i < n; i++) {
    const id = r.pick(pool);
    if (!doc.has(id)) continue;
    const kind = r.int(4);
    if (kind === 0) ops.push({ type: 'setText', id, text: `${textOfElement(doc, id)} ${tag}${i}` });
    else if (kind === 1) ops.push({ type: 'setAttr', id, name: 'data-x', value: `${tag}${i}` });
    else if (kind === 2) ops.push({ type: 'setAttr', id, name: 'data-view', value: `${tag}${i}`, look: true });
    else ops.push({ type: 'setAttr', id, name: 'title', value: `${tag}${i}` });
  }
  return ops;
}

function bench(label, source, target) {
  const doc = openDocument(source);
  let t = performance.now();
  doc.index();
  const parse = performance.now() - t;
  const pool = leaves(doc);
  const r = rng(42);
  const times = [];
  const seen = { ops: 0, forks: 0, fixes: 0, merged: 0 };
  for (let round = 0; round < 12; round++) {
    // Fifty batches by others since the incoming batch's base.
    const concurrent = [];
    for (let k = 0; k < 50; k++) {
      const ops = randomBatch(r, doc, pool, 1 + r.int(3), `o${round}-${k}-`);
      if (ops.length) concurrent.push(applyBatch(doc, ops, { client: `other${k % 5}`, by: 'person', batch: `o-${round}-${k}` }).record);
    }
    // Ten ops made on the old base, some on what the others touched.
    const ops = [];
    const touched = concurrent.flatMap((rec) => rec.changes.map((c) => c.id));
    for (let i = 0; i < 10; i++) {
      const id = i < 3 ? r.pick(touched) : r.pick(pool);
      if (i === 2) ops.push({ type: 'setInner', id, html: `<b>rewritten ${round}</b>` }); // forks against their edit
      else ops.push(i % 2 ? { type: 'setAttr', id, name: 'class', value: `m${round}` } : { type: 'setText', id, text: `${textOfElement(doc, id)} mine${round}-${i}` });
    }
    const parses = engineStats.parses;
    t = performance.now();
    const res = rebaseBatch(doc, ops, { client: 'me', by: 'person', batch: `me-${round}`, concurrent });
    const ms = performance.now() - t;
    if (process.env.BENCH_DEBUG) console.log(`    round ${round}: ${ms.toFixed(1)} ms, ${res.forks.length} forks, ${res.lww.length} lww, ${engineStats.parses - parses} parses`);
    if (round >= 2) times.push(ms); // the first rounds warm the JIT
    seen.ops += res.ops.length;
    seen.forks += res.forks.length;
    seen.fixes += res.fixIds.length;
    seen.merged += res.ops.filter((op, k) => op.type === 'setText' && op.text !== ops[k]?.text).length;
  }
  times.sort((a, b) => a - b);
  const med = times[times.length >> 1];
  const worst = times[times.length - 1];
  console.log(`  over 12 rounds: ${seen.ops} canonical ops, ${seen.forks} forks, ${seen.fixes} fixes`);
  console.log(`${label}: ${(source.length / 1e6).toFixed(1)} MB, first parse ${parse.toFixed(0)} ms; rebaseBatch median ${med.toFixed(1)} ms, worst ${worst.toFixed(1)} ms (target ${target} ms) ${med < target ? 'ok' : 'SLOW'}`);
  return med < target;
}

const ok = [bench('2 MB', bigDoc(2_000_000), 30), bench('11 MB', bigDoc(11_000_000), 100)].every(Boolean);
process.exitCode = ok ? 0 : 1;
