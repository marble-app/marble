// Small panels over the page: what has changed in it, what each kind of part
// has, and who else is here. They are the same gestures an agent files, given a
// place to press: taking a change back, and changing a declaration (shape.js).
// Page-only, and drawn in the page's own system colours, so they belong to no
// one's design.
//
//   data-marble-do="show changes"   or alt H   what has changed: pointing at one
//                                              shows it on the page, and each has Take back
//   data-marble-do="show fields"    or alt E   what every part of a kind has
//   data-marble-do="show people"    or alt P   who else is here (together.js)
import { parseDecl, labelOf } from './decl.js';
import { linesOf, lineName, partsOf } from './shape.js';
import { differences, drawBefore, drawDiff } from './diff.js';
import { schemeOf } from './marks.js';

const CSS = `
/* The page's own styles stop at the panel. */
[data-marble-panel][data-marble-panel], [data-marble-panel][data-marble-panel] * { all: revert; box-sizing: border-box; }
[data-marble-panel][data-marble-panel][data-marble-panel] { position: fixed; inset: 0 0 0 auto; z-index: 2147482500; width: min(360px, 100vw); display: flex; pointer-events: none; font: 14px/1.45 system-ui, sans-serif; color: CanvasText; }
[data-marble-panel][data-marble-panel] section { pointer-events: auto; margin: 12px; flex: 1; min-width: 0; display: flex; flex-direction: column; align-self: flex-start; max-height: calc(100dvh - 24px - var(--marble-shell-top, 0px)); margin-top: calc(12px + var(--marble-shell-top, 0px)); background: Canvas; border: 1px solid color-mix(in srgb, CanvasText 16%, transparent); border-radius: 14px; box-shadow: 0 12px 40px rgb(0 0 0 / .18); overflow: hidden; } [data-marble-panel][data-marble-panel] section:focus { outline: none; }
[data-marble-panel][data-marble-panel] header { display: flex; align-items: center; gap: 8px; padding: 12px 8px 8px 16px; }
[data-marble-panel][data-marble-panel] h2 { font-size: 15px; font-weight: 600; margin: 0; flex: 1; min-width: 0; overflow-wrap: anywhere; }
[data-marble-panel][data-marble-panel] .list { overflow: auto; overscroll-behavior: contain; padding: 0 16px 12px; }
[data-marble-panel][data-marble-panel] ul { list-style: none; margin: 0; padding: 0; }
[data-marble-panel][data-marble-panel] li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; align-items: start; padding: 10px 0; border-top: 1px solid color-mix(in srgb, CanvasText 10%, transparent); }
[data-marble-panel][data-marble-panel] li:first-child { border-top: 0; }
[data-marble-panel][data-marble-panel] p { margin: 0; overflow-wrap: anywhere; }
[data-marble-panel][data-marble-panel] .when, [data-marble-panel][data-marble-panel] .hint { color: color-mix(in srgb, CanvasText 66%, Canvas); font-size: 13px; }
[data-marble-panel][data-marble-panel] .done p:first-child { text-decoration: line-through; color: color-mix(in srgb, CanvasText 66%, Canvas); }
[data-marble-panel][data-marble-panel] .more { grid-column: 1 / -1; }
[data-marble-panel][data-marble-panel] button, [data-marble-panel][data-marble-panel] input, [data-marble-panel][data-marble-panel] select { font: inherit; color: inherit; }
[data-marble-panel][data-marble-panel] button { min-height: 32px; padding: 4px 12px; border-radius: 8px; border: 1px solid color-mix(in srgb, CanvasText 22%, transparent); background: transparent; cursor: pointer; white-space: nowrap; }
[data-marble-panel][data-marble-panel] button:hover { background: color-mix(in srgb, CanvasText 7%, transparent); }
[data-marble-panel][data-marble-panel] button:disabled { opacity: .5; cursor: default; }
[data-marble-panel][data-marble-panel] .plain { border-color: transparent; }
[data-marble-panel][data-marble-panel] :focus-visible { outline: 2px solid Highlight; outline-offset: 1px; }
[data-marble-panel][data-marble-panel] input, [data-marble-panel][data-marble-panel] select { width: 100%; min-height: 34px; padding: 4px 8px; border-radius: 8px; border: 1px solid color-mix(in srgb, CanvasText 26%, transparent); background: Field; color: FieldText; }
[data-marble-panel][data-marble-panel] form { display: grid; gap: 8px; padding: 12px 16px; border-top: 1px solid color-mix(in srgb, CanvasText 10%, transparent); }
[data-marble-panel][data-marble-panel] form .two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
[data-marble-panel][data-marble-panel] label { display: grid; gap: 4px; font-size: 13px; }
[data-marble-panel][data-marble-panel] .edit { grid-column: 1 / -1; padding: 0; border: 0; }
[data-marble-panel][data-marble-panel] .row { display: flex; gap: 8px; justify-content: flex-end; }
[data-marble-panel][data-marble-panel] .seg { display: flex; gap: 2px; padding: 2px; border-radius: 9px; background: color-mix(in srgb, CanvasText 7%, transparent); }
[data-marble-panel][data-marble-panel] .seg button { flex: 1; min-height: 28px; padding: 3px 8px; border: 0; border-radius: 7px; font-size: 13px; }
[data-marble-panel][data-marble-panel] .seg button[aria-pressed="true"] { background: Canvas; box-shadow: 0 1px 3px rgb(0 0 0 / .16); }
[data-marble-panel][data-marble-panel] .segs { display: grid; gap: 6px; padding: 0 16px 10px; }
[data-marble-panel][data-marble-panel] .k { margin: 14px 0 6px; font-size: 13px; color: color-mix(in srgb, CanvasText 66%, Canvas); }
[data-marble-panel][data-marble-panel] .switch { display: flex; align-items: center; gap: 12px; margin-top: 14px; font-size: 14px; cursor: pointer; }
[data-marble-panel][data-marble-panel] .switch span { flex: 1; } [data-marble-panel][data-marble-panel] .switch small { display: block; font-size: 13px; color: color-mix(in srgb, CanvasText 66%, Canvas); }
[data-marble-panel][data-marble-panel] .switch input { width: 18px; min-height: 18px; margin: 0; }
[data-marble-panel][data-marble-panel] .wide { width: 100%; margin-top: 14px; white-space: normal; }
[data-marble-panel][data-marble-panel] .link { min-height: 0; padding: 0; border: 0; font-size: 13px; text-decoration: underline; text-align: start; white-space: normal; }
[data-marble-panel][data-marble-panel] .foot { padding: 10px 16px; border-top: 1px solid color-mix(in srgb, CanvasText 10%, transparent); }
[data-marble-panel][data-marble-panel] li.on { background: color-mix(in srgb, CanvasText 6%, transparent); box-shadow: -8px 0 0 color-mix(in srgb, CanvasText 6%, transparent), 8px 0 0 color-mix(in srgb, CanvasText 6%, transparent); }
@media (max-width: 560px) {
[data-marble-panel][data-marble-panel][data-marble-panel] { inset: auto 0 0 0; width: 100vw; }
[data-marble-panel][data-marble-panel] section { margin: 0; max-height: 70dvh; border-radius: 16px 16px 0 0; border-width: 1px 0 0; padding-bottom: env(safe-area-inset-bottom); }
[data-marble-panel][data-marble-panel] button { min-height: 40px; } [data-marble-panel][data-marble-panel] input, [data-marble-panel][data-marble-panel] select { min-height: 42px; font-size: 16px; }
}
`;

