// How a copied part keeps its look: the page's style rules that reach any
// element of the copy, rewritten to hold inside the part alone, so the part
// looks the same where it is pasted. Runs in a page (it reads the CSSOM).
//
// For each rule that matches a copied element in the page it came from, the
// selector is cut down to the shortest ending that still picks out exactly
// the same elements inside the copy (`.answer .fig p` becomes `.fig p`; the
// part's root becomes `:scope`), then padded back to the specificity it had,
// so the rules still win in the same order. Everything goes in one
//
//   <style data-marble-look>@scope { … }</style>
//
// as the part's first child: a <style> inside an element with `@scope {}`
// holds for that element and what is inside it, and nothing else.
//
// Tokens stay the page's: `var(--ink)` becomes `var(--ink, <its value here>)`,
// so a page that has --ink draws the part in its own palette and one that does
// not falls back to the colour it had. What the part inherited from around it
// (font, colour, line height) is written on :scope, where the part says nothing
// of its own. @keyframes and @font-face it uses come along.
//
// Two things belong to the place and not to the part, so they stay behind:
//
//   where it was put   a float, a share of the column it floated in, a margin
//                      kept for something beside it, a cell of a grid
//   the window         `@media (max-width: 560px)` asks how wide the window is.
//                      A part is as wide as wherever it lands, so its rules ask
//                      that: the part is a container (named marble-part), and
//                      what is in it answers to the part's own width.

const INHERITED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-transform', 'white-space', 'font-variant-numeric', 'font-feature-settings', 'direction', 'hyphens', 'text-wrap'];
const DYNAMIC = /::?(?:before|after|marker|placeholder|selection|first-line|first-letter|backdrop|file-selector-button|-webkit-[\w-]+|-moz-[\w-]+)(?:\([^)]*\))?|:(?:hover|focus-visible|focus-within|focus|active|visited|link|any-link|target|checked|placeholder-shown|autofill|user-invalid|user-valid|popover-open|open)\b/g;

// What something is for now: late, pressed, saved. A rule about it comes along
// whether or not it is so at this moment, as it may be so in the copy.
const ABOUT = String.raw`\[(?:data-marble-is|aria-[\w-]+|data-(?!marble-)[\w-]+)\s*(?:[~|^$*]?=\s*(?:"[^"]*"|'[^']*'|[^\]"']*))?(?:\s+[is])?\]`;
const STATE = new RegExp(String.raw`:(?:not|is|where|has)\((?:[^()]|\([^()]*\))*?${ABOUT}(?:[^()]|\([^()]*\))*\)|${ABOUT}`, 'g');
// The same without what comes and goes: label:has(:checked) asks for a label, and one
// with nothing left to ask in its brackets asks nothing.
function still(sel) {
  let s = sel.replace(DYNAMIC, '');
  for (let was = null; was !== s;) { was = s; s = s.replace(/([(,])\s*,/g, '$1').replace(/,\s*\)/g, ')').replace(/:(?:has|is|where|not)\(\s*(?:[>+~]\s*)?\)/g, ''); }
  return s.trim() || '*';
}
const ANY = (c) => c.replace(STATE, '') || '*';
const nowOf = (c) => [...(c.match(STATE) || []), ...(c.match(DYNAMIC) || [])].join('');
// Split at the top level, outside brackets, parens and quotes.
function splitTop(s, test) {
  const out = []; let cur = '', depth = 0, q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === q && s[i - 1] !== '\\') q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth--;
    if (depth === 0 && test(c)) { out.push(cur); out.push(c); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}
// "a  > b c" → { compounds: ['a', 'b', 'c'], combs: ['>', ' '] }
function parts(sel) {
  const toks = splitTop(sel.trim(), (c) => c === ' ' || c === '>' || c === '+' || c === '~' || c === '\n' || c === '\t');
  const compounds = [], combs = [];
  let pending = null;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (i % 2 === 1) { if (t === ' ' || t === '\n' || t === '\t') pending = pending || ' '; else pending = t; continue; }
    if (!t.trim()) continue;
    if (compounds.length) combs.push(pending || ' ');
    compounds.push(t.trim());
    pending = null;
  }
  return { compounds, combs };
}
function join({ compounds, combs }, from) {
  let s = compounds[from];
  for (let i = from + 1; i < compounds.length; i++) s += (combs[i - 1] === ' ' ? ' ' : ` ${combs[i - 1]} `) + compounds[i];
  return s;
}

