// Several people in one document, some of them in versions of their own and some
// holding parts, making random edits; and what has to be true whatever they do.
// The module is the host's own (server/drafts.js) over a ledger on disk; only
// the files are in memory.

import { readBoth, rebaseBoth } from '../../server/both.js';
import { createDrafts } from '../../server/drafts.js';
import { openDocument } from '../../server/engine.js';
import { createLedger } from '../../server/ledger.js';
import { rng } from './engine-docs.js';
import { editsOf } from './sync-sim.js';

const WORD = /Q\d+x\d{5}Z/g;
const ids = (source) => [...source.matchAll(/data-marble-id="([^"]+)"/g)].map((m) => m[1]);
const plainIds = (source) => ids(source.replace(/\sdata-marble-both="[^"]*"/g, ''));
const split = (text, word) => text.includes(word) || text.replace(/ ?Q\d+x[0-9a-z]+Z ?/g, (w) => (w.includes(word) ? w : '')).includes(word);

export async function together({ seed, name, source, people = 4, rounds = 120 }) {
  const r = rng(seed), files = new Map([[name, source]]);
  const ledger = createLedger();
  const wrong = [], stats = { localRefused: 0, batches: 0, drafted: 0, opened: 0, shared: 0, pieces: 0, dropped: 0, sides: 0, held: 0, words: 0 };
  const take = async (key) => ({ source: files.get(key) ?? null, v: files.has(key) ? (await ledger.of(key)).v : 0 });
  const drafts = createDrafts({ ledger, take, write: async (key, text) => { files.set(key, text); }, checkpoint: async () => {}, heard: () => {}, changed: () => {} });
  await ledger.begin(name, source, 0);
  const { editsBy } = editsOf({ r, stats, maxOps: 3 });
  const folk = Array.from({ length: people }, (_, index) => ({ index, me: `p${index}`, client: `c${index}`, n: 0, key: name, v: 0, base: source, doc: null }));
  const check = (what, ok, more = '') => { if (!ok) wrong.push(`${what} ${more}`.slice(0, 900)); };

  // A page reads what it is looking at; a page now and then is behind.
  const read = async (p) => { const d = await drafts.mineOf(name, p.me); p.key = d ? d.key : name; const at = await take(p.key); p.v = at.v; p.doc = openDocument(at.source); p.base = at.source; };
  const lostTo = (before, after, words) => words.filter((w) => before.includes(w) && !split(after, w));

  async function post(p) {
    p.doc = openDocument(p.base);
    const ops = editsBy(p);
    if (!ops.length) return;
    const batch = `${p.client}-${stats.batches += 1}`;
    const minted = [...new Set(JSON.stringify(ops).match(WORD) ?? [])].filter((w) => w.startsWith(`Q${p.index}x`) && p.doc.source.includes(w) && !p.base.includes(w));
    stats.words += minted.length;
    const ask = { client: p.client, me: p.me, who: p.me, by: 'person', batch, note: null, change: null, back: null, unseen: null };
    const d = p.key === name ? null : await drafts.draftOf(p.key);
    let dropped;
    if (d) {
      const { next } = await drafts.edit(d, ops, { ...ask, base: p.v });
      dropped = next.dropped;
    } else {
      const was = p.key === name ? null : await drafts.closedAs(p.key);
      const base = was ? was.v : p.v;
      const missed = async () => {
        const past = { concurrent: await ledger.missed(name, base, p.client), own: await ledger.own(name, base, p.client) };
        if (was) { const a = await drafts.after(was); past.own.names = { ...a.names, ...past.own.names }; past.own.aside = { ...a.aside, ...past.own.aside }; }
        return past;
      };
      const to = await drafts.divert(name, ops, ask, missed);
      if (to) {
        stats.drafted += 1;
        dropped = to.dropped;
      } else {
        const doc = openDocument((await take(name)).source), next = rebaseBoth(doc, ops, { ...ask, ...(await missed()) });
        dropped = next.dropped;
        stats.sides += next.sides.length;
        await ledger.landed(name, { ...ask, source: next.source, ops: next.ops, record: next.record, own: next.own }, async () => { files.set(name, next.source); });
        await drafts.catchUpAll(name);
      }
    }
    const lost = minted.filter((w) => ![...files.values()].some((f) => split(f, w)));
    check('a word never landed', !lost.length, `${lost} ${batch} ${JSON.stringify(ops)} ${JSON.stringify(dropped)}`);
  }

  async function land(d, how, only) {
    const copy = files.get(d.key), before = files.get(name);
    const own = [...new Set(copy.replace(/\sdata-marble-both="[^"]*"/g, '').match(WORD) ?? [])];
    const plan = only || how === 'take' ? await drafts.plan(d, only) : null;
    const did = how === 'take' ? await drafts.takeIn(d, only) : await drafts.share(d);
    stats.sides += did.sides?.length ?? 0;
    const after = files.get(name);
    if (plan) {
      const twin = openDocument(before);
      if (plan.ops.length) twin.apply(plan.ops);
      check('what was shown is not what it did', twin.source === after, `${d.id} ${how}`);
    }
    // Everything its writer was looking at in it is in the document, or still in
    // what is left of it.
    const rest = files.get(d.key) ?? '';
    const lost = own.filter((w) => !split(after, w) && !split(rest, w));
    check('a word was lost on the way', !lost.length, `${lost} ${d.id} ${how}`);
  }

  for (let i = 0; i < rounds; i += 1) {
    const p = r.pick(folk), roll = r.int(100), s = await drafts.of(name), mine = await drafts.mineOf(name, p.me);
    if (roll < 74) { if (r.chance(0.7)) await read(p); await post(p); await read(p); }
    else if (roll < 79 && !mine) { await drafts.open(name, { me: p.me, who: p.me, kind: 'mine' }); stats.opened += 1; await read(p); }
    else if (roll < 86) {
      const doc = openDocument(files.get(name)), all = [...new Set(plainIds(doc.source))].filter((id) => doc.has(id) && !['html', 'head', 'body'].includes(doc.node(id).tag));
      if (all.length) { await drafts.hold(name, { me: p.me, who: p.me, ids: [r.pick(all)] }); stats.held += 1; }
    } else if (roll < 89) { const a = s.areas.find((x) => x.me === p.me); if (a) await drafts.release(name, a.id); }
    else if (roll < 94 && mine) { stats.shared += 1; await land(mine, 'share'); await read(p); }
    else if (roll < 98 && s.drafts.length) { const d = r.pick(s.drafts), all = await drafts.pieces(d); if (all.length) { stats.pieces += 1; await land(d, 'take', [r.pick(all).id]); } }
    else if (mine && r.chance(0.3)) { await drafts.close(name, mine, 'dropped'); stats.dropped += 1; await read(p); }
    const now = files.get(name);
    check('something only true in a copy is in the document', !/&quot;client&quot;:&quot;everyone&quot;/.test(now), String(i));
    const seen = plainIds(now);
    check('one name on two elements', new Set(seen).size === seen.length, `${i} ${seen.filter((x, k) => seen.indexOf(x) !== k)}`);
    if (wrong.length) break;
  }
  if (!wrong.length) {
    for (const a of [...(await drafts.of(name)).areas]) await drafts.release(name, a.id);
    for (const d of [...(await drafts.of(name)).drafts]) await land(d, 'share');
    check('a version was left over', !(await drafts.of(name)).drafts.length);
  }
  return { wrong, stats, final: files.get(name), choices: ids(files.get(name)).length, both: readBoth };
}
