// Convergence: N copies editing one document at once through a host that
// orders their batches with rebaseBatch (test/helpers/sync-sim.js).
//
// Each run: 3–5 copies of a real drive page (the Design System fixture) or a
// synthetic one carrying the awkward parts of HTML, random batches of every op
// kind (looks included) made on stale bases, every message delivered out of
// order. At the end every copy holds the host's bytes exactly, every word any
// batch put in is still there unless a writer who had seen it took it out or a
// documented rule dropped or overrode it, nothing was refused, and the same seed
// gives the same run.
//
// MARBLE_SYNC_SCALE=10 runs ten times as many seeds (and longer runs).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { dedupe, simulate } from './helpers/sync-sim.js';
import { rng, syntheticDoc } from './helpers/engine-docs.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const design = fs.readFileSync(path.join(here, 'fixtures/design-system.mrbl'), 'utf8');
const SCALE = Number(process.env.MARBLE_SYNC_SCALE || 1);
const SEEDS = Math.round(36 * SCALE);
const BATCHES = 250;

function setup(seed) {
  const r = rng(seed * 7919);
  const source = seed % 5 === 0 ? design : dedupe(syntheticDoc(r, { sections: 4 + r.int(8) }));
  return { seed, source, copies: 3 + (seed % 3), batches: BATCHES };
}

test(`${SEEDS} seeded runs converge byte for byte and lose no acknowledged word`, () => {
  const warn = console.warn;
  console.warn = () => {}; // the guard's "large replacement" notes
  const total = {};
  const add = (k, v) => (total[k] = (total[k] ?? 0) + v);
  const t0 = Date.now();
  try {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const { stats, diverged, final, copies } = simulate({ ...setup(seed), verify: seed % 3 === 0 });
      assert.equal(stats.indexDrift, null, `seed ${seed}: the host's index drifted from its bytes`);
      assert.deepEqual(diverged, [], `seed ${seed}: copies ${diverged.join(', ')} differ from the host`);
      for (const c of copies) assert.equal(c, final);
      assert.deepEqual(stats.unexplained, [], `seed ${seed}: acknowledged words lost`);
      assert.deepEqual(stats.refusals, [], `seed ${seed}: refused batches`);
      assert.equal(stats.fixMissing, 0, `seed ${seed}: a fix named an element the sender lacks`);
      for (const k of ['batches', 'versions', 'opsSent', 'opsCanonical', 'stale', 'forks', 'lww', 'fixes', 'fixBytes', 'reloads', 'emptyBumps', 'copySkips', 'markers', 'markersLost', 'markersExplained']) add(k, stats[k]);
      for (const [k, v] of Object.entries(stats.dropped)) add(`dropped:${k}`, v);
    }
  } finally {
    console.warn = warn;
  }
  console.log(`convergence: ${SEEDS} runs in ${((Date.now() - t0) / 1000).toFixed(1)} s`, JSON.stringify(total));
});

test('a document that starts unclean converges too (every op on the slow path)', () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    for (const seed of [11, 12]) {
      const r = rng(seed);
      const source = dedupe(syntheticDoc(r, { sections: 3, unclean: true }));
      const { stats, diverged } = simulate({ seed, source, copies: 3, batches: 40, keepClean: false });
      assert.deepEqual(diverged, []);
      assert.deepEqual(stats.unexplained, []);
      assert.deepEqual(stats.refusals, []);
    }
  } finally {
    console.warn = warn;
  }
});

test('a run reproduces from its seed', () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    for (const seed of [3, 5]) {
      const a = simulate(setup(seed));
      const b = simulate(setup(seed));
      assert.equal(a.final, b.final);
      assert.deepEqual(a.stats, b.stats);
    }
  } finally {
    console.warn = warn;
  }
});
