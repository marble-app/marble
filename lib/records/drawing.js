// What a page works out from its own parts, written where it is shown: totals,
// labels, the value in a control. The runtime does it for the page, and the
// copy of the page that shows what a choice would come to (preview.js) for that.
import { broken, calc, cannot, display, formatOutput, formatWorked, leftOut, named, recordOf, shownNow, titleOf, TYPES } from './core.js';
import { VERBS } from './decl.js';

export function drawn(el, text) {
  // What a page works out goes in a page-only child, so the file never holds it.
  let span = [...el.children].find((c) => c.hasAttribute('data-marble-drawn'));
  if (!span) {
    span = el.ownerDocument.createElement('span');
    span.setAttribute('data-marble-transient', '');
    span.setAttribute('data-marble-drawn', '');
    el.appendChild(span);
  }
  if (span.textContent !== text) span.textContent = text;
}

export function recordsIn(model) {
  const recs = new Map(), all = [];
  const visit = (c) => { for (const r of c.records) { recs.set(r.el, r); all.push(r); for (const s of Object.values(r.sub)) visit(s); } };
  for (const c of model.list) visit(c);
  return { recs, all };
}

// Everything worked out, and every value shown in words.
export function drawWorked(model, root, { recs, all } = recordsIn(model)) {
  for (const out of model.outputs) {
    if (!out.ast) continue;
    const rec = out.recEl ? recs.get(out.recEl) : null;
    let v;
    try { v = calc(model, out.ast, rec, null, out.el); } catch { v = null; }
    if (out.v2) { drawn(out.el, formatWorked(v, out.shape, model)); continue; }
    drawn(out.el, formatOutput(v, out.format, out.el.getAttribute('data-marble-currency') || 'USD'));
  }
  // Language 2 says every place one way (data-marble-field); core has already
  // sorted what is drawn from what sets a value.
  for (const { el, rec, f } of model.shows) {
    let v = rec.values[f.name];
    if (f.ast) { try { v = calc(model, f.ast, rec); } catch { v = null; } drawn(el, formatWorked(v, f, model)); } else drawn(el, f.type === 'toggle' ? (v === null ? 'No' : 'Yes') : TYPES[f.type] === 'words' ? String(v ?? '').replace(/<[^>]*>/g, '') : display(f, v, model));
  }
  // The first spelling's marks, looked for in each record only where there are any.
  if (!root.querySelector('[data-marble-show]')) return;
  for (const r of all) for (const el of r.el.querySelectorAll('[data-marble-show]')) {
    if (recordOf(model, el) !== r) continue;
    const f = r.coll.schema.fields.get(el.getAttribute('data-marble-show'));
    if (!f) continue;
    let raw = r.values[f.name];
    if (f.calc) { try { raw = calc(model, f.ast, r); raw = raw === null ? null : String(raw); } catch { raw = null; } }
    drawn(el, display(f, raw, model));
  }
}

// Every bound control and the field it stands for, whichever way it says so.
export function bindsIn(model, root, { all } = recordsIn(model)) {
  const list = model.binds.map(({ el, rec, f }) => ({ el, rec, f }));
  if (root.querySelector('[data-marble-bind]')) for (const r of all) for (const el of r.el.querySelectorAll('[data-marble-bind]')) {
    const f = recordOf(model, el) === r ? r.coll.schema.fields.get(el.getAttribute('data-marble-bind')) : null;
    if (f) list.push({ el, rec: r, f });
  }
  return list;
}

export function boundValue(model, rec, f) {
  const v = rec.values[f.name];
  if (!f.ast) return v;
  try { const w = calc(model, f.ast, rec); return w === null || w === false ? null : w === true ? '' : String(w); } catch { return null; }
}

export function showIn(el, v) {
  if (el.type === 'checkbox') { if (el.checked !== (v !== null)) el.checked = v !== null; }
  // A radio button stands for one value: which is on follows the file, what it
  // stands for does not.
  else if (el.type === 'radio') { const on = (v ?? '') === el.value; if (el.checked !== on) el.checked = on; }
  else if (el.multiple && el.localName === 'select') { const on = new Set(String(v ?? '').split(/\s+/)); for (const o of el.options) if (o.selected !== on.has(o.value)) o.selected = on.has(o.value); }
  else { const want = v ?? ''; if (el.value !== want) el.value = want; }
}

// A select with no options of its own offers the field's: a choice's options, or
// the records a ref points into (by key, shown by title).
export function offer(model, el, f) {
  if (el.localName !== 'select' || el.querySelector('option:not([data-marble-transient])')) return;
  let opts = f.options.map((o) => [o.value, o.label]);
  const target = (f.type === 'ref' || f.type === 'refs' || f.type === 'person') && f.of ? named(model, f.scope, f.of) : null;
  if (target) {
    opts = target.records.map((x) => [x.key || x.id, titleOf(x) || x.key || x.id]);
    if (!f.required && !el.multiple) opts.unshift(['', '—']);
  }
  if (f.none && !el.multiple) opts = [['', '—'], ...opts];
  const want = opts.map(([v, l]) => `${v}\u0001${l}`).join('\u0002');
  if (el.__marbleOpts === want) return;
  for (const o of [...el.querySelectorAll('option[data-marble-transient]')]) o.remove();
  for (const [v, l] of opts) {
    const opt = el.ownerDocument.createElement('option');
    opt.value = v; opt.textContent = l;
    opt.setAttribute('data-marble-transient', '');
    el.appendChild(opt);
  }
  el.__marbleOpts = want;
}

// A rule a record breaks is marked; nothing is repaired.
export function markBroken(model, r) {
  const says = [];
  for (const rule of r.coll.schema.rules) { if (rule.all) continue; try { if (broken(model, r.coll, rule.ast, r)) says.push(rule.says); } catch { /* reported by the check */ } }
  put(r.el, 'data-marble-broken', says.join(' · ') || null);
}
// A button whose act cannot be done now is dimmed, and says why when pressed.
export function markCannot(model, root) {
  for (const b of root.querySelectorAll('[data-marble-do]')) {
    const verb = b.getAttribute('data-marble-do').trim();
    let why = null;
    if (/^[a-z][\w-]*$/.test(verb) && !VERBS.has(verb)) { try { why = cannot(model, recordOf(model, b), verb); } catch { /* it says so when pressed */ } }
    put(b, 'data-marble-cannot', why || null);
  }
}
// A panel is there only while what it says holds (data-marble-when), and an item
// while it answers what its list asks. One being typed in stays until it is left.
export function markUnseen(model) {
  const out = leftOut(model), at = model.root.ownerDocument?.activeElement ?? model.root.activeElement;
  for (const el of out) if (at && el.contains(at) && !el.hasAttribute('data-marble-unseen')) out.delete(el);
  for (const w of model.whens) if (!shownNow(model, w)) out.add(w.el);
  for (const el of model.root.querySelectorAll('[data-marble-unseen]')) if (!out.has(el)) el.removeAttribute('data-marble-unseen');
  for (const el of out) put(el, 'data-marble-unseen', '');
}
const put = (el, name, v) => { if (v === null) { if (el.hasAttribute(name)) el.removeAttribute(name); } else if (el.getAttribute(name) !== v) el.setAttribute(name, v); };
