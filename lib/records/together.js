// Working in one page with other people, and with agents.
//
// Nobody has to do anything for it: what each person changes lands for everyone
// as they do it, and marks.js shows it where it happens. This is the rest.
//
//   Two answers     Two people changed one thing two ways. Both are on the element
//                   (data-marble-both) and are offered there, each with its result
//                   shown before it is pressed.
//   What waits      A new version of what is in your hands waits until you ask for
//                   it or leave.
//   Only me         Your changes stay yours until you share them.
//   A part of it    Somebody says "I am working on this", and what others change
//                   there is offered to them as a version.
//   One control     Everybody else folds away into it.
//
// Every choice is ops. The preview runs them on a copy of the page (preview.js)
// and the press runs the same ones on the page, so the two cannot differ.
import { ROW, breaksTogether, shutNow, display, isItemEl, isPartEl, readModel, recordOf, titleOf } from './core.js';
import { labelOf } from './decl.js';
import { bothWords, diffWords, short } from './words.js';
import { DIFF_CSS, differences, drawDiff } from './diff.js';
import { opsBetween } from './preview.js';
import { layerFor, marker, toneOf, tones, wordsOf } from './marks.js';

const ID = 'data-marble-id', BOTH = 'data-marble-both';
const EVERYONE = 'everyone';
export const previewCSS = (scheme) => `:host { ${tones(scheme)} } .marble-over { color-scheme: ${scheme}; }${DIFF_CSS}`;

export const LABEL_CSS = `
.lab { position: absolute; left: 0; top: 0; pointer-events: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 2px; max-width: min(460px, calc(100vw - 16px)); width: max-content; padding: 3px; border-radius: 9px; background: Canvas; color: CanvasText; border: 1px solid color-mix(in srgb, CanvasText 18%, transparent); box-shadow: 0 3px 14px rgb(0 0 0 / .13); font: 13px/1.3 system-ui, sans-serif; }
.lab > span { padding: 3px 7px; }
.lab button { all: unset; box-sizing: border-box; cursor: pointer; padding: 4px 8px; min-height: 26px; border-radius: 6px; font-weight: 500; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: manipulation; overflow-wrap: anywhere; }
.lab button:hover, .lab button.on { background: color-mix(in srgb, CanvasText 9%, transparent); }
.lab button:focus-visible { outline: 2px solid Highlight; outline-offset: -1px; }
.lab button .who { margin-inline-end: 5px; }
.lab.thin { background: none; border-color: transparent; box-shadow: none; } .lab.thin > :not(.on) { opacity: 0; } .lab.thin > .on { background: color-mix(in srgb, CanvasText 9%, Canvas); }
.lab.tiny { padding: 0 4px; border-radius: 4px; box-shadow: none; font: 11px/13px system-ui, sans-serif; pointer-events: none; } .lab.tiny > span { padding: 0; }
.lab .who { display: inline-grid; place-items: center; vertical-align: 1px; min-width: 15px; height: 15px; padding: 0 3px; border-radius: 8px; background: var(--t); color: Canvas; font: 600 9.5px/1 system-ui, sans-serif; }
.lab.tag { padding: 0; border-radius: 9px; box-shadow: none; } .lab.tag button { min-height: 18px; padding: 1px 5px; display: flex; align-items: center; gap: 3px; font: 600 10.5px/1 system-ui, sans-serif; border-radius: 9px; }
.lab.bar { position: fixed; top: auto; left: auto; right: max(12px, env(safe-area-inset-right)); bottom: max(12px, env(safe-area-inset-bottom)); }
.lab .chip .who { margin: 0; } .lab .chip { display: flex; align-items: center; gap: 4px; }
.lab .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--marble-person); }
.held { position: absolute; left: 0; top: 0; border: 1.5px dashed color-mix(in srgb, var(--t) 55%, transparent); border-radius: 7px; }
.aim { position: fixed; inset: 0; pointer-events: auto; cursor: crosshair; touch-action: none; }
.aim i { position: absolute; border: 1.5px dashed var(--marble-self); border-radius: 7px; background: color-mix(in srgb, var(--marble-self) 7%, transparent); }
.grip { position: absolute; left: 0; top: 0; pointer-events: auto; width: 44px; height: 14px; cursor: ns-resize; touch-action: none; display: grid; place-items: center; }
.grip::before { content: ''; width: 26px; height: 4px; border-radius: 3px; background: var(--marble-self); }
@media (pointer: coarse) { .lab button { min-height: 36px; padding: 7px 11px; } .lab.tag button { min-height: 26px; padding: 3px 8px; } }
`;

