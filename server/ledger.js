// Every accepted batch has a number, so nobody misses one.
//
// A document's version `v` goes up by one for every batch that lands on it: a
// person's edits, an agent's, a restore, a file saved in an editor. A page is
// served with the number its bytes have, says that number with each batch it
// sends (`base`), and hears every other batch with the number it made. So the
// host always knows what a sender had not seen, and a page always knows whether
// it has missed something and can ask for it (GET /ops?since=). What two
// writers' edits come to is the sync core's to say (server/sync.js).
//
// One line per batch is appended to `.marble/<name>.batches.jsonl`:
//
//   { v, t, batch, client, by, who?, me?, sha, ops, record, own?, undid?, reset?, note?, change?, back?, draft?, of?, aside?, from? }
//
//   ops     what was applied, as the other pages apply it; null for a change
//           that could not be said as ops, which a page answers by reading the
//           document again
//   record  what each op touched, which a later batch made on an older version
//           is rebased over
//   sha     of the document it left, so a file changed while the host was off
//           is noticed when it starts. The first line is version 0: the document
//           as the host first found it
//   own     what the sender's next batch needs when it was made before this one
//           was answered: the text it put in each element, and what a fork
//           renamed
//   note    what the sender said it was doing, in words
//   change  a name the sender gave several batches that are one change
//   back    the versions this batch takes back (server/changes.js)
//   who     whose it is, by name, when they gave one
//   me      whose it is, by the name their browser keeps to itself
//   draft   it was made in somebody's own version, and came from there
//           (server/drafts.js)
//   of      in somebody's own version: this is version `of` of the document
//   aside   and these of its ops are not in effect there: [what about, number]
//   shown   what the others were about
//   from    the first of the versions this line stands for: typing that went out
//           a few letters at a time is one line once it is old
//   undid   the version just before, whose line was written and whose document
//           was not
//
// The line goes to the disk before the document does. A batch that cannot be
// numbered is refused with nothing changed; one that was numbered and then not
// written is found by its sha, and is free to be sent again.
//
// The lines are why a batch sent twice (an answer lost on the way back, a page
// that comes online after the host restarted) lands once.

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import * as here from './paths.js';
import { fixesFor } from './sync.js';

export const KEEP = 2000;
const KEEP_BYTES = 32 * 1024 * 1024;
const ANSWER_BYTES = 16 * 1024 * 1024;
export const shaOf = (source) => crypto.createHash('sha256').update(source).digest('hex');

// Stands in for a past that is not known: every op is then taken for what it
// can still do, and one whose element is gone is dropped on its own.
const UNKNOWN = { client: '\u0000unknown', by: 'outside', changes: [{ op: 0, id: '\u0000unknown', kind: 'attr', name: 'data-marble-unknown', before: null }] };

