// Marble records in a page: the runtime a document carries so that its own
// look, whatever it is, files every change through the one contract in core.js.
//
// It draws only what is worked out (data-marble-calc, data-marble-show, bound
// controls, a rule's mark), always page-only, and wires five kinds of gesture:
// typing in a words field, a bound control, a data-marble-do button, a drag,
// and an app's own script calling marbleRecords.do(). Each is planned by core,
// applied, filed with the host and recorded as one undo step.
//
// With no host it still works on the page alone, and forgets on reload.

import { readModel, plan, listsInto, nowhere, breaksElsewhere, cannot, cannotPress, whereAsked, validate, display, calc, broken, holds, recordOf, collectionOf, table, titleOf, TYPES, CONTRACT, formatOutput, named, KIND_DEF, NUMERIC, formatWorked, listFor, ownerContainer, follows, fromFile, isListEl, isItemEl, isPartEl, kindOf, breaksTogether, SHOWS, holding, lockedNow, limitsOf, takesKind, actOf, asksTime, withRest, due, unstarted } from './core.js';
import { placer, whereAt } from './place.js';
import { carrier } from './carry.js';
import { fillAll } from './fill.js';
import { stepsOf, parsePlace, readSpan, saySpan, VERBS, labelOf, linkOn } from './decl.js';
import { PAGE_ONLY_ATTRS, RUNTIME_MARKERS, KIND_HELD, carriedItems } from './parts.js';
import { partsTools, isPartMarkup } from './tools.js';
import { selector } from './select.js';
import { fitter } from './fit.js';
import { easer } from './ease.js';
import { boxer } from './box.js';
import { typer } from './type.js';
import { mover } from './reflow.js';
import { planDeclare } from './shape.js';
import { panels } from './panels.js';
import { previewer } from './preview.js';
import { previewCSS, together } from './together.js';
import { linker } from './links.js';
import { filer } from './files.js';
import { schemeOf, toneOf } from './marks.js';
import { boundValue, drawLists, drawWorked, given, styleValues, recordsIn, showIn, markBroken, markCannot, markUnseen, offer, oneOfMany } from './drawing.js';

const PAGE_ONLY = PAGE_ONLY_ATTRS;
const WITH_OTHERS = new Set(['keep mine', 'share', 'use everyone’s', "use everyone's", 'pick an area']);

// Words on a button or a link are what it says: a press is a press, and no typing.
const inButton = (w, item) => { const b = w.closest('button, a[href], summary'); return Boolean(b) && (b === w || item.contains(b) || b === item); };

