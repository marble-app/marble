// The host. Serves a .mrbl document as the page, injects the carrier, applies
// ops to the file on disk, and tells the page when the file changed underneath
// it. The document itself never names this server.
//
// What it deliberately does not inject is any affordance. A document carries
// its own, so that two hosts render the same file identically — which is why
// lib/ has no route and never will.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { applyOps } from './patcher.js';
import { changesOf, planTakeBack } from './changes.js';
import { createTouched, diffSources, idsOfOps, mergeOps, mergeWrite } from './collab.js';
import { rebaseBoth, nameOfAgent } from './both.js';
import { createDrafts } from './drafts.js';
import { createLedger, frameOf, settleFixes, shaOf } from './ledger.js';
import { openDocument } from './engine.js';
import { applyBatch, rebaseBatch } from './sync.js';
import { resolveIntent } from './intent.js';
import {
  bytesOf,
  checkpoint,
  listCheckpoints,
  prune,
  readCheckpoint,
  writeAtomic,
} from './history.js';
import { ROOT, appPath, appsDir, displayPath, documentOf, exists, isValidKey, isValidName, logDir } from './paths.js';
import { chooseProvider, loadProvider } from './providers/index.js';
import { safeIds } from '../lib/records/merge.js';
import { canon, namedOps, reidentify } from './reidentify.js';
import { authorOf, planRewind, versionAt, versionsOf } from './versions.js';

const WANTED_PORT = Number(process.env.PORT) || 4321;
// Asking for a port by name means that port. Not asking means "somewhere I can
// reach it", so a busy 4321 should cost nothing — a host left running in another
// tab, or a browser helper squatting the port, is the ordinary way starting this
// fails, and it is not worth a stack trace and a second command.
const PORT_IS_EXPLICIT = Boolean(process.env.PORT);
const PORT_ATTEMPTS = 20;
// Reassigned as ports are tried. Everything that prints the address reads this
// rather than WANTED_PORT, or the URL would name a port nothing is listening on.
let PORT = WANTED_PORT;
const DEFAULT_APP = process.env.MARBLE_APP || 'paper';
const HOME_APP = process.env.MARBLE_HOME || 'home';

// Writes are serialized per document, and each has a number (server/ledger.js).
// `lastKnown` holds the last content this host is sure about. A file that says
// something else was changed by somebody who did not come through here, and what
// it said before is the state you want back when an agent rewrites more of the
// file than it meant to.
const writeQueues = new Map();
const lastKnown = new Map();
const ledger = createLedger();
const touched = createTouched();
const listeners = new Map();

// A document and everybody's own versions of it take turns together, because a
// change to one is a change to the others.
function enqueue(key, task) {
  const name = documentOf(key);
  const next = (writeQueues.get(name) ?? Promise.resolve()).then(task, task);
  writeQueues.set(name, next.catch(() => {}));
  return next;
}

// Somebody's own version of a document, and the parts of it they are holding.
const drafts = createDrafts({
  ledger,
  take: (key) => take(key),
  write: (key, source, was) => save(key, source, was),
  checkpoint: (name, source, by) => checkpoint(name, source, { label: 'shared', by }).catch((err) => console.error(`[marble] could not checkpoint ${name}: ${err.message}`)),
  heard: (key, entry) => broadcast(key, entry),
  changed: (name, soon) => tellTogether(name, soon),
});
async function save(key, source, was = null) {
  lastKnown.set(key, source);
  try { await writeAtomic(appPath(key), source); } catch (err) { if (was === null) lastKnown.delete(key); else lastKnown.set(key, was); throw err; }
}
// Who holds what and who has a version of their own, for every page of the
// document. Typing in a copy changes it many times a second; the news waits.
const told = new Map();
function tellTogether(name, soon = false) {
  if (soon && told.has(name)) return;
  clearTimeout(told.get(name));
  told.set(name, setTimeout(() => {
    told.delete(name);
    enqueue(name, () => drafts.state(name)).then((state) => {
      for (const [key, set] of listeners) if (documentOf(key) === name) for (const l of set) l.res.write(`event: together\ndata: ${JSON.stringify(seenBy(state, l.me))}\n\n`);
    }).catch((err) => console.error(`[marble] ${name}: ${err.message}`));
  }, soon ? 400 : 0));
}
// The id a browser keeps for itself says whose edits are whose, so nobody else is
// told it: each page hears which of the things on the list are its own.
const seenBy = (state, me) => {
  const one = ({ me: whose, ...x }) => ({ ...x, mine: whose === me });
  return { ...state, areas: state.areas.map(one), drafts: state.drafts.map(one) };
};
const isHere = (name, me) => [...listeners].some(([key, set]) => documentOf(key) === name && [...set].some((l) => l.me === me));

// What nobody is there to do: offer what somebody left behind in a held part,
// and let go of a part whose holder has gone.
const TICK = Number(process.env.MARBLE_TOGETHER_TICK) || 1000;
const AWAY = { offer: 3 * TICK, part: 120 * TICK, agent: 600 * TICK };
const goneSince = new Map();
setInterval(() => {
  for (const name of new Set([...drafts.names()])) {
    enqueue(name, async () => {
      const s = await drafts.of(name), now = Date.now();
      for (const d of [...s.drafts]) if (d.kind === 'area' && !d.offered && !d.kept && !d.left && now - d.touched > AWAY.offer && !isHere(name, d.me)) await drafts.offer(d);
      for (const a of [...s.areas]) {
        if (isHere(name, a.me)) { goneSince.delete(a.id); continue; }
        if (!goneSince.has(a.id)) goneSince.set(a.id, now);
        if (now - goneSince.get(a.id) > (a.by === 'person' ? AWAY.part : AWAY.agent)) { goneSince.delete(a.id); await drafts.release(name, a.id); }
      }
    }).catch((err) => console.error(`[marble] ${name}: ${err.message}`));
  }
}, TICK).unref();