export function together(kit) {
  const { doc, win } = kit;
  const L = layerFor({ ...kit, css: LABEL_CSS });
  const M = marker(kit, L);
  const V = kit.preview;
  const T = () => kit.host()?.together ?? null;
  const on = () => Boolean(T()?.available) && !/^(off|none)$/.test(doc.documentElement.getAttribute('data-marble-together') ?? '');
  const byId = (id) => (id ? kit.host()?.byId(id) ?? null : null);
  const quietly = (key, value) => { try { if (value === undefined) return win.localStorage.getItem(key); if (value === null) win.localStorage.removeItem(key); else win.localStorage.setItem(key, value); } catch { /* for this visit */ } return null; };
  const later = (fn, ms) => win.setTimeout(fn, ms);

  let state = { areas: [], drafts: [], own: null, who: null };
  let waiting = [], writing = [];
  const people = new Map(); // who is here, by client: { name, rel, key, ids, mode, t }
  let unseen = false;

  M.level = quietly('marble:people') || 'all';
  M.onUnseen = () => { if (!unseen) { unseen = true; bar(); } };

  // ------------------------------------------------------------ what is heard

  // A host that draws its agents' work itself says so (data-marble-draws="agents"),
  // and theirs is not drawn a second time.
  const drawn = (d) => M.relOf(d) === 'agent' && doc.querySelector('meta[name="marble-version"]')?.getAttribute('data-marble-draws') === 'agents';
  const heard = (d) => {
    if (d.ops?.every((op) => op.type === 'assignId')) return; // a name for a part, given by the host: nobody did anything
    if (d.mine || drawn(d)) return;
    const key = d.client ?? d.who ?? d.by, p = people.get(key) ?? {};
    people.set(key, { ...p, client: d.client, name: M.nameOf(d), rel: M.relOf(d), key: M.keyOf(d), did: Date.now(), ids: d.ops ? [d.ops.at(-1)?.id ?? d.ops.at(-1)?.parentId].filter(Boolean) : p.ids ?? [] });
    bar();
  };
  const active = () => { const t = Date.now(), by = new Map(); for (const p of people.values()) if (p.rel !== 'self' && (t - (p.did ?? 0) < 3500 || (p.mode === 'write' && t - p.t < 60_000))) by.set(p.key, p); return [...by.values()]; };
  function start() {
    if (!on() || start.done || win.marbleTogetherBy) return; // one layer a page
    start.done = true;
    win.marbleTogetherBy = kit;
    T().shows = true;
    doc.addEventListener('marble:landing', (e) => { if (!drawn(e.detail)) M.landing(e.detail); });
    doc.addEventListener('marble:ops', (e) => { if (!drawn(e.detail)) M.landed(e.detail); if (!e.detail.back || !e.detail.mine) heard(e.detail); soon(); });
    doc.addEventListener('marble:presence', (e) => {
      const p = e.detail;
      if (p.mine) return;
      const said = { by: p.by ?? 'person', who: p.who, client: p.client };
      if (drawn(said)) return;
      if (p.gone) { people.delete(p.client); M.stopped(said); bar(); return; }
      const was = people.get(p.client);
      people.set(p.client, { ...was, client: p.client, name: M.nameOf(said), rel: M.relOf(said), key: M.keyOf(said), ids: p.ids, mode: p.mode, t: Date.now() });
      // Somebody typing shows as their words. Corners are for work that has not
      // landed: an agent that is at it, or a page that says so.
      if (p.mode === 'write' && M.relOf(said) === 'agent') M.working(said, p.ids); else M.stopped(said);
      bar();
    });
    doc.addEventListener('marble:together', (e) => { state = e.detail; soon(); });
    doc.addEventListener('marble:waiting', (e) => { waiting = e.detail.waiting; writing = e.detail.writing ?? []; soon(); });
    doc.addEventListener('marble:shifted', (e) => makeRoom(e.detail));
    doc.addEventListener('marble:records', soon);
    win.addEventListener('scroll', settle, { passive: true, capture: true });
    win.addEventListener('resize', () => { tight.clear(); soon(); }, { passive: true });
    // One that was opened folds again with a press anywhere else.
    doc.addEventListener('pointerdown', (e) => { if (open.size && !(L.host && e.composedPath().includes(L.host))) { open.clear(); soon(); } }, true);
    state = T().state;
    soon();
  }
  // The page is at its very top and something came in above: there is nothing
  // left to scroll, so the line somebody is on is held by a little page-only room
  // that goes when they leave it.
  let room = null;
  function makeRoom({ by, el }) {
    if (by <= 0) return;
    kit.quiet(() => { room ??= { was: doc.body.style.marginTop, by: 0 }; room.by += by; const at = parseFloat(win.getComputedStyle(doc.body).marginTop) || 0; doc.body.style.marginTop = `${at - by}px`; });
    const give = () => { if (!room) return; const { was } = room; room = null; kit.quiet(() => { doc.body.style.marginTop = was; if (!doc.body.getAttribute('style')) doc.body.removeAttribute('style'); }); };
    el.addEventListener('blur', give, { once: true });
  }

  // ------------------------------------------------------- showing what it comes to

  // `get` answers with what the press would run, or a promise of it. A press that
  // leaves this page as it is (keep this, leave theirs out, share mine) says what
  // it is instead of: `{ ops, not }`, and what is kept is what is marked.
  let pointed = null, again = null;
  const freeBox = () => { const p = doc.querySelector('[data-marble-panel] section')?.getBoundingClientRect(); return p && p.width > win.innerWidth * 0.7 ? { top: 0, bottom: p.top } : { top: 0, bottom: win.innerHeight }; };
  // The page itself, asked the way a copy is.
  const nowPage = () => ({ model: kit.model(), q: byId });
  const pageNow = () => ({ html: doc.documentElement, view: { clientHeight: win.innerHeight }, q: (id) => byId(id), rect: (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top + (doc.scrollingElement?.scrollTop ?? 0), w: r.width, h: r.height }; } });
  async function foresee(b, get, rel) {
    pointed = b;
    again = () => foresee(b, get, rel);
    let ops;
    try { ops = await get(); } catch { return; }
    if (pointed !== b || !ops) return;
    const { ops: run, not = null, since = null } = Array.isArray(ops) ? { ops } : ops;
    const B = V.copy().runAll(run);
    B.draw(nowPage()).mount();
    let A = pageNow(), about = run;
    if (not) { A = V.copy().runAll(not).draw(nowPage()).mount({ hidden: true }); about = since ?? not; }
    const lit = drawDiff(A, B, differences(A, B, about, kit.kept), { mode: 'after', tone: toneOf(rel) });
    if (not) A.remove();
    V.show(B, { lit, free: freeBox() });
    for (const x of L.host?.shadowRoot.querySelectorAll('.lab button.on') ?? []) x.classList.toggle('on', x === b);
    b.classList.add('on');
    aside(b, lit);
  }
  // Where the label lies over what came of it, all but the button that is held or
  // pointed at gets out of the way. It does not move: it is under the pointer.
  function aside(b, lit) {
    const lab = b.closest('.lab');
    if (!lab || lab.classList.contains('bar')) return;
    const r = lab.getBoundingClientRect();
    for (const e of lit) for (const q of e.getClientRects()) if (q.right > r.left && q.left < r.right && q.bottom > r.top + 1 && q.top < r.bottom - 1 && q.height < 120) { lab.classList.add('thin'); return; }
  }
  function unsee(b = pointed) {
    if (b !== pointed) return;
    pointed = again = null;
    V.hide();
    for (const x of L.host?.shadowRoot.querySelectorAll('.lab button.on') ?? []) x.classList.remove('on');
    for (const x of L.host?.shadowRoot.querySelectorAll('.lab.thin') ?? []) x.classList.remove('thin');
  }
  // A mouse points, a key moves to it, a finger holds it down. Letting go is the
  // press, and sliding off is not.
  function looksAhead(b, get, rel = 'self') {
    let t = null, off = false;
    const show = () => { win.clearTimeout(t); t = null; foresee(b, get, rel); }, gone = () => { win.clearTimeout(t); t = later(() => unsee(b), 40); };
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'touch') return; win.clearTimeout(t); if (pointed) show(); else t = later(show, 70); });
    b.addEventListener('pointerleave', gone);
    b.addEventListener('pointercancel', gone);
    b.addEventListener('focus', () => { if (b.matches(':focus-visible')) show(); });
    b.addEventListener('blur', gone);
    b.addEventListener('pointerdown', (e) => { off = false; if (e.pointerType === 'touch') show(); });
    b.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch' || off) return; const r = b.getBoundingClientRect(); if (e.clientX < r.left - 8 || e.clientX > r.right + 8 || e.clientY < r.top - 8 || e.clientY > r.bottom + 8) { off = true; gone(); } });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', (e) => { win.clearTimeout(t); unsee(b); if (off) { off = false; e.stopImmediatePropagation(); } }, true);
    return b;
  }

  // ------------------------------------------------------------ two answers

  const readBoth = (el) => { try { const l = JSON.parse(el.getAttribute(BOTH) ?? '[]'); return Array.isArray(l) ? l.filter((x) => x && typeof x.of === 'string') : []; } catch { return []; } };
  const isMine = (e) => Boolean(e.client) && e.client === kit.host()?.client;
  const without = (el, of, only = null) => { const l = readBoth(el).filter((x) => (only ? JSON.stringify(x) !== JSON.stringify(only) : x.of !== of)); return { type: 'setAttr', id: kit.idOf(el), name: BOTH, value: l.length ? JSON.stringify(l) : null }; };
  const relOf = (e) => (e.client === EVERYONE ? 'person' : e.by === 'person' ? 'person' : 'agent');
  const nameOf = (e) => (e.client === EVERYONE ? 'Everyone' : isMine(e) ? 'You' : M.nameOf(e));
  const their = (e) => { const n = nameOf(e); return n === 'You' ? 'your' : `${n}’s`; };
  const text = (html) => { const t = doc.createElement('template'); t.innerHTML = html; return t.content.textContent; };

  // The ops of one answer. The same ones are shown and pressed.
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  // One press that set several things, and broke a rule with somebody else's, is
  // one answer: a table, a time and being seated are taken together or not at all.
  const sameHand = (a, b) => (a.client || b.client ? a.client === b.client : (a.who ?? null) === (b.who ?? null));
  // So are a state and the list of what is in that state.
  function pressOf(el, e) {
    const mine = readBoth(el).filter((x) => sameHand(x, e));
    if (e.says) return mine.filter((x) => x.says === e.says);
    const place = mine.find((x) => x.of === 'place' && !x.says && x.to?.parent && byId(x.to.parent) !== el.parentElement);
    const asks = (byId(place?.to.parent)?.getAttribute('data-marble-field') ?? '').split(/\bwhere\b/)[1]?.match(/[\w-]+/g) ?? [];
    const all = place ? [...mine.filter((x) => !x.says && asks.some((n) => x.of === `data-${n}`)), place] : [];
    return all.length > 1 && all.some((x) => x.of === e.of) ? all : [e];
  }
  function answer(el, e, how) {
    const all = pressOf(el, e);
    if (all.length < 2) return answerOne(el, e, how);
    const rest = readBoth(el).filter((x) => (how === 'keep' && e.says ? x.says !== e.says : !all.some((y) => y.of === x.of)));
    return [...(how === 'keep' ? [] : all.flatMap((x) => answerOne(el, x, how).filter((o) => o.name !== BOTH))), { type: 'setAttr', id: kit.idOf(el), name: BOTH, value: rest.length ? JSON.stringify(rest) : null }];
  }
  function answerOne(el, e, how) {
    const id = kit.idOf(el), done = without(el, e.of);
    if (how === 'keep') return [e.of === 'left' || e.of === 'added' ? without(el, e.of, e) : done];
    if (e.of === 'words') return [{ type: 'setText', id, text: how === 'both' ? bothWords(wordsIn(el), e.v) : e.v }, done];
    if (e.of === 'inside') return [{ type: 'setInner', id, html: e.v }, done];
    if (e.of === 'place') return [{ type: 'move', id, parentId: e.to?.parent, beforeId: byId(e.to?.before) ? e.to.before : null }, done];
    if (e.of === 'gone') return [{ type: 'remove', id }];
    if (e.of === 'added') return [{ type: 'insert', parentId: id, beforeId: byId(e.to?.before) ? e.to.before : [...el.children].find((c) => c.localName === 'template')?.getAttribute(ID) ?? null, html: e.v }, without(el, e.of, e)];
    if (e.of === 'left') {
      const into = /^(p|h[1-6]|span|a|td|th|button|label)$/.test(el.localName) ? el.parentElement : el, taken = (h) => h.replace(/data-marble-id="([^"]+)"/g, (m, x) => (byId(x) ? `${ID}="${kit.newId()}"` : m));
      const last = [...into.children].reverse().find((c) => !/^(script|style)$/.test(c.localName) && !c.hasAttribute('data-marble-transient'))?.nextElementSibling;
      return [{ type: 'insert', parentId: kit.idOf(into), beforeId: into === el ? last?.getAttribute(ID) ?? null : null, html: e.text ? `<p ${ID}="${kit.newId()}">${esc(e.v)}</p>` : /^\s*</.test(e.v) ? taken(e.v) : `<p ${ID}="${kit.newId()}">${e.v}</p>` }, without(el, e.of, e)];
    }
    return [{ type: 'setAttr', id, name: e.of, value: e.v ?? null }, ...offs(el, e), done];
  }
  // On here is off where it was, for what only one of a list can be.
  function offs(el, e) {
    if (e.v === null || e.v === undefined) return [];
    try { const r = recordOf(kit.model(), el), f = r?.el === el ? r.coll.schema.fields.get(e.of.replace(/^data-/, '')) : null; return f?.type === 'toggle' && f.one ? r.coll.records.filter((x) => x !== r && x.values[f.name] !== null).map((x) => ({ type: 'setAttr', id: kit.idOf(x.el), name: e.of, value: null })) : []; } catch { return []; }
  }
  const wordsIn = (el) => kit.host()?.text(el) ?? el.textContent;

  // Whether what stopped it still does.
  function stillShut(el, e) { try { const id = kit.idOf(el); return shutNow(kit.model(), { asks: e.asks, ...(e.of === 'added' ? { type: 'insert', parentId: id } : { id, type: { words: 'setText', inside: 'setInner', gone: 'remove' }[e.of] || 'setAttr', name: e.of }) }); } catch { return null; } }
  // A new item in words: what it would have shown.
  function sayNew(list, el) {
    if (!el) return 'something';
    const words = el.textContent.replace(/\s+/g, ' ').trim();
    if (words) return words;
    return [...el.attributes].filter((a) => /^data-(?!marble-)/.test(a.name) && a.value && !/^\d{4}-\d\d-\d\dT/.test(a.value)).map((a) => a.value).join(', ') || 'something';
  }
  // A value as the page would say it.
  function sayValue(el, name, v) {
    const field = name.replace(/^data-/, '');
    try {
      const m = kit.model(), r = recordOf(m, el), f = r?.el === el ? r.coll.schema.fields.get(field) : null;
      if (f) return f.type === 'toggle' ? (v === null || v === undefined ? 'No' : 'Yes') : display(f, v ?? null, m) || 'empty';
    } catch { /* as it is written */ }
    if (name === 'style' || name === 'class') return null;
    return v === null || v === undefined ? 'nothing' : v === '' ? 'yes' : short(v, 30);
  }
  const partOf = (v, against) => { if (v.length < 30) return v; const hs = diffWords(against, v); return hs.length ? short(v.slice(hs[0][2], hs.at(-1)[3]).trim() || 'without it', 44) : short(v, 44); };

  function sayChoice(el, e) {
    const say = [], button = (words, how) => say.push([words, how, e]);
    const n = nameOf(e), you = n === 'You';
    // Done after it had been shut: why, and nothing to press but that it was read.
    if (e.asks) {
      const shut = stillShut(el, e), all = pressOf(el, e).filter((x) => x.of !== 'place'), m = doc.createElement('template');
      const what = e.of === 'gone' ? 'removed this' : e.of === 'added' ? ((m.innerHTML = e.v), `added “${short(sayNew(el, m.content.firstElementChild), 40)}”`) : e.of === 'words' ? `wrote “${short(partOf(e.v, wordsIn(el)), 40)}”` : e.of === 'inside' ? 'changed this' : `chose ${short(all.map((x) => sayValue(el, x.of, x.v)).filter(Boolean).join(', '), 44)}`;
      say.push(`${n} ${what}. ${shut || e.says}`);
      if (shut) button('Leave it', 'keep'); else { button(you ? 'Do it now' : 'Use it', 'take'); button('Leave it', 'keep'); }
      return say;
    }
    if (e.of === 'gone') {
      const user = e.for ? byId(e.for) : null;
      const what = user ? `, and ${short(titled(user), 26)} uses it` : '';
      say.push(`${n} removed this${what}`);
      button('Remove it', 'take'); button('Keep it', 'keep');
    } else if (e.of === 'left') {
      say.push(`${n} wrote ${e.text ? `“${short(e.v, 40)}”` : `“${short(text(e.v), 40)}”`} in something that was removed`);
      button('Put it back', 'take'); button('Leave it out', 'keep');
    } else if (e.of === 'words') {
      button([you ? 'Use yours' : e, `“${partOf(e.v, wordsIn(el))}”`], 'take'); button('Keep this', 'keep');
      if (e.client !== EVERYONE) button('Keep both', 'both');
    } else if (e.of === 'inside') { button(e.client === EVERYONE ? 'Use everyone’s' : `Use ${their(e)}`, 'take'); button('Keep this', 'keep'); } else if (e.of === 'place') {
      const to = byId(e.to?.parent), where = to?.getAttribute('aria-label') || to?.closest('section, [data-marble-part]')?.querySelector('h1, h2, h3, h4')?.textContent.trim();
      button(e.client === EVERYONE ? 'Put it where everyone has it' : you ? 'Put it where you did' : `Put it where ${n} did`, 'take'); button('Keep it here', 'keep');
      if (where && to !== el.parentElement) say[0][0] += `, in ${short(where, 24)}`;
    } else {
      // Why they are not both here, in the page's own words.
      if (e.says) say.push(e.says);
      const all = pressOf(el, e).filter((x) => x.of !== 'place');
      if (all.length > 1) { const v = all.map((x) => sayValue(el, x.of, x.v)).filter(Boolean).join(', '); button([you ? 'Use yours' : e, short(v, 44)], 'take'); button('Keep this', 'keep'); return say; }
      const v = sayValue(el, e.of, e.v), now = sayValue(el, e.of, el.getAttribute(e.of));
      if (v === null || v === now) { button(e.client === EVERYONE ? 'Use everyone’s' : `Use ${their(e)}`, 'take'); button('Keep this', 'keep'); } else { button([you ? 'Use yours' : e, v], 'take'); button(`Keep ${now}`, 'keep'); }
    }
    return say;
  }
  const titled = (el) => { try { const r = recordOf(kit.model(), el); if (r) return titleOf(r) || labelOf(r.coll.kind || ''); } catch { /* by its words */ } return wordsOf(el).replace(/\s+/g, ' ').trim(); };
  function choose(el, e, how) {
    const ops = answer(el, e, how);
    const no = e.says && how === 'take' ? breaksTogether(kit.model(), ops) : null;
    if (no) { kit.say?.(no, el); return; }
    const n = nameOf(e), whose = n === 'Everyone' ? 'everyone’s' : their(e);
    const note = { keep: e.of === 'gone' ? 'Kept something that had been removed' : 'Chose between two answers', take: e.of === 'gone' ? 'Removed something, as two people had left it open' : `Chose ${whose} of two answers`, both: 'Kept both of two answers' }[how];
    kit.file(ops, { note, el });
    open.delete(kit.idOf(el));
  }

  // ------------------------------------------------------------ the labels

  const labels = new Map(); // key → { node, el, sig }
  const open = new Set(); // elements whose choice somebody opened
  const tight = new Set(); // and those with no free place beside them for all of it
  const letter = (e) => { const i = L.make('i', 'who', e.client === EVERYONE ? '…' : M.letterOf(e.who || nameOf(e))); i.style.setProperty('--t', toneOf(relOf(e))); return i; };
  function buttonOf([words, how, e], el) {
    const b = L.make('button'); b.type = 'button';
    if (Array.isArray(words)) { if (typeof words[0] === 'string') b.append(`${words[0]}: `); else b.append(letter(words[0])); b.append(words[1]); b.setAttribute('aria-label', typeof words[0] === 'string' ? words.join(' ') : `Use ${their(words[0])}: ${words[1]}`); } else b.textContent = words;
    looksAhead(b, () => (how === 'keep' ? { ops: answer(el, e, how), not: answer(el, e, 'take') } : answer(el, e, how)), how === 'keep' ? 'self' : relOf(e));
    b.addEventListener('click', () => choose(el, e, how));
    return b;
  }
  function label(key, el, sig, fill, cls = 'lab') {
    let l = labels.get(key);
    if (l && l.sig === sig && l.el === el) { l.keep = true; return l; }
    const had = l?.node.contains(L.host?.shadowRoot.activeElement ?? null);
    if (l) { if (l.node.contains(pointed)) unsee(); L.drop(l.node); }
    const node = L.make('div', cls);
    node.setAttribute('role', 'group');
    fill(node);
    L.add(node);
    // A press here is not a press on the page, and takes no caret with it.
    // Pressing it takes no focus. (Refusing `pointerdown` would, in WebKit, refuse the tap.)
    node.addEventListener('mousedown', (e) => { e.preventDefault(); });
    l = { key, node, el, sig, keep: true, w: node.offsetWidth, h: node.offsetHeight };
    labels.set(key, l);
    if (/^lab( tiny)?$/.test(cls)) node.style.visibility = 'hidden'; // until it has a place
    l.keys = Boolean(had); // the keys were on it: they go on, once it has a place
    return l;
  }

  // Something out of sight at home may be open in a view of it, and is answered there.
  const shownFor = (el) => [...doc.querySelectorAll(`[${ROW}="${kit.idOf(el)}"]`)].find((r) => L.seen(r)) ?? el;

  let queued = false;
  const soon = () => { if (queued || !on()) return; queued = true; win.requestAnimationFrame(() => { queued = false; draw(); }); };
  function draw() {
    L.look();
    for (const [k, l] of labels) l.keep = k === 'bar' || (k.startsWith('else ') && Boolean(own())); // these two see to themselves
    for (const el of doc.querySelectorAll(`[${BOTH}]`)) {
      if (el.closest('[data-marble-transient]')) continue;
      const id = kit.idOf(el), list = readBoth(el);
      if (!list.length || writing.includes(id)) continue;
      const mine = list.some(isMine) || list.some((e) => e.client === EVERYONE);
      const first = list.find((e) => !(e.of === 'place' && pressOf(el, e).length > 1)) ?? list[0], more = list.filter((e) => e.of === first.of);
      const asks = first.of === 'gone' || first.of === 'left' || first.of === 'added' || Boolean(first.asks), folded = !open.has(id) && ((!mine && !asks) || tight.has(id));
      label(`both ${id}`, el, `${el.getAttribute(BOTH)} ${el.getAttribute(first.of) ?? ''} ${first.of === 'words' ? wordsIn(el) : ''} ${folded}`, (n) => {
        if (folded) {
          n.classList.add('tag');
          const b = L.make('button'); b.type = 'button';
          b.append(...more.slice(0, 3).map(letter), asks ? (first.asks ? 'Not done' : first.of === 'gone' ? 'Removed' : 'Left over') : `${more.length + 1}`);
          b.setAttribute('aria-label', asks ? `${sayChoice(el, first)[0]}. Show what can be done.` : `${more.length + 1} answers here: this one and ${more.map((e) => their(e)).join(' and ')}. Show them.`);
          if (first.of !== 'gone') looksAhead(b, () => answer(el, first, 'take'), relOf(first));
          b.addEventListener('click', () => { open.clear(); open.add(id); soon(); });
          n.append(b);
          return;
        }
        if (open.has(id)) n.dataset.asked = '';
        n.setAttribute('aria-label', 'Two answers to one thing');
        const said = more.length > 1 && first.of !== 'gone' && first.of !== 'left' && first.of !== 'added' && !first.asks ? [...more.flatMap((e) => sayChoice(el, e).filter((x) => Array.isArray(x) && x[1] === 'take')), ...sayChoice(el, first).filter((x) => Array.isArray(x) && x[1] === 'keep')] : sayChoice(el, first);
        for (const s of said) n.append(typeof s === 'string' ? L.make('span', '', s) : buttonOf(s, el));
      }).at = () => { let at = L.seen(el) ? el : shownFor(el); if (first.asks && mine) while (at.parentElement && at.parentElement !== doc.body && !L.seen(at)) at = at.parentElement; return at; };
    }
    for (const w of waiting) {
      const el = byId(w.id);
      if (!el) continue;
      const gone = w.ops.some((o) => o.type === 'remove' && o.id === w.id), who = w.who || (/^agent:/.test(w.by ?? '') ? labelOf(w.by.slice(6)) : 'Someone'), rel = w.by === 'person' ? 'person' : 'agent';
      label(`wait ${w.id}`, el, JSON.stringify([w.ops.length, who, gone]), (n) => {
        n.setAttribute('aria-label', gone ? `${who} removed this` : `${who} has a new version of this`);
        const b = L.make('button', '', gone ? 'Let it go' : `Show ${who}’s version`); b.type = 'button';
        looksAhead(b, () => w.ops, rel);
        b.addEventListener('click', () => T().show());
        if (gone) {
          n.append(L.make('span', '', `${who} removed this`));
          const k = L.make('button', '', 'Keep it'); k.type = 'button';
          looksAhead(k, () => ({ ops: [], not: w.ops }), 'self');
          k.addEventListener('click', async () => { const vs = w.vs; await T().show(); const p = await kit.host().takeBack(vs); if (p?.refused) kit.say(p.says); kit.refresh(); byId(w.id)?.focus?.(); });
          n.append(k);
        }
        n.append(b);
      });
    }
    for (const id of writing) { const el = byId(id); if (el) label(`side ${id}`, el, 'side', (n) => { n.classList.add('small'); n.append(L.make('span', '', 'Somebody wrote something else here too. Both are kept.')); }); }
    parts();
    for (const [key, l] of labels) if (!l.keep) { if (l.node.contains(pointed)) unsee(); L.drop(l.node); labels.delete(key); }
    bar();
    settle();
    compare();
    // What the page is has changed under what is being looked at: look again.
    if (pointed && again) again();
  }
  // Where each label goes: by what it is about, where it covers nothing. One that
  // finds no such place sits under it, since it has to be answered.
  function settle() {
    if (pointed) return;
    const taken = [];
    for (const l of labels.values()) {
      if (l.fixed) continue;
      const r = L.seen(l.at?.() ?? l.el);
      l.node.style.visibility = r ? '' : 'hidden';
      if (!r) continue;
      if (l.frame) { l.node.style.cssText += `;transform:translate(${r.x - 5}px,${r.y - 5}px);width:${r.w + 10}px;height:${r.h + 10}px`; continue; }
      let p = L.room(r, l.w, l.h, taken, l.w < 200 ? 60 : 90);
      const both = l.key.startsWith('both ') ? l.key.slice(5) : null;
      // No room for all of it: a small sign that opens it, or the foot of the
      // window for what is about something held or waiting.
      if (!p && both && !l.node.classList.contains('tag') && !open.has(both)) { tight.add(both); soon(); }
      if (!p && /^(offer|wait) /.test(l.key)) p = { x: Math.max(4, (win.innerWidth - l.w) / 2), y: win.innerHeight - l.h - 12 - taken.filter((t) => t.foot).reduce((n, t) => n + t.h + 6, labels.get('bar') ? labels.get('bar').node.offsetHeight + 6 : 0), w: l.w, h: l.h, foot: true };
      p ??= { x: Math.max(4, Math.min(win.innerWidth - l.w - 4, r.x + r.w - l.w)), y: Math.max(4, Math.min(win.innerHeight - l.h - 4, r.y + Math.min(r.h, win.innerHeight) + 4)), w: l.w, h: l.h };
      l.node.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
      if (l.keys) { l.keys = false; l.node.querySelector('button')?.focus({ preventScroll: true }); }
      taken.push(p);
    }
  }

  // ------------------------------------------------------------ held parts

  const boxOf = (ids) => ids.map(byId).filter(Boolean);
  // One box round several things, as an element is asked for its own.
  const span = (ids) => {
    const els = boxOf(ids);
    if (els.length < 2) return els[0] ?? null;
    const rs = els.map((e) => L.seen(e)).filter(Boolean);
    return rs.length ? { isConnected: true, parentElement: null, getBoundingClientRect: () => { const q = els.map((e) => e.getBoundingClientRect()).filter((r) => r.width || r.height), left = Math.min(...q.map((r) => r.left)), top = Math.min(...q.map((r) => r.top)), right = Math.max(...q.map((r) => r.right)), bottom = Math.max(...q.map((r) => r.bottom)); return { left, top, right, bottom, width: right - left, height: bottom - top }; } } : null;
  };
  const areaFor = (d) => state.areas.find((a) => (d.mine ? !a.mine : a.mine)) ?? null;
  function parts() {
    for (const a of state.areas) {
      const at = () => span(a.ids);
      if (!at()) continue;
      const mine = a.mine, name = a.who || (a.by === 'person' ? 'Someone' : 'An agent');
      if (!mine && M.level === 'off') continue;
      const f = label(`area ${a.id}`, byId(a.ids[0]) ?? boxOf(a.ids)[0], a.ids.join(), (n) => { n.className = 'held'; n.removeAttribute('role'); n.setAttribute('aria-hidden', 'true'); n.style.setProperty('--t', toneOf(mine ? 'self' : a.by === 'person' ? 'person' : 'agent')); }, 'held');
      f.frame = true; f.at = at;
      if (mine) { grips(a, at); continue; }
      const t = label(`whose ${a.id}`, f.el, name, (n) => { n.classList.add('tag'); const s = L.make('span', '', `${name} is working on this`); n.append(s); });
      t.at = at;
    }
    for (const d of state.drafts) {
      if (d.mine || !d.offered) continue;
      const a = areaFor(d);
      if (!a) continue;
      const name = d.who || (d.by === 'person' ? 'Someone' : 'An agent'), rel = d.by === 'person' ? 'person' : 'agent';
      const l = label(`offer ${d.id}`, boxOf(a.ids)[0], `${d.n} ${d.t}`, (n) => {
        n.append(L.make('span', '', `${name} changed ${d.n === 1 ? 'one thing' : `${d.n} things`} here`));
        const go = (words, press, ops) => { const b = L.make('button', '', words); b.type = 'button'; if (ops) looksAhead(b, ops, rel); b.addEventListener('click', press); n.append(b); };
        go('Take in', () => act(() => T().take(d.id)), async () => (await T().see(d.id)).ops);
        go('See each', () => read(d));
        go('Leave out', () => act(() => T().leave(d.id)), async () => ({ ops: [], not: (await T().see(d.id)).ops }));
      });
      l.at = () => span(a.ids);
    }
  }
  const act = async (fn) => { unsee(); try { return await fn(); } catch (e) { kit.say(`${String(e.message).replace(/\.$/, '')}.`); return null; } };

  // The edges of the part somebody holds, to pull over more of the page or less.
  // A press goes on from where the last one was going, answered yet or not, and the
  // host is asked one thing at a time, so the last press is the one that stands.
  let going = null, asking = false;
  const reach = (a) => (going?.id === a.id ? going.ids : (state.areas.find((x) => x.id === a.id) ?? a).ids);
  async function pullTo(a, set) {
    going = { id: a.id, ids: set.map(kit.idOf), set };
    if (asking) return;
    asking = true;
    try { for (let last = null; going && going !== last;) { last = going; await act(() => T().hold(last.set, { label: nameFor(last.set) })); } } finally { asking = false; going = null; soon(); }
  }
  function grips(a, at) {
    for (const end of ['top', 'bottom']) {
      const g = label(`grip ${a.id} ${end}`, boxOf(a.ids)[0], `${end} ${a.ids.join()}`, (n) => {
        n.className = 'grip'; n.setAttribute('role', 'slider'); n.setAttribute('aria-label', end === 'top' ? 'Start of your part' : 'End of your part'); n.tabIndex = 0; n.setAttribute('aria-valuenow', String(a.ids.length));
        const els = boxOf(a.ids), pull = (to, from = els) => { const set = stretch(from, end, to); if (set.length && set.map(kit.idOf).join() !== reach(a).join()) pullTo(a, set); };
        n.addEventListener('keydown', (e) => { const d = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!d) return; e.preventDefault(); const els = boxOf(reach(a)), all = siblings(els), i = all.indexOf(end === 'top' ? els[0] : els.at(-1)); pull(all[i + d] ?? null, els); });
        n.addEventListener('pointerdown', (e) => {
          n.setPointerCapture(e.pointerId);
          const move = (x) => { const over = siblings(els).filter((s) => { const r = s.getBoundingClientRect(); return end === 'top' ? r.bottom > x.clientY : r.top < x.clientY; }); g.to = end === 'top' ? over[0] : over.at(-1); const set = stretch(els, end, g.to); if (set.length) ghost(set); };
          const up = () => { n.removeEventListener('pointermove', move); ghost(null); if (g.to) pull(g.to); };
          n.addEventListener('pointermove', move); n.addEventListener('pointerup', up, { once: true }); n.addEventListener('pointercancel', () => { n.removeEventListener('pointermove', move); ghost(null); }, { once: true });
        });
      }, 'grip');
      g.fixed = true;
      const r = at()?.getBoundingClientRect?.();
      if (r) g.node.style.transform = `translate(${r.left + r.width / 2 - 22}px, ${(end === 'top' ? r.top - 5 : r.bottom + 5) - 7}px)`;
      if (g.keys) { g.keys = false; g.node.focus({ preventScroll: true }); }
    }
  }
  const siblings = (els) => [...els[0].parentElement.children].filter((c) => c.hasAttribute(ID) && !c.hasAttribute('data-marble-transient') && !/^(script|style|template)$/.test(c.localName) && (c.getClientRects().length || els.includes(c)));
  const stretch = (els, end, to) => { const all = siblings(els); if (!to || !all.includes(to)) return els; const a = all.indexOf(els[0]), b = all.indexOf(els.at(-1)), i = all.indexOf(to); return all.slice(end === 'top' ? Math.min(i, b) : a, (end === 'top' ? b : Math.max(i, a)) + 1); };

  // ------------------------------------------------------------ the area tool

  // One gesture: press a thing, press a heading for all that is under it, or
  // sweep across several. It is held as you let go.
  let aiming = null, drawnAim = null;
  function ghost(els) {
    drawnAim?.remove(); drawnAim = null;
    if (!els?.length) return;
    const r = span(els.map(kit.idOf))?.getBoundingClientRect();
    if (!r) return;
    drawnAim = L.make('i'); drawnAim.style.cssText = `position:absolute;left:${r.left - 5}px;top:${r.top - 5}px;width:${r.width + 10}px;height:${r.height + 10}px;border:1.5px dashed var(--marble-self);border-radius:7px;background:color-mix(in srgb, var(--marble-self) 7%, transparent)`;
    L.add(drawnAim); const n = drawnAim, rm = n.remove.bind(n); n.remove = () => { n.remove = rm; L.drop(n); };
  }
  const solid = (el) => { for (let n = el; n && n !== doc.body && n !== doc.documentElement; n = n.parentElement) if (n.hasAttribute(ID) && !n.closest('[data-marble-transient]') && (isItemEl(n) || isPartEl(n) || /^(li|tr|section|article|figure|table|p|h[1-6]|blockquote|pre|ul|ol|details|form|fieldset|aside|svg)$/.test(n.localName) || n.parentElement === doc.body || n.parentElement?.localName === 'main')) return n; return null; };
  function under(h) { // a heading, and what it is over
    const kids = siblings([h]), i = kids.indexOf(h);
    if (i === 0 && /^(section|article|aside|div)$/.test(h.parentElement.localName) && h.parentElement.hasAttribute(ID)) return [h.parentElement];
    const out = [h];
    for (const k of kids.slice(i + 1)) { if (/^h[1-6]$/.test(k.localName) && k.localName <= h.localName) break; out.push(k); }
    return out;
  }
  function picked(x0, y0, x, y) {
    const at = (a, b) => { const l = L.host; const was = l?.style.display; if (l) l.style.display = 'none'; const e = doc.elementFromPoint(a, b); if (l) l.style.display = was; return e; };
    const one = solid(at(x0, y0));
    if (Math.hypot(x - x0, y - y0) < 7) return !one ? [] : /^h[1-6]$/.test(one.localName) ? under(one) : one.localName === 'main' ? [] : [one];
    // Across several: the ones beside each other that the sweep goes over.
    const two = solid(at(x, y));
    if (!one || !two) return one ? [one] : two ? [two] : [];
    let a = one, b = two;
    for (let up = one.parentElement; up; up = up.parentElement) if (up.contains(two)) { const kids = siblings([up.firstElementChild ?? up]); a = kids.find((k) => k.contains(one)); b = kids.find((k) => k.contains(two)); if (one === two || !a || !b) return [one]; const i = [kids.indexOf(a), kids.indexOf(b)].sort((p, q) => p - q); return kids.slice(i[0], i[1] + 1); }
    return [one];
  }
  function aim(want = !aiming) {
    if (!want) { aiming?.node && L.drop(aiming.node); ghost(null); aiming = null; bar(); return; }
    if (!on()) { kit.say('This page has no host that keeps parts of it for one person.'); return; }
    const node = L.add(L.make('div', 'aim'));
    let from = null, set = [];
    const move = (e) => { const p = from ?? [e.clientX, e.clientY]; set = picked(p[0], p[1], e.clientX, e.clientY); ghost(set); };
    node.addEventListener('pointerdown', (e) => { e.preventDefault(); from = [e.clientX, e.clientY]; node.setPointerCapture(e.pointerId); move(e); });
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerup', (e) => { if (!from) return; move(e); from = null; const s = set; aim(false); if (s.length) hold(s); });
    node.addEventListener('wheel', (e) => { win.scrollBy(0, e.deltaY); }, { passive: true });
    aiming = { node };
    bar();
  }
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && aiming) { e.preventDefault(); aim(false); } }, true);
  // What a part of the page is called: its heading, or the names of what is in it.
  const nameFor = (els) => {
    const h = els[0].matches('h1,h2,h3,h4,h5,h6') ? els[0] : els[0].querySelector('h1,h2,h3,h4,h5,h6');
    if (h) return short(h.textContent, 40);
    const one = (el) => short(titled(el), 24);
    return els.length === 1 ? one(els[0]) : els.length === 2 ? `${one(els[0])} and ${one(els[1])}` : `${one(els[0])} and ${els.length - 1} more`;
  };
  async function hold(els) { const r = await act(() => T().hold(els, { label: nameFor(els) })); if (r?.taken?.length) kit.say('Somebody is working on some of that already, so you have the rest.'); if (r && !r.area) kit.say('Somebody is working on that already. What you change there is offered to them.'); return r; }

  // ------------------------------------------------------------ the one control

  const own = () => state.own;
  function barSays() {
    const d = own(), mine = state.areas.find((a) => a.mine), out = [];
    const go = (words, press, ops = null, rel = 'person') => ({ words, press, ops, rel });
    if (aiming) return ['Press a thing, or sweep over several', go('Cancel', () => aim(false))];
    if (d?.kind === 'mine') out.push('Only you see your changes', go('Share', () => act(() => T().share()), async () => opsForShare(d)), go('Use everyone’s', () => act(() => T().drop()), () => opsForEveryone()));
    else if (d) {
      const a = areaFor(d), who = a?.who || (a && a.by !== 'person' ? 'the agent' : a ? 'someone' : null);
      if (d.left) out.push(`${who ?? 'They'} left your changes out`, go('Keep mine', () => act(() => T().withdraw())), go(who ? `Use ${who}’s` : 'Use everyone’s', () => act(() => T().drop()), () => opsForEveryone()));
      else if (d.offered) out.push(`Offered to ${who ?? 'them'}`, go('Withdraw', () => act(() => T().withdraw())));
      else if (d.loose) out.push('Your version', go('Share', () => act(() => T().share()), async () => opsForShare(d)), go('Use everyone’s', () => act(() => T().drop()), () => opsForEveryone()));
      else out.push(`${who ? `${who} is working on this` : 'Your version'}. Your changes are a version of your own`, go('Offer it', () => act(() => T().offer())));
    }
    if (mine) out.push(`You are working on ${mine.label ? `“${short(mine.label, 44)}”` : 'this part'}`, go('Done', () => act(() => T().letGo())));
    return out;
  }
  // What the document would be with this version in it, from what is on this page.
  const parsed = async () => new win.DOMParser().parseFromString(await T().everyone(), 'text/html');
  const src = () => ({
    has: (id) => Boolean(byId(id)),
    shell: (el) => { const c = kit.host().clone(el.cloneNode(false)); return new Map([...c.attributes].filter((a) => kit.kept(el, a.name)).map((a) => [a.name, a.value])); },
    inner: (el) => kit.host().source.inner(el), outer: (el) => kit.host().source.outer(el),
  });
  const opsForEveryone = async () => { const d = await parsed(); return opsBetween(doc.body, d.body, src()); };
  async function opsForShare(d) {
    // Everyone's page with these changes put in: what is not on this page yet.
    const [everyone, plan] = await Promise.all([parsed(), T().see(d.id)]), theirs = opsBetween(doc.body, everyone.body, src());
    const run = (op) => { const q = (id) => (id ? everyone.querySelector(`[${ID}="${CSS.escape(id)}"]`) : null), el = q(op.id), t = everyone.createElement('template'); if (op.html !== undefined) t.innerHTML = op.html; if (op.type === 'insert') q(op.parentId)?.insertBefore(t.content, q(op.beforeId)); else if (!el) return; else if (op.type === 'setAttr') { if (op.value === null) el.removeAttribute(op.name); else el.setAttribute(op.name, op.value); } else if (op.type === 'setText') el.textContent = op.text; else if (op.type === 'setInner') el.replaceChildren(t.content); else if (op.type === 'remove') el.remove(); else if (op.type === 'move') q(op.parentId)?.insertBefore(el, q(op.beforeId)); };
    for (const op of plan.ops) run(op);
    // What is marked is what everyone gets by it.
    return { ops: opsBetween(doc.body, everyone.body, src()).filter((o) => o.name !== BOTH || o.value !== null), not: theirs, since: plan.ops };
  }

  let barKey = '';
  function bar() {
    const act_ = on() && M.level !== 'off' ? active() : [], says = on() ? barSays() : [], panelOpen = kit.panel?.() === 'people';
    const placed = doc.querySelector('[data-marble-do="show people"]');
    if (placed) { placed.setAttribute('data-marble-people-now', act_.map((p) => p.name).join(', ')); if (!act_.length) placed.removeAttribute('data-marble-people-now'); }
    const more = unseen && M.level !== 'off', chip = !placed && (act_.length || more || panelOpen);
    const key = JSON.stringify([says.map((s) => s.words ?? s), act_.map((p) => p.key), more, Boolean(chip)]);
    win.clearTimeout(bar.t);
    if (act_.length) bar.t = later(bar, 1000);
    if (key === barKey && labels.get('bar')?.node.isConnected === Boolean(says.length || chip)) { const l = labels.get('bar'); if (l) l.keep = true; return; }
    barKey = key;
    if (!says.length && !chip) { const l = labels.get('bar'); if (l) { L.drop(l.node); labels.delete('bar'); } return; }
    const l = label('bar', doc.body, key, (n) => {
      for (const s of says) {
        if (typeof s === 'string') { n.append(L.make('span', '', s)); continue; }
        const b = L.make('button', '', s.words); b.type = 'button';
        if (s.ops) looksAhead(b, s.ops, s.rel);
        b.addEventListener('click', s.press);
        n.append(b);
      }
      if (!chip) return;
      const b = L.make('button', 'chip'); b.type = 'button';
      for (const p of act_.slice(0, 3)) { const i = L.make('i', 'who', M.letterOf(p.name)); i.style.setProperty('--t', toneOf(p.rel)); b.append(i); }
      if (act_.length > 3) b.append(`and ${act_.length - 3} more`);
      if (!act_.length) { if (more) b.append(L.make('i', 'dot')); b.append(more ? 'Changes' : 'People'); }
      b.setAttribute('aria-label', act_.length ? `${act_.map((p) => p.name).join(', ')} changing this now. Show who and what.` : more ? 'Something changed that is not on the screen. Show it.' : 'Who else is changing this page');
      b.addEventListener('click', () => { unseen = false; barKey = ''; kit.people(); });
      n.append(b);
    }, 'lab bar');
    l.fixed = true;
    settle();
  }

  // ------------------------------------------------------- numbers that differ

  // In a version of your own a total can be another than everyone's. It says so.
  let compared = null;
  function compare() {
    win.clearTimeout(compared);
    if (!on() || !own()) { if (compare.shown) { compare.shown = null; for (const [k, l] of labels) if (k.startsWith('else ')) { L.drop(l.node); labels.delete(k); } } return; }
    compared = later(async () => {
      let ops;
      try { ops = await opsForEveryone(); } catch { return; }
      if (!own()) return;
      const B = V.copy().runAll(ops).draw(nowPage());
      const seen = new Set();
      for (const el of doc.querySelectorAll('[data-marble-calc] > [data-marble-drawn], output > [data-marble-drawn], [data-marble-field] > [data-marble-drawn]')) {
        const by = el.parentElement, id = by.getAttribute(ID), there = id ? [...(B.q(id)?.children ?? [])].find((c) => c.hasAttribute('data-marble-drawn')) : null;
        if (!there || there.textContent === el.textContent || by.closest(`[${BOTH}]`)?.contains(by) || !L.seen(by)) continue;
        const key = `else ${id}`; seen.add(key);
        label(key, by, there.textContent, (n) => { n.append(L.make('span', '', `Everyone sees ${there.textContent}`)); }, 'lab tiny');
      }
      for (const [k, l] of labels) if (k.startsWith('else ') && !seen.has(k)) { L.drop(l.node); labels.delete(k); }
      compare.shown = seen;
      settle();
    }, 350);
  }

  // ------------------------------------------------------------ the panel

  let reading = null;
  function read(d) { reading = d.id; kit.people(); }
  const el_ = (tag, props = {}, ...kids) => { const e = Object.assign(doc.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== undefined)); return e; };
  const press = (words, fn, props = {}) => { const b = el_('button', { type: 'button', textContent: words, ...props }); b.addEventListener('click', () => fn(b)); return b; };
  function toggle(words, small, is, fn) {
    const i = el_('input', { type: 'checkbox', checked: is });
    i.setAttribute('role', 'switch');
    i.addEventListener('change', () => fn(i.checked));
    return el_('label', { className: 'switch' }, el_('span', {}, words, el_('small', { textContent: small })), i);
  }
  async function panel(redraw) {
    if (!on()) return { title: 'Who is here', body: [el_('p', { className: 'hint', textContent: 'This page has no host that other people could be in.' })] };
    if (reading) {
      const d = state.drafts.find((x) => x.id === reading), seen_ = d ? await T().see(reading).catch(() => null) : null;
      if (seen_ && !seen_.gone && seen_.pieces.length) {
        const name = d.who || (d.by === 'person' ? 'Someone' : 'An agent'), rel = d.by === 'person' ? 'person' : 'agent';
        const rows = seen_.pieces.map((p) => { const li = el_('li', {}, el_('div', {}, el_('p', { textContent: p.what }))); const ops = async () => (await T().see(d.id, { pieces: [p.id] })).ops; const b = press('Take in', async () => { await act(() => T().take(d.id, { pieces: [p.id] })); redraw(); }); looksAhead(b, ops, rel); li.append(b); return li; });
        const all = press('Take in all', async () => { await act(() => T().take(d.id)); reading = null; redraw(); });
        looksAhead(all, async () => seen_.ops, rel);
        return { title: `${name}’s version`, body: [el_('ul', {}, ...rows)], foot: el_('div', { className: 'row foot' }, press('Leave the rest out', async () => { await act(() => T().leave(d.id)); reading = null; redraw(); }), all) };
      }
      reading = null;
    }
    const now_ = active(), mine = own();
    const folds = [...new Map([...people.values()].filter((p) => p.rel !== 'self').map((p) => [p.key, p])).values()];
    const line = (p, doing) => {
      const at = p.ids?.map(byId).find(Boolean);
      const b = M.folded.has(p.key) ? press('Show', () => { M.fold(p.key, false); redraw(); }) : press('Fold away', () => { M.fold(p.key, true); redraw(); });
      b.setAttribute('aria-label', `${M.folded.has(p.key) ? 'Show' : 'Fold away'} ${p.name}’s changes`);
      return el_('li', {}, el_('div', {}, el_('p', { textContent: p.name }), doing && at ? press(short(titled(at), 40) || 'Go there', () => { kit.closePanel(); at.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, { className: 'link' }) : el_('p', { className: 'when', textContent: M.folded.has(p.key) ? 'Folded away' : doing ? 'Changing this page' : 'Has this open' })), b);
    };
    const seg = el_('div', { className: 'seg' }); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Show other people’s changes');
    for (const [v, words] of [['all', 'As they happen'], ['near', 'Near me'], ['off', 'Never']]) { const b = press(words, () => { M.level = v; quietly('marble:people', v === 'all' ? null : v); if (v !== 'all') M.clear(); redraw(); soon(); }); b.setAttribute('aria-pressed', String(M.level === v)); seg.append(b); }
    const name = el_('input', { value: T().who ?? '', name: 'who', autocomplete: 'name', placeholder: 'Your name' }); name.setAttribute('aria-label', 'Your name'); name.addEventListener('change', () => T().name(name.value));
    return {
      title: now_.length ? `${now_.length === 1 ? 'One person is' : `${now_.length} people are`} changing this` : 'Who is here',
      body: [
        folds.length ? el_('ul', {}, ...now_.map((p) => line(p, true)), ...folds.filter((p) => !now_.some((x) => x.key === p.key)).map((p) => line(p, false))) : el_('p', { className: 'hint', textContent: 'Nobody else has this page open.' }),
        el_('p', { className: 'k', textContent: 'Show other people’s changes' }), seg,
        toggle('Keep my changes to myself', 'Until you share them. Everything else stays live.', mine?.kind === 'mine', (v) => act(async () => { if (v) await T().keepMine(); else await T().share(); redraw(); })),
        press(state.areas.some((a) => a.mine) ? 'Pick another part to work on' : 'Pick a part only you change', () => { kit.closePanel(); aim(true); }, { className: 'wide' }),
        el_('p', { className: 'k', textContent: 'Your changes are signed' }), name,
      ],
      foot: el_('div', { className: 'row foot' }, press('What has changed', () => kit.changes())),
    };
  }

  return {
    start, panel, soon, looksAhead, foresee, unsee, marks: M,
    aim, hold, read,
    get level() { return M.level; },
    // For a page or a test that asks what is drawn and what is offered.
    shown: () => ({ marks: M.shown(), labels: [...labels].map(([key, l]) => ({ key, words: l.node.innerText?.trim() ?? '', seen: l.node.style.visibility !== 'hidden' })), active: active().map((p) => p.name), unseen }),
    seen: () => { unseen = false; barKey = ''; bar(); },
    opsOf: answer, readBoth, everyones: opsForEveryone,
  };
}
