// Words that answer to the room they are in.
//
//   data-marble-words="tight"      as wide as its longest line, so a bubble
//                                  holds its words with no gap beside them
//   data-marble-words="fill"       as large as fits the room it is in
//   data-marble-words="lines 3"    at most three lines, then `more`
//   data-marble-words="around"     goes round what is set down in it: anything
//                                  beside it that holds its place
//                                  (data-marble-hold="fixed")
//
// A browser can only say how words fall by laying them out, which is too slow to
// ask it over and over. So each word is measured once, in the type it is set in,
// and how it falls at any width or size is added up from those: finding the
// tightest width, the largest size or the way round a picture is arithmetic.
//
// The words in the file stay one element with its text in it. What is worked out
// is drawn by the page and is never in the file.
const W = '[data-marble-words]';
const CSS_TEXT = `
[data-marble-words~="tight"] { max-width: var(--marble-words-w, 100%); }
[data-marble-words~="fill"] { font-size: var(--marble-words-s, inherit) !important; line-height: var(--marble-words-l, 1.12) !important; }
[data-marble-words~="lines"]:not([data-marble-words-open]) { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: var(--marble-words-n, 3); overflow: hidden; }
[data-marble-words~="around"] { min-height: var(--marble-words-h, auto); }
:where(:has(> [data-marble-words~="around"])) { position: relative; }
[data-marble-words~="around"][data-marble-words-laid]:not(:focus) { color: transparent !important; }
[data-marble-words~="around"][data-marble-words-laid]:not(:focus) + .marble-words-lines { display: block; }
.marble-words-lines { display: none; position: absolute; inset: 0; pointer-events: none; }
.marble-words-lines > span { position: absolute; white-space: pre; }
.marble-words-more { font: inherit; font-size: .9em; background: none; border: 0; padding: 0; color: inherit; opacity: .72; cursor: pointer; }
`;
let ctx = null;
const widths = new Map(); // font → word → width
export function measurer(doc) {
  ctx ||= doc.createElement('canvas').getContext('2d');
  return (font, spacing = 0) => {
    if (!widths.has(font)) widths.set(font, new Map());
    const kept = widths.get(font);
    return (word) => { let w = kept.get(word); if (w === undefined) { ctx.font = font; kept.set(word, w = ctx.measureText(word).width); } return w + spacing * word.length; };
  };
}
// Words and the spaces after them, each with its width.
export function cut(text, width) {
  const out = [];
  for (const m of String(text).matchAll(/(\n)|([^\s-]+-?|-)([ \t\u00a0]*)/g)) out.push(m[1] ? { br: true } : { t: m[2], w: width(m[2]), s: m[3] ? width(' ') : 0 });
  return out;
}
// The lines the words fall into, `room(i, y)` wide: one number, or a list of
// [from, to] on one line. Returns [{ x, w, t, line }].
export function lay(words, room) {
  const out = [];
  let i = 0, line = 0;
  while (i < words.length && line < 2000) {
    const spans = [].concat(room(line)).map((r) => (typeof r === 'number' ? [0, r] : r));
    let put = false, broke = false;
    for (const [from, to] of spans) {
      let x = 0, t = '', w = 0;
      while (i < words.length && !words[i].br) {
        const k = words[i];
        if (t && x + k.w > to - from + 0.01) break;
        if (!t && k.w > to - from + 0.01 && (spans.length > 1 || to - from < 40)) break;
        t += k.t + (k.s ? ' ' : ''); w = x + k.w; x = w + k.s; i += 1;
      }
      if (t) { out.push({ x: from, w, t: t.trimEnd(), line }); put = true; }
      if (words[i]?.br) { i += 1; broke = true; break; }
    }
    line += 1;
    if (!put && !broke && !spans.length) continue;
  }
  return out;
}
const count = (words, w) => { const l = lay(words, () => w); return l.length ? l.at(-1).line + 1 : 0; };
export function tightest(words, most) {
  const n = count(words, most);
  if (n < 2) return Math.min(most, Math.ceil(lay(words, () => most)[0]?.w || 0) + 1);
  let lo = Math.max(...words.map((k) => k.w || 0)), hi = most;
  while (hi - lo > 0.5) { const mid = (lo + hi) / 2; if (count(words, mid) <= n) hi = mid; else lo = mid; }
  return Math.ceil(hi) + 1;
}
export function largest(words, at, w, h, lead, { least = 10, most = 160 } = {}) {
  let lo = least, hi = most;
  const ok = (s) => { const k = s / at, scaled = w / k; return Math.max(...words.map((x) => x.w || 0)) <= scaled && count(words, scaled) * s * lead <= h; };
  if (ok(hi)) return hi;
  while (hi - lo > 0.25) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; }
  return Math.floor(lo * 4) / 4;
}