function injectCarrier(html, name, v) {
  // The carrier, and after it the vocabulary reader. Serving a *reader* is not
  // serving an affordance: it wires nothing and writes nothing, it only answers
  // what the attributes in this file already say. A document that declares none
  // of them gets null for every question, which is the true answer.
  const tags = [
    `<script src="/runtime/marble.js" data-marble-app="${name}" data-marble-transient></script>`,
    '<script src="/runtime/affords.js" data-marble-transient></script>',
  ].join('\n');
  // The number these bytes have, that this host's streams are plain events, how
  // often (ms) typing may be sent, and that it keeps both sides of a clash,
  // private versions and held parts.
  const meta = `<meta name="marble-version" content="${v}" data-marble-streams="events" data-marble-live="70" data-marble-together data-marble-transient>`;
  const top = html.match(/<head\b[^>]*>/i) || html.match(/<html\b[^>]*>/i) || html.match(/<!doctype[^>]*>/i);
  const at = top ? top.index + top[0].length : 0;
  html = html.slice(0, at) + meta + html.slice(at);
  return html.includes('</body>')
    ? html.replace(/<\/body>/i, () => `${tags}\n</body>`)
    : html + tags;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

const json = (res, status, obj) =>
  send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json' });

async function readBody(req, limit = 5 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('request body too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// `except` is a client id, not a connection: the tab that filed the ops already
// moved its own DOM, and reconciling it against the file it just wrote is how a
// gesture ends up fighting itself mid-drag. Every other tab is showing a document
// that has moved underneath it and has to be told.
function broadcast(name, entry) {
  for (const listener of listeners.get(name) ?? []) if (!entry.client || listener.id !== entry.client) listener.res.write(sse(frameOf(entry, listener.me)));
}
const sse = (frame) => `id: ${frame.v}\nevent: batch\ndata: ${JSON.stringify(frame)}\n\n`;

function broadcastPresence(key, data, { except = null, me = null } = {}) {
  const name = documentOf(key);
  for (const [k, set] of listeners) if (documentOf(k) === name) for (const listener of set) {
    if (except && listener.id === except) continue;
    listener.res.write(`event: presence\ndata: ${JSON.stringify(me === null ? data : { ...data, mine: listener.me === me })}\n\n`);
  }
}

// Every op is kept with when it landed and who it is from, which is what makes
// the authorship of one element answerable later (server/versions.js).
async function logOps(name, ops, by = null) {
  if (!ops?.length) return;
  await fsp.mkdir(logDir(), { recursive: true });
  const lines = ops.map((op) => JSON.stringify({ t: Date.now(), ...(by ? { by } : {}), ...op })).join('\n');
  await fsp.appendFile(path.join(logDir(), `${name}.ops.jsonl`), `${lines}\n`);
}

// Every AI-touched node points back into this file, which is what makes a
// change traceable to the sentence that caused it — and reversible.
async function logIntent(name, entry) {
  await fsp.mkdir(logDir(), { recursive: true });
  await fsp.appendFile(
    path.join(logDir(), `${name}.intents.jsonl`),
    `${JSON.stringify(entry)}\n`,
  );
}

// One question, asked and recorded. A refusal is written down too: what the checks
// caught used to reach the person and nothing else, so there was no record of what
// the model gets wrong and therefore nothing to improve against.
async function runIntent(name, request, onEvent, signal) {
  const source = await fsp.readFile(appPath(name), 'utf8');
  const provider = await loadProvider(request.provider);

  const started = Date.now();
  const id = crypto.randomUUID().slice(0, 8);
  const asked = {
    id,
    kind: request.kind,
    targets: request.targets,
    gesture: request.gesture ?? null,
    instruction: request.instruction ?? null,
  };

  try {
    const result = await resolveIntent({ source, request, provider, onEvent, signal });

    await logIntent(name, {
      t: Date.now(),
      ...asked,
      ms: Date.now() - started,
      provider: result.provider,
      status: 'ok',
      // What the model got wrong and then put right, and what was mended for it
      // without being asked. Both are the measurement.
      attempts: result.attempts,
      refused: result.refused,
      repaired: result.repaired,
      warnings: result.warnings,
      note: result.note,
      ops: result.ops,
    });

    console.log(
      `[marble] intent ${id} — ${request.kind} on ${request.targets.length} target(s)` +
        ` → ${result.ops.length} op(s) in ${Date.now() - started}ms` +
        (result.repaired ? `, ${result.repaired} id(s) minted` : '') +
        (result.attempts > 1 ? `, after one re-ask` : ''),
    );

    return { ok: true, id, note: result.note, ops: result.ops };
  } catch (err) {
    await logIntent(name, {
      t: Date.now(),
      ...asked,
      ms: Date.now() - started,
      provider: provider.name,
      status: 'refused',
      error: err.message,
    });
    console.error(`[marble] intent ${id} refused — ${err.message}`);
    throw err;
  }
}

// The zoom fast path. Unlike an intent, the answer is words rather than ops:
// the document composes the ops itself from the finished text, so nothing here
// is validated beyond arriving. What makes it fast is what it leaves out — no
// source slices, no thinking budget, and no JSON envelope that has to finish
// before the first word can be shown. Every word is streamed as it exists,
// which is what lets a page grow the text under a gesture in progress.
async function runZoom(name, request, onEvent, signal) {
  const provider = await loadProvider(request.provider);
  if (!provider.completeText) {
    throw new Error(`provider "${provider.name}" has no text fast path`);
  }

  const phrase = typeof request.phrase === 'string' ? request.phrase.trim() : '';
  const paragraph = typeof request.paragraph === 'string' ? request.paragraph.trim() : '';
  const from = Number(request.from);
  const to = Number(request.to);
  if (!phrase) throw new Error('zoom needs the phrase');
  if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) {
    throw new Error('zoom needs two distinct integer levels');
  }

  const zoomIn = to > from;
  // A pinch that settled on a size sends it along; the level alone is the
  // coarser fallback for a plain button press.
  const words = Number.isInteger(Number(request.words)) && Number(request.words) > 0
    ? Number(request.words)
    : null;
  const system =
    'You adjust how compressed or expanded a phrase is. Levels run from negative (terser) through 0 (the original) to positive (fuller). ' +
    'Answer with the rewritten phrase only — no quotes, no preamble, no commentary, no trailing punctuation the original does not have. ' +
    'The phrase sits mid-sentence, so the rewrite must be grammatical in exactly that position, keeping the original casing of its first word.';
  const wish = words
    ? `Aim for roughly ${words} words — the person sized this by hand — ${zoomIn ? 'adding concrete specifics rather than padding' : 'keeping only what is load-bearing'}.`
    : zoomIn
      ? `Expand it to roughly ${to >= 2 ? 'three times' : 'twice'} its current length, adding concrete specifics rather than padding.`
      : `Compress it to ${to <= -2 ? 'its bare point, a few words' : 'roughly half its current length, keeping only what is load-bearing'}.`;
  const user =
    `The phrase, currently at level z${from}:\n\n  ${phrase}\n\n` +
    `It appears inside this paragraph:\n\n  ${paragraph || phrase}\n\n` +
    `Rewrite the phrase at level z${to}. ${wish}`;

  const started = Date.now();
  const id = crypto.randomUUID().slice(0, 8);
  try {
    const text = (await provider.completeText({ system, user, onEvent, signal })).trim();
    if (!text) throw new Error('the model answered with nothing');

    await logIntent(name, {
      t: Date.now(),
      id,
      kind: 'zoom',
      from,
      to,
      words,
      ms: Date.now() - started,
      provider: provider.name,
      status: 'ok',
      phrase,
      text,
    });
    console.log(`[marble] zoom ${id} — z${from}→z${to} in ${Date.now() - started}ms`);
    return { ok: true, id, text };
  } catch (err) {
    await logIntent(name, {
      t: Date.now(),
      id,
      kind: 'zoom',
      from,
      to,
      ms: Date.now() - started,
      provider: provider.name,
      status: 'refused',
      error: err.message,
    });
    console.error(`[marble] zoom ${id} refused — ${err.message}`);
    throw err;
  }
}

// What documents exist is the host's knowledge. A document that read the folder
// itself would be naming this server's layout, so the answer is handed to the
// carrier and any page that wants an index asks for it there.
async function describeDoc(name) {
  const file = appPath(name);
  const [stat, source] = await Promise.all([fsp.stat(file), fsp.readFile(file, 'utf8')]);
  return {
    name,
    title: source.match(/<title>([^<]*)<\/title>/i)?.[1].trim() || name,
    // What a .mrbl document is worth measuring in: how much of it a hand or a
    // model can address, not how many bytes it takes to say it.
    nodes: (source.match(/data-marble-id="/g) ?? []).length,
    bytes: stat.size,
    modified: stat.mtimeMs,
  };
}

async function listDocs() {
  // A folder that is not there is an empty folder as far as this answer goes.
  // The host can be pointed at one that has not been made yet, and "no
  // documents" is the true answer rather than a failure to report.
  const files = await fsp.readdir(appsDir()).catch(() => []);
  const names = files
    .filter((file) => file.endsWith('.mrbl'))
    .map((file) => file.slice(0, -'.mrbl'.length))
    .filter(isValidName);

  const docs = await Promise.all(
    names.map((name) => describeDoc(name).catch(() => null)),
  );
  return docs.filter(Boolean).sort((a, b) => b.modified - a.modified);
}

// Whose it is: `me` tells one person's browsers from another's and is shown to
// nobody; `who` is the name they gave, if they gave one.
function whoIn(url, client, by) {
  const who = (url.searchParams.get('who') ?? '').replace(/[\s<>"]+/g, ' ').trim().slice(0, 40) || null;
  const me = url.searchParams.get('me') ?? '';
  // An agent that gives no name goes by its own: `agent:claude` is Claude.
  return { who: who ?? nameOfAgent(by), me: /^[\w:-]{1,64}$/.test(me) ? me : client ?? (who ? `by:${who}` : `by:${by ?? 'person'}`) };
}
// What a page has heard of and not shown: { version: [the ops of it] }.
function unseenIn(said) {
  if (!said) return null;
  try {
    const u = JSON.parse(said);
    const out = Object.entries(u).filter(([v, l]) => /^\d+$/.test(v) && Array.isArray(l) && l.every(Number.isInteger));
    return out.length ? Object.fromEntries(out) : null;
  } catch { return null; }
}
const answerOf = (next, ops, { v, fixes, reload }) => ({ v, sha: shaOf(next.source), applied: next.ops?.length ?? ops.length, bytes: bytesOf(next.source), ops: next.ops ?? [], forks: (next.forks ?? []).map((f) => f.id ?? f), dropped: next.dropped ?? [], fixes, ...(next.lww?.length ? { over: [...new Set(next.lww)] } : {}), ...(next.sides?.length ? { sides: next.sides } : {}), ...(reload || next.reload ? { reset: true } : {}) });

// Typing goes out a few letters at a time. One place to go back to is enough for
// a run of it.
const typing = new Map();
function goesOnTyping(name, client, ops) {
  const at = ops.length === 1 && ops[0].type === 'setText' && client ? `${client} ${ops[0].id}` : null;
  const last = typing.get(name), now = Date.now();
  const goesOn = at !== null && last?.at === at && now - last.t < 2000 && now - last.since < 20_000;
  typing.set(name, { at, t: now, since: goesOn ? last.since : now });
  return goesOn;
}

const bothLanes = (a, b) => ({ ...b, names: { ...a.names, ...b.names }, aside: { ...a.aside, ...b.aside } });

// A batch made in somebody's own version.
async function landInCopy(key, ops, ask, by) {
  const name = documentOf(key);
  const d = await drafts.draftOf(key);
  if (!d) {
    // It has been shared, or let go of, since this was made. What was made in it
    // after that goes on in the document, which has the rest.
    const was = await drafts.closedAs(key);
    const { source, v } = await take(name);
    if (source === null) throw new Error(`there is no document "${name}"`);
    if (!was || was.how !== 'landed') return { v, sha: shaOf(source), applied: 0, ops: [], forks: [], dropped: ops.map((_, index) => ({ index, reason: 'let go' })), fixes: [], reset: true, moved: name };
    const next = rebaseBoth(openDocument(source), ops, { client: ask.client, by: ask.by, who: ask.who, batch: ask.batch ?? undefined, concurrent: await ledger.missed(name, was.v, ask.client), own: bothLanes(await drafts.after(was), await ledger.own(name, was.v, ask.client)) });
    const entry = await ledger.landed(name, { batch: ask.batch, client: ask.client, by, who: ask.who, me: ask.me, source: next.source, ops: next.ops, record: next.record, own: next.own, note: ask.note, change: ask.change, back: ask.back }, next.source !== source && (() => save(name, next.source, source)));
    broadcast(name, entry);
    await drafts.catchUpAll(name);
    const answer = { ...answerOf(next, ops, { v: entry.v, fixes: [], reload: true }), moved: name };
    await ledger.answered(key, ask.batch, answer);
    return answer;
  }
  if ((await take(key)).source === null) throw new Error('that version could not be read');
  const { next, doc, entry } = await drafts.edit(d, ops, { ...ask, by });
  const { fixes, reload } = ask.base === null ? { fixes: [], reload: false } : settleFixes(doc, next.fixIds ?? [], next.forks);
  const answer = answerOf(next, ops, { v: entry.v, fixes, reload });
  await ledger.answered(key, ask.batch, answer);
  return answer;
}

// What a page can ask for about who works where.
async function together(name, { do: what, draft: id = null, part = null, ids = [], label = null, pieces = null }, me) {
  const refuse = (says) => { throw Object.assign(new Error(says), { status: 409 }); };
  const d = id === null ? null : (await drafts.of(name)).drafts.find((x) => x.id === id) ?? null;
  const only = Array.isArray(pieces) ? pieces.map(String) : null;
  if (what === 'hold') return drafts.hold(name, { ...me, ids: ids.map(String).slice(0, 200), label: label ? String(label).slice(0, 80) : null });
  if (what === 'let go') {
    const a = await drafts.areaOf(name, part) ?? (await drafts.of(name)).areas.find((x) => x.me === me.me);
    if (a && a.me !== me.me) refuse('Only whoever holds a part can let go of it.');
    if (a) await drafts.release(name, a.id);
    return {};
  }
  if (what === 'keep mine') { const n = await drafts.open(name, { ...me, kind: 'mine' }); return { draft: { id: n.id, key: n.key } }; }
  if (!d) return { gone: true };
  // Whose it is, and whoever holds a part it was offered for.
  const own = d.me === me.me, holds = Boolean(d.offered) && (await drafts.of(name)).areas.some((a) => a.me === me.me);
  if (what === 'take') return holds || own ? drafts.takeIn(d, only) : refuse('That version was not offered to you.');
  if (what === 'leave') return holds || own ? drafts.leave(d) : refuse('That version was not offered to you.');
  if (!own) refuse('That version is somebody else’s.');
  if (what === 'offer') return drafts.offer(d);
  if (what === 'share') return drafts.share(d);
  if (what === 'withdraw') return drafts.withdraw(d);
  if (what === 'drop') { await drafts.close(name, d, 'dropped'); return {}; }
  return refuse(`There is nothing called "${what}" to ask for.`);
}

// One batch of edits: placed over what its sender had not seen, written, and
// told to everybody else. `url` is the address it was sent to, which says who
// made it, on which version and what for.
async function takeOps(name, url, ops) {
  const client = url.searchParams.get('client');
  const by = authorOf(url.searchParams.get('by'), client);

  const batch = url.searchParams.get('batch');
  const said = url.searchParams.get('base');
  const base = /^\d+$/.test(said ?? '') ? Number(said) : null;
  // What the sender says about it: in words, as part of a larger change, or
  // as the taking back of earlier ones.
  const about = {
    note: (url.searchParams.get('note') ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || null,
    change: /^[\w:.-]{1,64}$/.test(url.searchParams.get('change') ?? '') ? url.searchParams.get('change') : null,
    back: (url.searchParams.get('back') ?? '').split(',').filter((x) => /^\d+$/.test(x)).map(Number).slice(0, 2000),
  };

  if (!Array.isArray(ops)) throw new Error('expected an array of ops');
  const ask = {
    client, by: by === 'page' ? 'person' : (by ?? 'person').split(':')[0], batch, base, ...about,
    ...whoIn(url, client, by),
    // The page can show two answers to one question, so neither is thrown away.
    both: url.searchParams.get('both') === '1',
    unseen: unseenIn(url.searchParams.get('unseen')),
  };

  return enqueue(name, async () => {
    // Sent before, and its answer never arrived: it lands once.
    const already = await ledger.seen(name, batch);
    if (already) return already;
    if (name.includes('~')) return landInCopy(name, ops, ask, by);
    const { source, v: at } = await take(name);
    if (source === null) throw new Error(`there is no document "${name}"`);
    const doc = openDocument(source);
    const who = { client, by: ask.by, who: ask.who, batch: batch ?? undefined };
    // To a part somebody else is holding: it becomes a version of the
    // sender's own, which is offered to whoever holds it.
    const missed = async () => (base === null ? { concurrent: [] } : { concurrent: await ledger.missed(name, base, client, ask.unseen), own: await ledger.own(name, base, client, ask.unseen) });
    const to = await drafts.divert(name, ops, { ...ask, by, kind: ask.by }, missed);
    if (to) {
      const answer = { v: at, sha: shaOf(source), applied: to.ops.length, bytes: bytesOf(source), ops: [], forks: [], dropped: to.dropped, fixes: [], reset: true, drafted: { id: to.d.id, key: to.d.key, v: to.entry.v, part: to.area.id, by: to.area.who } };
      await ledger.answered(name, batch, answer);
      return answer;
    }
    const past = await missed();
    // A batch that says which version it was made on is rebased over what
    // its sender had not seen. One that does not is compared with what
    // every other open page has touched, where records settle what they can.
    let next;
    if (ask.both) next = rebaseBoth(doc, ops, { ...who, ...past });
    else if (base !== null) next = rebaseBatch(doc, ops, { ...who, ...past });
    else {
      const settled = safeIds(source, ops);
      const others = isSettled(ops, settled) ? [] : touched.except(name, client).filter((id) => !settled.has(id));
      const planned = others.length ? mergeOps(source, ops, { touchedIds: others }) : { forks: [] };
      next = planned.forks.length ? { ...whole(source, planned.source, planned.ops, who), forks: planned.forks } : { ...applyBatch(doc, ops, who), forks: [] };
    }
    const { fixes, reload } = base === null ? { fixes: [], reload: false } : settleFixes(doc, next.fixIds ?? [], next.forks);
    const changed = next.source !== source;
    // Before the write, so the state being replaced is the one you can get
    // back to. A failure here must not cost the edit, only the restore point.
    if (changed && !(url.searchParams.get('typing') === '1' && goesOnTyping(name, client, next.ops ?? ops))) {
      await checkpoint(name, source, { label: 'ops', ops: next.ops ?? ops, by }).catch((err) =>
        console.error(`[marble] could not checkpoint ${name}: ${err.message}`),
      );
    }
    // A batch that came to nothing takes a number only when its sender has
    // something to put right, which is put right at a number.
    let v = at;
    if (changed || fixes.length || reload || (base !== null && base !== at)) {
      const forked = base === null && next.forks.length;
      const entry = await ledger.landed(name, { batch, client: forked ? null : client, by, who: ask.who, me: ask.me, source: next.source, ops: next.ops, record: next.record, own: next.own, ...about }, changed && (() => save(name, next.source, source)));
      if (changed) {
        await logOps(name, next.ops ?? ops, by).catch((err) => console.error(`[marble] could not log ${name}: ${err.message}`));
        touched.note(name, client, idsOfOps(ops));
      }
      v = entry.v;
      broadcast(name, entry);
      await drafts.catchUpAll(name);
    }
    const answer = answerOf(next, ops, { v, fixes, reload });
    await ledger.answered(name, batch, answer);
    return answer;
  });
}

const server = http.createServer(async (req, res) => {
  // A request line that is no address ("//") is answered, not thrown: an error
  // out here ends the host.
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return json(res, 400, { error: 'bad address' }); }
  const route = url.pathname;

  try {
    if (route === '/') {
      // Land on the index if the folder carries one. It is an ordinary document
      // with no standing here, so deleting it falls back to opening one app.
      //
      // Both of those names are this repo's, though, and a host pointed at
      // someone else's folder has neither — which used to make the very first
      // URL a person opens a 404 for a document they never asked about. So the
      // last resort is whatever they most recently touched, and only if the
      // folder is empty is there nothing to land on.
      const landing = (await exists(appPath(HOME_APP)))
        ? HOME_APP
        : (await exists(appPath(DEFAULT_APP)))
          ? DEFAULT_APP
          : (await listDocs())[0]?.name;

      if (landing) return send(res, 302, '', { Location: `/a/${landing}` });

      // Plain text on purpose. An HTML index would be this host shipping an
      // interface, and the whole point is that it does not have one.
      return send(
        res,
        404,
        `no documents in ${appsDir()}\n\nmake one:  marble new <name>\n`,
        { 'Content-Type': 'text/plain; charset=utf-8' },
      );
    }

    // The file itself, with nothing added: what something that plans ops
    // against it has to read.
    if (route === '/source' && req.method === 'GET') {
      const name = url.searchParams.get('app') ?? DEFAULT_APP;
      if (!isValidKey(name)) return json(res, 400, { error: 'bad app name' });
      const { source, v } = await current(name);
      if (source === null) return json(res, 404, { error: `there is no document "${name}"` });
      return send(res, 200, source, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Marble-Version': String(v) });
    }

    if (route === '/docs' && req.method === 'GET') {
      return json(res, 200, await listDocs());
    }

    if (route.startsWith('/runtime/')) {
      // Only the carrier and the authoring tools that sit on top of it. An
      // affordance reaching a document from here would be this host deciding
      // what a drag means on someone else's behalf.
      const file = route.slice('/runtime/'.length);
      if (!/^[a-z0-9-]+\.js$/i.test(file)) return send(res, 400, 'bad runtime file');
      const js = await fsp.readFile(path.join(ROOT, 'runtime', file), 'utf8').catch(() => null);
      if (js === null) return send(res, 404, `no runtime module "${file}"`);
      return send(res, 200, js, { 'Content-Type': 'text/javascript; charset=utf-8' });
    }

    if (route.startsWith('/a/')) {
      const name = decodeURIComponent(route.slice(3));
      if (!isValidKey(name)) return send(res, 400, 'bad app name');
      const { source: html, v } = await current(name);
      // Somebody's own version that is over: the document has what was shared.
      if (html === null && name.includes('~') && await drafts.closedAs(name)) return send(res, 302, '', { Location: `/a/${documentOf(name)}` });
      if (html === null) return send(res, 404, `no app "${name}"`);
      return send(res, 200, injectCarrier(html, name, v), {
        'Content-Type': 'text/html; charset=utf-8',
        'X-Marble-Version': String(v),
      });
    }

    if (route === '/events') {
      const name = url.searchParams.get('app') ?? DEFAULT_APP;
      if (!isValidKey(name)) return send(res, 400, 'bad app name');
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
      });
      res.write(': connected\n\n');
      const client = { id: url.searchParams.get('client'), me: whoIn(url, url.searchParams.get('client'), 'person').me, res };
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(client);
      // Anything that landed between the version this page has and the stream
      // opening. It is listening already, and a number it has seen is ignored.
      const seen = req.headers['last-event-id'] ?? url.searchParams.get('since');
      if (/^\d+$/.test(seen ?? '')) {
        const { v, batches } = await ledger.since(name, Number(seen), client.me);
        if (batches) for (const b of batches) { if (!b.client || b.client !== client.id) res.write(sse(b)); } else res.write(sse({ v, ops: null }));
      }
      enqueue(name, () => drafts.state(documentOf(name))).then((state) => res.write(`event: together\ndata: ${JSON.stringify(seenBy(state, client.me))}\n\n`)).catch(() => {});
      req.on('close', () => {
        listeners.get(name)?.delete(client);
        if (client.id) touched.drop(name, client.id);
        if (client.id) broadcastPresence(name, { client: client.id, gone: true }, { except: client.id });
      });
      return;
    }

    if (route === '/presence' && req.method === 'POST') {
      const name = url.searchParams.get('app') ?? DEFAULT_APP;
      if (!isValidKey(name)) return json(res, 400, { error: 'bad app name' });
      const client = url.searchParams.get('client');
      const body = JSON.parse(await readBody(req));
      const ids = Array.isArray(body?.ids) ? body.ids.map(String) : [];
      touched.note(name, client, ids);
      // Being somewhere and working there are different news: `mode` says which
      // it is, and a page has no need to draw the first.
      const by = authorOf(url.searchParams.get('by'), client), said = whoIn(url, client, by);
      broadcastPresence(name, { client, ids, mode: body?.mode === 'write' ? 'write' : 'look', ...(by ? { by } : {}), ...(said.who ? { who: said.who } : {}) }, { except: client, me: said.me });
      return json(res, 200, { ok: true });
    }

    // Reading provenance back. A node tagged data-marble-intent points here, which
    // is how a generated change can be shown as the sentence that produced it.
    if (route === '/intents' && req.method === 'GET') {
      const name = url.searchParams.get('app') ?? DEFAULT_APP;
      const id = url.searchParams.get('id');
      if (!isValidKey(name)) return json(res, 400, { error: 'bad app name' });

      const log = await fsp
        .readFile(path.join(logDir(), `${name}.intents.jsonl`), 'utf8')
        .catch(() => '');
      const entry = log
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
        .reverse()
        .find((e) => e.id === id);

      if (!entry) return json(res, 404, { error: `no record of intent "${id}"` });
      return json(res, 200, entry);
    }

    if (route === '/ops' && req.method === 'POST') {
      const name = url.searchParams.get('app') ?? DEFAULT_APP;
      if (!isValidKey(name)) return json(res, 400, { error: 'bad app name' });
      const sent = JSON.parse(await readBody(req));
      if (!Array.isArray(sent)) return json(res, 400, { error: 'expected an array of ops' });
      // What a page still had waiting as it closed: several batches in the order
      // they were made, each with the address it would have had by itself. One that
      // is refused does not hold up the rest, as it would not on the page.
      if (url.searchParams.get('several') === '1') {
        const results = [];
        for (const { as, ops } of sent) {
          try {
            const each = new URL(`/ops?${as}`, url);
            if (each.searchParams.get('app') !== name) throw new Error('a batch for another document');
            results.push({ ok: true, ...(await takeOps(name, each, ops)) });
          } catch (err) {
            results.push({ ok: false, error: err.message });
          }
        }
        return json(res, 200, { ok: results.every((r) => r.ok), results });
      }
      return json(res, 200, { ok: true, ...(await takeOps(name, url, sent)) });
    }

    // Who is holding what, and who has a version of their own; and asking for
    // either (server/drafts.js).
    if (route === '/together' && req.method === 'GET') {
      const name = url.searchParams.get('app') ?? DEFAULT_APP;
      if (!isValidName(name)) return json(res, 400, { error: 'bad app name' });
      return json(res, 200, await enqueue(name, async () => {
        const id = url.searchParams.get('draft');
        if (id === null) return seenBy(await drafts.state(name), url.searchParams.get('me'));
        const d = (await drafts.of(name)).drafts.find((x) => x.id === id);
        if (!d) return { pieces: [], gone: true };
        const only = url.searchParams.get('pieces')?.split(',').filter(Boolean) ?? null;
        return { ...(await drafts.plan(d, only)), pieces: (await drafts.pieces(d)).map(({ id: at, what, picks }) => ({ id: at, what, ops: picks.flatMap(({ e, ops: n }) => n.map((i) => e.ops[i])) })) };
      }));
    }
    if (route === '/together' && req.method === 'POST') {
      const name = url.searchParams.get('app') ?? DEFAULT_APP;
      if (!isValidName(name)) return json(res, 400, { error: 'bad app name' });
      const body = JSON.parse(await readBody(req));
      const client = url.searchParams.get('client');
      const by = authorOf(url.searchParams.get('by'), client);
      const me = { ...whoIn(url, client, by), by: by === 'page' ? 'person' : (by ?? 'person').split(':')[0], client };
      return json(res, 200, { ok: true, ...(await enqueue(name, () => together(name, body, me))) });
    }

    // What a page that has seen version `since` still has to hear.
    if (route === '/ops' && req.method === 'GET') {
      const name = url.searchParams.get('app') ?? DEFAULT_APP;
      if (!isValidKey(name)) return json(res, 400, { error: 'bad app name' });
      await current(name);
      return json(res, 200, await ledger.since(name, Number(url.searchParams.get('since') ?? NaN), url.searchParams.get('me')));
    }

    // What you can get back to, and going back to it. Restoring is an ordinary
    // write: it checkpoints what it is about to replace, so undoing a rollback is
    // the same gesture again, and the watcher tells every open tab to reconcile
    // rather than reload.
    if (route === '/history' && req.method === 'GET') {
      const name = url.searchParams.get('app') ?? DEFAULT_APP;
      if (!isValidKey(name)) return json(res, 400, { error: 'bad app name' });
      return json(res, 200, await listCheckpoints(name));
    }

    // What has been changed here and by whom, newest first; and the ops that take
    // one of those changes back. A plan again: whoever asked files it, saying what
    // it takes back (`back=`), so a person and an agent do it the same way.
    if (route === '/changes' && req.method === 'GET') {
      const name = url.searchParams.get('app') ?? DEFAULT_APP;
      if (!isValidKey(name)) return json(res, 400, { error: 'bad app name' });
      const { source, v } = await current(name);
      if (source === null) return json(res, 404, { error: `there is no document "${name}"` });
      // In somebody's own version: what is in it, and what the document had had
      // when it began. The numbers go on from one to the other.
      const d = name.includes('~') ? await drafts.draftOf(name) : null;
      const entries = d ? [...(await ledger.all(documentOf(name))).filter((e) => e.v <= d.start), ...(await ledger.all(name)).filter((e) => e.v > d.start)] : await ledger.all(name);
      const take = url.searchParams.get('take');
      if (take !== null) {
        if (!/^\d+(,\d+)*$/.test(take)) return json(res, 400, { error: 'bad change' });
        const { source: _, ...plan } = planTakeBack(source, entries, take.split(',').map(Number));
        return json(res, 200, { v, ...plan });
      }
      const id = url.searchParams.get('id');
      if (id !== null && !/^[\w-]{1,64}$/.test(id)) return json(res, 400, { error: 'bad element id' });
      const limit = Math.min(500, Number(url.searchParams.get('limit')) || 100);
      const doc = id === null ? null : openDocument(source);
      const within = id === null ? null : new Set([id, ...[...(doc.outerOf(id) ?? '').matchAll(/data-marble-id="([^"]+)"/g)].map((m) => m[1])]);
      return json(res, 200, { v, changes: changesOf(entries, { source, limit, within }) });
    }

    // The same two questions, asked of one element: what it has been, and what
    // would make it that again. The second is a plan and not a write: the page
    // applies the ops itself, so going back is one step it can undo.
    if (route === '/element' && req.method === 'GET') {
      const name = url.searchParams.get('app') ?? DEFAULT_APP;
      const id = url.searchParams.get('id') ?? '';
      const sha = url.searchParams.get('sha');
      if (!isValidKey(name)) return json(res, 400, { error: 'bad app name' });
      if (!/^[\w-]{1,64}$/.test(id)) return json(res, 400, { error: 'bad element id' });
      if (sha !== null && !/^(now|[0-9a-f]{64})$/.test(sha)) return json(res, 400, { error: 'bad version' });
      const { source } = await current(name);
      if (source === null) return json(res, 404, { error: `there is no document "${name}"` });
      if (!sha) return json(res, 200, { id, versions: await versionsOf(name, source, id) });
      if (!url.searchParams.has('plan')) return json(res, 200, { id, sha, html: await versionAt(name, id, sha, source) });
      const old = sha === 'now' ? source : await readCheckpoint(name, sha);
      if (old === null) return json(res, 404, { error: 'that version is no longer kept' });
      return json(res, 200, { id, sha, ...planRewind(source, old, id) });
    }

    if (route === '/restore' && req.method === 'POST') {
      const name = url.searchParams.get('app') ?? DEFAULT_APP;
      if (!isValidKey(name)) return json(res, 400, { error: 'bad app name' });
      const sha = url.searchParams.get('sha');
      if (!/^[0-9a-f]{64}$/.test(sha ?? '')) return json(res, 400, { error: 'bad checkpoint' });

      const result = await enqueue(name, async () => {
        const wanted = await readCheckpoint(name, sha);
        if (wanted === null) throw new Error(`no checkpoint ${sha.slice(0, 12)} for "${name}"`);
        const { source } = await take(name);
        if (source === null) throw new Error(`there is no document "${name}"`);
        if (wanted === source) return { restored: false, bytes: bytesOf(source) };
        // Going back is itself a state you can go back from, so a rollback you
        // did not mean is undone by the same gesture.
        const by = authorOf(url.searchParams.get('by'), url.searchParams.get('client') ?? 'page');
        await checkpoint(name, source, { label: 'before-restore', by });
        const ops = diffSources(source, wanted);
        // Deliberately not claimed as one tab's write: every tab, including the one
        // that asked, is showing a document that just moved wholesale. What moved is
        // written down, so an edit already on its way is merged with it.
        const entry = await ledger.landed(name, { by, ...whole(source, wanted, ops, { client: null, by: by.split(':')[0] }) }, async () => {
          lastKnown.set(name, wanted);
          try { await writeAtomic(appPath(name), wanted); } catch (err) { lastKnown.set(name, source); throw err; }
        });
        await logOps(name, ops, by).catch(() => {});
        broadcast(name, entry);
        if (!name.includes('~')) await drafts.catchUpAll(name);
        return { restored: true, bytes: bytesOf(wanted) };
      });

      return json(res, 200, { ok: true, sha, ...result });
    }

    // Note what this route does *not* do: it never writes. It reads the source
    // the gesture pointed at, asks for an interpretation, checks the answer,
    // and hands back ops. Accepting them is a separate POST /ops from the page.
    //
    // It answers twice over. A caller that asks for an event stream is shown the
    // model thinking and then handed the same body it would have got anyway;
    // one that does not is handed that body and nothing else. Negotiated rather
    // than switched, so nothing that already works has to change to keep working.
    if (route === '/intent' && req.method === 'POST') {
      const name = url.searchParams.get('app') ?? DEFAULT_APP;
      if (!isValidKey(name)) return json(res, 400, { error: 'bad app name' });

      const request = JSON.parse(await readBody(req));

      if (!(req.headers.accept ?? '').includes('text/event-stream')) {
        return json(res, 200, await runIntent(name, request));
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
      });

      // Past this point the status line is already sent, so a failure is an
      // `error` event rather than a 400 — the outer handler could not say it.
      //
      // A closed connection stops the work rather than only stopping the
      // writing about it. Suppressing the events left the model running to
      // completion for a page that had gone: a stop button that stops nothing,
      // and a machine quietly answering questions nobody will ever read.
      let gone = false;
      const withdrawn = new AbortController();
      req.on('close', () => {
        gone = true;
        withdrawn.abort();
      });

      const emit = (event, data) => {
        if (!gone) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      try {
        const body = await runIntent(
          name,
          request,
          ({ type, ...rest }) => emit(type, rest),
          withdrawn.signal,
        );
        emit('done', body);
      } catch (err) {
        if (!withdrawn.signal.aborted) emit('error', { error: err.message });
      }
      return res.end();
    }

    // The zoom fast path: same negotiation as /intent, but the answer is text
    // and the deltas are the answer being written rather than the model
    // thinking about it.
    if (route === '/zoom' && req.method === 'POST') {
      const name = url.searchParams.get('app') ?? DEFAULT_APP;
      if (!isValidKey(name)) return json(res, 400, { error: 'bad app name' });

      const request = JSON.parse(await readBody(req));

      if (!(req.headers.accept ?? '').includes('text/event-stream')) {
        return json(res, 200, await runZoom(name, request));
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
      });

      let gone = false;
      const withdrawn = new AbortController();
      req.on('close', () => {
        gone = true;
        withdrawn.abort();
      });

      const emit = (event, data) => {
        if (!gone) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      try {
        const body = await runZoom(
          name,
          request,
          ({ type, ...rest }) => emit(type, rest),
          withdrawn.signal,
        );
        emit('done', body);
      } catch (err) {
        if (!withdrawn.signal.aborted) emit('error', { error: err.message });
      }
      return res.end();
    }

    return send(res, 404, 'not found');
  } catch (err) {
    console.error(`[marble] ${req.method} ${route} — ${err.message}`);
    // 400 is the default because most of what reaches here is a malformed ask.
    // A failure that knows better says so: an unconfigured host is a 503, and
    // the same request will work once it is configured.
    return json(res, err.status ?? 400, {
      error: err.message,
      ...(err.hint ? { hint: err.hint } : {}),
    });
  }
});

// What every document said before this host was watching it.
//
// `lastKnown` used to be filled in by serving a page, which meant the restore
// point an external edit is measured against only existed once somebody had
// opened that document in a browser. An agent editing a file the host had not
// served yet — the ordinary case, since the point is that you can leave the
// browser out of it — hit the `if (prior)` below with nothing, and the state
// before the edit was gone. Reading the folder once at boot is what makes
// "every write is preceded by a snapshot" true of the first write as well.
async function seedBaselines() {
  for (const { name } of await listDocs()) await current(name).catch(() => {});
}

// Every op in the batch is one records settle, so it is no clash with whoever
// is inside those elements either: a new amount leaves the button they pressed
// alone.
const isSettled = (ops, settled) => ops.every((op) => settled.has(op.type === 'insert' ? op.parentId : op.id));

// A change somebody made to the whole document, as a batch: the ops when they
// say all of it, or none, and then every page reads it again.
function whole(before, source, ops, who) {
  try {
    const next = ops?.length ? applyBatch(openDocument(before), ops, who) : null;
    if (next && (next.source === source || canon(next.source) === canon(source))) return { source, ops: next.ops, record: next.record };
  } catch { /* the ops do not make it: it is read whole */ }
  return { source, ops: null, record: null };
}

// The document and its number, with anything written to the file by somebody
// else taken in first. `take` is for inside the document's queue.
const current = (name) => enqueue(name, async () => {
  const at = await take(name);
  if (!name.includes('~') && at.source !== null) await drafts.catchUpAll(name);
  return at;
});
async function take(name) {
  const read = () => fsp.readFile(appPath(name), 'utf8').catch(() => null);
  let source = await read();
  if (source === null) return { source, v: 0 };
  let known = lastKnown.get(name);
  if (known === source) return { source, v: (await ledger.of(name)).v };
  // An editor that saves in place is caught half way: wait for it to finish.
  if (known !== undefined) for (let again; (await new Promise((r) => setTimeout(r, 40)), again = await read()) !== source; source = again) if (again === null) return { source: null, v: 0 };
  if (known === source) return { source, v: (await ledger.of(name)).v };
  if (known === undefined) {
    // The first look at it: a state to go back to, and what an edit from
    // outside is measured against.
    const doc = await ledger.of(name);
    const sha = shaOf(source);
    if (doc.sha !== null && doc.sha !== sha) {
      // Changed while this host was not running, or numbered and never written.
      const undid = doc.entries.at(-2)?.sha === sha ? doc.v : null;
      const kept = undid ? [] : (await listCheckpoints(name)).slice(0, 12).map((e) => ({ sha: e.sha, read: () => readCheckpoint(name, e.sha) }));
      known = await ledger.lastText(name, kept, (text, e) => applyBatch(openDocument(text), e.ops, { client: null, by: 'outside' }).source);
      if (undid) { const e = doc.entries.at(-1); await ledger.landed(name, { by: 'outside', source, ops: null, undid }); e.batch = null; }
      else if (known === null) await ledger.landed(name, { by: 'outside', source, ops: null });
    }
    if (!known) {
      lastKnown.set(name, source);
      await checkpoint(name, source, { label: 'seen' }).catch(() => {});
      if (doc.sha === null) await ledger.begin(name, source);
      return { source, v: doc.v };
    }
  }

  console.log(`[marble] ${name}.mrbl changed externally — patching clients`);
  // What the document said before the edit, which is the state you want back
  // when the edit is an agent rewriting more of the file than it meant to.
  // There is no way to capture this as it happens: an external write is only
  // ever observed after the fact.
  await checkpoint(name, known, { label: 'pre-external', by: 'outside' }).catch(() => {});
  const found = source;
  // Identity is the host's job: a rewrite that dropped ids gets back the ids of
  // every element it kept, so links, comments, history and the open tabs'
  // addresses survive an agent writing the file freely.
  if (source.length < 3_000_000) {
    try {
      const re = reidentify(known, source);
      if (re.source !== source) {
        console.log(`[marble] ${name}.mrbl: kept ${re.stats.matched} ids the rewrite left out or changed`);
        source = re.source;
      }
    } catch (err) {
      console.error(`[marble] could not keep ids in ${name}: ${err.message}`);
    }
  }
  let ops = diffSources(known, source);
  // Nobody signed this write, and the log says so rather than leaving a gap.
  await logOps(name, ops, 'outside').catch(() => {});
  const settled = safeIds(known, ops);
  if (!isSettled(ops, settled)) {
    const merged = mergeWrite(known, source, { touchedIds: touched.all(name) });
    if (merged.source !== source) ({ source, ops } = merged);
  }
  const outside = { client: null, by: 'outside' };
  let landing = whole(known, source, ops, outside);
  if (landing.ops === null && source !== known && source.length < 1_000_000) {
    // It holds things nobody has named, so the ops above could not say all of it.
    // They are named now: a change that is said as ops can be merged, shown in the
    // list and taken back, and one that is not is only a document read again.
    try {
      const said = namedOps(known, source, () => crypto.randomBytes(5).toString('hex').slice(0, 8));
      const next = said && whole(known, said.source, said.ops, outside);
      if (next?.ops) { landing = next; source = said.source; }
    } catch (err) {
      console.error(`[marble] could not say what changed in ${name}: ${err.message}`);
    }
  }
  // To a part somebody is holding, like any other change to one: the file keeps
  // what that part said, and the change is offered to whoever holds it.
  if (landing.ops?.length && !name.includes('~')) {
    lastKnown.set(name, source);
    if (await drafts.touches(name, known, landing.ops)) {
      await save(name, known, known);
      await drafts.divert(name, landing.ops, { client: null, by: 'agent', who: null, me: 'by:outside', batch: null }, async () => ({ concurrent: [] }));
      return take(name);
    }
  }
  lastKnown.set(name, source);
  if (source !== found) await writeAtomic(appPath(name), source);
  await prune(name).catch(() => {});
  if (source !== known) broadcast(name, await ledger.landed(name, { by: 'outside', ...landing }));
  return { source, v: (await ledger.of(name)).v };
}

// Watch the directory rather than the file: editors save atomically via rename,
// which silently detaches a file watch. This host's own saves wake it too, and
// are found to say what is already known.
function watchDocs() {
  fs.mkdirSync(appsDir(), { recursive: true });
  const pending = new Map();
  fs.watch(appsDir(), (_event, filename) => {
    if (!filename?.endsWith('.mrbl')) return;
    const name = filename.slice(0, -'.mrbl'.length);
    clearTimeout(pending.get(name));
    pending.set(name, setTimeout(() => current(name).catch((err) => console.error(`[marble] ${name}: ${err.message}`)), 80));
  });
}

watchDocs();
// Not awaited: the host should answer requests while it reads the folder, and a
// document served before its baseline lands sets its own on the way out.
seedBaselines().catch(() => {});

// A port that is already taken is the ordinary way starting this fails, and an
// unhandled 'error' event on a server is an uncaught exception: the person who
// left a host running in another tab got a stack trace about it. Say which port
// and how to pick another one.
server.on('error', (err) => {
  if (err.code !== 'EADDRINUSE') throw err;

  // A port asked for by name is answered with a message rather than a different
  // port: something may be configured to reach it there.
  if (PORT_IS_EXPLICIT) {
    console.error(`[marble] port ${PORT} is in use — try: marble . --port ${PORT + 1}`);
    process.exit(1);
  }

  if (PORT - WANTED_PORT >= PORT_ATTEMPTS) {
    console.error(
      `[marble] ports ${WANTED_PORT}–${PORT} are all in use — try: marble . --port <n>`,
    );
    process.exit(1);
  }

  // The 'listening' callback below was registered with `once`, and a failed
  // attempt never fired it, so it is still waiting for whichever attempt works.
  PORT += 1;
  server.listen(PORT);
});

server.listen(PORT, async () => {
  // Which document to name is the same question `GET /` answers, and it has to
  // be answered the same way: DEFAULT_APP is this repo's name for it, and a host
  // pointed at someone else's folder would otherwise print a link to a 404.
  const docs = await listDocs();
  const landing =
    docs.find((doc) => doc.name === DEFAULT_APP)?.name ?? docs[0]?.name ?? null;

  const url = landing ? `http://localhost:${PORT}/a/${landing}` : `http://localhost:${PORT}`;

  if (PORT !== WANTED_PORT) {
    console.log(`[marble] port ${WANTED_PORT} was in use — using ${PORT}`);
  }

  // The address on a line of its own, with nothing before it. A terminal turns a
  // bare http:// into something you can ⌘-click, and it starts the link at the
  // scheme — so the old `[marble] http://…` gave you a link that worked but a
  // line you had to aim at. Nothing follows it either: the link stops at
  // whitespace, and a trailing word invites a mis-click.
  console.log('[marble] serving at');
  console.log(`\n  ${url}\n`);

  if (landing) console.log(`[marble] editing ${displayPath(appPath(landing))}`);
  else console.log(`[marble] no documents in ${appsDir()} yet — marble new <name>`);

  // `marble <path>` and `--open`. bin/marble.js sets this and the opening happens
  // here, where the port is known rather than guessed — it used to be a timer and
  // a hardcoded 4321 in the bin, which roaming would have pointed at whatever
  // else was listening.
  if (process.env.MARBLE_OPEN) {
    const opener =
      process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
    spawn(opener, [url], { stdio: 'ignore', detached: true }).unref();
  }

  // An unknown MARBLE_PROVIDER is a throw, and throwing here would take the
  // host down over a typo in a name it only wanted to print.
  let provider = null;
  let why = '';
  try {
    provider = chooseProvider();
  } catch (err) {
    why = ` (${err.message})`;
  }

  console.log(
    provider
      ? `[marble] intents via ${provider}`
      : `[marble] no intent provider${why} — set ANTHROPIC_API_KEY, set MARBLE_CLI_CMD, or install the Claude CLI.`,
  );
  // The half that matters, and the half the old line left out: this is a
  // supported way to run, not a failure. Everything but the intent layer works.
  if (!provider) console.log('[marble] direct manipulation works without one.');
});
