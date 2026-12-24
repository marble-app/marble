// The changes a document has had, and taking one back.
//
// Undo in a page is that page's: it forgets when the tab closes and never holds
// what somebody else did. But every batch that lands is already written down with
// who made it and what each op replaced (server/ledger.js). So the host can list
// the changes, a person's and an agent's in one list, and work out the ops that
// take any one of them back, whoever made it and whatever has happened since.
//
//   changesOf(entries)              → [{ id, vs, t, by, what, note, ids, back, takenBack }]
//   planTakeBack(source, entries, vs) → { ops, undo, kept, needs } or { refused, says }
//
// A change is one batch. Batches that go on with the same thing (typing in one
// field, a slider being dragged) and batches their sender filed under one name
// (`change=`, for an agent whose work takes several) are one change together.
//
// Taking a change back is itself an edit made of ordinary ops. It changes what
// the change changed and nothing else:
//
//   - where nobody has touched it since, it is what it was before
//   - words, scripts, styles, classes and declarations that somebody has changed
//     elsewhere since keep that, and lose only what this change put in
//   - what somebody changed over it since stays theirs, and is listed in `kept`
//   - an element the change added goes, unless somebody else has worked in it
//
// Taking a take-back back does the change again, so there is no second list of
// things to redo.

import { parseHTML, serialize } from '../lib/records/dom-lite.js';
import { splitTop } from '../lib/records/decl.js';
import { check } from '../lib/records/node.js';
import { openDocument } from './engine.js';
import { mergeText } from './merge-text.js';
import { applyBatch, attrOfElement, placeOfElement, textOfElement } from './sync.js';

const ID = 'data-marble-id';
const PART = 'data-marble-part';
const SITTING = 60_000; // the same thing, taken up again within this, is one change

const nameOf = (c) => String(c.name ?? '').toLowerCase();
const targetsOf = (e) => (e.record?.changes ?? []).filter((c) => c.kind !== 'look' && !(c.kind === 'attr' && c.name === ID));
const sameThing = (a, b) => {
  const key = (e) => {
    const set = new Set();
    for (const c of targetsOf(e)) { if (!['text', 'attr', 'inner'].includes(c.kind)) return null; set.add(`${c.kind} ${c.id} ${nameOf(c)}`); }
    return set.size ? [...set].sort().join('|') : null;
  };
  const k = key(a);
  return k !== null && k === key(b);
};

// The batches that stand: neither taken back, nor the taking back of one.
function standing(entries) {
  const back = new Set();
  for (const e of [...entries].reverse()) if (e.back && !back.has(e.v)) for (const v of e.back) back.add(v);
  return { back, stands: (e) => !back.has(e.v) && !e.back };
}

// ------------------------------------------------------------------ the list

export function changesOf(entries, { source = null, limit = 100, within = null } = {}) {
  const { back } = standing(entries);
  const names = source === null ? null : readNames(source);
  const groups = [];
  const latest = new Map(); // who → their change still open
  for (const e of entries) {
    if (e.v === 0 || e.undid || (!e.reset && !targetsOf(e).length)) continue;
    const who = `${e.client ?? ''} ${e.by ?? ''}`;
    const tip = latest.get(who);
    const last = tip?.entries.at(-1);
    const goesOn = tip && !e.reset && !last.reset && !e.back && !last.back && back.has(e.v) === back.has(last.v) &&
      (e.change ? e.change === last.change : !last.change && e.t - last.t < SITTING && sameThing(last, e));
    if (goesOn) tip.entries.push(e);
    else { const g = { entries: [e] }; groups.push(g); latest.set(who, g); }
  }
  const out = [];
  for (const { entries: es } of groups.reverse()) {
    const ids = [...new Set(es.flatMap((e) => targetsOf(e).flatMap((c) => (c.kind === 'insert' ? c.added ?? [c.parent] : [c.id]))))].filter(Boolean);
    // An element taken out is known by its own id, which is no longer in it.
    if (within && !es.some((e) => targetsOf(e).some((c) => within.has(c.id) || (c.added ?? []).some((x) => within.has(x)) || within.has(c.parent)))) continue;
    out.push({
      id: es[0].v,
      vs: es.map((e) => e.v),
      t: es.at(-1).t,
      by: es[0].by ?? 'outside',
      what: describe(es, names),
      ...(es.some((e) => e.note) ? { note: es.findLast((e) => e.note).note } : {}),
      ids,
      ...(es[0].back ? { back: es[0].back } : {}),
      takenBack: es.every((e) => back.has(e.v)),
      ...(es.some((e) => e.reset) ? { whole: true } : {}),
    });
    if (out.length >= limit) break;
  }
  return out;
}

