// Copying and pasting parts in a page, for anything that talks to a Marble
// host: the records runtime, or a host's own tools on a page that does not run
// the runtime (Marble Drive's Copy and Paste). Nothing here wires a gesture;
// the caller decides when a copy or a paste happens.
//
//   const T = partsTools(window);
//   const { html } = T.copy(el);            // any element, with its look
//   await T.paste(html, { parent, before }); // checked, one undo step
//
// A paste into a file that holds records but carries no runtime adds the
// runtime to the file as <script data-marble-runtime="records@2"> in the same
// step, and starts it, so the file still carries everything it runs.

import { readModel } from './core.js';
import { copyOut, pasteIn, checkPart, PAGE_ONLY_ATTRS } from './parts.js';
import { lookOf } from './look.js';

const HOLDS_NOTHING = /^(?:img|input|select|textarea|hr|video|audio|canvas|progress|meter)$/;
const BARE = /(data-marble-[a-z][a-z-]*)=""/g;
export const RUNTIME_MARK = 'records@2';
// The version of the runtime a script holds: "1", "2", or null when it is not one.
export const runtimeIn = (text) => String(text || '').slice(0, 200).match(/^\s*\/\/ Marble records runtime (\d+)/)?.[1] ?? null;
export const RUNTIME_SCRIPT = 'script[data-marble-runtime], script[data-marble-records-runtime]';
// An answer with parts in it, as one piece of the page. Words are paragraphs,
// headings, lists, **strong**, *said with weight* and `code`; a block that
// starts with an element holding data-marble-part, on its own or fenced as
// ```marble, is that part. Nothing else in the answer is read as markup.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^\w*])\*([^*\s][^*]*)\*(?!\w)/g, '$1<em>$2</em>').replace(/\[([^\]]+)\]\((https?:\/\/[^\s)"]+)\)/g, '<a href="$2">$1</a>');
function proseHTML(text) {
  const out = [];
  for (const b of String(text).split(/\n\s*\n/)) {
    const lines = b.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
    if (!lines.length) continue;
    const h = lines[0].match(/^#{1,4}\s+(.*)$/);
    if (h) { out.push(`<h3>${inline(h[1])}</h3>`); lines.shift(); if (!lines.length) continue; }
    const mark = lines.every((l) => /^\s*[-*]\s+/.test(l)) ? 'ul' : lines.every((l) => /^\s*\d+[.)]\s+/.test(l)) ? 'ol' : null;
    if (mark) out.push(`<${mark}>${lines.map((l) => `<li>${inline(l.replace(/^\s*([-*]|\d+[.)])\s+/, ''))}</li>`).join('')}</${mark}>`);
    else out.push(`<p>${inline(lines.join(' '))}</p>`);
  }
  return out.join('\n');
}
const VOID_TAG = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
// Where the element that opens at `at` closes.
function elementEnd(src, at) {
  const re = /<!--[\s\S]*?-->|<(script|style|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/?([a-z][\w-]*)(?:"[^"]*"|'[^']*'|[^"'>])*>/gi;
  re.lastIndex = at;
  let depth = 0, m;
  while ((m = re.exec(src))) {
    if (!m[2] || VOID_TAG.test(m[2]) || /\/>$/.test(m[0])) { if (!depth && m[1]) return re.lastIndex; continue; }
    depth += m[0][1] === '/' ? -1 : 1;
    if (depth <= 0) return re.lastIndex;
  }
  return -1;
}
export function splitReply(text) {
  const src = String(text).replace(/^```(?:marble|html)\s*\n([\s\S]*?)\n```\s*$/gm, (all, body) => (isPartMarkup(body) ? `\n\n${body}\n\n` : all));
  const blocks = [];
  const words = (s) => { if (s.trim()) blocks.push({ words: s.trim() }); };
  const open = /^[ \t]*<[a-z][\w-]*\b(?:"[^"]*"|'[^']*'|[^"'>])*\sdata-marble-part=/gim;
  let from = 0, m;
  while ((m = open.exec(src))) {
    const start = m.index + m[0].indexOf('<');
    const end = elementEnd(src, start);
    if (end < 0) { blocks.push({ words: src.slice(from).trim(), broken: true }); return blocks; }
    words(src.slice(from, start));
    blocks.push({ part: src.slice(start, end) });
    from = end;
    open.lastIndex = end;
  }
  words(src.slice(from));
  return blocks;
}
export function replyHTML(text, { from = 'agent', at = null } = {}) {
  const blocks = splitReply(text);
  const now = at || (() => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; })();
  return `<article data-marble-part="reply { from: string; at: datetime }" data-from="${esc(from).replace(/"/g, '&quot;')}" data-at="${now}">\n${blocks.map((b) => b.part || proseHTML(b.words)).join('\n')}\n</article>`;
}
export const isPartMarkup = (s) => /^\s*<[a-z][\w-]*\b[^>]*\sdata-marble-part[\s=>]/i.test(s || '');