// What a line's type is called to somebody who has not read the language.
const PLAIN = { text: 'words', 'long-text': 'words with styles', toggle: 'yes or no', string: 'a short text', money: 'an amount of money', number: 'a number', percent: 'a percentage', rating: 'a rating', date: 'a date', time: 'a time', datetime: 'a date and time', month: 'a month', dates: 'dates', tags: 'tags', person: 'a person', email: 'an email address', url: 'a link', color: 'a colour', place: 'a place', image: 'a picture', file: 'a file', code: 'code' };
const NEW = [['words', 'Words'], ['number', 'Number'], ['money', 'Money'], ['yes/no', 'Yes or no'], ['date', 'Date'], ['|', 'One of a few options'], ['calc', 'Worked out from the others']];
export function sayLine(line, decl) {
  if (/^must\s*:/.test(line)) return { name: 'Rule', is: decl.rules.find((r) => line.includes(r.says))?.says || line.slice(5).trim() };
  const act = line.match(/^do\s+([^\s:]+)\s*:\s*([\s\S]*)$/);
  if (act) return { name: labelOf(act[1]), is: `a button: ${act[2]}` };
  const f = decl.fields.get(lineName(line)), name = f?.label || labelOf(lineName(line));
  if (!f) return { name, is: line };
  if (f.calc) return { name, is: `worked out: ${f.calc}` };
  if (f.type === 'choice') return { name, is: f.options.map((o) => o.label).join(', ') };
  if (f.type === 'these') return { name, is: `some of ${f.these.name}${f.these.where ? `: where ${f.these.where}` : ''}` };
  if (f.type === 'records') return { name, is: `a list of ${f.list}` };
  if (f.type === 'ref' || f.type === 'refs') return { name, is: f.type === 'ref' ? `one ${f.of}` : `some of ${f.of}` };
  const more = [f.min !== undefined && f.min !== null ? `at least ${f.min}` : '', f.max !== undefined && f.max !== null ? `at most ${f.max}` : '', f.required ? 'always filled in' : ''].filter(Boolean);
  return { name, is: [PLAIN[f.type] || f.type, ...more].join(', ') };
}
const nameFrom = (s) => String(s).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-$/g, '');