export function typer(win, { quiet = (fn) => fn(), later = () => {} } = {}) {
  const doc = win.document, css = (e) => win.getComputedStyle(e);
  const of = (el) => { const c = css(el); return { c, size: parseFloat(c.fontSize), font: `${c.fontStyle} ${c.fontWeight} ${c.fontSize} ${c.fontFamily}`, space: parseFloat(c.letterSpacing) || 0, lead: parseFloat(c.lineHeight) || parseFloat(c.fontSize) * 1.4 }; };
  const inner = (e) => { const c = css(e); return { w: e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), h: e.clientHeight - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom) }; };
  const put = (el, name, v) => { if (el.style.getPropertyValue(name) === v) return; if (v) el.style.setProperty(name, v); else { el.style.removeProperty(name); if (!el.getAttribute('style')) el.removeAttribute('style'); } };
  let styled = false, measure = null;
  function one(el) {
    const how = el.getAttribute('data-marble-words').trim().split(/\s+/), text = el.textContent;
    if (!el.getClientRects().length || !text.trim()) return;
    if (how[0] === 'tight') {
      put(el, '--marble-words-w', '');
      const o = of(el), now = inner(el).w || el.getBoundingClientRect().width;
      const w = tightest(cut(text, measure(o.font, o.space)), now + 0.5);
      if (w < now) put(el, '--marble-words-w', `${w}px`);
    } else if (how[0] === 'fill') {
      const box = el.parentElement, room = inner(box);
      const others = [...box.children].filter((x) => x !== el && x.getClientRects().length && !/^(?:absolute|fixed)$/.test(css(x).position) && x.localName !== 'style').reduce((s, x) => s + x.getBoundingClientRect().height + (parseFloat(css(box).rowGap) || 0), 0);
      put(el, '--marble-words-s', '');
      const o = of(el), lead = 1.12, h = css(box).height && box.style.height !== 'auto' && box.clientHeight > 0 ? Math.max(24, room.h - others) : 1e6;
      put(el, '--marble-words-s', `${largest(cut(text, measure(o.font, o.space)), o.size, room.w - 1, h, lead)}px`);
    } else if (how[0] === 'lines') {
      put(el, '--marble-words-n', how[1] || '3');
      const next = el.nextElementSibling?.classList.contains('marble-words-more') ? el.nextElementSibling : null;
      const long = el.scrollHeight > el.clientHeight + 2;
      if (long && !next) { const b = doc.createElement('button'); b.type = 'button'; b.className = 'marble-words-more'; b.setAttribute('data-marble-transient', ''); b.textContent = 'More'; b.addEventListener('click', () => { const on = !el.hasAttribute('data-marble-words-open'); if (on) el.setAttribute('data-marble-words-open', ''); else el.removeAttribute('data-marble-words-open'); b.textContent = on ? 'Less' : 'More'; }); el.after(b); } else if (!long && next && !el.hasAttribute('data-marble-words-open')) next.remove();
    } else if (how[0] === 'around') {
      const box = el.parentElement, things = [...box.children].filter((x) => x !== el && x.getAttribute('data-marble-hold') === 'fixed' && x.getClientRects().length);
      let layer = el.nextElementSibling?.classList.contains('marble-words-lines') ? el.nextElementSibling : null;
      if (!layer) { layer = doc.createElement('div'); layer.className = 'marble-words-lines'; layer.setAttribute('data-marble-transient', ''); layer.setAttribute('aria-hidden', 'true'); el.after(layer); }
      const o = of(el), at = el.getBoundingClientRect(), up = box.getBoundingClientRect(), room = inner(el), gap = 12;
      const holes = things.map((x) => { const r = x.getBoundingClientRect(); return { l: r.left - at.left - gap, r: r.right - at.left + gap, t: r.top - at.top - 4, b: r.bottom - at.top + 4, round: parseFloat(css(x).borderRadius) >= r.width / 2 - 1 || /%/.test(css(x).borderRadius) }; });
      const lines = lay(cut(text, measure(o.font, o.space)), (i) => {
        const y0 = i * o.lead, y1 = y0 + o.lead; let free = [[0, room.w]];
        for (const h of holes) {
          if (h.b <= y0 || h.t >= y1) continue;
          let { l, r } = h;
          if (h.round) { const cy = (h.t + h.b) / 2, R = (h.b - h.t) / 2, dy = Math.max(0, y0 > cy ? y0 - cy : y1 < cy ? cy - y1 : 0), half = Math.sqrt(Math.max(0, R * R - dy * dy)) * ((h.r - h.l) / (h.b - h.t)), cx = (l + r) / 2; l = cx - half; r = cx + half; }
          free = free.flatMap(([a, b]) => (r <= a || l >= b ? [[a, b]] : [[a, Math.min(b, l)], [Math.max(a, r), b]])).filter(([a, b]) => b - a > 46);
        }
        return free;
      });
      const c = css(el), dx = at.left - up.left - box.clientLeft + parseFloat(c.paddingLeft), dy = at.top - up.top - box.clientTop + parseFloat(c.paddingTop);
      layer.style.font = c.font; layer.style.lineHeight = `${o.lead}px`; layer.style.letterSpacing = c.letterSpacing; layer.style.color = css(box).color;
      const html = lines.map((l) => `<span style="left:${(dx + l.x).toFixed(1)}px;top:${(dy + l.line * o.lead).toFixed(1)}px">${l.t.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>`).join('');
      if (layer.__was !== html) { layer.__was = html; layer.innerHTML = html; }
      put(el, '--marble-words-h', `${((lines.at(-1)?.line ?? 0) + 1) * o.lead}px`);
      if (!el.hasAttribute('data-marble-words-laid')) el.setAttribute('data-marble-words-laid', '');
    }
  }
  const watched = new WeakSet(), sizes = new WeakMap();
  const ro = typeof win.ResizeObserver !== 'undefined' ? new win.ResizeObserver((list) => { if (list.some((e) => { const k = `${Math.round(e.contentRect.width)}x${Math.round(e.contentRect.height)}`; if (sizes.get(e.target) === k) return false; sizes.set(e.target, k); return true; })) later(); }) : null;
  function run() {
    const all = [...doc.querySelectorAll(W)].filter((e) => !e.closest('template, [data-marble-transient]'));
    if (!all.length) return;
    measure ||= measurer(doc);
    if (!styled) { styled = true; const s = doc.createElement('style'); s.setAttribute('data-marble-transient', ''); s.textContent = CSS_TEXT; quiet(() => (doc.head || doc.documentElement).appendChild(s)); doc.fonts?.ready?.then?.(() => { widths.clear(); later(); }); }
    quiet(() => { for (const e of all) if (doc.activeElement !== e || !/around/.test(e.getAttribute('data-marble-words'))) one(e); });
    for (const e of all) { const p = e.parentElement; if (!watched.has(p)) { watched.add(p); ro?.observe(p); } }
  }
  return { run, one: (el) => quiet(() => one(el)) };
}
