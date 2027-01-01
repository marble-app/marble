// Fitting a box: a part in a place that has a height of its own (a tile on a
// phone, a pane, a slot in a dashboard) shows as much of itself as there is room
// for. Nothing asks for it. A part alone in its place that comes out taller than
// the place, where the place does not scroll, is given the least that puts it
// right, each step kept only while it is needed:
//
//   beside   wide and short: what is in it goes into two columns
//   tight    less room around things
//   less     what may yield (data-marble-hold="yield") goes, last first
//   few      a long list shows the items there is room for, and says how many
//            more there are; pressing that shows them
//   small    smaller type, never under four fifths
//   scroll   the rest is under the finger
//
// Nothing that holds firm is ever left out: before that, it scrolls. All of it is
// drawn by the page and none of it is in the file.
import { isListEl, isItemEl } from './core.js';

const PARTS = '[data-marble-part]:not([data-marble-hold="fixed"])';
const B = 'data-marble-boxed';
const CSS_TEXT = `
[${B}~="in"] { box-sizing: border-box !important; height: var(--marble-box) !important; min-height: 0 !important; max-height: none !important; margin-block: 0 !important; overflow-y: hidden !important; }
[${B}~="beside"] { display: flex !important; flex-flow: column wrap !important; align-content: stretch !important; gap: 10px 18px !important; }
[${B}~="beside"] > :not(style, script, template) { width: calc(50% - 9px) !important; max-width: calc(50% - 9px) !important; min-width: 0 !important; flex: 0 0 auto !important; margin-block: 0 !important; }
[${B}~="tight"] { padding: min(8px, var(--marble-pad, 8px)) !important; row-gap: 5px !important; line-height: 1.32 !important; }
[${B}~="tight"] > :not(style, script, template) { margin-block: 2px !important; }
[${B}~="tight"] :is(li, tr > *, [data-marble-part]) { padding-block: 2px !important; }
[${B}~="small"] { zoom: var(--marble-small, 1); }
[${B}~="scroll"] { overflow-y: auto !important; columns: auto !important; scrollbar-width: thin; }
table[${B}~="scroll"] { display: block !important; }
[data-marble-left-out] { display: none !important; }
.marble-more { font: inherit; font-size: .9em; color: inherit; opacity: .72; background: none; border: 0; padding: 3px 0; cursor: pointer; text-align: start; }
`;

