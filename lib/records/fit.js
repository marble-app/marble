// Fitting: what gives way when there is less room.
//
// A page that lists breakpoints says what it looks like at three widths of one
// window. A part can be dropped into any place at any width, so it says
// instead how much it matters beside what is next to it, and this works out
// the rest by measuring:
//
//   data-marble-hold="fixed"   keeps its size, whatever happens
//   data-marble-hold="firm"    gives way last
//   (nothing)                  gives way in between
//   data-marble-hold="yield"   gives way first
//
//   data-marble-fit="full compact line"   the forms it can take, widest first
//
// While things side by side do not fit, the one that matters least takes its
// next smaller form, then the next one up, and so on. Items of one list change
// together, so a list never shows two shapes at once. The same word works
// inside a part: a part in its compact form drops the pieces that yield, and on
// one line it keeps only what holds firm. A width may be given for a form
// ("full 20rem compact line"), which is then a floor for it.
//
// The form a part is in is data-marble-form, which the page draws and the file
// never holds, and a stylesheet can answer to it. What a form leaves out is out
// whatever display the page gives it (.pic { display: block }).
import { isItemEl, readFit, FORMS } from './core.js';
import { pinched } from './ease.js';

const FIT = '[data-marble-fit]';
const RANK = { yield: 0, firm: 2, fixed: 3 };
const rankOf = (el) => RANK[el.getAttribute('data-marble-hold')] ?? 1;
const CSS_TEXT = `
:where([data-marble-hold="yield"]) { flex-shrink: 1000; min-width: 0; }
:where([data-marble-hold="firm"]) { flex-shrink: .001; }
:where([data-marble-hold="fixed"]) { flex-shrink: 0; }
:where([data-marble-form="compact"]) :where([data-marble-hold="yield"]:not([data-marble-form])) { display: none !important; }
:where([data-marble-form="line"]) { display: flex; flex-flow: row nowrap; align-items: baseline; gap: .6em; min-width: 0; overflow: hidden; }
:where([data-marble-form="line"]) :where([data-marble-field], [data-marble-do], [data-marble-hold="yield"], output, button, input, select, textarea, p, img, svg, figure, label):where(:not([data-marble-hold="firm"], [data-marble-hold="fixed"], .marble-keep, .marble-keep *, :has([data-marble-hold="firm"], [data-marble-hold="fixed"], .marble-keep))) { display: none !important; }
:where([data-marble-form="line"] :is([data-marble-hold="firm"], .marble-keep)) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
:where(.marble-lens [data-marble-hold="fixed"]) { background-color: color-mix(in srgb, Highlight 34%, transparent); }
:where(.marble-lens [data-marble-hold="firm"]) { background-color: color-mix(in srgb, Highlight 22%, transparent); }
:where(.marble-lens [data-marble-hold="yield"]) { background-color: color-mix(in srgb, Highlight 7%, transparent); outline: 1px dashed color-mix(in srgb, Highlight 60%, transparent); }
`;

