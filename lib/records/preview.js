// The page as it would be.
//
// Every change to a page is ops, so what a choice comes to can be shown before
// it is made: a copy of the page, the same ops run on the copy, everything
// worked out again, and the copy laid exactly where the page is. The press then
// runs the same ops on the page itself. Nothing here is written anywhere, and
// the page underneath is not touched, so looking costs nothing.
//
// The copy lives in a shadow root: the page's own scripts and selectors do not
// see it, its scripts do not run, and it is there in the same frame, with no
// second document to load. The page's stylesheets are read into it, with :root
// written as html, since an html and a body of its own are what it holds.
//
// What a page's own script draws outside the parts language stays as it was in
// the copy. It is drawn again when the change is made.
import { calc, kindOf, NUMERIC, readModel, recordOf, KIND_DEF } from './core.js';
import { bindsIn, boundValue, drawWorked, markBroken, markCannot, markUnseen, offer, recordsIn, showIn } from './drawing.js';

const ID = 'data-marble-id', LAYER = 'data-marble-preview';
const SVG = 'http://www.w3.org/2000/svg';
const runs = (s) => { const t = (s.getAttribute('type') || '').trim().toLowerCase(); return !t || t === 'module' || /(java|ecma)script$/.test(t); };
const forCopy = (css) => String(css).replace(/:root\b/g, 'html');

const CSS = `
:host { all: initial; }
.view { position: fixed; inset: 0; overflow: hidden; pointer-events: none; }
.view > html { display: flow-root; position: relative; min-height: 100%; box-sizing: border-box; }
.view > html > head { display: none; }
.view *, .view *::before, .view *::after { animation-duration: 1ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; transition: none !important; caret-color: transparent !important; scroll-behavior: auto !important; }
`;

