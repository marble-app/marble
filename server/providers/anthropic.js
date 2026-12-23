// The Messages API as a provider.
//
// It wants a key, and in exchange the ops come back as a tool call whose shape the
// model was constrained to while decoding rather than as JSON hidden in prose.
//
// It is read as a stream, for the reasons in ./watchdog.js: the clock should
// measure silence rather than duration, and a page that can see thinking arrive
// does not have to claim that something is happening.

import { correctionText } from '../intent.js';
import { TOOL_DESCRIPTION, TOOL_NAME, TOOL_PARAMETERS } from '../ops-schema.js';
import { watchdog } from './watchdog.js';

const ENDPOINT = 'https://api.anthropic.com/v1/messages';
const MODEL = process.env.MARBLE_MODEL || 'claude-sonnet-4-5';
// The text fast path wants latency over craft: it writes a phrase, not code,
// so it defaults to the fastest model rather than the best one.
const FAST_MODEL = process.env.MARBLE_ZOOM_MODEL || 'claude-haiku-4-5';

// Enough room to think and then answer. `max_tokens` has to cover both, so it is
// the budget plus the answer rather than the answer alone.
const THINKING = Number(process.env.MARBLE_THINKING_BUDGET ?? 4_000);
const MAX_TOKENS = Number(process.env.MARBLE_MAX_TOKENS) || THINKING + 8_192;

// The envelope is this API's; what goes in it is shared with every other provider
// that can constrain decoding. See server/ops-schema.js.
const TOOL = {
  name: TOOL_NAME,
  description: TOOL_DESCRIPTION,
  input_schema: TOOL_PARAMETERS,
};

// Extended thinking and a forced tool are mutually exclusive: the model cannot be
// made to reach for `emit_ops` while it is also allowed to think first. Thinking
// is worth more here — it is what the page shows, and it is what the harder
// gestures need — and an answer that arrives as prose instead of a tool call is
// no longer fatal now that a refusal is handed back to be answered again.
const thinking = THINKING > 0 ? { type: 'enabled', budget_tokens: THINKING } : null;

const CALL_ID = 'toolu_marble_previous';

function messages({ user, correction }) {
  if (!correction) return [{ role: 'user', content: user }];

  // A refusal replayed the way the API means it to be: the call that was made,
  // then its result, marked as an error.
  return [
    { role: 'user', content: user },
    {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: CALL_ID,
          name: TOOL_NAME,
          input: { note: '', ops: correction.ops ?? [] },
        },
      ],
    },
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: CALL_ID,
          is_error: true,
          content: correctionText(correction),
        },
      ],
    },
  ];
}

// Server-sent events, hand-parsed: there is one consumer and it wants three of
// the event types.
async function* events(body, clock) {
  const decoder = new TextDecoder();
  let buffer = '';

  for await (const chunk of body) {
    clock.tick();
    buffer += decoder.decode(chunk, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      const data = frame
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('');
      if (!data) continue;
      try {
        yield JSON.parse(data);
      } catch {
        // A keep-alive or a comment frame.
      }
    }
  }
}

