// Rows from a file, in a page: read, shown, and kept for when it cannot be read.
import { readModel, recordOf, allCollections, plan, normalize, TYPES, scopeFor, calc, ownerHolderEl } from './core.js';
import { keepSource, sourceAt, shown, said } from './source.js';
import { SEEN, answersOn, askedAt, withAnswers } from './decl.js';

const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
// Out of reach, said on the page and not in the file.
function sayAway(el, note) {
  let line = [...el.children].find((c) => c.classList.contains('marble-away'));
  if (!note) { line?.remove(); return; }
  if (!line) { line = el.ownerDocument.createElement('small'); line.className = 'marble-away'; line.setAttribute('data-marble-transient', ''); line.setAttribute('role', 'note'); el.append(line); }
  if (line.textContent !== note) line.textContent = note;
}
export function filer(kit) {
  const { doc, win, me, idOf, newId, apply, host } = kit;
  const asked = new Set();
  const holders = (m) => allCollections(m).flatMap((c) => c.records).filter((r) => [...r.coll.schema.fields.values()].some((f) => f.from));
  async function read(path) {
    if (asked.has(path)) return;
    asked.add(path);
    let text = null;
    try { text = host()?.file ? await host().file(path) : await win.fetch(path).then((r) => (r.ok ? r.text() : null)); } catch { /* out of reach */ }
    keepSource(path, text);
    step();
  }
  // What the file says now, on the page. Answers and rows are the file's words,
  // not somebody's change, so there is nothing in it to take back.
  function step() {
    let m = readModel(doc, { me: me() });
    const ops = [], land = (list) => { for (const op of list) apply(op); ops.push(...list); if (list.length) m = readModel(doc, { me: me() }); };
    const attr = (el, name, value) => { if ((el.getAttribute(name) ?? null) !== value) land([{ type: 'setAttr', id: idOf(el), name, value, look: true }]); };
    kit.quiet(() => {
      for (const { el } of holders(m)) {
        const r = () => recordOf(m, el);
        let ready = 0, away = null;
        for (const f of [...r().coll.schema.fields.values()].filter((x) => x.from)) {
          const src = sourceAt(f.from.path);
          if (!src) { read(f.from.path); continue; }
          if (!src.rows) { away = f.from.path; continue; }
          ready += 1;
          const coll = () => r().sub[f.name];
          if (!coll().containers.length) continue;
          const want = shown(f.from, coll().schema.fields, scopeFor(m, r()));
          const doing = (g) => { let p; try { p = plan(m, g, { idOf, newId, me: me() }); } catch { return; } if (!p.refused) land(p.ops.map((op) => ({ ...op, look: true }))); return p; };
          const keyed = () => new Map(coll().records.map((x) => [x.key, x]));
          const own = (x) => [...x.coll.schema.fields.values()].some((g) => !(g.name in src.columns) && !g.calc && TYPES[g.type] !== 'records' && TYPES[g.type] !== 'worked' && x.values[g.name]);
          const keys = new Set(want.map((w) => w.key));
          for (const x of [...coll().records]) if (!keys.has(x.key) && !own(x)) doing({ do: 'remove', record: keyed().get(x.key) || x, link: true });
          want.forEach((w, i) => {
            const now = keyed().get(w.key), values = {};
            for (const g of coll().schema.fields.values()) if (g.name in w.values && !g.calc) { try { values[g.name] = normalize(g, w.values[g.name]); } catch { values[g.name] = null; } }
            if (now) doing({ do: 'set', record: now, values, link: true });
            else { const p = doing({ do: 'add', collection: coll(), container: coll().containers[0], values, key: w.key, link: true, before: coll().records[i] || null }); const n = p?.added && doc.querySelector(`[data-marble-id="${p.added.id}"]`); if (n && n.getAttribute('data-marble-key') !== w.key) attr(n, 'data-marble-key', w.key); }
          });
          want.forEach((w, i) => { const list = coll().records, at = list.findIndex((x) => x.key === w.key); if (at >= 0 && at !== i) doing({ do: 'move', record: list[at], container: coll().containers[0], before: list[i], link: true }); });
        }
        if (ready) {
          const said1 = answers(m, el);
          if (Object.keys(said1).length && (JSON.stringify(said1) !== JSON.stringify(answersOn(el)) || !askedAt(el))) attr(el, SEEN, withAnswers(el, said1, stamp()));
        }
        const at = askedAt(el);
        const note = away ? `${away.split('/').pop()} is out of reach${at ? `. As of ${new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}` : null;
        sayAway(el, note);
      }
    });
    if (ops.length) kit.file(ops);
  }
  // Every answer the part works out about rows it does not hold.
  function answers(m, el) {
    m.asked = [];
    m.worked = null;
    const out = {};
    for (const c of allCollections(m)) for (const r of c.records) for (const f of c.schema.fields.values()) if (f.ast) { try { calc(m, f.ast, r); } catch { /* */ } }
    for (const o of m.outputs) if (o.ast) { try { calc(m, o.ast, o.recEl ? recordOf(m, o.recEl) : null, null, o.el); } catch { /* */ } }
    for (const a of m.asked) if (a.rec.el === el && a.v !== undefined) out[said(a.node)] = typeof a.v === 'number' ? Math.round(a.v * 1e6) / 1e6 : a.v;
    return out;
  }
  const any = () => !!doc.querySelector('[data-marble-part*=" from \'"], [data-marble-part*=\' from "\']');
  let due = null, was = null;
  // What is asked: the line that asks it, and the values it may ask with.
  const asking = () => [...doc.querySelectorAll('[data-marble-part*=" from \'"], [data-marble-part*=\' from "\']')].filter((e) => !e.closest('template')).map((e) => [...e.attributes].filter((a) => a.name === 'data-marble-part' || !a.name.startsWith('data-marble')).map((a) => `${a.name}=${a.value}`).join('|')).join('\n');
  const later = () => { was = asking(); clearTimeout(due); due = setTimeout(step, 30); };
  // Asked with something else than last time: another choice, or the line itself.
  const changed = () => { if (any() && asking() !== was) later(); };
  return { changed, step: () => { if (any()) later(); }, again: (path) => { asked.delete(path); return read(path); }, any, owner: ownerHolderEl };
}
