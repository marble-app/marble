// The versions of one element, and who made each.
//
// The host keeps the document before every write, and logs every op with its
// author. Neither knows about elements, and neither has to: what an element was
// at any moment is its slice of the document then, so an element's versions are
// the moments its slice changed. A part's versions include its pieces', because
// its slice holds theirs, and one field's versions leave the rest of the page
// out for the same reason.
//
// Going back changes that element and nothing else. The ops that do it are the
// fewest that turn the element into what it was, so a rewind reads, undoes and
// merges like any other edit:
//
//   - a piece that has since moved out to another part of the page stays there
//   - a piece that has since moved in from elsewhere goes back where it was,
//     when that place is still there, and otherwise stays
//   - an element that has been removed is put back where it was

import fsp from 'node:fs/promises';
import path from 'node:path';
import { parseHTML, serialize } from '../lib/records/dom-lite.js';
import { listCheckpoints, readCheckpoint } from './history.js';
import { logDir } from './paths.js';
import { applyOps, sliceOf } from './patcher.js';
import { canon, rewriteOps } from './reidentify.js';

const ID = 'data-marble-id';
const ID_RE = /^[\w-]{1,64}$/;
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;

// Who an op is from, as a host writes it down: "person", "agent:<name>",
// "person:<name>", "page" for an edit the page's own script made with nobody's
// hand on it, or "outside" for a file changed by something that did not say.
export function authorOf(value, client = null) {
  const v = String(value ?? '').trim();
  if (v === 'page') return v;
  if (/^(person|agent)(:[\p{L}\p{M}\p{N}_ .-]{1,40})?$/u.test(v)) return v;
  return client ? 'person' : 'outside';
}

