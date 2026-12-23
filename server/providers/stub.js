// A provider that answers from the environment instead of from a model.
//
// The gesture-to-file loop is the part most worth testing and the part hardest
// to test, because a real provider makes it slow, costly and non-deterministic.
// This keeps every other link in the chain real — the prompt is still built,
// the ops are still validated against the source, the page still stages and
// reviews them — and replaces only the sentence a model would have written.
//
// Never chosen automatically: `chooseProvider` cannot return it, so it takes an
// explicit MARBLE_PROVIDER=stub to get here.

export default {
  name: 'stub',

  async complete({ user, correction, onEvent }) {
    // Being refused and answering again is a link in the chain like any other, so
    // it gets a canned second answer rather than being untestable. MARBLE_STUB_FIX
    // is read only on the re-ask, which is what lets a test assert that the first
    // answer really was refused.
    const canned = correction ? process.env.MARBLE_STUB_FIX || process.env.MARBLE_STUB : process.env.MARBLE_STUB;
    if (!canned) throw new Error('MARBLE_PROVIDER=stub needs MARBLE_STUB to be set');

    // A real answer takes seconds, and what the page does with those seconds —
    // whether a question survives letting go of the selection that asked it,
    // whether two can be in the air at once, whether the page can see that
    // anything is happening — is itself worth testing.
    const wait = Number(process.env.MARBLE_STUB_DELAY) || 0;
    if (wait) {
      onEvent?.({ type: 'status', phase: 'requesting' });
      // Tokens arriving over the wait, so a test can watch a transcript grow
      // rather than only assert that a spinner exists.
      const beats = (process.env.MARBLE_STUB_THINKING || 'reading the selection·deciding what to change·writing the ops').split('·');
      for (const beat of beats) {
        await new Promise((resolve) => setTimeout(resolve, wait / beats.length));
        onEvent?.({ type: 'delta', channel: 'thinking', text: `${beat}\n` });
      }
    }

    const reply = JSON.parse(canned);

    // Keyed by intent kind when a test drives more than one gesture, flat when
    // it drives only one. Ordered, and read in order: a factory being rewritten
    // is sent the factory preamble as well, so the narrower phrase goes first.
    const KINDS = [
      ['scale', /dragged a corner handle/],
      ['dtrt', /Do The Right Thing/],
      ['chat', /Marble document/],
      ['remake', /now being rewritten/],
      ['factory', /carries it out on demand/],
      ['promote', /proved worth keeping/],
    ];

    const kind = KINDS.find(([, marker]) => marker.test(user))?.[0] ?? 'instruct';

    let answer = reply[kind] ?? reply;
    if (!answer?.ops) throw new Error(`MARBLE_STUB has no ops for kind "${kind}"`);

    // Chat mints an empty assistant .reply at send time. Tests may address it
    // as $reply; rewrite to the empty reply id that appears in the prompt.
    if (kind === 'chat') {
      const replyId =
        /<div class="reply"[^>]*data-marble-id="([^"]+)"[^>]*><\/div>/.exec(user)?.[1] ??
        /data-marble-id="([^"]+)"[^>]*class="reply"[^>]*><\/div>/.exec(user)?.[1];
      const rewrite = (value) => {
        if (value === '$reply' && replyId) return replyId;
        // Older stubs used $kit / $caption for the split caption+instrument shape.
        if ((value === '$kit' || value === '$caption') && replyId) return replyId;
        return value;
      };
      answer = {
        ...answer,
        ops: answer.ops.map((op) => {
          const next = { ...op };
          for (const key of ['id', 'parentId', 'beforeId']) {
            if (typeof next[key] === 'string') next[key] = rewrite(next[key]);
          }
          return next;
        }),
      };
    }

    return { note: answer.note ?? `stubbed ${kind}`, ops: answer.ops };
  },

  // The text fast path, canned. Streamed a word at a time when a delay is set,
  // so a test can watch text arrive rather than only assert that it did.
  async completeText({ onEvent }) {
    const canned = process.env.MARBLE_STUB_TEXT;
    if (!canned) throw new Error('MARBLE_PROVIDER=stub needs MARBLE_STUB_TEXT to be set for text completions');

    const wait = Number(process.env.MARBLE_STUB_DELAY) || 0;
    const pieces = canned.split(/(?<=\s)/);
    for (const piece of pieces) {
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait / pieces.length));
      onEvent?.({ type: 'delta', channel: 'text', text: piece });
    }
    return canned;
  },
};
