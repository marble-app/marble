// Values set by where: an item dragged to another place, and a press that says
// where it was.
//
//   data-marble-drag="x=across y=down"        on an item, or on a handle in it
//   data-marble-drag="start=down"             along one line only: a calendar
//   data-marble-drag="length=wider"          on the edge of a bar: how long it is
//   data-marble-do="add shots x=across y=down"   a press on a court
//   data-marble-do="set at=across"               a press on a seek bar
//
// A value with a range (x: number, 0 to 100) goes from one side of what it is in
// to the other. One without counts in the page's own pixels, or a drawing's units.
// A step is kept to. A time counts in minutes.

import { readModel, recordOf, rowOf, holding, limitsOf, named, NUMERIC } from './core.js';
import { readSpan, saySpan } from './decl.js';
import { dayOf, isoOf } from './expr.js';

const AXIS = { across: 'x', down: 'y', wider: 'x', taller: 'y' }, SIZE = new Set(['wider', 'taller']);
export const WHERE = /^(?:across|down)$/;
export function readDrag(text) {
  const out = [];
  for (const w of String(text || '').trim().split(/\s+/).filter(Boolean)) { const m = w.match(/^([a-z][\w-]*)=(across|down|wider|taller)$/); if (!m) return null; out.push({ field: m[1], axis: AXIS[m[2]], ...(SIZE.has(m[2]) ? { size: true } : {}) }); }
  return out.length ? out : null;
}
const two = (n) => String(n).padStart(2, '0');
// A choice and a ref have a place too: court=across is the first court on the left and the
// last on the right, each with its share of the room.
const withFew = (model, rec, f) => (f.type === 'choice' ? { ...f, few: f.options.map((o) => o.value), min: 0, max: f.options.length, step: 1 } : f.type === 'ref' ? ((few) => ({ ...f, few, min: 0, max: few.length, step: 1 }))((named(model, f.scope || rec?.coll.scope || null, f.of)?.records || []).map((r) => r.key || r.id)) : f);
const toNumber = (f, v) => (v === null || v === undefined || v === '' ? null : f.few ? (typeof v === 'number' ? v : f.few.indexOf(String(v)) < 0 ? null : f.few.indexOf(String(v))) : typeof v === 'number' ? v : f.type === 'time' ? +v.slice(0, 2) * 60 + +v.slice(3, 5) : f.type === 'duration' ? readSpan(v) : f.type === 'date' ? dayOf(String(v)) : isNaN(+v) ? null : +v);
function toValue(f, n) {
  if (f.few) return f.few[Math.max(0, Math.min(f.few.length - 1, Math.round(n)))] ?? null;
  if (f.type === 'time') { const t = Math.max(0, Math.min(1439, Math.round(n))); return `${two(Math.floor(t / 60))}:${two(t % 60)}`; }
  return f.type === 'duration' ? saySpan(Math.round(n)) : f.type === 'date' ? isoOf(Math.round(n)) : String(n);
}
// Can this kind of value be set by where?
export const placeable = (f) => !!f && !f.calc && (NUMERIC.has(f.type) || (f.type === 'choice' && f.options.length > 1) || f.type === 'ref' || f.type === 'time' || f.type === 'duration' || (f.type === 'date' && !!(f.min || f.minBy) && !!(f.max || f.maxBy)));
// What one pixel on the screen is worth to a value, and where its range begins.
function scaleOf(f, box, el, axis) {
  const size = axis === 'x' ? box.width : box.height;
  const min = toNumber(f, f.min) ?? (f.type === 'percent' || f.type === 'duration' ? 0 : null), max = toNumber(f, f.max) ?? (f.type === 'percent' ? 100 : null);
  if (min !== null && max !== null && size > 0) return { from: +min, per: (max - min) / size, min: +min, max: +max };
  const svg = el.ownerSVGElement || (el.localName === 'svg' ? el : null), m = svg?.getScreenCTM?.();
  const k = m ? (axis === 'x' ? Math.hypot(m.a, m.b) : Math.hypot(m.c, m.d)) : el.offsetWidth ? (axis === 'x' ? box.width / el.offsetWidth : box.height / el.offsetHeight) || 1 : 1;
  return { from: 0, per: 1 / k, min: min === null ? -Infinity : +min, max: max === null ? Infinity : +max };
}
function settle(f, s, n) {
  if (f.few) return Math.max(0, Math.min(f.few.length - 1, Math.round(n)));
  const step = +f.step || (f.type === 'time' ? 5 : s.max - s.min <= 2 ? 0.01 : 1), base = Number.isFinite(s.min) ? s.min : 0;
  return Math.max(s.min, Math.min(s.max, +(Math.round((n - base) / step) * step + base).toFixed(6)));
}
const boxOf = (el) => (el.ownerSVGElement ? el.ownerSVGElement : el).getBoundingClientRect();

