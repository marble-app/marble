// Values that are made of pieces, and markup with a piece left out.
//
// A declaration, a list of classes and a style are each one attribute, and each
// holds several things. Two people who changed different ones of them have not
// disagreed. Both the merging of a batch (sync.js) and the taking back of a
// change (changes.js) ask this file what such a value comes to.

import { parseHTML, serialize } from '../lib/records/dom-lite.js';
import { splitTop } from '../lib/records/decl.js';

const ID = 'data-marble-id';
export const BOTH = 'data-marble-both';
const PART = 'data-marble-part';

export const kindOf = (part) => String(part ?? '').split('{')[0].trim();
export function lineKey(line) {
  const act = line.match(/^do\s+([^\s:]+)\s*:/);
  if (act) return `do ${act[1]}`;
  const name = line.slice(0, line.indexOf(':')).trim();
  return name === 'must' ? line.replace(/\s+/g, ' ') : name;
}
export const linesOf = (text) => {
  const s = String(text ?? '').trim(), i = s.indexOf('{');
  return i < 0 ? [] : splitTop(s.slice(i + 1, s.endsWith('}') ? -1 : undefined), ';').map((l) => l.replace(/\s+/g, ' '));
};

// Three sets of keyed pieces brought together: what `ours` did to `base`, done
// to `theirs`. Null when both changed one piece differently.
export function mergeKeyed(base, ours, theirs, key) {
  const of = (list) => new Map(list.map((x) => [key(x), x]));
  const b = of(base), o = of(ours), t = of(theirs);
  const out = [...theirs];
  for (const k of new Set([...b.keys(), ...o.keys()])) {
    if (b.get(k) === o.get(k)) continue;
    if (t.get(k) === o.get(k)) continue;
    if (t.get(k) !== b.get(k)) return null;
    const at = out.findIndex((x) => key(x) === k);
    if (!o.has(k)) out.splice(at, 1);
    else if (at >= 0) out[at] = o.get(k);
    else { // back where it stood: after the piece that came before it
      const was = ours.slice(0, ours.findIndex((x) => key(x) === k)).reverse().map((x) => out.findIndex((y) => key(y) === key(x))).find((i) => i >= 0);
      out.splice(was === undefined ? 0 : was + 1, 0, o.get(k));
    }
  }
  return out;
}

// One attribute's value brought together, or undefined when it is one thing (or
// one piece of it was changed two ways) and only a person can say.
export function mergeAttr(name, base, ours, theirs) {
  if (theirs === null && name !== BOTH) return undefined;
  if (name === PART && base && ours && kindOf(base) === kindOf(theirs)) {
    const m = mergeKeyed(linesOf(base), linesOf(ours), linesOf(theirs), lineKey);
    return m ? `${kindOf(theirs)} { ${m.join('; ')} }` : undefined;
  }
  // Sides of open choices: one added here and one settled there both stand.
  if (name === BOTH) {
    const w = (s) => { try { const l = JSON.parse(s ?? '[]'); return Array.isArray(l) ? l.map((x) => JSON.stringify(x)) : []; } catch { return []; } };
    const key = (x) => { const e = JSON.parse(x) ?? {}; return `${e.of} ${e.client ?? e.who ?? ''}`; };
    return (mergeKeyed(w(base), w(ours), w(theirs), key) ?? w(theirs)).map((x) => x).join(',').replace(/^(.+)$/s, '[$1]') || null;
  }
  if (name === 'class') { const w = (s) => String(s ?? '').split(/\s+/).filter(Boolean); const m = mergeKeyed(w(base), w(ours), w(theirs), (x) => x); return m ? m.join(' ') || null : undefined; }
  if (name === 'style') { const w = (s) => splitTop(s ?? '', ';'); const m = mergeKeyed(w(base), w(ours), w(theirs), (x) => x.split(':')[0].trim().toLowerCase()); return m ? m.join('; ') || null : undefined; }
  return undefined;
}

export const idsIn = (html) => [...String(html ?? '').matchAll(/data-marble-id="([^"]+)"/g)].map((m) => m[1]);

// Markup going back in, without the pieces of it that live elsewhere by now.
export function without(html, gone) {
  if (!gone.length) return html;
  const doc = parseHTML(`<!doctype html><html><head></head><body>${html}</body></html>`);
  for (const id of gone) doc.body.querySelector(`[${ID}="${id}"]`)?.remove();
  return doc.body.childNodes.map(serialize).join('');
}