// `files`: where a host keeps its notes, and what it calls a document there
// ({ logDir(), noteName(name) }), when that is not as this package does it.
export function createLedger({ files = {} } = {}) {
  const { logDir, noteName } = { ...here, noteName: (name) => name, ...files };
  const docs = new Map();
  const fileOf = (name) => path.join(logDir(), `${noteName(name)}.batches.jsonl`);

  async function load(name) {
    const text = await fsp.readFile(fileOf(name), 'utf8').catch(() => '');
    const entries = [];
    for (const line of text.split('\n')) {
      if (!line) continue;
      try { const e = JSON.parse(line); if (Number.isInteger(e.v)) entries.push(e); } catch { /* a line cut short by a crash */ }
    }
    for (const e of entries) if (e.undid) { const u = entries.find((x) => x.v === e.undid); if (u) u.batch = null; }
    const doc = { v: entries.at(-1)?.v ?? 0, sha: entries.at(-1)?.sha ?? null, entries, bytes: text.length, answers: new Map(), answerBytes: 0, torn: text !== '' && !text.endsWith('\n') };
    // The host stopped in the middle of a line. Somebody may have been told that
    // number, so it is not used again.
    if (doc.torn) await add(name, doc, { sha: doc.sha, ops: null }).catch(() => { doc.v += 1; });
    await trim(name, doc);
    return doc;
  }

  async function write(name, doc, entry) {
    const line = `${JSON.stringify(entry)}\n`;
    await fsp.mkdir(logDir(), { recursive: true });
    try {
      await fsp.appendFile(fileOf(name), doc.torn ? `\n${line}` : line);
      doc.torn = false;
    } catch (err) {
      doc.torn = true;
      throw Object.assign(new Error(`the edit could not be written down: ${err.message}`), { status: 503 });
    }
    doc.bytes += line.length;
  }
  async function add(name, doc, { batch = null, client = null, by = null, sha, ops, record = null, own = null, undid = null, note = null, change = null, back = null, who = null, me = null, draft = null, of = null, aside = null, shown = null }) {
    const said = own && [own.names, own.texts, own.attrs, own.said, own.aside, own.sides, own.inners].some((x) => x && Object.keys(x).length) ? { own } : {};
    const entry = { v: doc.v + 1, t: Date.now(), batch, client, by, ...(who ? { who } : {}), ...(me ? { me } : {}), sha, ops, record, ...said, ...(undid ? { undid } : {}), ...(note ? { note } : {}), ...(change ? { change } : {}), ...(back?.length ? { back } : {}), ...(draft ? { draft } : {}), ...(of ? { of } : {}), ...(aside?.length ? { aside } : {}), ...(shown?.length ? { shown } : {}), ...(ops ? {} : { reset: true }) };
    await write(name, doc, entry);
    doc.v = entry.v;
    doc.sha = entry.sha;
    doc.entries.push(entry);
    return entry;
  }

  // Somebody's own version is measured from where it began, so what came after
  // that is kept while it is open, and all of what is in it, up to a limit.
  const holds = new Map(); // name → the version to keep from
  const hold = (name, v) => { if (v === null) holds.delete(name); else holds.set(name, v); };

  async function trim(name, doc) {
    const most = holds.has(name) ? KEEP * 5 : KEEP;
    if (doc.entries.length <= most * 1.5 && doc.bytes <= KEEP_BYTES) return;
    if (!name.includes('~')) doc.entries = squash(doc.entries, Date.now() - SETTLED);
    let bytes = 0, from = doc.entries.length;
    while (from > 0 && (doc.entries.length - from < KEEP || (doc.entries.length - from < most && doc.entries[from - 1].v > holds.get(name)))) {
      bytes += JSON.stringify(doc.entries[from - 1]).length + 1;
      if (bytes > KEEP_BYTES / 2 && from < doc.entries.length) break;
      from -= 1;
    }
    doc.entries = doc.entries.slice(from);
    const text = doc.entries.map((e) => `${JSON.stringify(e)}\n`).join('');
    doc.bytes = text.length;
    const tmp = `${fileOf(name)}.tmp`;
    await fsp.writeFile(tmp, text);
    await fsp.rename(tmp, fileOf(name));
  }

  // Everything below is called inside the document's write queue, except `of`
  // and `since`, which only read.
  const of = (name) => {
    if (!docs.has(name)) docs.set(name, load(name));
    return docs.get(name);
  };

  // A batch lands: its number, and then the document, by `save`.
  async function landed(name, { source, ...said }, save = null) {
    const doc = await of(name);
    const before = doc.sha;
    const entry = await add(name, doc, { ...said, sha: shaOf(source) });
    if (save) {
      try { await save(); } catch (err) {
        entry.batch = null;
        await add(name, doc, { by: 'outside', sha: before, ops: null, undid: entry.v }).catch(() => { doc.v += 1; doc.sha = before; });
        throw Object.assign(new Error(`the document could not be written: ${err.message}`), { status: 503 });
      }
    }
    if (doc.entries.length > KEEP * 1.5 || doc.bytes > KEEP_BYTES) await trim(name, doc).catch(() => {});
    return entry;
  }

  // The document as it is first found.
  async function begin(name, source, v = null) {
    const doc = await of(name);
    if (v !== null) doc.v = v;
    const entry = { v: doc.v, t: Date.now(), batch: null, client: null, by: null, sha: shaOf(source), ops: [], record: null };
    await write(name, doc, entry);
    doc.sha = entry.sha;
    doc.entries.push(entry);
  }

  // What the document said after its last batch, worked out from a kept copy and
  // the batches since, for when it was changed with the host off. Null when that
  // is not known.
  async function lastText(name, kept, apply) {
    const doc = await of(name);
    for (const { sha, read } of kept) {
      const at = doc.entries.findLastIndex((e) => e.sha === sha);
      if (at < 0) continue;
      const after = doc.entries.slice(at + 1);
      if (after.some((e) => !e.ops)) continue;
      try {
        let text = await read();
        for (const e of after) text = apply(text, e);
        if (shaOf(text) === doc.sha) return text;
      } catch { /* an older copy may do */ }
    }
    return null;
  }

  // The answer a batch was given, or enough of one, when it has landed before.
  async function seen(name, batch) {
    if (!batch) return null;
    const doc = await of(name);
    if (doc.answers.has(batch)) return { ...doc.answers.get(batch), replay: true };
    const e = doc.entries.findLast((x) => x.batch === batch);
    // It landed before the host restarted: what it was answered is gone, so the
    // page reads the document to see how it came out.
    return e ? { v: e.v, sha: e.sha, applied: e.ops?.length ?? 0, ops: e.ops ?? [], forks: [], dropped: [], fixes: [], reset: true, replay: true } : null;
  }
  async function answered(name, batch, answer) {
    if (!batch) return;
    const doc = await of(name);
    const size = (a) => 200 + a.ops.reduce((n, o) => n + (o.html?.length ?? o.text?.length ?? 0) + 100, 0) + a.fixes.reduce((n, f) => n + f.html.length, 0);
    doc.answers.set(batch, answer);
    doc.answerBytes += size(answer);
    while (doc.answers.size > 500 || (doc.answerBytes > ANSWER_BYTES && doc.answers.size > 1)) {
      const [first, old] = doc.answers.entries().next().value;
      doc.answers.delete(first);
      doc.answerBytes -= size(old);
    }
  }

  // What a batch made on version `base` has not seen, and what the sender's own
  // batches since did that it had not heard of when it made this one.
  const others = (client) => (e) => !client || e.client !== client || Boolean(e.of);
  const missed = async (name, base, client, unseen = null) => missedIn(await of(name), base, others(client), unseen);
  const own = async (name, base, client, unseen = null) => ownIn(await of(name), base, (e) => !others(client)(e), unseen);

  // What a page that has seen `since` still has to hear.
  async function since(name, at, me = null) {
    const doc = await of(name);
    const after = doc.entries.filter((e) => e.v > at);
    if (!Number.isInteger(at) || at < 0 || at > doc.v || spanOf(after) !== doc.v - at || after.some((e) => !e.ops)) return { v: doc.v, reset: true };
    return { v: doc.v, batches: after.map((e) => frameOf(e, me)) };
  }

  // Everything kept, oldest first, for whoever asks what has changed.
  const all = async (name) => (await of(name)).entries;

    // A copy that is over: nothing of it is kept.
  async function drop(name) { docs.delete(name); holds.delete(name); await fsp.rm(fileOf(name), { force: true }); }

  return { of, all, landed, begin, lastText, seen, answered, missed, own, since, hold, drop };
}