export function boxer(win, { quiet = (fn) => fn(), later = () => {}, ease = null } = {}) {
  const doc = win.document;
  const css = (e) => win.getComputedStyle(e);
  const kids = (e) => [...e.children].filter((c) => !/^(?:style|script|template)$/.test(c.localName));
  const shown = (e) => e.getClientRects().length > 0;
  const open = new WeakSet(); // lists somebody asked to see the rest of
  let styled = false;
  const set = (el, word, on) => { const s = new Set((el.getAttribute(B) || '').split(' ').filter(Boolean)); if (on) s.add(word); else s.delete(word); if (s.size) el.setAttribute(B, [...s].join(' ')); else el.removeAttribute(B); };

  function clear(el) {
    el.removeAttribute(B);
    for (const v of ['small', 'pad', 'box']) el.style.removeProperty(`--marble-${v}`);
    if (!el.getAttribute('style')) el.removeAttribute('style');
    for (const x of el.querySelectorAll('[data-marble-left-out]')) x.removeAttribute('data-marble-left-out');
    for (const x of el.querySelectorAll('.marble-more')) x.remove();
  }
  // How tall its place is inside, when the place is a box: it has a height that
  // is not the part's own doing, and does not scroll.
  function roomFor(el) {
    const p = el.parentElement;
    if (!p || p.childElementCount > 6 || p === doc.body || p === doc.documentElement || p.closest('svg')) return null;
    if ([...p.children].some((k) => k !== el && !/^(?:style|script|template)$/.test(k.localName) && !(k.hasAttribute('data-marble-transient') && !k.hasAttribute('data-marble-of')) && shown(k))) return null;
    const c = css(p), e = css(el);
    if (/auto|scroll/.test(c.overflowY) || /absolute|fixed/.test(e.position) || /^(?:inline|contents)/.test(c.display)) return null;
    const room = p.clientHeight - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom);
    if (room < 24 || !(Math.max(el.getBoundingClientRect().height, el.scrollHeight) + parseFloat(e.marginTop) + parseFloat(e.marginBottom) > room + 1.5)) return null;
    // Large digits reach past their own line, so words can be past the part and the
    // place be only as tall as the part made it. Such a place grows with the part.
    return el.getBoundingClientRect().height > room + 1.5 || !grows(p, el) ? room : null;
  }
  function grows(p, el) {
    const was = el.getAttribute('style'), h = p.getBoundingClientRect().height;
    el.style.setProperty('min-height', `${el.getBoundingClientRect().height + 8}px`, 'important');
    const more = p.getBoundingClientRect().height > h + 4;
    if (was === null) el.removeAttribute('style'); else el.setAttribute('style', was);
    return more;
  }
  // Past its bottom, or in two columns past its side.
  const over = (el) => el.scrollHeight > el.clientHeight + 1 || el.getBoundingClientRect().height > parseFloat(el.style.getPropertyValue('--marble-box')) + 1.5 || ((/beside/.test(el.getAttribute(B) || '') || css(el).columnCount !== 'auto' || css(el).columnWidth !== 'auto') && el.scrollWidth > el.clientWidth + 2);
  function fit(el) {
    const had = el.hasAttribute(B);
    if (had) clear(el);
    // How wide things are first, and again whenever a step changes that.
    const wide = () => ease?.(el);
    if (had) wide();
    const room = shown(el) ? roomFor(el) : null;
    if (room === null) return;
    set(el, 'in', true);
    el.style.setProperty('--marble-box', `${room}px`);
    if (!over(el)) return;
    if (el.clientWidth >= 300 && el.clientWidth > el.clientHeight * 1.25 && kids(el).filter(shown).length > 1) { set(el, 'beside', true); wide(); if (!over(el)) return; }
    const beside = /beside/.test(el.getAttribute(B) || '');
    el.style.setProperty('--marble-pad', css(el).paddingTop);
    set(el, 'tight', true);
    if (!over(el)) return;
    const may = [...el.querySelectorAll('[data-marble-hold="yield"]')].filter((x) => shown(x) && !x.querySelector('[data-marble-hold="firm"], [data-marble-hold="fixed"]')).reverse();
    for (const x of may) { x.setAttribute('data-marble-left-out', ''); if (!over(el)) return; }
    // Two columns that did not help are taken back before anything is left out.
    if (beside) { set(el, 'beside', false); wide(); if (!over(el)) return; if (el.clientWidth >= 420) { set(el, 'beside', true); wide(); } }
    for (const s of [0.92, 0.86, 0.8]) { set(el, 'small', true); el.style.setProperty('--marble-small', s); wide(); if (!over(el)) return; }
    const lists = [...el.querySelectorAll('[data-marble-field]')].filter((l) => isListEl(l) && shown(l) && !open.has(l)).map((l) => ({ l, items: kids(l).filter((x) => isItemEl(x) && shown(x)) })).filter((x) => x.items.length > 2 && /block|list-item|flex|grid/.test(css(x.l).display) && x.items[1].getBoundingClientRect().top >= x.items[0].getBoundingClientRect().bottom - 2).sort((a, b) => b.items.length - a.items.length);
    for (const { l, items } of lists) {
      const more = doc.createElement('button');
      more.type = 'button'; more.className = 'marble-more'; more.setAttribute('data-marble-transient', '');
      more.addEventListener('click', () => { open.add(l); later(); });
      (l.localName === 'ul' || l.localName === 'ol' || l.localName === 'tbody' ? l.after(more) : l.append(more));
      let out = 0;
      while (items.length - out > 1 && over(el)) { items[items.length - 1 - out].setAttribute('data-marble-left-out', ''); out += 1; more.textContent = `${out} more`; }
      if (!out) more.remove();
      if (!over(el)) return;
    }
    // Still not: everything is there, under the finger.
    for (const x of el.querySelectorAll('[data-marble-left-out]')) x.removeAttribute('data-marble-left-out');
    for (const x of el.querySelectorAll('.marble-more')) x.remove();
    set(el, 'beside', false);
    el.style.setProperty('--marble-small', 0.9);
    set(el, 'scroll', true);
    wide();
  }
  const watched = new WeakSet(), sizes = new WeakMap();
  const ro = typeof win.ResizeObserver !== 'undefined' ? new win.ResizeObserver((list) => { if (list.some((e) => { const r = e.target.getBoundingClientRect(), k = `${Math.round(r.width)}x${Math.round(r.height)}`; if (sizes.get(e.target) === k) return false; sizes.set(e.target, k); return true; })) later(); }) : null;
  function run() {
    // A part alone in its place, as the file has it. Most are one of many.
    const all = [...doc.querySelectorAll(PARTS)].filter((e) => e.hasAttribute(B) || (e.parentElement && e.parentElement.childElementCount <= 6 && e.parentElement !== doc.body && !e.closest('[data-marble-transient], [data-marble-part][data-marble-hold="fixed"]') && kids(e.parentElement).filter((k) => !(k.hasAttribute('data-marble-transient') && !k.hasAttribute('data-marble-of'))).length === 1));
    // One told to keep its size since it was fitted has it back.
    const held = [...doc.querySelectorAll(`[${B}][data-marble-hold="fixed"]`)];
    if (held.length) quiet(() => { for (const e of held) clear(e); });
    if (!all.length) return;
    if (!styled) { styled = true; const s = doc.createElement('style'); s.setAttribute('data-marble-transient', ''); s.textContent = CSS_TEXT; quiet(() => (doc.head || doc.documentElement).appendChild(s)); }
    quiet(() => { for (const e of all) fit(e); });
    for (const e of all) if (!watched.has(e.parentElement)) { watched.add(e.parentElement); ro?.observe(e.parentElement); }
  }
  return { run };
}