export default {
  name: 'anthropic',
  async complete({ system, user, correction, onEvent, signal }) {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error('ANTHROPIC_API_KEY is not set');

    const controller = new AbortController();
    const clock = watchdog({
      onIdle: (idle) => controller.abort(new Error(`the model went quiet for ${Math.round(idle / 1000)}s`)),
      onCeiling: (max) => controller.abort(new Error(`the model ran for ${Math.round(max / 1000)}s without finishing`)),
    });
    // Whoever asked has stopped waiting; there is nothing left for this to
    // return to. The watchdog's two reasons and this one all end the same way.
    const withdraw = () => controller.abort(Object.assign(new Error('the question was withdrawn'), { name: 'AbortError' }));
    signal?.addEventListener('abort', withdraw, { once: true });

    try {
      onEvent?.({ type: 'status', phase: 'requesting' });

      const res = await fetch(ENDPOINT, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: MAX_TOKENS,
          system,
          tools: [TOOL],
          // Without thinking there is no reason to leave the choice open.
          tool_choice: thinking ? { type: 'auto' } : { type: 'tool', name: TOOL_NAME },
          ...(thinking ? { thinking } : {}),
          stream: true,
          messages: messages({ user, correction }),
        }),
      });

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`anthropic ${res.status}: ${body.slice(0, 300)}`);
      }

      // The tool call's input arrives as a string in pieces, so it is accumulated
      // and parsed once at the end rather than probed as it grows.
      let json = '';
      let prose = '';
      let block = null;

      for await (const event of events(res.body, clock)) {
        if (event.type === 'content_block_start') {
          block = event.content_block?.type ?? null;
          if (block === 'tool_use') json = '';
          if (block === 'thinking') onEvent?.({ type: 'status', phase: 'thinking' });
          else if (block === 'text' || block === 'tool_use') {
            onEvent?.({ type: 'status', phase: 'writing' });
          }
        } else if (event.type === 'content_block_delta') {
          const delta = event.delta ?? {};
          if (delta.type === 'thinking_delta' && delta.thinking) {
            onEvent?.({ type: 'delta', channel: 'thinking', text: delta.thinking });
          } else if (delta.type === 'text_delta' && delta.text) {
            prose += delta.text;
            onEvent?.({ type: 'delta', channel: 'text', text: delta.text });
          } else if (delta.type === 'input_json_delta' && delta.partial_json) {
            json += delta.partial_json;
          }
        } else if (event.type === 'message_delta' && event.usage) {
          onEvent?.({
            type: 'usage',
            output: event.usage.output_tokens ?? 0,
            thinking: event.usage.output_tokens_details?.thinking_tokens ?? 0,
          });
        } else if (event.type === 'error') {
          throw new Error(event.error?.message ?? 'the model stream reported an error');
        }
      }

      if (json.trim()) return JSON.parse(json);
      // Allowed to think, the model is also allowed to answer without reaching for
      // the tool. Say so plainly; the re-ask will put it right.
      throw new Error(
        `the model answered without calling emit_ops${prose.trim() ? `: ${prose.trim().slice(0, 200)}` : ''}`,
      );
    } catch (err) {
      // An abort carries the watchdog's reason, which is more use than "aborted".
      if (err.name === 'AbortError' && controller.signal.reason) throw controller.signal.reason;
      throw err;
    } finally {
      clock.stop();
      signal?.removeEventListener('abort', withdraw);
    }
  },

  // The text fast path. No tools, no thinking, no JSON: the whole answer is
  // words, every one of them streamed the moment it exists. What /intent's
  // shape makes impossible — showing the answer while it is being written —
  // is the entire point here.
  async completeText({ system, user, onEvent, signal }) {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error('ANTHROPIC_API_KEY is not set');

    const controller = new AbortController();
    const clock = watchdog({
      onIdle: (idle) => controller.abort(new Error(`the model went quiet for ${Math.round(idle / 1000)}s`)),
      onCeiling: (max) => controller.abort(new Error(`the model ran for ${Math.round(max / 1000)}s without finishing`)),
    });
    const withdraw = () => controller.abort(Object.assign(new Error('the question was withdrawn'), { name: 'AbortError' }));
    signal?.addEventListener('abort', withdraw, { once: true });

    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: FAST_MODEL,
          // Room for a phrase pinched out to a passage: a big expansion of a
          // long phrase can run several hundred words.
          max_tokens: 2048,
          system,
          stream: true,
          messages: [{ role: 'user', content: user }],
        }),
      });

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`anthropic ${res.status}: ${body.slice(0, 300)}`);
      }

      let text = '';
      for await (const event of events(res.body, clock)) {
        if (event.type === 'content_block_delta') {
          const delta = event.delta ?? {};
          if (delta.type === 'text_delta' && delta.text) {
            text += delta.text;
            onEvent?.({ type: 'delta', channel: 'text', text: delta.text });
          }
        } else if (event.type === 'error') {
          throw new Error(event.error?.message ?? 'the model stream reported an error');
        }
      }

      if (!text.trim()) throw new Error('the model answered with nothing');
      return text;
    } catch (err) {
      if (err.name === 'AbortError' && controller.signal.reason) throw controller.signal.reason;
      throw err;
    } finally {
      clock.stop();
      signal?.removeEventListener('abort', withdraw);
    }
  },
};
