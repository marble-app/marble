// Marble records from Node: the same core over a file's source, for an agent,
// a command line, a test or a host. `change` plans a gesture against the file
// and applies the ops with Marble's own patcher, so what lands is exactly what
// a page would have filed.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHTML } from './dom-lite.js';
import { readModel, plan, validate, table, findRecord } from './core.js';
import { copyOut, pasteIn } from './parts.js';
import { keepInStep, linksIn, relink, findAt } from './link.js';
import { parseLink, formatLink, linkOn, linksOf, saidOn } from './decl.js';
import { planDeclare } from './shape.js';
import { formatDecl, parseDecl } from './decl.js';
import { fillAll } from './fill.js';
import { replyHTML, runtimeIn, RUNTIME_MARK, splitReply } from './tools.js';
import { applyOps } from '../../server/patcher.js';

export { parseHTML, parseDecl, formatDecl, replyHTML, splitReply };
export * from './core.js';
export * from './parts.js';
export { parseLink, formatLink, linkOn, linksOf, relink };
export { agreedOn, answersOn, askedAt, withAgreed, withAnswers } from './decl.js';
export { mergeWords, readBoth } from './link.js';
export { planDeclare, linesOf, lineName } from './shape.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));

export const modelOf = (source, opts) => readModel(parseHTML(source), opts);

