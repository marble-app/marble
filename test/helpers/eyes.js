// What somebody sees of other people, measured on their screen while it happens.
//
// The numbers are the ones the design was made to: how much of the window other
// people's marks take, how many there are at once, how much more than the change
// they mark, how much they cover, and how long they stay.
export async function watch(page) {
  await page.evaluate(() => {
    const words = () => {
      const out = [];
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!n.data.trim() || n.parentElement.closest('script, style, template, option, [data-marble-panel]')) continue;
        const r = document.createRange(); r.selectNodeContents(n);
        for (const q of r.getClientRects()) if (q.width > 1 && q.bottom > 0 && q.top < innerHeight) out.push(q);
      }
      for (const e of document.querySelectorAll('input, select, button, textarea, img')) { const q = e.getBoundingClientRect(); if (q.width && q.bottom > 0 && q.top < innerHeight) out.push(q); }
      return out;
    };
    const over = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const E = (window.eyes = { frames: 0, ink: 0, peak: 0, crowd: 0, cover: 0, what: '', layer: 0, last: 0, forms: new Set(), who: new Set(), start: performance.now(), stop: false });
    const look = () => {
      if (E.stop) return;
      requestAnimationFrame(look);
      E.frames += 1;
      const root = document.querySelector('[data-marble-people]')?.shadowRoot, lit = [...(CSS.highlights ?? [])].filter(([n]) => n.startsWith('marble-'));
      if (root?.querySelector('.mk, .lab') || lit.length) E.layer += 1;
      let ink = 0;
      const seen = (e) => { for (let n = e; n && n !== root; n = n.parentNode) if (n.nodeType === 1 && (n.style.visibility === 'hidden' || n.style.display === 'none')) return false; return true; };
      const near = E.frames % 6 === 0 ? words() : null;
      const marks = [...(root?.querySelectorAll('.mk:not(.out)') ?? [])].filter(seen);
      const people = new Set();
      for (const m of marks) {
        E.forms.add(m.dataset.form);
        for (const i of m.children) {
          if (!seen(i)) continue;
          const r = i.getBoundingClientRect();
          ink += i.classList.contains('frame') ? (r.width + r.height) * 3 + (i.classList.contains('new') ? r.width * r.height * 0.08 : 0) : i.classList.contains('corner') ? 27 : r.width * r.height;
          if (i.classList.contains('who')) { E.who.add(i.textContent); people.add(i.textContent); }
          if (near && i.matches('.who, .old')) { const c = near.reduce((n, w) => n + over(r, w), 0); if (c > E.cover) { E.cover = c; E.what = `${m.dataset.form}: ${i.className}`; } }
        }
      }
      // A choice opened by a press is over the page because somebody asked for it.
      if (near) for (const l of root?.querySelectorAll('.lab:not(.bar)') ?? []) { if (!seen(l) || l.dataset.asked) continue; const r = l.getBoundingClientRect(), c = near.reduce((n, w) => n + over(r, w), 0); if (c > E.cover) { E.cover = c; E.what = `label: ${l.textContent}`; } }
      for (const [, h] of lit) for (const r of h) for (const q of r.getClientRects()) ink += q.width * q.height * 0.24;
      const pc = (ink / (innerWidth * innerHeight)) * 100;
      E.ink += pc; E.peak = Math.max(E.peak, pc);
      E.crowd = Math.max(E.crowd, new Set(marks.filter((m) => [...m.children].some(seen)).map((m) => m.dataset.group ?? m)).size);
      if (ink) E.last = performance.now();
    };
    requestAnimationFrame(look);
  });
  return {
    read: () => page.evaluate(() => ({ ...eyes, ink: eyes.ink / Math.max(1, eyes.frames), forms: [...eyes.forms], who: [...eyes.who], now: performance.now() })),
    stop: () => page.evaluate(() => { eyes.stop = true; }),
  };
}

// The page, or the copy of it that shows what a choice comes to, as somebody
// sees it: where every element is, what it says, and what is in every control.
export const seen = (page, preview = false) => page.evaluate((copy) => {
  const view = copy ? document.querySelector('[data-marble-preview]')?.shadowRoot.querySelector('.view') : null;
  if (copy && !view) return null;
  const root = copy ? view.querySelector('html') : document.documentElement, down = copy ? view.scrollTop : document.scrollingElement.scrollTop, out = {};
  for (const e of root.querySelectorAll('body [data-marble-id]')) {
    if (/^(script|style|template|option)$/.test(e.localName) || e.closest('template, .marble-ghost')) continue;
    const r = e.getBoundingClientRect(), c = e.cloneNode(true);
    for (const x of c.querySelectorAll('script, style, template, .marble-over, .marble-ghost, option, [data-marble-panel], [data-marble-preview], [data-marble-people]')) x.remove();
    out[e.dataset.marbleId] = { x: Math.round(r.left), y: Math.round(r.top + down), w: Math.round(r.width), h: Math.round(r.height), says: c.textContent.replace(/\s+/g, ' ').trim(), ...(e.matches('input, select, textarea') ? { value: e.type === 'checkbox' ? e.checked : e.value } : {}), dim: e.hasAttribute('data-marble-cannot') };
  }
  return out;
}, preview);
// Where two of those differ, beyond a pixel of rounding.
export function apart(a, b) {
  const out = [];
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[id], y = b[id];
    if (!x || !y) { out.push(`${id} is only in ${x ? 'the first' : 'the second'}`); continue; }
    for (const k of ['x', 'y', 'w', 'h']) if (Math.abs(x[k] - y[k]) > 1) out.push(`${id} ${k}: ${x[k]} and ${y[k]}`);
    for (const k of ['says', 'value', 'dim']) if (x[k] !== y[k]) out.push(`${id} ${k}: ${JSON.stringify(x[k])} and ${JSON.stringify(y[k])}`);
  }
  return out;
}