export function fitter(kit) {
  const { doc, win, quiet } = kit;
  const seen = new Map(); // the place that holds them → the width it was last fitted at
  let queued = false, lens = false, styled = false;

  // Is a part shown at a size it does not work at? Its contents run past its
  // edge, a value or a button breaks onto a second line, or words are left a
  // column too narrow to read.
  // The answer is kept with what it was measured from: the form it is in, its
  // size and all it holds. A row nothing has happened to is not measured again.
  const measured = new WeakMap();
  const cramped = (el) => faults(el) >= 1;
  // Words of two or three on a second line read well enough. They are a reason
  // for a list to take a smaller form when many of its items have them, and not
  // when one does (a row that is open, one long name). They are no reason to go down
  // to one line, which would leave out the buttons themselves.
  const crowded = (g) => { const shown = g.els.filter((el) => el.getClientRects().length); return shown.some(cramped) || (g.forms[g.at + 1]?.form !== 'line' && shown.filter((el) => faults(el) > 0).length > shown.length / 3); };
  function faults(el) {
    const of = `${el.getAttribute('data-marble-form')}|${el.clientWidth}|${el.clientHeight}|${el.scrollWidth}|${[...el.getElementsByTagName('select')].map((x) => x.selectedIndex).join()}|${el.innerHTML}`;
    const was = measured.get(el)?.find((m) => m.of === of);
    if (was) return was.is;
    const is = howTight(el);
    // One for each form it can take, since a fitting tries them in turn.
    measured.set(el, [{ of, is }, ...(measured.get(el) || [])].slice(0, 4));
    return is;
  }
  const rg = doc.createRange();
  const rowsOf = (a, line) => { rg.selectNodeContents(a); const at = []; for (const q of rg.getClientRects()) { const y = (q.top + q.bottom) / 2; if (q.width > 0.5 && !at.some((z) => Math.abs(z - y) < line * 0.6)) at.push(y); } return Math.max(1, at.length); };
  function howTight(el) {
    let n = el.scrollWidth > el.clientWidth + 1 && win.getComputedStyle(el).display !== 'inline' ? 1 : 0;
    for (const a of el.querySelectorAll('output, button, [data-marble-do], [data-marble-field], [data-marble-hold]')) {
      if (!a.getClientRects().length || a.closest('[data-marble-transient]:not([data-marble-of])')) continue;
      const cs = win.getComputedStyle(a);
      if (a.localName === 'select') { if (pinched(a, cs)) n += 1; continue; }
      // Squeezed until its words lie over what is next to it. (One that cuts its
      // words short with an ellipsis says so in its style.)
      if (cs.overflowX === 'visible' && cs.display !== 'inline' && !a.matches('input, select, textarea') && a.scrollWidth > a.clientWidth + 1) { n += 1; continue; }
      const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3;
      const inner = a.clientHeight ? a.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) : a.getBoundingClientRect().height;
      let lines = Math.round(inner / line);
      // One made tall for a finger has its words on one line all the same.
      if (lines > 1) lines = Math.min(lines, rowsOf(a, line));
      // A whole card that can be pressed has as many lines as it likes.
      if (a.matches('output, button, [data-marble-do]')) { if (lines > 1 && a.textContent.trim() && ![...a.children].some((k) => !k.hasAttribute('data-marble-drawn'))) n += lines === 2 && /\S\s+\S/.test(a.textContent.trim()) ? 0.01 : 1; } else if (lines > 2 && !a.children.length && a.getBoundingClientRect().width < parseFloat(cs.fontSize) * 6) n += 1;
    }
    return n;
  }
  const formsOf = (el) => readFit(el.getAttribute('data-marble-fit'));
  const px = (w, el) => { const n = parseFloat(w); return /rem$/.test(w) ? n * parseFloat(win.getComputedStyle(doc.documentElement).fontSize) : /em$|ch$/.test(w) ? n * parseFloat(win.getComputedStyle(el).fontSize) * (/ch$/.test(w) ? 0.55 : 1) : n; };
  // Things that change together: the items of a list, and any other on its own.
  function groupsIn(place) {
    const by = new Map();
    for (const el of place.children) {
      if (!el.matches(FIT) || el.closest('[data-marble-transient]:not([data-marble-of])')) continue;
      const key = isItemEl(el) ? `item ${rankOf(el)}` : el;
      if (!by.has(key)) by.set(key, { els: [], rank: rankOf(el), at: 0, forms: formsOf(el) });
      by.get(key).els.push(el);
    }
    return [...by.values()].filter((g) => g.forms.length);
  }
  const show = (g) => { for (const el of g.els) { const f = g.forms[g.at].form; if (el.getAttribute('data-marble-form') !== f) el.setAttribute('data-marble-form', f); if (f === 'line') keep(el); } };
  // On one line with nothing said to hold firm, a part keeps its name: its
  // heading, or the first thing it says.
  function keep(el) {
    if (el.querySelector('[data-marble-hold="firm"], [data-marble-hold="fixed"], .marble-keep')) return;
    const first = [...el.querySelectorAll('h1, h2, h3, h4, h5, h6, [data-marble-field]')].find((x) => !x.matches('input, select, textarea') && x.textContent.trim());
    first?.classList.add('marble-keep');
  }
  const reads = (el) => [el, ...el.querySelectorAll('*')].some((x) => x.getClientRects().length && ((x.matches('input, select, textarea, img, svg') && x.getBoundingClientRect().width > 4) || [...x.childNodes].some((n) => n.nodeType === 3 && n.data.trim())));
  const tooSmall = (g) => { const w = g.forms[g.at].width; return w ? g.els.some((el) => el.getClientRects().length && el.getBoundingClientRect().width < px(w, el) - 0.5) : false; };
  const over = (place, groups) => place.scrollWidth > place.clientWidth + 1 || groups.some((g) => tooSmall(g) || crowded(g));

  function fitPlace(place) {
    const groups = groupsIn(place);
    if (!groups.length || !place.getClientRects().length) return;
    // A form that would leave nothing to read is not one of them.
    for (const g of groups) if (g.forms.at(-1).form === 'line' && g.forms.length > 1) { g.at = g.forms.length - 1; show(g); if (g.els.some((el) => el.getClientRects().length && el.textContent.trim() && !reads(el))) g.forms = g.forms.slice(0, -1); }
    for (const g of groups) { g.at = 0; show(g); }
    const count = () => (place.scrollWidth > place.clientWidth + 1 ? 2 : 0) + groups.reduce((s, g) => s + (tooSmall(g) ? 1 : 0) + g.els.reduce((t, el) => t + faults(el), 0), 0);
    const atFirst = count();
    const order = groups.filter((g) => g.rank < 3 && g.forms.length > 1).sort((a, b) => a.rank - b.rank);
    let guard = 60;
    while (over(place, groups) && guard--) {
      const next = order.find((g) => g.at < g.forms.length - 1);
      if (!next) break;
      next.at += 1;
      show(next);
    }
    // One that gave way for nothing takes its room back, what matters most
    // first, and nothing ends up fuller than what matters more than it.
    const size = (g) => FORMS.indexOf(g.forms[g.at].form);
    for (const g of [...order].reverse()) {
      const floor = Math.max(-1, ...order.filter((o) => o.rank > g.rank).map(size));
      while (g.at > 0 && FORMS.indexOf(g.forms[g.at - 1].form) >= floor) {
        g.at -= 1;
        show(g);
        if (over(place, groups)) { g.at += 1; show(g); break; }
      }
    }
    // What was wrong is wrong in every form, so changing it took things away for nothing.
    if (groups.some((g) => g.at) && !groups.some((g) => g.at && tooSmall({ ...g, at: 0 })) && count() >= atFirst) for (const g of groups) { g.at = 0; show(g); }
    if (doc.contains(place)) seen.set(place, place.getBoundingClientRect().width);
  }
  const depth = (el) => { let n = 0; for (let e = el; e; e = e.parentElement) n += 1; return n; };
  const places = (root = doc) => [...new Set([...root.querySelectorAll(FIT)].filter((e) => !e.closest('[data-marble-transient]:not([data-marble-of])')).map((e) => e.parentElement))].filter(Boolean).sort((a, b) => depth(a) - depth(b));
  function run() {
    const all = places();
    if (!all.length && !doc.querySelector('[data-marble-hold]')) { ro?.disconnect(); seen.clear(); return; }
    if (!styled) { styled = true; const s = doc.createElement('style'); s.setAttribute('data-marble-transient', ''); s.textContent = CSS_TEXT; quiet(() => (doc.head || doc.documentElement).appendChild(s)); }
    quiet(() => { for (const p of all) fitPlace(p); });
    for (const p of [...seen.keys()]) if (!p.isConnected || !all.includes(p)) { ro?.unobserve(p); seen.delete(p); }
    for (const p of all) if (!watched.has(p)) { watched.add(p); ro?.observe(p); }
  }
  const watched = new WeakSet();
  const ro = typeof win.ResizeObserver !== 'undefined' ? new win.ResizeObserver((entries) => {
    // Only a change of width asks for a new form; a form changes heights.
    if (entries.some((e) => Math.abs((seen.get(e.target) ?? -1) - e.target.getBoundingClientRect().width) > 0.5)) later();
  }) : null;
  function later() { if (queued) return; queued = true; win.requestAnimationFrame(() => { queued = false; run(); }); }
  win.addEventListener('resize', later);
  doc.fonts?.ready?.then?.(later);

  return {
    run,
    // The same on a copy of the page, for the lists something was done in.
    among(root, changed) { for (const p of places(root)) if (changed.some((el) => p.contains(el) || el.contains(p))) fitPlace(p); },
    later,
    form: (el) => el.closest(FIT)?.getAttribute('data-marble-form') || null,
    // Shade the page by what holds its place, to see what will go first.
    lens(on = !lens) { lens = !!on; quiet(() => { doc.body.classList.toggle('marble-lens', lens); if (!doc.body.getAttribute('class')) doc.body.removeAttribute('class'); }); return lens; },
    // Say how much a part matters: a change to the file, undone like any other.
    hold(el, how) {
      if (how !== null && !(how in RANK)) throw new Error('a part holds fixed, firm or yield, or null for neither');
      const p = kit.file([{ el, name: 'data-marble-hold', value: how }]);
      run();
      return p;
    },
  };
}
