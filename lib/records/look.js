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
// (font, colour, line height) is written on :scope. @keyframes and
// @font-face it uses come along.

const INHERITED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-transform', 'white-space', 'font-variant-numeric', 'font-feature-settings', 'direction', 'hyphens', 'text-wrap'];
const DYNAMIC = /::?(?:before|after|marker|placeholder|selection|first-line|first-letter|backdrop|file-selector-button|-webkit-[\w-]+|-moz-[\w-]+)(?:\([^)]*\))?|:(?:hover|focus-visible|focus-within|focus|active|visited|link|any-link|target|checked|placeholder-shown|autofill|user-invalid|user-valid|popover-open|open)\b/g;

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

  for (const { rule, conds, global } of all) {
    if (global) { globals.push(rule); continue; }
    const decls = rule.style?.cssText;
    if (!decls) continue;
    const sels = splitTop(rule.selectorText, (c) => c === ',').filter((_, i) => i % 2 === 0).map((s) => s.trim()).filter(Boolean);
    const kept = [];
    for (const sel of sels) {
      const test = sel.replace(DYNAMIC, '').trim() || '*';
      const hits = safeAll(doc, test.replace(/[>+~]\s*$/, '').trim() || '*');
      if (!hits) continue;
      const mine = hits.filter((h) => srcSet.has(h));
      if (!mine.length) continue;
      notes.rules++;
      // Which copied elements it should reach, and the shortest ending that
      // reaches exactly those inside the copy.
      const want = new Set(mine.map((h) => toCopy.get(h)));
      const p = parts(sel);
      const ptest = parts(test);
      let chosen = null;
      for (let k = 0; k < ptest.compounds.length && k < p.compounds.length; k++) {
        const cand = join(ptest, k);
        const inCopy = safeAll(box, cand);
        if (!inCopy) continue;
        const reach = inCopy.filter((e) => pairs.has(e));
        if (reach.length === want.size && reach.every((e) => want.has(e))) { chosen = join(p, k); break; }
      }
      if (!chosen && want.size === 1 && want.has(copyRoot)) {
        // The part's root alone: :scope, with the pseudo-parts the rule had.
        const last = p.compounds[p.compounds.length - 1];
        const pseudo = (last.match(DYNAMIC) || []).join('');
        chosen = `:scope${pseudo}`;
      }
      if (!chosen) { notes.lost++; continue; }
      const padded = pad(chosen, specificity(sel), specificity(chosen));
      kept.push(chosen.startsWith(':scope') ? padded : scoped(padded));
    }
    if (!kept.length) continue;
    notes.kept++;
    noteDecls(decls);
    let text = `${kept.join(', ')} { ${decls} }`;
    for (let i = conds.length - 1; i >= 0; i--) text = `${conds[i]} { ${text} }`;
    out.push(text);
  }

  // What the root inherited from around it, written on :scope.
  const srcRoot = pairs.get(copyRoot);
  const inherited = [];
  if (srcRoot?.parentElement) {
    // A longhand set through a shorthand that holds a var() reads as '' in
    // the CSSOM (body { font: 14px/1.5 var(--ui) }), so the font longhands
    // also look for the shorthand, and the shorthand is what gets written.
    const FONT = new Set(['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'font-variant-numeric']);
    const plain = all.filter(({ rule, conds, global }) => !global && !conds.length && rule.style && (rule.style.getPropertyValue('font') || INHERITED.some((p) => rule.style.getPropertyValue(p))));
    const ancestors = [];
    for (let a = srcRoot.parentElement; a && a.nodeType === 1; a = a.parentElement) ancestors.push({ a, rules: plain.filter(({ rule }) => safeMatches(a, rule.selectorText.replace(DYNAMIC, '') || '*')) });
    const declared = (a, rules, prop) => {
      let v = a.style?.getPropertyValue(prop) || '';
      if (!v) for (const { rule } of rules) { const x = rule.style.getPropertyValue(prop); if (x) v = x; }
      return v;
    };
    let shorthand = null;
    const longhands = [];
    for (const prop of INHERITED) {
      for (const { a, rules } of ancestors) {
        const val = declared(a, rules, prop);
        if (val) { longhands.push(`${prop}: ${val}`); break; }
        if (FONT.has(prop)) { const sh = declared(a, rules, 'font'); if (sh) { shorthand = shorthand || sh; break; } }
      }
    }
    // The shorthand first, so a nearer longhand still wins over it.
    if (shorthand) { inherited.push(`font: ${shorthand}`); noteDecls(`font: ${shorthand};`); }
    for (const d of longhands) { inherited.push(d); noteDecls(`${d};`); }
  }
  if (inherited.length) out.unshift(`:scope { ${inherited.join('; ')} }`);

  if (parent) parent.insertBefore(copyRoot, next); else box.removeChild(copyRoot);
  if (!out.length) return { css: '', notes };

  // Tokens fall back to their values here: read where the copied element sat,
  // since a page may set them on a section rather than on :root.
  const rootStyle = doc.defaultView.getComputedStyle(pairs.get(copyRoot) || doc.documentElement);
  const fallbacks = new Map();
  for (const v of vars) { const val = rootStyle.getPropertyValue(v).trim(); if (val) fallbacks.set(v, val); }
  let body = out.join('\n');
  body = body.replace(/var\(\s*(--[\w-]+)\s*\)/g, (m, name) => (fallbacks.has(name) ? `var(${name}, ${fallbacks.get(name)})` : m));
  const tops = [];
  for (const r of globals) {
    if (r.type === 7 && animations.has(r.name)) tops.push(r.cssText);
    if (r.type === 5) { const fam = (r.style.getPropertyValue('font-family') || '').replace(/^["']|["']$/g, ''); if (fonts.has(fam)) tops.push(r.cssText); }
  }
  return { css: `${tops.join('\n')}${tops.length ? '\n' : ''}@scope {\n${body}\n}`, notes };
}
