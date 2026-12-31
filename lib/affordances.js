// The default affordances — a template, not a dependency.
//
// This file is never served and never imported. It is copied into a `.mrbl`
// document's own `<script>`, because a host that shipped it would be taking a
// design position on every document it ever opened: "drag to reorder" is not
// one behaviour, it is one behaviour with particular chrome, particular
// styling, and a particular animation, and an app is entitled to disagree
// about all three. What the host provides instead is `window.marble` — the
// ability to address the file and change it. Everything below is written
// against that surface and nothing else.
//
// Copy the parts an app uses. The markers are cut points: `shared`, `history`,
// `reversal` and `tail` are always needed, `grip` is needed by `sortable`,
// `removable` and `note`, and the rest are independent. Forking a part after
// copying it is the intended use, not a hazard — that is the whole reason this
// is not a library.
//
// `history` and `reversal` are on that always list for a reason. They were cut
// points once, and half the documents that copied this file dropped them while
// keeping every gesture that writes — including one shipping 252 deletable
// elements with no way to undo any of them. A gesture is a commit here, so the
// way back is not a feature of a document, it is a property of the format.
//
// With no host there is no `window.marble`, nothing below ever runs, and the
// document is a page you can read and interact with but not change.

// ==== part: shared ====
(() => {
  const begin = (marble) => {
    const TRANSIENT = 'data-marble-transient';
    const ID = 'data-marble-id';

    const isTransient = (el) => el.hasAttribute(TRANSIENT);
    const persistentChildren = (el) => [...el.children].filter((c) => !isTransient(c));

    function nextPersistentSibling(el) {
      let sibling = el.nextElementSibling;
      while (sibling && isTransient(sibling)) sibling = sibling.nextElementSibling;
      return sibling;
    }

    // An element can hold several roles at once — a beat is both editable and a
    // sortable item — so wiring is tracked per role, not per element.
    const roles = new WeakMap();
    function claim(el, role) {
      const held = roles.get(el) ?? new Set();
      if (held.has(role)) return false;
      held.add(role);
      roles.set(el, held);
      return true;
    }

    const within = (root, selector) => [
      ...(root.matches?.(selector) ? [root] : []),
      ...root.querySelectorAll(selector),
    ];

    // Reading a style attribute back off an element hands the file the
    // browser's own serialization — respaced, reordered, semicolon appended —
    // which is the renormalization the patcher exists to avoid. Every gesture
    // that writes an inline style composes it here instead, so the bytes in the
    // page and the bytes in the file are the same bytes. A null drops a
    // declaration; everything else the element carries is kept, in its order,
    // because a position owns where a piece is and nothing else about it.
    //
    // A host that serves the vocabulary module has already made this decision
    // once, for every writer; that is the same function, preferred when it is
    // there, and this is what a document falls back to under a host that serves
    // only the carrier.
    function composeStyle(el, declarations) {
      const shared = globalThis.marbleVocabulary?.styleWith;
      if (shared) return shared(el, declarations);
      const dropped = new Set(Object.keys(declarations));
      const rest = (el.getAttribute('style') ?? '')
        .split(';')
        .map((declaration) => declaration.trim())
        .filter((declaration) => declaration && !dropped.has(declaration.slice(0, declaration.indexOf(':')).trim().toLowerCase()));
      const next = Object.entries(declarations)
        .filter(([, value]) => value !== null && value !== undefined && value !== '')
        .map(([name, value]) => `${name}:${value}`);
      return [...next, ...rest].join(';');
    }

    // Each part contributes its own styling, its own wiring pass, and the
    // selector for what it makes touchable — so removing a part removes all
    // three and nothing dangles.
    const css = [];
    const wirers = [];
    const addressable = [];
    // False during the first register pass (the document as it loaded), true
    // afterwards. A row that is wired later is a row that just arrived, and
    // its chrome should say so rather than waiting for a hover.
    let live = false;

    // A subtree that isn't in the document yet can't be addressed by path, so
    // it carries its ids with it — they are serialized into the insert op.
    function assignIdsIn(root) {
      for (const el of [root, ...root.querySelectorAll('*')]) {
        if (isTransient(el) || marble.id(el)) continue;
        if (el === root || el.matches(ADDRESSABLE)) el.setAttribute(ID, marble.newId());
      }
    }

    // ==== part: grip ====

    css.push(`
      .marble-item { position: relative; }
      .marble-item.marble-dragging {
        z-index: 40;
        filter: drop-shadow(0 10px 22px rgba(0, 0, 0, .16));
      }
      .marble-grip {
        position: absolute; left: -1.55rem; top: .05rem;
        display: flex; flex-direction: column; align-items: center; gap: 1px;
        opacity: 0; transition: opacity .14s ease;
      }
      .marble-item:hover > .marble-grip,
      .marble-item:focus-within > .marble-grip,
      .marble-item.marble-item-new > .marble-grip,
      .marble-grip:focus-within { opacity: 1; }
      /* A pointer is not the only way in. Without this the grip is invisible on
         a tablet, which means nothing in the document can be deleted or
         reordered there at all. */
      @media (hover: none) { .marble-grip { left: -2rem; opacity: .55; } }
      @media (prefers-reduced-motion: reduce) { .marble-grip { transition: none; } }
      .marble-btn {
        width: 1.25rem; height: 1.25rem; padding: 0; border: 0; border-radius: 4px;
        background: none; color: currentColor; opacity: .4;
        font: 500 12px/1.25rem ui-monospace, SFMono-Regular, Menlo, monospace;
        text-align: center; cursor: pointer;
      }
      .marble-btn:hover { opacity: 1; background: rgba(127, 127, 127, .14); }
      .marble-btn:focus-visible {
        opacity: 1; outline: 2px solid currentColor; outline-offset: 1px;
      }
      .marble-btn:active { transform: scale(.92); }
      @media (hover: none) {
        .marble-btn { width: 1.7rem; height: 1.7rem; font-size: 14px; line-height: 1.7rem; }
      }
      @media (prefers-reduced-motion: reduce) { .marble-btn:active { transform: none; } }
    `);

    function grip(item) {
      let grip = item.querySelector(':scope > .marble-grip');
      if (!grip) {
        grip = document.createElement('div');
        grip.className = 'marble-grip';
        grip.setAttribute(TRANSIENT, '');
        // The item may itself be editable, so the chrome has to be an atomic
        // island the caret can't wander into.
        grip.setAttribute('contenteditable', 'false');
        item.prepend(grip);
        item.classList.add('marble-item');
      }
      return grip;
    }

    // ==== part: editable ====

    // These live in the page and never in the file, which the carrier has no
    // way to know until it is told.
    marble.pageOnly('contenteditable', 'spellcheck');
    addressable.push('[data-marble-editable]');
    wirers.push(wireEditable);

    // Chromium keeps every space in a plain field. Firefox closes up the ones beside
    // the caret, also one somebody else has just typed there, unless it is told.
    const spaces = document.createElement('style');
    spaces.setAttribute(TRANSIENT, '');
    spaces.textContent = ':where([contenteditable="plaintext-only"]) { white-space-collapse: preserve; }';
    document.head.append(spaces);

    function wireEditable(root) {
      for (const el of within(root, '[data-marble-editable]')) {
        if (!claim(el, 'editable')) continue;

        // plaintext-only keeps the browser from injecting <div> and <br> soup
        // on Enter, so textContent stays the whole truth and setText is safe.
        el.setAttribute('contenteditable', 'plaintext-only');
        if (el.contentEditable !== 'plaintext-only') el.setAttribute('contenteditable', 'true');
        el.spellcheck = false;

        // One undo step per edit session: prior text is captured on focus, and
        // keystrokes coalesce against that same entry until blur.
        let prior = null;
        el.addEventListener('focus', () => {
          prior = marble.text(el);
        });
        el.addEventListener('input', (event) => {
          const id = marble.id(el);
          const text = marble.text(el);
          const op = { type: 'setText', id, text };
          // The browser's own undo inside the field arrives here as an input
          // like any other, and it is not a new edit. Recording it put the state
          // just undone back on the ring — and cleared the redo with it — so the
          // next Mod+Z moved the document forward instead of back. File where
          // the text ended up, and let the session start again from there.
          if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
            prior = text;
            marble.op(op);
            return;
          }
          if (prior !== null && text !== prior) {
            marble.record(
              { redo: [op], undo: [{ type: 'setText', id, text: prior }] },
              { coalesce: true },
            );
          }
          marble.op(op);
        });
        el.addEventListener('blur', () => {
          prior = null;
          marble.flush();
        });

        // Most editable nodes here are a heading or a single line, where Enter
        // means "done" and a newline buried in the text is a mistake you can't
        // see. Shift-Enter still breaks the line where a break is wanted.
        el.addEventListener('keydown', (event) => {
          if (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey)) {
            event.preventDefault();
            el.blur();
          }
        });
      }
    }

    // ==== part: removable ====

    css.push(`.marble-remove:hover, .marble-remove:focus-visible { color: #b4544f; }`);
    addressable.push('[data-marble-removable]');
    wirers.push(wireRemovable);

    function wireRemovable(root) {
      for (const el of within(root, '[data-marble-removable]')) {
        if (!claim(el, 'removable')) continue;

        const button = document.createElement('button');
        button.className = 'marble-btn marble-remove';
        button.setAttribute(TRANSIENT, '');
        button.setAttribute('aria-label', 'Delete');
        button.title = 'Delete';
        button.textContent = '×';
        button.addEventListener('click', () => {
          const id = marble.id(el);
          // Both captured against the live node — after remove, they are gone.
          const inverse = marble.invert({ type: 'remove', id });
          const label = marble.text(el);
          el.remove();
          const op = { type: 'remove', id };
          if (inverse) marble.record({ redo: [op], undo: [inverse] });
          marble.op(op, { immediate: true });
          // The corner pill says "saved", which is the wrong thing to hear
          // when something has just gone. Say what left, and offer it back.
          if (typeof offerUndo === 'function' && inverse) {
            const what = label.trim();
            offerUndo(what ? `Removed “${what.slice(0, 40)}”` : 'Removed');
          }
        });
        grip(el).append(button);
      }
    }

    // ==== part: sortable ====

    // Reordering is pointer-driven, not HTML5 drag-and-drop. The native API
    // gives you a detached ghost pinned at a fixed offset and reorders in hard
    // jumps, so the row you grabbed is never the row under your finger and the
    // list snaps between states. What a list actually wants is physical: the
    // row stays where you grabbed it, and its neighbours slide out of the way.
    //
    // Three rules make that work. Track 1:1 from the grab point, so the row
    // never leaps to centre itself. Animate the neighbours with FLIP — move the
    // DOM first, then play them from where they were to where they now are.
    // And start every animation from the element's *presentation* value, the
    // position the eye last saw, not its layout box; that is what lets a drag
    // be reversed halfway without a jump.

    const DRAG_EASE = 'cubic-bezier(.2, .8, .2, 1)';
    const SLIDE_MS = 220;   // a neighbour getting out of the way
    const SETTLE_MS = 260;  // the row landing in its slot
    const LIFT_PX = 4;      // a press is not yet a drag
    const EDGE_PX = 72;     // autoscroll band at the top and bottom of the view

    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const sliding = new WeakMap();  // element -> the slide currently playing on it

    css.push(`
      .marble-handle { cursor: grab; touch-action: none; }
      .marble-handle:active { cursor: grabbing; }
      .marble-dragging { position: relative; z-index: 40; will-change: transform;
        pointer-events: none; }
      [data-marble-sortable].marble-sorting { cursor: grabbing; }
      body.marble-dragging-now, body.marble-dragging-now * { user-select: none !important; }
      body.marble-dragging-now { cursor: grabbing; }
    `);
    addressable.push('[data-marble-sortable]', '[data-marble-sortable] > *');
    wirers.push(wireSortable);

    let drag = null;
    let edgeRaf = 0;

    // Items move freely between containers declaring the same group.
    const group = (el) => el?.getAttribute('data-marble-sortable') ?? null;

    const rectsOf = (els) => new Map([...els].map((el) => [el, el.getBoundingClientRect()]));

    // Play each element from where it was to where it is now. The `first` rects
    // are read live, so an element already mid-slide is measured where it looks
    // rather than where it will end up — cancel only after that reading, or the
    // new slide starts from a position the user never saw.
    function flip(first) {
      if (reduced.matches) return;
      for (const [el, from] of first) {
        sliding.get(el)?.cancel();
        const to = el.getBoundingClientRect();
        const dx = from.left - to.left, dy = from.top - to.top;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
        const anim = el.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
          { duration: SLIDE_MS, easing: DRAG_EASE },
        );
        sliding.set(el, anim);
        anim.finished.then(() => { if (sliding.get(el) === anim) sliding.delete(el); }, () => {});
      }
    }

    // Keep the row under the finger. Its layout slot moves as the list reorders
    // around it, so the offset is recomputed from where it actually sits rather
    // than accumulated — that is why reordering never nudges it.
    function follow() {
      const box = drag.item.getBoundingClientRect();
      drag.tx = drag.px - drag.grabX - (box.left - drag.tx);
      drag.ty = drag.py - drag.grabY - (box.top - drag.ty);
      drag.item.style.transform = `translate(${drag.tx}px, ${drag.ty}px)`;
    }

    // The dragged row is pointer-events:none, so this sees the list underneath.
    // Walk out of a nested sortable of a different group rather than giving up
    // on the first mismatch — a card list lives inside a column list.
    function containerUnder(x, y) {
      let node = document.elementFromPoint(x, y);
      while (node) {
        const hit = node.closest?.('[data-marble-sortable]');
        if (!hit) return null;
        if (group(hit) === drag.group) return hit;
        node = hit.parentElement;
      }
      return null;
    }

    function reorder() {
      const container = containerUnder(drag.px, drag.py) || drag.item.parentElement;
      if (group(container) !== drag.group) return;
      const before = persistentChildren(container)
        .filter((child) => child !== drag.item)
        .find((child) => {
          const r = child.getBoundingClientRect();
          return drag.py < r.top + r.height / 2;
        }) ?? null;
      if (drag.item.parentElement === container && before === nextPersistentSibling(drag.item)) return;

      const affected = new Set([
        ...persistentChildren(drag.item.parentElement),
        ...persistentChildren(container),
      ]);
      affected.delete(drag.item);
      const first = rectsOf(affected);
      container.insertBefore(drag.item, before);
      flip(first);
      follow();
    }

    // Dragging to the edge of the window scrolls it, so a long list can be
    // crossed without letting go.
    function edgeScroll() {
      edgeRaf = 0;
      if (!drag?.lifted) return;
      const over = drag.py - EDGE_PX;
      const under = innerHeight - drag.py - EDGE_PX;
      const dy = over < 0 ? Math.max(-22, (over / EDGE_PX) * 22)
        : under < 0 ? Math.min(22, (-under / EDGE_PX) * 22) : 0;
      if (dy) { scrollBy(0, dy); follow(); reorder(); }
      edgeRaf = requestAnimationFrame(edgeScroll);
    }

    function settle(d) {
      const land = () => {
        d.item.style.transform = '';
        d.item.classList.remove('marble-dragging');
        sliding.delete(d.item);
        commitMove(d);
      };
      if (reduced.matches || (!d.tx && !d.ty)) return land();
      // A throw earns a little overshoot; a placement does not.
      const thrown = Math.abs(d.vy) > 900;
      const anim = d.item.animate(
        [{ transform: `translate(${d.tx}px, ${d.ty}px)` }, { transform: 'translate(0, 0)' }],
        { duration: thrown ? 320 : SETTLE_MS, easing: thrown ? 'cubic-bezier(.2, .9, .25, 1.06)' : DRAG_EASE },
      );
      sliding.set(d.item, anim);
      anim.finished.then(land, land);
    }

    function wireSortableItem(item) {
      if (!claim(item, 'sortable-item')) return;

      const handle = document.createElement('button');
      handle.className = 'marble-btn marble-handle';
      handle.setAttribute(TRANSIENT, '');
      handle.setAttribute('aria-label', 'Reorder — drag, or focus and press the arrow keys');
      handle.title = 'Drag to reorder';
      handle.textContent = '⠿';

      const onMove = (event) => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        event.preventDefault();
        drag.px = event.clientX; drag.py = event.clientY;

        if (!drag.lifted) {
          if (Math.hypot(drag.px - drag.startX, drag.py - drag.startY) < LIFT_PX) return;
          drag.lifted = true;
          item.classList.add('marble-dragging');
          drag.originParent.classList.add('marble-sorting');
          document.body.classList.add('marble-dragging-now');
          if (!edgeRaf) edgeRaf = requestAnimationFrame(edgeScroll);
        }

        const dt = event.timeStamp - drag.lastT;
        if (dt > 0) drag.vy = ((event.clientY - drag.lastY) / dt) * 1000;
        drag.lastT = event.timeStamp; drag.lastY = event.clientY;

        follow();
        reorder();
      };

      const release = (event) => {
        if (!drag || (event && event.pointerId !== drag.pointerId)) return;
        const d = drag;
        drag = null;
        if (edgeRaf) { cancelAnimationFrame(edgeRaf); edgeRaf = 0; }
        removeEventListener('pointermove', onMove);
        removeEventListener('pointerup', release);
        removeEventListener('pointercancel', release);
        d.originParent.classList.remove('marble-sorting');
        document.body.classList.remove('marble-dragging-now');
        if (d.lifted) settle(d);      // otherwise it was a click on the handle
      };

      handle.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || drag) return;
        // Grabbing a row that is still settling takes it from where it is now.
        sliding.get(item)?.cancel();
        item.style.transform = '';
        const box = item.getBoundingClientRect();
        drag = {
          item, handle, pointerId: event.pointerId,
          group: group(item.parentElement),
          originParent: item.parentElement,
          originBefore: nextPersistentSibling(item),
          grabX: event.clientX - box.left, grabY: event.clientY - box.top,
          startX: event.clientX, startY: event.clientY,
          px: event.clientX, py: event.clientY,
          tx: 0, ty: 0, vy: 0, lifted: false,
          lastT: event.timeStamp, lastY: event.clientY,
        };
        addEventListener('pointermove', onMove, { passive: false });
        addEventListener('pointerup', release);
        addEventListener('pointercancel', release);
        event.preventDefault();
      });

      // The same move without a pointer. A handle you can tab to is the only
      // way this is reorderable at all for anyone not using a mouse.
      handle.addEventListener('keydown', (event) => {
        const dir = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
        if (!dir) return;
        const parent = item.parentElement;
        const kids = persistentChildren(parent);
        const at = kids.indexOf(item);
        const swap = kids[at + dir];
        if (!swap) return;
        event.preventDefault();
        const d = { item, originParent: parent, originBefore: nextPersistentSibling(item) };
        const first = rectsOf(kids);
        parent.insertBefore(item, dir < 0 ? swap : nextPersistentSibling(swap));
        flip(first);
        commitMove(d);
        handle.focus();
      });

      grip(item).prepend(handle);
      if (live) {
        item.classList.add('marble-item-new');
        setTimeout(() => item.classList.remove('marble-item-new'), 1600);
      }
    }

    function wireSortable(root) {
      for (const container of within(root, '[data-marble-sortable]')) {
        for (const item of persistentChildren(container)) wireSortableItem(item);
        claim(container, 'sortable');
      }
      // Newly inserted items are adopted as themselves. The sortable attribute
      // lives on the parent list, so the walk above never sees them — which is
      // why a new row could be deleted (that attribute is on the row) but not
      // reordered until the next full-document wire on refresh.
      if (root.nodeType === Node.ELEMENT_NODE) {
        const container = root.parentElement?.closest('[data-marble-sortable]');
        if (container && persistentChildren(container).includes(root)) wireSortableItem(root);
      }
    }

    // Moving the element *is* the code change, not a trigger for one — so this
    // only reports where it came to rest.
    function commitMove(d) {
      const parent = d.item.parentElement;
      const before = nextPersistentSibling(d.item);
      if (parent === d.originParent && before === d.originBefore) return;

      const op = {
        type: 'move',
        id: marble.id(d.item),
        parentId: marble.id(parent),
        beforeId: marble.id(before),
      };
      const inverse = {
        type: 'move',
        id: marble.id(d.item),
        parentId: marble.id(d.originParent),
        beforeId: marble.id(d.originBefore),
      };
      marble.record({ redo: [op], undo: [inverse] });
      marble.op(op, { immediate: true });
    }


    // ==== part: canvas ====

    // A sortable answers "in what order", which is all a list needs. A canvas
    // answers "where", which a list has no way to say. The position is an
    // inline style on the item itself, so it is one attribute in the file
    // rather than a coordinate table kept beside the document.
    //
    //   <div data-marble-canvas>
    //     <svg data-marble-id="a" style="left:24px;top:12px">…</svg>
    //
    // The attribute's value says whether the canvas is currently accepting
    // drags. A canvas showing a settled arrangement should not be nudged by a
    // stray click, and withdrawing the affordance is itself an ordinary
    // setAttr.

    css.push(`
      [data-marble-canvas]:not([data-marble-canvas="off"]) > * { cursor: grab; }
      [data-marble-canvas] > .marble-moving { cursor: grabbing; user-select: none; }
    `);
    addressable.push('[data-marble-canvas]', '[data-marble-canvas] > *');
    wirers.push(wireCanvas);

    const SNAP = 4;
    const snap = (n) => Math.round(n / SNAP) * SNAP;


    function wireCanvas(root) {
      for (const canvas of within(root, '[data-marble-canvas]')) {
        if (!claim(canvas, 'canvas')) continue;

        // Delegated, so a piece arriving later needs no wiring of its own.
        canvas.addEventListener('pointerdown', (event) => {
          if (canvas.getAttribute('data-marble-canvas') === 'off') return;
          if (event.button !== 0) return;

          const item = [...persistentChildren(canvas)].find((child) =>
            child.contains(event.target),
          );
          if (!item || !marble.id(item)) return;

          event.preventDefault();
          item.classList.add('marble-moving');
          canvas.setPointerCapture(event.pointerId);

          // Measured rather than read off the style, because a piece may be an
          // <svg>, which has no offsetLeft, and may not carry a position yet.
          const held = item.getBoundingClientRect();
          const grabX = event.clientX - held.left;
          const grabY = event.clientY - held.top;
          const priorStyle = item.getAttribute('style');

          // The page moves during the drag and the file hears about it once,
          // on release: an op per pointermove would be a hundred splices for
          // one gesture, and every one of them a lie about where the piece
          // ended up. Stays null until the pointer actually travels, so a click
          // that only meant to select something doesn't file an op saying it
          // moved.
          let at = null;
          const move = (event) => {
            const box = canvas.getBoundingClientRect();
            const x = event.clientX - box.left - grabX;
            const y = event.clientY - box.top - grabY;
            // Shift is the escape hatch from the grid, for the piece that has
            // to sit half a step over.
            at = event.shiftKey
              ? { x: Math.round(x), y: Math.round(y) }
              : { x: snap(x), y: snap(y) };
            item.style.left = `${at.x}px`;
            item.style.top = `${at.y}px`;
          };

          const drop = () => {
            canvas.removeEventListener('pointermove', move);
            item.classList.remove('marble-moving');
            if (!at) return;
            const value = composeStyle(item, { left: `${at.x}px`, top: `${at.y}px` });
            item.setAttribute('style', value);
            const op = { type: 'setAttr', id: marble.id(item), name: 'style', value };
            marble.record({
              redo: [op],
              undo: [{ type: 'setAttr', id: marble.id(item), name: 'style', value: priorStyle }],
            });
            marble.op(op, { immediate: true });
          };

          canvas.addEventListener('pointermove', move);
          canvas.addEventListener('pointerup', drop, { once: true });
          canvas.addEventListener('pointercancel', drop, { once: true });
        });
      }
    }

    // ==== part: resizable ====

    // A sortable answers "in what order". A canvas answers "where". Nothing in
    // the vocabulary answered "how big", so every document that wanted a pane
    // you could pull hand-rolled one — and none of those could be undone, or
    // reached without a pointer.
    //
    //   <aside data-marble-id="side" data-marble-resizable="w" style="width:320px">
    //
    // The value names the axes: `w`, `h`, or `wh`, and an empty value means
    // both. The size is an inline style on the element itself, for the same
    // reason a canvas's position is: one attribute in the file rather than a
    // table of measurements kept beside the document. Withdrawing the
    // affordance is an ordinary setAttr, and so is every size it writes.

    css.push(`
      .marble-sized { position: relative; }
      .marble-resize {
        position: absolute; z-index: 30; padding: 0; margin: 0; border: 0;
        background: none; color: currentColor; opacity: 0; touch-action: none;
        transition: opacity .14s ease;
      }
      [data-marble-resizable]:hover > .marble-resize,
      [data-marble-resizable]:focus-within > .marble-resize,
      .marble-resize:focus-visible { opacity: .55; }
      .marble-resize:hover, .marble-resize:focus-visible { opacity: 1; }
      /* The bar a pointer sees. The button itself is wider than the bar it
         draws, because a 3px hit target is a target for nobody. */
      .marble-resize::after {
        content: ''; position: absolute; border-radius: 2px;
        background: currentColor;
      }
      .marble-resize-w { top: 0; right: -7px; width: 14px; height: 100%; cursor: ew-resize; }
      .marble-resize-w::after { top: 25%; bottom: 25%; left: 6px; width: 2px; }
      .marble-resize-h { left: 0; bottom: -7px; height: 14px; width: 100%; cursor: ns-resize; }
      .marble-resize-h::after { left: 25%; right: 25%; top: 6px; height: 2px; }
      .marble-resize-wh { right: -7px; bottom: -7px; width: 16px; height: 16px; cursor: nwse-resize; }
      .marble-resize-wh::after { right: 5px; bottom: 5px; width: 8px; height: 2px; box-shadow: 3px -3px 0 currentColor, 0 -6px 0 -0px currentColor; }
      body.marble-resizing, body.marble-resizing * { user-select: none !important; }
      @media (hover: none) { .marble-resize { opacity: .45; } }
      @media (prefers-reduced-motion: reduce) { .marble-resize { transition: none; } }
    `);
    addressable.push('[data-marble-resizable]');
    wirers.push(wireResizable);

    // An element dragged to nothing cannot be dragged back.
    const MIN_SIZE = 24;
    const NUDGE = 8;

    const axesOf = (el) => {
      const said = (el.getAttribute('data-marble-resizable') || '').toLowerCase();
      const w = !said.trim() || said.includes('w');
      const h = !said.trim() || said.includes('h');
      return { w, h };
    };

    function wireResizable(root) {
      for (const el of within(root, '[data-marble-resizable]')) {
        if (!claim(el, 'resizable')) continue;
        // The handles are positioned against the element, so it has to be a
        // positioning context — but saying so in the file would be this
        // affordance editing the document to make room for itself. A
        // `marble-` class is page chrome the carrier strips from the source,
        // and it is only added when the element is not already positioned, so
        // a piece on a canvas keeps the position that puts it there.
        if (getComputedStyle(el).position === 'static') el.classList.add('marble-sized');

        const { w, h } = axesOf(el);
        const handles = [];
        if (w) handles.push(['w', 'Drag to set the width']);
        if (h) handles.push(['h', 'Drag to set the height']);
        if (w && h) handles.push(['wh', 'Drag to set the width and height']);
        for (const [axis, label] of handles) {
          const handle = document.createElement('button');
          handle.type = 'button';
          handle.className = `marble-resize marble-resize-${axis}`;
          handle.setAttribute(TRANSIENT, '');
          // The element may itself be editable, so the chrome has to be an
          // atomic island the caret cannot wander into.
          handle.setAttribute('contenteditable', 'false');
          handle.setAttribute('aria-label', label);
          el.append(handle);
          wireHandle(el, handle, axis);
        }
      }
    }

    function sizeOf(el) {
      const box = el.getBoundingClientRect();
      return { width: Math.round(box.width), height: Math.round(box.height) };
    }

    // One op on release, with its inverse, exactly as a canvas files a move: an
    // op per pointermove would be a hundred splices for one gesture and
    // ninety-nine lies about where it ended up.
    function fileSize(el, prior, size, axis) {
      const declarations = {};
      if (axis.includes('w')) declarations.width = `${size.width}px`;
      if (axis.includes('h')) declarations.height = `${size.height}px`;
      const value = composeStyle(el, declarations);
      if (value === prior) return;
      el.setAttribute('style', value);
      const id = marble.id(el);
      if (!id) return;
      const op = { type: 'setAttr', id, name: 'style', value };
      marble.record({ redo: [op], undo: [{ type: 'setAttr', id, name: 'style', value: prior }] });
      marble.op(op, { immediate: true });
    }

    function wireHandle(el, handle, axis) {
      handle.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        handle.setPointerCapture(event.pointerId);
        document.body.classList.add('marble-resizing');

        const start = sizeOf(el);
        const prior = el.getAttribute('style');
        const from = { x: event.clientX, y: event.clientY };
        const ratio = start.height ? start.width / start.height : 1;
        let at = null;

        const move = (event) => {
          let width = start.width + (axis.includes('w') ? event.clientX - from.x : 0);
          let height = start.height + (axis.includes('h') ? event.clientY - from.y : 0);
          // Shift keeps the proportion, which is the one thing a corner drag
          // is usually trying not to lose.
          if (event.shiftKey && axis === 'wh') height = Math.round(width / (ratio || 1));
          at = { width: Math.max(MIN_SIZE, Math.round(width)), height: Math.max(MIN_SIZE, Math.round(height)) };
          if (axis.includes('w')) el.style.width = `${at.width}px`;
          if (axis.includes('h')) el.style.height = `${at.height}px`;
        };
        const stop = () => {
          handle.removeEventListener('pointermove', move);
          document.body.classList.remove('marble-resizing');
          document.removeEventListener('keydown', escape, true);
        };
        // Escape puts it back where it was. A drag you cannot call off is a
        // drag you have to undo afterwards, which is a worse way back.
        const escape = (event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          at = null;
          if (prior === null) el.removeAttribute('style');
          else el.setAttribute('style', prior);
          stop();
        };
        const drop = () => {
          stop();
          if (at) fileSize(el, prior, at, axis);
        };

        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', drop, { once: true });
        handle.addEventListener('pointercancel', drop, { once: true });
        document.addEventListener('keydown', escape, true);
      });

      // A handle is a button, so it is focusable and announced; these are what
      // make it usable once it has the focus.
      handle.addEventListener('keydown', (event) => {
        const step = event.shiftKey ? 1 : NUDGE;
        const by = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowDown: [0, step], ArrowUp: [0, -step] }[event.key];
        if (!by) return;
        event.preventDefault();
        const prior = el.getAttribute('style');
        const size = sizeOf(el);
        const next = {
          width: Math.max(MIN_SIZE, size.width + (axis.includes('w') ? by[0] : 0)),
          height: Math.max(MIN_SIZE, size.height + (axis.includes('h') ? by[1] : 0)),
        };
        fileSize(el, prior, next, axis);
      });
    }

    // ==== part: add ====

    // <button data-marble-add="#tpl-section" data-marble-into="#outline">
    wirers.push(wireAdders);

    function wireAdders(root) {
      for (const button of within(root, '[data-marble-add]')) {
        if (!claim(button, 'adder')) continue;

        button.addEventListener('click', () => {
          const template = document.querySelector(button.dataset.marbleAdd);
          const into = button.dataset.marbleInto;
          // "prev" targets the list right before the button, so per-item adders
          // don't each need a unique selector.
          const container =
            into === 'prev' ? button.previousElementSibling : document.querySelector(into);
          const seed = template?.content?.firstElementChild;
          if (!seed || !container) {
            console.error('[marble] add: missing template or container', button.dataset);
            return;
          }

          const node = seed.cloneNode(true);
          assignIdsIn(node);
          // Serialized before wiring, so no transient chrome lands in the file.
          const html = marble.source.outer(node);

          container.append(node);
          marble.adopt(node);
          const op = { type: 'insert', html, parentId: marble.id(container), beforeId: null };
          const inverse = marble.invert(op);
          if (inverse) marble.record({ redo: [op], undo: [inverse] });
          marble.op(op, { immediate: true });

          node.querySelector('[data-marble-editable]')?.focus();
        });
      }
    }

    // ==== part: alternatives ====

    // HTML represents exactly one state: a heading is whatever it says, and the
    // three phrasings you were choosing between live in your head or in a
    // comment. <marble-alt> holds them as siblings and shows one. Which one is
    // showing is an attribute in the file, so switching is an ordinary setAttr.
    //
    //   <marble-alt data-marble-id="title" data-marble-active="v2">
    //     <h1 data-marble-alt="v1" data-marble-editable>…</h1>
    //     <h1 data-marble-alt="v2" data-marble-editable>…</h1>
    //   </marble-alt>
    //
    // Which one *displays* is the app's own stylesheet, not this file's
    // business — a document has to show the right version with no host at all.

    css.push(`
      .marble-alts {
        display: inline-flex; align-items: center; gap: 3px; margin-top: .5rem;
        font: 500 10px ui-monospace, SFMono-Regular, Menlo, monospace;
        user-select: none; opacity: .35; transition: opacity .14s ease;
      }
      marble-alt:hover .marble-alts, .marble-alts:focus-within { opacity: 1; }
      .marble-alts-track {
        position: relative; display: flex; padding: 2px; border-radius: 999px;
        background: rgba(127, 127, 127, .13);
      }
      .marble-alts-thumb {
        position: absolute; top: 2px; bottom: 2px; left: 0; width: 0;
        border-radius: 999px; background: rgba(255, 255, 255, .95);
        box-shadow: 0 1px 2px rgba(0, 0, 0, .16);
        transition: transform .18s cubic-bezier(.32, .72, 0, 1), width .18s cubic-bezier(.32, .72, 0, 1);
      }
      .marble-alts-v {
        position: relative; padding: 2px 8px; border: 0; border-radius: 999px;
        background: none; color: currentColor; opacity: .5; cursor: pointer;
        font: inherit; letter-spacing: .04em;
      }
      .marble-alts-v[aria-pressed="true"] { opacity: 1; }
      .marble-alts-v:focus-visible { outline: 1px solid #5b8def; outline-offset: 1px; }
      .marble-alts button.marble-alts-edge {
        width: 16px; height: 16px; padding: 0; border: 0; border-radius: 999px;
        background: none; color: currentColor; opacity: .4; cursor: pointer;
        font: inherit; line-height: 16px;
      }
      .marble-alts button.marble-alts-edge:hover { opacity: 1; background: rgba(127, 127, 127, .16); }
      .marble-alts .marble-alts-drop:hover { color: #b4544f; }
      marble-alt > [data-marble-alt] { display: none; }
      marble-alt > .marble-alt-shown { display: block; }
    `);
    addressable.push('marble-alt', 'marble-alt > *');
    wirers.push(wireAlternatives);

    const ALT = 'data-marble-alt';
    const ACTIVE = 'data-marble-active';

    const nameOf = (el) => el?.getAttribute(ALT) ?? null;

    function activeVersion(alt) {
      const versions = persistentChildren(alt);
      // An unrecognized name means the file was hand-edited into disagreement.
      // Falling back to the first version keeps something on screen either way.
      return versions.find((el) => nameOf(el) === alt.getAttribute(ACTIVE)) ?? versions[0] ?? null;
    }

    function nextName(versions) {
      const numbered = versions
        .map((el) => Number(/^v(\d+)$/.exec(nameOf(el) ?? '')?.[1]))
        .filter(Number.isFinite);
      return `v${Math.max(versions.length, ...numbered) + 1}`;
    }

    function wireAlternatives(root) {
      for (const alt of within(root, 'marble-alt')) {
        if (!claim(alt, 'alt')) continue;

        const widget = document.createElement('div');
        widget.className = 'marble-alts';
        widget.setAttribute(TRANSIENT, '');
        // The versions may themselves be editable, so the chrome has to be an
        // island the caret can't wander into.
        widget.setAttribute('contenteditable', 'false');
        widget.innerHTML = `
          <span class="marble-alts-track" role="group" aria-label="Versions">
            <span class="marble-alts-thumb"></span>
          </span>
          <button class="marble-alts-edge marble-alts-add" title="Add a version">+</button>
          <button class="marble-alts-edge marble-alts-drop" title="Delete this version">×</button>
        `;
        const track = widget.querySelector('.marble-alts-track');
        const thumb = widget.querySelector('.marble-alts-thumb');
        const drop = widget.querySelector('.marble-alts-drop');

        // No control decides what is on screen: each one writes the attribute
        // and the stylesheet reads it. That is why a switch arriving from a
        // text editor or a model lands exactly the way a click does.
        function setActive(name) {
          if (!name || alt.getAttribute(ACTIVE) === name) return null;
          const id = marble.id(alt);
          const undo = { type: 'setAttr', id, name: ACTIVE, value: alt.getAttribute(ACTIVE) };
          const redo = { type: 'setAttr', id, name: ACTIVE, value: name };
          alt.setAttribute(ACTIVE, name);
          marble.op(redo, { immediate: true });
          return { redo, undo };
        }

        function show(name) {
          const step = setActive(name);
          if (step) marble.record({ redo: [step.redo], undo: [step.undo] });
          render();
        }

        function render() {
          const versions = persistentChildren(alt);

          // A hand-written alternative needn't be named; naming it is a splice,
          // exactly like the ids assigned on first sight.
          versions.forEach((version, index) => {
            if (nameOf(version)) return;
            const name = `v${index + 1}`;
            version.setAttribute(ALT, name);
            if (marble.id(version)) {
              marble.op({ type: 'setAttr', id: marble.id(version), name: ALT, value: name });
            }
          });

          const current = activeVersion(alt);

          for (const version of versions) {
            version.classList.toggle('marble-alt-shown', version === current);
          }

          // Rebuilt only when the set of versions changes, so an ordinary
          // switch moves the thumb rather than replacing the control under the
          // cursor.
          const names = versions.map(nameOf);
          if (track.dataset.names !== names.join('\u0000')) {
            track.dataset.names = names.join('\u0000');
            for (const stale of track.querySelectorAll('button')) stale.remove();
            for (const name of names) {
              const button = document.createElement('button');
              button.className = 'marble-alts-v';
              button.dataset.name = name;
              button.textContent = name;
              button.addEventListener('click', () => show(name));
              track.append(button);
            }
          }

          for (const button of track.querySelectorAll('button')) {
            const on = button.dataset.name === nameOf(current);
            button.setAttribute('aria-pressed', String(on));
            if (!on) continue;
            thumb.style.width = `${button.offsetWidth}px`;
            thumb.style.transform = `translateX(${button.offsetLeft}px)`;
          }
          drop.hidden = versions.length < 2;
        }

        widget.querySelector('.marble-alts-add').addEventListener('click', () => {
          const current = activeVersion(alt);
          if (!current) return;

          // The new version starts as a copy of the one on screen, because a
          // candidate phrasing is nearly always an edit of the current one.
          const version = marble.clone(current);
          for (const el of [version, ...version.querySelectorAll(`[${ID}]`)]) {
            el.removeAttribute(ID);
          }
          const name = nextName(persistentChildren(alt));
          version.setAttribute(ALT, name);
          assignIdsIn(version);

          const html = marble.source.outer(version);
          alt.insertBefore(version, widget);
          marble.adopt(version);
          const insert = { type: 'insert', html, parentId: marble.id(alt), beforeId: null };
          marble.op(insert, { immediate: true });
          const active = setActive(name);
          const undo = [marble.invert(insert), active?.undo].filter(Boolean);
          const redo = [insert, active?.redo].filter(Boolean);
          if (undo.length && redo.length) marble.record({ redo, undo });
          render();

          version.focus();
          getSelection()?.selectAllChildren(version);
        });

        drop.addEventListener('click', () => {
          const versions = persistentChildren(alt);
          if (versions.length < 2) return;
          const at = versions.indexOf(activeVersion(alt));
          const doomed = versions[at];
          const next = nameOf(versions[at + 1] ?? versions[at - 1]);
          const remove = { type: 'remove', id: marble.id(doomed) };
          const removeUndo = marble.invert(remove);
          const active = setActive(next);
          doomed.remove();
          marble.op(remove, { immediate: true });
          const undo = [removeUndo, active?.undo].filter(Boolean);
          const redo = [active?.redo, remove].filter(Boolean);
          if (undo.length && redo.length) marble.record({ redo, undo });
          render();
        });

        track.addEventListener('keydown', (event) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
          if (!step) return;
          event.preventDefault();
          const versions = persistentChildren(alt);
          const at = versions.indexOf(activeVersion(alt));
          const name = nameOf(versions[(at + step + versions.length) % versions.length]);
          show(name);
          track.querySelector(`[data-name="${CSS.escape(name)}"]`)?.focus();
        });

        alt.append(widget);
        render();
        // The thumb is measured, so it needs one frame in which the text has
        // been laid out — and the widget may have been wired before its font
        // arrived.
        requestAnimationFrame(render);

        new MutationObserver(render).observe(alt, {
          attributes: true,
          attributeFilter: [ACTIVE],
          childList: true,
        });
      }
    }

    // ==== part: state ====

    // Five interactions that every real document turned out to need and, before
    // they were named, hand-rolled — a checkable row, a view switcher, a
    // disclosure, a counter, a note. Hand-rolled they were written well only if
    // whoever wrote it remembered to, which is why the corpus has 177 hover
    // rules and 8 focus-visible ones. Named, they are written well once.
    //
    // All five share one shape. The fact lives in **one attribute on one target**
    // and everything else is derived from it: the appearance by the document's
    // CSS, the announced state by the wiring below, and both re-derived from a
    // MutationObserver so an undo, a hand edit, or another tab writing the file
    // can never leave the two disagreeing.
    //
    //   data-marble-of="<selector>"  the target, via closest(). Default: itself.

    marble.pageOnly('aria-pressed', 'aria-expanded', 'aria-current', 'aria-disabled', 'tabindex', 'role');

    // The target has to be in the file before an op can name it.
    function resolve(el) {
      const selector = el.getAttribute('data-marble-of');
      const node = selector ? el.closest(selector) : el;
      if (!node) return null;
      if (!marble.id(node)) marble.address([node]);
      return marble.id(node) ? node : null;
    }

    // One attribute, one op, and its inverse — the whole of what these five do.
    function setAttr(node, name, value, look = false) {
      const id = marble.id(node);
      if (!id) return;
      const prior = node.getAttribute(name);
      node.setAttribute(name, value);
      const op = { type: 'setAttr', id, name, value };
      marble.record({ redo: [op], undo: [{ type: 'setAttr', id, name, value: prior }] });
      marble.op(op, { immediate: true, look });
    }

    // Looking or changing. A step, an expand and a choose usually move only
    // where a person is in the page, so they file as looking, unless the
    // control says data-marble-look="off": a choose that records an answer or
    // a status. A toggle is a change unless it says data-marble-look, as a
    // "hide what's done" would. Read at the press, so a page can change its mind.
    // The carrier files a look like any op; a host that lets someone else open
    // the page keeps theirs in their own tab.
    function looks(el, byDefault) {
      const says = el.getAttribute('data-marble-look');
      return says === null ? byDefault : says !== 'off';
    }

    const observe = (node, name, sync) =>
      new MutationObserver(sync).observe(node, { attributes: true, attributeFilter: [name] });

    // A <button> is focusable, announces itself, and fires on Enter and Space
    // for free. Anything else needs all four of tabindex, role, the keys, and
    // the ARIA state, or it is furniture with a cursor.
    function control(el, role) {
      if (!(el instanceof HTMLButtonElement)) {
        if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
        if (!el.hasAttribute('role')) el.setAttribute('role', role);
        el.addEventListener('keydown', (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          el.click();
        });
      }
      // The sentence that tells the intent layer what this is for is also the
      // only description a screen reader has, when the control is a bare glyph.
      const instruction = el.getAttribute('data-marble-instruction');
      if (instruction && !el.hasAttribute('aria-label') && !marble.text(el).trim()) {
        el.setAttribute('aria-label', instruction);
      }
    }

    // ---- toggle: data-marble-toggle="data-done:yes|no"

    addressable.push('[data-marble-toggle]');
    wirers.push(wireToggle);

    function wireToggle(root) {
      for (const el of within(root, '[data-marble-toggle]')) {
        if (!claim(el, 'toggle')) continue;
        const spec = el.getAttribute('data-marble-toggle') || '';
        const cut = spec.indexOf(':');
        const name = spec.slice(0, cut).trim();
        const [on, off] = spec.slice(cut + 1).split('|').map((v) => v.trim());
        const node = resolve(el);
        if (!name || !on || off === undefined || !node) continue;

        control(el, 'button');
        const sync = () => el.setAttribute('aria-pressed', String(node.getAttribute(name) === on));
        sync();
        observe(node, name, sync);
        el.addEventListener('click', () => {
          setAttr(node, name, node.getAttribute(name) === on ? off : on, looks(el, false));
          sync();
        });
      }
    }

    // ---- choose: one of a set is current
    //
    //   <span data-marble-choose="data-view" data-marble-of=".comp">
    //     <button data-marble-value="list">Reading</button>
    //     <button data-marble-value="cal">Front page</button>
    //   </span>

    addressable.push('[data-marble-choose]');
    wirers.push(wireChoose);

    function wireChoose(root) {
      for (const box of within(root, '[data-marble-choose]')) {
        if (!claim(box, 'choose')) continue;
        const name = (box.getAttribute('data-marble-choose') || '').trim();
        const node = resolve(box);
        const options = [...box.querySelectorAll('[data-marble-value]')];
        if (!name || !node || !options.length) continue;

        if (!box.hasAttribute('role')) box.setAttribute('role', 'group');
        const sync = () => {
          const current = node.getAttribute(name);
          for (const option of options) {
            option.setAttribute('aria-pressed', String(option.getAttribute('data-marble-value') === current));
          }
        };
        for (const option of options) {
          control(option, 'button');
          option.addEventListener('click', () => {
            setAttr(node, name, option.getAttribute('data-marble-value'), looks(box, true));
            sync();
          });
        }
        sync();
        observe(node, name, sync);

        // A segmented control is one stop on the tab ring and the arrows move
        // within it — what every other segmented control on the platform does.
        box.addEventListener('keydown', (event) => {
          const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
            : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
          const at = options.indexOf(document.activeElement);
          if (!step || at < 0) return;
          event.preventDefault();
          options[(at + step + options.length) % options.length].focus();
        });
      }
    }

    // ---- expand: a second reading, in place

    addressable.push('[data-marble-expand]');
    wirers.push(wireExpand);

    function wireExpand(root) {
      for (const el of within(root, '[data-marble-expand]')) {
        if (!claim(el, 'expand')) continue;
        const node = resolve(el);
        if (!node) continue;
        const NAME = 'data-expanded';

        control(el, 'button');
        const panel = el.getAttribute('data-marble-controls');
        const panelId = panel && marble.id(document.querySelector(panel));
        if (panelId) el.setAttribute('aria-controls', panelId);

        const sync = () => el.setAttribute('aria-expanded', String(node.getAttribute(NAME) === 'yes'));
        sync();
        observe(node, NAME, sync);
        el.addEventListener('click', () => {
          setAttr(node, NAME, node.getAttribute(NAME) === 'yes' ? 'no' : 'yes', looks(el, true));
          sync();
        });
      }
    }

    // ---- step: data-marble-step="data-weeks:1:12" data-marble-by="-1"

    addressable.push('[data-marble-step]');
    wirers.push(wireStep);

    function wireStep(root) {
      for (const el of within(root, '[data-marble-step]')) {
        if (!claim(el, 'step')) continue;
        const [name, min, max] = (el.getAttribute('data-marble-step') || '').split(':').map((v) => v.trim());
        const node = resolve(el);
        const low = Number(min);
        const high = Number(max);
        const by = Number(el.getAttribute('data-marble-by') || 1);
        if (!name || !node || !Number.isFinite(low) || !Number.isFinite(high)) continue;

        control(el, 'button');
        const at = () => {
          const now = Number(node.getAttribute(name));
          return Number.isFinite(now) ? now : low;
        };
        // A stepper at its bound stays where it is and says so, rather than
        // going quiet and leaving you pressing a live-looking button.
        const sync = () => {
          const blocked = at() + by < low || at() + by > high;
          el.setAttribute('aria-disabled', String(blocked));
          el.classList.toggle('marble-at-end', blocked);
        };
        sync();
        observe(node, name, sync);
        el.addEventListener('click', () => {
          const next = Math.min(high, Math.max(low, at() + by));
          if (next === at()) return;
          setAttr(node, name, String(next), looks(el, true));
          sync();
        });
      }
    }

    // ---- note: say something about a row without changing the row
    //
    // The annotation is ordinary content in the file, so it is addressable,
    // editable, greppable and diffable — which is what turns a note from a
    // comment into an instruction a later run can act on.

    css.push(`
      .marble-note:hover, .marble-note:focus-visible { color: #6f8fb0; }
      [data-marble-note-body] { margin: .25rem 0 0; }
      [data-marble-note-body]:empty::before {
        content: attr(data-ph); opacity: .4; font-style: italic;
      }
    `);
    addressable.push('[data-marble-note]');
    wirers.push(wireNote);

    function wireNote(root) {
      for (const el of within(root, '[data-marble-note]')) {
        if (!claim(el, 'note')) continue;

        const button = document.createElement('button');
        button.className = 'marble-btn marble-note';
        button.setAttribute(TRANSIENT, '');
        button.setAttribute('aria-label', 'Add a note');
        button.title = 'Add a note';
        button.textContent = '✎';
        button.addEventListener('click', () => {
          let body = el.querySelector(':scope > [data-marble-note-body]');
          if (!body) {
            const id = marble.newId();
            const op = {
              type: 'insert',
              parentId: marble.id(el),
              beforeId: null,
              html: `<p data-marble-id="${id}" data-marble-note-body data-marble-editable data-ph="Note"></p>`,
            };
            // apply adopts what it inserts, so the note is editable on arrival.
            marble.apply(op);
            marble.op(op);
            marble.record({ redo: [op], undo: [{ type: 'remove', id }] });
            body = marble.byId(id);
          }
          body?.focus();
        });
        grip(el).append(button);
      }
    }

    // ==== part: reversal ====

    // The carrier records an inverse for every gesture above. Until something
    // draws a way to reach it, that history is a correct, complete, unreachable
    // thing — which is what half the documents in the corpus shipped.
    //
    // This is also what a confirm dialog is for, done better. A dialog asks
    // before every delete and trains people to dismiss it; a reversal offered
    // where the loss happened costs nothing until you need it.

    css.push(`
      .marble-reversal {
        position: fixed; left: 1rem; bottom: 1rem; z-index: 9999;
        display: flex; align-items: center; gap: .6rem;
        padding: .45rem .5rem .45rem .8rem; border-radius: 8px;
        font: 500 12px/1.3 system-ui, sans-serif;
        background: rgba(20, 22, 26, .94); color: #dfe4ea;
        border: 1px solid rgba(255,255,255,.12);
        box-shadow: 0 6px 24px rgba(0,0,0,.3);
        opacity: 0; transform: translateY(4px);
        transition: opacity .18s ease, transform .18s ease;
        pointer-events: none;
      }
      .marble-reversal[data-open] { opacity: 1; transform: none; pointer-events: auto; }
      .marble-reversal button {
        border: 0; border-radius: 5px; padding: .25rem .55rem; cursor: pointer;
        font: 600 12px system-ui, sans-serif;
        background: rgba(255,255,255,.14); color: #fff;
      }
      .marble-reversal button:hover { background: rgba(255,255,255,.24); }
      .marble-reversal button:focus-visible { outline: 2px solid #8ab4f8; outline-offset: 2px; }
      @media (prefers-reduced-motion: reduce) {
        .marble-reversal { transition: opacity .18s ease; transform: none; }
      }
    `);

    const reversal = document.createElement('div');
    reversal.className = 'marble-reversal';
    reversal.setAttribute(TRANSIENT, '');
    // Announced when it appears, so the offer is not pointer-only.
    reversal.setAttribute('role', 'status');
    const reversalText = document.createElement('span');
    const reversalButton = document.createElement('button');
    reversalButton.textContent = 'Undo';
    reversal.append(reversalText, reversalButton);
    document.body.append(reversal);

    let reversalTimer = null;
    function offerUndo(label) {
      reversalText.textContent = label;
      reversal.setAttribute('data-open', '');
      clearTimeout(reversalTimer);
      reversalTimer = setTimeout(() => reversal.removeAttribute('data-open'), 7000);
    }
    reversalButton.addEventListener('click', () => {
      reversal.removeAttribute('data-open');
      if (marble.canUndo) marble.undo();
      syncHistory();
    });

    // Whether there is a way back is a live fact about the document, so it is
    // derived into a marble- class like any other — never mirrored into a
    // variable a script has to remember to update.
    function syncHistory() {
      document.body.classList.toggle('marble-can-undo', !!marble.canUndo);
      document.body.classList.toggle('marble-can-redo', !!marble.canRedo);
    }
    addEventListener('pointerup', syncHistory, true);
    addEventListener('keyup', syncHistory, true);
    wirers.push(syncHistory);

    // ==== part: history ====

    // Undo/redo is a carrier capability; binding the keys is the app's call,
    // same as drawing a save indicator. Native inputs keep the browser's own
    // undo — marble editables preventDefault so the stacks do not fight.
    addEventListener('keydown', (event) => {
      const mod = event.metaKey || event.ctrlKey;
      if (!mod || event.altKey) return;
      const key = event.key.toLowerCase();
      const isUndo = key === 'z' && !event.shiftKey;
      const isRedo = (key === 'z' && event.shiftKey) || key === 'y';
      if (!isUndo && !isRedo) return;

      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement &&
          target.isContentEditable &&
          !target.hasAttribute('data-marble-editable') &&
          !target.closest('[data-marble-editable]'))
      ) {
        return;
      }

      // A staged proposal is not history yet — Mod+Z discards it instead.
      if (isUndo && typeof marble.discardStaged === 'function' && marble.discardStaged()) {
        event.preventDefault();
        return;
      }

      // Anything still here with a caret in it is a marble editable — the guard
      // above sent the native inputs home. Inside one, the carrier owns the
      // history whether or not there is a step left in it: letting the key
      // through at the bottom of the ring handed the document to the browser's
      // own undo, which rewrites the field without the file hearing about it.
      const editing = target instanceof HTMLElement && target.isContentEditable;

      if (isUndo && marble.canUndo) {
        event.preventDefault();
        marble.undo();
      } else if (isRedo && marble.canRedo) {
        event.preventDefault();
        marble.redo();
      } else if (editing) {
        event.preventDefault();
      }
    });

    // ==== part: status ====

    // The carrier reports whether a change reached the file; drawing that is
    // the app's call, and an app that wants no save indicator deletes this.

    css.push(`
      .marble-status {
        position: fixed; right: 1rem; bottom: 1rem; z-index: 9999;
        padding: .3rem .6rem; border-radius: 999px;
        font: 500 11px ui-monospace, SFMono-Regular, Menlo, monospace;
        letter-spacing: .04em; pointer-events: none;
        opacity: 0; transition: opacity .25s ease;
        background: rgba(20, 22, 26, .92); color: #b7c0cc; border: 1px solid rgba(255,255,255,.12);
      }
      .marble-status[data-state="saving"] { opacity: 1; }
      .marble-status[data-state="saved"]  { opacity: .55; }
      .marble-status[data-state="error"]  { opacity: 1; background: #46201f; color: #ff9b9b; }
      .marble-status[data-sync="retrying"], .marble-status[data-sync="offline"],
      .marble-status[data-sync="signed-out"], .marble-status[data-sync="held"] {
        opacity: 1; background: #3d3218; color: #f4d58d;
      }
    `);

    const status = document.createElement('div');
    status.className = 'marble-status';
    status.setAttribute(TRANSIENT, '');
    document.body.append(status);

    // `state` is saving, saved or error; a newer carrier also says which kind of
    // not-saved it is in `sync`, and how many edits are waiting.
    const edits = (n) => `${n} edit${n === 1 ? '' : 's'}`;
    const words = (detail) => {
      switch (detail.sync ?? detail.state) {
        case 'saving': return 'Saving…';
        case 'saved':
          return detail.held ? `Saved · ${edits(detail.held)} from an earlier visit not sent` : 'Saved';
        case 'retrying': return 'Not saved yet · retrying';
        case 'offline': return `Offline · ${edits(detail.pending ?? 0)} waiting`;
        case 'signed-out': return `Signed out · ${edits(detail.pending ?? 0)} waiting`;
        case 'held': return `${edits(detail.held ?? 0)} from an earlier visit not sent`;
        default: return `Couldn’t save: ${detail.reason || detail.message || 'the host said no'}`;
      }
    };

    let statusTimer = null;
    document.addEventListener('marble:status', ({ detail }) => {
      status.dataset.state = detail.state;
      if (detail.sync) status.dataset.sync = detail.sync;
      else delete status.dataset.sync;
      status.textContent = words(detail);
      clearTimeout(statusTimer);
      if (detail.state === 'saved' && !detail.held) {
        statusTimer = setTimeout(() => (status.dataset.state = 'idle'), 1200);
      }
    });

    // ==== part: tail ====

    const style = document.createElement('style');
    style.setAttribute(TRANSIENT, '');
    style.textContent = css.join('\n');
    document.head.append(style);

    // Anything a hand can act on has to be addressable in the file first.
    const ADDRESSABLE = addressable.join(', ');
    marble.address(document.querySelectorAll(ADDRESSABLE));

    // Runs now over the document as it stands, and again over anything that
    // arrives later — an insert, an accepted proposal, an edit made to the file
    // in another window.
    marble.register((root) => {
      for (const wirer of wirers) wirer(root);
      live = true;
    });
  };

  // The carrier is injected after the document has been parsed, so this waits
  // rather than the other way round. No carrier, no affordances: the document
  // is still a page you can read, it just isn't one you can change.
  if (window.marble) begin(window.marble);
  else addEventListener('marble:ready', (event) => begin(event.detail), { once: true });
})();
