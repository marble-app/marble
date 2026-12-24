// A small DOM over parse5, so the records core runs in Node exactly as it runs
// in a page. It offers the part of the DOM the core reads (tags, attributes,
// children, words, a few selectors) and serialises back to HTML, nothing more.
// Template contents sit in `.content`, as in a browser, so a seed record is not
// read as a record.

import { parse, parseFragment } from 'parse5';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext']);
const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/ /g, '&nbsp;');
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/ /g, '&nbsp;');

export class Text {
  constructor(data, parent = null) { this.nodeType = 3; this.data = data; this.parentNode = parent; }
  get textContent() { return this.data; }
  get nodeName() { return '#text'; }
}
export class Comment {
  constructor(data, parent = null) { this.nodeType = 8; this.data = data; this.parentNode = parent; }
  get textContent() { return ''; }
  get nodeName() { return '#comment'; }
}

export class Element {
  constructor(localName, attrs = [], parent = null) {
    this.nodeType = 1;
    this.localName = localName;
    this._attrs = attrs.map(({ name, value }) => ({ name, value }));
    this.childNodes = [];
    this.parentNode = parent;
    this.content = null; // a template's fragment
    this.loc = null; // where its start tag sat in the source it was read from
  }
  get tagName() { return this.localName.toUpperCase(); }
  get nodeName() { return this.tagName; }
  get attributes() { return this._attrs; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get firstElementChild() { return this.children[0] || null; }
  get ownerDocument() { let n = this; while (n.parentNode) n = n.parentNode; return n.nodeType === 9 ? n : null; }
  getAttribute(name) { const a = this._attrs.find((x) => x.name === name.toLowerCase() || x.name === name); return a ? a.value : null; }
  hasAttribute(name) { return this.getAttribute(name) !== null; }
  setAttribute(name, value) {
    const a = this._attrs.find((x) => x.name === name);
    if (a) a.value = String(value); else this._attrs.push({ name, value: String(value) });
  }
  removeAttribute(name) { this._attrs = this._attrs.filter((x) => x.name !== name); }
  get id() { return this.getAttribute('id') || ''; }
  get classList() { const c = (this.getAttribute('class') || '').split(/\s+/).filter(Boolean); return { contains: (x) => c.includes(x) }; }
  get textContent() {
    if (this.localName === 'template') return '';
    return this.childNodes.map((n) => (n.nodeType === 8 ? '' : n.textContent)).join('');
  }
  set textContent(s) { this.childNodes = s === '' || s === null ? [] : [new Text(String(s), this)]; }
  get innerHTML() { return (this.content ? this.content.childNodes : this.childNodes).map(serialize).join(''); }
  set innerHTML(html) {
    const frag = fragment(html, this.localName);
    const into = this.content || this; // a template keeps what it holds in .content
    into.childNodes = frag.childNodes;
    for (const n of into.childNodes) n.parentNode = into;
  }
  get outerHTML() { return serialize(this); }
  appendChild(n) { if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); return n; }
  insertBefore(n, ref) {
    if (!ref) return this.appendChild(n);
    if (n.parentNode) n.parentNode.removeChild(n);
    const i = this.childNodes.indexOf(ref);
    n.parentNode = this;
    this.childNodes.splice(i < 0 ? this.childNodes.length : i, 0, n);
    return n;
  }
  removeChild(n) { const i = this.childNodes.indexOf(n); if (i >= 0) this.childNodes.splice(i, 1); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  get nextElementSibling() { const p = this.parentNode; if (!p) return null; const s = p.children; return s[s.indexOf(this) + 1] || null; }
  get previousElementSibling() { const p = this.parentNode; if (!p) return null; const s = p.children; return s[s.indexOf(this) - 1] || null; }
  cloneNode(deep = false) {
    const e = new Element(this.localName, this._attrs);
    if (deep) {
      for (const c of this.childNodes) { const k = c.nodeType === 1 ? c.cloneNode(true) : c.nodeType === 3 ? new Text(c.data) : new Comment(c.data); k.parentNode = e; e.childNodes.push(k); }
      if (this.content) { e.content = this.content.cloneNode(true); }
    }
    return e;
  }
  matches(sel) { return compile(sel)(this); }
  closest(sel) { const m = compile(sel); for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (m(n)) return n; return null; }
  querySelectorAll(sel) { const m = compile(sel); const out = []; walk(this, (n) => { if (n !== this && m(n)) out.push(n); }); return out; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
}

export class Fragment extends Element {
  constructor() { super('#fragment'); this.nodeType = 11; }
  get outerHTML() { return this.innerHTML; }
}

export class Document extends Element {
  constructor() { super('#document'); this.nodeType = 9; }
  get documentElement() { return this.children.find((n) => n.localName === 'html') || null; }
  get head() { return this.documentElement?.children.find((n) => n.localName === 'head') || null; }
  get body() { return this.documentElement?.children.find((n) => n.localName === 'body') || null; }
  createElement(tag) { return new Element(tag.toLowerCase()); }
  createTextNode(s) { return new Text(s); }
}

function walk(root, fn) {
  for (const c of root.childNodes) if (c.nodeType === 1) { fn(c); walk(c, fn); }
}

function convert(p5, parent) {
  if (p5.nodeName === '#text') return new Text(p5.value, parent);
  if (p5.nodeName === '#comment') return new Comment(p5.data, parent);
  if (p5.nodeName === '#documentType') return null;
  const el = new Element(p5.tagName, p5.attrs || [], parent);
  el.loc = p5.sourceCodeLocation || null;
  for (const c of p5.childNodes || []) { const k = convert(c, el); if (k) el.childNodes.push(k); }
  if (p5.content) {
    el.content = new Fragment();
    for (const c of p5.content.childNodes || []) { const k = convert(c, el.content); if (k) el.content.childNodes.push(k); }
  }
  return el;
}

// The whole document, with each element knowing where its start tag sat.
export function parseHTML(source) {
  const tree = parse(source, { sourceCodeLocationInfo: true });
  const doc = new Document();
  doc.doctype = tree.childNodes.find((n) => n.nodeName === '#documentType') ? '<!doctype html>' : '';
  for (const c of tree.childNodes) { const k = convert(c, doc); if (k) doc.childNodes.push(k); }
  doc.source = source;
  return doc;
}

// A fragment as it would parse inside an element of that tag.
export function fragment(html, contextTag = 'div') {
  const ctx = parseFragment(`<${contextTag}></${contextTag}>`).childNodes[0];
  const tree = parseFragment(ctx, html);
  const frag = new Fragment();
  for (const c of tree.childNodes) { const k = convert(c, frag); if (k) frag.childNodes.push(k); }
  return frag;
}

export function serialize(n) {
  if (n.nodeType === 3) return n.parentNode && RAW.has(n.parentNode.localName) ? n.data : escText(n.data);
  if (n.nodeType === 8) return `<!--${n.data}-->`;
  if (n.nodeType === 9) return (n.doctype ? n.doctype + '\n' : '') + n.childNodes.map(serialize).join('');
  if (n.nodeType === 11) return n.childNodes.map(serialize).join('');
  const attrs = n._attrs.map(({ name, value }) => (value === '' ? ` ${name}` : ` ${name}="${escAttr(value)}"`)).join('');
  if (VOID.has(n.localName)) return `<${n.localName}${attrs}>`;
  const inner = (n.content ? n.content.childNodes : n.childNodes).map(serialize).join('');
  return `<${n.localName}${attrs}>${inner}</${n.localName}>`;
}

// ------------------------------------------------------------ selectors
// Tags, *, #id, .class, [a], [a=v], [a~=v], [a^=v], [a*=v], :not(simple),
// descendant and child combinators, and lists. Enough for the core.
const cache = new Map();
export function compile(sel) {
  if (cache.has(sel)) return cache.get(sel);
  const alts = splitTop(sel, ',').map((s) => s.trim()).filter(Boolean).map(complex);
  const fn = (el) => alts.some((m) => m(el));
  cache.set(sel, fn);
  return fn;
}
function splitTop(s, ch) {
  const out = []; let depth = 0, q = null, cur = '';
  for (const c of s) {
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth--;
    if (c === ch && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}
function complex(s) {
  // Tokens: compounds and combinators, right to left.
  const parts = [];
  let cur = '', depth = 0, q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '[' || c === '(') depth++;
    if (c === ']' || c === ')') depth--;
    if (depth === 0 && (c === ' ' || c === '>')) {
      if (cur) { parts.push(cur); cur = ''; }
      if (c === '>') parts.push('>');
      else if (parts.length && parts[parts.length - 1] !== '>' && parts[parts.length - 1] !== ' ') parts.push(' ');
      continue;
    }
    cur += c;
  }
  if (cur) parts.push(cur);
  // Normalise "a > b" that came through as ['a',' ','>',' ','b'].
  const seq = [];
  for (const p of parts) { if (p === ' ' && seq[seq.length - 1] === '>') continue; if (p === '>' && seq[seq.length - 1] === ' ') seq.pop(); seq.push(p); }
  const compounds = []; const combs = [];
  for (const p of seq) { if (p === ' ' || p === '>') combs.push(p); else compounds.push(compound(p)); }
  return (el) => {
    const match = (i, node) => {
      if (!compounds[i](node)) return false;
      if (i === 0) return true;
      const comb = combs[i - 1];
      if (comb === '>') { const p = node.parentElement; return !!p && match(i - 1, p); }
      for (let p = node.parentElement; p; p = p.parentElement) if (match(i - 1, p)) return true;
      return false;
    };
    return match(compounds.length - 1, el);
  };
}
function compound(s) {
  const tests = [];
  const re = /(\*)|(^[a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[\s*([^\s~^*$|=\]]+)\s*(?:([~^*$|]?=)\s*("[^"]*"|'[^']*'|[^\]\s]*)\s*)?\]|:not\(((?:[^()]|\([^()]*\))*)\)/g;
  let m, used = 0;
  while ((m = re.exec(s))) {
    used += m[0].length;
    if (m[1]) continue;
    if (m[2]) { const t = m[2].toLowerCase(); tests.push((e) => e.localName === t); continue; }
    if (m[3]) { const v = m[3]; tests.push((e) => e.getAttribute('id') === v); continue; }
    if (m[4]) { const v = m[4]; tests.push((e) => (e.getAttribute('class') || '').split(/\s+/).includes(v)); continue; }
    if (m[5]) {
      const name = m[5].toLowerCase(); const op = m[6]; let val = m[7];
      if (val && /^["']/.test(val)) val = val.slice(1, -1);
      tests.push((e) => {
        const a = e.getAttribute(name);
        if (a === null) return false;
        if (!op) return true;
        if (op === '=') return a === val;
        if (op === '~=') return a.split(/\s+/).includes(val);
        if (op === '^=') return a.startsWith(val);
        if (op === '*=') return a.includes(val);
        if (op === '$=') return a.endsWith(val);
        if (op === '|=') return a === val || a.startsWith(val + '-');
        return false;
      });
      continue;
    }
    if (m[8] !== undefined) { const inner = compile(m[8]); tests.push((e) => !inner(e)); continue; }
  }
  if (used !== s.length) throw new Error(`dom-lite cannot read the selector "${s}"`);
  return (e) => e.nodeType === 1 && tests.every((t) => t(e));
}