export function start(win = window) {
  // One runtime a page: a pasted part that brought another copy of it finds
  // this one already running.
  if (win.marbleRecords) return win.marbleRecords;
  const doc = win.document;
  let host = null; // window.marble once it is ready
  let model = null;
  let drawing = false;
  let queued = false;
  const listeners = new Set();
  const me = () => doc.body?.getAttribute('data-marble-me') || host?.who || host?.together?.who || null;

  // ------------------------------------------------------------ the host
  const local = {
    // No host: ops land on the page and nowhere else.
    id: (el) => el.getAttribute('data-marble-id'),
    byId: (id) => doc.querySelector(`[data-marble-id="${CSS.escape(id)}"]`),
    newId: () => 'l' + Math.random().toString(36).slice(2, 10),
    apply(op) { applyLocal(doc, op); },
    op() {},
    record() {},
    address(els) { for (const el of els) if (!el.getAttribute('data-marble-id')) el.setAttribute('data-marble-id', local.newId()); },
    pageOnly() {},
  };
  const H = () => host || local;
  const idOf = (el) => {
    let id = H().id(el);
    if (!id) { (H().address || H().ensureIds)?.call(H(), [el]); id = H().id(el); }
    if (!id) throw new Error('an element could not be given an id');
    return id;
  };
  const newId = () => (host?.newId ? host.newId() : local.newId());

  // Started on a page whose host is already ready (a paste brought the
  // runtime in), connect comes before the rest of start has run: the first
  // drawing waits for begin.
  // What cannot be done now looks it, unless the page says how it should.
  const plain = doc.createElement('style');
  plain.setAttribute('data-marble-transient', '');
  plain.textContent = ':where([data-marble-cannot]) { opacity: .45; cursor: not-allowed; } [data-marble-unseen]:not(#marble-none) { display: none !important; } :where(.marble-away) { display: block; font-size: .85em; opacity: .7; padding-top: .4em; }';
  (doc.head || doc.documentElement).appendChild(plain);

  // An item somebody wrote short (only its values) is written out from its template,
  // here and in the file. Each thing in it gets a name that comes from the item's own,
  // so two pages that do it at the same moment do the same.
  const unsaid = [];
  let short = true;
  function writeOut() {
    if (!short || !doc.body) return;
    short = false;
    const ops = [];
    fillAll(doc.body, { root: doc, each: {
      after(el, did) {
        const id = idOf(el); let n = 0;
        const name = (at) => { for (const c of at.children) { if (!c.getAttribute('data-marble-id')) c.setAttribute('data-marble-id', `${id}-f${(n += 1).toString(36)}`); name(c); if (c.localName === 'template' && c.content) name(c.content); } };
        name(el);
        for (const [k, value] of Object.entries(did.attrs)) ops.push({ type: 'setAttr', id, name: k, value });
        if (did.filled) ops.push({ type: 'setInner', id, html: el.innerHTML });
      },
    } });
    if (!ops.length) return;
    if (host) for (const op of ops) host.op(op, { immediate: true, note: 'Written out from its template' }); else unsaid.push(...ops);
  }

  let begun = false;
  function connect(m) {
    host = m;
    host.pageOnly?.(...PAGE_ONLY);
    for (const op of unsaid.splice(0)) host.op(op, { immediate: true, note: 'Written out from its template' });
    if (begun) { W.start(); refresh(); }
  }
  if (win.marble && win.marble.op) connect(win.marble);
  win.addEventListener('marble:ready', (e) => connect(e.detail || win.marble));

  // ------------------------------------------------------------ doing
  // One gesture: plan it, put it on the page, file it, and make it one undo step.
  function run(g, opts = {}) {
    const m = opts.model || readModel(doc, { me: me() });
    const p = planned(m, g, { why: opts.why || null, ...(opts.ctx || {}) });
    if (p.refused) { if (!opts.quiet) say(p.says, opts.el); return p; }
    if (!p.ops.length) return p;
    land(p, { ...opts, note: g.do === 'declare' ? p.what : noteOf(g), change: p.ops.length > 1 && !opts.coalesce ? newId() : undefined });
    for (const fn of listeners) { try { fn(p, g); } catch (e) { console.error(e); } }
    return p;
  }

  const planned = (m, g, ctx = {}) => (g.do === 'declare' ? planDeclare : plan)(m, g, { idOf, newId, me: me(), ...ctx });
  // What a list of changes calls a gesture that its ops alone do not say.
  const noteOf = (g) => (g.do === 'act' ? labelOf(g.act) + (g.record?.coll ? ` “${titleOf(g.record)}”` : '') : null);

  // Ops on the page, filed, and one step to undo.
  function land(p, opts = {}) {
    const skip = opts.skip || (() => false);
    viaEmbed(opts.el, () => {
      drawing = true;
      try {
        for (const op of p.ops) if (!skip(op)) H().apply(op);
        // What this is linked to on the page changes in the same step, and so does where
        // it is looking, as it does when the two are on two pages.
        const more = L ? L.stepHere() : null;
        if (more) p = { ...p, ops: [...p.ops, ...more.ops], undo: [...more.undo, ...p.undo] };
      } finally { drawing = false; }
      // On the way out it joins what the host hands over as the page goes; sent
      // on its own, it would be cut off with the page.
      for (const op of p.ops) H().op(op, { immediate: !opts.leaving, ...(opts.note ? { note: opts.note } : {}), ...(opts.change ? { change: opts.change } : {}) });
      if (!p.look) H().record({ redo: p.ops, undo: p.undo }, opts.coalesce ? { coalesce: true, turned: true } : undefined);
    });
    refresh();
    if (L?.away()) L.stepAway();
    R?.step();
    return p;
  }
  // Several gestures as one step: all of them, or none when one is refused.
  function runAll(gestures, opts = {}) {
    const m = opts.model || readModel(doc, { me: me() });
    const all = { ops: [], undo: [], refused: false };
    let count = 0, only = null;
    let added = null;
    const gone = new Set(), made = new Map(), list = [...gestures(m)], later = list.length > 1;
    for (const g of list) {
      // open=added: the item this press just made.
      if (g.values && added) for (const [k, v] of Object.entries(g.values)) if (v === 'added') g.values = { ...g.values, [k]: made.get((g.collection || g.record?.coll)?.schema?.fields.get(k)?.of) ?? added };
      const p = planned(m, g, { gone, together: true, later });
      if (p.added) { added = p.added.key || p.added.id; if (g.collection?.kind) made.set(g.collection.kind, added); }
      if (p.refused) { say(p.says, opts.el); return p; }
      all.ops.push(...p.ops); all.undo.unshift(...p.undo);
      count += 1; only = { g, p };
    }
    // Several steps: what starts or stamps elsewhere comes of all of them together.
    if (count > 1) { const more = withRest(m, all, { idOf, newId, me: me() }); all.ops = more.ops; all.undo = more.undo; }
    const no = later ? breaksTogether(m, all.ops) : only ? breaksElsewhere(m, only.g, only.p) : null;
    if (no) { say(no, opts.el); return { ops: [], undo: [], refused: true, says: no }; }
    if (all.ops.length) land(all, { ...opts, change: all.ops.length > 1 ? newId() : undefined });
    return all;
  }
  // Attributes on elements, as one step.
  function fileAttrs(list) {
    const p = { ops: [], undo: [] };
    for (const { el, name, value } of list) {
      const prior = el.hasAttribute(name) ? el.getAttribute(name) : null;
      if (prior === value) continue;
      const id = idOf(el);
      p.ops.push({ type: 'setAttr', id, name, value });
      p.undo.unshift({ type: 'setAttr', id, name, value: prior });
    }
    return p.ops.length ? land(p, { el: list[0].el }) : p;
  }
  // Changes to the page that are only for looking at: the watcher below does
  // not take them for someone's edit.
  function quiet(fn) {
    const was = drawing;
    // What changed the page just before this is still somebody's change.
    if (!was && observer) noticed(observer.takeRecords());
    drawing = true;
    try { return fn(); } finally { drawing = was; if (!was) observer?.takeRecords(); }
  }

  // Inside a block another editor keeps whole (a note's data-embed), a change
  // goes through that editor's door: it takes the block as written down, so
  // its next keystroke does not file the old block over this change.
  function viaEmbed(el, land) {
    const emb = el?.closest?.('[data-embed]');
    if (!emb) return land();
    const detail = { run: land, handled: false };
    emb.dispatchEvent(new CustomEvent('marble-embed', { bubbles: true, detail }));
    if (!detail.handled) land();
  }

  doc.addEventListener('marble:dropped', (e) => say(e.detail.reasons.includes('removed') ? 'Someone removed that while you were changing it, so your change was left out.' : 'Someone changed that while you were removing it, so it was kept.', null));
  function say(words, el) {
    const ev = new CustomEvent('marble:refused', { bubbles: true, cancelable: true, detail: { says: words } });
    (el || doc.body).dispatchEvent(ev);
    if (!ev.defaultPrevented) show(words);
  }
  function show(words) {
    let box = doc.querySelector('[data-marble-says]');
    if (!box) {
      box = doc.createElement('div');
      box.setAttribute('data-marble-transient', '');
      box.setAttribute('data-marble-says', '');
      box.setAttribute('role', 'status');
      box.className = 'marble-says';
      box.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);max-width:min(92vw,420px);padding:10px 14px;border-radius:10px;background:CanvasText;color:Canvas;font:14px/1.35 system-ui,sans-serif;z-index:2147483000;pointer-events:none;transition:opacity .2s';
      doc.body.appendChild(box);
    }
    box.textContent = words;
    box.style.opacity = '1';
    clearTimeout(show.t);
    show.t = setTimeout(() => { box.style.opacity = '0'; }, 3200);
  }

  // ------------------------------------------------------------ drawing
  // The next frame shows a change. On a page long enough that drawing it costs
  // more than a frame can spare, drawing between two keys would hold the second
  // one up, so while someone types it waits for a pause, and never for long.
  const SPARE = 8, PAUSE = 200, longest = () => Math.max(600, cost * 20);
  let cost = 0, waiting = null, since = 0;
  const now = () => (win.performance?.now ? win.performance.now() : Date.now());
  function schedule(typed = false) {
    if (typed && cost > SPARE && !queued) {
      if (!waiting) since = now();
      clearTimeout(waiting);
      waiting = setTimeout(refresh, Math.max(0, Math.min(PAUSE, since + longest() - now())));
      return;
    }
    if (queued) return;
    queued = true;
    (win.requestAnimationFrame || setTimeout)(() => { queued = false; refresh(); });
  }

  // Chromium keeps every space in a plain field. Firefox closes up the ones beside
  // the caret, also one somebody else has just typed there, unless it is told.
  let spaced = false;
  function keepSpaces() {
    if (spaced) return;
    spaced = true;
    const s = doc.createElement('style');
    s.setAttribute('data-marble-transient', '');
    s.textContent = ':where([contenteditable="plaintext-only"]) { white-space-collapse: preserve; }';
    (doc.head || doc.documentElement).append(s);
  }
  let waits = false;
  doc.addEventListener('focusout', () => { if (waits) schedule(); });
  function refresh() {
    const began = now();
    if (begun) R.changed();
    clearTimeout(waiting);
    waiting = null;
    drawing = true;
    try {
      writeOut();
      // What views show is drawn first, so that what is in them is read with the rest.
      ({ model, waits } = drawLists(() => readModel(doc, { me: me() })));
      const found = recordsIn(model), { all } = found;
      drawWorked(model, doc, found);
      for (const { el, rec, f } of model.binds) bindControl(el, rec, f, f.calc || !!lockedNow(model, rec, f) || isReadonly(rec) || !!(follows(rec.el, f.name) || fromFile(rec.coll, f.name)));

      // The first spelling's controls, looked for in each record only where there are any.
      const bound = doc.querySelector('[data-marble-bind]');
      for (const r of all) {
        const fields = r.coll.schema.fields;
        const readonly = isReadonly(r);
        // Bound controls show the value; a person's change goes back as a gesture.
        for (const el of bound ? r.el.querySelectorAll('[data-marble-bind]') : []) {
          if (recordOf(model, el) !== r) continue;
          const f = fields.get(el.getAttribute('data-marble-bind'));
          if (!f) continue;
          bindControl(el, r, f, readonly);
        }
        // Words fields take typing.
        for (const f of fields.values()) {
          if (TYPES[f.type] !== 'words') continue;
          const w = r.words[f.name];
          if (!w) continue;
          if (S?.locked) continue; // a selection is across it
          const want = readonly || lockedNow(model, r, f) || follows(r.el, f.name) || fromFile(r.coll, f.name) || w.hasAttribute('data-marble-readonly') || inButton(w, r.el) ? null : f.type === 'long-text' ? 'true' : 'plaintext-only';
          if (want && w.getAttribute('contenteditable') !== want) { keepSpaces(); w.setAttribute('contenteditable', want); w.setAttribute('spellcheck', f.type === 'code' ? 'false' : 'true'); }
          if (!want && w.hasAttribute('contenteditable')) w.removeAttribute('contenteditable');
          if (!w.__marbleTyping) wireTyping(w);
        }
        // Drag, where the collection asks for it.
        const draggable = !r.coll.v2 && r.coll.containers.some((c) => c.hasAttribute('data-marble-drag')) && !readonly;
        if (draggable && r.el.getAttribute('draggable') !== 'true') r.el.setAttribute('draggable', 'true');
        markBroken(model, r);
      }
      markCannot(model, doc);
      markUnseen(model);
      styleValues(model, doc, found);
      for (const c of model.list) if (!c.v2) for (const el of c.containers) if (el.hasAttribute('data-marble-drag') && !el.__marbleDrop) wireDrop(el);
      runKinds();
      drawHeld();
      F?.run();
      Y?.run();
      X?.run();
      M?.settle();
    } finally {
      drawing = false;
      observer?.takeRecords();
    }
    S?.refresh();
    P?.refresh();
    // A page that draws records its own way (a canvas, a second view) redraws on this.
    doc.dispatchEvent(new CustomEvent('marble:records', { detail: { model } }));
    cost = now() - began;
    tickOn();
    byTime();
  }

  // What time does: a clock nobody started, and what is done by itself when time
  // makes its test so. It is nobody's step to undo.
  let timing = false, opened = false;
  function byTime() {
    if (timing || !begun || !model || (host && host.canEdit === false)) return;
    timing = true;
    try {
      for (let n = 0; n < 20; n += 1) {
        const ops = (opened ? [] : unstarted(model)).concat(due(model, { idOf, newId, me: me() }).ops);
        opened = true;
        if (!ops.length) break;
        land({ ops, undo: [], look: true }, { change: ops.length > 1 ? newId() : undefined });
      }
    } catch (e) { console.error(e); } finally { timing = false; }
  }

  // Time goes on with nobody touching the page.
  let clock = 0;
  function tickOn() {
    clearTimeout(clock);
    const every = asksTime(model) * 1000;
    if (every && !globalThis.__dpNow) clock = setTimeout(() => { if (doc.visibilityState !== 'hidden' && !queued) tick(); tickOn(); }, every - (Date.now() % every) + 5);
  }
  function tick() {
    quiet(() => {
      ({ model } = drawLists(() => readModel(doc, { me: me() }), false));
      const found = recordsIn(model);
      drawWorked(model, doc, found);
      for (const { el, rec, f } of model.binds) if (f.runs) bindControl(el, rec, f, el.disabled);
      for (const r of found.all) markBroken(model, r);
      markCannot(model, doc);
      markUnseen(model);
      styleValues(model, doc, found);
    });
    byTime();
  }

  function isReadonly(r) {
    if (r.el.closest('[data-marble-readonly]')) return true;
    // A log's records are written by the runtime, never typed into.
    for (const c of model.list) if (c.schema.log && named(model, c.scope, c.schema.log) === r.coll) return true;
    return false;
  }

  // ------------------------------------------------------------ typing
  // Words typed and not yet filed go before the page does.
  let typingIn = null;
  doc.addEventListener('marble:elsewhere', () => typingIn?.(false, false, true));
  win.addEventListener('pagehide', () => typingIn?.(false, true), true);
  // A phone puts a page away for good without another word, so hidden counts too:
  // for words, and for a box that would otherwise wait to be stepped out of.
  let boxIn = null;
  win.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'hidden') { typingIn?.(false, true); boxIn?.(); } }, true);
  const asMarkup = (t) => { const x = doc.createElement('i'); x.textContent = t; return x.innerHTML; };
  const asText = (h) => { const x = doc.createElement('template'); x.innerHTML = h; return x.content.textContent; };
  const besideOf = new WeakMap();
  doc.addEventListener('marble:beside', (e) => { const w = doc.querySelector(`[data-marble-id="${win.CSS.escape(e.detail.id)}"]`); if (w) besideOf.get(w)?.(e.detail.turn); });
  function wireTyping(w) {
    w.__marbleTyping = true;
    // What the field held when the person came to it (where Esc and undo go),
    // and what was filed last, which a pause compares with.
    let baseline = null, filed = null, typed = false;
    let timer = null;
    const rich = () => w.getAttribute('contenteditable') === 'true';
    const read = () => (rich() ? w.innerHTML : w.textContent);
    const write = (s) => { if (rich()) w.innerHTML = s; else w.textContent = s; };
    const file = (final, leaving = false, midway = false) => {
      clearTimeout(timer);
      if (baseline === null || !typed) { if (final) baseline = null; return; }
      const m = readModel(doc, { me: me() });
      const r = recordOf(m, w);
      if (!r) return;
      const fname = w.getAttribute(r.coll.spelling === 'dpml' ? 'field' : 'data-marble-field');
      const f = r.coll.schema.fields.get(fname);
      if (!f) return;
      const now = read();
      if (now === filed) { if (final) { baseline = null; typed = false; } return; }
      const logged = !r.coll.parentRec && r.coll.schema.log;
      const began = win.performance.now();
      if (!final && logged) return; // a logged field files once, when the person is done
      r.values[fname] = filed; // the page as it was, for rules and the undo
      const id = idOf(w);
      const p = run({ do: 'set', record: r, field: fname, value: now, from: filed, since: baseline, markup: rich() }, {
        model: m,
        el: w,
        skip: (op) => (op.type === 'setText' || op.type === 'setInner') && op.id === id,
        ctx: {},
        coalesce: !logged,
        leaving,
        quiet: midway,
      });
      took = win.performance.now() - began;
      // Half a word may break a rule the whole of it keeps: said once they stop.
      if (p.refused && midway) { timer = setTimeout(() => file(false), 900); return; }
      if (p.refused) {
        // Take the words back: the rule said no.
        write(filed);
        if (final) { baseline = null; typed = false; }
        return;
      }
      filed = now;
      if (final) { baseline = null; typed = false; }
    };
    const come = () => { if (baseline === null) { baseline = filed = read(); typed = false; } };
    // Somebody else wrote in it meanwhile: what the person came to has that in it
    // now, so taking theirs back takes nothing else.
    besideOf.set(w, (turn) => {
      if (baseline === null) return;
      const told = (s) => (rich() ? (/<[a-z]/i.test(s) ? s : asMarkup(turn(asText(s)))) : turn(s));
      baseline = told(baseline); if (filed !== null) filed = told(filed);
    });
    w.addEventListener('focus', come);
    w.addEventListener('beforeinput', come);
    // Where other people can see it as it is written, it goes out while it is
    // written, no oftener than filing it leaves room for.
    let took = 0, first = 0;
    w.addEventListener('input', () => {
      typed = true; typingIn = file; clearTimeout(timer);
      if (!host?.together?.available || took > 60) { first = 0; timer = setTimeout(() => file(false), 900); if (took > 60) took *= 0.9; return; }
      const t = win.performance.now();
      if (!first) first = t;
      timer = setTimeout(() => { first = 0; file(false, false, true); }, Math.max(0, Math.max(40, took * 5) - (t - first)));
    });
    w.addEventListener('blur', () => { file(true); if (typingIn === file) typingIn = null; });
    w.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') {
        // One line is done; code and rich words go to the next line, which is
        // the same line break whatever browser made it.
        const m = readModel(doc, { me: me() }), r = recordOf(m, w);
        const type = r?.coll.schema.fields.get(w.getAttribute(r.coll.spelling === 'dpml' ? 'field' : 'data-marble-field'))?.type;
        e.preventDefault();
        if (type === 'code') newline(w); else if (rich()) doc.execCommand('insertLineBreak'); else w.blur();
      }
      if (e.key === 'Escape' && baseline !== null) { if (read() !== baseline) { write(baseline); typed = true; } w.blur(); }
    });
  }
  // A line break in code is the character itself: the words are kept as text.
  function newline(w) {
    const sel = win.getSelection();
    if (!sel.rangeCount) return;
    const r = sel.getRangeAt(0);
    r.deleteContents();
    // At the very end a browser draws the new line only when something follows it.
    const rest = r.cloneRange(); rest.selectNodeContents(w); rest.setStart(r.endContainer, r.endOffset);
    const n = doc.createTextNode(rest.toString() === '' && !w.textContent.endsWith('\n') ? '\n\n' : '\n');
    r.insertNode(n);
    r.setStart(n, 1); r.collapse(true);
    sel.removeAllRanges(); sel.addRange(r);
    w.dispatchEvent(new win.InputEvent('input', { bubbles: true, inputType: 'insertLineBreak' }));
  }

  // ------------------------------------------------------------ bound controls
  function bindControl(el, r, f, readonly) {
    const tag = el.localName;
    let v = boundValue(model, r, f);
    // A slider runs in seconds over a length of time.
    if (f.type === 'duration' && /^(?:range|number)$/.test(el.type)) v = v ? String(readSpan(v)) : v;
    else if (f.type === 'duration' && /^\d+(?:\.\d+)?$/.test(v ?? '')) v = saySpan(+v);
    // A range says what the control can go to, where the page has not.
    const lim = r.coll.v2 && tag === 'input' ? limitsOf(model, r, f) : f, mine = (k) => (el.getAttribute('data-marble-ranged') || '').split(' ').includes(k);
    for (const k of r.coll.v2 && tag === 'input' ? ['min', 'max', 'step'] : []) if (lim[k] !== null && lim[k] !== undefined && (!el.hasAttribute(k) || (f[`${k}By`] && mine(k)))) { const to = String(k === 'step' && f.type === 'time' ? lim[k] * 60 : lim[k]); if (el[k] !== to) el[k] = to; el.setAttribute('data-marble-ranged', [...new Set([...(el.getAttribute('data-marble-ranged') || '').split(' ').filter(Boolean), k])].join(' ')); }
    offer(model, el, f, r);
    // A control follows the file (an undo, another tab), except while someone
    // is in the middle of changing it: a number, a date or words half typed.
    const typing = doc.activeElement === el && el.__marbleWrote !== undefined && (el.value !== el.__marbleWrote || el.validity?.badInput);
    if (el.type === 'checkbox' || el.type === 'radio' || el.multiple) showIn(el, v, f);
    else if (!typing) { showIn(el, v); el.__marbleWrote = el.value; }
    el.disabled = !!readonly;
    if (el.__marbleBound) return;
    el.__marbleBound = true;
    const send = (away = false) => {
      const m = readModel(doc, { me: me() });
      const name = el.getAttribute('data-marble-bind') || el.getAttribute('data-marble-field');
      const rr = (!el.hasAttribute('data-marble-bind') && holding(m, el, parsePlace(name)?.name)) || recordOf(m, el);
      if (!rr) return;
      if (el.type === 'radio' && !el.checked) return;
      const value = el.type === 'checkbox' ? el.checked : el.multiple && el.localName === 'select' ? [...el.selectedOptions].map((o) => o.value).filter(Boolean) : el.value;
      const had = doc.activeElement === el, wrote = el.__marbleWrote;
      el.__marbleWrote = el.value; // it is said now, so the file's own form of it may take its place
      const p = run(oneOfMany(el, rr.coll.schema.fields.get(parsePlace(name)?.name)) ? { do: 'toggle', record: rr, field: parsePlace(name).name, value: el.getAttribute('value') } : { do: 'set', record: rr, field: name, value }, { model: m, el, quiet: away, leaving: away });
      // Nobody is there to be told no: it stays as they left it, and is asked again.
      if (p.refused && away) { el.__marbleWrote = wrote; return; }
      if (p.refused) schedule();
      if (had) keepFocus(el);
    };
    const away = () => { if (el.isConnected && el.value !== el.__marbleWrote && !el.validity?.badInput) send(true); };
    el.addEventListener('change', () => { if (boxIn === away) boxIn = null; send(); });
    if (el.localName === 'textarea' || (el.localName === 'input' && !/^(checkbox|radio|file)$/.test(el.type))) el.addEventListener('input', () => { boxIn = away; });
    if (el.localName === 'textarea' || (el.localName === 'input' && /^(text|search|email|url|tel)$/.test(el.type))) {
      // Words in a control file on change (blur or Enter), like any field. What only
      // says how the page looks, a search, is answered while it is typed.
      let soon = 0;
      if (f.look) el.addEventListener('input', (e) => { clearTimeout(soon); if (!e.isComposing) soon = setTimeout(() => { if (el.value !== el.__marbleWrote) send(); }, cost > SPARE ? 120 : 0); });
    }
  }

  // ------------------------------------------------------------ buttons
  let pressedAt = null;
  doc.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-marble-do]');
    if (!b || b.disabled) return;
    const words = b.getAttribute('data-marble-do').trim();
    const [verb, ...rest] = splitWords(words);
    const m = readModel(doc, { me: me() });
    const rec = recordOf(m, b);
    pressedAt = e.detail ? { x: e.clientX, y: e.clientY } : null;
    if (verb === 'undo') { host?.undo?.(); return; }
    if (verb === 'redo') { host?.redo?.(); return; }
    e.preventDefault();
    // What a person can say about their own changes, from a button of the page's.
    if (WITH_OTHERS.has(words) && !rec?.coll.schema.acts?.has(verb)) { if (!host?.together?.available) say('This page has no host that other people could be in.', b); else if (words === 'pick an area') W.aim(); else { const T = host.together; (words === 'keep mine' ? T.keepMine() : words === 'share' ? T.share() : T.state.own ? T.drop() : T.letGo()).catch((x) => say(`${x.message}.`, b)); } return; }
    if (verb === 'show' && SHOWS.includes(rest[0]) && !rec?.coll.schema.acts?.has('show')) { if (rest[0] === 'changes') P.changes(); else if (rest[0] === 'people') { W.seen(); P.people(); } else P.fields(b); return; }
    const values = pairs(rest, m);
    if (rec?.coll.v2 || (verb === 'add' && rest[0] && !rest[0].includes('='))) return press2(b, m, rec);
    if (verb === 'add') {
      const name = b.getAttribute('data-marble-in');
      const coll = name ? named(m, b, name) : collectionOf(m, b) || rec?.coll;
      if (!coll) return say(`there is no collection to add to`, b);
      const container = b.closest('[data-marble-records]') && collectionOf(m, b) === coll ? b.closest('[data-marble-records]') : null;
      const p = run({ do: 'add', collection: coll, values, container }, { model: m, el: b });
      if (p.added) focusNew(p.added.id);
      return;
    }
    if (!rec) return say(`"${words}" needs to sit inside a record`, b);
    if (verb === 'remove') return run({ do: 'remove', record: rec }, { model: m, el: b });
    if (verb === 'set') {
      const entries = Object.entries(values);
      if (entries.length === 1) return run({ do: 'set', record: rec, field: entries[0][0], value: entries[0][1] }, { model: m, el: b });
      return run({ do: 'move', record: rec, set: values }, { model: m, el: b });
    }
    if (verb === 'toggle') return run({ do: 'toggle', record: rec, field: rest[0] }, { model: m, el: b });
    if (verb === 'move') {
      const sibs = rec.coll.records.filter((x) => x.el.parentElement === rec.el.parentElement);
      const i = sibs.indexOf(rec);
      if (rest[0] === 'up' && i > 0) return run({ do: 'move', record: rec, before: sibs[i - 1] }, { model: m, el: b });
      if (rest[0] === 'down' && i < sibs.length - 1) return run({ do: 'move', record: rec, before: sibs[i + 2] || null, container: rec.el.parentElement }, { model: m, el: b });
      return;
    }
    say(`"${verb}" is not something a button can do (add, remove, set, toggle, move up, move down, undo, redo)`, b);
  });

  // A button in the second language: a gesture, or an act its part declares.
  // A button that moved its own part keeps the keyboard, so it can be pressed again.
  function press2(b, m, rec) {
    const had = doc.activeElement === b, p = pressed2(b, m, rec);
    if (had && !p?.added) keepFocus(b);
    return p;
  }
  const keepFocus = (el) => { if (el.isConnected && doc.activeElement !== el && !el.disabled) el.focus({ preventScroll: true }); };
  function pressed2(b, m, rec) {
    const steps = stepsOf(b.getAttribute('data-marble-do')), g = steps[0];
    const no = cannotPress(m, b);
    if (no) return say(no, b);
    if (steps.length > 1 || g.many || (g.verb === 'set' && Object.keys(g.values).some((k) => holding(m, b, k) !== holding(m, b, Object.keys(g.values)[0])))) return pressMany(b, m, steps);
    const at = { model: m, el: b };
    if (VERBS.has(g.verb) ? ['set', 'toggle', 'cycle'].includes(g.verb) : rec) {
      // A name that is not this part's own is that of a part around it.
      const name = g.verb === 'set' ? Object.keys(g.values)[0] : g.args[0] || Object.keys(g.values)[0];
      rec = (VERBS.has(g.verb) ? name && holding(m, b, name) : holding(m, b, g.verb, (r) => !!actOf(r, g.verb))) || rec;
    }
    const into = g.verb === 'add' && g.list ? listFor(m, b, g.list) : rec?.coll;
    const values = given(m, b, whereAt(m, b, g.values, into, g.verb === 'add' ? null : rec, pressedAt), into);
    if (g.verb === 'add') {
      const coll = g.list ? listFor(m, b, g.list) : rec?.coll;
      if (!coll?.containers?.length || coll.single) return say(g.list ? `There is no list called ${g.list} here.` : 'This button does not say which list it adds to.', b);
      const container = ownerContainer(b);
      const p = run({ do: 'add', collection: coll, values, container: container && coll.containers.includes(container) ? container : null, ...(g.kind ? { kind: g.kind } : {}) }, at);
      if (p.added) focusNew(p.added.id);
      return p;
    }
    if (!rec) return say('This button needs to sit inside the part it changes.', b);
    if (!VERBS.has(g.verb)) {
      if (rec.coll.schema.acts?.has(g.verb)) return run({ do: 'act', record: rec, act: g.verb }, at);
      return say(`Nothing here does “${g.verb}”.`, b);
    }
    if (g.verb === 'set') return run({ do: 'set', record: rec, values }, at);
    if (g.verb === 'cycle') return run({ do: 'cycle', record: rec, field: g.args[0], through: g.args.slice(1) }, at);
    if (g.verb === 'toggle') return run(g.args[0] ? { do: 'toggle', record: rec, field: g.args[0] } : { do: 'toggle', record: rec, field: Object.keys(values)[0], value: Object.values(values)[0] }, at);
    if (g.verb === 'move') return run({ do: g.args[0] === 'up' ? 'up' : 'down', record: rec }, at);
    return run({ do: g.verb, record: rec }, at); // remove, up, down
  }

  // Several steps in one press land together and are taken back together.
  function pressMany(b, m, steps) {
    const gestures = [];
    for (const g of steps) {
      if (g.many) {
        const coll = listFor(m, b, g.many.list) || named(m, recordOf(m, b)?.coll.scope || null, g.many.list);
        if (!coll) return say(`There is no list called ${g.many.list} here.`, b);
        gestures.push({ do: 'each', collection: coll, by: recordOf(m, b), where: g.many.where ? whereAsked(m, b, coll, g.many.where) : null, ...(g.many.remove ? { remove: true } : g.many.toggle ? { toggle: g.many.toggle } : { values: given(m, b, g.many.values, coll) }) });
        continue;
      }
      if (g.verb === 'add' && g.list?.includes('.')) {
        const into = listsInto(m, recordOf(m, b), g.list, b);
        if (!into?.length) return say(nowhere(m, recordOf(m, b), g.list, b) || `There is no list called ${g.list} here.`, b);
        for (const { to } of into) gestures.push({ do: 'add', collection: to, values: given(m, b, whereAt(m, b, g.values, to, null, pressedAt), to), ...(g.kind ? { kind: g.kind } : {}) });
        continue;
      }
      if (g.verb === 'add') { const coll = listFor(m, b, g.list); if (!coll?.containers?.length) return say(`There is no list called ${g.list} here.`, b); gestures.push({ do: 'add', collection: coll, values: given(m, b, whereAt(m, b, g.values, coll, null, pressedAt), coll), ...(g.kind ? { kind: g.kind } : {}) }); continue; }
      if (g.verb === 'set') {
        const by = new Map();
        for (const [k, v] of Object.entries(g.values)) { const r = holding(m, b, k); if (!r) return say(`Nothing here is called ${k}.`, b); if (!by.has(r)) by.set(r, {}); by.get(r)[k] = v; }
        for (const [r, values] of by) gestures.push({ do: 'set', record: r, values: given(m, b, whereAt(m, b, values, r.coll, r, pressedAt), r.coll) });
        continue;
      }
      if (g.verb === 'toggle' && !g.args.length && Object.keys(g.values).length) { const [k] = Object.keys(g.values), r = holding(m, b, k); if (!r) return say(`Nothing here is called ${k}.`, b); gestures.push({ do: 'toggle', record: r, field: k, value: given(m, b, g.values, r.coll)[k] }); continue; }
      const r = VERBS.has(g.verb) ? (g.args[0] && g.verb !== 'move' ? holding(m, b, g.args[0]) : recordOf(m, b)) : holding(m, b, g.verb, (x) => !!actOf(x, g.verb));
      if (!r) return say('This button needs to sit inside the part it changes.', b);
      gestures.push(!VERBS.has(g.verb) ? { do: 'act', record: r, act: g.verb } : g.verb === 'move' ? { do: g.args[0] === 'up' ? 'up' : 'down', record: r } : { do: g.verb, record: r, field: g.args[0], ...(g.verb === 'cycle' ? { through: g.args.slice(1) } : {}) });
    }
    return runAll(() => gestures, { el: b, model: m });
  }

  // A new record opens on its first words field, to type into.
  function focusNew(id) {
    S.clear();
    refresh();
    const el = doc.querySelector(`[data-marble-id="${CSS.escape(id)}"]`);
    const w = el && [...el.querySelectorAll('[contenteditable]')][0];
    if (w) w.focus();
  }

  // ------------------------------------------------------------ drag
  let dragging = null;
  doc.addEventListener('dragstart', (e) => {
    const el = e.target.closest?.('[data-marble-record][draggable="true"], dp-item[draggable="true"]');
    if (!el) return;
    dragging = el;
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', el.getAttribute('data-marble-id') || ''); } catch { /* */ }
  });
  doc.addEventListener('dragend', () => { dragging = null; });
  function wireDrop(container) {
    container.__marbleDrop = true;
    container.addEventListener('dragover', (e) => { if (dragging) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } });
    container.addEventListener('drop', (e) => {
      if (!dragging) return;
      e.preventDefault();
      const m = readModel(doc, { me: me() });
      const rec = recordOf(m, dragging);
      if (!rec) return;
      const over = e.target.closest?.('[data-marble-record], dp-item');
      let before = null;
      if (over && over !== dragging && container.contains(over)) {
        const box = over.getBoundingClientRect();
        const after = e.clientY > box.top + box.height / 2;
        const r2 = recordOf(m, over);
        const sibs = rec.coll.records.filter((x) => x.el.parentElement === container && x !== rec);
        before = after ? sibs[sibs.indexOf(r2) + 1] || null : r2;
      }
      run({ do: 'move', record: rec, before, container }, { model: m, el: container });
      dragging = null;
    });
  }

  // ------------------------------------------------------------ kinds
  // A kind is a script kept in the file by name and version
  // (<script type="marble/kind" data-marble-defines="loop@1">) that draws
  // every element with data-marble-kind="loop@1". It is handed that element
  // and a `part`, and keeps four rules, so anything made with it can still
  // be copied at any level: its state lives on elements (part.set files it);
  // it works only inside the element it is handed (what it draws goes in
  // part.layer(), which the file never holds); it is registered by name and
  // version, so every copy on a page shares one; and what it reads from
  // outside that element comes through the part's own worked-out fields.
  const kinds = new Map();
  const running = new Set();
  function partFor(el) {
    const handlers = new Set();
    const holder = () => recordOf(model || readModel(doc, { me: me() }), el);
    const typed = (r, name) => {
      const f = r?.coll.schema.fields.get(name);
      if (!r || !f) return null;
      if (f.calc) { try { return calc(model, f.ast, r); } catch { return null; } }
      const v = r.values[name];
      if (f.type === 'toggle') return v !== null;
      if (v === null || v === undefined) return null;
      return NUMERIC.has(f.type) ? +v : v;
    };
    const api = {
      root: el,
      get: (name) => typed(holder(), name),
      values: () => { const r = holder(); return r ? Object.fromEntries([...r.coll.schema.fields.keys()].map((k) => [k, typed(r, k)])) : {}; },
      set: (name, value) => { const r = holder(); if (!r) throw new Error('this element keeps no values of its own (no schema in its part)'); return run({ do: 'set', record: r, field: name, value }, { el }); },
      toggle: (name) => { const r = holder(); return r ? run({ do: 'toggle', record: r, field: name }, { el }) : null; },
      calc: (expr) => { try { return calc(model, expr, holder(), null, el); } catch { return null; } },
      on: (fn) => { handlers.add(fn); try { fn(api); } catch (e) { console.error(e); } return () => handlers.delete(fn); },
      // Where the kind draws: a child the file never holds.
      layer: (tag = 'div') => {
        let l = [...el.children].find((c) => c.hasAttribute('data-marble-layer'));
        if (!l) { l = doc.createElement(tag); l.setAttribute('data-marble-transient', ''); l.setAttribute('data-marble-layer', ''); el.appendChild(l); }
        return l;
      },
    };
    return { el, api, handlers };
  }
  function runKinds() {
    for (const s of doc.querySelectorAll(KIND_DEF)) {
      const k = s.getAttribute('data-marble-defines');
      if (kinds.has(k)) continue;
      try { kinds.set(k, new Function('part', 'root', s.textContent)); } catch (e) { console.error(`[marble records] the kind "${k}" does not read: ${e.message}`); kinds.set(k, null); }
    }
    for (const inst of [...running]) if (!inst.el.isConnected) running.delete(inst);
    for (const el of doc.querySelectorAll('[data-marble-kind]')) {
      if (el.__marbleKind || el.closest('[data-marble-transient]')) continue;
      const fn = kinds.get(el.getAttribute('data-marble-kind'));
      if (!fn) continue;
      const inst = partFor(el);
      el.__marbleKind = inst;
      running.add(inst);
      try { fn(inst.api, el); } catch (e) { console.error(`[marble records] the kind "${el.getAttribute('data-marble-kind')}":`, e); }
    }
    for (const inst of running) for (const fn of inst.handlers) { try { fn(inst.api); } catch (e) { console.error(e); } }
  }

  // ------------------------------------------------------------ copy and paste
  // Any element can be copied: what it leans on comes with it or is settled
  // (parts.js), and its look comes with it (look.js). Pick one with ⌥-click
  // (or select all of its words) and copy; paste it into any place marked
  // data-marble-paste, here or in another page that carries this runtime.
  // ---- copy and paste: tools.js, with this runtime's host (or the page alone)
  const T = partsTools(win, { host: () => H() });
  const ownPolicy = T.ownPolicy;
  const copyPart = (el, opts = {}) => T.copy(el, opts);
  async function pastePart(html, at = {}) {
    const parent = at.parent || doc.body;
    const p = await T.paste(html, { ...at, parent });
    if (p.refused) { say(p.says, parent); return p; }
    if (p.trust === 'check' && p.safety.stripped) say(`Pasted. ${p.safety.stripped === 1 ? 'One thing' : `${p.safety.stripped} things`} in it would have run by itself, so ${p.safety.stripped === 1 ? 'it was' : 'they were'} left out.`, parent);
    refresh();
    return p;
  }
  // A part that came with a script it has not been allowed to run says so on
  // itself, page-only, with the one press that allows it. Allowing is a change
  // to the file (the held script becomes a kind again), so it is one undo
  // step and it is still allowed after a reload.
  const HELD_ATTRS = ['data-marble-held-run', 'data-marble-held-on'];
  function heldIn(part) {
    const kindsHeld = [...part.querySelectorAll(KIND_HELD)].map((s) => s.getAttribute('data-marble-defines'));
    const briefs = [part, ...part.querySelectorAll('[data-marble-held-run]')].filter((e) => e.hasAttribute('data-marble-held-run')).map((e) => e.getAttribute('data-marble-held-run'));
    return { kindsHeld, agents: briefs.length, briefs };
  }
  function allowPart(part) {
    const ops = [], undo = [];
    for (const s of part.querySelectorAll(KIND_HELD)) { const id = idOf(s); ops.push({ type: 'setAttr', id, name: 'type', value: 'marble/kind' }); undo.unshift({ type: 'setAttr', id, name: 'type', value: 'marble/kind-held' }); }
    for (const e of [part, ...part.querySelectorAll(HELD_ATTRS.map((a) => `[${a}]`).join(','))]) {
      for (const a of HELD_ATTRS) {
        if (!e.hasAttribute(a)) continue;
        const id = idOf(e), v = e.getAttribute(a), to = a.replace('data-marble-held-', 'data-marble-');
        ops.push({ type: 'setAttr', id, name: to, value: v }, { type: 'setAttr', id, name: a, value: null });
        undo.unshift({ type: 'setAttr', id, name: a, value: v }, { type: 'setAttr', id, name: to, value: null });
      }
    }
    if (!ops.length) return { ops: [] };
    viaEmbed(part, () => {
      drawing = true;
      try { for (const op of ops) H().apply(op); } finally { drawing = false; }
      for (const op of ops) H().op(op, { immediate: true });
      H().record({ redo: ops, undo });
    });
    refresh();
    return { ops, undo };
  }
  const notNow = new WeakSet();
  function drawHeld() {
    const parts = new Set();
    for (const s of doc.querySelectorAll(KIND_HELD)) { const p = s.closest('[data-marble-part]'); if (p) parts.add(p); }
    for (const e of doc.querySelectorAll('[data-marble-held-run]')) { const p = e.closest('[data-marble-part]'); if (p) parts.add(p); }
    for (const n of doc.querySelectorAll('[data-marble-held-notice]')) if (!parts.has(n.parentElement) || notNow.has(n.parentElement)) n.remove();
    for (const p of parts) {
      if (notNow.has(p) || [...p.children].some((c) => c.hasAttribute('data-marble-held-notice'))) continue;
      const { kindsHeld, agents, briefs } = heldIn(p);
      // An agent's brief is words someone else wrote for an agent of yours: show them.
      const brief = (t) => `“${t.length > 90 ? `${t.slice(0, 88)}…` : t}”`;
      const line = linkOn(p).find((l) => l.id || l.page), from = p.getAttribute('data-marble-copied-from') || (line ? `${line.page || ''}#${line.id || ''}` : null);
      const what = [kindsHeld.length ? (kindsHeld.length === 1 ? `a script (${kindsHeld[0]})` : `${kindsHeld.length} scripts`) : '', agents ? (agents === 1 ? `a button that starts an agent, asking it: ${brief(briefs[0])}` : `${agents} buttons that start agents`) : ''].filter(Boolean).join(' and ');
      const box = doc.createElement('div');
      box.setAttribute('data-marble-transient', '');
      box.setAttribute('data-marble-held-notice', '');
      box.setAttribute('role', 'note');
      box.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 8px;padding:8px 10px;border:1px solid color-mix(in srgb, CanvasText 18%, transparent);border-radius:8px;background:Canvas;color:CanvasText;font:13px/1.4 system-ui,sans-serif';
      const words = doc.createElement('span');
      words.style.cssText = 'flex:1 1 16em';
      words.textContent = `This part came${from ? ` from ${from.split('#')[0] || 'another page'}` : ''} with ${what}. Its words and values are here; nothing in it runs until you allow it.`;
      const allow = doc.createElement('button');
      allow.type = 'button';
      allow.textContent = kindsHeld.length && agents ? 'Allow them' : kindsHeld.length ? 'Allow the script' : 'Allow the button';
      allow.addEventListener('click', (e) => { e.preventDefault(); allowPart(p); });
      const later = doc.createElement('button');
      later.type = 'button';
      later.textContent = 'Not now';
      later.addEventListener('click', (e) => { e.preventDefault(); notNow.add(p); box.remove(); });
      for (const b of [allow, later]) b.style.cssText = 'font:inherit;padding:3px 10px;border-radius:999px;border:1px solid color-mix(in srgb, CanvasText 25%, transparent);background:transparent;color:inherit;cursor:pointer';
      box.append(words, allow, later);
      p.insertBefore(box, p.firstChild);
    }
  }


  // ⌥-click picks the element under the pointer; Esc lets go.
  let picked = null;
  let ring = null;
  function pick(el) {
    picked = el;
    if (!ring) {
      ring = doc.createElement('div');
      ring.setAttribute('data-marble-transient', '');
      ring.style.cssText = 'position:fixed;pointer-events:none;z-index:2147482000;border-radius:6px;box-shadow:0 0 0 2px Highlight;transition:all .12s';
      doc.body.appendChild(ring);
    }
    if (!el) { ring.style.opacity = '0'; return; }
    const b = el.getBoundingClientRect();
    Object.assign(ring.style, { opacity: '1', left: `${b.left - 3}px`, top: `${b.top - 3}px`, width: `${b.width + 6}px`, height: `${b.height + 6}px` });
  }
  doc.addEventListener('click', (e) => {
    if (!e.altKey || !e.target.closest || S.active()) return;
    const el = e.target.closest('body *');
    if (!el || el.closest('[data-marble-transient]')) return;
    e.preventDefault();
    e.stopPropagation();
    pick(el === picked && el.parentElement !== doc.body ? el.parentElement : el);
  }, true);
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && picked) pick(null); });

  // ------------------------------------------------------------ one thing's past
  // With one thing selected, alt Z makes it what it was a version ago and
  // alt shift Z brings it forward again; nothing else on the page moves. The
  // walk lasts until something else changes the thing. Each step is an edit
  // like any other, so ordinary undo takes it back.
  let walk = null, stepping = false;
  const asSaved = (el) => win.marble.source.outer(el);
  async function step(back) {
    if (stepping) return;
    if (!win.marble?.versions) return show('Earlier versions of one thing are not kept here.');
    const els = S.els();
    if (els.length !== 1) return show(els.length ? 'Select one thing to take it back on its own.' : 'Select something first.');
    const id = idOf(els[0]);
    if (!id) return;
    stepping = true;
    try {
      if (!walk || walk.id !== id || walk.html !== asSaved(els[0])) {
        if (!back) return show('This is the newest version of it.');
        walk = { id, list: await win.marble.versions(id), at: 0, forward: [] };
      }
      if (back) {
        const v = walk.list[walk.at + 1];
        if (!v) { walk.html = asSaved(els[0]); return show('No earlier version of it is kept.'); }
        const p = await win.marble.rewind(id, v.sha);
        walk.forward.push(p); walk.at++;
      } else {
        const p = walk.forward.pop();
        if (!p) { walk.html = asSaved(els[0]); return show('This is the newest version of it.'); }
        for (const op of p.undo) { win.marble.apply(op); win.marble.op(op); }
        if (p.undo.length) win.marble.record({ redo: p.undo, undo: p.ops });
        walk.at--;
      }
      refresh();
      const now = win.marble.byId(id);
      walk.html = now && asSaved(now);
      if (now) S.set(now);
      show(`${walk.at ? 'As it was' : 'The newest version'}, ${changedWhen(walk.list[walk.at])}`);
    } catch (err) { walk = null; show(`It could not go back: ${err.message}.`); } finally { stepping = false; }
  }
  function changedWhen({ t, by }) {
    const d = new Date(t), today = d.toDateString() === new Date().toDateString();
    const when = new Intl.DateTimeFormat(undefined, today ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' }).format(d);
    const who = by.map((b) => (b === 'person' ? 'by hand' : b === 'outside' ? 'outside this page' : `by ${b.replace(/^(agent|person):/, '')}`));
    return `${who.length ? 'changed' : 'first seen'} ${today ? 'at' : 'on'} ${when}${who.length ? ` ${who.join(' and ')}` : ''}.`;
  }
  doc.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyZ' || !e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented || !S.active() || !S.get()) return;
    e.preventDefault();
    step(!e.shiftKey);
  });
  win.addEventListener('scroll', () => { if (picked) pick(picked); }, { passive: true, capture: true });

  // The whole words of one element that holds Marble markers, selected.
  function selectedWhole() {
    const sel = win.getSelection?.();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    let el = range.commonAncestorContainer;
    if (el.nodeType !== 1) el = el.parentElement;
    const words = range.toString().replace(/\s+/g, ' ').trim();
    if (!el || !words || el.textContent.replace(/\s+/g, ' ').trim() !== words) return null;
    if (el === doc.body || el.closest('[data-marble-paste]') === el) return null;
    return el.matches(RUNTIME_MARKERS) || el.querySelector(RUNTIME_MARKERS) ? el : null;
  }
  // What a copy takes: the thing picked, the things a selection holds whole,
  // or the element whose words are all selected. Half of a thing is letters,
  // and copies as letters.
  function toCopy() {
    if (picked) return picked;
    const d = S.get();
    if (!d) return S.active() ? null : selectedWhole();
    if (!S.clean()) return null;
    if (d.whole) return d.level === 'page' ? null : d.element.matches('[data-marble-part], [data-marble-field], [data-marble-do]') || d.element.querySelector(RUNTIME_MARKERS) ? d.element : null;
    const els = S.els();
    if (els.length && els.every(isItemEl) && new Set(els.map((x) => ownerContainer(x)?.getAttribute('data-marble-field'))).size === 1) return els;
    // Several pieces of one part: the smallest thing that holds them all.
    return els.length && els.length === d.element.children.length ? d.element : null;
  }
  doc.addEventListener('copy', (e) => {
    if (e.target.closest?.('input, textarea')) return;
    const el = toCopy();
    if (!el) return;
    const out = copyPart(el);
    e.clipboardData.setData('text/plain', out.html);
    e.clipboardData.setData('text/html', out.html);
    e.preventDefault();
    if (picked) pick(null);
  });
  doc.addEventListener('paste', (e) => {
    // Another handler took it (a note, a chat box), or it is page-only chrome.
    if (e.defaultPrevented || e.target.closest?.('[data-marble-transient]') || e.target.getRootNode?.() !== doc) return;
    const markup = [e.clipboardData.getData('text/plain'), (e.clipboardData.getData('text/html').match(/<!--StartFragment-->([\s\S]*)<!--EndFragment-->/) || [])[1], e.clipboardData.getData('text/html').replace(/^\s*<meta[^>]*>/i, '')].find((s) => isPartMarkup(s));
    if (!markup || e.target.closest?.('input, textarea')) return;
    if (S.active() || /data-marble-part="[^"]*\{/.test(markup)) { e.preventDefault(); const to = whereTo(markup, e.target); S.clear(); pastePart(markup.trim(), to).then((p) => { if (p && !p.refused) landed(p); }); return; }
    // The place the caret is in, or the page's one place that takes parts.
    const at = win.getSelection?.()?.anchorNode;
    const atEl = at && (at.nodeType === 1 ? at : at.parentElement);
    const places = doc.querySelectorAll('[data-marble-paste]');
    const place = e.target.closest?.('[data-marble-paste]') || atEl?.closest?.('[data-marble-paste]') || (places.length === 1 ? places[0] : null);
    if (!place) return;
    const html = markup;
    e.preventDefault();
    // After the block the caret is in, or at the end.
    let before = null;
    const sel = win.getSelection?.();
    let n = sel?.rangeCount ? sel.getRangeAt(0).startContainer : null;
    if (n && n.nodeType !== 1) n = n.parentElement;
    while (n && n.parentElement !== place) n = n.parentElement;
    if (n) { before = n.nextElementSibling; while (before && !before.getAttribute('data-marble-id')) before = before.nextElementSibling; }
    pastePart(html.trim(), { parent: place, before });
  });

  // Where a pasted part goes on a page of parts: into the list that holds its
  // kind, after the item the selection or the caret is in; failing that, after
  // the part they are in; failing that, at the end of the page.
  function whereTo(html, target) {
    const t = doc.createElement('template');
    t.innerHTML = html.trim();
    const root = t.content.firstElementChild;
    if (!root) return { parent: doc.querySelector('[data-marble-paste]') || doc.body };
    // Several items copied together come in a list of their own, and a table's
    // row in a table: what matters is the kind they hold.
    const inner = carriedItems(root);
    const mine = inner?.length ? kindOf(inner[0]) : kindOf(root);
    const kinds = new Set([kindOf(root), ...[...root.querySelectorAll('[data-marble-part]')].map(kindOf)].filter(Boolean));
    const m = readModel(doc, { me: me() });
    const a = win.getSelection?.()?.anchorNode;
    const near = S.els().at(-1) || (a && (a.nodeType === 1 ? a : a.parentElement)) || (target?.nodeType === 1 ? target : null);
    const nextTo = (el) => { let n = el.nextElementSibling; while (n && !n.getAttribute('data-marble-id')) n = n.nextElementSibling; return n; };
    for (let n = near; n && n !== doc.body; n = n.parentElement) {
      if (mine && isItemEl(n) && takesKind(recordOf(m, n)?.coll, mine)) return { parent: ownerContainer(n), before: nextTo(n) };
      if (isListEl(n) && collectionOf(m, n)?.kind && [...kinds].some((k) => takesKind(collectionOf(m, n), k))) return { parent: n };
    }
    const lists = [...doc.querySelectorAll('[data-marble-field]')].filter((l) => isListEl(l) && !l.closest('[data-marble-transient]') && mine && takesKind(collectionOf(m, l), mine));
    const around = near?.closest?.('[data-marble-part]');
    const here = lists.filter((l) => !around || around.contains(l) || l.contains(near));
    if (here.length === 1 || (here.length && new Set(here.map((l) => collectionOf(m, l))).size === 1)) return { parent: here[0] };
    for (let n = near; n && n !== doc.body; n = n.parentElement) { if (n.hasAttribute('data-marble-paste')) return { parent: n }; if (isPartEl(n) && n.parentElement) return { parent: n.parentElement, before: nextTo(n) }; }
    const place = doc.querySelector('[data-marble-paste]') || doc.querySelector('main:not([data-marble-part])') || doc.body;
    return { parent: place, before: place === doc.body ? [...doc.body.children].find((c) => c.localName === 'script' && c.getAttribute('data-marble-id')) || null : null };
  }
  function landed(p) {
    const el = doc.querySelector(`[data-marble-id="${CSS.escape(p.id)}"]`);
    if (!el) return;
    S.set(el);
    el.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }

  // ------------------------------------------------------------ watching
  // Undo, another tab, an agent's ops: whatever changed the page, draw again.
  const observer = typeof MutationObserver !== 'undefined' ? new MutationObserver((list) => { if (!drawing) noticed(list); }) : null;
  function noticed(list) {
    for (const m of list) {
      const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (!t) continue;
      if (t.closest('[data-marble-transient]')) continue;
      if (!short && m.type === 'childList') short = [...m.addedNodes].some((x) => x.nodeType === 1 && (x.hasAttribute('data-marble-part') || x.querySelector('[data-marble-part]')));
      if (m.type === 'attributes' && PAGE_ONLY.includes(m.attributeName)) continue;
      // Letters going into the field that has the caret, and nothing else.
      const field = doc.activeElement;
      if (field?.isContentEditable && field !== doc.body && list.every((x) => x.type !== 'attributes' && field.contains(x.target))) { schedule(true); return; }
      schedule();
      if (begun) catchUp();
      return;
    }
  }
  // ---- selecting, fitting and moving, on a page of declared parts
  const kit = {
    doc, win, quiet, say, idOf,
    model: () => (model && !waiting && !queued ? model : (model = readModel(doc, { me: me() }))),
    read: () => readModel(doc, { me: me() }),
    run, refresh: () => refresh(), file: fileAttrs,
    removeAll: (els) => runAll((m) => els.map((el) => ({ do: 'remove', record: recordOf(m, el) }))),
    // Something set down in a column of words: where, and the style that holds it there.
    place(el, to) {
      const id = idOf(el);
      const addressed = (n) => { while (n && !(n.hasAttribute('data-marble-id') && !n.hasAttribute('data-marble-transient'))) n = n.nextElementSibling; return n ? n.getAttribute('data-marble-id') : null; };
      const p = { ops: [], undo: [] };
      const was = { parent: idOf(el.parentElement), before: addressed(el.nextElementSibling) };
      const now = { parent: idOf(to.parent), before: to.next === el ? was.before : addressed(to.next) };
      if (now.before === id) now.before = was.before;
      if (was.parent !== now.parent || was.before !== now.before) { p.ops.push({ type: 'move', id, parentId: now.parent, beforeId: now.before }); p.undo.unshift({ type: 'move', id, parentId: was.parent, beforeId: was.before }); }
      const prior = el.getAttribute('style');
      if (prior !== to.style) { p.ops.push({ type: 'setAttr', id, name: 'style', value: to.style }); p.undo.unshift({ type: 'setAttr', id, name: 'style', value: prior }); }
      return p.ops.length ? land(p, { el }) : p;
    },
    grab: (e, el) => M.grab(e, el),
    pressed: (el, e) => S.click(e),
  };
  const F = fitter(kit);
  kit.fit = F;
  // Heights and words after widths: how tall a thing is comes of how wide it is.
  let sized = false;
  const resize = () => { if (sized) return; sized = true; win.requestAnimationFrame(() => { sized = false; Y.run(); X.run(); }); };
  placer({ doc, win, me, run });
  carrier({ doc, win, me, run, say });
  const Z = easer(win, { quiet, after: () => resize() });
  const X = boxer(win, { quiet, later: resize, ease: (el) => Z.one(el) }), Y = typer(win, { quiet, later: resize });
  const M = mover(kit);
  const S = selector(kit);
  // ---- other people, and showing what a choice comes to before it is made
  // Is this attribute in the file, or something the page puts on itself?
  const kept = (el, name) => !PAGE_ONLY.includes(name) && !(el.getAttribute('data-marble-ranged') ?? '').split(' ').includes(name);
  const V = previewer({ doc, win, quiet, me, fit: (root, changed) => F.among(root, changed), colours: () => previewCSS(schemeOf(doc, win)) });
  const W = together({
    doc, win, quiet, say: (words) => say(words, null), idOf, newId, host: () => host, preview: V, model: kit.model, refresh: () => refresh(), kept,
    // Ops that are an answer: on the page, filed, and one step to undo.
    file(ops, { note, el }) {
      const undo = [];
      const p = { ops, undo };
      drawing = true;
      try { for (const op of ops) { undo.unshift(host.invert(op)); H().apply(op); } } finally { drawing = false; }
      return land({ ...p, ops: [...ops] }, { el, note, change: ops.length > 1 ? newId() : undefined, skip: () => true });
    },
    panel: () => P.open(), people: () => P.people(), changes: () => P.changes(), closePanel: () => P.close(),
  });
  const P = panels({ doc, win, quiet, say, run, refresh: () => refresh(), host: () => host, preview: V, model: kit.model, people: W, kept, tone: (c) => toneOf(c.by === 'person' || c.by === 'page' ? 'person' : 'agent'), ring: (el) => (el ? pick(el) : picked && pick(null)), selected: () => S.els()[0] || null });

  // ---- what is linked to something else
  const L = linker({
    doc, me, idOf, newId, host: () => host,
    apply: (op) => H().apply(op),
    land: (p) => (p.ops.length ? land(p) : p),
    // What another page sent is on the page already, and is not this person's to undo.
    file(p, page) { for (const op of p.ops) H().op(op, { immediate: true, note: `In step with ${page}` }); refresh(); },
  });
  // ---- rows that are kept in a file
  const R = filer({ doc, win, quiet, me, idOf, newId, host: () => host, apply: (op) => H().apply(op), file(ops) { for (const op of ops) H().op(op, { immediate: true, note: 'Read from its file' }); refresh(); } });
  // A change that did not go through here (an undo, an agent, another tab).
  let catching = null;
  function catchUp() {
    clearTimeout(catching);
    catching = setTimeout(() => {
      if (!L.any() || doc.visibilityState === 'hidden') return;
      let more = null;
      quiet(() => { more = L.stepHere(); });
      if (more) { for (const op of more.ops) H().op(op, { immediate: true }); refresh(); }
      if (L.away()) L.stepAway();
    }, 120);
  }

  const begin = () => {
    begun = true;
    W.start();
    if (L.any()) catchUp();
    R.step();
    observer?.observe(doc.body, { subtree: true, childList: true, attributes: true, characterData: true });
    refresh();
  };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', begin); else begin();

  const api = {
    version: '2',
    model: () => readModel(doc, { me: me() }),
    table: () => table(readModel(doc, { me: me() })),
    validate: () => validate(readModel(doc, { me: me() })),
    plan: (g) => planned(readModel(doc, { me: me() }), g),
    do: (g, opts) => run(g, opts),
    on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    contract: CONTRACT,
    refresh,
    // Copy any element out as a part that stands on its own: { html, carried, settled, kinds, look, … }.
    copy: (el, opts) => { const { root, sources, ...out } = copyPart(el, opts); return out; },
    // Paste a part's markup in: one step, fresh ids, undone whole.
    paste: (html, at) => pastePart(html, at),
    // Let a pasted part's held scripts and agent buttons run: one undo step.
    allow: (el) => allowPart(el.closest?.('[data-marble-part]') || el),
    // What a part's markup would bring, without pasting it.
    inspect: (html) => T.inspect(html),
    // 'trust' or 'check' for the owner's own copies; no argument reads it.
    checkOwnCopies: (on) => ownPolicy(on === undefined ? undefined : on ? 'check' : 'trust') === 'check',
    pick: (el) => (S.active() ? S.set(el || null) : pick(el || null)),
    // Several gestures as one step: doAll((model) => [gesture, …]).
    doAll: (gestures, opts) => runAll(typeof gestures === 'function' ? gestures : () => gestures, opts),
    // What is selected, as the things it holds: { level, what, path, things, text }, or null.
    selection: () => S.get(),
    select: (el) => S.set(el || null),
    wider: () => { S.wider(); return S.get(); },
    narrower: () => { S.narrower(); return S.get(); },
    // The one thing selected, a version back or forward on its own.
    back: () => step(true),
    forward: () => step(false),
    // The panels: what has changed here (all of it, or one element's), and what
    // every part of a kind has.
    changes: (of) => P.changes({ of: of || null }),
    fields: (of) => P.fields(of || null),
    // Who else is here, and what a page may ask of it: { shown, aim, hold }.
    people: Object.assign(() => P.people(), { shown: W.shown, aim: W.aim, hold: W.hold, everyones: W.everyones, readBoth: W.readBoth, opsOf: W.opsOf }),
    // What is linked to what, and saying it another way:
    // set(el, 'with' | 'from' | 'was' | 'own', names).
    links: { list: L.list, of: L.of, set: L.set, choose: L.choose, step: () => { catchUp(); return L.stepAway(); }, side: () => { const s = L.side(); return Object.assign(s, { done() { if (s.all.ops.length) { for (const op of s.all.ops) H().op(op, { immediate: true }); } refresh(); } }); }, onStep: L.onStep },
    // Read a file again: every list that is from it shows what it says now.
    reread: (path) => R.again(path),
    // How parts give way: run it again, shade the page by it, or change it.
    fit: { run: () => { F.run(); Z.run(); Y.run(); X.run(); }, form: (el) => F.form(el), eased: () => Z.told(), lens: (on) => F.lens(on), hold: (el, how) => F.hold(el, how) },
    // An answer written into the page, its parts working like any other.
    reply: async (text, at = {}) => { const p = await T.reply(text, at); if (p.refused) say(p.says, at.parent || doc.body); refresh(); return p; },
  };
  win.marbleRecords = api;
  return api;
}

