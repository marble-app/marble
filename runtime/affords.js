// The vocabulary, readable.
//
// An affordance is an attribute in the file, and the document's own script is
// what wires it — `lib/affordances.js` is a template, not a dependency, and a
// document is free to invent a vocabulary of its own. That is why the carrier
// does not know these names: it can serve a file that declares none of them.
//
// But direct manipulation, wherever it comes from, begins with one question the
// carrier cannot answer either:
//
//     What can be done to this element, and what op would that file?
//
// Anything outside the document that wants to offer a drag — a host's own
// chrome, an agent, another host tomorrow — has had to either re-implement the
// vocabulary or refuse to act. So this module reads it. It writes nothing and
// wires nothing; it reports what the attributes say, including the op each
// gesture would end in, as plain data a caller can log, diff or send to a
// model. A document using a vocabulary of its own gets every answer as null,
// which is a true answer, and a caller that offers the gesture anyway knows it
// is doing so undeclared.
//
// A host serves this beside the carrier, and it stands on its own rather than
// joining window.marble: that surface is the contract, and a reader for one
// particular vocabulary is not part of it. Whoever wants it checks for it.
//
//     const can = globalThis.marbleVocabulary?.affords(el);

(() => {
  const SORTABLE = 'data-marble-sortable';
  const CANVAS = 'data-marble-canvas';
  const RESIZABLE = 'data-marble-resizable';
  const EDITABLE = 'data-marble-editable';
  const REMOVABLE = 'data-marble-removable';
  const SELECTABLE = 'data-marble-selectable';
  const TRANSIENT = 'data-marble-transient';
  const STATE = [
    ['toggle', 'data-marble-toggle'],
    ['choose', 'data-marble-choose'],
    ['step', 'data-marble-step'],
    ['expand', 'data-marble-expand'],
  ];

  const idOf = (el) => el?.getAttribute?.('data-marble-id') ?? null;
  // The element a gesture would really act inside. A transient wrapper between
  // a piece and its list is page chrome — an outline, a drop marker — and a
  // list is still that piece's list with one in the way.
  const holder = (el) => {
    let parent = el?.parentElement ?? null;
    while (parent && parent.hasAttribute(TRANSIENT)) parent = parent.parentElement;
    return parent;
  };

  /** Which axes a resizable answers for. The value names them — `w`, `h`, or
   *  `wh` — and an empty value means both, because an element declared
   *  resizable with nothing more said is resizable. */
  const axesOf = (value) => {
    const said = String(value ?? '').toLowerCase();
    const w = !said.trim() || said.includes('w');
    const h = !said.trim() || said.includes('h');
    if (w && h) return 'wh';
    return w ? 'w' : 'h';
  };

  /** What can be done to this element, and what op each gesture would file.
   *
   *  Data, never callbacks: a caller has to be able to print this, compare two
   *  of them, or put one in a prompt. Handing back functions would make this a
   *  framework, and the whole point of the format is that there isn't one. */
  const affords = (el) => {
    const empty = { id: null, move: null, size: null, text: false, remove: false, pick: false, attrs: [] };
    if (!el || el.nodeType !== 1) return empty;
    const parent = holder(el);
    let move = null;
    if (parent?.hasAttribute(SORTABLE)) {
      move = {
        kind: 'sortable',
        group: parent.getAttribute(SORTABLE) || '',
        container: parent,
        op: 'move',
      };
    } else if (parent?.hasAttribute(CANVAS) && parent.getAttribute(CANVAS) !== 'off') {
      move = {
        kind: 'canvas',
        container: parent,
        op: 'setAttr',
        name: 'style',
      };
    }
    const size = el.hasAttribute(RESIZABLE)
      ? { kind: 'resizable', axes: axesOf(el.getAttribute(RESIZABLE)), op: 'setAttr', name: 'style' }
      : null;
    return {
      id: idOf(el),
      move,
      size,
      text: el.hasAttribute(EDITABLE),
      remove: el.hasAttribute(REMOVABLE),
      pick: el.hasAttribute(SELECTABLE),
      attrs: STATE
        .filter(([, attribute]) => el.hasAttribute(attribute))
        .map(([kind, attribute]) => ({ kind, name: el.getAttribute(attribute) || '' })),
    };
  };

  // `fontSize` and `font-size` are the same declaration; a caller writing the
  // first should not produce a second one the browser ignores.
  const dashed = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

  /** The element's inline style with these declarations written into it.
   *
   *  Returns a string; it sets nothing, because what a gesture files and what
   *  it shows are two decisions and only one of them belongs here.
   *
   *  The reason this is not `el.style.width = …` followed by reading `style`
   *  back: that hands the file the browser's own serialization — respaced,
   *  reordered, a semicolon appended — which is exactly the renormalization the
   *  patcher exists to avoid. The value is composed instead, so the bytes in
   *  the page and the bytes in the file are the same bytes. A null drops a
   *  declaration; everything else the element carries is kept, in its order,
   *  because a position owns where a piece is and nothing else about it. */
  const styleWith = (el, declarations = {}) => {
    const written = Object.entries(declarations).map(([name, value]) => [dashed(name), value]);
    const dropped = new Set(written.map(([name]) => name));
    const style = typeof el === 'string' ? el : (el?.getAttribute?.('style') ?? '');
    const rest = style
      .split(';')
      .map((declaration) => declaration.trim())
      .filter((declaration) => declaration && !dropped.has(declaration.slice(0, declaration.indexOf(':')).trim().toLowerCase()));
    const next = written
      .filter(([, value]) => value !== null && value !== undefined && value !== '')
      .map(([name, value]) => `${name}:${value}`);
    return [...next, ...rest].join(';');
  };

  // Its own global, and deliberately *not* a member of window.marble. That
  // surface is the whole contract between a document and its host, and a host
  // that widened it with a reader for one particular vocabulary would be
  // answering for every document it ever opened — the same reason the carrier
  // ships no selection and no intent. This is a convenience a host may put on
  // the page beside the carrier; a document that does not find it carries on.
  globalThis.marbleVocabulary = Object.freeze({ affords, styleWith, axesOf });
})();
