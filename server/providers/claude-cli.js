// The Claude CLI as a provider.
//
// It needs no key and writes better code than a bare completion, which makes it
// the right default. The cost is a process per call and a model that would
// happily edit the file itself — so it is run with no tools at all and treated
// purely as a text-in, text-out box.
//
// It is read as a stream rather than waited on, for two reasons. A coding agent
// that is still producing good work at 130 seconds should not be killed for it,
// so the clock measures silence rather than duration. And a page that can see
// tokens arriving does not have to claim that something is happening.
//
// Three flags below are load-bearing and were absent, and the reason is the
// same in all three cases: `claude` invoked plainly is a *coding agent in a
// working directory*, and that is not what this is. It was being started in the
// repo, so it read the repo's AGENTS.md, its skills, its plugins and its hooks —
// twenty-two thousand tokens of instructions for editing files, given to a
// process with no tools to edit anything, ahead of a prompt telling it to be
// something else entirely. `--safe-mode` turns that discovery off, a neutral
// cwd leaves nothing to discover, and `--system-prompt` makes Marble's contract
// the system prompt rather than the opening paragraph of a user turn.

import os from 'node:os';
import { spawn } from 'node:child_process';
import { correctionText, extractJson } from '../intent.js';
import { watchdog } from './watchdog.js';

const BIN = process.env.MARBLE_CLAUDE_BIN || 'claude';

// The CLI's own default is what a person gets in a terminal, where they can see
// it think and stop it. An answer nobody is watching wants more of the thinking
// and less of the wandering.
const EFFORT = process.env.MARBLE_CLAUDE_EFFORT || 'high';

// `--include-partial-messages` turns the NDJSON into token-level events. The
// shapes read below are the ones the CLI actually emits; anything else is passed
// over rather than guessed at.
function run({ system, prompt, onEvent, signal, effort = EFFORT }) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      BIN,
      [
        '-p',
        '--output-format',
        'stream-json',
        '--include-partial-messages',
        '--verbose',
        // No file access. The only thing we want back is the JSON.
        '--allowedTools',
        '',
        // Nothing of the working directory: no CLAUDE.md, no skills, no
        // plugins, no hooks, no MCP servers. Auth and model selection are
        // explicitly unaffected, which is why this rather than `--bare`.
        '--safe-mode',
        // A run here is one question with one answer. Leaving a session behind
        // for each keystroke of a conversation is litter, not history.
        '--no-session-persistence',
        ...(system ? ['--system-prompt', system] : []),
        ...(process.env.MARBLE_MODEL ? ['--model', process.env.MARBLE_MODEL] : []),
        ...(process.env.MARBLE_FALLBACK_MODEL
          ? ['--fallback-model', process.env.MARBLE_FALLBACK_MODEL]
          : []),
        ...(effort ? ['--effort', effort] : []),
      ],
      // Somewhere with nothing in it. Belt and braces beside `--safe-mode`:
      // the two failure modes differ, and both end in the model being told
      // about a repository it cannot read and was not asked about.
      { stdio: ['pipe', 'pipe', 'pipe'], cwd: os.tmpdir() },
    );

    // A person who closed the tab is not owed an answer, and the process
    // holding an HTTP request open on their behalf should stop.
    const onAbort = () => child.kill('SIGKILL');
    signal?.addEventListener('abort', onAbort, { once: true });

    let err = '';
    let text = '';
    let result = null;
    let pending = '';

    // Usage is reported per message and the CLI sends more than one — thinking in
    // one, the answer in another — so the raw number restarts partway through. A
    // count that goes down is worse than no count, since the whole reason it is on
    // screen is to show that something is still being produced.
    let banked = { output: 0, thinking: 0 };
    let current = { output: 0, thinking: 0 };

    const clock = watchdog({
      // A silent process is the only kind worth giving up on, and SIGKILL is how
      // you stop one: the CLI is a child holding an HTTP request, not a promise.
      onIdle: (idle) => {
        child.kill('SIGKILL');
        reject(new Error(`${BIN} went quiet for ${Math.round(idle / 1000)}s`));
      },
      onCeiling: (max) => {
        child.kill('SIGKILL');
        reject(new Error(`${BIN} ran for ${Math.round(max / 1000)}s without finishing`));
      },
    });

    const saw = (line) => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        return; // a diagnostic, not an event
      }

      if (message.type === 'system' && message.subtype === 'status') {
        onEvent?.({ type: 'status', phase: message.status });
        return;
      }

      if (message.type === 'result') {
        result = message;
        return;
      }

      const event = message.type === 'stream_event' ? message.event : null;
      if (!event) return;

      // The CLI forwards `thinking_delta` events with the text stripped — the
      // signature arrives and the words do not, so `thinking_tokens` is the only
      // account of that time. Which block it is in is available, though, and
      // "thinking" is a truer thing to show for thirty seconds than "working".
      if (event.type === 'message_start') {
        banked = {
          output: banked.output + current.output,
          thinking: banked.thinking + current.thinking,
        };
        current = { output: 0, thinking: 0 };
        return;
      }

      if (event.type === 'content_block_start') {
        const kind = event.content_block?.type;
        if (kind === 'thinking') onEvent?.({ type: 'status', phase: 'thinking' });
        else if (kind === 'text') onEvent?.({ type: 'status', phase: 'writing' });
        return;
      }

      if (event.type === 'content_block_delta') {
        const delta = event.delta ?? {};
        if (delta.type === 'thinking_delta' && delta.thinking) {
          onEvent?.({ type: 'delta', channel: 'thinking', text: delta.thinking });
        } else if (delta.type === 'text_delta' && delta.text) {
          text += delta.text;
          // The answer is JSON, and watching JSON be typed tells nobody anything,
          // so the text channel is what the model says on its way there.
          onEvent?.({ type: 'delta', channel: 'text', text: delta.text });
        }
      } else if (event.type === 'message_delta' && event.usage) {
        current = {
          output: event.usage.output_tokens ?? current.output,
          thinking: event.usage.output_tokens_details?.thinking_tokens ?? current.thinking,
        };
        onEvent?.({
          type: 'usage',
          output: banked.output + current.output,
          thinking: banked.thinking + current.thinking,
        });
      }
    };

    child.stdout.on('data', (chunk) => {
      // Anything at all counts as progress, including a line that is still
      // arriving: the point is that the far end has not stopped talking.
      clock.tick();
      pending += chunk;
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) if (line.trim()) saw(line);
    });

    child.stderr.on('data', (chunk) => {
      clock.tick();
      err += chunk;
    });

    child.on('error', (error) => {
      clock.stop();
      signal?.removeEventListener('abort', onAbort);
      reject(
        error.code === 'ENOENT'
          ? new Error(`${BIN} is not on PATH — set MARBLE_CLAUDE_BIN or ANTHROPIC_API_KEY`)
          : error,
      );
    });

    child.on('close', (code) => {
      clock.stop();
      signal?.removeEventListener('abort', onAbort);
      if (pending.trim()) saw(pending);

      if (signal?.aborted) {
        reject(Object.assign(new Error('the question was withdrawn'), { name: 'AbortError' }));
      } else if (result?.is_error) {
        reject(new Error(result.result || `${BIN} reported an error`));
      } else if (code !== 0) {
        reject(new Error(err.trim() || `${BIN} exited with ${code}`));
      } else {
        // `result` holds the whole reply; the accumulated deltas are the fallback
        // for a CLI that stops sending one.
        const answer = typeof result?.result === 'string' ? result.result : text;
        if (!answer.trim()) reject(new Error(`${BIN} answered with nothing`));
        else resolve(answer);
      }
    });

    child.stdin.end(prompt);
  });
}