// An element's bytes found by looking for its id and walking to where its tag
// closes, which costs nothing beside a parse. Used to see that nothing changed;
// anything that did change is read again properly.
function roughSlice(source, id) {
  const name = `${ID}="${id}"`;
  let at = source.indexOf(name);
  // A style or a script may name it too ([data-marble-id="x"] { … }). The
  // element is the one whose tag it is in.
  while (at >= 0 && !/<[a-zA-Z](?:[^<>"']|"[^"]*"|'[^']*')*\s$/.test(source.slice(Math.max(0, source.lastIndexOf('<', at)), at))) at = source.indexOf(name, at + 1);
  if (at < 0) return source.includes(id) ? undefined : null;
  const start = source.lastIndexOf('<', at);
  const tag = source.slice(start + 1).match(/^[a-zA-Z][\w-]*/)?.[0];
  if (!tag) return null;
  const re = /<!--[\s\S]*?-->|<(script|style|textarea)\b(?:"[^"]*"|'[^']*'|[^"'>])*>[\s\S]*?<\/\1\s*>|<\/?([a-zA-Z][\w-]*)(?:"[^"]*"|'[^']*'|[^"'>])*>/g;
  re.lastIndex = start;
  let depth = 0, m;
  while ((m = re.exec(source))) {
    if (!m[2]) { if (!depth && m[1]) return source.slice(start, re.lastIndex); continue; }
    if (m[2] !== tag) continue;
    if (VOID.test(tag)) return m[0];
    depth += m[0][1] === '/' ? -1 : 1;
    if (!depth) return source.slice(start, re.lastIndex);
  }
  return undefined;
}
// Whether a rough slice is the element and nothing more: a tag left open for the
// parser to close takes its neighbours with it.
function sound(html, id) {
  if (/^<(html|head|body|t[dhr]|tbody|thead|tfoot|caption|col|colgroup)\b/i.test(html)) return false;
  try {
    const kids = parseHTML(`<!doctype html><html><head></head><body>${html}</body></html>`).body.children;
    return kids.length === 1 && kids[0].getAttribute(ID) === id;
  } catch { return false; }
}
const LARGE = 200_000; // past this, comparing the bytes is enough
// The same slice cut out as it stands, for a part that is only compared.
const slice = (source, id) => { try { return sliceOf(source, id).html; } catch { return null; } };
const idsIn = (html) => new Set([...String(html || '').matchAll(/data-marble-id="([^"]+)"/g)].map((m) => m[1]));
const plain = (html) => (html === null ? null : canon(`<!doctype html><html><head></head><body>${html}</body></html>`));

async function readLog(name) {
  const text = await fsp.readFile(path.join(logDir(), `${name}.ops.jsonl`), 'utf8').catch(() => '');
  const out = [];
  for (const line of text.split('\n')) { if (!line) continue; try { out.push(JSON.parse(line)); } catch { /* a line cut short by a crash */ } }
  return out;
}

// versionsOf(name, source, id) → [{ sha, t, by, now, gone, bytes }], newest
// first. `sha` names the kept document that holds this version ("now" for the
// one on the page), `t` is when it came to be, and `by` who made it so (empty
// for the first one the host saw).
export async function versionsOf(name, source, id) {
  if (!ID_RE.test(id)) throw new Error('bad element id');
  const kept = (await listCheckpoints(name)).reverse();
  const log = await readLog(name);
  const states = [];
  let rough;
  let exact = null;
  const see = (doc, entry) => {
    const r = roughSlice(doc, id);
    if (states.length && r === rough && r !== undefined) { states.at(-1).last = entry; return; }
    rough = r;
    // Parsing one element is nothing beside parsing the document around it.
    const s = r && r.length < LARGE && sound(r, id) ? r : r === null ? null : r && r.length >= LARGE ? r : slice(doc, id);
    const p = s && s.length >= LARGE ? s : plain(s);
    if (states.length && p === exact) { states.at(-1).last = entry; return; }
    exact = p;
    states.push({ first: entry, last: entry, html: s });
  };
  for (const entry of kept) { const doc = await readCheckpoint(name, entry.sha); if (doc !== null) see(doc, entry); }
  see(source, { sha: 'now', t: Date.now() });

  const out = states.map((st, i) => {
    const before = states[i - 1];
    let t = st.first.t, by = [];
    if (before) {
      // The change came between the last document that held the version before
      // and the first that held this one.
      const from = before.last.t, to = st.first.sha === 'now' ? Infinity : st.first.t;
      const mine = new Set([...idsIn(before.html), ...idsIn(st.html), id]);
      const brings = (op) => before.html === null && op.type === 'insert' && idsIn(op.html).has(id);
      const hits = log.filter((op) => op.t >= from && op.t <= to && (mine.has(op.id) || mine.has(op.parentId) || brings(op)));
      t = hits.at(-1)?.t ?? before.last.t;
      by = [...new Set(hits.map((op) => op.by).filter(Boolean))];
      if (!by.length && before.last.by) by = [before.last.by];
    }
    return { sha: st.last.sha, t, by, now: i === states.length - 1, gone: st.html === null, bytes: st.html?.length ?? 0 };
  });
  // Before it was there is not a version of it.
  while (out.length && out[0].gone) out.shift();
  return out.reverse();
}

// The element as it was in one kept document, as markup.
export async function versionAt(name, id, sha, source = null) {
  const doc = sha === 'now' ? source : await readCheckpoint(name, sha);
  if (doc === null) throw new Error(`no version ${String(sha).slice(0, 12)}`);
  return slice(doc, id);
}

// planRewind(source, old, id) → { ops, undo, returned, kept }: the ops that
// make element `id` of `source` what it was in `old`, and the ops that undo them.
export function planRewind(source, old, id) {
  const now = parseHTML(source), then = parseHTML(old);
  const find = (doc, x) => (doc.documentElement.getAttribute(ID) === x ? doc.documentElement : doc.documentElement.querySelector(`[${ID}="${x}"]`));
  const was = find(then, id);
  if (!was) throw new Error('that version does not hold this element');
  const el = find(now, id);
  if (/^(html|head|body)$/i.test(was.localName)) throw new Error('to take the whole page back, restore the document');
  const next = was.cloneNode(true);
  const returned = [], kept = [];
  const all = (root) => root.querySelectorAll(`[${ID}]`);
  // Pieces that live elsewhere on the page now are left where they are.
  for (const e of all(next)) {
    const x = e.getAttribute(ID), there = find(now, x);
    if (there && !(el && (el === there || el.contains(there)))) { e.remove(); kept.push(x); }
  }
  if (el) {
    const had = new Set([id, ...all(was).map((e) => e.getAttribute(ID))]);
    for (const e of all(el)) {
      const x = e.getAttribute(ID);
      if (had.has(x) || !el.contains(e)) continue;
      const home = find(then, x);
      if (!home) continue; // made here since: it goes with this version
      // Moved in since: back to where it was, or it stays.
      const p = home.parentElement?.getAttribute(ID), to = p ? find(now, p) : null;
      if (to && !el.contains(to)) { to.insertBefore(e, following(home, to)); returned.push(x); } else { next.appendChild(e); kept.push(x); }
    }
    el.parentElement.insertBefore(next, el);
    el.remove();
  } else {
    let p = was.parentElement;
    while (p && !find(now, p.getAttribute(ID))) p = p.parentElement;
    const to = p ? find(now, p.getAttribute(ID)) : now.body;
    to.insertBefore(next, p === was.parentElement ? following(was, to) : null);
  }
  const target = serialize(now);
  return { ...between(source, target, id), returned, kept };
}
// The sibling after `home` in the old page that is still in the same place.
function following(home, parent) {
  for (let n = home.nextElementSibling; n; n = n.nextElementSibling) {
    const x = n.getAttribute(ID);
    const here = x && parent.children.find((c) => c.getAttribute(ID) === x);
    if (here) return here;
  }
  return null;
}
// Where the element stands in both, it is compared on its own, with stand-in
// names for its pieces that have none, so that an unnamed piece elsewhere on
// the page, or one in it that did not change, costs nothing.
const STAND = 'unnamed--';
function alone(html) {
  const doc = parseHTML(`<!doctype html><html ${ID}="${STAND}h"><head ${ID}="${STAND}d"></head><body ${ID}="${STAND}b">${html}</body></html>`);
  const walk = (el, key) => { let n = 0; for (const c of el.children) { const x = c.getAttribute(ID); const k = x || `${key}-${n++}-${c.localName}`; if (!x) c.setAttribute(ID, k); walk(c, x ? `${STAND}${x}` : k); } };
  walk(doc.body, `${STAND}r`);
  return serialize(doc);
}
function within(source, target, id) {
  const a = slice(source, id), b = slice(target, id);
  if (!a || !b || a === b) return null;
  const [from, to] = [alone(a), alone(b)];
  const go = (x, y, start, end) => {
    const r = rewriteOps(x, y, { exact: true });
    if (!r.faithful) return null;
    for (const op of r.ops) {
      if (op.html) op.html = op.html.replace(new RegExp(` ${ID}="${STAND}[^"]*"`, 'g'), '');
      if ([op.id, op.parentId, op.beforeId].some((i) => i?.startsWith(STAND))) return null;
    }
    try { return canon(applyOps(start, r.ops)) === canon(end) ? r.ops : null; } catch { return null; }
  };
  const ops = go(from, to, source, target);
  const undo = ops && go(to, from, target, source);
  return undo && { ops, undo };
}
function between(source, target, id) {
  const inside = within(source, target, id);
  if (inside) return inside;
  const there = rewriteOps(source, target, { exact: true });
  const named = idsIn(source);
  const made = new Set(there.ops.filter((o) => o.type === 'insert').flatMap((o) => [...idsIn(o.html)]));
  const usable = (ops, ids) => ops.every((o) => [o.id, o.parentId, o.beforeId].every((x) => !x || ids.has(x)));
  if (there.faithful && usable(there.ops, new Set([...named, ...made]))) {
    if (!there.ops.length) return { ops: [], undo: [] };
    const after = applyOps(source, there.ops);
    const back = rewriteOps(after, source, { exact: true });
    if (back.faithful && usable(back.ops, new Set([...idsIn(after), ...named]))) return { ops: there.ops, undo: back.ops };
  }
  // Something in it has no id for an op to name: the element goes in whole.
  const swap = (a, b) => {
    const before = slice(a, id), then = slice(b, id);
    const spot = parseHTML(before ? a : b).documentElement.querySelector(`[${ID}="${id}"]`);
    let next = spot.nextElementSibling;
    while (next && !next.getAttribute(ID)) next = next.nextElementSibling;
    return [
      ...(before ? [{ type: 'remove', id }] : []),
      ...(then ? [{ type: 'insert', parentId: spot.parentElement.getAttribute(ID), beforeId: next ? next.getAttribute(ID) : null, html: then }] : []),
    ];
  };
  return { ops: swap(source, target), undo: swap(target, source) };
}