export function previewer(kit) {
  const { doc, win } = kit;
  let host = null, shown = null;
  const LIGHT = () => (kit.colours ? kit.colours() : '');

  function root() {
    if (!host?.isConnected) {
      host = doc.createElement('div');
      host.setAttribute('data-marble-transient', '');
      host.setAttribute(LAYER, '');
      host.setAttribute('aria-hidden', 'true');
      host.inert = true;
      host.attachShadow({ mode: 'open' });
      kit.quiet(() => doc.documentElement.append(host));
    }
    return host.shadowRoot;
  }

  // ---------------------------------------------------------------- the copy

  const cssOf = (owner, sheet) => {
    let rules = null;
    try { rules = sheet?.cssRules ?? null; } catch { return null; } // another site's
    const text = owner?.localName === 'style' ? owner.textContent : null;
    const css = text?.trim() ? text : rules ? [...rules].map((r) => r.cssText).join('\n') : text;
    return css === null || css === undefined ? null : forCopy(css);
  };
  function headCopy() {
    const head = doc.createElement('head');
    for (const n of doc.head?.querySelectorAll('style, link[rel~="stylesheet"]') ?? []) {
      if (n.sheet?.disabled) continue;
      const css = cssOf(n, n.sheet);
      let s;
      if (css === null) s = n.cloneNode(false);
      else { s = doc.createElement('style'); s.textContent = css; if (n.media) s.media = n.media; }
      if (n.id) s.id = n.id;
      if (n.hasAttribute(ID)) s.setAttribute(ID, n.getAttribute(ID));
      head.append(s);
    }
    return head;
  }
  // What a clone does not carry: what is typed in a control, a drawing on a
  // canvas, how far a list is scrolled. And what must not start twice.
  function copyLive(from, to) {
    const a = [from, ...from.querySelectorAll('*')], b = [to, ...to.querySelectorAll('*')], after = [];
    if (a.length !== b.length) return after;
    for (let i = 0; i < a.length; i += 1) {
      const x = a[i], y = b[i];
      switch (x.localName) {
        case 'input': if (x.type !== 'file') { y.value = x.value; y.checked = x.checked; y.indeterminate = x.indeterminate; } break;
        case 'textarea': y.value = x.value; break;
        case 'select': for (let k = 0; k < x.options.length && k < y.options.length; k += 1) y.options[k].selected = x.options[k].selected; break;
        case 'canvas': try { if (x.width && x.height) y.getContext('2d')?.drawImage(x, 0, 0); } catch { /* a drawing that may not be read */ } break;
        case 'iframe': case 'object': case 'embed': after.push(() => { const box = doc.createElement('span'), r = x.getBoundingClientRect(), s = win.getComputedStyle(x); box.className = x.className; box.style.cssText = `${x.getAttribute('style') || ''};display:${s.display === 'inline' ? 'inline-block' : s.display};width:${r.width}px;height:${r.height}px;background:color-mix(in srgb, currentColor 8%, transparent)`; y.replaceWith(box); }); break;
        case 'video': case 'audio': y.removeAttribute('autoplay'); y.muted = true; break;
        case 'style': { const css = cssOf(x, x.sheet); if (css !== null) y.textContent = css; break; }
        case 'script': if (runs(x)) after.push(() => y.remove()); break;
        default:
      }
      if ((x.scrollTop || x.scrollLeft) && x !== from) { const t = x.scrollTop, l = x.scrollLeft; after.push(() => { (y.__marbleScroll = { t, l }); }); }
      if (x.hasAttribute('data-marble-panel') || x.hasAttribute('data-marble-people')) after.push(() => y.remove());
    }
    return after;
  }
  function bodyCopy() {
    const body = doc.body.cloneNode(true);
    for (const f of copyLive(doc.body, body)) f();
    return body;
  }

  class Copy {
    constructor() {
      this.view = doc.createElement('div');
      this.view.className = 'view';
      this.html = doc.createElement('html');
      for (const a of doc.documentElement.attributes) this.html.setAttribute(a.name, a.value);
      this.body = bodyCopy();
      this.html.append(headCopy(), this.body);
      this.view.append(this.html);
      this.html.style.width = `${doc.documentElement.clientWidth}px`;
      this.over = null;
      const look = win.getComputedStyle(doc.documentElement), own = win.getComputedStyle(doc.body);
      const clear = (c) => /rgba\(.*, 0\)|transparent/.test(c);
      this.view.style.colorScheme = own.colorScheme === 'normal' ? look.colorScheme : own.colorScheme;
      this.view.style.background = !clear(look.backgroundColor) ? look.backgroundColor : !clear(own.backgroundColor) ? own.backgroundColor : 'Canvas';
      this.scroll = doc.scrollingElement?.scrollTop ?? 0;
      this.changed = new Set(); // elements something was done to
    }
    q(id) { return id == null ? null : this.html.getAttribute(ID) === id ? this.html : this.html.querySelector(`[${ID}="${CSS_escape(id)}"]`); }
    // The same as the host does with an op; one that names what is not here is
    // left out, as the host would leave it.
    run(op) {
      const el = this.q(op.id);
      const markup = (html, parent) => {
        const t = parent?.namespaceURI === SVG && parent.localName !== 'foreignObject' ? parent.cloneNode(false) : doc.createElement('template');
        t.innerHTML = html;
        const f = t.content ?? t;
        for (const n of f.querySelectorAll('script, iframe, object, embed')) if (n.localName !== 'script' || runs(n)) n.remove();
        for (const n of f.querySelectorAll('style')) n.textContent = forCopy(n.textContent);
        return [...f.childNodes];
      };
      switch (op.type) {
        case 'setAttr': if (!el) return false; if (op.value === null || op.value === undefined) el.removeAttribute(op.name); else el.setAttribute(op.name, op.value); break;
        case 'setText': if (!el) return false; el.replaceChildren(el.localName === 'style' ? forCopy(op.text) : op.text); break;
        case 'setInner': if (!el) return false; if (el.localName === 'style') el.textContent = forCopy(op.html); else el.replaceChildren(...markup(op.html, el)); break;
        case 'remove': if (!el) return false; if (el.parentElement) this.changed.add(el.parentElement); el.remove(); return true;
        case 'move': { const p = this.q(op.parentId), n = this.q(op.beforeId); if (!el || !p || el.contains(p)) return false; p.insertBefore(el, n?.parentNode === p ? n : null); break; }
        case 'insert': { const p = this.q(op.parentId), n = this.q(op.beforeId); if (!p) return false; for (const k of markup(op.html, p)) { p.insertBefore(k, n?.parentNode === p ? n : null); if (k.nodeType === 1) this.changed.add(k); } return true; }
        default: return true;
      }
      if (el) this.changed.add(el);
      return true;
    }
    runAll(ops) { for (const op of ops) { try { this.run(op); } catch { /* it has nowhere to go here either */ } } return this; }

    // Worked out again: totals, labels, the values in controls, what a kind draws.
    draw(before = null) {
      let model;
      try { model = readModel(this.html, { me: kit.me?.() ?? null }); } catch { return this; }
      this.model = model;
      const found = recordsIn(model);
      drawWorked(model, this.html, found);
      for (const { el, rec, f } of bindsIn(model, this.html, found)) { offer(model, el, f, rec); showIn(el, boundValue(model, rec, f)); }
      for (const r of found.all) markBroken(model, r);
      markCannot(model, this.html);
      markUnseen(model);
      if (before?.model) this.drawKinds(before);
      return this;
    }
    // A kind draws again where what it reads has changed. It is given a part that
    // answers and does not write.
    drawKinds(before) {
      const defs = new Map([...doc.querySelectorAll(KIND_DEF)].map((s) => [s.getAttribute('data-marble-defines'), s]));
      if (!defs.size) return;
      const reading = (page, el) => { const r = el && recordOf(page.model, el); if (!r) return null; const out = {}; for (const [k, f] of r.coll.schema.fields) { let v = r.values[k]; if (f.calc) { try { v = calc(page.model, f.ast, r); } catch { v = null; } } out[k] = f.type === 'toggle' ? v !== null : v === null || v === undefined ? null : NUMERIC.has(f.type) && !f.calc ? +v : v; } return out; };
      for (const el of this.html.querySelectorAll('[data-marble-kind]')) {
        const s = defs.get(el.getAttribute('data-marble-kind')), had = before.q(el.getAttribute(ID)), now = reading(this, el);
        if (!s || !now || JSON.stringify(now) === JSON.stringify(reading(before, had))) continue;
        const api = {
          root: el, get: (n) => now[n] ?? null, values: () => ({ ...now }), set: () => null, toggle: () => null,
          calc: (e) => { try { return calc(this.model, e, recordOf(this.model, el), null, el); } catch { return null; } },
          on: (fn) => { try { fn(api); } catch { /* as it was */ } return () => {}; },
          layer: (tag = 'div') => { let l = [...el.children].find((c) => c.hasAttribute('data-marble-layer')); if (!l) { l = doc.createElement(tag); l.setAttribute('data-marble-transient', ''); l.setAttribute('data-marble-layer', ''); el.append(l); } return l; },
        };
        try { new Function('part', 'root', s.textContent)(api, el); } catch { /* as it was */ }
      }
    }
    // On the screen, or measured without being seen.
    mount({ hidden = false } = {}) {
      const r = root();
      const style = doc.createElement('style');
      style.textContent = CSS + LIGHT();
      this.view.style.visibility = hidden ? 'hidden' : '';
      this.view.append(style);
      r.append(this.view);
      for (const el of this.html.querySelectorAll('*')) if (el.__marbleScroll) { el.scrollTop = el.__marbleScroll.t; el.scrollLeft = el.__marbleScroll.l; }
      if (this.changed.size) kit.fit?.(this.html, [...this.changed].filter((el) => this.html.contains(el)));
      this.view.scrollTop = this.scroll;
      return this;
    }
    rect(el) { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top + this.view.scrollTop, w: r.width, h: r.height }; }
    // A place to draw on top of the copy that takes no room in it.
    layer() {
      if (!this.over) { this.over = doc.createElement('div'); this.over.className = 'marble-over'; this.html.append(this.over); }
      return this.over;
    }
    // What changed is brought into view, in the part of the window that is free.
    bring(els, free = { top: 0, bottom: win.innerHeight }) {
      let rs = els.map((e) => e.getBoundingClientRect()).filter((r) => r.height || r.width);
      if (!rs.length) return;
      // Something stands over one side (the panel this is asked from): what
      // changed is moved out from behind it, as far as its own start allows.
      const right = free.right ?? win.innerWidth, over = Math.max(...rs.filter((r) => r.width < right * 0.9).map((r) => r.right), 0) - right + 12;
      const by = Math.min(over, Math.min(...rs.map((r) => r.left)) - 12);
      if (over > 12 && by > 0) { this.html.style.translate = `${-Math.round(by)}px 0`; rs = els.map((e) => e.getBoundingClientRect()).filter((r) => r.height || r.width); }
      const top = Math.min(...rs.map((r) => r.top)), first = rs.find((r) => r.top === top), h = free.bottom - free.top;
      if (rs.some((r) => r.top >= free.top && Math.min(r.bottom, r.top + h) <= free.bottom)) return;
      const to = this.view.scrollTop + top - free.top - Math.max(16, Math.min(h * 0.3, (h - first.height) / 2));
      // The last of a page has nothing below it to scroll to, so it is given room under what stands over it.
      const short = to - (this.view.scrollHeight - this.view.clientHeight);
      if (short > 0) this.html.style.marginBottom = `${Math.ceil(short)}px`;
      this.view.scrollTop = to;
    }
    remove() { this.view.remove(); }
  }

  const copy = () => new Copy();
  function show(page, { lit = [], free } = {}) {
    if (shown && shown !== page) shown.remove();
    shown = page;
    if (!page.view.isConnected) page.mount();
    page.view.style.visibility = '';
    if (lit.length) page.bring(lit, free);
    return page;
  }
  function hide() {
    shown?.remove(); shown = null;
    if (host) { const h = host; host = null; kit.quiet(() => h.remove()); }
  }
  return { copy, show, hide, get shown() { return shown; } };
}