function splitWords(s) {
  const out = []; const re = /"([^"]*)"|(\S+)/g; let m;
  while ((m = re.exec(s))) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}
function pairs(words, m) {
  const out = {};
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  for (const w of words) {
    const i = w.indexOf('=');
    if (i < 0) continue;
    let v = w.slice(i + 1).replace(/^"|"$/g, '');
    if (v === 'today') v = today();
    if (v === 'me') v = m.me;
    if (v === 'none') v = null;
    out[w.slice(0, i)] = v;
  }
  return out;
}

// Ops on the page alone, for a page with no host.
function applyLocal(doc, op) {
  const by = (id) => (id ? doc.querySelector(`[data-marble-id="${CSS.escape(id)}"]`) : null);
  const el = by(op.id);
  switch (op.type) {
    case 'setAttr': if (op.value === null) el.removeAttribute(op.name); else el.setAttribute(op.name, op.value); break;
    case 'setText': el.textContent = op.text; break;
    case 'setInner': el.innerHTML = op.html; break;
    case 'remove': el.remove(); break;
    case 'insert': { const p = by(op.parentId), t = p.namespaceURI === 'http://www.w3.org/2000/svg' && p.localName !== 'foreignObject' ? p.cloneNode(false) : doc.createElement('template'); t.innerHTML = op.html; p.insertBefore((t.content || t).firstElementChild, by(op.beforeId)); break; }
    case 'move': by(op.parentId).insertBefore(el, by(op.beforeId)); break;
  }
}