// What a page is told of a change. `mine` when the same person made it on another
// of their pages; who `me` is stays with the host.
export const frameOf = ({ v, from, batch, client, by, who, me: whose, ops, note, change, back, draft }, me = null) => ({ v, ...(from ? { from } : {}), batch, client, by, ...(who ? { who } : {}), ...(whose && whose === me ? { mine: true } : {}), ops, ...(note ? { note } : {}), ...(change ? { change } : {}), ...(back ? { back } : {}), ...(draft ? { draft } : {}) });

export const afterOf = (c, ops) => { const op = c.kind === 'text' || c.kind === 'inner' ? ops?.[c.op] : null, after = op?.id !== c.id ? undefined : c.kind === 'text' && op.type === 'setText' ? op.text : c.kind === 'inner' && op.type === 'setInner' ? op.html : undefined; return after === undefined ? c : { ...c, after, ...(op.run ? { run: op.run } : {}) }; };

// The records of everything after `base` that `other` says is somebody else's,
// oldest first. `unseen` is what the page has heard of and not shown, by
// version: { v: [the ops of it, by number] }.
export function missedIn(doc, base, other, unseen = null) {
  if (base >= doc.v && !unseen) {
    // The page is ahead of the host, whose own count was lost: go on from the
    // page's number, so no number is ever given out twice.
    if (base > doc.v && base - doc.v < 10_000) doc.v = base;
    return [];
  }
  const entries = doc.entries.filter((e) => e.v > base || unseen?.[e.v]);
  const whole = spanOf(entries.filter((e) => e.v > base)) === doc.v - base && Object.keys(unseen ?? {}).every((v) => entries.some((e) => e.v === Number(v)));
  const theirs = entries.filter(other);
  const records = theirs.filter((e) => e.record).map((e) => {
    const only = e.v <= base ? unseen[e.v] : null;
    // Words come with what they were changed to, and where in them their writer was.
    const changes = (only ? e.record.changes.filter((c) => only.includes(c.op)) : e.record.changes).map((c) => afterOf(c, e.ops));
    return { ...e.record, who: e.who ?? null, v: e.v, changes };
  });
  return whole && records.length === theirs.length ? records : [UNKNOWN, ...records];
}