const clip = (s, n = 48) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
const plain = (html) => { try { const d = parseHTML(`<!doctype html><body>${html}</body>`); for (const x of d.querySelectorAll('script, style, template')) x.remove(); return clip(d.body.textContent); } catch { return ''; } };
const kindOf = (part) => String(part ?? '').split('{')[0].trim();
const say = (name) => String(name).replace(/^data-(marble-)?/, '').replace(/[-_]/g, ' ');

// What an element is called: its kind and its first words, or its words alone.
function readNames(source) {
  let doc = null;
  return (id) => {
    try {
      doc ??= parseHTML(source);
      const el = doc.querySelector(`[${ID}="${id}"]`);
      if (!el) return null;
      const part = el.closest(`[${PART}]`);
      if (!part || /^(script|style)$/.test(el.localName)) return { tag: el.localName, what: null, words: clip(el.textContent, 32) };
      const title = part.querySelector('[data-marble-field]');
      return { tag: el.localName, what: kindOf(part.getAttribute(PART)), words: clip(title && title.closest(`[${PART}]`) === part ? title.textContent : '', 32), self: part === el };
    } catch { return null; }
  };
}

export function lineKey(line) {
  const act = line.match(/^do\s+([^\s:]+)\s*:/);
  if (act) return `do ${act[1]}`;
  const name = line.slice(0, line.indexOf(':')).trim();
  return name === 'must' ? line.replace(/\s+/g, ' ') : name;
}
const linesOf = (text) => {
  const s = String(text ?? '').trim(), i = s.indexOf('{');
  return i < 0 ? [] : splitTop(s.slice(i + 1, s.endsWith('}') ? -1 : undefined), ';').map((l) => l.replace(/\s+/g, ' '));
};

