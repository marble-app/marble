// Several people, a second tab of one of them and an agent, all at one document
// at once, doing whatever a page lets them do. However it goes: every page ends
// as the file is, no word anybody typed is lost, nobody's keys land anywhere but
// where they are writing, and every choice left open can be made.
//
// MARBLE_SYNC_SCALE=5 runs five times as long. MARBLE_SESSION=<seed> runs one.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readBoth } from '../server/both.js';
import { examine } from '../scripts/doctor.js';
import { check } from '../lib/records/node.js';
import { rng } from './helpers/engine-docs.js';
import { sleep, startHost, until, writer } from './helpers/host.js';
import { close, person, saved, starter } from './helpers/tabs.js';

let host;
const who = {};
before(async () => { host = await startHost(); for (const n of ['Ada', 'Ben', 'Cai']) who[n] = await person(host, n); });
after(async () => { await close(); await host?.end(); });

const ROUNDS = Math.round(14 * Number(process.env.MARBLE_SYNC_SCALE || 1));
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// One thing a person does, with the keyboard and the pointer.
async function act(page, r, word, typed) {
  const pick = (list) => list[Math.floor(r() * list.length)];
  const visible = async (sel) => { const all = await page.locator(sel).all(), out = []; for (const l of all) if (await l.isVisible().catch(() => false)) out.push(l); return out; };
  const kind = pick(['type', 'type', 'type', 'value', 'value', 'select', 'press', 'remove', 'undo']);
  try {
    if (kind === 'type') {
      const f = pick(await visible('[contenteditable="true"], [contenteditable="plaintext-only"]')); if (!f) return null;
      const id = await f.evaluate((e) => e.closest('[data-marble-id]').dataset.marbleId);
      await f.click({ timeout: 1500 });
      await page.keyboard.press(pick(['End', 'Home']));
      if (!await page.evaluate((i) => document.activeElement?.closest?.('[data-marble-id]')?.dataset.marbleId === i || document.activeElement?.contains(marble.byId(i)), id)) return null;
      typed.push({ word, id, was: await f.evaluate((e) => e.textContent) });
      await page.keyboard.type(` ${word} `, { delay: 15 });
      // Whoever else is at it, these keys went where the caret was.
      const at = await page.evaluate((w) => (document.activeElement?.textContent ?? '').includes(w), word);
      return { kind, id, word, strayed: at ? null : await page.evaluate(() => `${document.activeElement?.outerHTML?.slice(0, 300)}`) };
    }
    if (kind === 'value') {
      const f = pick(await visible('input[type="number"], input[type="text"], input:not([type])')); if (!f) return null;
      await f.fill(String(1 + Math.floor(r() * 90)), { timeout: 1500 }); await f.press('Tab'); return { kind };
    }
    if (kind === 'select') {
      const f = pick(await visible('select')); if (!f) return null;
      const opts = await f.locator('option').evaluateAll((o) => o.map((x) => x.value)); await f.selectOption(pick(opts), { timeout: 1500 }); return { kind };
    }
    if (kind === 'press') {
      const f = pick(await visible('input[type="checkbox"], [data-marble-do^="toggle"], [data-marble-do^="set"], [data-marble-do^="add"]')); if (!f) return null;
      await f.click({ timeout: 1500 }); return { kind };
    }
    if (kind === 'remove' && r() < 0.5) {
      const f = pick(await visible('[data-marble-do^="remove"]')); if (!f) return null;
      await f.click({ timeout: 1500 }); return { kind };
    }
    if (kind === 'undo' && r() < 0.5) { await page.keyboard.press('Escape'); await page.evaluate(() => document.activeElement?.blur?.()); await page.keyboard.press('Control+z'); return { kind }; }
  } catch (e) { if (!/Timeout|not attached|detached|not visible|not stable|intercepts|not enabled|did not find/i.test(e.message)) throw e; }
  return null;
}

