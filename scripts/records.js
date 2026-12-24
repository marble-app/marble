#!/usr/bin/env node
// Marble records from a command line: what an agent uses to read and change
// any records app without reading its look or its script.
//
//   node scripts/records.js read  <file.mrbl>                 every collection as JSON
//   node scripts/records.js check <file.mrbl>                 the validator's errors and warnings
//   node scripts/records.js plan  <file.mrbl> '<gesture>'     the ops for a gesture, as JSON
//   node scripts/records.js do    <file.mrbl> '<gesture>'     plan, then write the file (no host open)
//   node scripts/records.js copy  <file.mrbl> <id> [--no-history]   any element, as a part that stands on its own
//   node scripts/records.js paste <file.mrbl> <parent-id> [before-id] [--plan] < part.html   paste a part in and write the file (--plan: print the ops only)
//   node scripts/records.js inspect < part.html               what a part would bring: scripts, agents, outside loads
//   (paste checks a part first: what would run by itself is left out, kinds and agent buttons are held; --trust skips it)
//   node scripts/records.js reply <file.mrbl> <parent-id> [before-id] < answer.md   an answer with parts in it, as one piece of the page
//   node scripts/records.js declare <file.mrbl> 'task { … }'   give every part of a kind this declaration
//   node scripts/records.js changes  <page-url> [id]         what has been changed and by whom, newest first (or to one element)
//   node scripts/records.js takeback <page-url> <v[,v…]>     take a change back (its vs), whoever made it, keeping what came after
//   node scripts/records.js versions <page-url> <id>         what one element has been, and who made it so
//   node scripts/records.js rewind   <page-url> <id> <sha>   make it that again, and nothing else
//
// With Marble installed, `marble parts …` is this script.
//
// Where a host is open on the file, name the page instead of the file
// (http://localhost:4321/a/Trip) and say who is asking (--as claude): the
// change goes through the host as ops, signed, so open pages keep their place
// and the element's versions say who made them.
//   node scripts/records.js runtime [file.mrbl]               put the runtime in a file, or print it
//
// A gesture: {"do":"set","record":{"collection":"tasks","id":"r1"},"field":"status","value":"done"}
// (also add, remove, move, toggle; see docs/LANGUAGE.md). `plan` prints
// {"ops": [...], "undo": [...]} for apply_ops or POST /ops; it never writes.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeAtomic } from '../server/history.js';
import { records, check, change, copy, paste, checkPart, parseHTML, declare, replyHTML, withRuntime } from '../lib/records/node.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const asAt = argv.indexOf('--as');
const who = asAt >= 0 ? argv.splice(asAt, 2)[1] : process.env.MARBLE_WHO || null;
// What the change is, in a few words, for whoever reads the list of changes.
const noteAt = argv.indexOf('--note');
const said = noteAt >= 0 ? argv.splice(noteAt, 2)[1] : null;
const [cmd, file, arg, arg2] = argv;
const out = (v) => process.stdout.write(JSON.stringify(v, null, 1) + '\n');