// Specificity, near enough to keep rules in the order they won.
function specificity(sel) {
  let s = sel.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '');
  let a = 0, b = 0, c = 0;
  s = s.replace(/:(?:is|not|has)\(((?:[^()]|\([^()]*\))*)\)/g, (_, inner) => {
    const best = inner.split(',').map(specificity).sort((x, y) => (y[0] - x[0]) || (y[1] - x[1]) || (y[2] - x[2]))[0] || [0, 0, 0];
    a += best[0]; b += best[1]; c += best[2];
    return ' ';
  });
  s = s.replace(/\[[^\]]*\]/g, () => { b++; return ' '; });
  s = s.replace(/"[^"]*"|'[^']*'/g, ' ');
  a += (s.match(/#[\w-]+/g) || []).length;
  b += (s.match(/\.[\w-]+/g) || []).length;
  b += (s.match(/(^|[^:]):(?!:)[\w-]+/g) || []).length;
  c += (s.match(/::[\w-]+/g) || []).length;
  c += (s.match(/(^|[\s>+~(,])[a-zA-Z][\w-]*/g) || []).length;
  return [a, b, c];
}
function pad(sel, want, have) {
  // :not() of something nothing carries adds its specificity and matches everything.
  let extra = '';
  for (let i = have[0]; i < want[0]; i++) extra += ':not(#marble-none)';
  for (let i = have[1]; i < want[1]; i++) extra += ':not(.marble-none)';
  for (let i = have[2]; i < want[2]; i++) extra += ':not(marble-none)';
  if (!extra) return sel;
  // Before a pseudo-element, which must come last.
  const m = sel.match(/::?(?:before|after|marker|placeholder|selection|first-line|first-letter|backdrop|file-selector-button)(?:\([^)]*\))?$/);
  return m ? sel.slice(0, m.index) + extra + m[0] : sel + extra;
}

// Inside @scope a selector is read as a descendant of the root; the rule
// should reach the root too. Two alternatives: the first step on the root
// (:where(:scope) adds no specificity), or anywhere below it.
function scoped(sel) {
  const p = parts(sel);
  const first = p.compounds[0];
  const at = first.indexOf('::');
  const onRoot = { compounds: [at >= 0 ? `${first.slice(0, at)}:where(:scope)${first.slice(at)}` : `${first}:where(:scope)`, ...p.compounds.slice(1)], combs: p.combs };
  return `${join(onRoot, 0)}, :where(:scope) ${sel}`;
}

// `@media (max-width: 560px)` → `(max-width: 560px)`, when width is all it asks.
const WIDTH = /^\(\s*(?:(?:min-|max-)?(?:width|inline-size)\s*:\s*[^()]+|[^()]*\b(?:width|inline-size)\b[^()]*[<>=][^()]*)\)$/;
export function widthOnly(cond) {
  const m = /^@media\s+(.*)$/s.exec(cond);
  if (!m) return null;
  const terms = m[1].replace(/^(?:only\s+)?(?:screen|all)\s+and\s+/i, '').split(/\s+and\s+/i).map((t) => t.trim());
  return terms.length && terms.every((t) => WIDTH.test(t)) ? terms.map((t) => t.replace(/device-width/g, 'width')).join(' and ') : null;
}

function safeMatches(el, sel) { try { return el.matches(sel); } catch { return false; } }
function safeAll(root, sel) { try { return [...root.querySelectorAll(sel)]; } catch { return null; } }

// Rules, flattened, each with the conditions it sat under.
function* rulesOf(list, conds = []) {
  for (const r of list) {
    // Nested style rules are relative to their parent's selector; they are
    // read with it, not on their own.
    if (r.type === 1 /* style */) { yield { rule: r, conds }; continue; }
    if (r.type === 4 /* media */) { yield* rulesOf(r.cssRules, [...conds, `@media ${r.conditionText || r.media.mediaText}`]); continue; }
    if (r.type === 12 /* supports */) { yield* rulesOf(r.cssRules, [...conds, `@supports ${r.conditionText}`]); continue; }
    if (r.constructor?.name === 'CSSContainerRule') { yield* rulesOf(r.cssRules, [...conds, `@container ${r.containerName ? r.containerName + ' ' : ''}${r.containerQuery || r.conditionText}`]); continue; }
    if (r.constructor?.name === 'CSSLayerBlockRule' || r.constructor?.name === 'CSSScopeRule') { if (r.cssRules) yield* rulesOf(r.cssRules, conds); continue; }
    if (r.type === 7 /* keyframes */ || r.type === 5 /* font-face */) yield { rule: r, conds, global: true };
  }
}

const PLACE = /:(?:first|last|only|nth|nth-last)-child/;
const THINGS = ':where(:not([data-marble-look]))';
const FONTS = ['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'font-variant-numeric'];
// The size a rule gives, said on its own or in the shorthand.
function sizeIn(style) {
  const own = style.getPropertyValue('font-size');
  if (own) return own;
  const all = style.getPropertyValue('font');
  return all ? (/(?:^|\s)((?:[\d.]+(?:px|r?em|%|pt|vw|cqi)|calc\([^)]*\)|max\([^)]*\)|clamp\([^)]*\)))(?=[\s/])/.exec(all)?.[1] ?? all) : null;
}
// A shorthand that holds a var() cannot be read back once a longhand of it is
// set beside it: `font: 13px var(--ui); font-variant-numeric: tabular-nums`
// comes out of the browser as `font-size: ; font-family: ; …`. What it came to
// on an element it reaches is what it said.
function whole(style, text, first, view) {
  if (!/:\s*(?:;|$|!)/.test(text) || !first) return text;
  const cs = view.getComputedStyle(first.el, first.piece);
  return text.replace(/([\w-]+):\s*(!important)?\s*(?=;|$);?/g, (m, name, weight) => {
    const v = name.startsWith('--') || /^font-(?!size$|family$|weight$|style$|stretch$)/.test(name) ? '' : cs.getPropertyValue(name);
    return v ? `${name}: ${v}${weight ? ' !important' : ''};` : '';
  });
}
// Every token with the value it had here, in place of any other fallback: a
// rule that says var(--ui, inherit) had --ui on its page, and will not have it
// on every other.
function carryTokens(css, values) {
  let out = '', at = 0;
  const re = /var\(\s*(--[\w-]+)\s*/g;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    let i = re.lastIndex, depth = 1;
    while (i < css.length && depth) { if (css[i] === '(') depth++; else if (css[i] === ')') depth--; i++; }
    const rest = css.slice(re.lastIndex, i - 1);
    out += css.slice(at, m.index) + (values.has(m[1]) ? `var(${m[1]}, ${values.get(m[1])})` : `var(${m[1]}${rest ? carryTokens(rest, values) : ''})`);
    at = re.lastIndex = i;
  }
  return out + css.slice(at);
}
// Ways of not saying: what is around it has the answer.
const UNSAID = /^(?:inherit|unset|currentcolor)$/i;
// Said as a share of something: of the size around it, of the window. Handed
// down, it is what that came to, and in another place it would come to another.
const SHARE = /[\d.](?:em|ex|ch|lh|%|[sld]?v(?:w|h|min|max|i|b)|cq(?:w|h|i|b|min|max))\b|[\d.]%|^(?:larger|smaller|bolder|lighter|initial|revert|revert-layer)$/;
// Its tokens read where `el` is.
function settle(text, el, view) {
  const cs = view.getComputedStyle(el);
  let was = null;
  for (let i = 0; i < 6 && was !== text; i++) { was = text; text = text.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g, (m, name, or) => cs.getPropertyValue(name).trim() || or || ''); }
  return text;
}

