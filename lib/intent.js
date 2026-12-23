// The intent layer — a template, not a dependency.
//
// Like lib/affordances.js, this file is never served and never imported. It is
// copied into a `.mrbl` document's own `<script>`. Selection is not a fact
// about documents: what is worth pointing at, what a corner drag means, and
// whether a proposal is reviewed in place or in a panel are all things an app
// is entitled to decide for itself. A carrier that shipped this would be
// answering those questions on every document it ever opened.
//
// What the carrier provides is `window.marble`: addressing, ops, apply, invert.
// Everything below is written against that surface and `fetch('/intent')`.
//
// The markers are cut points. `shared`, `chrome` and `tail` are always
// needed; `selection` underpins the rest; `marquee`, `handles` and `call`
// are independent of each other. `pending` and `review` are two halves of what
// becomes of an answer — one keeps the work, the other shows it — and a
// document that takes either takes both. `factory` needs both of those, and a
// registry of the document's own tools for its cascade to replay.
//
// With no carrier there is no `window.marble`, nothing below runs, and the
// document is a page you can read but not change.

// ==== part: shared ====
(() => {
  const begin = (marble) => {
    const TRANSIENT = 'data-marble-transient';
    const SELECTED = 'data-marble-selected';
    const PROPOSED = 'data-marble-proposed';
    // What is being worked on right now. A question takes seconds to answer and
    // the selection that asked it does not last that long, so the mark goes on the
    // elements rather than on the box that was drawn round them.
    const PENDING = 'data-marble-pending';

    // What a person is allowed to point at. Affordances imply selectability, and
    // `data-marble-selectable` marks the rest — a figure, a widget, a panel.
    const SELECTABLE = [
      '[data-marble-selectable]',
      '[data-marble-widget]',
      '[data-marble-editable]',
      '[data-marble-removable]',
      '[data-marble-sortable] > *',
    ].join(',');

    const NON_MARQUEE = 'a, button, input, select, textarea, [contenteditable], .marble-sel, .marble-grip';

    const transient = (el) => el.hasAttribute(TRANSIENT);

    // ==== part: chrome ====

    // ------------------------------------------------------------------- chrome

    const style = document.createElement('style');
    style.setAttribute(TRANSIENT, '');
    style.textContent = `
      [${SELECTED}] { outline: 1px dashed rgba(77, 126, 168, .85); outline-offset: 3px; }
      .marble-band {
        position: fixed; z-index: 9997; pointer-events: none;
        border: 1px solid rgba(77, 126, 168, .8);
        background: rgba(77, 126, 168, .08);
      }
      .marble-sel { position: fixed; z-index: 9998; pointer-events: none; }
      .marble-sel-box {
        position: absolute; inset: 0;
        border: 1px solid rgba(77, 126, 168, .55); border-radius: 2px;
      }
      .marble-sel-handle {
        position: absolute; width: 9px; height: 9px; pointer-events: auto;
        background: #fff; border: 1.5px solid #4d7ea8; border-radius: 1px;
      }
      .marble-sel-handle[data-corner="nw"] { left: -5px; top: -5px; cursor: nwse-resize; }
      .marble-sel-handle[data-corner="ne"] { right: -5px; top: -5px; cursor: nesw-resize; }
      .marble-sel-handle[data-corner="sw"] { left: -5px; bottom: -5px; cursor: nesw-resize; }
      .marble-sel-handle[data-corner="se"] { right: -5px; bottom: -5px; cursor: nwse-resize; }
      .marble-bar {
        position: absolute; left: 0; bottom: calc(100% + 9px);
        display: flex; align-items: center; gap: 6px; pointer-events: auto;
        padding: 5px 6px; border-radius: 7px; white-space: nowrap;
        background: rgba(20, 22, 26, .95); border: 1px solid rgba(255, 255, 255, .13);
        box-shadow: 0 6px 22px rgba(0, 0, 0, .28);
        font: 500 11.5px/1 ui-sans-serif, system-ui, sans-serif; color: #d7dee8;
      }
      .marble-bar-count {
        padding: 0 6px; color: #8c98a8; letter-spacing: .03em;
        font: 500 10px ui-monospace, SFMono-Regular, Menlo, monospace;
      }
      .marble-bar input {
        width: 15rem; padding: 5px 8px; border-radius: 5px;
        border: 1px solid rgba(255, 255, 255, .14); background: rgba(255, 255, 255, .06);
        color: #eef2f7; font: inherit; outline: none;
      }
      .marble-bar input:focus { border-color: rgba(155, 182, 207, .7); }
      .marble-bar input::placeholder { color: #6f7a89; }
      .marble-bar button {
        padding: 5px 9px; border-radius: 5px; cursor: pointer; font: inherit;
        border: 1px solid rgba(255, 255, 255, .14); background: rgba(255, 255, 255, .07);
        color: #e7edf4;
      }
      .marble-bar button:hover { background: rgba(155, 182, 207, .22); }
      .marble-bar button[disabled] { opacity: .45; cursor: default; }
      .marble-bar .marble-bar-primary { background: #3f6d94; border-color: #4d7ea8; color: #fff; }
      .marble-bar .marble-bar-primary:hover { background: #4d7ea8; }
      .marble-bar[data-state="busy"] .marble-bar-count { color: #cbd6e4; }
      .marble-bar[data-state="error"] .marble-bar-count { color: #ff9b9b; }

      /* After the selection outline, so a thing being worked on says so even
         while it is still selected. The outline breathes rather than the
         background filling, because the element's own background is content. */
      [${PENDING}] {
        outline: 1.5px dashed rgba(155, 182, 207, .95); outline-offset: 3px;
        animation: marble-waiting 1.4s ease-in-out infinite;
      }
      @keyframes marble-waiting {
        0%, 100% { outline-color: rgba(155, 182, 207, .22); }
        50% { outline-color: rgba(155, 182, 207, .95); }
      }

      .marble-runs {
        position: fixed; right: 14px; bottom: 14px; z-index: 9996;
        display: flex; flex-direction: column; gap: 6px; width: 16.5rem;
        max-height: 62vh; overflow-y: auto;
        font: 400 11.5px/1.45 ui-sans-serif, system-ui, sans-serif;
      }
      .marble-run {
        flex: none; padding: 7px 8px 8px; border-radius: 7px; cursor: pointer;
        background: rgba(20, 22, 26, .95); border: 1px solid rgba(255, 255, 255, .13);
        box-shadow: 0 6px 22px rgba(0, 0, 0, .28); color: #d7dee8;
      }
      .marble-run:hover { border-color: rgba(155, 182, 207, .5); }
      .marble-run-head {
        display: flex; align-items: center; gap: 6px; color: #8c98a8;
        font: 500 10px ui-monospace, SFMono-Regular, Menlo, monospace;
        letter-spacing: .03em;
      }
      .marble-run-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: #8c98a8; }
      .marble-run-time { margin-left: auto; font-variant-numeric: tabular-nums; }
      .marble-run-drop {
        margin: -4px -4px -4px 0; padding: 0 3px; border: 0; background: none;
        color: #6f7a89; cursor: pointer;
        font: 400 14px/1 ui-sans-serif, system-ui, sans-serif;
      }
      .marble-run-drop:hover { color: #e7edf4; }
      .marble-run-said, .marble-run-note {
        display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .marble-run-said { margin-top: 5px; color: #e7edf4; }
      .marble-run-note { margin-top: 4px; color: #9fb0c2; }
      .marble-run-actions { display: flex; gap: 5px; margin-top: 7px; }
      .marble-run-actions button {
        padding: 3px 8px; border-radius: 5px; cursor: pointer;
        font: 500 11px ui-sans-serif, system-ui, sans-serif;
        border: 1px solid rgba(255, 255, 255, .14); background: rgba(255, 255, 255, .07);
        color: #e7edf4;
      }
      .marble-run-actions button:hover { background: rgba(155, 182, 207, .22); }
      .marble-run-actions .marble-bar-primary { background: #3f6d94; border-color: #4d7ea8; color: #fff; }
      .marble-run[data-status="thinking"] .marble-run-dot {
        background: #4d7ea8; animation: marble-pulse 1.2s ease-in-out infinite;
      }
      @keyframes marble-pulse { 0%, 100% { opacity: .3; } 50% { opacity: 1; } }
      .marble-run[data-status="ready"] { border-color: rgba(155, 182, 207, .45); }
      .marble-run[data-status="ready"] .marble-run-dot { background: #cbd6e4; }
      .marble-run[data-status="showing"] .marble-run-dot { background: #7fc9a5; }
      .marble-run[data-status="failed"] .marble-run-dot { background: #ff9b9b; }
      .marble-run[data-status="failed"] .marble-run-note { color: #ff9b9b; }

      [${PROPOSED}] {
        outline: 1px solid rgba(77, 126, 168, .9); outline-offset: 3px;
        background: rgba(77, 126, 168, .08);
        animation: marble-land .5s ease-out;
      }
      @keyframes marble-land {
        from { background: rgba(77, 126, 168, .3); }
        to { background: rgba(77, 126, 168, .08); }
      }
      .marble-review {
        position: fixed; z-index: 9999; max-width: 30rem;
        padding: 9px 10px; border-radius: 7px;
        background: rgba(20, 22, 26, .96); border: 1px solid rgba(255, 255, 255, .13);
        box-shadow: 0 8px 26px rgba(0, 0, 0, .3);
        font: 400 12px/1.45 ui-sans-serif, system-ui, sans-serif; color: #d7dee8;
      }
      .marble-review-note { margin-bottom: 8px; color: #e7edf4; }
      .marble-review-actions { display: flex; gap: 6px; align-items: center; }
      .marble-review button {
        padding: 4px 10px; border-radius: 5px; cursor: pointer;
        font: 500 11.5px ui-sans-serif, system-ui, sans-serif;
        border: 1px solid rgba(255, 255, 255, .14); background: rgba(255, 255, 255, .07);
        color: #e7edf4;
      }
      .marble-review button:hover { background: rgba(155, 182, 207, .22); }
      .marble-review .marble-bar-primary { background: #3f6d94; border-color: #4d7ea8; color: #fff; }
      .marble-review-toggle { margin-left: auto; color: #8c98a8 !important; }
      .marble-review-ops {
        margin: 8px 0 0; max-height: 11rem; overflow: auto; white-space: pre-wrap;
        font: 400 10px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; color: #9fb0c2;
        border-top: 1px solid rgba(255, 255, 255, .1); padding-top: 7px;
      }
    `;
    document.head.append(style);

    const overlay = document.createElement('div');
    overlay.className = 'marble-sel';
    overlay.setAttribute(TRANSIENT, '');
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="marble-sel-box"></div>
      <div class="marble-sel-handle" data-corner="nw"></div>
      <div class="marble-sel-handle" data-corner="ne"></div>
      <div class="marble-sel-handle" data-corner="sw"></div>
      <div class="marble-sel-handle" data-corner="se"></div>
      <div class="marble-bar">
        <span class="marble-bar-count"></span>
        <input type="text" placeholder="tell it what to do…" aria-label="Instruction">
        <button data-act="prose" hidden>prose</button>
        <button data-act="factory">Make a tool</button>
        <button class="marble-bar-primary" data-act="dtrt">Do The Right Thing</button>
      </div>
    `;
    document.body.append(overlay);

    const bar = overlay.querySelector('.marble-bar');
    const count = overlay.querySelector('.marble-bar-count');
    const prompt = overlay.querySelector('.marble-bar input');
    const proseButton = overlay.querySelector('[data-act="prose"]');

    // A node either carries the prose that generated it, or a pointer to the
    // record of the instruction that touched it.
    const provenanceOf = (el) =>
      el?.getAttribute('data-marble-instruction') ? 'instruction' :
      el?.getAttribute('data-marble-intent') ? 'intent' : null;

    // ==== part: selection ====

    // ---------------------------------------------------------------- selection

    const selection = new Set();

    // What the count chip says when it is saying something other than a count —
    // scrolling repositions the box, and a reflow must not eat the message.
    let label = null;

    // Something the toolbar has to refuse outright. An answer that goes wrong has a
    // card in the tray to say so on; a gesture turned away never got that far, and
    // the chip is the only place left to say it.
    let complaint = null;

    // The toolbar can only speak for the selection it is attached to, so the one
    // thing it has to ask `pending` is whether that selection is being worked on.
    // Everything else a run has to say, it says in the tray.
    let working = () => null;

    const candidates = () =>
      [...document.querySelectorAll(SELECTABLE)].filter(
        (el) => !transient(el) && !el.closest(`[${TRANSIENT}]`),
      );

    // The nearest thing worth pointing at, so a click on a caption selects the
    // caption and not the whole figure.
    const selectableFrom = (node) => {
      const el = node instanceof Element ? node : node?.parentElement;
      const found = el?.closest(SELECTABLE);
      return found && !found.closest(`[${TRANSIENT}]`) ? found : null;
    };

    // A selection containing both a parent and its child is almost never what was
    // meant, and it makes the source slices sent to a model redundant.
    function dropNested() {
      for (const el of [...selection]) {
        for (const other of selection) {
          if (other !== el && other.contains(el)) selection.delete(el);
        }
      }
    }

    function render() {
      for (const el of document.querySelectorAll(`[${SELECTED}]`)) {
        if (!selection.has(el)) el.removeAttribute(SELECTED);
      }
      for (const el of selection) el.setAttribute(SELECTED, '');

      if (!selection.size) {
        overlay.hidden = true;
        return;
      }

      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      for (const el of selection) {
        const r = el.getBoundingClientRect();
        left = Math.min(left, r.left);
        top = Math.min(top, r.top);
        right = Math.max(right, r.right);
        bottom = Math.max(bottom, r.bottom);
      }
      const pad = 4;
      overlay.hidden = false;
      overlay.style.left = `${left - pad}px`;
      overlay.style.top = `${top - pad}px`;
      overlay.style.width = `${right - left + pad * 2}px`;
      overlay.style.height = `${bottom - top + pad * 2}px`;
      const busy = !complaint && !label && working();
      count.textContent = complaint ?? label ?? busy ?? `${selection.size} selected`;
      bar.dataset.state = complaint ? 'error' : busy ? 'busy' : 'idle';
      // Anything a model wrote can be read back as the sentence that wrote it.
      const only = selection.size === 1 ? [...selection][0] : null;
      proseButton.hidden = !provenanceOf(only);
      // Keep the toolbar on screen when the selection runs off the top.
      bar.style.bottom = top < 56 ? 'auto' : '';
      bar.style.top = top < 56 ? 'calc(100% + 9px)' : '';
    }

    // The box tracks the page, so it has to follow scrolling and reflow.
    let frame = null;
    const reposition = () => {
      if (frame || !selection.size) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        render();
      });
    };
    addEventListener('scroll', reposition, { passive: true, capture: true });
    addEventListener('resize', reposition, { passive: true });

    // Saying no to a gesture. It holds until the selection changes, which is the
    // next thing anyone does after being told no.
    function refuse(message) {
      complaint = message;
      render();
    }

    function setSelection(elements) {
      label = null;
      complaint = null;
      selection.clear();
      for (const el of elements) selection.add(el);
      dropNested();
      render();
    }

    function toggle(el) {
      if (selection.has(el)) {
        selection.delete(el);
        render();
        return;
      }
      // Shift-clicking inside something already selected reads as "this, more
      // precisely" rather than "both", so the ancestor gives way.
      for (const other of [...selection]) if (other.contains(el)) selection.delete(other);
      selection.add(el);
      dropNested();
      render();
    }

    const clear = () => setSelection([]);

    // ==== part: marquee ====

    // ------------------------------------------------------------------ marquee

    let band = null;
    let anchor = null;

    addEventListener('mousedown', (event) => {
      if (event.button !== 0 || overlay.contains(event.target)) return;

      const target = event.target;
      const hit = selectableFrom(target);

      // Shift-click builds the selection up one element at a time, and has to win
      // over the browser's own click behaviour on editable text.
      if (event.shiftKey && hit) {
        event.preventDefault();
        toggle(hit);
        return;
      }

      // A drag that starts on live content is that content's own business.
      if (target.closest?.(NON_MARQUEE)) return;

      anchor = { x: event.clientX, y: event.clientY, moved: false };
    });

    addEventListener('mousemove', (event) => {
      if (!anchor) return;
      const dx = event.clientX - anchor.x;
      const dy = event.clientY - anchor.y;
      if (!anchor.moved && Math.hypot(dx, dy) < 5) return;

      if (!anchor.moved) {
        anchor.moved = true;
        band = document.createElement('div');
        band.className = 'marble-band';
        band.setAttribute(TRANSIENT, '');
        document.body.append(band);
      }
      event.preventDefault();
      getSelection()?.removeAllRanges();

      const rect = {
        left: Math.min(anchor.x, event.clientX),
        top: Math.min(anchor.y, event.clientY),
        right: Math.max(anchor.x, event.clientX),
        bottom: Math.max(anchor.y, event.clientY),
      };
      Object.assign(band.style, {
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.right - rect.left}px`,
        height: `${rect.bottom - rect.top}px`,
      });
      anchor.rect = rect;
    });

    addEventListener('mouseup', (event) => {
      if (!anchor) return;
      const dragged = anchor.moved;
      const rect = anchor.rect;
      anchor = null;
      band?.remove();
      band = null;

      if (!dragged) {
        // A plain click on the background dismisses; on content, leaves it alone.
        if (!selectableFrom(event.target) && !overlay.contains(event.target)) clear();
        return;
      }

      const caught = candidates().filter((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.width > 0 &&
          r.right > rect.left &&
          r.left < rect.right &&
          r.bottom > rect.top &&
          r.top < rect.bottom
        );
      });
      setSelection(event.shiftKey ? [...selection, ...caught] : caught);
    });

    addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (document.activeElement === prompt) prompt.blur();
      else if (selection.size) clear();
    });

    // ==== part: handles ====

    // ------------------------------------------------------------ corner handles

    // Dragging a corner is the one gesture in this layer that carries a magnitude,
    // and `scale` is deliberately not an op: it is a request for an interpretation.
    let onScale = () => {};

    for (const handle of overlay.querySelectorAll('.marble-sel-handle')) {
      handle.addEventListener('mousedown', (event) => {
        event.preventDefault();
        event.stopPropagation();

        const start = overlay.getBoundingClientRect();
        const corner = handle.dataset.corner;
        const outward = { nw: [-1, -1], ne: [1, -1], sw: [-1, 1], se: [1, 1] }[corner];
        let scale = { x: 1, y: 1 };

        const onMove = (move) => {
          const dx = (move.clientX - event.clientX) * outward[0];
          const dy = (move.clientY - event.clientY) * outward[1];
          scale = {
            x: Math.max(0.15, (start.width + dx) / start.width),
            y: Math.max(0.15, (start.height + dy) / start.height),
          };
          overlay.style.width = `${Math.max(24, start.width * scale.x)}px`;
          overlay.style.height = `${Math.max(24, start.height * scale.y)}px`;
          if (corner === 'nw' || corner === 'ne') {
            overlay.style.top = `${start.bottom - start.height * scale.y}px`;
          }
          if (corner === 'nw' || corner === 'sw') {
            overlay.style.left = `${start.right - start.width * scale.x}px`;
          }
        };

        const onUp = () => {
          removeEventListener('mousemove', onMove);
          removeEventListener('mouseup', onUp);
          render();
          const changed = Math.abs(scale.x - 1) > 0.06 || Math.abs(scale.y - 1) > 0.06;
          if (changed && selection.size) onScale(scale);
        };

        addEventListener('mousemove', onMove);
        addEventListener('mouseup', onUp);
      });
    }

    bar.addEventListener('click', (event) => {
      const act = event.target.closest('[data-act]')?.dataset.act;
      if (act === 'dtrt') start({ kind: 'dtrt' });
      else if (act === 'factory') makeFactory();
      else if (act === 'prose') openProse([...selection][0]);
    });

    prompt.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || !prompt.value.trim()) return;
      const text = prompt.value.trim();
      const target = regenerating;
      regenerating = null;
      prompt.value = '';
      prompt.placeholder = 'tell it what to do…';
      // The field empties rather than locking. Asking takes seconds, and someone
      // who has asked one thing is free to ask another or to let go of the
      // selection entirely — the question is the tray's business now.
      //
      // Editing the prose a tool was made from and running it again is the
      // downward half of promotion: the sentence remains the source of truth.
      // For a factory that goes further — the rewrite is replayed over
      // everything the old version made, so the family does not drift apart.
      if (factoryName(target)) {
        // Its own source goes along as a target: the rewrite has to remove the
        // script that registers the old function, and an op cannot name an
        // element the model was never shown.
        const source = marble.byId(target.getAttribute(SOURCE));
        start({
          kind: 'factory',
          instruction: text,
          targets: source ? [target, source] : [target],
          where: WORKSHOP,
          expand: () => cascade(target),
        });
        return;
      }
      start(
        target
          ? { kind: 'promote', instruction: text, targets: [target] }
          : { kind: 'instruct', instruction: text },
      );
    });

    // Reading a generated thing back as the prose that made it.
    let regenerating = null;

    async function openProse(el) {
      const kind = provenanceOf(el);
      if (!kind) return;

      let text = el.getAttribute('data-marble-instruction');
      let origin = 'carried by the tool itself';

      if (!text) {
        const id = el.getAttribute('data-marble-intent');
        const entry = await fetch(
          `/intents?app=${encodeURIComponent(marble.app)}&id=${encodeURIComponent(id)}`,
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
        text = entry?.instruction || entry?.note || '';
        origin = entry ? `${entry.kind} · ${new Date(entry.t).toLocaleString()}` : `no record of ${id}`;
      }

      regenerating = el;
      prompt.value = text;
      prompt.placeholder = 'edit the prose, then press Enter to regenerate';
      label = origin;
      render();
      prompt.focus();
      prompt.select();
    }
    // The toolbar is chrome, not content: clicking it must not clear the box.
    bar.addEventListener('mousedown', (event) => event.stopPropagation());

    // ==== part: pending ====

    // ------------------------------------------------------------------ pending

    // A question outlives the pointing that asked it. Everything else in this
    // layer is anchored to a selection — the box, the handles, the toolbar — so
    // letting go of one used to take away the only sign that a model was still
    // working, and the answer, when it came, either landed on a page whose person
    // had moved on or was shoved aside by the next question.
    //
    // So a run is a thing in its own right: what was asked, of what, how long it
    // has been going, and whether it has been looked at yet. The tray is the one
    // piece of chrome here anchored to the viewport rather than to a selection,
    // because it is the only piece that has to outlive one.

    const STATUS = {
      thinking: 'thinking…',
      ready: 'ready to review',
      showing: 'on the page',
      failed: 'failed',
    };

    // A gesture has no sentence of its own, so the tray says what was asked of it
    // — the same reading the server's prompt takes.
    const GIST = {
      dtrt: 'the selection is the question',
      scale: 'a corner drag, read as a restyle',
      promote: 'keep this as something that runs without a model',
    };

    const runs = [];
    const cards = new Map();
    let hovered = null;
    let ticking = null;
    let counter = 0;

    const tray = document.createElement('div');
    tray.className = 'marble-runs';
    tray.setAttribute(TRANSIENT, '');
    tray.hidden = true;
    document.body.append(tray);

    const asked = (run) => run.instruction || GIST[run.kind] || run.kind;

    // Before the model has said anything there is nothing to show but the stage it
    // is at, which is still more than a spinner: one of these means the question
    // has left, and the other means it came back and is being asked again.
    const PHASE = {
      requesting: 'sending the question…',
      // A model that is thinking is often not saying anything, and with the Claude
      // CLI it cannot: it forwards the thinking deltas with the words stripped out.
      // Which block it is in survives, and so does the token count, so that is what
      // is shown rather than a spinner standing in for both.
      thinking: 'thinking…',
      writing: 'writing the answer…',
      correcting: 'refused — asking again',
    };

    // A model thinks in paragraphs and the tray is three lines wide, so what is
    // shown is where it has got to rather than everything it has said.
    const tail = (text) => {
      const lines = (text ?? '').split('\n').filter((line) => line.trim());
      return lines[lines.length - 1]?.trim() ?? '';
    };

    const answered = (run) => {
      if (run.status === 'failed') return run.error;
      if (run.status === 'thinking') return tail(run.thinking) || PHASE[run.phase] || '';
      return run.note;
    };

    const clock = (ms) => {
      const seconds = Math.round(ms / 1000);
      if (seconds < 60) return `${seconds}s`;
      return `${Math.floor(seconds / 60)}m${String(seconds % 60).padStart(2, '0')}`;
    };

    // The count is the evidence. A question that has been going for two minutes and
    // is still producing tokens is working; one that has produced none is stuck,
    // and now you can tell which without waiting to find out.
    const elapsed = (run) =>
      clock((run.ended ?? Date.now()) - run.started) + (run.tokens ? ` · ${run.tokens} tok` : '');

    // What a run is about, said on the page and not only in the tray: while it is
    // thinking, and while the pointer is over its card. This is what a selection
    // you have let go of leaves behind.
    function marks() {
      const wanted = new Set();
      for (const run of runs) {
        if (run.status !== 'thinking' && run !== hovered) continue;
        for (const el of run.targets) if (el.isConnected) wanted.add(el);
      }
      for (const el of document.querySelectorAll(`[${PENDING}]`)) {
        if (!wanted.has(el)) el.removeAttribute(PENDING);
      }
      for (const el of wanted) el.setAttribute(PENDING, '');
    }

    function card(run) {
      const node = document.createElement('div');
      node.className = 'marble-run';
      node.dataset.run = run.id;
      node.innerHTML = `
        <div class="marble-run-head">
          <span class="marble-run-dot"></span>
          <span class="marble-run-where"></span>
          <span class="marble-run-time"></span>
          <button class="marble-run-drop" data-act="drop" title="Forget this">×</button>
        </div>
        <div class="marble-run-said"></div>
        <div class="marble-run-note"></div>
        <div class="marble-run-actions">
          <button class="marble-bar-primary" data-act="show" hidden>Review</button>
          <button data-act="retry" hidden>Ask again</button>
          <button data-act="stop" hidden>Stop</button>
        </div>
      `;
      return node;
    }

    // Which action a run is at the stage for.
    const OFFERED = { show: 'ready', retry: 'failed', stop: 'thinking' };

    function fill(node, run) {
      const size = run.targets.length;
      node.dataset.status = run.status;
      node.querySelector('.marble-run-where').textContent =
        `${STATUS[run.status]} · ${size} element${size === 1 ? '' : 's'}`;
      node.querySelector('.marble-run-time').textContent = elapsed(run);
      node.querySelector('.marble-run-said').textContent = asked(run);

      const note = node.querySelector('.marble-run-note');
      note.textContent = answered(run) ?? '';
      note.hidden = !note.textContent;

      const actions = node.querySelector('.marble-run-actions');
      for (const button of actions.children) {
        button.hidden = OFFERED[button.dataset.act] !== run.status;
      }
      actions.hidden = ![...actions.children].some((button) => !button.hidden);
    }

    // Cards are kept and updated rather than rebuilt, so a run does not lose the
    // pointer that is hovering it every time the clock ticks.
    function renderRuns() {
      for (const [id, node] of cards) {
        if (runs.some((run) => run.id === id)) continue;
        node.remove();
        cards.delete(id);
      }
      for (const run of runs) {
        let node = cards.get(run.id);
        if (!node) {
          node = card(run);
          cards.set(run.id, node);
          tray.append(node);
        }
        fill(node, run);
      }
      tray.hidden = !runs.length;
      marks();

      // A clock is only worth running while something is being timed.
      const timing = runs.some((run) => run.status === 'thinking');
      if (timing && !ticking) ticking = setInterval(tickRuns, 1000);
      if (!timing && ticking) {
        clearInterval(ticking);
        ticking = null;
      }
      // Whether what you are pointing at is being worked on may just have changed.
      if (selection.size) render();
    }

    function tickRuns() {
      for (const run of runs) {
        if (run.status !== 'thinking') continue;
        cards.get(run.id).querySelector('.marble-run-time').textContent = elapsed(run);
      }
    }

    // Tokens arrive far faster than a card needs repainting, and rebuilding the
    // tray on each one would cost the pointer whatever it was hovering. So the
    // card is written to directly, once a frame.
    function paint(run) {
      if (run.painting) return;
      run.painting = true;
      requestAnimationFrame(() => {
        run.painting = false;
        if (run.status !== 'thinking') return;

        // An app that shows its own waiting — chat puts it in the reply — is told
        // the same thing the tray is, rather than having to reach in for it.
        run.onProgress?.({
          text: answered(run),
          tokens: run.tokens,
          phase: run.phase,
          since: Date.now() - run.started,
        });

        const node = cards.get(run.id);
        if (!node) return;
        const note = node.querySelector('.marble-run-note');
        note.textContent = answered(run);
        note.hidden = !note.textContent;
        node.querySelector('.marble-run-time').textContent = elapsed(run);
      });
    }

    function open(request) {
      const run = {
        ...request,
        // Page-local. The server mints its own id for the record it keeps of the
        // exchange, and that one arrives with the answer.
        id: `run${++counter}`,
        status: 'thinking',
        started: Date.now(),
        ended: null,
        controller: new AbortController(),
        intentId: null,
        note: '',
        // What the model is saying on its way to an answer, and how much of it
        // there has been. Neither reaches the file: this is the page watching.
        thinking: '',
        tokens: 0,
        phase: null,
        error: null,
        ops: null,
        // Only a factory rewrite proposes more than it was answered; for everything
        // else `ops` is the answer and this stays null.
        answer: null,
        inverses: null,
        touched: [],
      };
      runs.push(run);
      renderRuns();
      return run;
    }

    function forget(run) {
      const at = runs.indexOf(run);
      if (at >= 0) runs.splice(at, 1);
      if (run === hovered) hovered = null;
      renderRuns();
    }

    function fail(run, message) {
      run.status = 'failed';
      run.error = message;
      run.ended = Date.now();
      renderRuns();
    }

    // Dismissing an answer that is on the page is discarding it: it was never
    // going to reach the file, but it is in front of you and has to come off.
    const drop = (run) => (run === showing ? discard() : forget(run));

    const stop = (run) => {
      run.controller.abort();
      forget(run);
    };

    function retry(run) {
      if (run.status !== 'failed') return;
      run.status = 'thinking';
      run.started = Date.now();
      run.ended = null;
      run.error = null;
      run.thinking = '';
      run.tokens = 0;
      run.phase = null;
      run.controller = new AbortController();
      renderRuns();
      ask(run);
    }

    // Coming back to a run, which means something different at each stage: a
    // waiting answer is brought onto the page, one already there is scrolled back
    // to, and a question still in flight or one that failed hands back the
    // selection it was asked of — with its sentence, so it can be edited and
    // asked again.
    function reopen(run) {
      if (run.status === 'ready') return show(run);
      if (run.status === 'showing') {
        placeReview();
        run.touched
          .find((el) => el.isConnected)
          ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
      }
      const alive = run.targets.filter((el) => el.isConnected);
      if (alive.length) {
        setSelection(alive);
        alive[0].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
      if (run.status === 'failed' && run.instruction) {
        prompt.value = run.instruction;
        render();
        prompt.focus();
      }
    }

    const runAt = (node) => {
      const id = node?.closest?.('.marble-run')?.dataset.run;
      return runs.find((run) => run.id === id) ?? null;
    };

    // The tray is chrome, not content: pointing at it must neither clear the box
    // nor start a marquee.
    tray.addEventListener('mousedown', (event) => event.stopPropagation());

    tray.addEventListener('click', (event) => {
      const run = runAt(event.target);
      if (!run) return;
      const act = event.target.closest('[data-act]')?.dataset.act;
      if (act === 'drop') drop(run);
      else if (act === 'stop') stop(run);
      else if (act === 'retry') retry(run);
      else reopen(run);
    });

    tray.addEventListener('mouseover', (event) => {
      const run = runAt(event.target);
      if (run === hovered) return;
      hovered = run;
      marks();
    });
    tray.addEventListener('mouseleave', () => {
      hovered = null;
      marks();
    });

    working = () =>
      runs.some((run) => run.status === 'thinking' && run.targets.some((el) => selection.has(el)))
        ? STATUS.thinking
        : null;

    // ==== part: review ====

    // ------------------------------------------------------------------- review

    // A proposal is applied to the page immediately and to the file not at all.
    // Reviewing a rendered change in place, rather than as a text diff, is the
    // point: someone who has been dragging things should not have to leave the
    // medium they were working in to say yes.
    //
    // One at a time, though. Two answers rendered over each other is not something
    // a person can be asked to judge, and the second one's inverses would have been
    // captured against a page the first had already changed. The rest wait in the
    // tray, which is what makes the single slot a queue rather than a race.

    const review = document.createElement('div');
    review.className = 'marble-review';
    review.setAttribute(TRANSIENT, '');
    review.hidden = true;
    review.innerHTML = `
      <div class="marble-review-note"></div>
      <div class="marble-review-actions">
        <button data-act="accept" class="marble-bar-primary">Keep</button>
        <button data-act="reject">Discard</button>
        <button data-act="promote" hidden>Promote to a tool</button>
        <button data-act="ops" class="marble-review-toggle" title="Show the operations">ops</button>
      </div>
      <pre class="marble-review-ops" hidden></pre>
    `;
    document.body.append(review);

    const reviewNote = review.querySelector('.marble-review-note');
    const reviewOps = review.querySelector('.marble-review-ops');
    const promoteButton = review.querySelector('[data-act="promote"]');

    // The run whose ops are on the page, or null.
    let showing = null;

    function rootIdOf(html) {
      const template = document.createElement('template');
      template.innerHTML = html;
      return template.content.firstElementChild?.getAttribute('data-marble-id') ?? null;
    }

    const touchedBy = (op) =>
      marble.byId(op.type === 'insert' ? rootIdOf(op.html) : op.id ?? op.parentId);

    function placeReview() {
      if (!showing) return;
      // A touched <style> has no box; anchoring to it would put the panel in the
      // corner, away from the change a person is being asked to judge.
      const rects = showing.touched
        .filter((el) => el.isConnected)
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      if (!rects.length) return;
      const top = Math.min(...rects.map((r) => r.top));
      const left = Math.min(...rects.map((r) => r.left));
      review.style.top = `${Math.max(12, top - review.offsetHeight - 10)}px`;
      review.style.left = `${Math.max(12, left)}px`;
    }
    addEventListener('scroll', placeReview, { passive: true, capture: true });
    addEventListener('resize', placeReview, { passive: true });

    // A `dtrt` run had no instruction to begin with — the model's own account of
    // what it did becomes the prose, which is what makes it promotable.
    const prose = (run) => run.instruction || run.note;

    function revert(inverses) {
      for (const op of [...inverses].reverse()) {
        if (!op) continue;
        try {
          marble.apply(op);
        } catch (err) {
          console.error('[marble] could not undo a proposal:', err, op);
        }
      }
    }

    // Each op has to be inverted against the state it is about to change, not the
    // state we started in, so capture and apply one at a time — and a batch that
    // fails halfway is taken back rather than left standing.
    function applyAll(ops) {
      const inverses = [];
      try {
        for (const op of ops) {
          inverses.push(marble.invert(op));
          marble.apply(op);
        }
      } catch (err) {
        revert(inverses);
        return { error: err };
      }
      return { inverses };
    }

    function show(run) {
      if (run.status !== 'ready') return;
      if (showing) park(showing);

      const { inverses, error } = applyAll(run.ops);
      if (error) {
        // The ops were checked against the file as it stood when the question was
        // asked. Anything since — an answer that was kept, an edit in an editor —
        // can have taken the ground out from under them. That is a run that
        // failed, not a page that broke.
        fail(run, `the page moved on — ${error.message}`);
        return;
      }

      // Rewriting a factory is only half the change: whatever it already made was
      // built by the code that just went away. Expanding here rather than in a
      // second proposal means the new factory is applied — and so registered,
      // because the carrier revives an inserted script — before it is replayed,
      // and one Keep covers the whole family. It is worked out at each showing
      // rather than when the answer arrived, because the family it has to cover is
      // the one the page has now, which a parked answer may have missed.
      if (run.expand) {
        try {
          const remakes = run.expand();
          const spread = applyAll(remakes);
          if (spread.error) throw spread.error;
          // What the model said is kept apart, because parking undoes the whole
          // proposal and showing it again has to start from the answer.
          run.answer = run.ops;
          run.ops = [...run.ops, ...remakes];
          inverses.push(...spread.inverses);
        } catch (err) {
          // The rewrite still stands on its own; it is the offspring that could
          // not be brought along, and saying so beats refusing the lot.
          console.error('[marble] could not remake what the factory made:', err);
        }
      }

      const ops = run.ops;
      run.inverses = inverses;
      run.touched = ops.map(touchedBy).filter(Boolean);
      for (const el of run.touched) el.setAttribute(PROPOSED, '');
      run.status = 'showing';
      showing = run;
      clear();

      reviewNote.textContent =
        run.note || `${ops.length} change${ops.length === 1 ? '' : 's'} proposed`;
      reviewOps.textContent = ops.map((op) => JSON.stringify(op)).join('\n');
      reviewOps.hidden = true;
      // Promoting a promotion is just running it again, so offer it once. A factory
      // is already the durable form, and one that made a factory is the recursion
      // this deliberately does not invite.
      promoteButton.hidden = run.kind === 'promote' || run.kind === 'factory' || !prose(run);
      review.hidden = false;
      renderRuns();
      placeReview();
      run.touched[0]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    // Off the page, but not gone: the answer goes back to the tray with everything
    // it arrived with, so making room for one proposal never costs another.
    function park(run) {
      revert(run.inverses ?? []);
      close();
      run.status = 'ready';
      run.inverses = null;
      run.ops = run.answer ?? run.ops;
      run.answer = null;
      run.touched = [];
      renderRuns();
    }

    function close() {
      for (const el of document.querySelectorAll(`[${PROPOSED}]`)) el.removeAttribute(PROPOSED);
      review.hidden = true;
      showing = null;
    }

    function accept() {
      const run = showing;
      if (!run) return;
      const ops = run.ops;
      close();
      forget(run);

      // Provenance is written into the document rather than kept beside it, so a
      // node that a model touched says so wherever the file ends up. Its inverses
      // are captured before anything is applied, so that Keep is one undo step
      // together with the proposal it accepts.
      const provenance = [];
      const provenanceUndo = [];
      for (const el of run.touched) {
        const nodeId = run.intentId && el.isConnected && marble.id(el);
        if (!nodeId) continue;
        const op = { type: 'setAttr', id: nodeId, name: 'data-marble-intent', value: run.intentId };
        provenanceUndo.push(marble.invert(op));
        provenance.push(op);
      }

      // The run's own inverses were captured when it was put on the page, which
      // may have been long before this — that is what a parked answer is.
      const redo = [...ops, ...provenance];
      const undo = [
        ...provenanceUndo.filter(Boolean).reverse(),
        ...[...(run.inverses ?? [])].reverse().filter(Boolean),
      ];
      if (redo.length && undo.length) marble.record({ redo, undo });

      // The page already shows the result; this is the same op batch a hand would
      // have produced, taking the same route to the file.
      for (const op of ops) marble.op(op);
      for (const op of provenance) {
        // Applied as well as sent, so the page and the file agree without a
        // round trip — the same discipline every other op follows.
        marble.apply(op);
        marble.op(op);
      }
      marble.flush();
    }

    // "Keep this, and make me a control for it." The instruction that just ran is
    // handed back with a different question attached.
    function promote() {
      const run = showing;
      if (!run) return;
      const instruction = prose(run);
      const targets = run.targets ?? [];
      accept();
      const alive = targets.filter((el) => el.isConnected);
      if (alive.length) start({ kind: 'promote', instruction, targets: alive });
    }

    // Reports whether there was anything to discard, because Mod+Z asks: a
    // proposal on the page is not history yet, so the key takes it off rather
    // than popping the carrier's stack.
    function discard() {
      const run = showing;
      if (!run) return false;
      revert(run.inverses ?? []);
      close();
      forget(run);
      // Rejection costs the file nothing, but the names minted to ask the question
      // are still owed to it.
      marble.flush();
      return true;
    }

    review.addEventListener('mousedown', (event) => event.stopPropagation());
    review.addEventListener('click', (event) => {
      const act = event.target.closest('[data-act]')?.dataset.act;
      if (act === 'accept') accept();
      else if (act === 'reject') discard();
      else if (act === 'promote') promote();
      else if (act === 'ops') {
        reviewOps.hidden = !reviewOps.hidden;
        placeReview();
      }
    });

    addEventListener('keydown', (event) => {
      if (!showing) return;
      // Not while somebody is typing. Escape and Mod+Enter are both ordinary
      // keys inside a text box — Mod+Enter is *send* in any document with a
      // composer in it — and answering them here meant a keystroke aimed at
      // the text silently filing, or silently reverting, a proposal.
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) accept();
      else if (event.key === 'Escape') discard();
    });

    // ==== part: factory ====

    // ------------------------------------------------------------------ factory

    // The rung above promotion. Promoting an instruction buys one tool with one
    // model call; making a factory buys a tool that makes tools, and every tool
    // after the first is free and exact. What separates the two is determinism:
    // a control that asks a model each time it is pressed is the instruction it
    // was supposed to replace, wearing a button.

    // Where generated machinery lands. Two ids, because an insert op needs an
    // addressable parent and <body> has none: one visible home for controls, one
    // out-of-the-way home for the templates and handlers behind them. Point these
    // at whatever ids the document carrying this actually offers.
    const WORKSHOP = { shelf: 'sbxshelf', bench: 'sbxbench' };

    // This document's tools, kept by this document — a registry of what one file
    // has been taught is not the carrier's business. A cascade has to call a
    // factory rather than click it, which is the whole reason it is registered
    // under a name instead of only wired to an element.
    const tools = () => window.sandbox;

    const FACTORY = 'data-marble-factory';
    const MADE_BY = 'data-marble-made-by';
    const MADE_FROM = 'data-marble-from';
    // A factory control points at the <script> that registers it, because a
    // rewrite has to replace that script and a model can only name what it has
    // been shown.
    const SOURCE = 'data-marble-source';

    // Two is the cap. A factory whose output is a factory is the obvious next
    // step and also the way this stops being reviewable, so the chain recorded in
    // the file is what decides — not a counter someone has to remember to keep.
    const GENERATIONS = 2;

    const factoryName = (el) => el?.getAttribute?.(FACTORY) ?? null;

    function generationOf(el) {
      let depth = 0;
      let at = el?.closest?.(`[${MADE_BY}]`);
      while (at && depth < GENERATIONS + 4) {
        depth += 1;
        at = marble.byId(at.getAttribute(MADE_FROM))?.closest?.(`[${MADE_BY}]`);
      }
      return depth;
    }

    // "Do this to things like this, from now on." The typed sentence describes
    // the maker rather than the change, which is the only difference at the
    // gesture level between this and pressing Enter.
    function makeFactory() {
      const text = prompt.value.trim();
      if (!text) {
        refuse('say what the tool should make');
        prompt.focus();
        return;
      }
      if (!selection.size) return;

      const depth = Math.max(0, ...[...selection].map(generationOf));
      if (depth >= GENERATIONS) {
        refuse(`${GENERATIONS} generations is the limit`);
        return;
      }
      // Past the first generation the lineage stops being something anyone can
      // hold in their head, so the step is taken on purpose or not at all.
      if (depth >= 1 && !confirm('This example was itself generated. Make a tool out of a generated tool?')) {
        return;
      }

      prompt.value = '';
      prompt.placeholder = 'tell it what to do…';
      start({ kind: 'factory', instruction: text, where: WORKSHOP });
    }

    // Replaying a rewritten factory over everything the old one made. Returns ops
    // rather than applying them, so the remakes are reviewed beside the rewrite
    // that caused them instead of arriving as a separate surprise.
    function cascade(factoryEl) {
      const name = factoryName(factoryEl);
      const registry = tools();
      if (!name || !registry?.hasTool(name)) return [];

      const ops = [];
      for (const made of document.querySelectorAll(`[${MADE_BY}="${name}"]`)) {
        const from = marble.byId(made.getAttribute(MADE_FROM));
        const id = marble.id(made);
        // An offspring whose example is gone has nothing to be remade from, and
        // guessing would be worse than leaving it exactly as it is.
        if (!from || !id) continue;
        const remade = registry.runTool(name, from);
        if (!remade.length) continue;
        ops.push({ type: 'remove', id }, ...remade);
      }
      return ops;
    }

    // A factory's own button. The tool it names does the work; nothing here waits
    // on a network, which is the property the whole rung rests on.
    addEventListener('click', (event) => {
      const control = event.target.closest?.(`[${FACTORY}]`);
      if (!control || overlay.contains(control) || review.contains(control)) return;
      // Shift-click is how you point at a thing rather than use it, and a factory
      // has to be pointable to have its prose edited.
      if (event.shiftKey) return;

      const name = factoryName(control);
      const registry = tools();
      if (!registry?.hasTool(name)) {
        console.warn(`[marble] no factory registered as "${name}"`);
        return;
      }

      const from = marble.byId(control.getAttribute(MADE_FROM)) ?? control;
      const ops = registry.runTool(name, from);
      if (!ops.length) return;

      // Made things go straight to the file. There was no decision to review:
      // the factory was reviewed once, when it was written.
      for (const op of ops) {
        marble.apply(op);
        marble.op(op);
      }
      marble.flush();
    });

    // ==== part: call ====

    // ----------------------------------------------------------------- the call

    // Asking is two steps, and only the first belongs to the gesture: a run is
    // opened, and from there it is the run that is waited on. Nothing past this
    // point may assume the selection is still what it was, because by the time an
    // answer arrives it usually isn't.
    function start({ kind, instruction, gesture, targets, where, expand, onProgress }) {
      const elements = (targets ?? [...selection]).filter((el) => el?.isConnected);
      if (!elements.length) return null;
      return ask(
        open({ kind, instruction, gesture, targets: elements, where, expand, onProgress }),
      );
    }

    // The answer arrives as a stream of events ending in the body a plain POST
    // would have returned. Only the ending is load-bearing; everything before it
    // is the model thinking out loud, which is worth showing because an answer can
    // take minutes and "Working on it…" is the same sentence at two seconds and at
    // two hundred.
    async function readEvents(res, on) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          let name = 'message';
          const data = [];
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) name = line.slice(6).trim();
            else if (line.startsWith('data:')) data.push(line.slice(5).trim());
          }
          if (!data.length) continue;
          try {
            on(name, JSON.parse(data.join('')));
          } catch {
            // A frame we do not understand is not a reason to lose the ones we do.
          }
        }
      }
    }

    async function ask(run) {
      try {
        // A model can only name what has a name. Selection is by pointing, so the
        // ids may not exist yet — mint them, and write them to the file first.
        await marble.ensureIds(run.targets);
        // Stopped while we were naming. The names stay; the question doesn't.
        if (run.status !== 'thinking') return null;

        const res = await fetch(`/intent?app=${encodeURIComponent(marble.app)}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            // Asked for, not assumed. A host that answers with one JSON object
            // instead is handled below, because the document has no business
            // requiring this of whatever is carrying it.
            Accept: 'text/event-stream',
          },
          signal: run.controller.signal,
          body: JSON.stringify({
            kind: run.kind,
            instruction: run.instruction,
            gesture: run.gesture,
            // Where generated machinery is allowed to land. The model is told the
            // names; it does not get to choose them.
            where: run.where,
            targets: run.targets.map((el) => marble.id(el)).filter(Boolean),
          }),
        });

        if (!res.ok) {
          const failed = await res.json().catch(() => ({}));
          throw new Error(failed.error ?? res.statusText);
        }

        let body = null;
        if ((res.headers.get('Content-Type') ?? '').includes('text/event-stream')) {
          let refusal = null;
          await readEvents(res, (name, data) => {
            switch (name) {
              case 'status':
                // The CLI says 'requesting' again partway through a stream, and a
                // question that has been thinking for twenty seconds has not gone
                // back to being sent. A phase never moves backwards within an answer.
                if (data.phase === 'requesting' && run.phase && run.phase !== 'requesting') break;
                run.phase = data.phase;
                // Being asked again is a fresh answer, so what it said the first
                // time stops being what it is saying.
                if (data.phase === 'correcting') run.thinking = '';
                paint(run);
                break;
              case 'delta':
                // Only the thinking channel. The text channel is the answer being
                // typed, and with a provider whose answer is JSON that means showing
                // somebody a half-built object — the phase and the clock say more.
                if (data.channel !== 'thinking') break;
                // A long think does not need keeping, only its end.
                run.thinking = `${run.thinking}${data.text}`.slice(-2000);
                paint(run);
                break;
              case 'usage':
                run.tokens = data.output ?? run.tokens;
                paint(run);
                break;
              case 'done':
                body = data;
                break;
              case 'error':
                refusal = data.error;
                break;
            }
          });
          if (refusal) throw new Error(refusal);
          if (!body) throw new Error('the answer stopped before it arrived');
        } else {
          body = await res.json();
        }

        run.intentId = body.id ?? null;
        run.note = body.note ?? '';
        run.ops = body.ops ?? [];
        run.ended = Date.now();
        run.status = 'ready';
        renderRuns();

        // An answer to the only question in the air arrives where the person
        // already is. One that arrives while another is being judged waits to be
        // asked for.
        if (!showing) show(run);
        return body;
      } catch (err) {
        // A stopped run has already been forgotten, so there is nobody to tell.
        if (err.name === 'AbortError') return null;
        fail(run, err.message);
        console.error('[marble] intent failed:', err);
        return null;
      }
    }

    onScale = (scale) => start({ kind: 'scale', gesture: scale });

    const api = {
      selection,
      selected: () => [...selection],
      set: setSelection,
      clear,
      render,
      run: start,
      accept,
      discard,
      promote,
      factory: makeFactory,
      cascade,
      generationOf,
      prose: openProse,
      // Work in progress: every question asked and not yet resolved, in the order
      // they were asked.
      runs: () => [...runs],
      show,
      stop,
      staged: () => showing,
      bar,
      prompt,
    };

    // ==== part: tail ====

    // The carrier keeps no list of what belongs to the page rather than to the
    // file, so an app that invents page-only attributes has to say so.
    marble.pageOnly(SELECTED, PROPOSED, PENDING);

    // Exposed so the document's own code can drive a selection — a widget that
    // wants to act on what is selected has no other way in.
    marble.intent = api;
    // Affordances bind Mod+Z; a proposal on the page is not history yet, so the
    // key discards it instead of popping the carrier stack. An answer still
    // waiting in the tray is not on the page and so is not what Mod+Z is about.
    marble.discardStaged = discard;
  };

  // The carrier is injected after the document has been parsed, so this waits
  // rather than the other way round.
  if (window.marble) begin(window.marble);
  else addEventListener('marble:ready', (event) => begin(event.detail), { once: true });
})();
