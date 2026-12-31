// What other people are doing, drawn where they do it.
//
//   Looking is never drawn. What nobody can see here is not announced.
//   A change is drawn on exactly what changed, in the form the change has: words
//   where they are written, the old value beside the new one, a line where
//   something was taken out, an outline where something was made again.
//   It is signed with a letter, unless it is your own other device.
//   It goes by itself, three at most are drawn at once, and nothing drawn moves
//   the page, takes a press, or sits on top of words.
//
// Everything is in one layer over the page, in a shadow root of its own, so the
// page's styles do not reach it and it does not reach the page. While there is
// nothing to show there is no layer and nothing runs.
import { diffWords, short } from './words.js';
import { labelOf } from './decl.js';

const ID = 'data-marble-id';
// Is the page dark? One that says so is taken at its word; one that only paints
// itself dark is seen to be.
export function schemeOf(doc, win) {
  const of = (el) => win.getComputedStyle(el), said = [doc.body, doc.documentElement].map((e) => of(e).colorScheme).find((c) => c && c !== 'normal');
  if (said) return /dark/.test(said) && (!/light/.test(said) || win.matchMedia?.('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  for (const e of [doc.body, doc.documentElement]) {
    const c = of(e).backgroundColor.match(/^(rgba?|color)\(\s*(?:srgb )?([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/);
    if (!c || c[5] === '0') continue;
    const [r, g, b] = c.slice(2, 5).map((n) => Number(n) / (c[1] === 'color' ? 1 : 255));
    return r * 0.21 + g * 0.72 + b * 0.07 < 0.4 ? 'dark' : 'light';
  }
  return 'light';
}
const TONE = { agent: ['#6d55d4', '#ab9bf2'], person: ['#3f6b94', '#9dc0dc'], self: ['#6b6b6b', '#a8a8a8'] };
export const tones = (scheme) => Object.entries(TONE).map(([n, c]) => `--marble-${n}: ${c[scheme === 'dark' ? 1 : 0]};`).join(' ');
export const toneOf = (rel) => `var(--marble-${rel === 'agent' ? 'agent' : rel === 'self' ? 'self' : 'person'})`;

const CSS = `
:host { all: initial; position: fixed; inset: 0; z-index: 2147482450; pointer-events: none; font: 13px/1.35 system-ui, sans-serif; color: CanvasText; }
* { box-sizing: border-box; }
.mk { position: absolute; inset: 0; transition: opacity .16s; }
.mk.out { opacity: 0; }
.mk[data-rel=agent] { --t: var(--marble-agent); } .mk[data-rel=person] { --t: var(--marble-person); } .mk[data-rel=self] { --t: var(--marble-self); }
.mk > i { position: absolute; }
.frame { border: 1.5px solid var(--t); border-radius: 5px; }
.frame.dash { border-style: dashed; opacity: .6; }
.frame.new { background: color-mix(in srgb, var(--t) 8%, transparent); }
.line { background: var(--t); border-radius: 2px; }
.caret { background: var(--t); width: 1.5px; }
.corner { width: 9px; height: 9px; border: 0 solid var(--t); }
.who { display: grid; place-items: center; min-width: 15px; height: 15px; padding: 0 3px; border-radius: 8px; background: var(--t); color: Canvas; font: 600 9.5px/1 system-ui, sans-serif; font-style: normal; }
.old { padding: 0 4px; border-radius: 4px; background: Canvas; color: CanvasText; border: 1px solid color-mix(in srgb, CanvasText 18%, transparent); font: 11px/13px system-ui, sans-serif; font-style: normal; white-space: nowrap; max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
.old s { opacity: .7; }
@media (prefers-reduced-motion: reduce) { .mk { transition: none; } }
`;
const LETTERS = (scheme) => Object.entries(TONE).map(([n, c]) => `::highlight(marble-${n}) { background-color: color-mix(in srgb, ${c[scheme === 'dark' ? 1 : 0]} ${n === 'self' ? 16 : scheme === 'dark' ? 34 : 24}%, transparent); }`).join('\n');
const STAY = { words: 2600, value: 2800, row: 2200, gap: 2000, moved: 1300, hand: 900, look: 2600, made: 3000, sum: 2600 };

export function layerFor(kit) {
  const { doc, win } = kit;
  let host = null;
  const parts = new Set(); // whoever has something in it: the last one out takes it down
  function root() {
    if (!host?.isConnected) {
      host = doc.createElement('div');
      host.setAttribute('data-marble-transient', '');
      host.setAttribute('data-marble-people', '');
      host.attachShadow({ mode: 'open' });
      const s = doc.createElement('style');
      s.textContent = CSS + (kit.css ?? '');
      host.shadowRoot.append(s);
      L.look();
      kit.quiet(() => doc.documentElement.append(host));
    }
    return host.shadowRoot;
  }
  const L = {
    get host() { return host; },
    look() { if (!host) return; const is = schemeOf(doc, win); if (host.dataset.look === is) return; host.dataset.look = is; host.style.cssText = `color-scheme: ${is}; ${tones(is)}`; },
    add(el) { root().append(el); parts.add(el); return el; },
    drop(el) { if (!el) return; el.remove(); parts.delete(el); if (!parts.size && host) { const h = host; host = null; kit.quiet(() => h.remove()); } },
    make(tag, cls = '', text = null) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== null) e.textContent = text; return e; },
    // Where something is in the window, or null when nobody can see it: folded
    // away, scrolled off, or cut off by what it is in.
    seen(el) {
      if (!el?.isConnected) return null;
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return null;
      let top = Math.max(0, r.top), bottom = Math.min(win.innerHeight, r.bottom), left = Math.max(0, r.left), right = Math.min(win.innerWidth, r.right);
      for (let n = el.parentElement; n && n !== doc.body && n !== doc.documentElement; n = n.parentElement) {
        const s = win.getComputedStyle(n);
        if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
        const q = n.getBoundingClientRect();
        top = Math.max(top, q.top); bottom = Math.min(bottom, q.bottom); left = Math.max(left, q.left); right = Math.min(right, q.right);
      }
      if (bottom - top < Math.min(8, r.height || 1) || right - left < Math.min(8, r.width || 1)) return null;
      return { x: r.left, y: r.top, w: r.width, h: r.height, top, bottom, left, right };
    },
    // Does something stand here that a mark should not cover: words, a control,
    // a picture.
    taken(x, y) {
      const el = doc.elementFromPoint(x, y);
      if (!el || el === doc.documentElement || el === doc.body) return false;
      if (/^(input|button|select|textarea|img|video|canvas|summary)$/.test(el.localName) || el.namespaceURI === 'http://www.w3.org/2000/svg') return true;
      for (const n of el.childNodes) {
        if (n.nodeType !== 3 || !n.data.trim()) continue;
        const r = doc.createRange(); r.selectNodeContents(n);
        for (const q of r.getClientRects()) if (x >= q.left - 1 && x <= q.right + 1 && y >= q.top && y <= q.bottom) return true;
      }
      return false;
    },
    free(x, y, w, h, others = []) {
      if (x < 2 || y < 2 || x + w > win.innerWidth - 2 || y + h > win.innerHeight - 2) return false;
      if (others.some((o) => x < o.x + o.w && x + w > o.x && y < o.y + o.h && y + h > o.y)) return false;
      const nx = Math.max(1, Math.ceil(w / 14)), ny = Math.max(1, Math.ceil(h / 9));
      for (let i = 0; i <= nx; i += 1) for (let j = 0; j <= ny; j += 1) if (L.taken(x + (w * i) / nx, y + (h * j) / ny)) return false;
      return true;
    },
    // The nearest place to `t` where something this big covers nothing: beside it,
    // under it, over it, and then along the lines around it. What is under each
    // point is asked once. A field somebody is writing in is not a free place.
    room(t, w, h, others = [], reach = 60) {
      const asked = new Map(), hand = doc.activeElement?.matches('[contenteditable], input, textarea') ? doc.activeElement.getBoundingClientRect() : null;
      const taken = (x, y) => { const i = Math.round(x / 7), j = Math.round(y / 5), k = i * 100000 + j; if (!asked.has(k)) asked.set(k, L.taken(i * 7, j * 5)); return asked.get(k); };
      const free = (x, y) => {
        if (x < 4 || y < 2 || x + w > win.innerWidth - 4 || y + h > win.innerHeight - 2) return false;
        if (others.some((o) => x < o.x + o.w + 2 && x + w + 2 > o.x && y < o.y + o.h + 2 && y + h + 2 > o.y)) return false;
        if (hand && x < hand.right && x + w > hand.left && y < hand.bottom && y + h > hand.top) return false;
        for (let i = 0, nx = Math.ceil(w / 7); i <= nx; i += 1) for (let j = 0, ny = Math.ceil(h / 5); j <= ny; j += 1) if (taken(x + (w * i) / nx, y + (h * j) / ny)) return false;
        return true;
      };
      const mid = t.y + Math.min(t.h, 60) / 2 - h / 2, spots = [[t.x + t.w + 6, mid, 0], [t.x - w - 6, mid, 6]];
      const from = Math.max(4, t.x - 40), to = Math.min(win.innerWidth - w - 4, t.x + Math.max(t.w, 60)), step = Math.max(12, (to - from) / 40);
      for (let d = 1; d <= reach; d += 3) for (const y of [t.y + t.h + d, t.y - h - d]) {
        for (let x = from; x <= to; x += step) spots.push([x, y, 2 + d * 2 + (y < t.y ? 2 : 0) + Math.min(Math.abs(x - t.x), Math.abs(x + w - t.x - t.w)) / 24]);
        spots.push([t.x + t.w - w, y, 2 + d * 2], [t.x, y, 2.5 + d * 2]);
      }
      if (t.h > h + 4 || t.w > w * 2) for (let x = from; x <= to; x += step) spots.push([x, mid, 3 + Math.min(Math.abs(x - t.x), Math.abs(x + w - t.x - t.w)) / 24]);
      for (const [x, y, far] of spots.sort((p, q) => p[2] - q[2])) if (free(x, y)) return { x, y, w, h, far };
      return null;
    },
  };
  return L;
}

// Words of one element as the page shows them, without what is only drawn.
export const wordsOf = (el) => { let s = ''; for (const n of textNodes(el)) s += n.data; return s; };
function* textNodes(el) {
  for (const n of el.childNodes) {
    if (n.nodeType === 3) yield n;
    else if (n.nodeType === 1 && !n.hasAttribute('data-marble-transient')) yield* textNodes(n);
  }
}
export function rangeIn(el, from, to) {
  const r = el.ownerDocument.createRange();
  let at = 0, open = false;
  for (const n of textNodes(el)) {
    const end = at + n.data.length;
    if (!open && from <= end) { r.setStart(n, Math.max(0, from - at)); open = true; }
    if (open && to <= end) { r.setEnd(n, Math.max(0, to - at)); return r; }
    at = end;
  }
  return null;
}

export function marker(kit, L) {
  const { doc, win } = kit;
  const marks = new Map();
  let words = [], running = false, style = null, before = null;
  const M = { level: 'all', folded: new Set(), onUnseen: null };

  const now = () => win.performance.now();
  const byId = (id) => kit.host()?.byId(id) ?? null;
  const relOf = (e) => (e.mine ? 'self' : e.by === 'person' || e.by === 'page' ? 'person' : 'agent');
  const nameOf = (e) => e.who || (/^agent:/.test(e.by ?? '') ? labelOf(e.by.slice(6)) : e.by === 'outside' ? 'Something outside this page' : e.by === 'agent' ? 'An agent' : 'Someone');
  const keyOf = (e) => `${relOf(e)} ${e.who || (relOf(e) === 'agent' ? e.by : e.client) || ''}`;
  M.nameOf = nameOf; M.relOf = relOf; M.keyOf = keyOf;
  M.letterOf = (name) => ([...String(name).trim()][0] ?? '?').toUpperCase();

  // ------------------------------------------------------------ what landed

  // Values as they are shown, by the element that shows them.
  const shownIn = (el) => {
    const out = [];
    for (const n of [el, ...el.querySelectorAll('[data-marble-drawn], input, select, textarea')].slice(0, 60)) {
      if (n.hasAttribute('data-marble-drawn')) out.push({ el: n.parentElement, v: n.textContent });
      else if (/^(input|select|textarea)$/.test(n.localName)) out.push({ el: n, v: n.type === 'checkbox' || n.type === 'radio' ? (n.checked ? 'on' : 'off') : n.localName === 'select' ? n.selectedOptions[0]?.textContent.trim() ?? '' : n.value });
    }
    return out;
  };
  // Just before it is on the page: what is about to be different.
  M.landing = (d) => {
    before = d.ops.map((op) => {
      const el = op.id ? byId(op.id) : null;
      if (!el || op.look) return null;
      if (op.type === 'setAttr' && /^(data-|value$|checked$)/.test(op.name) && !op.name.startsWith('data-marble-')) return { shown: shownIn(el), v: el.getAttribute(op.name) };
      if (op.type === 'setText') return { words: wordsOf(el) };
      if (op.type === 'setInner') return { words: wordsOf(el), named: Boolean(el.querySelector(`[${ID}]`)) };
      if (op.type === 'move') return { r: L.seen(el) };
      if (op.type === 'setAttr' && op.name === 'style') { const r = el.getBoundingClientRect(); return { r: { x: r.left, y: r.top, w: r.width, h: r.height } }; }
      if (op.type === 'remove') { let n = el.nextElementSibling; while (n && !n.hasAttribute(ID)) n = n.nextElementSibling; let p = el.previousElementSibling; while (p && !p.hasAttribute(ID)) p = p.previousElementSibling; return { r: L.seen(el), next: n, prev: p, up: el.parentElement }; }
      return null;
    });
  };
  M.landed = (d) => {
    const had = before; before = null;
    if (M.level === 'off') return;
    // Drawn once the page has worked out what follows from it.
    win.requestAnimationFrame(() => win.requestAnimationFrame(() => { for (const [i, op] of d.ops.entries()) if (!d.was || d.was[i] !== null || op.type === 'insert' || op.type === 'move') one(d, op, had?.[i] ?? null); run(); }));
  };
  function one(d, op, had) {
    if (op.look || op.type === 'assignId') return;
    const rel = relOf(d), by = keyOf(d), name = nameOf(d);
    const el = byId(op.type === 'insert' ? (op.html.match(/data-marble-id="([^"]+)"/)?.[1] ?? null) : op.id);
    if (op.type === 'setAttr' && op.name.startsWith('data-marble-') && op.name !== 'data-marble-part') return;
    if (/^(style|script|head|html|body|title|meta|link)$/.test((el ?? had?.up)?.localName ?? '') && op.type !== 'remove') { if (el?.localName === 'style') M.onUnseen?.(d); return; }
    const put = (id, form, target, more = {}) => {
      if (!target || !(form === 'gap' ? more.at : L.seen(target))) { M.onUnseen?.(d); return; }
      if (M.folded.has(by) || (M.level === 'near' && !near(target))) { M.onUnseen?.(d); return; }
      const m = marks.get(id) ?? { id, born: now(), nodes: new Map() };
      if (m.node && m.form !== form) { L.drop(m.node); m.nodes.clear(); m.node = null; }
      Object.assign(m, { form, rel, by, name, el: target, last: now(), back: Boolean(d.back), ...more });
      if (!m.node) { m.node = L.add(L.make('div', 'mk')); m.node.dataset.form = form; }
      m.node.dataset.rel = rel; m.node.classList.remove('out'); m.dying = 0;
      m.node.setAttribute('aria-hidden', 'true');
      marks.set(id, m);
    };
    if (op.type === 'setText' || (op.type === 'setInner' && !had?.named && !/data-marble-id/.test(op.html))) {
      if (!el || !had) return;
      const is = wordsOf(el), hs = diffWords(had.words, is);
      if (!hs.length) return;
      if (M.level !== 'off' && !M.folded.has(by) && L.seen(el)) for (const [, , a, b] of hs) if (b > a) {
        const l = words.at(-1);
        if (l && l.el === el && l.by === by && a <= l.b + 1 && b >= l.a && now() - l.t < 1500) { l.a = Math.min(l.a, a); l.b = Math.max(l.b, b); l.t = now(); } else words.push({ el, a, b, by, rel, t: now() });
      }
      put(`words ${by}`, 'words', el, { at: hs.at(-1)[3] });
    } else if (op.type === 'setInner') put(`made ${op.id}`, 'made', el);
    else if (op.type === 'insert') put(`row ${idOf(el)}`, 'row', el);
    else if (op.type === 'remove') { if (had?.r) put(`gap ${op.id}`, 'gap', had.up, { at: had }); else M.onUnseen?.(d); } else if (op.type === 'move') put(`moved ${op.id}`, 'moved', el, { from: had?.r ?? null });
    else if (op.type === 'setAttr' && op.name === 'style') {
      const r = el?.getBoundingClientRect(), was = had?.r, geo = r && was && (Math.abs(r.left - was.x) > 1 || Math.abs(r.top - was.y) > 1 || Math.abs(r.width - was.w) > 1 || Math.abs(r.height - was.h) > 1);
      put(`${geo ? 'hand' : 'look'} ${op.id}`, geo ? 'hand' : 'look', el);
    } else if (op.type === 'setAttr' && had?.shown) {
      const is = shownIn(el), diff = is.filter((s) => { const x = had.shown.find((y) => y.el === s.el); return x && x.v !== s.v; });
      const own = diff.filter((s) => { const f = s.el.getAttribute('data-marble-field') || s.el.getAttribute('data-marble-bind') || s.el.getAttribute('data-marble-show'); return f && `data-${f}` === op.name; });
      const at = (own.length ? own : diff)[0], id = `value ${op.id} ${op.name}`, m = marks.get(id);
      const n = Number(op.value) - Number(had.v);
      if (op.sum && Number.isFinite(n) && at) { const all = new Set([...(m?.form === 'sum' && !m.dying ? m.all : []), name]); put(id, 'sum', at.el, { all, n: (m?.form === 'sum' && !m.dying ? m.n : 0) + n }); return; }
      if (at) put(id, 'value', at.el, { was: m && !m.dying ? m.was : had.shown.find((y) => y.el === at.el).v, is: at.v }); else put(`look ${op.id}`, 'look', el);
    } else if (op.type === 'setAttr' && el) put(`look ${op.id}`, 'look', el);
  }
  const idOf = (el) => el?.getAttribute(ID) ?? null;
  // Close to where this person's hands are.
  function near(el) {
    const a = doc.activeElement;
    if (!a || a === doc.body) return false;
    if (a.contains(el) || el.contains(a)) return true;
    const p = a.closest('[data-marble-part], li, tr, section'), x = a.getBoundingClientRect(), y = el.getBoundingClientRect();
    return Boolean(p?.contains(el)) || (Math.abs(x.top - y.top) < 160 && Math.abs(x.left - y.left) < 400);
  }

  // An agent, or a person's page, that says it is in the middle of something
  // that has not landed yet: corners round what it is about.
  M.working = (who, ids) => {
    const id = `work ${keyOf(who)}`, el = ids.map(byId).find((e) => e && L.seen(e));
    if (!el || M.level !== 'all' || M.folded.has(keyOf(who)) || relOf(who) === 'self') { unmark(id); return; }
    const m = marks.get(id) ?? { id, born: now(), nodes: new Map(), node: L.add(L.make('div', 'mk')) };
    Object.assign(m, { form: 'work', rel: relOf(who), by: keyOf(who), name: nameOf(who), el, last: now(), stays: true });
    m.node.dataset.rel = m.rel; m.node.dataset.form = 'work'; marks.set(id, m); run();
  };
  M.stopped = (who) => unmark(`work ${keyOf(who)}`);
  M.fold = (key, on) => { if (on) { M.folded.add(key); for (const m of [...marks.values()]) if (m.by === key) unmark(m.id); words = words.filter((w) => w.by !== key); } else M.folded.delete(key); };
  M.clear = () => { for (const id of [...marks.keys()]) unmark(id, true); words = []; paint(); };

  function unmark(id, at_once = false) {
    const m = marks.get(id);
    if (!m) return;
    marks.delete(id);
    if (at_once) { L.drop(m.node); return; }
    m.node.classList.add('out');
    win.setTimeout(() => L.drop(m.node), 170);
  }

  // ---------------------------------------------------------------- drawing
  function run() {
    if (running || (!marks.size && !words.length)) return;
    running = true;
    const step = () => {
      frame();
      if (marks.size || words.length) win.requestAnimationFrame(step); else { running = false; paint(); }
    };
    win.requestAnimationFrame(step);
  }
  function paint() {
    const H = win.CSS?.highlights;
    if (!H) return;
    if (!words.length) { for (const n of ['person', 'agent', 'self']) H.delete(`marble-${n}`); if (style) { const s = style; style = null; kit.quiet(() => s.remove()); } return; }
    if (!style) { style = doc.createElement('style'); style.setAttribute('data-marble-transient', ''); style.textContent = LETTERS(schemeOf(doc, win)); kit.quiet(() => doc.head.append(style)); }
    const sets = { person: [], agent: [], self: [] };
    for (const w of words) { const r = w.el.isConnected && rangeIn(w.el, w.a, Math.min(w.b, wordsOf(w.el).length)); if (r) sets[w.rel].push(r); }
    for (const [n, rs] of Object.entries(sets)) if (rs.length) H.set(`marble-${n}`, new win.Highlight(...rs)); else H.delete(`marble-${n}`);
  }
  const place = (m, name, x, y, w = null, h = null) => {
    let n = m.nodes.get(name);
    if (!n) { n = L.make('i', name.split(' ')[0]); if (name.includes(' ')) n.classList.add(...name.split(' ').slice(1)); m.nodes.set(name, n); m.node.append(n); }
    n.hidden = false; n.style.display = '';
    n.style.transform = `translate(${x}px, ${y}px)`; n.style.left = '0'; n.style.top = '0';
    if (w !== null) n.style.width = `${w}px`; if (h !== null) n.style.height = `${h}px`;
    return n;
  };
  const without = (m, name) => { const n = m.nodes.get(name); if (n) n.style.display = 'none'; };

  let tick = 0, letters = [];
  function frame() {
    const t = now();
    tick += 1;
    words = words.filter((w) => t - w.t < STAY.words && w.el.isConnected);
    paint();
    letters = [];
    const live = [], under = Boolean(kit.preview?.shown); // the page is behind what it would be
    for (const m of [...marks.values()]) {
      if (!m.stays && t - m.last > STAY[m.form]) { unmark(m.id); continue; }
      m.r = m.form === 'gap' ? gapAt(m) : L.seen(m.el);
      if (!m.r) { unmark(m.id); continue; }
      live.push(m);
    }
    // Three at most, one person's work in one thing counting once: the nearest
    // to these hands, then the newest.
    const groups = new Map();
    for (const m of live) { const g = `${m.by} ${idOf(m.el.closest('[data-marble-part], li, tr')) ?? m.id}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(m); }
    const order = [...groups.values()].sort((a, b) => Number(near(b[0].el)) - Number(near(a[0].el)) || Math.max(...b.map((m) => m.born)) - Math.max(...a.map((m) => m.born)));
    order.forEach((ms, i) => { for (const m of ms) { m.node.dataset.group = i; m.node.style.visibility = i < 3 && !under ? '' : 'hidden'; if (i < 3 && !under) draw(m); } });
  }
  function gapAt(m) {
    const { next, prev, up } = m.at, n = next?.isConnected ? next.getBoundingClientRect() : null, p = prev?.isConnected ? prev.getBoundingClientRect() : null, u = up?.isConnected ? up.getBoundingClientRect() : null;
    if (!u) return null;
    const side = n && p && Math.abs(n.top - p.top) < 4 && n.left > p.right - 1; // things in a row
    if (side) return { x: (p.right + n.left) / 2 - 1, y: n.top, w: 2, h: n.height, side };
    const y = n && p ? (p.bottom + n.top) / 2 : n ? n.top - 1 : p ? p.bottom + 1 : u.top;
    const r = { x: (n ?? p ?? u).left, y: y - 1, w: (n ?? p ?? u).width, h: 2 };
    return r.y < 0 || r.y > win.innerHeight ? null : r;
  }
  function draw(m) {
    const r = m.r;
    const frame_ = (cls, pad = 3) => place(m, `frame ${cls}`.trim(), r.x - pad, r.y - pad, r.w + pad * 2, r.h + pad * 2);
    if (m.form === 'words') {
      const q = rangeIn(m.el, m.at, m.at)?.getClientRects(), c = q?.[q.length - 1] ?? rangeIn(m.el, Math.max(0, m.at - 1), m.at)?.getBoundingClientRect();
      if (c?.height && now() - m.last < 1400) place(m, 'caret', c.right, c.top, 1.5, c.height); else without(m, 'caret');
      letter(m, r, c?.height ? { x: r.x, y: c.top, w: r.w, h: c.height } : r);
      return;
    }
    if (m.form === 'gap') { place(m, 'line', r.x, r.y, r.w, r.h); letter(m, r, r); return; }
    if (m.form === 'row') frame_('new', 1);
    else if (m.form === 'moved') { frame_(''); if (m.from && now() - m.born < 700) place(m, 'frame dash', m.from.x, m.from.y, m.from.w, m.from.h); else without(m, 'frame dash'); } else if (m.form === 'value' || m.form === 'sum') {
      const text = m.form === 'sum' ? `${m.n >= 0 ? '+' : '−'}${Math.abs(m.n)}${m.all.size > 1 ? ` from ${m.all.size}` : ''}` : /^(on|off)$/.test(m.was) ? null : short(m.was || 'empty', 28);
      if (text !== null) {
        if (m.text !== text) { m.text = text; const n = place(m, 'old', -999, -999); n.replaceChildren(m.form === 'sum' ? doc.createTextNode(text) : Object.assign(doc.createElement('s'), { textContent: text })); m.w = n.offsetWidth; m.h = n.offsetHeight; m.spot = null; }
        if (!m.spot || tick % 10 === 0 || Math.abs(m.spotAt.x - r.x) + Math.abs(m.spotAt.y - r.y) > 1) { m.spot = L.room(r, m.w, m.h, letters, 40); m.spotAt = { x: r.x, y: r.y }; }
        if (m.spot) { place(m, 'old', m.spot.x, m.spot.y); letters.push(m.spot); } else without(m, 'old');
      }
      if (text === null || !m.spot) frame_('', 2); else without(m, 'frame');
    } else if (m.form === 'work') {
      const c = 9, x = r.x - 5, y = r.y - 5, w = r.w + 10, h = r.h + 10;
      for (const [n, a, b, s] of [['corner c1', x, y, '1.5px 0 0 1.5px'], ['corner c2', x + w - c, y, '1.5px 1.5px 0 0'], ['corner c3', x, y + h - c, '0 0 1.5px 1.5px'], ['corner c4', x + w - c, y + h - c, '0 1.5px 1.5px 0']]) place(m, n, a, b).style.borderWidth = s;
    } else frame_('');
    letter(m, r, r);
  }
  // Whose it is: a letter in the margin beside the line, or by a corner, where it
  // covers nothing. Two on one line are one letter and a count.
  function letter(m, r, line) {
    if (m.rel === 'self') { without(m, 'who'); return; }
    const text = m.back ? `${M.letterOf(m.name)} ↶` : M.letterOf(m.name), w = 9 + [...text].length * 6, h = 15, mid = line.y + Math.min(line.h, 26) / 2 - h / 2;
    const same = letters.find((q) => q.who && q.who !== m.by && Math.abs(q.y - mid) < 14);
    if (same) { same.more.add(m.by); same.node.textContent = `${same.text}+${same.more.size}`; without(m, 'who'); return; }
    if (letters.some((q) => q.who === m.by && Math.abs(q.y - mid) < 14)) { without(m, 'who'); return; }
    const key = `${Math.round(r.x)} ${Math.round(r.y)} ${Math.round(r.w)} ${Math.round(line.y)}`;
    if (m.lkey !== key || tick % 12 === 0) {
      m.lkey = key;
      m.lat = [...(m.spot ? [[m.spot.x - w - 3, m.spot.y], [m.spot.x + m.spot.w + 3, m.spot.y]] : []), [r.x - w - 5, mid], [r.x + r.w + 5, mid], [r.x + r.w - w / 2, r.y - h - 3], [r.x, r.y - h - 3], [r.x + r.w - w, r.y + r.h + 3], [2, mid], [win.innerWidth - w - 2, mid]].find(([x, y]) => L.free(x, y, w, h, letters)) ?? null;
    }
    if (!m.lat) { without(m, 'who'); return; }
    const n = place(m, 'who', m.lat[0], m.lat[1]);
    if (n.textContent !== text) n.textContent = text;
    letters.push({ x: m.lat[0], y: m.lat[1], w, h, who: m.by, node: n, text, more: new Set() });
  }
  M.shown = () => [...marks.values()].filter((m) => m.node.style.visibility !== 'hidden').map(({ id, form, rel, name, was, is, back }) => ({ id, form, rel, name, ...(was !== undefined ? { was, is } : {}), ...(back ? { back } : {}) }));
  M.near = near;
  return M;
}
