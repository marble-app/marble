// Working with other people on a page that has no parts runtime of its own.
//
// A page of parts carries together.js in its runtime. Any other page (a note, a
// board with its own script) has the same things happen to it: somebody types in
// a line, two people change one thing two ways, somebody holds a section. The
// host is what knows, so a host that serves such pages can bring this along
// (lib/records/marble-people.js, put in transiently like the carrier), and it is
// the same marks, the same choices and the same panels.
//
// It wires nothing of the page's. What it files is an answer somebody pressed.
// On a page whose runtime does this already, it stands aside.
//
//   window.marblePeople   { people, changes, close, shown, aim, hold, … }
import { readModel } from './core.js';
import { panels } from './panels.js';
import { previewer } from './preview.js';
import { previewCSS, together } from './together.js';
import { schemeOf, toneOf } from './marks.js';

const ID = 'data-marble-id';

export function people(win = window) {
  if (win.marblePeople) return win.marblePeople;
  if (win.marbleRecords?.people) return null;
  const doc = win.document;
  let host = win.marble?.op ? win.marble : null;
  const me = () => doc.body?.getAttribute('data-marble-me') || host?.who || host?.together?.who || null;
  const idOf = (el) => {
    let id = host.id(el);
    if (!id) { (host.address || host.ensureIds)?.call(host, [el]); id = host.id(el); }
    if (!id) throw new Error('an element could not be given an id');
    return id;
  };
  // Nothing here redraws the page when it changes, so there is nobody to be
  // quiet for.
  const quiet = (fn) => fn();
  const kept = (el, name) => !name.startsWith('data-marble-choice');
  const put = (name, css) => {
    let box = doc.querySelector(`[${name}]`);
    if (box) return box;
    box = doc.createElement('div');
    box.setAttribute('data-marble-transient', '');
    box.setAttribute(name, '');
    box.style.cssText = css;
    (doc.body || doc.documentElement).appendChild(box);
    return box;
  };
  function say(words) {
    const box = put('data-marble-says', 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);max-width:min(92vw,420px);padding:10px 14px;border-radius:10px;background:CanvasText;color:Canvas;font:14px/1.35 system-ui,sans-serif;z-index:2147483000;pointer-events:none;transition:opacity .2s');
    box.setAttribute('role', 'status');
    box.textContent = words;
    box.style.opacity = '1';
    clearTimeout(say.t);
    say.t = setTimeout(() => { box.style.opacity = '0'; }, 3200);
  }
  // Something the list of changes is pointing at that has nothing else to show.
  function ring(el) {
    const old = doc.querySelector('[data-marble-ringed]');
    const r = el?.getBoundingClientRect();
    if (!r?.width) { old?.remove(); return; }
    const box = put('data-marble-ringed', '');
    box.style.cssText = `position:fixed;left:${r.left - 4}px;top:${r.top - 4}px;width:${r.width + 8}px;height:${r.height + 8}px;border:2px solid Highlight;border-radius:8px;box-sizing:border-box;pointer-events:none;z-index:2147482400`;
  }

  const refresh = () => { P.refresh(); W.soon(); };
  const model = () => readModel(doc, { me: me() });
  const V = previewer({ doc, win, quiet, me, colours: () => previewCSS(schemeOf(doc, win)) });
  const W = together({
    doc, win, quiet, say, idOf, newId: () => host.newId(), host: () => host, preview: V, model, refresh, kept,
    // Ops that are an answer: on the page, filed, and one step to undo.
    file(ops, { note }) {
      const undo = [], change = ops.length > 1 ? host.newId() : null;
      for (const op of ops) { const back = host.invert(op); if (back) undo.unshift(back); host.apply(op); }
      for (const op of ops) host.op(op, { immediate: true, ...(note ? { note } : {}), ...(change ? { change } : {}) });
      host.record({ redo: ops, undo });
      refresh();
      return { ops, undo };
    },
    panel: () => P.open(), people: () => P.people(), changes: () => P.changes(), closePanel: () => P.close(),
  });
  const P = panels({ doc, win, quiet, say, run: () => ({ refused: true }), refresh, host: () => host, preview: V, model, people: W, kept, tone: (c) => toneOf(c.by === 'person' || c.by === 'page' ? 'person' : 'agent'), ring, selected: () => null });

  const begin = (m) => {
    host = m;
    W.start();
    // Brought in late, it is told what the page has already heard.
    host.together?.tell?.();
  };
  const ready = () => { if (host) begin(host); else win.addEventListener('marble:ready', (e) => begin(e.detail || win.marble), { once: true }); };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', ready); else ready();
  for (const type of ['marble:ops', 'marble:together']) doc.addEventListener(type, () => P.refresh());

  win.marblePeople = {
    people: () => P.people(), changes: (of) => P.changes({ of: of || null }), close: () => P.close(), open: () => P.open(),
    shown: W.shown, aim: W.aim, hold: W.hold, everyones: W.everyones, readBoth: W.readBoth, opsOf: W.opsOf,
  };
  return win.marblePeople;
}