const CSS_escape = (s) => String(s).replace(/["\\]/g, (c) => `\\${c}`);

// ------------------------------------------------------------ two documents

// The ops that make one element what another copy of it is: nothing where they
// are the same, one attribute where one differs, and new contents only where
// what is inside has no names to go by. `src` gives an element as the file has it.
export function opsBetween(now, next, src) {
  const ops = [], idOf = (n) => n.getAttribute(ID);
  const kidsOf = (n) => [...n.children].filter((c) => !c.hasAttribute('data-marble-transient'));
  const loose = (n) => [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.data.trim()).join('');
  const later = [];
  const walk = (a, b) => {
    const id = idOf(a), x = src.shell(a), y = src.shell(b);
    for (const n of new Set([...x.keys(), ...y.keys()])) if (x.get(n) !== y.get(n) && n !== ID) ops.push({ type: 'setAttr', id, name: n, value: y.get(n) ?? null });
    if (src.inner(a) === src.inner(b)) return;
    const ka = kidsOf(a), kb = kidsOf(b);
    if (!kb.length && !ka.length) { ops.push({ type: 'setText', id, text: b.textContent }); return; }
    if (loose(a) !== loose(b) || loose(b) || [...ka, ...kb].some((k) => !idOf(k)) || /^(script|style)$/.test(a.localName)) { ops.push({ type: 'setInner', id, html: src.inner(b) }); return; }
    const here = new Map(ka.map((k) => [idOf(k), k])), there = new Set(kb.map(idOf));
    for (const k of ka) if (!there.has(idOf(k))) later.push({ type: 'remove', id: idOf(k) });
    // From the end, each put before the one that follows it.
    const order = ka.map(idOf).filter((k) => there.has(k)), want = kb.map(idOf).filter((k) => here.has(k));
    const still = steady(order, want);
    let before = null;
    for (const k of [...kb].reverse()) {
      const kid = idOf(k);
      if (!here.has(kid)) ops.push(src.has(kid) ? { type: 'move', id: kid, parentId: id, beforeId: before } : { type: 'insert', parentId: id, beforeId: before, html: src.outer(k) });
      else if (!still.has(kid)) ops.push({ type: 'move', id: kid, parentId: id, beforeId: before });
      before = kid;
    }
    for (const k of kb) if (here.has(idOf(k))) walk(here.get(idOf(k)), k);
  };
  walk(now, next);
  return [...ops, ...later.filter((r) => !ops.some((o) => o.type === 'move' && o.id === r.id))];
}
// The most that can stay where it is: the longest run in the same order.
function steady(order, want) {
  const at = new Map(want.map((k, i) => [k, i])), best = [], prev = new Map();
  for (const k of order) {
    let i = best.findIndex((x) => at.get(x) > at.get(k));
    if (i < 0) i = best.length;
    prev.set(k, best[i - 1] ?? null);
    best[i] = k;
  }
  const out = new Set();
  for (let k = best.at(-1) ?? null; k !== null; k = prev.get(k)) out.add(k);
  return out;
}
export const nameOfKind = (el) => kindOf(el);
