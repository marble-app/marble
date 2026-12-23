// The OpenAI chat-completions shape as a provider.
//
// Not "OpenAI" so much as that request shape, which is the one thing most hosted
// and local model servers agree on. So the base URL is configuration rather than
// a constant, and the same file covers an OpenAI key, an Ollama on localhost, and
// whatever else speaks it.
//
//   OPENAI_API_KEY          the key, if the far end wants one
//   MARBLE_OPENAI_BASE_URL  default https://api.openai.com/v1
//   MARBLE_OPENAI_MODEL     default gpt-4o
//   MARBLE_ZOOM_MODEL       the text fast path
//
// Like the Anthropic provider it asks for a tool call rather than for prose, so
// the op vocabulary constrains decoding instead of being a thing to hope for. The
// schema is shared between the two; only the envelope differs. See
// server/ops-schema.js.

import { correctionText } from '../intent.js';
import { TOOL_DESCRIPTION, TOOL_NAME, TOOL_PARAMETERS } from '../ops-schema.js';
import { watchdog } from './watchdog.js';

const base = () =>
  (process.env.MARBLE_OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');

const MODEL = () => process.env.MARBLE_OPENAI_MODEL || process.env.MARBLE_MODEL || 'gpt-4o';
const FAST_MODEL = () => process.env.MARBLE_ZOOM_MODEL || MODEL();

const TOOL = {
  type: 'function',
  function: { name: TOOL_NAME, description: TOOL_DESCRIPTION, parameters: TOOL_PARAMETERS },
};

// A refusal replayed the way this API means it: the call that was made, then a
// tool message carrying why it was not accepted.
function messages({ system, user, correction }) {
  const opening = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  if (!correction) return opening;

  const id = 'call_marble_previous';
  return [
    ...opening,
    {
      role: 'assistant',
      tool_calls: [
        {
          id,
          type: 'function',
          function: {
            name: TOOL_NAME,
            arguments: JSON.stringify({ note: '', ops: correction.ops ?? [] }),
          },
        },
      ],
    },
    { role: 'tool', tool_call_id: id, content: correctionText(correction) },
  ];
}

// Server-sent events. The same hand-parse as the Anthropic provider, kept
// separate because the two disagree about what ends a stream: this one sends a
// literal `[DONE]` sentinel that is not JSON.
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
      if (!data || data === '[DONE]') continue;
      try {
        yield JSON.parse(data);
      } catch {
        // A keep-alive or a comment frame.
      }
    }
  }
}

// One request, streamed, with the watchdog measuring silence rather than
// duration. Returns whatever the caller asked to be collected.
async function stream({ body, onEvent, signal, collect }) {
  const key = process.env.OPENAI_API_KEY;

  const controller = new AbortController();
  const clock = watchdog({
    onIdle: (idle) =>
      controller.abort(new Error(`the model went quiet for ${Math.round(idle / 1000)}s`)),
    onCeiling: (max) =>
      controller.abort(new Error(`the model ran for ${Math.round(max / 1000)}s without finishing`)),
  });
  const withdraw = () =>
    controller.abort(Object.assign(new Error('the question was withdrawn'), { name: 'AbortError' }));
  signal?.addEventListener('abort', withdraw, { once: true });

  try {
    onEvent?.({ type: 'status', phase: 'requesting' });

    const res = await fetch(`${base()}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        // A local server usually wants no key at all, and sending an empty
        // bearer is worse than sending nothing.
        ...(key ? { authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify({ ...body, stream: true }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`openai ${res.status}: ${text.slice(0, 300)}`);
    }

    return await collect(events(res.body, clock));
  } catch (err) {
    // fetch reports its own abort; the reason carries what actually happened.
    if (err.name === 'AbortError' && controller.signal.reason) throw controller.signal.reason;
    throw err;
  } finally {
    clock.stop();
    signal?.removeEventListener('abort', withdraw);
  }
}

export default {
  name: 'openai',

  async complete({ system, user, correction, onEvent, signal }) {
    return stream({
      body: {
        model: MODEL(),
        messages: messages({ system, user, correction }),
        tools: [TOOL],
        // There is no thinking to leave room for here, so there is no reason to
        // leave the choice open either.
        tool_choice: { type: 'function', function: { name: TOOL_NAME } },
      },
      onEvent,
      signal,
      // Arguments arrive as a string in pieces across deltas, so they are
      // accumulated and parsed once rather than probed as they grow.
      collect: async (frames) => {
        let args = '';
        let prose = '';
        let announced = false;

        for await (const frame of frames) {
          const delta = frame.choices?.[0]?.delta;
          if (!delta) continue;

          if (!announced) {
            announced = true;
            onEvent?.({ type: 'status', phase: 'writing' });
          }

          for (const call of delta.tool_calls ?? []) {
            args += call.function?.arguments ?? '';
          }
          if (delta.content) {
            prose += delta.content;
            onEvent?.({ type: 'delta', channel: 'text', text: delta.content });
          }
        }

        if (!args.trim()) {
          // Some servers ignore tool_choice. The prose is the only thing left to
          // read, and extractJson is exactly the reader for that case — but say
          // so plainly when there is nothing in it either.
          const { extractJson } = await import('../intent.js');
          if (prose.trim()) return extractJson(prose);
          throw new Error('the model answered without calling emit_ops');
        }

        return JSON.parse(args);
      },
    });
  },

  // The text fast path: the answer is the words themselves, so no tool and no
  // schema — just the reply, trimmed.
  async completeText({ system, user, onEvent, signal }) {
    return stream({
      body: {
        model: FAST_MODEL(),
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      },
      onEvent,
      signal,
      collect: async (frames) => {
        let text = '';
        for await (const frame of frames) {
          const piece = frame.choices?.[0]?.delta?.content;
          if (!piece) continue;
          text += piece;
          onEvent?.({ type: 'delta', channel: 'text', text: piece });
        }
        if (!text.trim()) throw new Error('the model answered with nothing');
        return text.trim();
      },
    });
  },
};