// lookOf(pairs, copyRoot, doc) → CSS text, or '' when nothing reaches it.
// pairs: Map(copy element → page element it came from).
export function lookOf(pairs, copyRoot, doc = document) {
  const box = doc.createElement('div');
  const parent = copyRoot.parentNode;
  const next = copyRoot.nextSibling;
  box.appendChild(copyRoot);
  const copyEls = [copyRoot, ...copyRoot.querySelectorAll('*')].filter((e) => pairs.has(e));
  const srcSet = new Set(copyEls.map((e) => pairs.get(e)));
  const toCopy = new Map(copyEls.map((e) => [pairs.get(e), e]));
  const out = [];
  const globals = [];
  const vars = new Set();
  const animations = new Set();
  const fonts = new Set();
  const notes = { rules: 0, kept: 0, lost: 0 };
  const view = doc.defaultView;
  const srcRoot = pairs.get(copyRoot);
  // A copy that had to be wrapped (a field, a list of one) has a root the page
  // never held: what was around the thing inside it is what was around it.
  const near = srcRoot || pairs.get(copyEls[0]);
  // Can the part be the room its insides ask about? Only something that takes
  // the width it is given: a word in a line or a table takes its contents'.
  const roomy = !!srcRoot && !/^(?:inline|contents|table|ruby)/.test(view.getComputedStyle(srcRoot).display) && srcRoot.namespaceURI !== 'http://www.w3.org/2000/svg' && !srcRoot.matches('button, input, select, textarea, img, video, canvas, summary');
  let asked = false; // something in it asks how wide it is
  const rooms = new Set(['marble-part']);
  const ownWidths = [];
  const seen = new Map();
  let ownSize = null; // the root's own font-size, where it is a share of what was around it
  const setOnRoot = new Set();

  // The page's own sheets: not one a host or a script put in for the page
  // alone (data-marble-transient), which every page of that host has already.
  const sheets = [...doc.styleSheets].filter((s) => {
    if (s.ownerNode?.closest?.('[data-marble-transient]')) return false;
    try { return !!s.cssRules; } catch { return false; }
  });
  const all = [];
  for (const sheet of sheets) for (const item of rulesOf(sheet.cssRules)) all.push(item);

  const noteDecls = (text) => {
    for (const m of text.matchAll(/var\(\s*(--[\w-]+)/g)) vars.add(m[1]);
    for (const m of text.matchAll(/animation(?:-name)?\s*:\s*([^;]+)/g)) for (const w of m[1].split(/[\s,]+/)) animations.add(w);
    for (const m of text.matchAll(/font-family\s*:\s*([^;]+)/g)) for (const w of m[1].split(',')) fonts.add(w.trim().replace(/^["']|["']$/g, ''));
  };

  // What is said of a property around the root, by the nearest that says anything.
  // A longhand set through a shorthand that holds a var() reads as '' in the
  // CSSOM (body { font: 14px/1.5 var(--ui) }), so the font longhands also look
  // for the shorthand, and the shorthand is what gets written.
  const FONT = new Set(FONTS);
  // A browser gives a line height back in pixels, and "one and a half times the
  // words" is not that: a headline inside has taller lines. Words of another
  // size, in what is copied, show which of the two was said.
  const leading = (a) => {
    const of = (e) => { const c = view.getComputedStyle(e); return [parseFloat(c.lineHeight), parseFloat(c.fontSize)]; };
    const [high, size] = of(a);
    if (!(high > 0)) return view.getComputedStyle(a).lineHeight;
    const times = high / size;
    for (const e of [...srcSet].slice(0, 400)) {
      const [h, s] = of(e);
      if (Math.abs(s - size) < 0.5) continue;
      if (Math.abs(h - s * times) < 0.1) break;
      if (Math.abs(h - high) < 0.1) return `${high}px`;
    }
    return String(Math.round(times * 1000) / 1000);
  };
  const cameTo = (a, prop) => (prop === 'line-height' ? leading(a) : view.getComputedStyle(a).getPropertyValue(prop));
  let ancestors = null;
  function around(prop) {
    if (!near?.parentElement) return null;
    if (!ancestors) {
      const plain = all.filter(({ rule, conds, global }) => !global && !conds.length && rule.style && (rule.style.getPropertyValue('font') || INHERITED.some((p) => rule.style.getPropertyValue(p) || [...rule.style].includes(p))));
      // The number before a step is small and grey; the step is not. Only a rule
      // that is about the element, and is so now, hands anything down.
      const weight = (a, text) => splitTop(text, (c) => c === ',').map((x) => x.trim()).filter((sel) => sel && sel !== ',' && !/::|:(?:before|after|first-line|first-letter)\b/.test(sel) && safeMatches(a, sel)).map(specificity).sort((x, y) => y[0] - x[0] || y[1] - x[1] || y[2] - x[2])[0];
      ancestors = [];
      for (let a = near.parentElement; a && a.nodeType === 1; a = a.parentElement) {
        ancestors.push({ a, rules: plain.map(({ rule }) => ({ rule, w: weight(a, rule.selectorText) })).filter((x) => x.w).sort((x, y) => x.w[0] - y.w[0] || x.w[1] - y.w[1] || x.w[2] - y.w[2]) });
      }
    }
    for (const { a, rules } of ancestors) {
      let v = null, strong = false;
      const says = (value, important, font = false) => { if (value && (important || !strong)) { v = { value, font }; strong = important; } };
      const read = (style) => {
        const own = style.getPropertyValue(prop), all = FONT.has(prop) ? style.getPropertyValue('font') : '';
        if (own) says(own, style.getPropertyPriority(prop) === 'important');
        else if (all) says(all, style.getPropertyPriority('font') === 'important', true);
        else if (FONT.has(prop) && [...style].includes(prop)) says(cameTo(a, prop), style.getPropertyPriority(prop) === 'important');
      };
      for (const { rule } of rules) read(rule.style);
      if (a.style) read(a.style);
      if (!v) continue;
      const plainly = settle(v.value, a, view).trim();
      if (UNSAID.test(plainly)) continue;
      if (v.font) return { font: v.value, value: prop === 'font-size' && SHARE.test(sizeIn({ getPropertyValue: (n) => (n === 'font' ? plainly : '') }) || '') ? view.getComputedStyle(a).fontSize : null, at: a };
      return { value: (prop !== 'line-height' || !/^[\d.]+$/.test(plainly)) && !/^(?:color|font-family)$/.test(prop) && SHARE.test(plainly) ? view.getComputedStyle(a).getPropertyValue(prop) : v.value, at: a };
    }
    return null;
  }

  for (const { rule, conds, global } of all) {
    if (global) { globals.push(rule); continue; }
    let decls = rule.style?.cssText;
    if (!decls) continue;
    const sels = splitTop(rule.selectorText, (c) => c === ',').filter((_, i) => i % 2 === 0).map((s) => s.trim()).filter(Boolean);
    const kept = [], onRoot = [], handed = [];
    let first = null; // an element it reaches, and which piece of it
    // Which of its conditions ask a width that the part should answer now.
    const conditions = !roomy ? conds : conds.map((c) => {
      const w = widthOnly(c);
      if (w) return `@container marble-part ${w}`;
      return c;
    });
    const turned = conditions.some((c, i) => c !== conds[i]);
    // A container left outside the copy: the part stands in for it.
    const outside = roomy && conds.some((c) => c.startsWith('@container'));
    for (const sel of sels) {
      const test = still(sel);
      const p = parts(sel), ptest = parts(test), last = ptest.compounds.length - 1;
      const turns = sel.search(STATE) >= 0 && p.compounds.length === ptest.compounds.length;
      const found = (t) => { const q = t.replace(/[>+~]\s*$/, '').trim() || '*'; if (!seen.has(q)) seen.set(q, (safeAll(doc, q) || []).filter((h) => srcSet.has(h))); return seen.get(q); };
      // Which copied elements it should reach, and the shortest ending that
      // reaches exactly those inside the copy. What is around the copy is as it
      // is; what is in it may be any way the rule asks about.
      let mine = [], want = new Set(), chosen = null;
      for (let k = 0; k <= last && k < p.compounds.length; k++) {
        const inside = turns ? { compounds: ptest.compounds.map((c, n) => (n < k ? c : ANY(c))), combs: ptest.combs } : ptest;
        if (turns && k < last && inside.compounds[k] === '*' && ptest.compounds[k] !== '*') {
          const names = [...ptest.compounds[k].matchAll(/\[\s*([\w-]+)/g)].map((m) => m[1]);
          if (!names.some((n) => [...srcSet].some((e) => e.hasAttribute(n)))) continue;
        }
        if (turns || !k) { mine = found(turns ? join(inside, 0) : test); want = new Set(mine.map((h) => toCopy.get(h))); }
        if (!mine.length) { if (turns) continue; break; }
        const inCopy = safeAll(box, join(inside, k));
        if (!inCopy) continue;
        const reach = inCopy.filter((e) => pairs.has(e));
        if (reach.length === want.size && reach.every((e) => want.has(e))) { chosen = join(p, k); break; }
      }
      if (!mine.length) continue;
      notes.rules++;
      first ||= { el: mine[0], piece: /::?(before|after|marker|placeholder|first-line|first-letter)\b/.exec(sel)?.[0].replace(/^:?/, ':') ?? null };
      if (!chosen && want.size === 1 && want.has(copyRoot)) {
        // The part's root alone: :scope, with the pseudo-parts the rule had.
        const tail = p.compounds[p.compounds.length - 1];
        chosen = `:scope${nowOf(tail)}`;
      }
      if (!chosen) { notes.lost++; continue; }
      // Which child it is of what holds it. The part's root is that no longer,
      // wherever it lands; and the first thing in the root comes after this.
      if (PLACE.test(chosen)) {
        if (want.has(copyRoot)) {
          const tail = p.compounds[p.compounds.length - 1];
          if (want.size === 1) chosen = `:scope${nowOf(tail)}`;
          else { const own = pad(`:scope${nowOf(tail)}`, specificity(sel), specificity(':scope')); (turned ? onRoot : kept).push(own); }
        }
        if ([...want].some((e) => e.parentElement === copyRoot)) chosen = chosen.replace(/:first-child/g, `:nth-child(1 of ${THINGS})`).replace(/:only-child/g, `:nth-child(1 of ${THINGS}):last-child`).replace(/:nth-child\(((?:(?! of )[^()])*)\)/g, `:nth-child($1 of ${THINGS})`);
      }
      const padded = pad(chosen, specificity(sel), specificity(chosen));
      const text = chosen.startsWith(':scope') ? padded : scoped(padded);
      const plain = !/::?(?:before|after|marker|placeholder|selection|first-|backdrop|file-)/.test(sel) && test === sel && !turns;
      if (want.has(copyRoot)) {
        if (plain && !conds.length) {
          // `font: inherit` is a way of not saying.
          const says = (name) => { const v = rule.style.getPropertyValue(name); return v && !UNSAID.test(v); };
          // It outranks what is written on :scope, and what it asks for is not
          // around the copy; so what it was is said again right behind it.
          const mine = specificity(sel);
          if (mine[0] || mine[1]) for (const name of INHERITED) {
            if (!UNSAID.test(rule.style.getPropertyValue(name)) || !around(name)) continue;
            const { value, at } = around(name);
            if (value) noteDecls(`${name}: ${value};`);
            handed.push(`${pad(':scope', mine, specificity(':scope'))} { ${name}: ${value ?? cameTo(at, name)} }`);
          }
          for (const name of rule.style) if (says(name)) setOnRoot.add(name);
          if (says('font')) for (const name of FONTS) setOnRoot.add(name);
          const w = rule.style.getPropertyValue('width');
          if (w) ownWidths.push(w);
        }
        const size = plain && conds.every((c) => !c.startsWith('@media') || view.matchMedia(c.slice(7)).matches) ? sizeIn(rule.style) : null;
        if (size !== null) ownSize = size;
      }
      // Nothing can ask itself how wide it is, so a rule for the part's own
      // element goes on asking the window.
      (turned && want.has(copyRoot) ? onRoot : kept).push(text);
      if (turned && want.has(copyRoot) && want.size > 1) kept.push(text);
    }
    if (!kept.length && !onRoot.length) continue;
    decls = whole(rule.style, decls, first, view);
    notes.kept++;
    noteDecls(decls);
    const wrap = (sel, under) => { let text = `${sel.join(', ')} { ${decls} }`; for (let i = under.length - 1; i >= 0; i--) text = `${under[i]} { ${text} }`; return text; };
    if (onRoot.length) out.push(wrap(onRoot, conds));
    if (kept.length) {
      out.push(wrap(kept, conditions));
      out.push(...handed);
      if (turned) asked = true;
      if (outside) { asked = true; for (const c of conds) { const m = /^@container\s+([a-zA-Z_][\w-]*)\s+\(/.exec(c); if (m && !/^(?:not|style|scroll-state)$/.test(m[1])) rooms.add(m[1]); } }
    }
  }

  // What the root inherited from around it, written on :scope.
  const inherited = [];
  if (near?.parentElement) {
    let shorthand = null;
    const longhands = [];
    for (const prop of INHERITED) {
      if (setOnRoot.has(prop) || srcRoot?.style?.getPropertyValue(prop)) continue;
      // A button centres its words whatever is said around it.
      if (srcRoot && !prop.startsWith('--') && view.getComputedStyle(srcRoot).getPropertyValue(prop) !== view.getComputedStyle(srcRoot.parentElement).getPropertyValue(prop)) continue;
      const said = around(prop);
      if (said?.font) shorthand = shorthand || said.font;
      if (said?.value) longhands.push(`${prop}: ${said.value}`);
    }
    // The shorthand first, so a nearer longhand still wins over it.
    // Where the part says some of it itself, only the rest is written.
    if (shorthand && [...FONT].some((p) => setOnRoot.has(p))) {
      const probe = doc.createElement('span');
      probe.style.font = settle(shorthand, near.parentElement, view);
      for (const p of FONT) { const v = probe.style.getPropertyValue(p); if (v && !setOnRoot.has(p) && !longhands.some((l) => l.startsWith(`${p}:`))) inherited.push(`${p}: ${v}`); }
    } else if (shorthand) { inherited.push(`font: ${shorthand}`); noteDecls(`font: ${shorthand};`); }
    for (const d of longhands) { inherited.push(d); noteDecls(`${d};`); }
  }
  if (inherited.length) out.unshift(`:scope { ${inherited.join('; ')} }`);
  if (srcRoot) {
    const cs = view.getComputedStyle(srcRoot), placed = [];
    // Nine tenths of what was around it is not nine tenths of what will be.
    if (ownSize && /em\b|%/.test(ownSize.replace(/rem\b/g, ''))) placed.push(`font-size: ${cs.fontSize}`);
    // A tag that flows in words was a box where a grid or a row held it.
    const held = srcRoot.parentElement && view.getComputedStyle(srcRoot.parentElement).display;
    if (/flex|grid/.test(held) && cs.display === 'block' && /^(?:a|abbr|b|cite|code|em|i|kbd|label|mark|output|q|s|small|span|strong|sub|sup|time|u)$/.test(srcRoot.localName)) placed.push('display: block');
    if (cs.display !== 'inline' && cs.display !== 'contents') {
      const px = (v) => Math.abs(parseFloat(v) || 0);
      if (cs.float !== 'none') placed.push('float: none', 'clear: none');
      const share = /^([\d.]+)%$/.exec(cs.maxWidth), holds = srcRoot.parentElement && view.getComputedStyle(srcRoot.parentElement);
      if (share && holds) placed.push(`max-width: ${Math.round((srcRoot.parentElement.clientWidth - parseFloat(holds.paddingLeft) - parseFloat(holds.paddingRight)) * share[1] / 100)}px`);
      if (px(cs.marginLeft) > 0.5 || px(cs.marginRight) > 0.5) placed.push('margin-inline: 0');
      if (/^(?:absolute|fixed|sticky)$/.test(cs.position)) placed.push('position: relative', 'inset: auto', ...(cs.translate && cs.translate !== 'none' ? ['translate: none'] : []), ...(/^matrix\(1, 0, 0, 1, /.test(cs.transform) ? ['transform: none'] : []));
      if (cs.gridColumnStart !== 'auto' || cs.gridRowStart !== 'auto') placed.push('grid-area: auto');
      if (cs.float !== 'none' || ownWidths.some((w) => /^(?!100%)[\d.]+%$/.test(w.trim()) || /calc\(.*%/.test(w))) placed.push('width: auto');
      // With nothing in it, it was as big as the place it was given.
      if (/flex|grid/.test(held) && !srcRoot.children.length && !srcRoot.textContent.trim() && !/^(?:img|video|audio|canvas|iframe|input|textarea|select|hr|progress|meter)$/.test(srcRoot.localName)) { const b = srcRoot.getBoundingClientRect(); placed.push(`min-width: ${Math.round(b.width)}px`, `min-height: ${Math.round(b.height)}px`); }
    }
    // A row that lines its cells up with the rows around it, or a day with the
    // hours beside it, has nothing to line up with now. It keeps the tracks it
    // covered: the wide columns share what room there is as they did, and a
    // row is at least as tall as it was.
    for (const [axis, from, gap, pad] of [['Columns', 'left', 'columnGap', 'paddingLeft'], ['Rows', 'top', 'rowGap', 'paddingTop']]) {
      if (!/^subgrid/.test(cs[`gridTemplate${axis}`]) || !srcRoot.parentElement) continue;
      // The columns are those of the first thing around it that says them itself.
      let grid = srcRoot.parentElement; while (grid.parentElement && /^subgrid/.test(view.getComputedStyle(grid)[`gridTemplate${axis}`])) grid = grid.parentElement;
      const over = view.getComputedStyle(grid), box = srcRoot.getBoundingClientRect(), end = from === 'left' ? 'right' : 'bottom';
      let at = grid.getBoundingClientRect()[from] + (parseFloat(over[`border${from === 'left' ? 'Left' : 'Top'}Width`]) || 0) + (parseFloat(over[pad]) || 0);
      const tracks = [];
      for (const n of over[`gridTemplate${axis}`].split(' ').map(parseFloat)) {
        if (!(n >= 0)) continue;
        if (at + n / 2 > box[from] && at + n / 2 < box[end]) tracks.push(n);
        at += n + (parseFloat(over[gap]) || 0);
      }
      if (!tracks.length) continue;
      const most = Math.max(...tracks);
      if (axis === 'Columns') placed.push(`grid-template-columns: ${tracks.map((n) => (n >= most * 0.5 ? `minmax(0, ${+(n / most).toFixed(2)}fr)` : 'max-content')).join(' ')}`);
      else placed.push(`grid-template-rows: ${tracks.map((n) => `minmax(${Math.round(n)}px, auto)`).join(' ')}`);
      if (cs[gap] === 'normal' && parseFloat(over[gap])) placed.push(`${gap === 'rowGap' ? 'row-gap' : 'column-gap'}: ${over[gap]}`);
    }
    if (asked && roomy) placed.push(`container: ${[...rooms].join(' ')} / inline-size`, `min-width: min(100%, ${Math.min(320, Math.round(srcRoot.getBoundingClientRect().width)) || 160}px)`);
    if (placed.length) out.push(`:scope:not(#marble-none) { ${placed.map((d) => `${d} !important`).join('; ')} }`);
  }

  if (parent) parent.insertBefore(copyRoot, next); else box.removeChild(copyRoot);
  if (!out.length) return { css: '', notes };

  // Tokens fall back to their values here: read where the copied element sat,
  // since a page may set them on a section rather than on :root.
  const rootStyle = doc.defaultView.getComputedStyle(near || doc.documentElement);
  const fallbacks = new Map();
  for (const v of vars) { const val = rootStyle.getPropertyValue(v).trim(); if (val) fallbacks.set(v, val); }
  let body = out.join('\n');
  body = carryTokens(body, fallbacks);
  const tops = [];
  for (const r of globals) {
    if (r.type === 7 && animations.has(r.name)) tops.push(r.cssText);
    if (r.type === 5) { const fam = (r.style.getPropertyValue('font-family') || '').replace(/^["']|["']$/g, ''); if (fonts.has(fam)) tops.push(r.cssText); }
  }
  return { css: `${tops.join('\n')}${tops.length ? '\n' : ''}@scope {\n${body}\n}`, notes };
}