// One line per thing, so a list of a feature's forty ops still reads.
function describe(entries, names) {
  if (entries.some((e) => e.reset)) return ['Changed the whole document'];
  const said = new Map();
  const tell = (key, words) => { if (!said.has(key)) said.set(key, words); };
  const whose = (id) => { const n = names?.(id); return n?.what ? `${n.what}${n.words ? ` “${n.words}”` : ''}: ` : ''; };
  const first = new Map(), last = new Map();
  for (const e of entries) for (const c of targetsOf(e)) { const k = `${c.kind} ${c.id} ${nameOf(c)}`; if (!first.has(k)) first.set(k, c); last.set(k, e.ops?.[c.op]); }
  for (const e of entries) {
    for (const c of targetsOf(e)) {
      const k = `${c.kind} ${c.id} ${nameOf(c)}`;
      const was = first.get(k).before, op = last.get(k) ?? {};
      if (c.kind === 'text') tell(k, `${was?.trim() ? `“${clip(was, 32)}” → ` : 'Wrote '}“${clip(op.text, 32)}”`);
      else if (c.kind === 'inner') tell(k, names?.(c.id)?.tag === 'script' ? 'Changed the page’s code' : names?.(c.id)?.tag === 'style' ? 'Changed the page’s styles' : `Changed the contents of ${plain(op.html) ? `“${clip(plain(op.html), 32)}”` : 'an element'}`);
      else if (c.kind === 'insert') {
        const html = String(e.ops?.[c.op]?.html ?? '');
        const kind = kindOf(html.match(/^[^>]*?\sdata-marble-part="([^"]*)"/)?.[1]);
        tell(`${k}${c.op}`, /^\s*<script/i.test(html) ? 'Added code' : /^\s*<style/i.test(html) ? 'Added styles' : `Added ${kind || ''}${kind && plain(html) ? ' ' : ''}${plain(html) ? `“${clip(plain(html), 32)}”` : kind ? '' : 'an element'}`);
      } else if (c.kind === 'remove') { const kind = kindOf(String(c.before ?? '').match(/^[^>]*?\sdata-marble-part="([^"]*)"/)?.[1]); tell(k, `Removed ${kind ? `${kind} ` : ''}${plain(c.before) ? `“${clip(plain(c.before), 32)}”` : kind ? '' : 'an element'}`.trim()); }
      else if (c.kind === 'move') tell(k, `Moved ${names?.(c.id)?.words ? `“${names(c.id).words}”` : 'an element'}`);
      else if (c.kind === 'attr' && nameOf(c) === PART) {
        const a = new Map(linesOf(was).map((l) => [lineKey(l), l])), b = new Map(linesOf(op.value).map((l) => [lineKey(l), l]));
        for (const [n, l] of b) if (a.get(n) !== l) tell(`${kindOf(op.value)} ${n}`, `Every ${kindOf(op.value)} ${a.has(n) ? 'changed' : 'has'} ${l}`);
        for (const n of a.keys()) if (!b.has(n)) tell(`${kindOf(was)} ${n}`, `No ${kindOf(was)} has ${n} any more`);
      } else if (c.kind === 'attr') {
        if (nameOf(c) === 'style' || nameOf(c) === 'class') { tell(k, `${whose(c.id)}Changed how it looks`); continue; }
        const v = (x) => (x === null || x === undefined ? 'nothing' : x === '' ? 'yes' : clip(x, 32));
        tell(k, `${whose(c.id)}${say(c.name)} ${op.value === '' || (op.value == null && was === '') ? (op.value === '' ? 'yes' : 'no') : `${v(was)} → ${v(op.value)}`}`);
      }
    }
  }
  const list = [...said.values()];
  return list.length > 6 ? [...list.slice(0, 5), `and ${list.length - 5} more`] : list;
}

// ------------------------------------------------------------------ taking back

// Three sets of keyed pieces brought together: what `ours` did to `base`, done
// to `theirs`. Null when both changed one piece differently.
function mergeKeyed(base, ours, theirs, key) {
  const of = (list) => new Map(list.map((x) => [key(x), x]));
  const b = of(base), o = of(ours), t = of(theirs);
  const out = [...theirs];
  for (const k of new Set([...b.keys(), ...o.keys()])) {
    if (b.get(k) === o.get(k)) continue;
    if (t.get(k) === o.get(k)) continue;
    if (t.get(k) !== b.get(k)) return null;
    const at = out.findIndex((x) => key(x) === k);
    if (!o.has(k)) out.splice(at, 1);
    else if (at >= 0) out[at] = o.get(k);
    else { // back where it stood: after the piece that came before it
      const was = ours.slice(0, ours.findIndex((x) => key(x) === k)).reverse().map((x) => out.findIndex((y) => key(y) === key(x))).find((i) => i >= 0);
      out.splice(was === undefined ? 0 : was + 1, 0, o.get(k));
    }
  }
  return out;
}
function mergeAttr(name, base, ours, theirs) {
  if (theirs === null) return undefined;
  if (name === PART && base && ours && kindOf(base) === kindOf(theirs)) {
    const m = mergeKeyed(linesOf(base), linesOf(ours), linesOf(theirs), lineKey);
    return m ? `${kindOf(theirs)} { ${m.join('; ')} }` : undefined;
  }
  if (name === 'class') { const w = (s) => String(s ?? '').split(/\s+/).filter(Boolean); const m = mergeKeyed(w(base), w(ours), w(theirs), (x) => x); return m ? m.join(' ') || null : undefined; }
  if (name === 'style') { const w = (s) => splitTop(s ?? '', ';'); const m = mergeKeyed(w(base), w(ours), w(theirs), (x) => x.split(':')[0].trim().toLowerCase()); return m ? m.join('; ') || null : undefined; }
  return undefined;
}

const idsIn = (html) => [...String(html ?? '').matchAll(/data-marble-id="([^"]+)"/g)].map((m) => m[1]);
// Markup going back in, without the pieces of it that live elsewhere by now.
function without(html, gone) {
  if (!gone.length) return html;
  const doc = parseHTML(`<!doctype html><html><head></head><body>${html}</body></html>`);
  for (const id of gone) doc.body.querySelector(`[${ID}="${id}"]`)?.remove();
  return doc.body.childNodes.map(serialize).join('');
}

const inverseOf = (op, c) => {
  switch (c.kind) {
    case 'text': return [{ type: 'setText', id: c.id, text: c.before }];
    case 'attr': return [{ type: 'setAttr', id: c.id, name: c.name, value: c.before }];
    case 'inner': return [{ type: 'setInner', id: c.id, html: c.before }];
    case 'insert': return (c.added ?? []).map((id) => ({ type: 'remove', id }));
    case 'remove': return [{ type: 'insert', parentId: c.parent, beforeId: c.next || null, html: c.before }];
    case 'move': return [{ type: 'move', id: c.id, parentId: c.from, beforeId: c.next || null }];
    default: return [];
  }
};

export function planTakeBack(source, entries, vs, { settle = true } = {}) {
  const want = new Set(vs);
  const mine = entries.filter((e) => want.has(e.v));
  if (!mine.length || mine.length < want.size) return { refused: true, says: 'That change is too old: the host no longer keeps what it replaced.' };
  if (mine.some((e) => !e.ops || !e.record)) return { refused: true, says: 'That change rewrote the whole document. Go back to the version before it instead.' };
  const { back, stands } = standing(entries);
  if (mine.every((e) => back.has(e.v))) return { refused: true, says: 'That change has been taken back already.' };
  // What came after and still stands. A change taken back since, and the taking
  // back of it, come to nothing between them.
  const since = (v) => entries.filter((e) => e.v > v && !want.has(e.v) && (stands(e) || (e.back && !back.has(e.v) && !e.back.every((x) => x > v || want.has(x)))));

  const doc = openDocument(source);
  const steps = [], kept = [];
  const keep = (c, why, e) => kept.push({ id: c.id ?? c.parent ?? null, kind: c.kind, ...(c.name ? { name: c.name } : {}), why, ...(e ? { v: e.v, by: e.by } : {}) });
  const run = (op) => {
    const r = applyBatch(doc, [op], { client: null, by: 'person' });
    const c = r.record.changes[0];
    if (c) steps.push({ op: r.ops[0], undo: inverseOf(r.ops[0], c) });
  };
  const later = (v, pred) => since(v).findLast((e) => targetsOf(e).some(pred));

  for (const e of [...mine].reverse()) {
    for (const c of [...targetsOf(e)].reverse()) {
      const op = e.ops[c.op];
      const over = () => later(e.v, (x) => x.id === c.id && x.kind === c.kind && nameOf(x) === nameOf(c));
      if (c.kind === 'insert') {
        if (c.anon && !(c.added ?? []).length) { keep(c, 'unnamed'); continue; }
        for (const id of [...(c.added ?? [])].reverse()) {
          if (!doc.has(id)) continue;
          // Somebody else's work inside it is not this change's to take away.
          const inside = new Set([id, ...idsIn(doc.outerOf(id))]);
          const work = since(e.v).findLast((s) => s.by !== e.by && targetsOf(s).some((x) => (x.kind === 'insert' || x.kind === 'move' ? inside.has(x.parent) : x.kind !== 'remove' && inside.has(x.id))));
          if (work) { keep({ ...c, id }, 'worked in', work); continue; }
          run({ type: 'remove', id });
        }
        continue;
      }
      if (c.kind === 'remove') {
        if (doc.has(c.id)) continue;
        if (!c.parent || !doc.has(c.parent)) { keep(c, 'nowhere to go'); continue; }
        const next = c.next && doc.has(c.next) && placeOfElement(doc, c.next).parent === c.parent ? c.next : null;
        run({ type: 'insert', parentId: c.parent, beforeId: next, html: without(c.before, idsIn(c.before).filter((id) => doc.has(id))) });
        continue;
      }
      if (!doc.has(c.id)) continue; // gone since, and this change with it
      if (c.kind === 'move') {
        const now = placeOfElement(doc, c.id);
        const moved = over();
        if (moved || now.parent !== c.parent) { keep(c, 'moved since', moved); continue; }
        if (!c.from || !doc.has(c.from) || idsIn(doc.outerOf(c.id)).includes(c.from)) { keep(c, 'nowhere to go'); continue; }
        const next = c.next && doc.has(c.next) && placeOfElement(doc, c.next).parent === c.from ? c.next : null;
        run({ type: 'move', id: c.id, parentId: c.from, beforeId: next });
      } else if (c.kind === 'attr') {
        const now = attrOfElement(doc, c.id, c.name), after = op.value ?? null, before = c.before ?? null;
        if (now === before) continue;
        const to = now === after ? before : mergeAttr(nameOf(c), after, before, now);
        if (to === undefined) keep(c, 'changed since', over());
        else if (to !== now) run({ type: 'setAttr', id: c.id, name: c.name, value: to });
      } else if (c.kind === 'text') {
        const now = textOfElement(doc, c.id);
        if (now === c.before) continue;
        const m = idsIn(doc.outerOf(c.id)).length > 1 ? { clean: false } : now === op.text ? { clean: true, text: c.before } : mergeText(op.text, c.before, now);
        if (!m.clean) keep(c, 'changed since', over());
        else if (m.text !== now) run({ type: 'setText', id: c.id, text: m.text });
      } else if (c.kind === 'inner') {
        const node = doc.node(c.id), now = node.es < 0 ? '' : doc.read(node.te, node.es);
        if (now === c.before) continue;
        const raw = node.tag === 'script' || node.tag === 'style';
        const m = now === op.html ? { clean: true, text: c.before } : raw ? mergeText(op.html, c.before, now) : { clean: false };
        if (!m.clean) { keep(c, 'changed since', over() ?? later(e.v, (x) => idsIn(now).includes(x.id) || x.parent === c.id)); continue; }
        const own = new Set(idsIn(now));
        run({ type: 'setInner', id: c.id, html: raw ? m.text : without(m.text, idsIn(m.text).filter((id) => !own.has(id) && doc.has(id))) });
      }
    }
  }

  // Several steps on one thing (a field typed in for a while) are one op.
  const joined = [];
  for (const s of steps) {
    const p = joined.at(-1);
    const same = p && p.op.type === s.op.type && p.op.id === s.op.id && p.op.name === s.op.name && (s.op.type === 'setText' || s.op.type === 'setAttr' || (s.op.type === 'setInner' && !idsIn(s.op.html).length));
    if (same) p.op = s.op; else joined.push({ ...s });
  }
  const ops = joined.map((s) => s.op), undo = joined.flatMap((s) => s.undo.map((u) => [s, u])).reverse().map(([, u]) => u);
  const plan = { ops, undo, kept, source: doc.source, vs: [...want].sort((a, b) => a - b) };
  if (!settle || !ops.length || !source.includes(PART)) return plan;

  // A part that no longer says what its later values are would be broken. The
  // changes that lean on this one are named, so they can be taken back with it.
  const wrong = (s) => new Map(check(s).errors.map((x) => [`${x.code} ${x.id ?? ''} ${x.msg}`, x]));
  const had = wrong(source), now = wrong(plan.source);
  const fresh = [...now].filter(([k]) => !had.has(k)).map(([, x]) => x);
  if (!fresh.length) return plan;
  const touched = new Set(fresh.map((x) => x.id).filter(Boolean));
  const lean = entries.filter((e) => e.v > Math.min(...want) && !want.has(e.v) && stands(e) && targetsOf(e).some((c) => touched.has(c.id) || (c.added ?? []).some((id) => touched.has(id))));
  // The fewest of them that make it whole again, the newest first.
  const all = lean.length ? planTakeBack(source, entries, [...want, ...lean.map((e) => e.v)], { settle: false }) : null;
  const whole = (p) => p && !p.refused && ![...wrong(p.source).keys()].some((k) => !had.has(k));
  if (!whole(all)) return { refused: true, says: `Taking that back would leave something on the page broken: ${fresh[0].msg}.` };
  let needs = lean.map((e) => e.v);
  for (const v of [...needs]) { const less = needs.filter((x) => x !== v); if (less.length && whole(planTakeBack(source, entries, [...want, ...less], { settle: false }))) needs = less; }
  return { refused: true, needs, says: `${needs.length === 1 ? 'A later change leans' : `${needs.length} later changes lean`} on that one. Take ${needs.length === 1 ? 'it' : 'them'} back together.` };
}