export function check(source, opts) {
  const out = validate(modelOf(whole(source), opts));
  // The browser takes loose words out of a table row before anybody can read them.
  for (const m of source.matchAll(/<(tr|tbody|thead|table)\b((?:[^"'>]|"[^"]*"|'[^']*')*\bdata-marble-(?:part|field)=(?:[^"'>]|"[^"]*"|'[^']*')*)>\s*([^<\s][^<]*)/gi)) out.errors.push({ code: 'loose-words', msg: `the words "${m[3].trim().slice(0, 40)}" stand loose in a <${m[1].toLowerCase()}>, where a page cannot hold them; write them as a value of the row (data-name="${m[3].trim().slice(0, 40)}")`, id: m[2].match(/data-marble-id="([^"]+)"/)?.[1] ?? null });
  return out;
}
// With the items that only say their values written out.
const whole = (source) => (/<template\b/i.test(source) ? filled(source) : source);

export function records(source, opts) {
  return table(modelOf(whole(source), opts));
}

// A gesture against a file. `record` may be { collection, key } or { collection, id }.
// Returns the ops (to POST to a host, or hand to apply_ops), their inverse, and
// the source they make.
export function change(source, gesture, ctx = {}) {
  source = whole(source);
  const model = modelOf(source, { me: ctx.me });
  const g = { ...gesture };
  if (g.record?.collection && !g.record.el && !g.record.within) {
    const r = findRecord(model, g.record.collection, g.record.key || g.record.id);
    if (!r) throw new Error(`"${g.record.collection}" has no record "${g.record.key || g.record.id}"`);
    g.record = r;
  }
  if (g.before?.collection && !g.before.el) g.before = findRecord(model, g.before.collection, g.before.key || g.before.id);
  const p = g.do === 'declare' ? planDeclare(model, g, ctx) : plan(model, g, ctx);
  if (p.refused || !p.ops.length) return { ...p, source };
  return { ...p, source: applyOps(source, p.ops) };
}

// Copy any element of a file out as a part that stands on its own. Returns
// its markup and what came with it ({ html, carried, settled, kinds, … }).
export function copy(source, id, opts = {}) {
  const model = modelOf(source);
  const el = model.root.querySelector(`[data-marble-id="${id}"]`);
  if (!el) throw new Error(`there is no element "${id}"`);
  const { root, sources, ...out } = copyOut(model, el, opts);
  return out;
}

// Does the file carry the records runtime already?
export function carriesRuntime(source) {
  const model = typeof source === 'string' ? parseHTML(source) : source;
  return model.querySelectorAll('script').some((s) => s.hasAttribute('data-marble-runtime') || s.hasAttribute('data-marble-records-runtime') || /^\s*\/\/ Marble records runtime/.test(s.textContent.slice(0, 120)));
}

// An item that holds only its values takes its inside from its template (fill.js):
// each of them written out where it stands, and nothing else in the file touched.
export function filled(source) {
  const edits = [], doc = parseHTML(source);
  fillAll(doc, { each: {
    before: (el) => el.loc && { at: el.loc.startOffset, to: el.loc.endOffset },
    after: (el, did, was) => { if (was) edits.push([was.at, was.to, el.outerHTML]); },
  } });
  return edits.sort((a, b) => b[0] - a[0]).reduce((s, [at, to, html]) => s.slice(0, at) + html + s.slice(to), source);
}

// Somebody writing a page may say what a kind is once and only name it after
// that. The finished file says it on every element it is true of, so that each of
// them can be read, copied and changed without the others.
export function inFull(text) {
  const source = /<template\b/i.test(text) ? filled(text) : text;
  const said = new Map(), twice = new Set(), ATTR = /(\sdata-marble-part=)(["'])([\s\S]*?)\2/g, tags = /<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>|<[a-z][^\s>]*(?:\s(?:[^"'>]|"[^"]*"|'[^']*')*)?>/gi;
  const each = (fn) => source.replace(tags, (t, raw) => (raw || t.startsWith('<!--') ? t : t.replace(ATTR, fn)));
  each((m, a, q, v) => { const i = v.indexOf('{'), kind = v.slice(0, i).trim(), one = v.trim().replace(/\s+/g, ' '); if (i > 0) { if (said.has(kind) && said.get(kind).one !== one) twice.add(kind); else said.set(kind, { one, q }); } return m; });
  return each((m, a, q, v) => { const d = said.get(v.trim()); return d && !twice.has(v.trim()) ? `${a}${d.q}${d.one}${d.q}` : m; });
}

// The file with the runtime its parts need: added at the end of the body, or put
// in the place of an older one. For a page somebody has just written.
export function withRuntime(text) {
  const source = inFull(text);
  const rt = fs.readFileSync(path.join(DIR, 'marble-records.js'), 'utf8');
  let had = false;
  const next = source.replace(/(<script\b[^>]*>)(\s*\/\/ Marble records runtime \d[\s\S]*?)(<\/script>)/i, (_, open, body, close) => { had = true; return body.trim() === rt.trim() ? `${open}${body}${close}` : `${open}${rt}${close}`; });
  if (had) return next;
  const tag = `<script data-marble-runtime="${RUNTIME_MARK}">${rt}</script>\n`;
  const end = source.search(/<\/body\s*>(?![\s\S]*<\/body\s*>)/i);
  return end < 0 ? `${source}\n${tag}` : source.slice(0, end) + tag + source.slice(end);
}

// Paste a part into a file: one insert with fresh ids, checked first unless
// ctx.trust is 'trust' (see checkPart). A file that holds
// records but carries no runtime is given one in the same step, so the file
// still carries everything it runs.
export function paste(source, html, at = {}, ctx = {}) {
  const model = modelOf(source);
  const p = pasteIn(model, html, at, ctx);
  if (p.refused) return { ...p, source };
  if (p.needsRuntime && ctx.runtime !== false && !carriesRuntime(model.doc)) {
    const body = model.doc.body;
    const bodyId = body?.getAttribute('data-marble-id');
    if (!bodyId) throw new Error('the file\'s <body> has no data-marble-id, so the runtime cannot be added to it');
    const rt = typeof ctx.runtime === 'string' ? ctx.runtime : fs.readFileSync(path.join(DIR, 'marble-records.js'), 'utf8');
    const id = `rt${Date.now().toString(36)}`;
    p.ops.push({ type: 'insert', parentId: bodyId, beforeId: null, html: `<script data-marble-runtime="${RUNTIME_MARK}" data-marble-id="${id}">${rt}</script>` });
    p.undo.unshift({ type: 'remove', id });
    p.runtimeAdded = true;
  }
  // The first runtime cannot run a part that declares itself; the second reads
  // both spellings, so it takes the first one's place in the same step.
  if (ctx.runtime !== false && /data-marble-part="[^"]*\{/.test(html)) {
    const old = model.doc.querySelectorAll('script').find((s) => runtimeIn(s.textContent) === '1' && s.getAttribute('data-marble-id'));
    if (old) {
      const id = old.getAttribute('data-marble-id');
      p.ops.push({ type: 'setInner', id, html: fs.readFileSync(path.join(DIR, 'marble-records.js'), 'utf8') });
      p.undo.unshift({ type: 'setInner', id, html: old.textContent });
      p.runtimeUpdated = true;
    }
  }
  return { ...p, source: applyOps(source, p.ops) };
}

// Give every part of a kind one declaration: the items of its lists, the
// template a new one comes from, and any that stand alone. Returns the ops for
// a host and the source they make.
export function declare(source, text) {
  const next = parseDecl(text);
  if (next.issues.length || !next.declared) return { refused: true, says: next.issues[0] || `"${text}" is not a declaration (task { title: words; … })` };
  const want = next.source;
  const doc = parseHTML(source);
  const ops = [];
  let changed = 0;
  const kind = (el) => (el.getAttribute('data-marble-part') || '').split('{')[0].trim();
  const fix = (root) => {
    let n = 0;
    for (const el of root.querySelectorAll('[data-marble-part]')) if (kind(el) === next.kind && el.getAttribute('data-marble-part') !== (saidOn(el, next) || want)) { el.setAttribute('data-marble-part', saidOn(el, next) || want); n += 1; }
    for (const t of root.querySelectorAll('template')) if (t.content) n += fix(t.content);
    return n;
  };
  for (const el of doc.documentElement.querySelectorAll('[data-marble-part]')) {
    const text = saidOn(el, next) || want;
    if (kind(el) !== next.kind || el.getAttribute('data-marble-part') === text) continue;
    const id = el.getAttribute('data-marble-id');
    if (!id) throw new Error(`a ${next.kind} has no data-marble-id to address`);
    ops.push({ type: 'setAttr', id, name: 'data-marble-part', value: text });
    changed += 1;
  }
  for (const t of doc.documentElement.querySelectorAll('template')) {
    if (!t.content) continue;
    const n = fix(t.content);
    if (!n) continue;
    const id = t.getAttribute('data-marble-id');
    if (!id) throw new Error(`the template of ${next.kind} has no data-marble-id to address`);
    ops.push({ type: 'setInner', id, html: t.innerHTML });
    changed += n;
  }
  if (!changed) return { kind: next.kind, changed, ops, source };
  return { kind: next.kind, changed, ops, source: applyOps(source, ops) };
}

// One end of a link, over a file's source.
function fileSide(source, { me = null } = {}) {
  let model = null, n = 0;
  const side = {
    source, who: me, ops: [],
    model: () => (model ||= modelOf(side.source, { me })),
    fresh: (el) => findAt(side.model().root, el.getAttribute('data-marble-id')),
    land(ops) { side.source = applyOps(side.source, ops); side.ops.push(...ops); model = null; },
    do(g) {
      const m = side.model();
      const at = (x) => (x?.nodeType ? { id: x.getAttribute('data-marble-id') } : x);
      const el = (x) => (x?.nodeType ? side.fresh(x) || x : x);
      try {
        const p = plan(m, { ...g, record: at(g.record), before: at(g.before), container: el(g.container) }, { me, newId: () => `k${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}` });
        if (!p.refused && p.ops.length) side.land(p.ops);
        return p;
      } catch (e) { return { refused: true, says: e.message, ops: [] }; }
    },
    attr(el, name, value) { if ((el.hasAttribute(name) ? el.getAttribute(name) : null) !== value) side.land([{ type: 'setAttr', id: el.getAttribute('data-marble-id'), name, value }]); },
  };
  return side;
}
// inStep(source, { page, open }) → { source, pages: { name: source }, did }.
// A file brought into step with what its copies are linked to, for a host that
// keeps files in step with nobody looking. `open(name)` gives another page's
// source, or null when it cannot be read.
export function inStep(source, { page = null, open = () => null, me = null } = {}) {
  const here = fileSide(source, { me }), pages = new Map(), did = [];
  const byId = (side, id) => findAt(side.model().root, id);
  const ids = linksIn(here.model().root).map(({ el, line }) => ({ id: el.getAttribute('data-marble-id'), line }));
  for (const { id, line } of ids) {
    let there = here;
    if (line.page && line.page !== page) {
      if (!pages.has(line.page)) { const s = open(line.page); pages.set(line.page, s === null || s === undefined ? null : fileSide(s, { me })); }
      there = pages.get(line.page);
    }
    const el = byId(here, id);
    if (!there || !el) { did.push({ id, line, away: !there }); continue; }
    did.push({ id, line, ...keepInStep(here, there, el, line) });
  }
  return { source: here.source, ops: here.ops, pages: Object.fromEntries([...pages].filter(([, s]) => s).map(([k, s]) => [k, s.source])), did };
}