// A copy made on a page of this drive is remembered by a hash of its markup,
// so pasting it back here can skip the check (the owner's own copy) unless the
// owner has turned the check on for those too.
const OWN = 'marble:own-copies';
const POLICY = 'marble:paste-own';
function hash(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36) + str.length.toString(36);
}

// opts.host: () => the host ({ id, address|ensureIds, newId, apply, op, record });
// window.marble when left out.
export function partsTools(win = window, opts = {}) {
  const doc = win.document;
  const host = opts.host || (() => win.marble || null);
  const store = () => { try { return win.localStorage; } catch { return null; } };
  const me = () => doc.body?.getAttribute('data-marble-me') || host()?.who || null;

  function rememberCopy(html) {
    const ls = store(); if (!ls) return;
    let list = []; try { list = JSON.parse(ls.getItem(OWN) || '[]'); } catch { /* */ }
    const week = Date.now() - 7 * 864e5;
    list = list.filter((x) => x.at > week).slice(-299);
    list.push({ h: hash(String(html).trim()), at: Date.now() });
    try { ls.setItem(OWN, JSON.stringify(list)); } catch { /* full: forget */ }
  }
  function isOwnCopy(html) {
    const ls = store(); if (!ls) return false;
    try { const h = hash(String(html).trim()); return JSON.parse(ls.getItem(OWN) || '[]').some((x) => x.h === h); } catch { return false; }
  }
  // 'trust' (the default): the owner's own copies go in as they are.
  // 'check': they are checked like anyone else's. A host may decide it for
  // the owner (window.marble.settings.paste.own); otherwise this browser does.
  function ownPolicy(set) {
    if (set === 'trust' || set === 'check') { try { store()?.setItem(POLICY, set); } catch { /* */ } }
    return host()?.settings?.paste?.own || store()?.getItem(POLICY) || 'trust';
  }

  function copy(el, o = {}) {
    const m = readModel(doc, { me: me() });
    const out = copyOut(m, el, { from: o.from ?? (host()?.app || doc.title || null), pageOnly: [...PAGE_ONLY_ATTRS, ...(o.pageOnly || [])], history: o.history, name: o.name, link: o.link, doc });
    whereFilesAre(out.root);
    if (o.look !== false) {
      // A picture or a field holds no style of its own, so something holds it.
      if (HOLDS_NOTHING.test(out.root.localName)) {
        const box = doc.createElement('span');
        const was = out.root, flows = win.getComputedStyle(out.sources.get(was) || was).display === 'inline';
        box.setAttribute('data-marble-part', was.getAttribute('data-marble-part') || was.localName);
        was.removeAttribute('data-marble-part');
        box.style.cssText = flows ? 'display: inline-block; max-width: 100%' : 'display: block';
        was.replaceWith(box);
        box.appendChild(was);
        out.root = box;
      }
      // Several things together each keep their own look, from where each one was.
      for (const piece of out.together || [out.root]) {
        const { css, notes } = lookOf(out.sources, piece, doc);
        out.look = notes;
        if (!css) continue;
        const st = doc.createElement('style');
        st.setAttribute('data-marble-look', '');
        st.textContent = css.replace(/url\((['"]?)([^'")]+)\1\)/g, (m, q, u) => `url(${q}${fromRoot(u)}${q})`);
        piece.insertBefore(st, piece.firstChild);
      }
      if (out.together) sideBySide(out);
      // What was wrapped was a box where a row or a grid held it, and stays one.
      for (const piece of out.together || [out.root]) {
        const inner = !out.sources.has(piece) && [...piece.children].find((c) => out.sources.has(c)), was = inner && out.sources.get(inner);
        if (was?.parentElement && /flex|grid/.test(win.getComputedStyle(was.parentElement).display) && !/^(?:inline|contents|table)/.test(win.getComputedStyle(was).display) && !piece.style.display) piece.style.display = 'flex';
      }
      // Wherever it lands it has another width than it had.
      const fits = out.root.getAttribute('data-marble-fit') || '';
      if (o.fit !== false && !/\beach\b/.test(fits)) out.root.setAttribute('data-marble-fit', `each ${fits}`.trim());
      out.html = out.root.outerHTML.replace(BARE, '$1');
    }
    rememberCopy(out.html);
    return out;
  }

  // A file named from the page it was on (photos/a.jpg) is named from the drive
  // instead, so it opens from wherever the copy goes.
  const fromRoot = (u) => { if (!u || /^(?:[a-z][\w+.-]*:|\/|#)/i.test(u.trim())) return u; try { const x = new URL(u, doc.baseURI); return /^https?:$/.test(x.protocol) && x.origin === win.location.origin ? x.pathname + x.search + x.hash : x.href; } catch { return u; } };
  function whereFilesAre(root) {
    for (const n of [root, ...root.querySelectorAll('[src], [href], [poster]')]) for (const a of ['src', 'href', 'poster']) if (n.hasAttribute(a) && n.localName !== 'use') { const is = fromRoot(n.getAttribute(a)); if (is !== n.getAttribute(a)) n.setAttribute(a, is); }
    for (const n of root.querySelectorAll('[style*="url("]')) n.setAttribute('style', n.getAttribute('style').replace(/url\((['"]?)([^'")]+)\1\)/g, (m, q, u) => `url(${q}${fromRoot(u)}${q})`));
    for (const n of [root, ...root.querySelectorAll('[data-marble-part*=" from \'"]')]) if (n.hasAttribute('data-marble-part')) n.setAttribute('data-marble-part', n.getAttribute('data-marble-part').replace(/(, from ')([^']+)(')/g, (m, a, u, b) => `${a}${fromRoot(u)}${b}`));
  }
  // Things taken together sit side by side while there is room for them at the
  // widths they had, and one under another when there is not.
  function sideBySide(out) {
    out.root.style.cssText = 'display: flex; flex-flow: row wrap; gap: 14px 18px; align-items: flex-start';
    for (const n of out.together) {
      const src = out.sources.get(n) || out.sources.get([...n.querySelectorAll('*')].find((c) => out.sources.has(c)));
      if (!src) continue;
      const w = Math.ceil(src.getBoundingClientRect().width), cs = win.getComputedStyle(src);
      const small = /^(?:button|input|select|output|a|span)$/.test(src.localName) && w < 260 && src.type !== 'range';
      n.style.flex = small ? '0 1 auto' : `1 1 ${Math.min(w, 460)}px`;
      n.style.minWidth = '0';
      n.style.maxWidth = '100%';
      if (cs.display === 'none') n.style.removeProperty('flex');
    }
  }

  const carriesRuntime = () => !!doc.querySelector(RUNTIME_SCRIPT) || [...doc.scripts].some((s) => /^\s*\/\/ Marble records runtime/.test(String(s.textContent).slice(0, 120)));

  // A page that carries the first runtime cannot run a part that declares
  // itself. The second one reads both spellings, so it takes the first one's place.
  function oldRuntime() {
    const s = [...doc.querySelectorAll('script')].find((x) => runtimeIn(x.textContent));
    return s && +runtimeIn(s.textContent) < 2 && s.getAttribute('data-marble-id') ? s : null;
  }

  // The records runtime's source: given, or fetched from a URL (default
  // /runtime/marble-records.js). Null when it cannot be had.
  async function runtimeSource(r) {
    const want = r ?? opts.runtime ?? '/runtime/marble-records.js';
    const src = /^\s*\/\/ Marble records runtime/.test(want) ? want : await win.fetch(want).then((res) => (res.ok ? res.text() : null)).catch(() => null);
    return src && /^\s*\/\/ Marble records runtime/.test(src) ? src : null;
  }
  // A script that arrives by an op does not run; this starts the runtime now,
  // and the copy in the file starts it on every visit after.
  function startRuntime(src) {
    if (win.marbleRecords) return;
    const s = doc.createElement('script');
    s.setAttribute('data-marble-transient', '');
    s.textContent = src;
    doc.body.appendChild(s);
  }

  // paste(html, { parent, before, trust, runtime }) → the plan, once landed.
  // runtime: the records runtime's source, or a URL to fetch it from
  // (default /runtime/marble-records.js), or false to never add it.
  async function paste(html, at = {}) {
    const H = host();
    if (!H?.op) throw new Error('a paste needs a Marble page (window.marble)');
    const idOf = (e) => {
      let id = H.id(e);
      if (!id) { (H.address || H.ensureIds)?.call(H, [e]); id = H.id(e); }
      if (!id) throw new Error('an element could not be given an id');
      return id;
    };
    const m = readModel(doc, { me: me() });
    const parent = at.parent || doc.body;
    const trust = at.trust || (isOwnCopy(html) && ownPolicy() === 'trust' ? 'trust' : 'check');
    const p = pasteIn(m, html, { parent, before: at.before || null }, { newId: () => H.newId(), idOf, trust, origin: win.location?.host || null });
    if (p.refused) return p;
    p.trust = trust;
    let source = null;
    if (p.needsRuntime && at.runtime !== false && !carriesRuntime()) {
      source = await runtimeSource(at.runtime);
      if (source) {
        const id = H.newId();
        p.ops.push({ type: 'insert', parentId: idOf(doc.body), beforeId: null, html: `<script data-marble-runtime="${RUNTIME_MARK}" data-marble-id="${id}">${source}</script>` });
        p.undo.unshift({ type: 'remove', id });
        p.runtimeAdded = true;
      }
    }
    const old = p.needsRuntime && at.runtime !== false && p.ops.some((o) => /data-marble-part="[^"]*\{/.test(o.html || '')) ? oldRuntime() : null;
    if (old) {
      const next = await runtimeSource(at.runtime);
      if (next && +runtimeIn(next) >= 2) {
        const id = old.getAttribute('data-marble-id');
        p.ops.push({ type: 'setInner', id, html: next });
        p.undo.unshift({ type: 'setInner', id, html: old.textContent });
        p.reload = true; // the page still runs the first one until it opens again
      }
    }
    for (const op of p.ops) H.apply(op);
    for (const op of p.ops) H.op(op, { immediate: true });
    H.record?.({ redo: p.ops, undo: p.undo });
    if (source) startRuntime(source);
    win.marbleRecords?.refresh?.();
    return p;
  }

  // reply(text, { parent, before, from }): an agent's answer into the page. Its
  // parts are checked like a paste from anywhere else, and the whole answer is
  // one insert and one undo.
  function reply(text, at = {}) {
    return paste(replyHTML(text, { from: at.from || 'agent' }), { ...at, trust: at.trust || 'check' });
  }

  // prepare(html, { trust }) → { el, html, safety, kinds, needsRuntime, trust }:
  // the part checked and given ids, for an editor that puts blocks in itself
  // (a note's flow). Nothing is filed; call ensureRuntime() once it is in.
  function prepare(html, at = {}) {
    const H = host();
    let n = 0;
    const newId = () => H?.newId?.() || `p${Date.now().toString(36)}${(n++).toString(36)}`;
    const trust = at.trust || (isOwnCopy(html) && ownPolicy() === 'trust' ? 'trust' : 'check');
    const m = readModel(doc, { me: me() });
    const p = pasteIn(m, html, { parent: doc.body }, { newId, idOf: (e) => e.getAttribute('data-marble-id') || 'page', trust, origin: win.location?.host || null });
    if (p.refused) return p;
    const t = doc.createElement('template');
    t.innerHTML = p.ops[0].html;
    return { el: t.content.firstElementChild, html: p.ops[0].html, safety: p.safety, kinds: p.kinds, needsRuntime: p.needsRuntime, part: p.part, trust, refused: false };
  }
  // The records runtime into the file, and started, when the file holds
  // records and carries none: its own undo step. True when it was added, and
  // 'reload' when it took the place of the first one, which this page still
  // runs and which cannot run a part that declares itself.
  async function ensureRuntime(at = {}) {
    if (at.runtime === false) return false;
    const old = doc.querySelector('[data-marble-part*="{"]') ? oldRuntime() : null;
    if (old && host()?.op) {
      const next = await runtimeSource(at.runtime);
      if (!next || +runtimeIn(next) < 2) return false;
      const id = old.getAttribute('data-marble-id');
      const op = { type: 'setInner', id, html: next };
      const undo = { type: 'setInner', id, html: old.textContent };
      host().apply(op);
      host().op(op, { immediate: true });
      host().record?.({ redo: [op], undo: [undo] });
      return 'reload';
    }
    if (carriesRuntime()) return false;
    const H = host();
    if (!H?.op) return false;
    const holds = doc.querySelector('[data-marble-part], [data-marble-records], [data-marble-kind]');
    if (!holds) return false;
    const source = await runtimeSource(at.runtime);
    if (!source) return false;
    const id = H.newId();
    const bodyId = H.id(doc.body) || ((H.address || H.ensureIds)?.call(H, [doc.body]), H.id(doc.body));
    const op = { type: 'insert', parentId: bodyId, beforeId: null, html: `<script data-marble-runtime="${RUNTIME_MARK}" data-marble-id="${id}">${source}</script>` };
    H.apply(op);
    H.op(op, { immediate: true });
    H.record?.({ redo: [op], undo: [{ type: 'remove', id }] });
    startRuntime(source);
    return true;
  }

  function inspect(html) {
    const t = doc.createElement('template');
    t.innerHTML = String(html).trim();
    const r = t.content.firstElementChild;
    return r ? checkPart(r, { policy: 'report', origin: win.location?.host || null }) : null;
  }

  return { copy, paste, reply, prepare, ensureRuntime, inspect, isOwnCopy, rememberCopy, ownPolicy, carriesRuntime, isPartMarkup };
}