// The values a press gives, where a button asks for where it was.
export function whereAt(model, b, values, coll, rec, at) {
  const out = { ...values };
  for (const [k, v] of Object.entries(values)) {
    if (!WHERE.test(String(v))) continue;
    const f0 = coll?.schema.fields.get(k);
    if (!placeable(f0) || !at) { delete out[k]; continue; }
    const f = withFew(model, rec, rec && rec.coll === coll ? limitsOf(model, rec, f0) : f0), box = b.getBoundingClientRect(), s = scaleOf(f, box, b, AXIS[v]);
    out[k] = toValue(f, settle(f, s, (f.few ? -0.5 : 0) + s.from + (AXIS[v] === 'x' ? at.x - box.left : at.y - box.top) * s.per));
  }
  return out;
}

export function placer({ doc, win, me, run }) {
  let on = null;
  const read = (t) => {
    const grip = t.closest?.('[data-marble-drag]'), want = grip && !grip.closest('template') ? readDrag(grip.getAttribute('data-marble-drag')) : null;
    if (!want) return null;
    const model = readModel(doc, { me: me() }), rec = holding(model, grip, want[0].field) || recordOf(model, grip), row = rowOf(grip), el = mover(grip, row && !row.contains(rec?.el) ? row : rec?.el);
    if (!el?.parentElement) return null;
    // In a view, the row is what moves, along what its rows are in.
    const held = el === grip && el.offsetParent || el.parentElement, box = boxOf(held), lines = [];
    for (const { field, axis, size } of want) {
      const f0 = rec.coll.schema.fields.get(field);
      if (!(size ? placeable(f0) && !/^(?:date|choice|ref)$/.test(f0.type) : placeable(f0))) continue;
      const f = withFew(model, rec, limitsOf(model, rec, f0)), was = toNumber(f, rec.values[field]);
      if (size) {
        // An edge: what it is the edge of is as long as the value says.
        const bar = grip.parentElement, b = bar.getBoundingClientRect(), long = axis === 'x' ? b.width : b.height;
        if (was > 0 && long > 0) lines.push({ f, axis, bar, was, s: { from: 0, per: was / long, min: f.min === null ? 0 : +f.min, max: f.max === null ? Infinity : +f.max }, style: bar.getAttribute('style') });
        continue;
      }
      const s = scaleOf(f, box, held, axis);
      lines.push({ f, axis, s, was: was ?? s.from });
    }
    return lines.length ? { grip, rec, el, lines } : null;
  };
  // What moves: the item, or a handle that is laid out by itself along a lane of its item.
  const mover = (grip, el) => (el && grip !== el && el.contains(grip) && win.getComputedStyle(grip).position === 'absolute' && win.getComputedStyle(el).position !== 'absolute' ? grip : el);
  const at = (g, dx, dy) => Object.fromEntries(g.lines.map((l) => [l.f.name, toValue(l.f, settle(l.f, l.s, l.was + (l.axis === 'x' ? dx : dy) * l.s.per))]));
  doc.addEventListener('pointerdown', (e) => {
    if (e.button || !e.target.closest) return;
    const grip = e.target.closest('[data-marble-drag]'), inside = e.target.closest('button, a[href], input, select, textarea, [contenteditable]');
    if (!grip || (inside && inside !== grip && grip.contains(inside) && (!inside.isContentEditable || doc.activeElement === inside))) return;
    const g = read(e.target);
    if (g) on = { ...g, x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, style: g.el.getAttribute('style') };
    // Words chosen earlier would be carried off in its place.
    const chosen = g && win.getSelection?.();
    if (chosen && !chosen.isCollapsed) chosen.removeAllRanges();
  }, true);
  for (const kind of ['dragstart', 'selectstart']) doc.addEventListener(kind, (e) => { if (on && !e.target?.closest?.('input, textarea')) e.preventDefault(); }, true);
  const show = (dx, dy) => {
    // As far as the values let it go, and by the steps they take.
    const to = at(on, dx, dy), px = { x: 0, y: 0 };
    for (const l of on.lines) {
      const d = (toNumber(l.f, to[l.f.name]) - l.was) / l.s.per;
      if (l.bar) { const k = l.bar.offsetWidth ? l.bar.getBoundingClientRect().width / l.bar.offsetWidth || 1 : 1; l.bar.style.setProperty(l.axis === 'x' ? 'width' : 'height', `${(l.was / l.s.per + d) / k}px`); } else px[l.axis] = d;
    }
    if (on.lines.every((l) => l.bar)) return to;
    const m = on.el.getScreenCTM?.(), k = m ? Math.hypot(m.a, m.b) || 1 : (on.el.parentElement.offsetWidth ? on.el.parentElement.getBoundingClientRect().width / on.el.parentElement.offsetWidth : 1) || 1;
    on.el.style.setProperty('translate', `${px.x / k}px ${px.y / k}px`);
    return to;
  };
  const end = (e, keep) => {
    const g = on; on = null;
    if (!g?.moved) return;
    if (g.style === null) g.el.removeAttribute('style'); else g.el.setAttribute('style', g.style);
    for (const l of g.lines) if (l.bar) { if (l.style === null) l.bar.removeAttribute('style'); else l.bar.setAttribute('style', l.style); }
    try { g.grip.releasePointerCapture(g.id); } catch { /* it has gone */ }
    if (keep) { const model = readModel(doc, { me: me() }), rec = recordOf(model, g.rec.el); if (rec) run({ do: 'set', record: rec, values: at(g, e.clientX - g.x, e.clientY - g.y) }, { model, el: g.rec.el }); }
    // What is under it is not pressed by letting go of it.
    const no = (c) => { c.preventDefault(); c.stopPropagation(); };
    win.addEventListener('click', no, { capture: true, once: true }); setTimeout(() => win.removeEventListener('click', no, true), 0);
  };
  doc.addEventListener('pointermove', (e) => {
    if (!on || e.pointerId !== on.id) return;
    const dx = e.clientX - on.x, dy = e.clientY - on.y;
    if (!on.moved) { if (Math.hypot(dx, dy) < 4) return; on.moved = true; try { on.grip.setPointerCapture(on.id); } catch { /* */ } }
    e.preventDefault(); show(dx, dy);
  }, true);
  doc.addEventListener('pointerup', (e) => { if (on && e.pointerId === on.id) end(e, true); }, true);
  doc.addEventListener('pointercancel', (e) => { if (on && e.pointerId === on.id) end(e, false); }, true);
  doc.addEventListener('keydown', (e) => {
    if (on?.moved && e.key === 'Escape') { end(e, false); return; }
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], grip = way && e.target.closest?.('[data-marble-drag]');
    if (!grip || e.target !== grip || e.altKey || e.metaKey || e.ctrlKey) return;
    const g = read(grip), values = {};
    for (const l of g?.lines || []) { const d = l.axis === 'x' ? way[0] : way[1]; if (!d) continue; const step = +l.f.step || (l.f.type === 'time' ? 15 : Number.isFinite(l.s.max - l.s.min) ? Math.max(l.s.max - l.s.min <= 2 ? 0.01 : 1, (l.s.max - l.s.min) / 100) : 8); values[l.f.name] = toValue(l.f, settle(l.f, l.s, l.was + d * step * (e.shiftKey ? 5 : 1))); }
    if (Object.keys(values).length) { e.preventDefault(); run({ do: 'set', record: g.rec, values }, { el: grip }); }
  });
}
