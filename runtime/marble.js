// The carrier. It can address nodes in the file, change them, and reconcile
// when the file changes underneath — and that is all it does. It draws nothing,
// wires nothing, and has no opinion about what any gesture means; those belong
// to the app, which inlines them. Two hosts providing this surface must render
// the same document identically.
//
// The document never references this file — the host injects it.

(() => {
  const script =
    document.currentScript ?? document.querySelector('script[data-marble-app]');
  // `name~id` is somebody's own version of the document (see "together" below).
  const SERVED = script?.dataset.marbleApp ?? 'paper';
  const APP = SERVED.split('~')[0];
  // Which copy the page shows, and which one it is on its way to.
  let shown = SERVED;
  let aim = SERVED;
  // Which tab this is. The host needs it to tell one writer from the other readers
  // of the same document: the tab that filed an op has already moved its own DOM
  // and must not be reconciled against its own gesture, while every other tab is
  // looking at a file that moved underneath it and has to be told.
  const CLIENT = Math.random().toString(36).slice(2, 10);
  const SCROLL_KEY = `marble:scroll:${APP}`;

  const TRANSIENT = 'data-marble-transient';
  const ID = 'data-marble-id';

  const isTransient = (el) => el.hasAttribute(TRANSIENT);
  const persistentChildren = (el) => [...el.children].filter((c) => !isTransient(c));

  // ---------------------------------------------------------------- addressing

  // Element index path from <html>, skipping transient nodes. The server walks
  // the parse tree with the same filter. Only used once, at id assignment, when
  // the page and the file are known to agree; everything after is id-addressed.
  function pathOf(el) {
    const path = [];
    for (let node = el; node !== document.documentElement; ) {
      const parent = node.parentElement;
      if (!parent) return null;
      const index = persistentChildren(parent).indexOf(node);
      if (index < 0) return null;
      path.unshift(index);
      node = parent;
    }
    return path;
  }

  const used = new Set(
    [...document.querySelectorAll(`[${ID}]`)].map((el) => el.getAttribute(ID)),
  );

  function newId() {
    let id;
    do id = Math.random().toString(36).slice(2, 10);
    while (used.has(id));
    used.add(id);
    return id;
  }

  const idOf = (el) => el?.getAttribute(ID) ?? null;

  function nextPersistentSibling(el) {
    let sibling = el.nextElementSibling;
    while (sibling && isTransient(sibling)) sibling = sibling.nextElementSibling;
    return sibling;
  }

  // Give these exact nodes an identity in the file. Which nodes deserve one is
  // the app's question — it depends on what the app lets you touch — so the
  // carrier is handed a list rather than a selector.
  function address(elements) {
    for (const el of elements) {
      if (!el || isTransient(el) || idOf(el)) continue;
      const path = pathOf(el);
      if (!path) continue;
      const id = newId();
      el.setAttribute(ID, id);
      push({ type: 'assignId', path, id });
    }
  }

  // Transient chrome can sit inside an editable element, so the text reported
  // is the text the file actually holds.
  function textOf(el) {
    let text = '';
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) text += node.nodeValue;
      else if (node.nodeType === Node.ELEMENT_NODE && !isTransient(node)) {
        text += node.textContent;
      }
    }
    return text;
  }

  // ------------------------------------------------------------------ op queue

  // Ops wait here until a pause in the work, then go out together as a batch.
  const queue = [];
  let timer = null;
  let queuedSince = 0;
  // The page is on its way out: set by pagehide, and taken back if it returns.
  let gone = false;

  // What the host says about itself, with the number of the document it served.
  const versionMeta = document.querySelector('meta[name="marble-version"]');

  // Timings. `window.marbleSyncTuning` exists so the tests can make a timeout
  // take a second instead of fifteen; nothing else should set it.
  const TUNE = window.marbleSyncTuning ?? {};
  const DEBOUNCE = TUNE.debounce ?? 400;
  // Typing that never pauses would otherwise never be sent at all.
  const MAX_WAIT = TUNE.maxWait ?? 2000;
  const TIMEOUT = TUNE.timeout ?? 15000;
  const BACKOFF = TUNE.backoff ?? 500;
  const BACKOFF_CAP = 30000;
  // After this many network failures in a row the page is offline, whatever
  // navigator.onLine says: a captive portal and a host that went away both
  // leave it saying true.
  const OFFLINE_AFTER = 3;
  // An edit older than this is not sent on its own when the page opens again.
  // The page it was made on is long gone, and the person should get to say.
  const HOLD_AFTER = TUNE.holdAfter ?? 7 * 24 * 60 * 60 * 1000;

  // A host that can keep up says how often it takes edits (ms). Then what is typed
  // goes out that long after the first key still waiting, and not after a pause,
  // so somebody else sees the words as they are written. A slow connection sets
  // its own pace: there is no use in sending faster than the answers come back.
  const LIVE = TUNE.live !== undefined ? TUNE.live : /^\d+$/.test(versionMeta?.dataset.marbleLive ?? '') ? Number(versionMeta.dataset.marbleLive) : null;
  let answersIn = 0; // ms, smoothed
  let lastPushed = 0;
  const pace = () => Math.min(400, Math.max(LIVE, 2 * answersIn - LIVE));

  // `look` (marble.op(op, { look: true })) is filed like any op, so a page opens
  // where its owner left it, and travels as `"look": true` on the op: a host that
  // lets someone else open the page keeps their looking in their tab, and a look
  // never conflicts with anyone's content.
  //
  // `sum` says a number was added to rather than set, so that two people adding to
  // it at once both count.
  //
  // `note` is what the change is, in words, for the document's list of changes.
  // `change` names several gestures as one change, and `back` says which earlier
  // versions this one takes back (marble.takeBack fills it in).
  function push(op, { immediate = false, look = false, sum = false, note = null, change = null, back = null } = {}) {
    if (look && op && !op.look) op = { ...op, look: true };
    if (sum && op && !op.sum) op = { ...op, sum: true };
    if ((op?.type === 'setText' || op?.type === 'setInner') && !op.run && runOf(op.id)) op = { ...op, run: [...runOf(op.id)] };
    if (op && !op.look && asides.has(op.id) && (op.type === 'setText' || op.type === 'setInner')) op = { ...op, side: true };
    touchedLately(op);
    const said = {
      ...(note ? { note: String(note).slice(0, 200) } : {}),
      ...(change ? { change } : {}),
      ...(back?.length ? { back: back.join(',') } : {}),
      ...(byHand() ? {} : { by: 'page' }),
    };
    if (Object.keys(said).length) saidOf.set(op, said);
    // Typing produces one op per keystroke; only the last one matters.
    const last = queue[queue.length - 1];
    if (op.type === 'setText' && last?.type === 'setText' && last.id === op.id && goesOn(last, op)) {
      queue[queue.length - 1] = op;
    } else {
      queue.push(op);
    }
    saveDraft();

    clearTimeout(timer);
    // On the way out there is no later: what is filed now goes with the page.
    if (gone) {
      timer = null;
      queueMicrotask(stash);
      return;
    }
    if (immediate) {
      timer = null;
      flush();
      return;
    }
    const now = Date.now();
    if (!queuedSince) queuedSince = now;
    lastPushed = now;
    timer = setTimeout(flush, Math.max(0, LIVE === null ? Math.min(DEBOUNCE, queuedSince + MAX_WAIT - now) : queuedSince + pace() - now));
  }

  // Whose hand it was. The page's own script files edits too (a timer, something
  // fetched, a tidy-up as it opens), and they used to be signed as the person's.
  // An edit is the person's when they were pressing, typing or dropping just
  // before it, the pause that typing waits out included; otherwise the page's.
  // What a script does in answer to a press is the person's: they asked for it.
  const HAND = TUNE.hand ?? 2500;
  let handAt = -Infinity;
  const byHand = () => performance.now() - handAt < HAND;
  for (const type of ['pointerdown', 'pointerup', 'pointermove', 'click', 'keydown', 'keyup', 'beforeinput', 'input', 'change', 'compositionend', 'dragstart', 'drop', 'cut', 'copy', 'paste']) {
    addEventListener(type, (e) => {
      // Moving over a page is not touching it; dragging is.
      if (e.isTrusted && (type !== 'pointermove' || e.buttons)) handAt = performance.now();
    }, { capture: true, passive: true });
  }
  // What an op was filed with, kept beside it: it goes in the batch's address.
  const saidOf = new WeakMap();
  const saidKey = (said) => (said ? JSON.stringify(said) : '');

  // --------------------------------------------------------------- undo / redo

  // Session-local only: a bounded ring of inverses, deliberately kept out of
  // the file so history doesn't bloat the app. Entries are pushed explicitly
  // via record() — marble.op alone does not, because assignId and other
  // bookkeeping must not become undo steps.
  const HISTORY_LIMIT = 100;
  const undoStack = [];
  const redoStack = [];

  function reportHistory() {
    document.dispatchEvent(
      new CustomEvent('marble:history', {
        detail: { canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 },
      }),
    );
  }

  function asOps(value) {
    return (Array.isArray(value) ? value : [value]).filter(
      (op) => op && op.type && op.type !== 'assignId',
    );
  }

  // coalesce: typing emits one op per keystroke; fold consecutive setText on
  // the same id into one undo step, keeping the original prior text.
  //
  // Folding keeps the tip's inverse and replaces only its redo, so it is a
  // truthful move between two steps that started from the same text and a lie
  // between any others. Asking only "same id?" made it a lie every time
  // somebody came back to a field they had edited before: the second visit
  // folded into the first, and the surviving inverse was the text from before
  // either of them, so one Mod+Z took back both visits at once. The inverses
  // have to match too — within one sitting every keystroke reports the same
  // `undo`, and a new sitting reports a different one.
  function record({ redo, undo }, { coalesce = false, turned = false } = {}) {
    const redoOps = asOps(redo).map((op) => ({ ...op }));
    const undoOps = asOps(undo).map((op) => ({ ...op }));
    if (!redoOps.length || !undoOps.length) return;
    // Whoever wires a field says what it held when the person came to it.
    if (!turned) for (const op of undoOps) if (op.type === 'setText') op.text = turn(op.text, (beside.get(op.id) ?? []).map(([was, now]) => [was, now])) ?? op.text;

    const tip = undoStack[undoStack.length - 1];
    const words = (op) => (op.type === 'setText' ? op.text : op.type === 'setInner' ? op.html : null);
    if (
      coalesce &&
      tip &&
      redoOps.length === 1 &&
      undoOps.length === 1 &&
      words(redoOps[0]) !== null &&
      tip.redo.length === 1 &&
      words(tip.redo[0]) !== null &&
      tip.redo[0].id === redoOps[0].id &&
      tip.undo.length === 1 &&
      tip.undo[0].type === undoOps[0].type &&
      tip.undo[0].id === undoOps[0].id &&
      words(tip.undo[0]) === words(undoOps[0])
    ) {
      tip.redo[0] = redoOps[0];
      // Typed back to what it was: there is nothing left to undo.
      if (words(tip.redo[0]) === words(tip.undo[0])) undoStack.pop();
      reportHistory();
      return;
    }

    undoStack.push({ redo: redoOps, undo: undoOps });
    if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
    redoStack.length = 0;
    reportHistory();
  }

  function clearHistory() {
    if (!undoStack.length && !redoStack.length) return;
    undoStack.length = 0;
    redoStack.length = 0;
    reportHistory();
  }

  // A step is all of its ops or none of them, and the page is where that is
  // decided. An op that will not apply was captured against a page that has since
  // moved; filing it anyway used to write the file and leave the screen behind —
  // the same divergence as a refused batch, arriving through the one path whose job
  // is to repair things. So every op is applied first, with its inverse in hand, and
  // the file hears about the step only once the whole of it is on screen.
  async function play(ops) {
    const back = [];
    for (const op of ops) {
      try {
        const inverse = invert(op);
        applyOpToDom(op);
        back.push(inverse);
      } catch (err) {
        for (const inverse of back.reverse()) {
          try {
            if (inverse) applyOpToDom(inverse);
          } catch {
            // Nothing further to try in the page, and nothing was written, so the
            // file is still right. marble.patch() is the way back from here.
          }
        }
        throw new Error(`could not replay this step: ${err.message}`);
      }
    }
    // Queue without immediate flush — one awaitable flush at the end so callers
    // never observe a half-written step.
    for (const op of ops) push(op);
    await flush();
  }

  // A step that could not be replayed stays where it was rather than vanishing
  // between the two rings.
  async function step(from, to, ops) {
    if (!from.length) return false;
    await flush();
    const entry = from[from.length - 1];
    try {
      await play(ops(entry));
    } catch (err) {
      console.error('[marble]', err.message);
      return false;
    }
    from.pop();
    to.push(entry);
    reportHistory();
    return true;
  }

  const undo = () => step(undoStack, redoStack, (entry) => entry.undo);
  const redo = () => step(redoStack, undoStack, (entry) => entry.redo);

  // ------------------------------------------------------------------- saving

  // An edit is never silently lost, a retry never applies twice, nothing waits
  // forever, and what the page is told about saving is true. The queue above is
  // cut into batches; each batch gets an id when it is formed and keeps it for
  // every attempt, so a host that has already applied it can say so instead of
  // applying it again. The host's answer decides what happens next:
  //
  //   2xx                         saved (a replayed batch included)
  //   400 403 404 409 413 422 …   refused: dropped, and the page is put back
  //   401                         signed out: kept, retried, and shown
  //   408 429 5xx, no answer      not saved yet: kept at the head and retried
  //                               with the same id, backing off to 30 s

  // The outbox. Batches on their way to the host are written to IndexedDB before
  // they are sent and deleted once the host has answered for them, so a closed
  // tab, a crash or a dropped connection costs nothing. This is transport, not
  // state: the document is still the only state, and nothing here is ever read
  // as what the document says. Where IndexedDB is missing or refused (file://, a
  // sandboxed frame, some private windows) the outbox lives in memory only.
  const outboxStore = (() => {
    let opened = null;
    const open = () =>
      (opened ??= new Promise((resolve) => {
        try {
          const request = indexedDB.open('marble-outbox', 1);
          request.onupgradeneeded = () => {
            const store = request.result.createObjectStore('batches', { keyPath: ['doc', 'id'] });
            store.createIndex('doc', 'doc');
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => resolve(null);
          request.onblocked = () => resolve(null);
        } catch {
          resolve(null);
        }
      }));
    const run = async (mode, fn) => {
      const db = await open();
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction('batches', mode);
          const request = fn(tx.objectStore('batches'));
          tx.oncomplete = () => resolve(request?.result ?? true);
          tx.onerror = tx.onabort = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    };
    const record = (b) => ({ doc: b.doc, id: b.id, client: b.client, ops: b.ops, created: b.created, base: b.base ?? null, ...(b.at && b.at !== b.doc ? { at: b.at } : {}), ...(b.unseen ? { unseen: b.unseen } : {}), ...(b.said ? { said: b.said } : {}) });
    return {
      record,
      put: (b) => run('readwrite', (store) => store.put(record(b))),
      remove: (b) => run('readwrite', (store) => store.delete([b.doc, b.id])),
      // One transaction, so a tab that dies halfway leaves the ops in one record
      // or the other and never in both.
      swap: (put, gone) =>
        run('readwrite', (store) => {
          store.delete([gone.doc, gone.id]);
          return store.put(record(put));
        }),
      all: (doc) => run('readonly', (store) => store.index('doc').getAll(doc)),
    };
  })();

  // What a page had waiting as it went (stash), a note for each page.
  const LEFT = `marble-left\n${APP}\n`;

  // Batches formed and not yet answered for, oldest first. outbox[0] is the only
  // one ever on the wire.
  const outbox = [];
  // Batches from an earlier visit too old to send without asking.
  const held = [];
  let sending = null;
  let attempt = 0;
  let networkFailures = 0;
  let retryTimer = null;
  let retryAt = 0;
  let lastFailure = null;
  // The host's last known version of the document, from its answer to a write.
  let sha = null;
  // A host that answers a write without a sha is one that predates batch ids,
  // and so may apply the same batch twice.
  let legacyHost = false;
  // Why the last batch was refused, if it was. `ensureIds` used to test the queue
  // for this and could not possibly have caught it: a refused batch is dropped and
  // never put back, so the queue it was checking is empty in exactly the case it
  // was written to detect.
  let refusal = null;
  let resyncing = false;
  let resyncDue = false;
  let patchDue = false;

  // Where this page is in the document's history. The host numbers every batch
  // it accepts, one after another, and tells the page the number it was served
  // at; from then on the page applies other people's batches strictly in that
  // order and says, with each batch it sends, which number it had reached when
  // it formed it (`base`), so the host can tell what the sender had not seen.
  // A page served without a number is talking to a host that does not count
  // (null here), and behaves as it always has until something tells it a number.
  const VERSIONED_AT_LOAD = /^\d+$/.test(versionMeta?.content ?? '');
  let version = VERSIONED_AT_LOAD ? Number(versionMeta.content) : null;
  // Batch ids this page formed. Their ops are already on screen, so when the
  // document's history hands one back the page skips its ops and only settles
  // what the host did differently (its `fixes`).
  const mine = new Set();

  const batchId = () => {
    let id = 'b';
    for (const n of crypto.getRandomValues(new Uint8Array(12))) id += (n % 36).toString(36);
    return id;
  };

  const opsUrl = (batch) =>
    `/ops?app=${encodeURIComponent(batch.at ?? batch.doc)}&client=${encodeURIComponent(batch.client)}` +
    `&batch=${batch.id}` + (Number.isInteger(batch.base) ? `&base=${batch.base}` : '') +
    signed() + (TOGETHER && (together.shows || (batch.at ?? '').includes('~')) ? '&both=1' : '') +
    (batch.unseen ? `&unseen=${encodeURIComponent(batch.unseen)}` : '') + (batch.typing ? '&typing=1' : '') +
    Object.entries(batch.said ?? {}).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');

  const pending = () => queue.length > 0 || outbox.length > 0 || sending !== null;

  // What a person would call an edit: the bookkeeping that names nodes is not one.
  const editsIn = (ops) => ops.filter((op) => op.type !== 'assignId').length;
  const editsWaiting = () =>
    editsIn(queue) + outbox.reduce((n, batch) => n + editsIn(batch.ops), 0);

  // Saving is the carrier's business; saying so on screen is not. The state
  // goes out as an event and the app draws it, or doesn't. `state` keeps the
  // three words every page already draws (saving, saved, error); `sync` says
  // which of these it really is:
  //
  //   saved       nothing waiting (held: edits from an earlier visit not sent)
  //   saving      a batch is on its way (pending: edits waiting)
  //   retrying    the host did not answer or failed; attempt, retryAt
  //   offline     no network, or it failed OFFLINE_AFTER times running
  //   refused     the host said no; reason. The page is put back to the file
  //   signed-out  the host wants a sign-in; the edits are kept
  //   held        edits from more than a week ago, kept and not sent
  //   unsaved     nothing waiting, but the page shows something nobody filed
  let status = { state: 'saved', sync: 'saved', message: '', pending: 0, held: 0, sha: null, v: 0 };

  function report(sync, { reason = '' } = {}) {
    const edits = (n) => `${n} edit${n === 1 ? '' : 's'}`;
    const waiting = editsWaiting();
    const kept = held.reduce((n, batch) => n + editsIn(batch.ops), 0);
    const message =
      sync === 'retrying' ? 'Not saved yet · retrying'
      : sync === 'offline' ? `Offline · ${edits(waiting)} waiting`
      : sync === 'held' ? `${edits(kept)} from an earlier visit not sent`
      : sync === 'unsaved' ? `Not saved${unsaved[0]?.words ? `: “${unsaved[0].words}”` : ''}`
      : reason;
    status = {
      state: sync === 'saved' || sync === 'saving' ? sync : 'error',
      sync,
      message,
      pending: waiting,
      held: kept,
      sha,
      v: version ?? 0,
      ...(sync === 'retrying' || sync === 'offline' || sync === 'signed-out'
        ? { attempt, retryAt, reason: lastFailure ?? '' }
        : {}),
      ...(sync === 'refused' ? { reason } : {}),
    };
    document.dispatchEvent(new CustomEvent('marble:status', { detail: { ...status } }));
  }

  const isOffline = () => navigator.onLine === false || networkFailures >= OFFLINE_AFTER;

  // The queue, written down as it grows, under the id it will be sent with. A tab
  // can be gone before pagehide's own writes commit, so they are not relied on.
  let draft = null;
  let draftQueued = false;
  function saveDraft() {
    draft ??= { doc: APP, at: shown, client: CLIENT, id: batchId(), created: Date.now() };
    if (draftQueued) return;
    draftQueued = true;
    queueMicrotask(() => {
      draftQueued = false;
      if (draft && queue.length) outboxStore.put({ ...draft, ops: queue.slice() });
    });
  }

  // Move the queue into the outbox. Ops are added to the last batch while that
  // batch has never been sent, so a long outage makes one batch rather than one
  // per pause; once a batch has gone out its ops are fixed, because the host may
  // already have them under its id.
  function cut() {
    clearTimeout(timer);
    timer = null;
    queuedSince = 0;
    if (!queue.length) return;
    const all = queue.splice(0);
    let written = draft;
    draft = null;
    // Gestures that say different things about themselves are batches of their
    // own, so each is one line in the document's list of changes.
    while (all.length) {
      const said = saidOf.get(all[0]) ?? null;
      let n = 1;
      while (n < all.length && saidKey(saidOf.get(all[n])) === saidKey(said)) n += 1;
      cutOne(all.splice(0, n), said, written ?? { doc: APP, at: shown, client: CLIENT, id: batchId(), created: Date.now() });
      written = null;
    }
    // While a retry is waiting, the count of what is waiting is the news.
    if (retryTimer) report(status.sync === 'signed-out' ? 'signed-out' : isOffline() ? 'offline' : 'retrying');
  }
  let typed = { id: null, t: 0 }; // the text the last batch set
  function cutOne(ops, said, written) {
    const tail = outbox[outbox.length - 1];
    // A batch says which version it was formed at, so ops formed after the page
    // moved on go in a batch of their own.
    const base = version, unseen = notShown();
    if (
      tail && !tail.tries && tail.client === CLIENT && (tail.at ?? tail.doc) === shown && (tail.unseen ?? null) === unseen && (tail.base ?? null) === base && saidKey(tail.said) === saidKey(said) &&
      tail.ops.length + ops.length <= 2000
    ) {
      for (const op of ops) {
        const last = tail.ops[tail.ops.length - 1];
        if (op.type === 'setText' && last?.type === 'setText' && last.id === op.id && goesOn(last, op)) {
          tail.ops[tail.ops.length - 1] = op;
        } else {
          tail.ops.push(op);
        }
      }
      tail.stored = outboxStore.swap(tail, written);
    } else {
      const batch = { ...written, at: shown, base, ops, ...(unseen ? { unseen } : {}), ...(said ? { said } : {}), tries: 0 };
      if (LIVE !== null && ops.length === 1 && ops[0].type === 'setText' && ops[0].id === typed.id && Date.now() - typed.t < 2000) batch.typing = true;
      if (ops.length === 1 && ops[0].type === 'setText') typed = { id: ops[0].id, t: Date.now() };
      if (batch.client === CLIENT) mine.add(batch.id);
      batch.stored = outboxStore.put(batch);
      outbox.push(batch);
    }
  }

  const reasonOf = (body, text, res) => {
    const error = body?.error;
    if (typeof error === 'string' && error) return error;
    if (error && typeof error === 'object') return String(error.reason ?? error.message ?? '');
    return text?.trim().slice(0, 200) || res.statusText || `status ${res.status}`;
  };

  // One POST, and what it came to. It always comes to something: a request held
  // behind the browser's six connections, or a host that took the bytes and went
  // quiet, is aborted and counted as no answer.
  async function send(batch) {
    batch.tries += 1;
    await batch.stored;
    let body;
    try {
      body = JSON.stringify(batch.ops);
    } catch (err) {
      // An op that cannot be written down can never be sent; holding it would
      // hold everything behind it.
      return { outcome: 'refused', reason: `an op could not be sent: ${err.message}` };
    }
    const controller = new AbortController();
    const limit = TIMEOUT + Math.floor(body.length / 100_000) * 1000;
    const clock = setTimeout(() => controller.abort(), limit);
    try {
      const res = await fetch(opsUrl(batch), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: controller.signal,
      });
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        // Not JSON, which an older host or a proxy is entitled to answer.
      }
      if (res.ok) return { outcome: 'saved', data };
      const reason = reasonOf(data, text, res);
      if (res.status === 401) return { outcome: 'signed-out', reason };
      if (res.status === 408 || res.status === 429 || res.status >= 500) {
        return { outcome: 'transient', reason };
      }
      return { outcome: 'refused', reason };
    } catch (err) {
      const reason = controller.signal.aborted ? `no answer in ${Math.round(limit / 1000)} s` : err.message;
      return { outcome: 'transient', network: true, reason };
    } finally {
      clearTimeout(clock);
    }
  }

  // Words go out as they are now, on the version this page has reached, with
  // nothing of its own before them still to be answered: then what they change
  // is known exactly, at the host as here. Where that takes too long they go as
  // they were, on the version they were formed at.
  async function upToDate(batch) {
    const texts = batch.ops.filter((op) => op.type === 'setText');
    if (!texts.length || version === null || batch.client !== CLIENT || (batch.at ?? batch.doc) !== shown) return;
    const open = () => [...inbox.values()].some((e) => e.own);
    for (let i = 0; open() && i < 10; i += 1) { await Promise.race([kick(), new Promise((r) => setTimeout(r, 25))]); if (open()) await new Promise((r) => setTimeout(r, 15)); }
    if (open() || (batch.at ?? batch.doc) !== shown) return;
    for (const op of texts) {
      if (waitingAt.has(op.id) || asides.has(op.id)) continue;
      const now = came.get(op);
      if (now) { op.text = now.text; if (now.run) op.run = now.run; came.delete(op); }
      op.on = version;
    }
  }

  function scheduleRetry() {
    clearTimeout(retryTimer);
    const base = Math.min(BACKOFF_CAP, BACKOFF * 2 ** Math.max(0, attempt - 1));
    const delay = Math.min(BACKOFF_CAP, Math.round(base * (0.8 + Math.random() * 0.4)));
    retryAt = Date.now() + delay;
    // A frame that has been taken out of its page starts no timers and gets 0 back.
    // Read as "no retry waiting", that had flush() try again at once, for ever, and
    // the whole tab stopped with it.
    retryTimer = setTimeout(retryNow, delay) || -1;
  }

  function retryNow() {
    if (!retryTimer) return;
    clearTimeout(retryTimer);
    retryTimer = null;
    retryAt = 0;
    flush();
  }

  // Sends the outbox in order until it is empty or the head has to wait.
  async function drain() {
    await fromLastVisit;
    let refused = null;
    while (outbox.length) {
      const batch = outbox[0];
      // A refusal stays the news until this drain is over.
      if (refused === null) report(attempt ? (isOffline() ? 'offline' : 'retrying') : 'saving');
      if (!batch.tries) await upToDate(batch);
      const sentAt = performance.now();
      const result = await send(batch);

      if (result.outcome === 'saved') {
        const took = performance.now() - sentAt;
        answersIn = answersIn ? answersIn * 0.7 + took * 0.3 : took;
        outbox.shift();
        outboxStore.remove(batch);
        attempt = 0;
        networkFailures = 0;
        lastFailure = null;
        refusal = null;
        const data = result.data && typeof result.data === 'object' ? result.data : null;
        if (data) {
          if (data.sha) sha = data.sha;
          else if (!data.replay) legacyHost = true;
        } else {
          legacyHost = true;
        }
        // A change to something another person took out at the same moment has
        // nowhere to go. It is not lost quietly: a page can say so.
        const out = (data?.dropped ?? []).filter((d) => d.reason === 'removed' || d.reason === 'conflict');
        if (out.length) document.dispatchEvent(new CustomEvent('marble:dropped', { detail: { ops: out.map((d) => batch.ops[d.index]).filter(Boolean), reasons: out.map((d) => d.reason) } }));
        // The host put it somewhere else than it was sent: in a version of this
        // person's own, or, when that one is over, in the document.
        if (data?.drafted || data?.moved) { mine.delete(batch.id); goTo(data.drafted?.key ?? data.moved); }
        else if ((batch.at ?? batch.doc) !== shown) { mine.delete(batch.id); resetDue = true; kick(); }
        else if (Number.isInteger(data?.v)) acknowledged(batch, data);
        else if (batch.client !== CLIENT) patchDue = true;
        continue;
      }

      if (result.outcome === 'refused') {
        // The host answered and refused. Retrying can only fail the same way, so
        // the batch is dropped rather than spun on — but dropping it is only half
        // an answer, because whatever filed these ops already moved the DOM.
        // Leaving it there means a page showing content the file does not have,
        // which is the worst of the three outcomes: it looks like it worked, the
        // next op about those nodes fails for reasons that make no sense, and
        // nobody finds out until a reload throws the work away anyway.
        //
        // So the page is put back to what the file actually says. The change is
        // visibly lost, which is the honest report, and the two halves are never
        // allowed to disagree.
        outbox.shift();
        outboxStore.remove(batch);
        attempt = 0;
        refusal = result.reason;
        resyncDue = true;
        refused = result.reason;
        console.error('[marble] rejected:', result.reason, batch.ops);
        report('refused', { reason: result.reason });
        continue;
      }

      // Not answered for. The batch stays at the head with its id, and goes again.
      attempt += 1;
      lastFailure = result.reason;
      if (result.network) networkFailures += 1;
      scheduleRetry();
      if (result.outcome === 'signed-out') {
        report('signed-out', { reason: result.reason });
      } else {
        console.warn(`[marble] not saved yet (${result.reason}); retrying`);
        report(isOffline() ? 'offline' : 'retrying');
      }
      return;
    }
    if (refused === null) report(stillUnsaved().length ? 'unsaved' : 'saved');
  }

  function startDrain() {
    const run = (async () => {
      try {
        await drain();
      } finally {
        sending = null;
      }
    })();
    sending = run;
    return run;
  }

  // Sends what is waiting and resolves when each batch has been saved, refused,
  // or has failed once and is waiting to retry: never later than that, so a
  // caller can always go on and ask `pending()`-shaped questions afterwards.
  async function flush() {
    // A page going has handed over what it had (stash), and starts nothing new.
    if (gone) return stash();
    cut();
    for (;;) {
      if (sending) {
        await sending;
        if (gone) return;
        cut();
        continue;
      }
      if (!outbox.length || retryTimer || gone) break;
      await startDrain();
    }

    // After the drain, because the resync drains the queue itself and would
    // otherwise be waiting on the flush it is running inside. Guarded so that a
    // refusal met by ops that are also refused settles instead of ping-ponging.
    if ((resyncDue || (patchDue && !pending())) && !resyncing) {
      resyncDue = false;
      patchDue = false;
      // A page that knows its version reads the document in its turn, between
      // the batches it is applying, rather than over them.
      if (version !== null || inbox.size) {
        resetDue = true;
        kick();
        return;
      }
      resyncing = true;
      try {
        await patchFromFile();
      } finally {
        resyncing = false;
      }
    }
  }

  // A lock held for as long as this page lives, so another tab of the same
  // document can tell this page's batches still have someone sending them.
  const lockName = (client) => `marble-outbox:${client}`;
  try {
    navigator.locks?.request(lockName(CLIENT), () => new Promise(() => {})).catch(() => {});
  } catch {
    // No Web Locks (an insecure origin): a batch may be sent by two tabs, under
    // one id, which a host that keys on the id applies once.
  }

  // Edits from an earlier visit go first, in the order they were made and under
  // the ids they were made with, so a host that already has one says so. Read
  // before anything this page files is sent: drain() waits on it.
  const fromLastVisit = (async () => {
    const notes = leftNotes();
    let records = (await outboxStore.all(APP)) ?? [];
    if (!records.length && !notes.length) return;
    // What a page wrote down as it went is the last word on what it had waiting:
    // the store may have been cut off a step behind it.
    const left = new Set();
    for (const { key, client, batches } of notes) {
      const old = records.filter((r) => r.client === client || batches.some((b) => b.id === r.id));
      records = [...records.filter((r) => !old.includes(r)), ...batches];
      for (const b of batches) { left.add(b.id); await outboxStore.put(b); }
      for (const r of old) if (!left.has(r.id)) await outboxStore.remove(r);
      try { localStorage.removeItem(key); } catch { /* it was readable a moment ago; sent twice is applied once */ }
    }
    if (!records.length) return;
    const live = new Set();
    try {
      for (const lock of (await navigator.locks?.query())?.held ?? []) live.add(lock.name);
    } catch {
      // Unknown, so every batch counts as orphaned.
    }
    records.sort((a, b) => a.created - b.created);
    const now = Date.now();
    const fresh = [];
    for (const record of records) {
      if (!Array.isArray(record.ops) || !record.id) continue;
      if (!left.has(record.id) && live.has(lockName(record.client))) continue;
      const batch = { ...record, tries: 0, stored: null };
      if (now - record.created > HOLD_AFTER) held.push(batch);
      else fresh.push(batch);
    }
    outbox.unshift(...fresh);
    if (held.length) report('held');
    if (fresh.length) setTimeout(flush, 0);
  })().catch(() => {});

  async function sendHeld() {
    if (!held.length) return;
    outbox.unshift(...held.splice(0));
    await flush();
  }

  async function dropHeld() {
    for (const batch of held.splice(0)) await outboxStore.remove(batch);
    report(pending() ? 'saving' : 'saved');
  }

  addEventListener('online', retryNow);
  addEventListener('offline', () => {
    if (pending()) report('offline');
  });
  addEventListener('pageshow', (event) => {
    gone = false;
    handed = new WeakSet();
    if (!event.persisted) return;
    try { localStorage.removeItem(LEFT + CLIENT); } catch { /* no storage, no note */ }
    flush();
  });

  // Leaving. A page is gone the moment its last listener returns: a request on
  // the wire is cut off, and what was being written to the store may never be.
  // So what is waiting is handed to the browser, which delivers it with nobody
  // here, and written down where writing is done when the call returns, for the
  // next visit. Both carry the batches' own ids, so a host that gets them twice,
  // or had them all along, applies them once.
  let handed = new WeakSet();
  function stash() {
    cut();
    // A page says it is going more than once; what it has is handed over once.
    if (!gone || outbox.every((batch) => handed.has(batch))) return;
    // An older host keys nothing on the id, so sending a batch again would apply it
    // twice. For it the beacon is the only delivery of what never went out. One
    // already sent stays for the next visit.
    if (legacyHost) {
      for (const batch of outbox.filter((b) => !b.tries)) {
        beacon(opsUrl(batch), batch.ops);
        outbox.splice(outbox.indexOf(batch), 1);
        outboxStore.remove(batch);
      }
      return;
    }
    try {
      localStorage.setItem(LEFT + CLIENT, JSON.stringify(outbox.map(outboxStore.record)));
    } catch {
      // Full, or refused in a sandboxed frame: the store and the beacon are left.
    }
    // One request for all of them, oldest first, those on the wire as well: two
    // requests can overtake each other, and a batch has to land after the ones it
    // was made on. A browser takes 64 KB; what does not fit waits for the next visit.
    const at = (batch) => batch.at ?? batch.doc;
    for (let from = 0; from < outbox.length;) {
      let to = from + 1;
      while (to < outbox.length && at(outbox[to]) === at(outbox[from])) to += 1;
      const all = outbox.slice(from, to);
      let n = all.length;
      while (n && !hand(all.slice(0, n))) n -= 1;
      // Its ops are fixed from here, as they are for any batch that has gone out.
      for (const batch of all.slice(0, n)) { batch.tries += 1; handed.add(batch); }
      if (n < all.length) return;
      from = to;
    }
  }
  function beacon(url, body) {
    if (typeof navigator.sendBeacon !== 'function') return false;
    try {
      return navigator.sendBeacon(url, new Blob([JSON.stringify(body)], { type: 'application/json' }));
    } catch {
      return false;
    }
  }
  const hand = (batches) => batches.length === 1
    ? beacon(opsUrl(batches[0]), batches[0].ops)
    : beacon(`/ops?app=${encodeURIComponent(batches[0].at ?? batches[0].doc)}&client=${encodeURIComponent(CLIENT)}&several=1${signed()}`,
      batches.map((batch) => ({ as: opsUrl(batch).split('?')[1], ops: batch.ops })));

  // What pages of this document wrote down as they went.
  function leftNotes() {
    const notes = [];
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(LEFT)) continue;
        const batches = JSON.parse(localStorage.getItem(key));
        if (Array.isArray(batches)) notes.push({ key, client: key.slice(LEFT.length), batches });
      }
    } catch {
      // No storage, or a note that cannot be read: the store still has its own.
    }
    return notes;
  }

  // A box says what was written in it when somebody steps out of it, and leaving
  // the page is not stepping out: no browser fires `change` or `blur` for it. So
  // the page steps out first, and whatever files the box, here or in the page's
  // own script, does what it does every other time.
  let unsaid = null;
  addEventListener('input', (e) => {
    const el = e.composedPath()[0];
    if (e.isTrusted && (el?.localName === 'input' || el?.localName === 'textarea')) unsaid = el;
  }, { capture: true, passive: true });
  addEventListener('change', (e) => { if (e.composedPath()[0] === unsaid) unsaid = null; }, { capture: true, passive: true });
  function stepOut() {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    if (el && el !== document.body && el.localName !== 'iframe') el.blur?.();
    // A window that was not in front has had its blur already, and says no change.
    if (unsaid?.isConnected) unsaid.dispatchEvent(new Event('change', { bubbles: true }));
    unsaid = null;
  }

  addEventListener('pagehide', () => {
    gone = true;
    stepOut();
  }, { capture: true });
  addEventListener('pagehide', () => {
    stash();
    try {
      sessionStorage.setItem(SCROLL_KEY, String(scrollY));
    } catch {
      // A sandboxed frame has no session storage; the scroll is not worth an edit.
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      stash();
      flush();
    } else {
      retryNow();
    }
  });

  // --------------------------------------------------- ops, applied to the DOM

  // The patcher writes ops into the source; this writes the same ops into the
  // live page. Having both halves is what lets an op be previewed before it is
  // saved, undone after it is, and received from outside without a reload.

  const byId = (id) => (id ? document.querySelector(`[${ID}="${CSS.escape(id)}"]`) : null);

  function mustEl(id) {
    const el = byId(id);
    if (!el) throw new Error(`no node with ${ID}="${id}"`);
    return el;
  }

  function elementAtPath(path) {
    let node = document.documentElement;
    for (const index of path) {
      node = persistentChildren(node)[index];
      if (!node) return null;
    }
    return node;
  }

  // Attributes that exist only in the page and must never be serialized into
  // the file or removed by a patch. An app teaches the carrier about its own
  // through marble.pageOnly, which is the answer to a document having no way to
  // say that an attribute belongs to the page rather than the source.
  // Empty, because naming them here would mean the carrier knew what a
  // selection or a proposal was.
  const PAGE_ONLY = new Set();
  // Classes are by convention: anything prefixed marble- is chrome, not content.
  const isRuntimeClass = (name) => name.startsWith('marble-');

  // outerHTML expands bare attributes to `attr=""`; in HTML the two are
  // identical, so collapse them back and keep the source readable. Matched by
  // shape rather than by name: the carrier does not know the app's vocabulary.
  const BARE = /(data-marble-[a-z][a-z-]*)=""/g;

  function cleanClone(el) {
    const clone = el.cloneNode(true);
    for (const node of [clone, ...clone.querySelectorAll('*')]) {
      if (node !== clone && node.hasAttribute(TRANSIENT)) {
        node.remove();
        continue;
      }
      // What the page worked out and put on an element of the document's (a
      // number field's least and most) is named on it, and stays on the page.
      for (const name of (node.getAttribute('data-marble-ranged') ?? '').split(' ')) if (name) node.removeAttribute(name);
      for (const name of PAGE_ONLY) node.removeAttribute(name);
      for (const name of [...node.classList]) {
        if (isRuntimeClass(name)) node.classList.remove(name);
      }
      if (node.hasAttribute('class') && !node.getAttribute('class')) {
        node.removeAttribute('class');
      }
    }
    return clone;
  }

  const outerSource = (el) => cleanClone(el).outerHTML.replace(BARE, '$1');
  const innerSource = (el) => cleanClone(el).innerHTML.replace(BARE, '$1');

  // <template> parses arbitrary fragments without the context restrictions that
  // make innerHTML drop a bare <li> or <tr>.
  // Read as it will be where it is going: inside a drawing, a shape written on
  // its own would otherwise come out as an unknown HTML element and draw nothing.
  function fragmentFrom(html, parent = null) {
    const template = document.createElement('template');
    if (parent && parent.namespaceURI === 'http://www.w3.org/2000/svg' && parent.localName !== 'foreignObject') {
      template.innerHTML = `<svg>${html}</svg>`;
      const inside = document.createDocumentFragment();
      inside.append(...template.content.firstChild.childNodes);
      return inside;
    }
    template.innerHTML = html;
    return template.content;
  }

  function applyOpToDom(op) {
    switch (op.type) {
      case 'assignId': {
        const el = elementAtPath(op.path);
        if (el && !idOf(el)) {
          el.setAttribute(ID, op.id);
          used.add(op.id);
        }
        return;
      }

      case 'setText': {
        const el = mustEl(op.id);
        if (typing?.id === op.id && moved?.text !== op.text) typing = null; // set, not typed
        // Everything but the transient chrome, which lives in the page only.
        for (const node of [...el.childNodes]) {
          if (node.nodeType === Node.ELEMENT_NODE && isTransient(node)) continue;
          node.remove();
        }
        el.append(document.createTextNode(op.text));
        return;
      }

      case 'setInner': {
        const el = mustEl(op.id);
        const chrome = [...el.children].filter(isTransient);
        el.innerHTML = op.html;
        el.prepend(...chrome);
        adopt(el);
        return;
      }

      case 'setAttr': {
        const el = mustEl(op.id);
        if (op.value === null) el.removeAttribute(op.name);
        else el.setAttribute(op.name, op.value);
        return;
      }

      case 'remove':
        mustEl(op.id).remove();
        return;

      case 'move': {
        const el = mustEl(op.id);
        mustEl(op.parentId).insertBefore(el, op.beforeId ? mustEl(op.beforeId) : null);
        return;
      }

      case 'insert': {
        const parent = mustEl(op.parentId);
        const fragment = fragmentFrom(op.html, parent);
        const added = [...fragment.children];
        parent.insertBefore(fragment, op.beforeId ? mustEl(op.beforeId) : null);
        for (const node of added) {
          for (const el of [node, ...node.querySelectorAll(`[${ID}]`)]) {
            const id = idOf(el);
            if (id) used.add(id);
          }
          adopt(node);
        }
        return;
      }

      default:
        throw new Error(`unknown op type "${op.type}"`);
    }
  }

  // The state an op is about to destroy, expressed as the op that restores it.
  // Called *before* applying, which is the only moment the prior state exists.
  function invert(op) {
    const el = op.id ? byId(op.id) : null;

    switch (op.type) {
      // Ids are additive and never re-assigned, so there is nothing to undo.
      case 'assignId':
        return null;

      case 'setText':
        return el && { type: 'setText', id: op.id, text: textOf(el) };

      case 'setInner':
        return el && { type: 'setInner', id: op.id, html: innerSource(el) };

      case 'setAttr':
        return el && {
          type: 'setAttr',
          id: op.id,
          name: op.name,
          value: el.getAttribute(op.name),
        };

      case 'remove':
        return el && {
          type: 'insert',
          html: outerSource(el),
          parentId: idOf(el.parentElement),
          beforeId: idOf(nextPersistentSibling(el)),
        };

      case 'move':
        return el && {
          type: 'move',
          id: op.id,
          parentId: idOf(el.parentElement),
          beforeId: idOf(nextPersistentSibling(el)),
        };

      // The inserted subtree carries its own ids, so the root's is the handle.
      case 'insert': {
        const id = fragmentFrom(op.html).firstElementChild?.getAttribute(ID);
        return id ? { type: 'remove', id } : null;
      }

      default:
        return null;
    }
  }

  // ------------------------------------------------------ addressability first

  // Affordances only need ids on what a hand can touch, which is not enough for
  // a model — it has to be able to name a plain <div> it was asked to restyle.
  // Widening the id set is an ordinary assignId batch.
  async function ensureIds(elements) {
    let assigned = 0;
    for (const root of elements) {
      if (!root || isTransient(root) || root.closest(`[${TRANSIENT}]`)) continue;
      for (const el of [root, ...root.querySelectorAll('*')]) {
        if (idOf(el) || isTransient(el) || el.closest(`[${TRANSIENT}]`)) continue;
        // An <svg> is addressable as a whole; its hundreds of internal nodes
        // are not worth an id apiece, and a model rewrites one wholesale.
        if (el.parentElement?.closest('svg')) continue;
        const path = pathOf(el);
        if (!path) continue;
        const id = newId();
        el.setAttribute(ID, id);
        push({ type: 'assignId', path, id });
        assigned++;
      }
    }
    // Later ops address these by id, so the file has to know them first — and a
    // caller is entitled to be told when it didn't, rather than to go on and ask a
    // question about names the file has not taken. Both ways that can happen count:
    // ops still sitting in the queue because the network is down, and a batch the
    // server refused, which is spliced out of the queue and so invisible there.
    refusal = null;
    await flush();
    if (pending()) throw new Error('the file has not taken the new names yet');
    if (refusal) throw new Error(`the file refused the new names: ${refusal}`);
    return assigned;
  }

  // ------------------------------------------------------------------ adoption

  // A subtree that has just arrived — from an insert, from a proposal, or from
  // the file changing underneath — has to be offered to whatever the app is
  // doing with such things. The carrier does not know what that is, so it keeps
  // a list and calls it.

  const wirers = [];

  function register(fn) {
    wirers.push(fn);
    // Registration is late by definition: the app's script runs before the
    // carrier is injected. Catch up on the document that is already here.
    fn(document.body);
    return () => {
      const at = wirers.indexOf(fn);
      if (at >= 0) wirers.splice(at, 1);
    };
  }

  // A <script> that arrives through innerHTML is inert: the parser flags it as
  // already-started. Replacing it with an equivalent fresh node runs it. This
  // is part of applying an insert rather than an opinion about interaction,
  // which is why it stays on this side of the line.
  const started = new WeakSet();
  for (const el of document.querySelectorAll('script')) started.add(el);

  function reviveScripts(root) {
    const scripts = [
      ...(root.matches?.('script') ? [root] : []),
      ...root.querySelectorAll('script'),
    ];
    for (const old of scripts) {
      if (started.has(old)) continue;
      const fresh = document.createElement('script');
      for (const { name, value } of old.attributes) fresh.setAttribute(name, value);
      fresh.textContent = old.textContent;
      started.add(fresh);
      old.replaceWith(fresh);
    }
  }

  function adopt(root) {
    reviveScripts(root);
    for (const fn of wirers) fn(root);
  }

  // ------------------------------------------------------- external file edits

  // Someone editing the file in a text editor is a third writer alongside the
  // hand and the model, and a full reload is a bad answer for them: it drops
  // the caret, the scroll, and any transient state the page was holding. Node
  // identity makes a real reconciliation possible instead — and where it isn't,
  // reloading is still there as the honest fallback.

  const BAIL = Symbol('bail');
  const bail = () => {
    throw BAIL;
  };

  // Whitespace, comments, and the page's own chrome are not part of the
  // comparison: the first two carry no meaning here, the third has no
  // counterpart in the file.
  const ignorable = (node) =>
    node.nodeType === Node.COMMENT_NODE ||
    (node.nodeType === Node.TEXT_NODE && !node.nodeValue.trim()) ||
    (node.nodeType === Node.ELEMENT_NODE && node.hasAttribute(TRANSIENT));

  const keyOf = (node) =>
    node.nodeType === Node.ELEMENT_NODE ? node.getAttribute(ID) : null;

  // Whether words can be typed in is often put on by the page's own script and
  // never filed. The file not saying it is no reason to take it off: that would
  // drop the caret of whoever is typing there.
  function syncAttrs(live, next) {
    for (const { name, value } of next.attributes) {
      if (name === 'class') continue;
      if (live.getAttribute(name) !== value) live.setAttribute(name, value);
    }
    for (const { name } of [...live.attributes]) {
      if (name === 'class' || name === 'contenteditable' || PAGE_ONLY.has(name)) continue;
      if (!next.hasAttribute(name)) live.removeAttribute(name);
    }
    const ours = [...live.classList].filter(isRuntimeClass);
    const merged = [...next.classList, ...ours];
    // className is read-only on SVG elements, so go through the attribute.
    if (merged.join(' ') !== [...live.classList].join(' ')) {
      if (merged.length) live.setAttribute('class', merged.join(' '));
      else live.removeAttribute('class');
    }
  }

  function reconcile(live, next) {
    if (live.tagName !== next.tagName) bail();
    syncAttrs(live, next);

    if (live.tagName === 'STYLE') {
      if (live.textContent !== next.textContent) live.textContent = next.textContent;
      return;
    }
    // A changed script has already run in its old form. Re-running it would
    // double every listener it installed, so this is a reload.
    if (live.tagName === 'SCRIPT') {
      if (live.textContent !== next.textContent) bail();
      return;
    }

    reconcileChildren(live, next);
  }

  function reconcileChildren(live, next) {
    const liveKids = [...live.childNodes].filter((n) => !ignorable(n));
    const nextKids = [...next.childNodes].filter((n) => !ignorable(n));

    const keyed = new Map();
    for (const node of liveKids) {
      const key = keyOf(node);
      if (key) keyed.set(key, node);
    }
    // Unkeyed nodes have no identity, so they are matched in order among
    // themselves — which survives keyed siblings appearing or disappearing
    // around them.
    const unkeyed = liveKids.filter((n) => !keyOf(n));
    let cursor = 0;

    const order = [];
    for (const want of nextKids) {
      const key = keyOf(want);
      let node = key ? keyed.get(key) : null;

      if (node) {
        keyed.delete(key);
        reconcile(node, want);
      } else if (!key && unkeyed[cursor]?.nodeType === want.nodeType &&
                 unkeyed[cursor].tagName === want.tagName) {
        node = unkeyed[cursor++];
        if (node.nodeType === Node.ELEMENT_NODE) reconcile(node, want);
        else if (node.nodeValue !== want.nodeValue) node.nodeValue = want.nodeValue;
      } else {
        node = document.importNode(want, true);
      }
      order.push(node);
    }

    const keep = new Set(order);
    for (const node of liveKids) if (!keep.has(node)) node.remove();

    // Place them in sequence, stepping over chrome rather than shuffling it.
    let ref = null;
    for (const node of order) {
      let target = ref ? ref.nextSibling : live.firstChild;
      while (target && ignorable(target)) target = target.nextSibling;
      if (node !== target) live.insertBefore(node, target);
      ref = node;
    }
  }

  // The text nodes that make up textOf(el), in order: everything but the
  // transient chrome directly inside it.
  function textNodesOf(el) {
    const nodes = [];
    const walk = (node, top) => {
      for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) nodes.push(child);
        else if (child.nodeType === Node.ELEMENT_NODE && !(top && isTransient(child))) walk(child, false);
      }
    };
    walk(el, true);
    return nodes;
  }

  // Where the caret was, in terms that survive the nodes being replaced: which
  // element, how many characters of its text come before the caret, and what that
  // text was, so a caret in text that changed can be carried to the same place in
  // the new text rather than to the same number.
  function caretMark() {
    const el = document.activeElement;
    const id = el && idOf(el);
    // Nobody is in anything: the page itself has the focus. Putting a caret back
    // would put one in the first field, which nobody asked for.
    if (!id || el === document.body || el === document.documentElement) return null;
    const selection = getSelection();
    let offset = selection?.focusOffset ?? 0;
    const focus = selection?.focusNode;
    if (selection?.rangeCount && focus && el.contains(focus)) {
      offset = 0;
      const nodes = textNodesOf(el);
      if (focus.nodeType === Node.TEXT_NODE && nodes.includes(focus)) {
        for (const node of nodes) {
          if (node === focus) {
            offset += selection.focusOffset;
            break;
          }
          offset += node.nodeValue.length;
        }
      } else {
        const point = document.createRange();
        point.setStart(focus, selection.focusOffset);
        for (const node of nodes) if (point.comparePoint(node, 0) < 0) offset += node.nodeValue.length;
      }
    }
    return { id, offset, text: textOf(el) };
  }

  function caretRestore(mark) {
    const el = mark && byId(mark.id);
    if (!el) return;
    el.focus({ preventScroll: true });
    if (!el.isContentEditable) return;
    const nodes = textNodesOf(el);
    if (!nodes.length) return;
    const now = textOf(el);
    const exact = moved?.id === mark.id && moved.text === now && moved.from === mark.offset ? moved.to : null;
    if (exact === null && typing?.id === mark.id && mark.text !== now) {
      const { run } = mergeText(mark.text ?? '', mark.text ?? '', now, typing.run);
      if (typing.run[1] === mark.offset) moved = { id: mark.id, from: mark.offset, text: now, to: run[1] };
      typing.run = run;
    }
    let offset = (moved?.id === mark.id && moved.text === now && moved.from === mark.offset ? moved.to : null) ?? (mark.text !== undefined && mark.text !== now ? mapOffset(mark.text, now, mark.offset) : mark.offset);
    offset = Math.max(0, Math.min(offset, now.length));
    let node = nodes[nodes.length - 1];
    let at = node.nodeValue.length;
    for (const candidate of nodes) {
      if (offset <= candidate.nodeValue.length) {
        node = candidate;
        at = offset;
        break;
      }
      offset -= candidate.nodeValue.length;
    }
    const range = document.createRange();
    range.setStart(node, at);
    range.collapse(true);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function idsHitBy(ops) {
    const hit = new Set();
    for (const op of ops) {
      if (op.id) {
        hit.add(op.id);
        if (op.type === 'remove' || op.type === 'setInner') {
          const el = byId(op.id);
          if (el) for (const node of el.querySelectorAll(`[${ID}]`)) hit.add(idOf(node));
        }
      }
    }
    return hit;
  }

  // What others have written in an element since somebody came to it, so what they
  // had then can be told in the words of now: undoing your sentence, or Esc, is
  // not undoing the sentence somebody put beside it meanwhile.
  const beside = new Map(); // id → [[before, after, where they were typing], …]
  document.addEventListener('focusin', (e) => { const id = idOf(e.target?.closest?.(`[${ID}]`)); if (id) beside.set(id, []); }, true);
  const turn = (text, steps) => {
    for (const [before, after, run] of steps) {
      const m = mergeText(before, text, after, null, run);
      if (!m.clean) return null;
      ({ text } = m);
    }
    return text;
  };
  function wroteBeside(id, before, after, run) {
    if (before === after) return;
    const step = [before, after, run ?? null];
    if (beside.has(id)) beside.set(id, [...beside.get(id), step].slice(-200));
    for (const stack of [undoStack, redoStack]) {
      for (const entry of [...stack]) {
        const ops = [...entry.undo, ...entry.redo].filter((op) => op.type === 'setText' && op.id === id);
        const now = ops.map((op) => turn(op.text, [step]));
        if (now.includes(null)) stack.splice(stack.indexOf(entry), 1);
        else ops.forEach((op, i) => { op.text = now[i]; });
      }
    }
    reportHistory();
    document.dispatchEvent(new CustomEvent('marble:beside', { detail: { id, turn: (text) => turn(text, [step]) ?? text } }));
  }

  function pruneHistory(ops) {
    const hit = idsHitBy(ops);
    if (!hit.size) return;
    const keep = (entry) => ![...entry.redo, ...entry.undo].some((op) => op.id && hit.has(op.id));
    const undos = undoStack.filter(keep);
    const redos = redoStack.filter(keep);
    if (undos.length === undoStack.length && redos.length === redoStack.length) return;
    undoStack.length = 0;
    undoStack.push(...undos);
    redoStack.length = 0;
    redoStack.push(...redos);
    reportHistory();
  }

  // For a host that does not number its batches: the page as it has always been.
  async function applyRemote(ops) {
    if (!ops?.length) return false;
    if (pending()) {
      // Our own edits to the same nodes are not dropped here: they go out as
      // filed and the host, which applies ops by id, decides. One it cannot apply
      // is refused out loud and the page is put back, rather than the edit
      // vanishing without a word.
      await patchFromFile();
      return false;
    }
    const mark = caretMark();
    pruneHistory(ops);
    try {
      for (const op of ops) applyOpToDom(op);
    } catch (err) {
      console.error('[marble] remote ops failed:', err);
      await patchFromFile();
      return false;
    }
    for (const el of document.querySelectorAll(`[${ID}]`)) used.add(idOf(el));
    adopt(document.body);
    if (mark && byId(mark.id)) caretRestore(mark);
    return true;
  }

  // ------------------------------------------------- the document's history

  // Batches heard about and not yet applied, by version: other people's from the
  // stream or a catch-up, and this page's own answers. They are applied strictly
  // in order, one version after the other, so every copy of the document passes
  // through the same states; a gap is filled by asking the host for what is
  // missing before anything newer is applied.
  const inbox = new Map();
  // The text the document held for an element at the version this page last
  // applied, kept for the elements someone is typing in: the base of the merge
  // when someone else's text for one arrives before ours has been taken.
  const confirmed = new Map();
  let resetDue = false;
  let catchUpDue = false;
  let pumping = null;
  let pumpAgain = false;
  let holdTimer = null;
  let catchUpRetry = null;
  let catchUpFailures = 0;
  let lastBatchFrame = 0;
  let events = null;

  const settleStream = () => {
    if (events && version !== null) events.lastEventId = String(version);
  };

  // What this page has changed that the host has not yet taken: the queue, the
  // outbox, and answers that have come back but whose version is not reached.
  function localPending() {
    const texts = new Set();
    const attrs = new Set();
    const inners = new Set();
    let any = false;
    const scan = (ops) => {
      for (const op of ops) {
        any = true;
        if (op.type === 'setText') texts.add(op.id);
        else if (op.type === 'setInner') inners.add(op.id);
        else if (op.type === 'setAttr') attrs.add(`${op.id}\n${op.name}`);
      }
    };
    scan(queue);
    for (const batch of outbox) if (batch.client === CLIENT) scan(batch.ops);
    for (const entry of inbox.values()) if (entry.own && entry.sent) scan(entry.sent);
    return { texts, attrs, inners, any };
  }

  // The base for a merge is captured before typing starts: when an element is
  // focused, and before each input, if nothing of ours is waiting for it.
  function snapshot(event) {
    if (version === null) return;
    const el = event.target?.closest?.(`[${ID}]`);
    const id = idOf(el);
    if (!id || confirmed.has(id) || localPending().texts.has(id)) return;
    confirmed.set(id, textOf(el));
  }
  document.addEventListener('focusin', snapshot, true);
  document.addEventListener('beforeinput', snapshot, true);

  function forget(id) {
    const el = byId(id);
    confirmed.delete(id);
    if (el) for (const node of el.querySelectorAll(`[${ID}]`)) confirmed.delete(idOf(node));
  }

  // The queue says what the page shows; after a merge it shows something else.
  function retext(id, text, run) {
    const op = queue.findLast((o) => o.type === 'setText' && o.id === id);
    if (!op || (op.text === text && !op.run)) return;
    op.text = text;
    if (op.run && run) op.run = [...run];
    saveDraft();
  }

  // The typing somebody is in the middle of: which element, where in its words it
  // began and where it is up to. Merging goes by it (server/merge-text.js).
  let typing = null;
  let typedAt = -1;
  const caretOf = (el) => { const m = caretMark(); return m && m.id === idOf(el) ? m.offset : -1; };
  document.addEventListener('beforeinput', (e) => {
    const el = e.target?.closest?.(`[${ID}]`);
    typedAt = el?.isContentEditable && getSelection()?.isCollapsed ? caretOf(el) : -1;
    // Starting somewhere else: what was typed where they were goes by itself.
    if (typing && (typing.id !== idOf(el) || typing.run[1] !== typedAt)) document.dispatchEvent(new CustomEvent('marble:elsewhere'));
  }, true);
  document.addEventListener('input', (e) => {
    const el = e.target?.closest?.(`[${ID}]`), id = idOf(el);
    if (!id || !el.isContentEditable) return;
    const at = caretOf(el);
    if (at < 0) { typing = null; return; }
    if (typing?.id === id && typing.run[1] === typedAt) typing.run = [Math.min(typing.run[0], at), at];
    else typing = { id, run: [typedAt < 0 ? at : Math.min(typedAt, at), at] };
  }, true);
  // One unbroken run is one op however long it gets; what is typed somewhere else
  // after it is another, so each says exactly what it did.
  const goesOn = (a, b) => !a.run || !b.run || (a.run[0] === b.run[0] && b.run[1] >= a.run[0]);
  const runOf = (id) => (typing?.id === id ? typing.run : null);
  // The same for words on the screen that are still to be sent. Somebody who went
  // on to write somewhere else typed the last of them all the same.
  const runHere = (id, ours) => {
    if (runOf(id)) return runOf(id);
    const last = queue.findLast((o) => o.type === 'setText' && o.id === id);
    return last?.run && last.text === ours ? last.run : null;
  };

  // Someone else's text for an element this page has unsent typing in. What is
  // on its way to the host is merged too, each batch by itself: that is what the
  // host makes of it, so its answer is no news.
  function mergeInto(el, { text: theirs, run: theirRun = null }, pending = true) {
    const id = idOf(el);
    const ours = textOf(el);
    // Letters typed a moment ago may not have been filed yet, so what the page
    // last knew the document to say is the base, not what is on the screen.
    const base = confirmed.get(id) ?? (pending ? undefined : ours);
    confirmed.set(id, theirs);
    // Without a base there is no telling whose change is whose; ours stays on
    // screen and the host, which has one, settles it.
    const run = runHere(id, ours);
    if (base === undefined || (ours === theirs && !run)) return;
    // Over each thing of ours in the order it was done, as the host does it.
    let chain = [{ before: base, after: theirs, run: theirRun }];
    for (const op of pending ? onTheirWay() : []) {
      if (op.type !== 'setText' || op.id !== id) continue;
      const was = came.get(op) ?? op;
      const m = mergeOver(chain, was.text, was.run ?? null);
      came.set(op, m);
      chain = m.chain;
    }
    if (pending) for (const op of queue) if (op.type === 'setText' && op.id === id && op !== queue.findLast((o) => o.type === 'setText' && o.id === id)) {
      const m = mergeOver(chain, op.text, op.run ?? null);
      op.text = m.text;
      if (m.run) op.run = m.run;
      chain = m.chain;
    }
    const m = mergeOver(chain, ours, run);
    // Two ways of saying the same thing: the host keeps both, and what somebody
    // is writing is not turned into half of each while they write it.
    if (!m.clean && together.shows) return;
    const at = caretNow(id, ours), typed = typing?.id === id && typing.run[1] === at;
    settleWords(id, ours, m);
    if (at !== null) moved = { id, from: caretWas.offset, text: m.text, to: typed && m.run ? m.run[1] : carried(m.chain, at) };
  }
  // Where the caret goes when somebody's words come in: worked out from what they
  // typed and not from how the two texts compare, which can put it in the middle
  // of a word. Behind a word that is still being written it stays behind it.
  let caretWas = null; // the caret as it was before what is coming in now
  const caretNow = (id, text) => (caretWas?.id !== id ? null : moved?.id === id && moved.text === text && moved.from === caretWas.offset ? moved.to : caretWas.text === text ? caretWas.offset : null);
  const carried = (chain, at) => chain.reduce((n, w) => {
    const [s, k] = w.run ? (stretch(w.before, w.after, w.run)?.[0] ?? []) : [];
    return s === n && k === n && w.run[0] < n ? w.run[1] : mergeText(w.before, w.before, w.after, [n, n], w.run ?? null).run[1];
  }, at);
  const came = new WeakMap(); // an op of ours the host has yet to answer → what its words have become
  const onTheirWay = () => [...[...inbox.values()].filter((e) => e.own && e.sent).sort((a, b) => a.v - b.v).flatMap((e) => e.sent), ...outbox.filter((b) => b.client === CLIENT && ![...inbox.values()].some((e) => e.own && e.batch === b.id)).flatMap((b) => b.ops)];

  // The words of an element somebody may be typing in are these now, and the
  // caret and the run of typing are where they were among them.
  let moved = null;
  function settleWords(id, was, { text, run }) {
    if (typing?.id === id && run) { moved = { id, from: typing.run[1], text, to: run[1] }; typing.run = run; }
    if (text !== was) applyOpToDom({ type: 'setText', id, text });
    retext(id, text, run);
  }

  // Another writer's batch, as the host applied it. This page may have changes
  // of its own on screen that the host has not taken yet; the host will apply
  // those after this batch, so where the two touch the same thing the page lets
  // its own stand, as the host will: text is merged, an attribute it set keeps
  // its value. Anything that no longer applies here is left to the host's answer.
  const applyIncoming = (entry) => notByThem(() => takeIncoming(entry));
  function takeIncoming(entry) {
    const ops = Array.isArray(entry.ops) ? entry.ops : [];
    if (!ops.length) return;
    const local = localPending();
    const mark = (caretWas = caretMark());
    const was = together.shows ? [] : null;
    const said = { ops, client: entry.client, v: entry.v, by: entry.by, batch: entry.batch, ...(entry.who ? { who: entry.who } : {}), ...(entry.mine ? { mine: true } : {}), ...(entry.change ? { change: entry.change } : {}), ...(entry.back ? { back: entry.back } : {}), ...(entry.draft ? { draft: entry.draft } : {}) };
    document.dispatchEvent(new CustomEvent('marble:landing', { detail: said }));
    pruneHistory(ops.filter((op) => op.type !== 'setText' || !byId(op.id) || byId(op.id).querySelector(`[${ID}]`)));
    let failed = false;
    for (const [i, op] of ops.entries()) {
      // A new version of what somebody is in the middle of waits until they ask
      // for it or have moved on.
      if (waits(op, entry, i, local)) { was?.push(null); continue; }
      if (was) { let inverse = null; try { inverse = op.type === 'setInner' && op.id && byId(op.id)?.innerHTML.length > 200_000 ? null : invert(op); } catch { /* not here */ } was.push(inverse); }
      if (op.type === 'setText' && byId(op.id)) wroteBeside(op.id, confirmed.get(op.id) ?? textOf(byId(op.id)), op.text, op.run);
      if (op.type === 'setText' && (local.texts.has(op.id) || typing?.id === op.id)) {
        const el = byId(op.id);
        if (el) {
          mergeInto(el, op, local.texts.has(op.id));
          continue;
        }
      }
      if (op.type === 'setAttr' && local.attrs.has(`${op.id}\n${op.name}`)) continue;
      if (op.type === 'setInner' || op.type === 'remove') forget(op.id);
      const words = op.type === 'setText' && caretWas?.id === op.id && byId(op.id) ? textOf(byId(op.id)) : null, at = words === null ? null : caretNow(op.id, words);
      try {
        applyOpToDom(op);
        if (at !== null) moved = { id: op.id, from: caretWas.offset, text: op.text, to: carried([{ before: words, after: op.text, run: op.run ?? null }], at) };
      } catch (err) {
        failed = true;
        if (!local.any) console.error('[marble] remote ops failed:', err);
        continue;
      }
      if (op.type === 'setText') confirmed.set(op.id, op.text);
    }
    for (const el of document.querySelectorAll(`[${ID}]`)) used.add(idOf(el));
    adopt(document.body);
    if (mark && byId(mark.id)) caretRestore(mark);
    caretWas = null;
    document.dispatchEvent(
      new CustomEvent('marble:ops', {
        detail: was ? { ...said, was } : said,
      }),
    );
    // With nothing of ours in the way, a batch that does not apply means the
    // page and the document disagree, and the document is read again. With
    // something of ours in the way, the host's answer to it says what happened.
    if (failed) {
      if (local.any) patchDue = true;
      else resetDue = true;
    }
  }

  // The host's corrections to a batch of ours: the elements whose state at the
  // new version differs from what our ops did on screen (merged text, a fork,
  // an op it dropped). Each replaces the element in place, reconciled rather than
  // rebuilt where it can be, so the caret, page-only attributes and the page's
  // own classes survive, and only the replaced subtree is offered to the wirers.
  // An empty html removes the element. A fix for an element this page does not
  // have means it has lost track, and the whole document is read instead.
  //
  // The host's copy is from before whatever this page has done since and not yet
  // had answered, so that is done again on top: a row added while the answer was
  // on its way is in the file a moment later, and has to be on the page too.
  const applyFixes = (fixes, answered) => notByThem(() => takeFixes(fixes, answered));
  function takeFixes(fixes, answered = null) {
    if (!fixes.every((fix) => fix && typeof fix.id === 'string' && byId(fix.id))) {
      resetDue = true;
      return;
    }
    const local = localPending();
    // With what is being typed and is not filed yet.
    const writing = new Set([...local.texts, ...(typing ? [typing.id] : [])]);
    const mark = caretMark();
    for (const fix of fixes) {
      if (fixWaits(fix)) continue;
      const el = byId(fix.id);
      if (!el) {
        resetDue = true;
        continue;
      }
      const base = confirmed.get(fix.id);
      const ours = writing.has(fix.id) ? textOf(el) : null;
      const typed = new Map();
      for (const id of writing) {
        const at = id !== fix.id && byId(id);
        if (at && el.contains(at)) typed.set(id, { ours: textOf(at), base: confirmed.get(id) });
      }
      pruneHistory([{ type: 'setInner', id: fix.id }]);
      forget(fix.id);
      const fragment = fragmentFrom(fix.html ?? '', el.parentElement);
      const incoming = [...fragment.children];
      let roots;
      if (incoming.length === 1 && idOf(incoming[0]) === fix.id) {
        try {
          reconcile(el, incoming[0]);
          roots = [el];
        } catch (err) {
          if (err !== BAIL) throw err;
        }
      }
      if (!roots) {
        el.replaceWith(fragment);
        roots = incoming;
      }
      const now = roots.find((root) => idOf(root) === fix.id);
      if (now) {
        const theirs = textOf(now);
        confirmed.set(fix.id, theirs);
        if (ours !== null && base !== undefined && (ours !== theirs || runHere(fix.id, ours))) {
          settleWords(fix.id, theirs, mergeText(base, ours, theirs, runHere(fix.id, ours)));
        }
      }
      again(roots, typed, answered);
      for (const root of roots) {
        for (const node of [root, ...root.querySelectorAll(`[${ID}]`)]) {
          const id = idOf(node);
          if (id) used.add(id);
        }
        adopt(root);
      }
    }
    if (mark && byId(mark.id)) caretRestore(mark);
  }

  // Our own edits no answer has settled yet, in the order they were made.
  const waitingOps = (answered) => [
    ...[...inbox.values()].filter((e) => e.own && e.sent && e.batch !== answered).sort((a, b) => a.v - b.v).flatMap((e) => e.sent),
    ...outbox.filter((b) => b.client === CLIENT && b.id !== answered).flatMap((b) => b.ops),
    ...queue,
  ];

  // Our own edits that no answer has covered yet, done again inside elements that
  // were just replaced with the host's. `typed` is what was on the page there.
  function again(roots, typed, answered) {
    const held = (el) => Boolean(el) && roots.some((root) => root.contains(el)) && !el.closest('marble-alt');
    const waiting = waitingOps(answered);
    const back = new Set();
    for (const op of waiting) {
      try {
        if (op.type === 'insert') {
          const ids = [...op.html.matchAll(/data-marble-id=["']([^"']+)["']/g)].map((m) => m[1]);
          const before = op.beforeId && byId(op.beforeId);
          if (!ids.length || ids.some((id) => byId(id)) || !held(before || byId(op.parentId))) continue;
          applyOpToDom({ ...op, beforeId: before ? op.beforeId : null });
          for (const id of ids) back.add(id);
        } else if (op.type === 'move') {
          const before = op.beforeId && byId(op.beforeId);
          if (byId(op.id) && held(before || byId(op.parentId))) applyOpToDom({ ...op, beforeId: before ? op.beforeId : null });
        } else if (op.type === 'setText') {
          if (back.has(op.id)) applyOpToDom(op);
        } else if (op.id && held(byId(op.id))) applyOpToDom(op);
      } catch { /* what it was done to is gone: the host's answer says how it came out */ }
    }
    for (const [id, { ours, base }] of typed) {
      const el = byId(id);
      if (!held(el) || back.has(id)) continue;
      const theirs = textOf(el);
      confirmed.set(id, theirs);
      if (ours === theirs) continue;
      settleWords(id, theirs, base === undefined ? { text: ours, run: runHere(id, ours) } : mergeText(base, ours, theirs, runHere(id, ours)));
    }
  }

  // The answer to one of our batches, carrying its version. Queued like any
  // other batch, so it is settled in order.
  function acknowledged(batch, data) {
    // An answer the host could only rebuild (after a restart, say) may say it
    // cannot tell what the batch did: the page reads the whole document, as for
    // a catch-up it cannot give.
    if (data.reset) {
      mine.delete(batch.id);
      resetDue = true;
      kick();
      return;
    }
    if (version === null) {
      // The host counts, and this page did not know: read the document once to
      // find out where it is.
      resetDue = true;
      kick();
      return;
    }
    if (data.v <= version) return;
    const own = batch.client === CLIENT;
    // An earlier visit's batch, landed already: the host may answer that and no
    // more, and taking an empty answer for all of it would leave its words in the
    // file and off the screen. What it did is in the document's history.
    if (!own && data.replay) {
      catchUpDue = true;
      kick();
      return;
    }
    inbox.set(data.v, {
      v: data.v,
      batch: batch.id,
      client: batch.client,
      by: 'person',
      acked: true,
      own,
      sent: own ? batch.ops : null,
      sides: Array.isArray(data.sides) ? data.sides : [],
      // A batch from an earlier visit is not on screen: the host's own account of
      // what it applied is what this page has to apply.
      ops: own ? null : data.ops,
      fixes: Array.isArray(data.fixes) ? data.fixes : [],
      landed: own && Array.isArray(data.ops) ? data.ops : [],
    });
    kick();
  }

  // Where the host put what a batch of ours added or moved. It says so as "before
  // this one", and that is where it goes here too: the page may have put it
  // somewhere else since, when a correction replaced the list around it. What of
  // ours is still waiting may stand in between; its own answer places it.
  function seat(entry) {
    const placed = (entry.landed ?? []).filter((op) => op.type === 'insert' || op.type === 'move');
    if (!placed.length) return;
    const waiting = new Set();
    for (const op of waitingOps(entry.batch)) {
      if (op.type === 'move') waiting.add(op.id);
      if (op.type === 'insert') waiting.add(op.html.match(/data-marble-id=["']([^"']+)["']/)?.[1]);
    }
    let mark = null;
    for (const op of placed) {
      const id = op.type === 'move' ? op.id : op.html.match(/data-marble-id=["']([^"']+)["']/)?.[1];
      const el = byId(id), parent = byId(op.parentId), before = op.beforeId ? byId(op.beforeId) : null;
      if (!el || !parent || waiting.has(id) || (op.beforeId && before?.parentElement !== parent) || el.contains(parent)) continue;
      let next = el.nextElementSibling;
      while (next && next !== before && (!idOf(next) || waiting.has(idOf(next)))) next = next.nextElementSibling;
      if (el.parentElement === parent && next === before) continue;
      mark ??= caretMark();
      applyOpToDom({ type: 'move', id, parentId: op.parentId, beforeId: op.beforeId ?? null });
    }
    if (mark && byId(mark.id)) caretRestore(mark);
  }

  function settle(entry) {
    if (entry.own) {
      // What the document now holds for each element we set the text of: what we
      // sent, with what arrived before it (mergeInto kept count). Typing done
      // since is on top of that: applyFixes merges it with this as the base.
      for (const op of entry.sent ?? []) if (op.type === 'setText') confirmed.set(op.id, (came.get(op) ?? op).text);
      for (const side of entry.sides ?? []) if (side.of === 'words' || side.of === 'inside') stayOnSide(side.id);
      if (entry.fixes?.length) applyFixes(entry.fixes, entry.batch);
      seat(entry);
      mine.delete(entry.batch);
      return;
    }
    if (entry.acked && !Array.isArray(entry.ops)) {
      resetDue = true;
      return;
    }
    applyIncoming(entry);
  }

  // Our own batch, met in the history before its answer came back. Everything
  // after it waits for the answer, which says what the host made of it.
  function hold(entry) {
    const inFlight = sending !== null || outbox.some((batch) => batch.id === entry.batch);
    if (inFlight && holdTimer) return;
    const giveUp = () => {
      holdTimer = null;
      if (inbox.get(entry.v) !== entry) return;
      // No answer is coming: the page goes on, and reads the document once its
      // own edits are in.
      entry.acked = true;
      entry.own = true;
      entry.sent = [];
      entry.fixes = [];
      patchDue = true;
      kick();
    };
    if (!inFlight) return giveUp();
    holdTimer = setTimeout(giveUp, TIMEOUT * 2);
  }

  async function catchUp() {
    const since = version;
    let data = null;
    try {
      const res = await fetch(`/ops?app=${encodeURIComponent(shown)}&since=${since}${signed()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`status ${res.status}`);
      data = await res.json();
    } catch (err) {
      catchUpFailures += 1;
      console.warn(`[marble] could not catch up from v${since} (${err.message}); retrying`);
      clearTimeout(catchUpRetry);
      catchUpRetry = setTimeout(kick, Math.min(BACKOFF_CAP, BACKOFF * 2 ** (catchUpFailures - 1)));
      return false;
    }
    catchUpFailures = 0;
    if (version !== since) return true;
    if (data?.reset) {
      resetDue = true;
      return true;
    }
    for (const b of Array.isArray(data?.batches) ? data.batches : []) {
      if (!Number.isInteger(b?.v) || b.v <= version || inbox.get(b.v)?.acked) continue;
      // A batch the host could not write down as ops (an outside write of the
      // whole document) can only be had by reading the document.
      if (!Array.isArray(b.ops)) {
        resetDue = true;
        return true;
      }
      if (b.from && b.from <= version) { resetDue = true; return true; }
      if (b.from) for (let v = b.from; v < b.v; v += 1) inbox.set(v, { v, ops: [] });
      inbox.set(b.v, { ...b });
    }
    // The host's version is the news too: a batch it accepted but has not yet
    // told us about is asked for again when it is.
    return true;
  }

  // Applies what can be applied, in order. One at a time: everything that moves
  // the page on goes through here.
  function kick() {
    if (pumping) {
      pumpAgain = true;
      return pumping;
    }
    pumping = (async () => {
      try {
        do {
          pumpAgain = false;
          await pump();
        } while (pumpAgain);
      } catch (err) {
        console.error('[marble] could not apply the document’s history:', err);
      } finally {
        pumping = null;
      }
    })();
    return pumping;
  }

  async function pump() {
    let resets = 0;
    let caughtUp = false;
    for (;;) {
      if (resetDue || (version === null && inbox.size)) {
        resetDue = false;
        if (++resets > 3) return;
        if (!(await patchWhole())) return;
        if (version === null) {
          inbox.clear();
          return;
        }
        caughtUp = false;
        continue;
      }
      if (version === null) return;
      for (const v of inbox.keys()) if (v <= version) inbox.delete(v);
      const entry = inbox.get(version + 1);
      if (!entry) {
        if (!inbox.size && !catchUpDue) return;
        // Asked once already and still a hole: the host cannot say what came
        // between, so the page reads the whole document.
        if (caughtUp) {
          if (inbox.size) resetDue = true;
          else return;
          continue;
        }
        catchUpDue = false;
        if (!(await catchUp())) return;
        caughtUp = true;
        continue;
      }
      if (mine.has(entry.batch) && !entry.acked) {
        hold(entry);
        return;
      }
      if (entry.acked && entry.own) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
      inbox.delete(entry.v);
      // What was done here before this was heard of goes out saying so: sent as
      // if it had been seen, a removal would take their new words with it, and a
      // value would be set over theirs with neither of them told.
      if (together.shows && !entry.own && !mine.has(entry.batch) && queue.some((op) => op.type !== 'setText' && op.type !== 'setInner')) flush();
      steady(() => settle(entry));
      version = entry.v;
      caughtUp = false;
      settleStream();
    }
  }

  // The legacy `changed` frame, from a host that counts: if no batch frame came
  // with it, ask what changed rather than reading the whole document.
  let changedTimer = null;
  function changedWhileVersioned() {
    const at = Date.now();
    clearTimeout(changedTimer);
    changedTimer = setTimeout(() => {
      if (lastBatchFrame >= at) return;
      catchUpDue = true;
      kick();
    }, 600);
  }

  const patchFromFile = () => (version !== null ? ((resetDue = true), kick()) : patchWhole());

  // Read the whole document and reconcile the page against it. True when the
  // page now shows it; false when that has to wait (our own edits are not in
  // yet, or it could not be read).
  // Letters typed a moment ago that whoever wires the field has yet to file.
  const unfiled = () => {
    const el = typing && byId(typing.id);
    return Boolean(el) && performance.now() - lastHand < 1500 && confirmed.has(typing.id) && textOf(el) !== confirmed.get(typing.id);
  };
  async function patchWhole() {
    patchDue = false;
    // Our own unsaved ops would be reconciled away by a source that predates
    // them, so let them land first. If they cannot land yet, the patch is owed
    // and is paid when they do.
    if (pending()) {
      await flush();
      if (pending()) {
        patchDue = true;
        return false;
      }
    }
    // A keystroke is about to be filed: read once it is, not over and over until then.
    if (aim === shown && unfiled()) { setTimeout(() => { resetDue = true; kick(); }, 150); return false; }

    let versionHeader = null;
    const from = aim, moving = from !== shown;
    const html = await fetch(`/a/${encodeURIComponent(from)}`, { cache: 'no-store' })
      .then((r) => {
        versionHeader = r.headers.get('X-Marble-Version');
        return r.ok ? r.text() : null;
      })
      .catch(() => null);
    if (html === null) {
      if (version !== null) {
        clearTimeout(catchUpRetry);
        catchUpRetry = setTimeout(() => {
          resetDue = true;
          kick();
        }, 2000);
      }
      return false;
    }

    // Typing during the fetch above queues ops this fetched copy knows nothing
    // about. Reconciling against it now would throw those keystrokes away —
    // not by refusing them, but by quietly overwriting the text node holding
    // them with what the file said before they existed. The same guard as
    // above, checked again here because the fetch is exactly where new local
    // ops had time to appear. Bailing costs nothing: the ops still queued will
    // flush on their own, and if the file truly moved, another `changed`
    // event — or the flush itself finding a stale base — brings this back.
    if (from === aim && unfiled()) { setTimeout(() => { resetDue = true; kick(); }, 150); return false; }
    if (pending() || from !== aim) {
      patchDue = true;
      if (!pending()) { patchDue = false; resetDue = true; kick(); }
      return false;
    }

    // An external edit can invalidate every inverse we are holding. Own writes
    // never reach this path — the host suppresses their SSE broadcasts. Going to
    // a copy of the same document, or catching up on what waited, does not: a
    // step that no longer applies says so when it is tried.
    if (!moving && !letIn) clearHistory();
    letIn = false;

    const mark = caretMark();
    const next = new DOMParser().parseFromString(html, 'text/html');
    try {
      notByThem(() => steady(() => reconcile(document.documentElement, next.documentElement)));
    } catch (err) {
      if (err !== BAIL) console.error('[marble] patch failed:', err);
      sessionStorage.setItem(SCROLL_KEY, String(scrollY));
      if (moving) location.replace(hrefFor(from));
      else location.reload();
      return false;
    }
    waiting.clear();
    asides.clear();
    if (moving) arrived(from);
    else reportWaiting();
    for (const el of document.querySelectorAll(`[${ID}]`)) used.add(idOf(el));
    adopt(document.body);
    caretRestore(mark);

    // The version the copy was read at, from the header or the copy itself.
    const said = /^\d+$/.test(versionHeader ?? '')
      ? versionHeader
      : next.querySelector('meta[name="marble-version"]')?.getAttribute('content');
    if (/^\d+$/.test(said ?? '')) {
      version = Number(said);
      for (const v of inbox.keys()) if (v <= version) inbox.delete(v);
      settleStream();
    }
    confirmed.clear();
    return true;
  }

  // ---------------------------------------------------------- working together

  // Everything here is bookkeeping: the carrier still draws nothing. What there
  // is to say goes out as `marble:together`, `marble:waiting`, `marble:landing`
  // and `marble:ops`, and a page draws it or does not.

  const TOGETHER = Boolean(versionMeta?.hasAttribute('data-marble-together'));

  // Whose edits these are. A browser keeps a name for itself, which tells one
  // person's tabs from another's; a name for people to read is asked for by the
  // page (together.name) or given by the host (<meta name="marble-who">).
  const ownName = (key, make) => {
    try {
      const had = localStorage.getItem(key);
      if (had || !make) return had;
      const made = make();
      localStorage.setItem(key, made);
      return made;
    } catch {
      return make ? make() : null;
    }
  };
  const givenWho = document.querySelector('meta[name="marble-who"]')?.content.trim() || null;
  const givenMe = document.querySelector('meta[name="marble-me"]')?.content.trim() || null;
  const ME = givenMe || ownName('marble:me', () => `m${batchId()}`);
  let who = givenWho || ownName('marble:who');
  function signed() {
    return TOGETHER ? `&me=${encodeURIComponent(ME)}${who ? `&who=${encodeURIComponent(who)}` : ''}` : '';
  }

  // ---- what waits

  // Ops this page has heard and not shown, by version, and the elements they are
  // about. The host is told with each batch (`unseen`), so it knows what the
  // writer had in front of them. When they are let in the document is read again
  // whole, which is exact whatever has happened to them since.
  const waiting = new Map(); // version → { entry, at: [op numbers] }
  const waitingAt = new Set(); // ids of the elements that are being kept as they are
  const asides = new Set(); // ids whose words here are this writer's side of a choice
  let letIn = false;
  let lastHand = 0; // when somebody last did something in what they hold
  const HELD_FOR = TUNE.heldFor ?? 4200;

  // What the person has hold of: a field with the caret in it that they have used
  // a moment ago, or what is under a pointer that is down.
  let pressed = null;
  addEventListener('pointerdown', (e) => { pressed = e.isTrusted ? e.target.closest?.(`[${ID}]`) ?? null : null; }, true);
  for (const type of ['pointerup', 'pointercancel', 'dragend']) addEventListener(type, () => { pressed = null; }, true);
  for (const type of ['beforeinput', 'keydown', 'focusin', 'pointerdown']) addEventListener(type, () => { lastHand = performance.now(); }, true);
  const writes = (el) => Boolean(el) && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.localName));
  function inHand() {
    if (pressed?.isConnected) return pressed;
    const el = caretIn(document.activeElement);
    return writes(el) && (performance.now() - lastHand < HELD_FOR || asides.has(idOf(el))) ? el : null;
  }
  // A page can be one editable area with every paragraph in it. What somebody has
  // hold of there is the paragraph the caret is in.
  function caretIn(el) {
    if (!el?.isContentEditable) return el;
    const at = getSelection()?.focusNode, near = (at?.nodeType === 1 ? at : at?.parentElement)?.closest(`[${ID}]`);
    return near && near !== el && el.contains(near) ? near : el;
  }

  function notShown() {
    if (!waiting.size) return null;
    return JSON.stringify(Object.fromEntries([...waiting].map(([v, { at }]) => [v, at])));
  }

  function waits(op, entry, i, local) {
    if (!together.shows) return false;
    const keep = () => {
      if (!waiting.has(entry.v)) waiting.set(entry.v, { entry, at: [] });
      waiting.get(entry.v).at.push(i);
      reportWaiting();
      return true;
    };
    const el = op.id ? byId(op.id) : null, into = op.parentId ? byId(op.parentId) : null;
    // In something that is already waiting, or named by something that is.
    const at = el ?? into;
    if (at && [...waitingAt].some((id) => byId(id)?.contains(at))) return keep();
    if (waiting.size && ((op.id && !el && op.type !== 'assignId') || (op.parentId && !into))) return keep();
    if (op.id && asides.has(op.id) && (op.type === 'setText' || op.type === 'setInner')) return keep();
    // Words of ours for the same thing that have not been answered yet: they were
    // written without having seen this, and the host is told so.
    if (el && ((op.type === 'setInner' && (local.inners.has(op.id) || local.texts.has(op.id))) || (op.type === 'setText' && local.inners.has(op.id)))) { waitingAt.add(op.id); return keep(); }
    if (op.type === 'setText' && el && el === inHand() && el.childElementCount) { waitingAt.add(op.id); return keep(); }
    if (op.type !== 'setInner' && op.type !== 'remove') return false;
    const hand = inHand();
    if (!hand || !el?.contains(hand) || (op.type === 'setInner' && el === hand && !el.querySelector(`[${ID}]`) && !/data-marble-id/.test(op.html) && op.html === el.innerHTML)) return false;
    waitingAt.add(op.id);
    return keep();
  }

  // The host's correction to something in hand: the words somebody is writing are
  // theirs until they stop.
  function fixWaits(fix) {
    if (!together.shows || !(waitingAt.size || asides.size)) return false;
    const el = byId(fix.id);
    if (!el) return true;
    return [...waitingAt, ...asides].some((id) => { const x = byId(id); return x && (x.contains(el) || el.contains(x)); });
  }
  function stayOnSide(id) {
    const el = byId(id), hand = inHand();
    if (!together.shows || !hand || !el || !(el === hand || el.contains(hand))) return;
    asides.add(id);
    // What is typed next goes on with their side of it.
    for (const [i, op] of queue.entries()) if (op.id === id && (op.type === 'setText' || op.type === 'setInner') && !op.side) queue[i] = { ...op, side: true };
    reportWaiting();
  }

  let waitTimer = null;
  function reportWaiting() {
    const list = [...waitingAt].filter((id) => byId(id)).map((id) => {
      const about = [...waiting.values()].filter(({ entry, at }) => at.some((i) => entry.ops[i].id === id));
      const last = about.at(-1)?.entry;
      return { id, who: last?.who ?? null, by: last?.by ?? null, client: last?.client ?? null, vs: about.map(({ entry }) => entry.v), ops: about.flatMap(({ entry, at }) => at.map((i) => entry.ops[i])) };
    });
    document.dispatchEvent(new CustomEvent('marble:waiting', { detail: { waiting: list, writing: [...asides] } }));
    clearInterval(waitTimer);
    if (!waiting.size && !asides.size) return;
    // Let in half a second after the person has left it.
    let left = 0;
    waitTimer = setInterval(() => {
      const hand = inHand();
      const busy = [...waitingAt, ...asides].some((id) => { const el = byId(id); return el && hand && (el.contains(hand) || hand === el); });
      if (busy) left = 0;
      else if ((left += 100) >= 500) showWaiting();
    }, 100);
  }
  async function showWaiting() {
    clearInterval(waitTimer);
    if (!waiting.size && !asides.size && !waitingAt.size) return;
    await flush();
    letIn = true;
    waitingAt.clear();
    asides.clear();
    resetDue = true;
    await kick();
    document.dispatchEvent(new CustomEvent('marble:waiting', { detail: { waiting: [], writing: [] } }));
  }

  // ---- the line somebody is on

  // Something landed above, and the line a person is on stays at the height it
  // was. What cannot be made up by scrolling (there is nothing left to scroll) is
  // said as `marble:shifted`, for a page that wants to make room.
  const scrollerOf = (el) => {
    for (let n = el?.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n;
    }
    return document.scrollingElement ?? document.documentElement;
  };
  function lineOf() {
    const hand = pressed?.isConnected ? pressed : writes(document.activeElement) ? document.activeElement : null;
    if (hand) {
      const at = () => {
        if (hand.isContentEditable && hand === document.activeElement) {
          const sel = getSelection();
          const r = sel?.rangeCount && hand.contains(sel.focusNode) ? sel.getRangeAt(0).getBoundingClientRect() : null;
          if (r && r.height) return r.top;
        }
        return hand.getBoundingClientRect().top;
      };
      const top = at();
      return top >= -50 && top <= innerHeight + 50 ? { el: hand, at, top, held: true } : null;
    }
    // Somebody reading, once they have scrolled: the first thing they can see all
    // of. At the top of the page what is new belongs in view.
    const page = document.scrollingElement;
    if (!page || page.scrollTop <= 0) return null;
    for (const y of [0.3, 0.15, 0.5, 0.7]) {
      const el = document.elementFromPoint(innerWidth / 2, innerHeight * y)?.closest?.(`[${ID}]`);
      if (el && el !== document.body && el.getBoundingClientRect().height < innerHeight * 0.8) return { el, at: () => el.getBoundingClientRect().top, top: el.getBoundingClientRect().top, held: false };
    }
    return null;
  }
  function steady(change) {
    if (!together.shows) return change();
    let line = null;
    try { line = lineOf(); } catch { /* nothing to hold still */ }
    const result = change();
    if (!line?.el.isConnected) return result;
    const by = line.at() - line.top;
    if (Math.abs(by) < 0.5) return result;
    const scroller = scrollerOf(line.el), page = document.scrollingElement;
    const before = scroller.scrollTop;
    scroller.scrollTo({ top: before + by, behavior: 'instant' });
    if (Math.abs(line.at() - line.top) >= 1 && scroller !== page) page.scrollTo({ top: page.scrollTop + line.at() - line.top, behavior: 'instant' });
    const rest = line.at() - line.top;
    if (line.held && Math.abs(rest) >= 1) document.dispatchEvent(new CustomEvent('marble:shifted', { detail: { by: rest, el: line.el, top: line.top, at: line.at } }));
    return result;
  }

  // ---- versions of your own, and parts somebody holds

  let state = { areas: [], drafts: [] };
  const mineNow = () => state.drafts.find((d) => d.mine) ?? null;

  function goTo(key) {
    if (!key || key === aim) return;
    aim = key;
    resetDue = true;
    kick();
  }
  // The page shows the other copy now, and listens to that one.
  function arrived(key) {
    const was = shown;
    shown = key;
    inbox.clear();
    waitingAt.clear();
    if (key === APP && location.pathname === hrefFor(was)) try { history.replaceState(history.state, '', hrefFor(APP) + location.search + location.hash); } catch { /* a frame without one */ }
    // After this read's number is known.
    queueMicrotask(() => { listen(); sayTogether(); reportWaiting(); });
  }

  function heardTogether(said) {
    state = { areas: said.areas ?? [], drafts: said.drafts ?? [] };
    // Another tab of theirs, or their phone, is in the same version.
    const d = mineNow();
    goTo(d ? d.key : APP);
    if (d && d.key === aim && shown === aim) offerSoon();
    sayTogether();
  }
  const publicState = () => ({ areas: state.areas.map((x) => ({ ...x })), drafts: state.drafts.map((x) => ({ ...x })), own: shown === APP ? null : state.drafts.find((d) => d.key === shown) ?? null, who });
  const sayTogether = () => document.dispatchEvent(new CustomEvent('marble:together', { detail: publicState() }));

  // What somebody changed in a held part is offered when they have left it, or
  // stopped for a moment.
  let offerTimer = null;
  function offerSoon() {
    clearTimeout(offerTimer);
    const d = mineNow();
    if (!d || d.kind !== 'area' || d.offered || d.kept || d.left || !d.n || shown !== d.key) return;
    const check = () => {
      const now = mineNow();
      if (!now || now.offered || now.kept || now.left) return;
      const el = document.activeElement?.closest?.(`[${ID}]`);
      const inside = el && writes(document.activeElement) && state.areas.some((a) => !a.mine && a.ids.some((id) => byId(id)?.contains(el)));
      const quiet = Date.now() - lastPushed;
      if (pending() || quiet < (inside ? TUNE.offerStill ?? 2600 : TUNE.offerLeft ?? 900)) { offerTimer = setTimeout(check, 200); return; }
      ask('offer', { draft: now.id }).catch(() => {});
    };
    offerTimer = setTimeout(check, 200);
  }

  async function ask(what, more = {}) {
    if (!TOGETHER) throw new Error('this host has one copy of a document, which everyone shares');
    await flush();
    const res = await fetch(`/together?app=${encodeURIComponent(APP)}&client=${CLIENT}${signed()}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ do: what, ...more }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'the host could not do that');
    return body;
  }
  const idsOf = (list) => [list].flat().map((x) => (typeof x === 'string' ? x : idOf(x))).filter(Boolean);
  const mineId = () => mineNow()?.id ?? null;
  const settledAt = async (key) => { goTo(key); await kick(); };

  const together = {
    // A page that can show two answers to one question sets this, and is then
    // given both (data-marble-both), told what waits, and kept steady.
    shows: false,
    get available() { return TOGETHER; },
    get state() { return publicState(); },
    get who() { return who; },
    name(text) {
      who = String(text ?? '').trim().slice(0, 40) || null;
      try { if (who) localStorage.setItem('marble:who', who); else localStorage.removeItem('marble:who'); } catch { /* for this visit */ }
      sayTogether();
    },
    // "Only me": changes from here on are this person's, until shared or dropped.
    async keepMine() { const { draft: d } = await ask('keep mine'); await settledAt(d.key); return publicState().own; },
    async share() { const r = await ask('share', { draft: mineId() }); if (!r.offered) await settledAt(APP); return r; },
    async drop() { await ask('drop', { draft: mineId() }); await settledAt(APP); },
    offer: () => ask('offer', { draft: mineId() }),
    withdraw: () => ask('withdraw', { draft: mineId() }),
    // "I am working on this".
    async hold(what, { label = null } = {}) { await ensureIds([what].flat().filter((x) => x?.nodeType === 1 && !idOf(x))); return ask('hold', { ids: idsOf(what), label }); },
    letGo: () => ask('let go'),
    // Somebody's version, offered to whoever holds the part.
    async see(id, { pieces = null } = {}) {
      await flush();
      const res = await fetch(`/together?app=${encodeURIComponent(APP)}${signed()}&draft=${encodeURIComponent(id)}${pieces ? `&pieces=${pieces.map(encodeURIComponent).join(',')}` : ''}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('that version could not be read');
      return res.json();
    },
    // The document as everybody has it, from inside a version of your own.
    async everyone() {
      const res = await fetch(`/source?app=${encodeURIComponent(APP)}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('the document could not be read');
      return res.text();
    },
    take: (id, { pieces = null } = {}) => ask('take', { draft: id, ...(pieces ? { pieces } : {}) }),
    leave: (id) => ask('leave', { draft: id }),
    // New versions of what is in hand here: [{ id, who, by, ops }].
    get waiting() { return [...waitingAt]; },
    show: showWaiting,
    // Say it all again, for a page that starts listening late.
    tell() { sayTogether(); reportWaiting(); },
  };

  // ------------------------------------------------------------- merging text

  // Two people typing in one paragraph at once. When someone else's text for an
  // element arrives while this page still has typing in it that the host has not
  // taken, neither side's characters may vanish from the screen: the two are
  // merged three ways, against the text the page last knew the document to hold
  // for that element. The host merges the same way when the typing reaches it,
  // and its answer settles anything this got differently.
  //
  // mergeText(base, ours, theirs) → { text, clean } is the host's own character
  // level merge: changes to different places both apply, two insertions at one
  // place both apply (theirs first), and an overlap keeps ours there with clean
  // false, so what the person typed stays on screen while the host decides.
  // mergeText:begin
  // Inlined from @bdhmin/marble server/merge-text.js, byte for byte but for its
  // `export`s, so the page merges exactly as the host does
  // (test/sync-versions.test.js fails if the two drift apart).
  // Character-level three-way merge for the words of one element.
  //
  // Two people typing in the same paragraph is the common conflict, and almost
  // always it is not a conflict at all: one fixed a word near the start, the other
  // added a sentence at the end. A merge that works per character keeps both, and
  // only a genuine overlap — both changed the same characters, differently — is
  // left for a person to settle.
  //
  // This file has no imports and touches nothing outside itself, so the page's
  // carrier can inline it as it is (runtime/marble.js merges remote words into
  // local unsent typing with the same function the host settles them with).
  //
  //   mergeText(base, ours, theirs, run, theirRun) → { text, clean, run, theirRun }
  //   diffText(a, b) → [[aStart, aEnd, bStart, bEnd], …]
  //
  // `ours` and `theirs` are each diffed against `base`. A diff of characters alone
  // lines up whatever letters it can ("one" → "zero one" keeps the "o" of "zero"),
  // two sides that made the same change then disagree about where it was, and
  // two sides that rewrote one word interleave their letters. So the diff is over
  // words, runs of spaces, and single other characters (each CJK character is a
  // word of its own), with Myers' O(ND) diff in linear space; a run of words that
  // changed is one change, trimmed character by character to where its text
  // really differs from the base (so one side's suffix and the other's prefix on
  // the same word still merge); and a pure insertion or deletion is slid to the
  // best word boundary its context allows. No surrogate pair is ever split.
  //
  // The two sides' changes are then laid side by side in base coordinates:
  //   - changes to disjoint ranges both apply;
  //   - an insertion at the end of the other's change is disjoint; one at its
  //     start overlaps it (which comes first is not knowable); changes that only
  //     touch overlap when they touch inside a word;
  //   - two insertions at the same point both apply, theirs first, then ours
  //     (once, if they inserted the same text and neither is being typed), and
  //     that is clean;
  //   - the same change made on both sides applies once;
  //   - anything else is an overlap: `clean` is false and `text` takes ours for
  //     the overlapping region (theirs everywhere else), so a caller that cannot
  //     fork still gets a deterministic answer.
  // `run` is [start, end] in `ours`: the unbroken typing its writer is in the
  // middle of, which ends at the caret. It says two things a diff cannot see:
  // where among equal letters something was typed, and that an insertion goes on
  // with what was typed there before. What goes on comes first, so nobody's word
  // is parted by somebody else's. `theirRun` is the same for the other side, and
  // the ones that come back are where each is in the merged text.
  //
  // The diff is bounded: past a fixed amount of work (counted, not timed, so the
  // answer is the same on every machine) the unmatched middle of a range is one
  // replacement, which can only make a merge less clean, never wrong.

  const WORK = 10_000_000;


  const isLow = (c) => c >= 0xdc00 && c <= 0xdfff;
  const isSpace = (c) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12;
  const isWord = (c) =>
    (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || (c > 127 && c !== 160);
  // Scripts written without spaces: each character is a word.
  const isIdeo = (c) =>
    (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7af) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xffef);

  // ------------------------------------------------------------ Myers

  // Hunks [aLo, aHi, bLo, bHi] turning sequence A into B (arrays of numbers).
  function diffSeq(A, aLo, aHi, B, bLo, bHi, out, ctx) {
    while (aLo < aHi && bLo < bHi && A[aLo] === B[bLo]) {
      aLo++;
      bLo++;
    }
    while (aLo < aHi && bLo < bHi && A[aHi - 1] === B[bHi - 1]) {
      aHi--;
      bHi--;
    }
    if (aLo === aHi && bLo === bHi) return;
    if (aLo === aHi || bLo === bHi) {
      out.push([aLo, aHi, bLo, bHi]);
      return;
    }
    const mid = ctx.work > WORK ? null : bisect(A, aLo, aHi, B, bLo, bHi, ctx);
    if (!mid) {
      out.push([aLo, aHi, bLo, bHi]);
      return;
    }
    const [x, y] = mid;
    diffSeq(A, aLo, aLo + x, B, bLo, bLo + y, out, ctx);
    diffSeq(A, aLo + x, aHi, B, bLo + y, bHi, out, ctx);
  }

  // Myers' middle snake: a point (x, y) on an optimal path through the middle,
  // or null when the ranges share nothing worth finding (or the work ran out).
  function bisect(A, aLo, aHi, B, bLo, bHi, ctx) {
    const n = aHi - aLo;
    const m = bHi - bLo;
    const maxD = Math.ceil((n + m) / 2);
    const off = maxD;
    const len = 2 * maxD + 2;
    const v1 = new Int32Array(len).fill(-1);
    const v2 = new Int32Array(len).fill(-1);
    v1[off + 1] = 0;
    v2[off + 1] = 0;
    const delta = n - m;
    const front = delta % 2 !== 0;
    let k1start = 0;
    let k1end = 0;
    let k2start = 0;
    let k2end = 0;
    for (let d = 0; d < maxD; d++) {
      ctx.work += 2 * d + 2;
      if (ctx.work > WORK) return null;
      for (let k1 = -d + k1start; k1 <= d - k1end; k1 += 2) {
        const i = off + k1;
        let x1 = k1 === -d || (k1 !== d && v1[i - 1] < v1[i + 1]) ? v1[i + 1] : v1[i - 1] + 1;
        let y1 = x1 - k1;
        while (x1 < n && y1 < m && A[aLo + x1] === B[bLo + y1]) {
          x1++;
          y1++;
        }
        v1[i] = x1;
        if (x1 > n) k1end += 2;
        else if (y1 > m) k1start += 2;
        else if (front) {
          const j = off + delta - k1;
          if (j >= 0 && j < len && v2[j] !== -1 && x1 >= n - v2[j]) return [x1, y1];
        }
      }
      for (let k2 = -d + k2start; k2 <= d - k2end; k2 += 2) {
        const j = off + k2;
        let x2 = k2 === -d || (k2 !== d && v2[j - 1] < v2[j + 1]) ? v2[j + 1] : v2[j - 1] + 1;
        let y2 = x2 - k2;
        while (x2 < n && y2 < m && A[aHi - 1 - x2] === B[bHi - 1 - y2]) {
          x2++;
          y2++;
        }
        v2[j] = x2;
        if (x2 > n) k2end += 2;
        else if (y2 > m) k2start += 2;
        else if (!front) {
          const i = off + delta - k2;
          if (i >= 0 && i < len && v1[i] !== -1) {
            const x1 = v1[i];
            const y1 = x1 - (i - off);
            if (x1 >= n - x2) return [x1, y1];
          }
        }
      }
    }
    return null;
  }

  // ------------------------------------------------------------ the diff

  // Words, runs of spaces, and single other characters, as [start offsets…].
  function tokenStarts(s) {
    const starts = [];
    let i = 0;
    while (i < s.length) {
      starts.push(i);
      const c = s.charCodeAt(i);
      if (isIdeo(c)) i++;
      else if (isWord(c)) while (i < s.length && isWord(s.charCodeAt(i)) && !isIdeo(s.charCodeAt(i))) i++;
      else if (isSpace(c)) while (i < s.length && isSpace(s.charCodeAt(i))) i++;
      else i += isLow(s.charCodeAt(i + 1)) ? 2 : 1;
    }
    starts.push(s.length);
    return starts;
  }

  // Where a[as, ae) is in b[bs, be) with the edge of a word on the same side in
  // both, counted from bs; or -1. Letters alone are found anywhere.
  function whole(a, as, ae, b, bs, be) {
    const was = a.slice(as, ae);
    const now = b.slice(bs, be);
    const edge = (s, at) => at <= 0 || at >= s.length || isWord(s.charCodeAt(at - 1)) !== isWord(s.charCodeAt(at));
    const [starts, ends] = [edge(a, as), edge(a, ae)];
    for (let at = now.indexOf(was); at >= 0; at = now.indexOf(was, at + 1)) {
      if ((starts && edge(b, bs + at)) || (ends && edge(b, bs + at + was.length))) return at;
    }
    return -1;
  }

  // Hunks turning `a` into `b`: [aStart, aEnd, bStart, bEnd], in order, disjoint.
  // `caret`, when known, is where in `b` the last thing typed ends. `kept` is
  // given the stretches of `a` found again in the middle of a change; without it
  // (null) a change is not looked into.
  function diffText(a, b, caret = -1, kept = []) {
    a = String(a);
    b = String(b);
    const ctx = { work: 0 };

    // Words first.
    const sa = tokenStarts(a);
    const sb = tokenStarts(b);
    const ids = new Map();
    const idsOf = (s, starts) => {
      const out = new Array(starts.length - 1);
      for (let i = 0; i + 1 < starts.length; i++) {
        const t = s.slice(starts[i], starts[i + 1]);
        let id = ids.get(t);
        if (id === undefined) ids.set(t, (id = ids.size));
        out[i] = id;
      }
      return out;
    };
    const ta = idsOf(a, sa);
    const tb = idsOf(b, sb);
    const coarse = [];
    diffSeq(ta, 0, ta.length, tb, 0, tb.length, coarse, ctx);

    // A word that is still whole inside what replaced it ("Rent" → "to Rents") was
    // added to on either side, and so was not replaced.
    const hunks = [];
    for (const [ts, te, us, ue] of coarse) {
      let [as, ae, bs, be] = [sa[ts], sa[te], sb[us], sb[ue]];
      while (as < ae && bs < be && a.charCodeAt(as) === b.charCodeAt(bs)) {
        as++;
        bs++;
      }
      while (ae > as && be > bs && a.charCodeAt(ae - 1) === b.charCodeAt(be - 1)) {
        ae--;
        be--;
      }
      const was = a.slice(as, ae);
      const now = b.slice(bs, be);
      const at = kept && was.length > 1 && now.length > was.length ? whole(a, as, ae, b, bs, be) : -1;
      const cut = kept && now.length > 1 && was.length > now.length ? whole(b, bs, be, a, as, ae) : -1;
      if (at >= 0) kept.push([as, ae]);
      if (cut >= 0) kept.push([as + cut, as + cut + now.length]);
      if (at >= 0) hunks.push([as, as, bs, bs + at], [ae, ae, bs + at + was.length, be]);
      else if (cut >= 0) hunks.push([as, as + cut, bs, bs], [as + cut + now.length, ae, be, be]);
      else hunks.push([as, ae, bs, be]);
    }

    // Each change trimmed to where it differs, slid to its best place, whole pairs.
    const out = [];
    for (let k = 0; k < hunks.length; k++) {
      let [as, ae, bs, be] = hunks[k];
      while (as < ae && bs < be && a.charCodeAt(as) === b.charCodeAt(bs)) {
        as++;
        bs++;
      }
      while (ae > as && be > bs && a.charCodeAt(ae - 1) === b.charCodeAt(be - 1)) {
        ae--;
        be--;
      }
      if (as === ae && bs === be) continue;
      const lo = out.length ? out[out.length - 1][1] : 0;
      const hi = k + 1 < hunks.length ? hunks[k + 1][0] : a.length;
      if (as === ae || bs === be) [as, ae, bs, be] = slide(a, b, as, ae, bs, be, lo, hi, caret);
      while (as > lo && bs > 0 && (isLow(a.charCodeAt(as)) || isLow(b.charCodeAt(bs))) && a.charCodeAt(as - 1) === b.charCodeAt(bs - 1)) {
        as--;
        bs--;
      }
      while (ae < a.length && be < b.length && (isLow(a.charCodeAt(ae)) || isLow(b.charCodeAt(be))) && a.charCodeAt(ae) === b.charCodeAt(be)) {
        ae++;
        be++;
      }
      const last = out[out.length - 1];
      if (last && last[1] >= as) {
        last[1] = Math.max(last[1], ae);
        last[3] = Math.max(last[3], be);
      } else out.push([as, ae, bs, be]);
    }
    return out;
  }

  // How good a place the boundary between characters x and y is for an edge of
  // a change: the ends of the text, a line break, a space, a word edge, anywhere.
  function edgeScore(x, y) {
    if (Number.isNaN(x) || Number.isNaN(y)) return 6;
    if (x === 10 || y === 10) return 5;
    if (isSpace(x) || isSpace(y)) return 4;
    if (isWord(x) !== isWord(y)) return 3;
    return 0;
  }

  // A pure insertion (as === ae) or deletion (bs === be) can sit anywhere its
  // text repeats around it; put it where its edges score best, leftmost on a tie,
  // never past the change before it (`lo`) or the one after it (`hi`). Where the
  // caret is known, an insertion that can end there was typed there.
  function slide(a, b, as, ae, bs, be, lo, hi, caret) {
    const ins = as === ae;
    const left = () => (ins ? a.charCodeAt(as - 1) === b.charCodeAt(be - 1) : a.charCodeAt(as - 1) === a.charCodeAt(ae - 1));
    const right = () => (ins ? a.charCodeAt(as) === b.charCodeAt(bs) : a.charCodeAt(as) === a.charCodeAt(ae));
    while (as > lo && bs > 0 && left()) {
      as--;
      ae--;
      bs--;
      be--;
    }
    let best = [as, ae, bs, be];
    let bestScore = -1;
    for (;;) {
      const split = isLow(a.charCodeAt(as)) || (ins ? isLow(b.charCodeAt(bs)) || isLow(b.charCodeAt(be)) : isLow(a.charCodeAt(ae)));
      const score = split
        ? -1
        : ins
          ? edgeScore(a.charCodeAt(as - 1), b.charCodeAt(bs)) + edgeScore(b.charCodeAt(be - 1), a.charCodeAt(as))
          : edgeScore(a.charCodeAt(as - 1), a.charCodeAt(as)) + edgeScore(a.charCodeAt(ae - 1), a.charCodeAt(ae));
      if (ins && be === caret && !split) return [as, ae, bs, be];
      if (score > bestScore) {
        bestScore = score;
        best = [as, ae, bs, be];
      }
      if (!(ae < hi && right())) break;
      as++;
      ae++;
      bs++;
      be++;
    }
    return best;
  }

  // ------------------------------------------------------------ the merge

  // Where somebody was typing says exactly what they did: one stretch, ending at
  // the caret. Null when more than that differs.
  function stretch(base, other, run) {
    const caret = run[1];
    const k = base.length - (other.length - caret);
    if (k < 0 || caret > other.length || base.slice(k) !== other.slice(caret)) return null;
    let s = 0;
    while (s < k && s < caret && base.charCodeAt(s) === other.charCodeAt(s)) s++;
    if (s < run[0] && s !== k && s !== caret) return null;
    return s === k && s === caret ? [] : [[s, k, s, caret]];
  }

  // Changes of `side` against base, as [start, end, text, side, where in `other`].
  function hunks(base, other, side, run, kept) {
    return ((run && stretch(base, other, run)) ?? diffText(base, other, run ? run[1] : -1, kept)).map(([as, ae, bs, be]) => [as, ae, other.slice(bs, be), side, bs]);
  }

  function mergeText(base, ours, theirs, run = null, theirRun = null) {
    base = String(base ?? '');
    ours = String(ours ?? '');
    theirs = String(theirs ?? '');
    // Two people who begin with the same letters have each typed them.
    if (ours === theirs && !run) return { text: ours, clean: true, ...(run && { run }) };
    if (base === theirs) return { text: ours, clean: true, ...(run && { run }) };
    if (base === ours && !run) return { text: theirs, clean: true, ...(theirRun && { theirRun }) };

    // What one side added on both sides of stands only while the other left it
    // whole: a word they changed the inside of was written over after all.
    const [keptT, keptO] = [[], []];
    let hisHunks = hunks(base, theirs, 1, theirRun, keptT);
    let myHunks = hunks(base, ours, 0, run, keptO);
    const into = (list, kept) => kept.some(([s, e]) => list.some((h) => h[0] < e && h[1] > s));
    if (into(myHunks, keptT)) hisHunks = hunks(base, theirs, 1, theirRun, null);
    if (into(hisHunks, keptO)) myHunks = hunks(base, ours, 0, run, null);

    // By start; insertions before ranges at the same start; theirs first.
    const all = [...hisHunks, ...myHunks].sort(
      (x, y) => x[0] - y[0] || (x[1] - x[0]) - (y[1] - y[0]) || y[3] - x[3],
    );

    const parts = [];
    let out = 0;
    let pos = 0;
    let clean = true;
    // Where each stretch of either side came to: [from, to, where, whether typed].
    const came = [[], []];
    const ahead = [0, 0]; // how much longer each is than the base, up to here
    const put = (s) => {
      parts.push(s);
      out += s.length;
    };
    const still = (from, to) => {
      for (const k of [0, 1]) came[k].push([from + ahead[k], to + ahead[k], out, false]);
      put(base.slice(from, to));
    };
    const place = (h) => {
      came[h[3]].push([h[4], h[4] + h[2].length, out, true]);
      ahead[h[3]] = h[4] + h[2].length - h[1];
      put(h[2]);
    };
    for (let i = 0; i < all.length; ) {
      const start = all[i][0];
      let end = all[i][1];
      let j = i + 1;
      // Overlapping; or anything starting where a group of insertions sits; or
      // touching inside a word (which would splice two edits into one word).
      const midWord = (at) => at > 0 && at < base.length && isWord(base.charCodeAt(at - 1)) && isWord(base.charCodeAt(at));
      while (
        j < all.length &&
        (all[j][0] < end || (end === start && all[j][0] === start) || (all[j][0] === end && midWord(end) && !(end === start && all[j][1] === end)))
      ) {
        end = Math.max(end, all[j][1]);
        j++;
      }
      const group = all.slice(i, j);
      still(pos, start);
      pos = end;
      i = j;

      const mine = group.filter((h) => h[3] === 0);
      const yours = group.filter((h) => h[3] === 1);
      if (!mine.length || !yours.length) {
        for (const h of group) place(h);
        continue;
      }
      if (group.every((h) => h[0] === start && h[1] === start)) {
        // Insertions at one point: theirs, then ours, unless ours goes on with
        // what is already there.
        const t = yours.map((h) => h[2]).join('');
        const first = run && run[0] < mine[0][4];
        const once = !run && !theirRun && t === mine.map((h) => h[2]).join('');
        if (!first && !once) yours.forEach(place);
        mine.forEach(place);
        if (first) yours.forEach(place);
        continue;
      }
      // Typing that has just been written over ("a" taken back for "b", the space a
      // browser puts behind a word turning into the next letter), and something put
      // in where that typing began: what was put in stands before it.
      const [over, added] = group[0][3] === 0 ? [yours, mine] : [mine, yours];
      const typed = over === mine ? run : theirRun;
      if (typed && over.length === 1 && over[0][0] === start && over[0][4] >= typed[0] && added.every((h) => h[0] === start && h[1] === start)) {
        added.forEach(place);
        place(over[0]);
        continue;
      }
      const same =
        mine.length === yours.length &&
        mine.every((h, k) => h[0] === yours[k][0] && h[1] === yours[k][1] && h[2] === yours[k][2]);
      if (same) {
        mine.forEach(place);
        ahead[1] = ahead[0];
        continue;
      }
      // An overlap: ours for this region.
      clean = false;
      let at = start;
      for (const h of mine) {
        still(at, h[0]);
        place(h);
        at = h[1];
      }
      still(at, end);
      ahead[1] = yours.at(-1)[4] + yours.at(-1)[2].length - yours.at(-1)[1];
    }
    still(pos, base.length);
    const where = (k, r) => [spot(came[k], r[0], 0), spot(came[k], r[1], 1)];
    return { text: parts.join(''), clean, ...(run && { run: where(0, run) }), ...(theirRun && { theirRun: where(1, theirRun) }) };
  }

  // Where a place in one side is now. The two ends of a run hold on to what is in
  // it: what came in beside it stays outside.
  function spot(came, at, end) {
    const here = came.filter(([from, to]) => from <= at && at <= to);
    const c = here.find((x) => x[3] && x[end] === at) ?? (end ? here.find((x) => x[0] < at) : here.findLast((x) => x[1] > at)) ?? here[0];
    return c ? c[2] + at - c[0] : at;
  }

  // One side's changes, in order and each on the last, met by several of the
  // other's: `chain` is [{ before, after, run }] on what `text` was made on, and
  // comes back as the same changes on `text`, with `text` as all of them leave it.
  function mergeOver(chain, text, run = null) {
    const next = [];
    let clean = true;
    for (const w of chain) {
      const m = mergeText(w.before, text, w.after, run, w.run ?? null);
      clean &&= m.clean;
      next.push({ before: text, after: m.text, run: m.theirRun ?? null });
      ({ text, run = null } = m);
    }
    return { text, clean, chain: next, ...(run && { run }) };
  }

  // Where `offset` in `from` lands in `to`: unchanged before a change, shifted by
  // it after, and at the end of the new text when it was inside a replaced range.
  // Words put exactly there go after it: whoever is there goes on with their own.
  function mapOffset(from, to, offset) {
    if (to.startsWith(from.slice(0, offset))) return offset;
    let shift = 0;
    for (const [as, ae, , be] of diffText(from, to)) {
      if (offset <= as) break;
      if (offset >= ae) {
        shift = be - ae;
        continue;
      }
      return be;
    }
    return offset + shift;
  }
  // mergeText:end

  // ------------------------------------------------------ one connection per tab

  // Every stream a page opens (its document, the drive, an agent) used to be an
  // EventSource of its own, and a browser allows six connections to a host: a
  // few streams and the page's saves queue behind each other. So every stream of
  // a tab rides one WebSocket at /sync/ws. Each `marble.stream(url)` is a
  // subscription on it, served by the host's ordinary SSE handler for that URL;
  // the object handed back behaves like the EventSource it replaces.
  //
  // Where the socket cannot open (in 3 s, or 3 times running) each stream falls
  // back to a native EventSource, and the socket is tried again a minute later.
  // When it drops, it comes back and every stream subscribes again after the last
  // event it saw. A tab that rests (hidden, idle, put in the back/forward cache,
  // frozen) closes it, and opens it again when it wakes.
  const stream = (() => {
    const OPEN_WITHIN = TUNE.wsOpenTimeout ?? 3000;
    const FAILS = 3;
    const RETRY_AFTER = TUNE.wsRetry ?? 60000;
    const PING_EVERY = TUNE.wsPing ?? 25000;
    const OFF_KEY = 'marble:sync-ws-off';
    // The host speaks the socket when it numbers its documents (the version
    // meta), unless it says its streams are plain events; one that does not is
    // spared the attempts.
    const canMux = () =>
      typeof WebSocket === 'function' && TUNE.ws !== false && (TUNE.ws === true || (VERSIONED_AT_LOAD && versionMeta.dataset.marbleStreams !== 'events'));

    const live = new Set();
    const subs = new Map();
    let socket = null;
    let opened = false;
    let openedAt = 0;
    let lastHeard = 0;
    let failures = 0;
    let fallback = false;
    let resting = null;
    let seq = 0;
    let openTimer = null;
    let pingTimer = null;
    let againTimer = null;
    let probeTimer = null;
    let sockets = 0;

    try {
      const off = Number(sessionStorage.getItem(OFF_KEY));
      if (off > Date.now()) fallback = true;
    } catch {
      // No session storage: try the socket.
    }

    class MarbleStream extends EventTarget {
      constructor(url, options = {}) {
        super();
        const at = new URL(url, location.href);
        this.url = at.href;
        this.withCredentials = Boolean(options.withCredentials);
        this.lastEventId = options.lastEventId != null ? String(options.lastEventId) : '';
        this.readyState = 0;
        this.onopen = null;
        this.onmessage = null;
        this.onerror = null;
        this._same = at.origin === location.origin;
        // How a fresh EventSource is told where to resume, since it cannot send
        // Last-Event-ID itself: a query parameter, `since` unless said otherwise.
        this._resume = options.resumeParam === undefined ? 'since' : options.resumeParam;
        this._types = new Set(['open', 'message', 'error']);
        this._relay = (event) => this._fromNative(event);
        this._sub = null;
        this._native = null;
        this._closed = false;
        this._failed = false;
        this._woke = false;
        live.add(this);
        attach(this);
      }

      addEventListener(type, listener, options) {
        super.addEventListener(type, listener, options);
        if (!this._types.has(type)) {
          this._types.add(type);
          this._native?.addEventListener(type, this._relay);
        }
      }

      close() {
        if (this._closed) return;
        this._closed = true;
        this.readyState = 2;
        live.delete(this);
        detach(this);
      }

      _emit(type, data) {
        if (this._closed) return;
        const event =
          type === 'open' || type === 'error'
            ? new Event(type)
            : new MessageEvent(type, { data, lastEventId: this.lastEventId, origin: location.origin });
        this.dispatchEvent(event);
        const handler = (type === 'open' || type === 'error' || type === 'message') && this[`on${type}`];
        if (typeof handler === 'function') handler.call(this, event);
      }

      _opened() {
        this.readyState = 1;
        this._failed = false;
        this._emit('open');
        // Woken with nothing to resume from: say the document or folder changed,
        // the way the host would have, so the page reads what it missed.
        if (this._woke) {
          this._woke = false;
          if (!this.lastEventId) {
            if (this._types.has('changed')) this._emit('changed', '{}');
            else this._emit('message', 'changed');
          }
        }
      }

      _fromNative(event) {
        if (event.target !== this._native) return;
        if (event.type === 'open') return this._opened();
        if (event.type === 'error') {
          if (this._native.readyState === 2) {
            // Closed as it is let go: a refused EventSource is over already,
            // but one a drive's tab-rest stands in for would otherwise be
            // opened again when the tab is next used, by nobody listening.
            this._native.close();
            this._native = null;
            this._failed = true;
            this.readyState = 2;
          } else {
            this.readyState = 0;
          }
          return this._emit('error');
        }
        if (event.lastEventId) this.lastEventId = event.lastEventId;
        this._emit(event.type, event.data);
      }
    }
    MarbleStream.CONNECTING = MarbleStream.prototype.CONNECTING = 0;
    MarbleStream.OPEN = MarbleStream.prototype.OPEN = 1;
    MarbleStream.CLOSED = MarbleStream.prototype.CLOSED = 2;

    const send = (frame) => {
      if (!opened) return;
      try {
        socket.send(JSON.stringify(frame));
      } catch {
        // A socket that is going away; its close says so.
      }
    };

    function attach(s) {
      if (s._closed || resting) return;
      if (!s._same || !canMux() || fallback) return openNative(s);
      if (opened) return subscribe(s);
      connect();
    }

    function detach(s) {
      if (s._sub) {
        send({ t: 'unsub', id: s._sub });
        subs.delete(s._sub);
        s._sub = null;
      }
      if (s._native) {
        s._native.close();
        s._native = null;
      }
    }

    function subscribe(s) {
      if (s._sub || s._closed) return;
      s._sub = `s${(++seq).toString(36)}`;
      subs.set(s._sub, s);
      const at = new URL(s.url);
      send({ t: 'sub', id: s._sub, url: at.pathname + at.search, ...(s.lastEventId ? { lastEventId: s.lastEventId } : {}) });
    }

    function openNative(s) {
      const Native = window.EventSource;
      if (typeof Native !== 'function' || s._native) return;
      const at = new URL(s.url);
      if (s.lastEventId && s._resume) at.searchParams.set(s._resume, s.lastEventId);
      const native = new Native(at.href, { withCredentials: s.withCredentials });
      s._native = native;
      for (const type of s._types) native.addEventListener(type, s._relay);
    }

    function connect() {
      if (socket || resting) return;
      clearTimeout(againTimer);
      againTimer = null;
      const at = new URL('/sync/ws', location.href);
      at.protocol = at.protocol === 'https:' ? 'wss:' : 'ws:';
      const tab = window.marbleTabRest?.tab;
      if (tab) at.searchParams.set('tab', tab);
      let ws;
      try {
        ws = new WebSocket(at.href);
      } catch {
        failures = FAILS;
        return fallBack();
      }
      sockets += 1;
      socket = ws;
      opened = false;
      openTimer = setTimeout(() => {
        if (socket !== ws || opened) return;
        // Not open in time: a proxy holding the upgrade, most likely. Waiting
        // longer only keeps the page from hearing anything.
        failures = FAILS;
        drop(ws);
      }, OPEN_WITHIN);
      ws.onopen = () => {
        if (socket !== ws) return;
        clearTimeout(openTimer);
        opened = true;
        openedAt = lastHeard = Date.now();
        if (fallback) {
          // Back from a fallback: every stream moves over, after its last event.
          fallback = false;
          clearTimeout(probeTimer);
          probeTimer = null;
          try {
            sessionStorage.removeItem(OFF_KEY);
          } catch {
            // Nothing to forget.
          }
          for (const s of live) {
            if (s._same && s._native) {
              s._native.close();
              s._native = null;
            }
          }
        }
        for (const s of live) if (s._same && !s._failed) subscribe(s);
        clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (socket !== ws || !opened) return;
          // Nothing heard through two pings: the socket is gone without saying.
          if (Date.now() - lastHeard > PING_EVERY * 2 + 5000) return drop(ws);
          send({ t: 'ping' });
        }, PING_EVERY);
      };
      ws.onmessage = (event) => {
        if (socket !== ws) return;
        lastHeard = Date.now();
        let frame;
        try {
          frame = JSON.parse(event.data);
        } catch {
          return;
        }
        heard(frame);
      };
      ws.onclose = () => {
        if (socket === ws) lost();
      };
      ws.onerror = () => {
        // The close that follows says the rest.
      };
    }

    function heard(frame) {
      const s = frame?.id != null ? subs.get(frame.id) : null;
      switch (frame?.t) {
        case 'open':
          if (s) s._opened();
          return;
        case 'ev':
          if (!s) return;
          if (typeof frame.lastEventId === 'string' && frame.lastEventId) s.lastEventId = frame.lastEventId;
          s._emit(frame.event || 'message', typeof frame.data === 'string' ? frame.data : JSON.stringify(frame.data ?? ''));
          return;
        case 'err':
          // The host answered that URL with something other than a stream, which
          // an EventSource takes as final.
          if (!s) return;
          subs.delete(frame.id);
          s._sub = null;
          s._failed = true;
          s.readyState = 2;
          s._emit('error');
          return;
        case 'end':
          // The stream ended, which an EventSource answers by reconnecting.
          if (!s) return;
          subs.delete(frame.id);
          s._sub = null;
          s.readyState = 0;
          s._emit('error');
          setTimeout(() => {
            if (!s._closed && !s._sub && !s._native) attach(s);
          }, TUNE.wsResubscribe ?? 3000);
          return;
        default:
      }
    }

    function drop(ws) {
      ws.onopen = ws.onmessage = ws.onclose = null;
      try {
        ws.close();
      } catch {
        // Already gone.
      }
      if (socket === ws) lost();
    }

    function lost() {
      clearTimeout(openTimer);
      clearInterval(pingTimer);
      const wasOpen = opened;
      const brief = wasOpen && Date.now() - openedAt < 1000;
      socket = null;
      opened = false;
      const cut = [...subs.values()];
      subs.clear();
      for (const s of cut) {
        s._sub = null;
        s.readyState = 0;
        if (!resting) s._emit('error');
      }
      if (resting) return;
      if (!wasOpen || brief) failures += 1;
      else failures = 0;
      if (fallback) return probeLater();
      if (failures >= FAILS) return fallBack();
      againTimer = setTimeout(connect, wasOpen && !brief ? 250 : 300 * 2 ** (failures - 1));
    }

    function fallBack() {
      fallback = true;
      failures = 0;
      try {
        sessionStorage.setItem(OFF_KEY, String(Date.now() + RETRY_AFTER));
      } catch {
        // This page remembers on its own.
      }
      for (const s of live) if (!s._closed && !s._failed) openNative(s);
      probeLater();
    }

    function probeLater() {
      clearTimeout(probeTimer);
      probeTimer = setTimeout(() => {
        probeTimer = null;
        if (fallback && !resting && canMux() && [...live].some((s) => s._same)) connect();
        else if (fallback) probeLater();
      }, RETRY_AFTER);
    }

    // Close everything underneath, keeping every stream and where it was.
    function rest(why = 'page') {
      if (resting) return;
      resting = why;
      clearTimeout(againTimer);
      clearTimeout(probeTimer);
      if (socket) drop(socket);
      for (const s of live) {
        if (s._native) {
          s._native.close();
          s._native = null;
        }
        s.readyState = 0;
      }
    }

    // Open again, every stream after the last event it saw. Streams the host had
    // given up on are tried again too.
    function wake() {
      const was = resting;
      resting = null;
      failures = 0;
      for (const s of live) {
        if (was) s._woke = true;
        s._failed = false;
      }
      if (fallback && !probeTimer) probeLater();
      for (const s of live) if (!s._sub && !s._native) attach(s);
    }

    // Back/forward cache and frozen tabs: a page there must hold no socket.
    addEventListener('pagehide', () => rest('page'));
    addEventListener('pageshow', (event) => {
      if (event.persisted && resting === 'page') wake();
    });
    document.addEventListener('freeze', () => rest('page'));
    document.addEventListener('resume', () => {
      if (resting === 'page') wake();
    });
    addEventListener('online', () => {
      if (!resting && !socket && !fallback && [...live].some((s) => s._same && !s._sub)) connect();
    });
    // The drive's tab-rest lets a forgotten tab's connections go so its machine
    // can sleep, by closing the EventSources it wraps; a socket is not one of
    // them, so it is asked.
    addEventListener('marble:tab-woke', () => {
      if (resting === 'tab') wake();
    });
    if (window.marbleTabRest) {
      setInterval(() => {
        const asleep = Boolean(window.marbleTabRest?.resting);
        if (asleep && !resting) rest('tab');
        else if (!asleep && resting === 'tab') wake();
      }, TUNE.tabRestPoll ?? 5000);
    }

    const open = (url, options) => new MarbleStream(url, options);
    open.rest = () => rest('tab');
    open.wake = wake;
    Object.defineProperties(open, {
      // 'socket' while streams ride the WebSocket, 'eventsource' after a
      // fallback, 'resting' while closed for a rest.
      transport: { get: () => (resting ? 'resting' : fallback || !canMux() ? 'eventsource' : 'socket') },
      // How many sockets this page has opened, for anyone counting.
      sockets: { get: () => sockets },
    });
    return open;
  })();


  const restored = sessionStorage.getItem(SCROLL_KEY);
  if (restored) {
    sessionStorage.removeItem(SCROLL_KEY);
    scrollTo(0, Number(restored));
  }

  // The document's channel. A host that counts replays what this page missed
  // since the version it was served at, so nothing between the page being
  // served and the stream opening is lost.
  let skipChanged = 0;
  const onOps = (payload) => {
    skipChanged += 1;
    applyRemote(payload.ops);
    document.dispatchEvent(new CustomEvent('marble:ops', { detail: payload }));
  };
  const listen = () => {
  events?.close();
  events = stream(
    `/events?app=${encodeURIComponent(shown)}&client=${CLIENT}${signed()}`,
    version !== null ? { lastEventId: String(version) } : {},
  );
  events.addEventListener('together', (event) => {
    try { heardTogether(JSON.parse(event.data)); } catch (err) { console.error('[marble] together event:', err); }
  });
  events.addEventListener('batch', (event) => {
    lastBatchFrame = Date.now();
    let frame;
    try {
      frame = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!Number.isInteger(frame?.v)) return;
    if (version === null) resetDue = true;
    else if (frame.v > version && !inbox.get(frame.v)?.acked) {
      if (Array.isArray(frame.ops)) {
        inbox.set(frame.v, { ...frame });
      } else {
        // No ops to apply: the gap this leaves is filled by a catch-up.
        catchUpDue = true;
      }
    }
    settleStream();
    kick();
  });

  // The frames a host that does not count sends. A host that counts may send
  // them for a while too, for listeners other than this one; batch frames say
  // the same thing in order, so `ops` is ignored and `changed` only prompts a
  // look at what is new when no batch frame came with it.
  events.addEventListener('ops', (event) => {
    if (version !== null) return;
    try {
      onOps(JSON.parse(event.data));
    } catch (err) {
      console.error('[marble] ops event:', err);
      patchFromFile();
    }
  });
  // A whole-document change the host could not say as ops comes as `changed`
  // alone; some hosts name the event.
  events.addEventListener('changed', () => {
    if (version !== null) changedWhileVersioned();
  });
  events.addEventListener('presence', (event) => {
    try {
      document.dispatchEvent(new CustomEvent('marble:presence', { detail: JSON.parse(event.data) }));
    } catch {
      // A malformed presence frame is not a document change.
    }
  });
  events.onmessage = (event) => {
    if (version !== null) {
      if (event.data === 'changed') changedWhileVersioned();
      return;
    }
    if (event.data !== 'changed') {
      try {
        const payload = JSON.parse(event.data);
        if (payload?.ops) onOps(payload);
      } catch {
        // Not an ops payload and not `changed` — ignore.
      }
      return;
    }
    if (skipChanged > 0) {
      skipChanged -= 1;
      return;
    }
    patchFromFile();
  };
  };
  listen();

  // Where this person is, and whether they are looking or changing something. A
  // page that draws other people draws the second and not the first.
  let presenceTimer = null;
  let atWork = null; // the timer that ends it
  let presenceSaid = '';
  const reportPresence = () => {
    clearTimeout(presenceTimer);
    presenceTimer = setTimeout(() => {
      const id = idOf(document.activeElement?.closest?.(`[${ID}]`));
      const body = JSON.stringify({ ids: id ? [id] : [], mode: atWork ? 'write' : 'look' });
      if (body === presenceSaid) return;
      presenceSaid = body;
      fetch(`/presence?app=${encodeURIComponent(shown)}&client=${CLIENT}${signed()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      }).catch(() => {});
    }, 120);
  };
  document.addEventListener('focusin', reportPresence, true);
  document.addEventListener('beforeinput', () => {
    if (!atWork) reportPresence();
    clearTimeout(atWork);
    atWork = setTimeout(() => { atWork = null; reportPresence(); }, 4000);
  }, true);

  // ------------------------------------------------------------- the neighbours

  // A document is not the only one in the folder, and an index of them is an
  // ordinary document rather than a host screen. But it cannot fetch a listing
  // or write its own "/a/<name>" links without naming this host's routes, and
  // the same file has to open under a desktop host whose documents are files
  // and whose links are a custom scheme. So both questions cross the surface:
  // what is here, and how one is reached from here.
  const listDocs = () =>
    fetch('/docs', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []);

  const hrefFor = (name) => `/a/${encodeURIComponent(name)}`;

  // ------------------------------------------------------------ one element's past

  // The host keeps the document; what one element has been is a question about
  // it, and going back is an ordinary edit: the host says which ops do it, the
  // page applies and files them, and one undo takes them back.
  const askElement = async (target, query = '') => {
    const id = typeof target === 'string' ? target : idOf(target);
    if (!id) throw new Error('this element has no id yet, so nothing is kept about it');
    // What is waiting to be saved is part of its past too.
    await flush();
    const res = await fetch(`/element?app=${encodeURIComponent(shown)}&id=${encodeURIComponent(id)}${query}`, { cache: 'no-store' });
    if (res.status === 404 && !(res.headers.get('Content-Type') ?? '').includes('json')) throw new Error('this host does not keep the versions of one element');
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'the host could not say');
    return body;
  };
  const versions = async (target) => (await askElement(target)).versions;
  const versionAt = async (target, version) => (await askElement(target, `&sha=${version}`)).html;
  const rewind = async (target, version) => {
    const plan = await askElement(target, `&sha=${version}&plan`);
    if (!plan.ops.length) return { ...plan, changed: false };
    for (const op of plan.ops) applyOpToDom(op);
    for (const op of plan.ops) push(op);
    record({ redo: plan.ops, undo: plan.undo });
    await flush();
    return { ...plan, changed: true };
  };

  // ------------------------------------------------- the document's changes

  // One list for everybody: what a person did, what an agent did and what the
  // page's own script did, newest first. Any of them can be taken back, whoever
  // made it and however long ago, and what has been done since stays.
  const askChanges = async (query) => {
    await flush();
    const res = await fetch(`/changes?app=${encodeURIComponent(shown)}${query}`, { cache: 'no-store' });
    if (res.status === 404 && !(res.headers.get('Content-Type') ?? '').includes('json')) throw new Error('this host does not keep a list of changes');
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'the host could not say');
    return body;
  };
  const changes = async ({ of = null, limit = null } = {}) => {
    const id = of === null || typeof of === 'string' ? of : idOf(of);
    if (of !== null && !id) return [];
    return (await askChanges((id ? `&id=${encodeURIComponent(id)}` : '') + (limit ? `&limit=${limit}` : ''))).changes;
  };
  const takeBack = async (change, { plan: only = false } = {}) => {
    const vs = Array.isArray(change) ? change : change?.vs ?? [change];
    const plan = await askChanges(`&take=${vs.join(',')}`);
    if (only || plan.refused || !plan.ops.length) return { ...plan, changed: false };
    // The ops are for the document as the host has it, which this page may be a
    // moment behind.
    for (let i = 0; version !== null && version < plan.v && i < 60; i += 1) await new Promise((r) => setTimeout(r, 50));
    for (const op of plan.ops) applyOpToDom(op);
    for (const op of plan.ops) push(op, { back: plan.vs });
    record({ redo: plan.ops, undo: plan.undo });
    await flush();
    return { ...plan, changed: true };
  };

  // --------------------------------------------------- what nobody has saved

  // A page may change itself in answer to a press and file nothing: a list kept
  // in a script's own variable, a box ticked with no attribute behind it. It
  // looks saved, every light says saved, and it is gone when the tab closes. So
  // a moment after the person stops, what appeared is looked for in the file, and
  // what is not there is said: in `marble:status` (sync "unsaved") and in
  // `marble:unsaved`, with the elements and the words.
  //
  // Not everything that appears is meant to last. Left alone: what is marked
  // transient, what floats over the page (menus, dialogs, a passing message),
  // the words on buttons, and what a script had drawn before the person came to
  // it, unless what they typed is in it.
  const unsaved = [];
  const suspects = new Map(); // element whose content changed → { added: Set, removed: [] }
  const typedWords = new Set();
  const ticked = new Set();
  const lately = new Map(); // id → when an op last said what is in it
  const valued = new Map(); // id → when an op last gave it a value
  let lookTimer = null;
  let lookAgain = 0;
  function touchedLately(op) {
    const t = performance.now();
    if (op.type === 'setText' || op.type === 'setInner') lately.set(op.id, t);
    if (op.type === 'setAttr') valued.set(op.id, t);
    if (op.html && op.html.length < 100_000) for (const m of op.html.matchAll(/data-marble-id="([^"]+)"/g)) lately.set(m[1], t);
    for (const map of [lately, valued]) if (map.size > 5000) for (const [id, at] of map) if (t - at > 30_000) map.delete(id);
  }
  const wordsIn = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const kept = (el, map = lately) => {
    for (let n = el; n; n = n.parentElement) if (performance.now() - (map.get(idOf(n)) ?? -Infinity) < 30_000) return true;
    return false;
  };
  const stillUnsaved = () => {
    const left = unsaved.filter((u) => u.el.isConnected && !kept(u.el));
    unsaved.length = 0;
    unsaved.push(...left);
    return unsaved;
  };
  const LEFT_ALONE = `[${TRANSIENT}], script, style, template, button, summary, option, [role="button"], [role="dialog"], [role="menu"], [role="listbox"], [role="tooltip"], [role="status"], [role="alert"], dialog, [popover]`;
  const floats = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) if (/^(fixed|absolute)$/.test(getComputedStyle(n).position)) return true;
    return false;
  };
  // What the page does on its own account, from the host, is in the file.
  let suspecting = null;
  function notByThem(work) {
    if (suspecting) suspecting.read(suspecting.watch.takeRecords());
    try { return work(); } finally { suspecting?.watch.takeRecords(); }
  }
  const lookSoon = () => { clearTimeout(lookTimer); lookTimer = setTimeout(lookForUnsaved, TUNE.unsaved ?? 1800); };
  if (typeof MutationObserver !== 'undefined' && document.body) {
    const read = (list) => {
      if (!byHand()) return;
      let any = false;
      for (const m of list) {
        const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        if (!t || t.closest(LEFT_ALONE)) continue;
        const s = suspects.get(t) ?? { added: new Set(), removed: [] };
        if (m.type === 'characterData') s.added.add(m.target);
        for (const n of m.addedNodes) if (n.nodeType === 1 || wordsIn(n.data)) s.added.add(n);
        for (const n of m.removedNodes) if (s.removed.length < 200 && !(n.nodeType === 1 && n.matches(LEFT_ALONE)) && wordsIn(n.textContent)) s.removed.push(wordsIn(n.textContent));
        suspects.set(t, s);
        any = true;
      }
      if (any) lookSoon();
    };
    suspecting = { read, watch: new MutationObserver(read) };
    suspecting.watch.observe(document.body, { subtree: true, childList: true, characterData: true });
    addEventListener('input', (e) => {
      const el = e.target;
      if (!e.isTrusted || !el?.matches?.('input, textarea') || el.closest('[role="search"]')) return;
      if (/^(checkbox|radio)$/.test(el.type)) { ticked.add(el); lookSoon(); return; }
      if (/^(search|password|hidden|range|color|file)$/.test(el.type)) return;
      // What is typed is remembered until it turns up on the page or is saved.
      const words = wordsIn(el.value);
      if (el.__marbleTyped) typedWords.delete(el.__marbleTyped);
      el.__marbleTyped = words;
      if (words.length > 1) typedWords.add(words);
      if (typedWords.size > 50) typedWords.delete(typedWords.values().next().value);
    }, { capture: true, passive: true });
  }
  async function lookForUnsaved() {
    // Not while they are still at it, nor before their edits have an answer.
    if ((pending() || performance.now() - handAt < 1200) && lookAgain < 30) { lookAgain += 1; return lookSoon(); }
    lookAgain = 0;
    const seen = [...suspects];
    const boxes = [...ticked];
    suspects.clear();
    ticked.clear();
    const asked = [];
    for (const [target, s] of seen) {
      if (!target.isConnected || target.closest(LEFT_ALONE) || floats(target)) continue;
      const added = [...s.added].filter((n) => n.isConnected && !kept(n.nodeType === 1 ? n : n.parentElement) && !(n.nodeType === 1 && (n.matches(LEFT_ALONE) || floats(n))));
      if (added.length) asked.push({ target, added, removed: s.removed });
    }
    const loose = boxes.filter((el) => el.isConnected && !el.closest(`[${TRANSIENT}]`) && !kept(el, valued) && !kept(el));
    if (!asked.length && !loose.length) return undefined;
    let file;
    try {
      const res = await fetch(`/source?app=${encodeURIComponent(shown)}`, { cache: 'no-store' });
      if (!res.ok) return undefined;
      file = new DOMParser().parseFromString(await res.text(), 'text/html');
    } catch {
      return undefined; // no host to ask, which has its own way of being said
    }
    for (const x of file.querySelectorAll('script, style, template')) x.remove();
    const twin = (el) => {
      const home = el.closest(`[${ID}]`);
      return (home && file.querySelector(`[${ID}="${CSS.escape(idOf(home))}"]`)) || file.body;
    };
    // The choices a script put in a list of them are not in the file, and are
    // not missing from it: an item that moves takes its own along.
    const meant = (n) => {
      if (n.nodeType !== 1 || !n.querySelector(`[${TRANSIENT}], option`)) return n.textContent;
      const c = n.cloneNode(true);
      for (const x of c.querySelectorAll(`[${TRANSIENT}], option, script, style, template`)) x.remove();
      return c.textContent;
    };
    const found = [];
    for (const { target, added, removed } of asked) {
      const text = wordsIn(twin(target).textContent);
      const missing = added.map((n) => [n, wordsIn(meant(n))]).filter(([, w]) => w && !text.includes(w));
      const typed = missing.find(([, w]) => [...typedWords].some((t) => w.includes(t) && !text.includes(t)));
      // What went that the file never had was a script's drawing, and so is what
      // took its place.
      const drawn = removed.some((w) => !text.includes(w));
      const hit = typed ?? (drawn ? null : missing[0]);
      if (hit) found.push({ el: hit[0].nodeType === 1 ? hit[0] : target, words: (typed && [...typedWords].find((t) => hit[1].includes(t))) || hit[1] });
    }
    for (const el of loose) {
      const path = pathOf(el);
      let t = idOf(el) ? file.querySelector(`[${ID}="${CSS.escape(idOf(el))}"]`) : null;
      if (!t && path) { t = file.documentElement; for (const i of path) t = t && persistentChildren(t)[i]; }
      if (t && t.hasAttribute('checked') !== el.checked) found.push({ el, words: wordsIn(el.closest('label')?.textContent ?? el.getAttribute('aria-label') ?? '') });
    }
    if (!found.length) return undefined;
    unsaved.length = 0;
    unsaved.push(...found.slice(0, 20).map(({ el, words }) => ({ el, words: words.length > 60 ? `${words.slice(0, 59)}…` : words })));
    console.warn(
      `[marble] on the page and not in the file: ${unsaved.map((u) => (u.words ? `“${u.words}”` : `<${u.el.localName}>`)).join(', ')}. ` +
        'It will be gone when this page is opened again. File the change with marble.op, or mark what is only for show data-marble-transient.',
    );
    document.dispatchEvent(new CustomEvent('marble:unsaved', { detail: { items: [...unsaved] } }));
    if (!pending()) report('unsaved');
    return undefined;
  }

  // The carrier surface. This is the whole contract: a host is anything that
  // provides it, an app is anything that uses it, and nothing else crosses.
  window.marble = {
    app: APP,
    // Which tab this is, as the host hears it in `client=`: how a page tells its
    // own edits from someone else's (a fork's "Your edit").
    get client() {
      return CLIENT;
    },
    docs: listDocs,
    href: hrefFor,
    op: push,
    flush,
    record,
    undo,
    redo,
    get canUndo() {
      return undoStack.length > 0;
    },
    get canRedo() {
      return redoStack.length > 0;
    },
    get status() {
      return { ...status, pending: editsWaiting(), sha, v: version ?? 0 };
    },
    outbox: {
      held: () => held.map((batch) => ({ id: batch.id, created: batch.created, edits: editsIn(batch.ops) })),
      send: sendHeld,
      discard: dropHeld,
    },
    id: idOf,
    byId,
    newId,
    address,
    ensureIds,
    apply: applyOpToDom,
    patch: patchFromFile,
    stream,
    invert,
    versions,
    versionAt,
    rewind,
    changes,
    takeBack,
    // Working in one document with other people: versions of your own, parts
    // somebody holds, and new versions of what you are in the middle of.
    together,
    get unsaved() {
      return [...stillUnsaved()];
    },
    register,
    adopt,
    clone: cleanClone,
    text: textOf,
    source: { outer: outerSource, inner: innerSource },
    transient: (el) => el.setAttribute(TRANSIENT, ''),
    pageOnly: (...names) => names.flat().forEach((name) => PAGE_ONLY.add(name)),
  };

  // The app's own affordances were parsed before this file ran, so they are
  // waiting on this rather than the other way round.
  dispatchEvent(new CustomEvent('marble:ready', { detail: window.marble }));

  console.log(`[marble] "${APP}" connected — ${used.size} addressable nodes`);
})();