// A model that misread the question is asked again by `resolveIntent`, with the
// reason. This is the other kind of failure — the process died, the far end
// returned nothing, the reply was not JSON — where there is no reason to pass
// on and asking again in the same words is the correct move rather than a
// pointless one. Two tries, briefly spaced, and then it is a real failure.
const TRANSIENT = /exited with|went quiet|answered with nothing|no JSON object|Unexpected token|reported an error/i;
const ATTEMPTS = Number(process.env.MARBLE_CLAUDE_ATTEMPTS ?? 2);

export default {
  name: 'claude-cli',
  async complete({ system, user, correction, onEvent, signal }) {
    // The contract is the system prompt now, so the user turn is only ever the
    // question — and a refusal to answer again from, when there is one.
    const prompt = correction ? `${user}\n\n---\n\n${correctionText(correction)}` : user;

    let last;
    for (let attempt = 1; attempt <= Math.max(1, ATTEMPTS); attempt += 1) {
      try {
        return extractJson(await run({ system, prompt, onEvent, signal }));
      } catch (err) {
        if (err.name === 'AbortError' || !TRANSIENT.test(err.message)) throw err;
        last = err;
        if (attempt >= ATTEMPTS) break;
        onEvent?.({ type: 'status', phase: 'retrying', error: err.message });
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    }
    throw last;
  },

  // The text fast path: the answer is the words themselves rather than JSON,
  // so nothing is extracted and the deltas the CLI streams are already the
  // thing worth showing. Low effort on purpose — this writes a phrase, and a
  // model given room to deliberate spends it deliberating.
  async completeText({ system, user, onEvent, signal }) {
    let last;
    for (let attempt = 1; attempt <= Math.max(1, ATTEMPTS); attempt += 1) {
      try {
        return await run({ system, prompt: user, onEvent, signal, effort: 'low' });
      } catch (err) {
        if (err.name === 'AbortError' || !TRANSIENT.test(err.message)) throw err;
        last = err;
        if (attempt >= ATTEMPTS) break;
        onEvent?.({ type: 'status', phase: 'retrying', error: err.message });
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    }
    throw last;
  },
};