const SEEDS = { bills: 11, groceries: 23, jobs: 37, day: 41, recipe: 53, savings: 67 };
for (const [which, base] of Object.entries(SEEDS)) {
  test(`${which}: three people, a second tab and an agent at once end up with one page, and no word is lost`, { timeout: 100000 }, async () => {
    const seed = Number(process.env.MARBLE_SESSION || base), app = `session-${which}`;
    await starter(host, app, which);
    const pages = await Promise.all([who.Ada, who.Ada, who.Ben, who.Cai].map((p) => p.tab(app)));
    const claude = writer(host, app, 'claude', { who: null, by: 'agent:claude' });
    const rs = [...pages, 0].map((_, i) => { const g = rng(seed * 100 + i); return typeof g === 'function' ? g : () => g.next(); }), typed = [], undone = new Set();
    const strayed = [], did = {};
    for (let round = 0; round < ROUNDS; round += 1) {
      const got = await Promise.all([
        ...pages.map((p, i) => act(p, rs[i], `w${i}x${round}`, typed)),
        (async () => {
          if (rs[4]() < 0.5) return null;
          await claude.read();
          const src = await (await fetch(`${host.url}/source?app=${app}`)).text();
          // An agent takes a record and changes one of its values, or its words.
          const nums = [...src.matchAll(/<li [^>]*data-marble-id="([^"]+)"[^>]* (data-(?:amount|price|cost|qty|minutes|saved|goal))="(\d+)"/g)];
          const m = nums[Math.floor(rs[4]() * nums.length)]; if (!m) return null;
          await claude.post({ type: 'setAttr', id: m[1], name: m[2], value: String(Number(m[3]) + 1) }).catch((e) => { if (!/no element|not found|gone/i.test(e.message)) throw e; });
          return { kind: 'agent' };
        })(),
      ]);
      got.forEach((g, i) => { if (!g) return; did[g.kind] = (did[g.kind] ?? 0) + 1; if (process.env.MARBLE_SESSION) console.log(round, i, JSON.stringify(g)); if (g.strayed) strayed.push(g); if (g.kind === 'undo') undone.add(i); });
    }
    for (const p of pages) await p.evaluate(() => document.activeElement?.blur?.());
    await Promise.all(pages.map(saved));
    const settled = async () => {
      const v = await Promise.all(pages.map((p) => p.evaluate(() => marble.source.text?.() ?? marble.source.outer(document.documentElement))));
      return v.every((x) => x === v[0]) ? v[0] : null;
    };
    await until(settled, { within: 6000, says: 'every page the same as the others' }).catch(async (e) => {
      const v = await Promise.all(pages.map((p) => p.evaluate(() => marble.source.outer(document.documentElement))));
      const o = v.find((x) => x !== v[0]); let i = 0; while (v[0][i] === o[i]) i += 1;
      throw new Error(`${e.message}\n${v[0].slice(i - 200, i + 200)}\n-----\n${o.slice(i - 200, i + 200)}`);
    });
    const file = await host.read(app);
    // What nobody took back is in the file: in the page, or kept beside it.
    // (Two people's words can meet inside one, so letters are what is counted.)
    const said = decode(file);
    const lost = typed.filter(({ word }) => !undone.has(Number(word[1])) && !said.includes(word));
    const removed = await (await fetch(`${host.url}/history?app=${app}`)).text().catch(() => '');
    const really = lost.filter(({ word }) => !removed.includes(word));
    assert.deepEqual(really, [], `${which} ${seed}: lost ${JSON.stringify(did)}\n${really.map(({ id }) => file.match(new RegExp(`<[^>]*data-marble-id="${id}"[^>]*>[^<]*`))?.[0] ?? `no ${id}`).join('\n')}`);
    assert.deepEqual(strayed, [], 'keys that landed somewhere else');
    assert.deepEqual(examine('x.mrbl', file).filter((f) => f.level === 'error'), []);
    assert.deepEqual(check(file).errors, []);
    // Every choice left open can be made, by anybody, and is then made for all.
    let left = 0;
    for (let i = 0; i < 40; i += 1) {
      const open = await pages[2].evaluate(() => [...document.querySelectorAll('[data-marble-both]')].map((e) => ({ id: e.dataset.marbleId, of: JSON.parse(e.getAttribute('data-marble-both'))[0]?.of })));
      if (!open.length) break;
      left = open.length;
      await pages[2].evaluate(({ id, of, how }) => { const el = marble.byId(id), one = marbleRecords.people.readBoth(el).find((x) => x.of === of); const ops = marbleRecords.people.opsOf(el, one, how); for (const op of [ops].flat()) { marble.apply(op); marble.op(op); } }, { ...open[0], how: ['take', 'keep', 'both'][i % (open[0].of === 'words' ? 3 : 2)] });
      await saved(pages[2]);
      await until(async () => !(readBoth(await pages[0].evaluate((id) => marble.byId(id)?.getAttribute('data-marble-both') ?? null, open[0].id)).some((x) => x.of === open[0].of)), { says: `the choice about ${open[0].of} made for everybody` }).catch(() => {});
    }
    await Promise.all(pages.map(saved));
    await until(settled, { within: 6000, says: 'every page the same after choosing' });
    assert.equal((await host.read(app)).includes('data-marble-both='), false, `${left} choices could not be made`);
    console.log(`${which}: ${JSON.stringify(did)}, ${typed.length} words`);
    for (const p of pages) await p.close();
    assert.deepEqual(Object.values(who).flatMap((p) => p.errors.splice(0)).filter((e) => !/WebSocket|ws:\/\//.test(e)), []);
  });
}