// { names, texts: { id: { v, text } }, attrs, aside, sides, inners, said }: see sync.js.
// `inners` is every markup its writer gave an element of words, in order, from as
// far back as the oldest thing it has not shown: { id, v, html | text, run }.
export function ownIn(doc, base, mine, unseen = null) {
  const out = { names: {}, texts: {}, attrs: {}, aside: {}, sides: [], inners: [], said: [] };
  const from = Math.min(base, ...Object.keys(unseen ?? {}).map((v) => Number(v) - 1));
  for (const e of doc.entries) {
    if (e.v <= from || !mine(e)) continue;
    for (const x of e.own?.said ?? []) out.inners.push({ ...x, v: e.v });
    for (const x of e.own?.inners ?? []) out.inners.push({ ...x, v: e.v });
    if (e.v <= base || !e.own) continue;
    Object.assign(out.names, e.own.names);
    Object.assign(out.aside, e.own.aside);
    out.sides.push(...(e.own.sides ?? []));
    for (const { id, text, run } of e.own.said ?? []) { out.texts[id] = { v: e.v, text }; out.said.push({ id, v: e.v, text, ...(run ? { run } : {}) }); }
    for (const [id, text] of Object.entries(e.own.texts ?? {})) if (text === null) delete out.texts[id]; else out.texts[id] = { v: e.v, text };
    for (const [key, value] of Object.entries(e.own.attrs ?? {})) out.attrs[key] = { v: e.v, value };
  }
  return out;
}

// How many versions these lines stand for.
const spanOf = (entries) => entries.reduce((n, e) => n + e.v - (e.from ?? e.v) + 1, 0);

// Typing goes out several times a second. Once nobody can still be behind it, a
// run of it in one element by one writer is one line: what was there before the
// run, and what was there after.
const SETTLED = 120_000;
export function squash(entries, before = Infinity) {
  const typed = (e) => e.t < before && e.batch && !e.back && !e.undid && e.ops?.length === 1 && e.ops[0].type === 'setText' && e.record?.changes.length === 1 && e.record.changes[0].kind === 'text';
  const out = [];
  for (const e of entries) {
    const p = out.at(-1);
    const goesOn = p && typed(p) && typed(e) && p.client === e.client && p.by === e.by && p.who === e.who && p.change === e.change && p.note === e.note && p.draft === e.draft && !p.of && !e.of && p.ops[0].id === e.ops[0].id && e.t - p.t < 30_000;
    if (goesOn) out[out.length - 1] = { ...e, from: p.from ?? p.v, record: { ...e.record, changes: [{ ...e.record.changes[0], before: p.record.changes[0].before }] } };
    else out.push(e);
  }
  return out;
}

// The elements a sender has to put right after its batch met others', as they
// are now: [{ id, html }], outermost only. A forked element is answered under
// its own id with the <marble-alt> now standing there, and one that is gone with
// no html. `reload` when only reading the document again will do, since <html>,
// <head> and <body> cannot be swapped in place.
export function settleFixes(doc, fixIds, forks) {
  const wrapper = new Map(forks.filter((f) => f?.wrapper).map((f) => [f.id, f.wrapper]));
  const wanted = new Set([...fixIds.filter((id) => ![...wrapper.values()].includes(id)), ...wrapper.keys()]);
  const outer = (id) => fixesFor(doc, [id])[0]?.html ?? null;
  const fixes = [];
  let reload = false;
  for (const id of wanted) {
    const html = outer(wrapper.get(id) ?? id);
    if (html && /^<(html|head|body)[\s>]/i.test(html)) {
      if (!wrapper.size || ![...wrapper.values()].every((w) => html.includes(`data-marble-id="${w}"`))) reload = true;
      continue;
    }
    fixes.push({ id, html: html ?? '', holds: [id, wrapper.get(id)].filter(Boolean) });
  }
  const inside = (a, b) => a !== b && b.holds.some((id) => a.html.includes(`data-marble-id="${id}"`));
  return { fixes: fixes.filter((f) => !fixes.some((o) => inside(o, f))).map(({ id, html }) => ({ id, html })), reload };
}