// A page on a host, or a file.
const at = /^https?:\/\//.test(file || '') ? new URL(file) : null;
const app = at ? decodeURIComponent(at.pathname.replace(/^\/a\//, '').replace(/\.mrbl$/, '')) : null;
const by = `agent:${String(who || 'agent').replace(/[^\p{L}\p{M}\p{N}_ .-]/gu, '').slice(0, 40) || 'agent'}`;
// The version read, which the write says it was made on.
let version = null;
const client = `tool-${process.pid}-${Date.now().toString(36)}`;
const ask = async (route, query, body) => {
  const url = new URL(route, at.origin);
  for (const [k, v] of Object.entries({ app, ...query })) url.searchParams.set(k, v);
  const res = await fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  let said; try { said = JSON.parse(text); } catch { said = null; }
  if (route === '/source') version = res.headers.get('X-Marble-Version');
  if (!res.ok) throw new Error(said?.error || `the host answered ${res.status}`);
  return said ?? text;
};
const source = at ? await ask('/source', {}).catch((e) => { process.stderr.write(`could not read ${file}: ${e.message}\n`); process.exit(1); }) : cmd && file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
const read = () => { if (source === null) throw new Error(`there is no file ${file}`); return source; };
// Written whole or not at all, and never over an edit made since it was read.
const save = async (next) => {
  if (fs.readFileSync(file, 'utf8') !== source) throw new Error(`${file} changed while this was being worked out; nothing was written`);
  await writeAtomic(fs.realpathSync(file), next);
};
const send = (ops, more = {}) => ask('/ops', { by, client, ...(version === null ? {} : { base: version }), ...(said ? { note: said } : {}), ...more }, ops);
const land = async (p, more) => { if (at) await send(p.ops, more); else await save(p.source); };
const onHost = () => { if (!at) throw new Error('changes are kept by the host: name the page (http://…/a/Name), not the file'); };

switch (cmd) {
  case 'read': out(records(read())); break;
  case 'check': { const v = check(read()); out(v); process.exitCode = v.errors.length ? 1 : 0; break; }
  case 'plan':
  case 'do': {
    const p = change(read(), JSON.parse(arg), { me: who || 'Agent', why: process.env.MARBLE_WHY || null });
    if (p.refused) { out({ refused: true, says: p.says }); process.exitCode = 2; break; }
    if (cmd === 'do' && p.ops.length) await land(p, !said && JSON.parse(arg).do === 'declare' ? { note: p.what } : {});
    out({ ops: p.ops, undo: p.undo, what: p.what });
    break;
  }
  case 'copy': {
    const c = copy(read(), arg, { from: app || path.basename(file).replace(/\.mrbl$/, ''), history: !process.argv.includes('--no-history') });
    process.stdout.write(c.html + '\n');
    const { html, ...rest } = c;
    process.stderr.write(JSON.stringify(rest, null, 1) + '\n');
    break;
  }
  case 'paste': {
    const html = fs.readFileSync(0, 'utf8');
    const p = paste(read(), html, { parent: arg, before: arg2 && !arg2.startsWith('--') ? arg2 : null }, { trust: process.argv.includes('--trust') ? 'trust' : 'check' });
    if (p.refused) { out({ refused: true, says: p.says }); process.exitCode = 2; break; }
    const planOnly = process.argv.includes('--plan');
    if (planOnly) { out({ ops: p.ops, undo: p.undo, id: p.id, part: p.part, kinds: p.kinds, safety: p.safety, runtimeAdded: !!p.runtimeAdded }); break; }
    await land(p);
    out({ id: p.id, part: p.part, kinds: p.kinds, safety: p.safety, runtimeAdded: !!p.runtimeAdded, ops: p.ops.map((o) => ({ ...o, html: o.html && o.html.length > 200 ? o.html.slice(0, 200) + '…' : o.html })) });
    break;
  }
  case 'reply': {
    const p = paste(read(), replyHTML(fs.readFileSync(0, 'utf8'), { from: who || 'agent' }), { parent: arg, before: arg2 && !arg2.startsWith('--') ? arg2 : null }, { trust: 'check' });
    if (p.refused) { out({ refused: true, says: p.says }); process.exitCode = 2; break; }
    await land(p);
    const v = check(p.source);
    out({ id: p.id, safety: p.safety, runtimeAdded: !!p.runtimeAdded, errors: v.errors, warnings: v.warnings });
    process.exitCode = v.errors.length ? 1 : 0;
    break;
  }
  case 'declare': {
    const d = declare(read(), arg);
    if (d.refused) { out(d); process.exitCode = 2; break; }
    if (d.ops.length) await land(d);
    const v = check(d.source);
    out({ kind: d.kind, changed: d.changed, errors: v.errors, warnings: v.warnings });
    process.exitCode = v.errors.length ? 1 : 0;
    break;
  }
  case 'changes': onHost(); out((await ask('/changes', arg ? { id: arg } : {})).changes); break;
  case 'takeback': {
    onHost();
    const p = await ask('/changes', { take: arg });
    if (p.refused) { out(p); process.exitCode = 2; break; }
    if (p.ops.length) { version = p.v; await send(p.ops, { back: p.vs.join(',') }); }
    out({ changed: !!p.ops.length, kept: p.kept });
    break;
  }
  case 'versions': out((await ask('/element', { id: arg })).versions); break;
  case 'rewind': {
    const p = await ask('/element', { id: arg, sha: arg2, plan: '' });
    if (p.ops.length) await send(p.ops);
    out(p);
    break;
  }
  case 'inspect': {
    const html = fs.readFileSync(file && file !== '-' && fs.existsSync(file) ? file : 0, 'utf8');
    const doc = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
    const root = doc.body.children[0];
    out(root ? checkPart(root, { policy: 'report' }) : { says: 'there is nothing to inspect' });
    break;
  }
  case 'runtime': {
    if (!file) { process.stdout.write(fs.readFileSync(path.join(ROOT, 'lib/records/marble-records.js'), 'utf8')); break; }
    if (at) throw new Error('name the file, not the page');
    const next = withRuntime(read());
    if (next !== source) await save(next);
    process.stdout.write(`${file}: ${next === source ? 'it has the runtime already' : 'the runtime is in it'}
`);
    break;
  }
  default:
    process.stderr.write('usage: marble parts read|check|plan|do <file or page url> [gesture JSON] | copy <file> <id> | paste|reply <file> <parent-id> [before-id] | declare <file> "kind { … }" | changes <page url> [id] | takeback <page url> <v,…> | versions|rewind <page url> <id> [sha] | runtime [file]\n');
    process.exitCode = 64;
}
