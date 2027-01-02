// Links in a page: keeping the copies that follow something in step with it.
//
// A change here is brought to what it is linked to in the same step, so one undo
// takes back both. What is linked to another page goes through the host, which
// knows where pages are: `host.page(name)` answers with that page's side
// ({ model(), do(gesture), attr(el, name, value), done() }), or null when it
// cannot be reached, and the copy goes on with what it has. A host that hears
// another page change calls `marbleRecords.links.step()`.

import { readModel, plan, recordOf, isListEl, declOn } from './core.js';
import { LINK, SEEN, linkOn, formatDecl } from './decl.js';
import { keepInStep, linksIn, relink, findAt, readBoth, BOTH, nameOfItem } from './link.js';

export function linker(kit) {
  const { doc, me, idOf, newId, apply, host } = kit;
  let busy = false;
  const heard = new Set();
  const state = new Map(); // element id → what happened when it was last stepped

  // This page, for either end of a link. What it does is on the page at once,
  // and kept in `all` until the step is filed.
  function side() {
    const all = { ops: [], undo: [] };
    let m = null;
    const land = (p) => { for (const op of p.ops) apply(op); all.ops.push(...p.ops); all.undo.unshift(...p.undo); if (p.ops.length) m = null; return p; };
    return {
      all, who: me(),
      model: () => (m ||= readModel(doc, { me: me() })),
      do(g) {
        const model = this.model();
        let p; try { p = plan(model, { ...g, record: g.record?.nodeType ? recordOf(model, g.record) : g.record }, { idOf, newId, me: me() }); } catch (e) { return { refused: true, says: e.message, ops: [], undo: [] }; }
        return p.refused ? p : land(p);
      },
      attr(el, name, value) {
        const prior = el.hasAttribute(name) ? el.getAttribute(name) : null;
        if (prior === value) return;
        const id = idOf(el), quiet = name === SEEN ? { look: true } : {};
        land({ ops: [{ type: 'setAttr', id, name, value, ...quiet }], undo: [{ type: 'setAttr', id, name, value: prior, ...quiet }] });
      },
      text(el, text) {
        const prior = el.textContent, id = idOf(el);
        if (prior !== text) land({ ops: [{ type: 'setText', id, text }], undo: [{ type: 'setText', id, text: prior }] });
      },
      inner(el, html) {
        const prior = el.innerHTML, id = idOf(el);
        if (prior !== html) land({ ops: [{ type: 'setInner', id, html }], undo: [{ type: 'setInner', id, html: prior }] });
      },
    };
  }
  // Everything a part says of one other place is stepped at once.
  const places = (list) => { const had = new Map(); return list.filter(({ el, line }) => { const k = `${line.page || ''}#${line.id}`, s = had.get(el) || had.set(el, new Set()).get(el); return !s.has(k) && s.add(k); }); };
  const all = () => places(linksIn(doc));
  const MAY = `[${LINK}], [data-marble-part*="#"]`;
  const here = (l) => !l.page || l.page === (host()?.app || doc.title);
  // A value worked out there can only be followed: said on the link, so the
  // page says so too, before anybody tries.
  function sayFollowed(mine, el, line, target) {
    if (line.way !== 'with' || !target || isListEl(target.el)) return;
    const a = recordOf(mine.model(), el), b = target.rec;
    if (!a || !b || a.el !== el) return;
    const lines = linkOn(el), said = new Set(lines.flatMap((l) => l.names || []));
    const names = new Set([...a.coll.schema.fields.values()].filter((f) => !f.calc && f.type !== 'records' && f.type !== 'these' && (line.names ? line.names.includes(f.name) && !line.field : !said.has(f.name)) && b.coll.schema.fields.get(f.name)?.calc).map((f) => f.name));
    const d = declOn(el);
    if (!names.size || !d) return;
    mine.attr(el, 'data-marble-part', formatDecl({ ...d, fields: new Map([...d.fields].map(([k, f]) => [k, names.has(k) ? { ...f, link: { way: 'from', page: line.page, id: line.id, field: k } } : f])) }));
  }
  const note = (el, line, did) => { state.set(`${el.getAttribute('data-marble-id')} ${line.page || ''}#${line.id}`, { at: Date.now(), ...did }); };
  function once(mine, theirs, el, line, target) {
    const rec = isListEl(target) ? null : recordOf(theirs.model(), target);
    sayFollowed(mine, el, line, { el: target, rec });
    const now = linkOn(el).filter((l) => (l.way === 'with' || l.way === 'from') && l.id === line.id && l.page === line.page);
    let did = null;
    for (const l of now) did = keepInStep(mine, theirs, el, l, { who: null });
    note(el, line, { ok: true, ...did });
    return did;
  }

  // Everything on this page that is linked to something else on it, until
  // nothing moves: a sibling hears of a change through what they both follow.
  function stepHere() {
    if (busy || !doc.querySelector(MAY)) return null;
    busy = true;
    const mine = side();
    try {
      for (let i = 0; i < 4; i++) {
        const before = mine.all.ops.length;
        for (const { el, line } of all()) {
          if (!here(line) || !el.isConnected) continue;
          const target = findAt(doc, line.id);
          if (!target || target === el) { note(el, line, { ok: false, gone: true }); continue; }
          once(mine, mine, el, line, target);
        }
        if (mine.all.ops.length === before) break;
      }
    } finally { busy = false; }
    return mine.all.ops.length ? mine.all : null;
  }
  // The same with other pages, for as many as can be reached now.
  let going = null, again = false;
  async function stepAway() {
    if (going) { again = true; return going; }
    going = (async () => {
      do {
        again = false;
        const away = new Map();
        for (const x of all()) if (!here(x.line)) away.set(x.line.page, [...(away.get(x.line.page) || []), x]);
        for (const [page, list] of away) {
          let theirs = null;
          try { theirs = await host()?.page?.(page); } catch { /* away */ }
          if (!theirs) { for (const { el, line } of list) note(el, line, { ok: false, away: true }); continue; }
          const mine = side();
          // A second time when something was brought: a total there may have
          // come out of what this page just sent.
          for (let i = 0, was = -1; i < 3 && was !== mine.all.ops.length + theirs.all.ops.length; i++) {
            was = mine.all.ops.length + theirs.all.ops.length;
            for (const { el, line } of list) {
              if (!el.isConnected) continue;
              const target = findAt(theirs.model().root, line.id);
              if (!target) { note(el, line, { ok: false, gone: true }); continue; }
              once(mine, theirs, el, line, target);
            }
          }
          theirs.done?.();
          if (mine.all.ops.length) kit.file(mine.all, page);
          for (const fn of heard) fn(page);
        }
      } while (again);
    })().finally(() => { going = null; });
    return going;
  }

  // What a copy is linked to, for a page that shows it.
  function of(el) {
    let part = el?.closest?.(MAY);
    while (part && !linkOn(part).length) part = part.parentElement?.closest(MAY);
    if (!part) return null;
    return { el: part, lines: linkOn(part).map((l) => ({ ...l, state: state.get(`${part.getAttribute('data-marble-id')} ${l.page || ''}#${l.id}`) || null })) };
  }
  // 'with', 'from', 'was' or 'own': the same link said another way, on it and on
  // the items inside that say for themselves. One step, undone like any other.
  function set(el, way, names = null) {
    const ops = [], undo = [];
    for (const n of [el, ...(names ? [] : el.querySelectorAll(MAY))]) {
      for (const [name, value] of Object.entries(relink(n, way, names))) { ops.push({ type: 'setAttr', id: idOf(n), name, value }); undo.unshift({ type: 'setAttr', id: idOf(n), name, value: n.getAttribute(name) }); }
      // What they last agreed on stays, so taking it up again can tell what
      // changed on each side in between.
    }
    return kit.land({ ops, undo });
  }
  // One of two values that were both changed, kept: the other goes, here and there.
  function choose(el, of, value) {
    const list = readBoth(el), rest = list.filter((x) => x.of !== of);
    const m = readModel(doc, { me: me() }), r = recordOf(m, el);
    const name = of === 'words' ? el.getAttribute('data-marble-field') : of.replace(/^data-/, '');
    const p = plan(m, { do: 'set', record: r, field: name, value }, { idOf, newId, me: me() });
    if (p.refused) return p;
    const id = idOf(el);
    return kit.land({ ops: [...p.ops, { type: 'setAttr', id, name: BOTH, value: rest.length ? JSON.stringify(rest) : null }], undo: [{ type: 'setAttr', id, name: BOTH, value: el.getAttribute(BOTH) }, ...p.undo] });
  }

  return {
    stepHere, stepAway, side, of, set, choose,
    list: () => linksIn(doc).map(({ el, line }) => ({ el, ...line })),
    any: () => !!doc.querySelector(MAY) && linksIn(doc).length > 0,
    away: () => linksIn(doc).some(({ line }) => !here(line)),
    onStep: (fn) => { heard.add(fn); return () => heard.delete(fn); },
    name: nameOfItem,
  };
}
