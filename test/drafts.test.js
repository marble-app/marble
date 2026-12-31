// People at random in one document, for a long time: editing, keeping versions
// to themselves, holding parts, sharing, taking in a piece, letting go. Whatever
// they do:
//
//   - every word anybody typed lands, and none is lost when a version is shared
//   - what a page is shown before something is taken in is what taking it in does
//   - nothing that is only true in somebody's own version gets into the document
//   - no name is on two elements, and no version is left over at the end
//
// MARBLE_SYNC_SCALE=10 runs ten times as many.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { dedupe } from './helpers/sync-sim.js';
import { rng, syntheticDoc } from './helpers/engine-docs.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marble-drafts-'));
process.env.MARBLE_APPS = dir; // read when the host's paths are
const { together } = await import('./helpers/drafts-sim.js');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const SEEDS = Math.round(24 * Number(process.env.MARBLE_SYNC_SCALE || 1));
test(`${SEEDS} seeded sessions of versions, held parts and sharing: every word lands and every preview is exact`, async () => {
  const warn = console.warn;
  console.warn = () => {};
  const all = {};
  try {
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const { wrong, stats } = await together({ seed, name: `doc${seed}`, source: dedupe(syntheticDoc(rng(seed * 7919), { sections: 4 })), people: 3 + (seed % 3) });
      assert.deepEqual(wrong, [], `seed ${seed}`);
      for (const [k, v] of Object.entries(stats)) all[k] = (all[k] ?? 0) + v;
    }
  } finally { console.warn = warn; }
  console.log(`drafts: ${JSON.stringify(all)}`);
  for (const k of ['drafted', 'opened', 'shared', 'pieces', 'sides']) assert.ok(all[k] > SEEDS / 3, `${k}: ${all[k]}`);
});

test('a host whose documents are in folders says where its notes and versions go', async () => {
  const { createDrafts } = await import('../server/drafts.js');
  const { createLedger } = await import('../server/ledger.js');
  const at = path.join(dir, 'elsewhere'), flat = (name) => name.split('/').join('%2F'), files = { logDir: () => at, noteName: flat, documentOf: (key) => key.split('~')[0], appPath: (key) => path.join(at, 'own', `${flat(key)}.mrbl`) };
  const name = 'Work/Notes 2026/plan', ledger = createLedger({ files }), text = new Map([[name, '<!doctype html><html data-marble-id="r"><body data-marble-id="b"><p data-marble-id="p">One</p></body></html>']]);
  const take = async (key) => ({ source: text.get(key) ?? null, v: text.has(key) ? (await ledger.of(key)).v : 0 });
  const write = async (key, html) => { text.set(key, html); if (key.includes('~')) fs.writeFileSync(files.appPath(key), html); };
  const drafts = createDrafts({ ledger, take, write, checkpoint: async () => {}, heard: () => {}, changed: () => {}, files });
  await ledger.begin(name, text.get(name), 0);
  const d = await drafts.open(name, { me: 'a', kind: 'mine' });
  await drafts.edit(d, [{ type: 'setText', id: 'p', text: 'Two' }], { client: 'c', me: 'a', who: null, by: 'person', batch: 'b1', base: 0, note: null, change: null, back: null, unseen: null });
  assert.match(text.get(name), />One</);
  assert.deepEqual(fs.readdirSync(at).sort(), [`${flat(d.key)}.batches.jsonl`, `${flat(name)}.batches.jsonl`, `${flat(name)}.together.json`, 'own'].sort());
  await drafts.share(d);
  assert.match(text.get(name), />Two</);
  assert.deepEqual(fs.readdirSync(at).sort(), [`${flat(name)}.batches.jsonl`, `${flat(name)}.together.json`, 'own'].sort());
  assert.deepEqual(fs.readdirSync(path.join(at, 'own')), []);
  assert.ok(!fs.existsSync(path.join(dir, '.marble', 'Work')), 'and nothing where this package keeps its own');
});