export function panels(kit) {
  const { doc, win } = kit;
  let box = null, open = null, from = null;

  const make = (tag, props = {}, ...kids) => { const el = Object.assign(doc.createElement(tag), props); el.append(...kids.filter((k) => k !== null)); return el; };
  const button = (text, press, props = {}) => { const b = make('button', { type: 'button', textContent: text, ...props }); b.addEventListener('click', () => press(b)); return b; };
  function sheet(title, body, foot = null, top = null) {
    if (!box?.isConnected) {
      from = doc.activeElement;
      box = doc.createElement('div');
      box.setAttribute('data-marble-transient', '');
      box.setAttribute('data-marble-panel', '');
      box.style.setProperty('color-scheme', schemeOf(doc, win), 'important');
      // The panel's own keys and clicks are nobody else's.
      for (const type of ['keydown', 'click', 'input', 'change', 'paste', 'copy', 'pointerdown']) box.addEventListener(type, (e) => { if (type === 'keydown') keys(e); e.stopPropagation(); });
      kit.quiet(() => doc.body.appendChild(box));
    }
    const at = box.querySelector('.list')?.scrollTop || 0;
    const list = make('div', { className: 'list' }, ...body.filter(Boolean));
    const el = make('section', {}, make('header', {}, make('h2', { textContent: title }), button('Close', close, { className: 'plain' })), ...(top ? [top] : []), list, ...(foot ? [foot] : []));
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', title); el.tabIndex = -1;
    kit.quiet(() => box.replaceChildren(make('style', { textContent: CSS }), el));
    list.scrollTop = at;
    return el;
  }
  function close() {
    if (!box) return;
    unlook(true);
    kit.quiet(() => box.remove());
    box = null; open = null;
    kit.people?.soon();
    if (from?.isConnected) from.focus?.({ preventScroll: true });
  }
  const typing = () => !!box?.contains(doc.activeElement) && doc.activeElement.matches('input, select');

  // ---------------------------------------------------------------- changes
  const who = (by) => (by === 'person' ? 'By hand' : by === 'page' ? 'By this page’s own script' : by === 'outside' ? 'In the file, outside this page' : by === 'restore' ? 'Restored' : `By ${labelOf(String(by).replace(/^(agent|person):/, ''))}`);
  const when = (t) => { const d = new Date(t), today = d.toDateString() === new Date().toDateString(); return new Intl.DateTimeFormat(undefined, today ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' }).format(d); };
  let limit = 40, said = new Map(), mode = 'both', only = false;

  // Pointing at a change shows it on the page: the page without it and with it,
  // from the ops that taking it back would run. The page is not touched.
  let looking = null, pinned = null;
  const plans = new Map();
  async function planOf(c, undoer) {
    const key = `${(undoer ?? c).id} ${kit.host().status?.v}`;
    if (!plans.has(key)) plans.set(key, kit.host().takeBack(undoer ?? c, { plan: true }).catch(() => null));
    return plans.get(key);
  }
  async function look(c, undoer, li) {
    looking = c.id;
    for (const x of box?.querySelectorAll('li.on') ?? []) x.classList.remove('on');
    li?.classList.add('on');
    const p = await planOf(c, undoer);
    if (looking !== c.id || !open) return;
    if (!p?.ops?.length) { kit.preview.hide(); kit.ring(c.ids.map((id) => kit.host().byId(id)).find((e) => e?.isConnected) || null); return; }
    kit.ring(null);
    const now = kit.preview.copy(), other = kit.preview.copy().runAll(p.ops);
    other.draw({ model: kit.model(), q: (id) => kit.host().byId(id) });
    // The change is in the page now, or it was taken back and this is it again.
    const [A, B] = undoer ? [now, other] : [other, now];
    A.mount({ hidden: mode !== 'before' }); B.mount({ hidden: mode === 'before' });
    const back = undoer ? p.ops : inverse(p.ops, p.undo), list = differences(A, B, back, kit.kept);
    const tone = kit.tone(c), lit = mode === 'before' ? drawBefore(A, list, { tone }) : drawDiff(A, B, list, { mode, tone });
    const show = mode === 'before' ? A : B;
    if (mode === 'both') B.html.dataset.marbleShows = 'both';
    kit.preview.show(show, { lit, free: free() });
    (show === A ? B : A).remove();
  }
  // What is taken back is ops too: undoing them is the change.
  const inverse = (ops, undo) => (undo?.length ? undo : ops);
  const free = () => { const r = box?.querySelector('section')?.getBoundingClientRect(); return r && r.width > win.innerWidth * 0.7 ? { top: 0, bottom: r.top } : { top: 0, bottom: win.innerHeight, ...(r ? { right: r.left } : {}) }; };
  function unlook(all = false) {
    if (all) pinned = null;
    looking = null;
    kit.preview?.hide(); kit.ring(null);
    for (const x of box?.querySelectorAll('li.on') ?? []) x.classList.remove('on');
    if (pinned) { const [c, u] = pinned, li = [...(box?.querySelectorAll('li') ?? [])].find((x) => x.dataset.c === c.id); if (li) look(c, u, li); }
  }
  const segs = (list, is, set, label) => { const g = make('div', { className: 'seg' }); g.setAttribute('role', 'group'); g.setAttribute('aria-label', label); for (const [v, words] of list) { const b = button(words, () => { set(v); for (const x of g.children) x.setAttribute('aria-pressed', String(x === b)); }); b.setAttribute('aria-pressed', String(v === is)); g.append(b); } return g; };
  async function changes({ of = null } = {}) {
    const host = kit.host();
    if (!host?.changes) return kit.say('This page has no host that keeps its changes.', null);
    let list;
    try { list = await host.changes({ of, limit }); } catch (e) { return kit.say(`The changes could not be read: ${e.message}.`, null); }
    const fresh = open?.what !== 'changes';
    open = { what: 'changes', of };
    // Taking something back is a change too. It shows as the first one crossed
    // out, with the way to put it back, and not as a line of its own.
    const backs = list.filter((c) => c.back);
    const rows = list.filter((c) => !c.back).map((c) => {
      const undoer = c.takenBack ? backs.find((b) => !b.takenBack && c.vs.every((v) => b.back.includes(v))) : null;
      const li = make('li', { className: c.takenBack ? 'done' : '' },
        make('div', {}, make('p', { textContent: c.note || c.what.join('. ') || 'Changed the page' }), make('p', { className: 'when', textContent: `${c.who ? (c.who === host.together?.who && c.by === 'person' ? 'You' : c.who) : who(c.by)}, ${when(c.t)}` })),
        c.takenBack ? (undoer ? button('Put back', (b) => take(undoer, b, c)) : null) : button('Take back', (b) => take(c, b, c)));
      const told = said.get(c.id);
      if (told) li.append(make('div', { className: 'more' }, make('p', { className: 'hint', textContent: told.words }), told.needs ? make('div', { className: 'row' }, button(`Take back all ${told.needs.length + c.vs.length}`, (b) => take({ vs: [...new Set([...c.vs, ...told.needs])] }, b, c))) : null));
      li.dataset.c = c.id;
      // A mouse points at it, a key reaches its button, a finger holds it down or
      // presses it to keep it there.
      let t = null;
      const show = () => { win.clearTimeout(t); look(c, undoer, li); }, gone = () => { win.clearTimeout(t); t = win.setTimeout(() => { if (looking === c.id || pinned) unlook(); }, 40); };
      li.addEventListener('pointerenter', (e) => { if (e.pointerType === 'touch') return; win.clearTimeout(t); t = win.setTimeout(show, looking ? 0 : 70); });
      li.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch' || !pinned) gone(); });
      li.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) show(); });
      li.addEventListener('focusout', gone);
      li.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && !e.target.closest('button')) show(); });
      li.addEventListener('click', (e) => { if (e.target.closest('button')) return; const was = pinned?.[0].id === c.id; pinned = was ? null : [c, undoer]; if (was) unlook(); else show(); });
      return li;
    });
    const el = sheet(of ? 'What has changed here' : 'What has changed', [rows.length ? make('ul', {}, ...rows) : make('p', { className: 'hint', textContent: 'Nothing has changed since this page was first kept.' }), list.length >= limit ? make('div', { className: 'row' }, button('Show earlier', () => { limit += 60; changes({ of }); })) : null], null,
      rows.length && host.takeBack && kit.preview ? make('div', { className: 'segs' },
        segs([['before', 'Before'], ['both', 'Both'], ['after', 'After']], mode, (v) => { mode = v; const at = pinned ?? null; if (at) unlook(); }, 'How a change is shown'),
        host.together?.available ? segs([['all', 'Take back for everyone'], ['me', 'Only for me']], only ? 'me' : 'all', (v) => { only = v === 'me'; }, 'Who a change is taken back for') : null) : null);
    if (fresh) el.focus();
    return list;
  }
  async function take(change, b, row) {
    b.disabled = true;
    unlook(true);
    let p;
    // Only for me: into a version of this person's own first, where it is taken
    // back, and everybody else's page stays as it is.
    try { if (only && kit.host().together?.available && !kit.host().together.state.own) await kit.host().together.keepMine(); p = await kit.host().takeBack(change); } catch (e) { p = { refused: true, says: `That did not work: ${e.message}.` }; }
    said = new Map();
    if (p.refused) said.set(row.id, { words: p.says, needs: p.needs?.length ? p.needs : null });
    else if (p.kept?.length) said.set(row.id, { words: `${p.kept.length === 1 ? 'One thing was' : `${p.kept.length} things were`} left, because ${p.kept.length === 1 ? 'it has' : 'they have'} been changed since.` });
    else if (!p.changed) said.set(row.id, { words: 'Nothing was left of it to take back.' });
    kit.refresh();
    await changes({ of: open?.of ?? null });
    return p;
  }

  // ----------------------------------------------------------------- fields
  const kindOf = (el) => (el.getAttribute('data-marble-part') || '').split('{')[0].trim();
  function kindsHere() {
    const out = new Map();
    for (const el of doc.querySelectorAll('[data-marble-part]')) if (!el.closest('[data-marble-transient]') && parseDecl(el.getAttribute('data-marble-part')).declared && !out.has(kindOf(el))) out.set(kindOf(el), el);
    return out;
  }
  let editing = null, wrong = null;
  function fields(target = null) {
    const kinds = kindsHere();
    if (!kinds.size) return kit.say('Nothing on this page says what it is made of.', null);
    let kind = typeof target === 'string' ? target : target?.closest?.('[data-marble-part]') ? kindOf(target.closest('[data-marble-part]')) : null;
    if (!kinds.has(kind)) kind = [...kinds.keys()].sort((a, b) => partsOf(doc, b).length - partsOf(doc, a).length)[0];
    const fresh = open?.what !== 'fields';
    if (fresh || open.kind !== kind) { editing = null; wrong = null; }
    open = { what: 'fields', kind };
    const n = partsOf(doc, kind).length;
    const decl = parseDecl(kinds.get(kind).getAttribute('data-marble-part'));
    const go = (g) => {
      const p = kit.run({ do: 'declare', kind, ...g }, { quiet: true });
      wrong = p.refused ? p.says : null;
      if (!p.refused) editing = null;
      fields(kind);
      return p;
    };
    const rows = linesOf(decl.source).map((line) => {
      const name = lineName(line), { name: title, is } = sayLine(line, decl);
      if (editing === name) {
        const input = make('input', { value: line, spellcheck: false, name: 'line' });
        input.setAttribute('aria-label', title);
        const f = make('form', { className: 'edit' }, input, wrong ? make('p', { className: 'hint', textContent: wrong, role: 'alert' }) : null,
          make('div', { className: 'row' }, button('Remove', () => go({ remove: name })), button('Cancel', () => { editing = null; wrong = null; fields(kind); }), make('button', { type: 'submit', textContent: 'Save' })));
        f.addEventListener('submit', (e) => { e.preventDefault(); go({ name, line: input.value }); });
        return make('li', {}, f);
      }
      const edit = button('Change', () => { editing = name; wrong = null; fields(kind); box.querySelector('.edit input').focus(); });
      edit.setAttribute('aria-label', `Change ${title}`);
      return make('li', {}, make('div', {}, make('p', { textContent: title }), make('p', { className: 'when', textContent: is })), edit);
    });
    const called = make('input', { name: 'called', required: true, autocomplete: 'off' });
    const type = make('select', { name: 'type' }, ...NEW.map(([value, text]) => make('option', { value, textContent: text })));
    const how = make('input', { name: 'how', autocomplete: 'off' });
    const words = doc.createTextNode('');
    const more = make('label', { hidden: true }, words, how);
    const ask = () => { const v = type.value; more.style.display = v === '|' || v === 'calc' ? '' : 'none'; words.data = v === '|' ? 'Options, separated by commas' : 'From, such as amount / 2'; };
    more.hidden = false; ask();
    type.addEventListener('change', ask);
    const add = make('form', {}, make('div', { className: 'two' }, make('label', {}, 'Name', called), make('label', {}, 'Kind of value', type)), more,
      wrong && editing === null ? make('p', { className: 'hint', textContent: wrong, role: 'alert' }) : null,
      make('div', { className: 'row' }, make('button', { type: 'submit', textContent: n === 1 ? 'Add' : `Add to all ${n || ''}`.trim() })));
    add.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = nameFrom(called.value), given = called.value.trim();
      const label = labelOf(name) === given.replace(/^./, (c) => c.toUpperCase()) ? '' : `, '${given.replace(/['’;]/g, '’')}'`;
      const is = type.value === '|' ? how.value.split(/[,|]/).map((o) => o.trim()).filter(Boolean).map((o) => (/^[a-z0-9][\w-]*$/.test(o) ? o : `'${o.replace(/'/g, '’')}'`)).join(' | ') : type.value === 'calc' ? `calc(${how.value.trim()})` : type.value;
      const keep = [called.value, type.value, how.value];
      if (decl.fields.has(name)) wrong = `There is already something called ${labelOf(name)}.`;
      else if (type.value === '|' && !is.includes('|')) wrong = 'Give at least two options.';
      else { const p = go({ line: `${name}: ${is}${label}` }); if (!p.refused) { box.querySelector('[name=called]').focus(); return; } }
      editing = null; fields(kind);
      const f = box.querySelector('form:not(.edit)');
      f.called.value = keep[0]; f.type.value = keep[1]; f.how.value = keep[2]; f.type.dispatchEvent(new win.Event('change'));
    });
    const pick = kinds.size > 1 ? make('select', { name: 'kind' }, ...[...kinds.keys()].map((k) => make('option', { value: k, textContent: labelOf(k), selected: k === kind }))) : null;
    pick?.setAttribute('aria-label', 'Kind of part');
    pick?.addEventListener('change', () => fields(pick.value));
    const el = sheet(n === 1 ? `What this ${kind.replace(/-/g, ' ')} has` : `What every ${kind.replace(/-/g, ' ')} has`, [pick, make('ul', {}, ...rows)], add);
    if (fresh) el.focus();
    return kind;
  }

  // ----------------------------------------------------------------- people
  async function people() {
    const fresh = open?.what !== 'people';
    open = { what: 'people' };
    const { title, body, foot } = await kit.people.panel(() => { if (open?.what === 'people') people(); });
    if (open?.what !== 'people') return;
    const el = sheet(title, body, foot ?? null);
    if (fresh) el.focus();
  }

  // Another tab, an agent, an undo: the open panel says what is so now, unless
  // someone is typing in it.
  let wait = null;
  function refresh() {
    if (!open || typing()) return;
    clearTimeout(wait);
    if (open.what === 'fields') { const s = partsOf(doc, open.kind)[0]?.getAttribute('data-marble-part'); if (s !== open.seen) { fields(open.kind); if (open) open.seen = s; } return; }
    // Not under a pointer that is on it, or a finger: a row would move away.
    wait = setTimeout(() => { if (looking || pinned) { refresh(); return; } if (open?.what === 'changes') changes({ of: open.of }); else if (open?.what === 'people' && !box.matches(':hover')) people(); }, 500);
  }
  function keys(e) {
    if (e.key === 'Escape' && open) { close(); return; }
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented || !/^Key[HEP]$/.test(e.code)) return;
    const a = doc.activeElement;
    if (typing() || (a && (a.isContentEditable || a.matches('input, textarea, select')))) return;
    const what = { KeyH: 'changes', KeyE: 'fields', KeyP: 'people' }[e.code];
    if ((what === 'fields' && !kindsHere().size) || (what === 'people' && !kit.host()?.together?.available)) return;
    e.preventDefault();
    if (open?.what === what) close(); else if (what === 'changes') changes(); else if (what === 'people') people(); else fields(kit.selected());
  }
  doc.addEventListener('keydown', keys);
  return { changes, fields, people, close, refresh, open: () => open?.what ?? null };
}
