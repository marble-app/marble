// Any agent CLI as a provider.
//
// `claude-cli.js` is the same idea for one specific binary, and most of what is in
// it is not about that binary at all: spawn, write the prompt to stdin, read
// stdout as a stream, give up on silence rather than duration, pull the JSON out
// of whatever prose came with it, and try again when the failure was transient.
// What *is* specific to Claude is the flag list and the `stream-json` event
// shapes. This is the rest of it, pointed at whatever the person already has.
//
//   MARBLE_CLI_CMD      required. "codex exec -", "copilot -p", "cursor-agent -p"
//   MARBLE_CLI_SYSTEM   how the contract reaches the model:
//                         prepend (default) | flag:--system-prompt | env:NAME
//   MARBLE_CLI_CWD      where to run it (default: a temp directory)
//   MARBLE_CLI_JSONL    read stdout as one JSON event per line
//   MARBLE_CLI_TEXT     also offer the text fast path
//
// Two things here are load-bearing rather than incidental.
//
// The prompt goes on **stdin**, never in argv, and the command is split without a
// shell. A document's text is arbitrary bytes belonging to whoever wrote the
// document; putting it on a command line is how it becomes something else.
//
// And the default working directory is a temp directory, for the reason spelled
// out at length in claude-cli.js: an agent CLI started inside a repository reads
// that repository's AGENTS.md, its skills, its hooks and its MCP servers, and
// hands all of it to a process being used here as a text-in, text-out box. That
// matters more here than there — `claude` has `--safe-mode` to turn discovery
// off, and most CLIs have nothing of the kind, so the neutral directory is the
// only lever this has.

import os from 'node:os';
import { spawn } from 'node:child_process';
import { correctionText, extractJson } from '../intent.js';
import { watchdog } from './watchdog.js';

// Quote-aware, because a command with a flag value that has a space in it is
// ordinary and `split(' ')` would tear it in half. Not a shell: no globbing, no
// substitution, no operators — if someone needs those they can point this at a
// script.
export function splitCommand(text) {
  const parts = [];
  const chars = [...text.trim()];
  let current = '';
  let quote = null;
  let quoted = false;

  for (let i = 0; i < chars.length; i += 1) {
    const char = chars[i];

    // Backslash escapes, following the shell closely enough to be unsurprising:
    // it escapes anywhere except inside single quotes, where the whole point of
    // single quotes is that nothing is special. Without this a command holding
    // an escaped quote — which is how you pass a system prompt containing one —
    // ends its argument early and the rest of the line becomes nonsense.
    if (char === '\\' && quote !== "'" && i + 1 < chars.length) {
      current += chars[i + 1];
      i += 1;
      continue;
    }

    if (quote) {
      if (char === quote) quote = null;
      else current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      quoted = true;
    } else if (/\s/.test(char)) {
      if (current || quoted) parts.push(current);
      current = '';
      quoted = false;
    } else {
      current += char;
    }
  }
  if (current || quoted) parts.push(current);

  if (quote) throw new Error(`MARBLE_CLI_CMD has an unclosed ${quote} quote`);
  if (!parts.length) throw new Error('MARBLE_CLI_CMD is empty');
  return parts;
}

// Where the system prompt goes. Most CLIs have nowhere to put one, so the default
// is to put it at the top of the prompt and separate it the way a correction is
// separated — which is the same thing claude-cli.js did before it was given a
// real `--system-prompt` to use.
function placeSystem({ argv, system, prompt, mode }) {
  if (!system) return { argv, prompt, env: {} };

  if (mode.startsWith('flag:')) {
    return { argv: [...argv, mode.slice('flag:'.length), system], prompt, env: {} };
  }
  if (mode.startsWith('env:')) {
    return { argv, prompt, env: { [mode.slice('env:'.length)]: system } };
  }
  return { argv, prompt: `${system}\n\n---\n\n${prompt}`, env: {} };
}

function run({ system, prompt, onEvent, signal }) {
  const command = process.env.MARBLE_CLI_CMD;
  if (!command?.trim()) {
    throw new Error('MARBLE_CLI_CMD is not set — it is the command to run, e.g. "codex exec -"');
  }

  const [bin, ...args] = splitCommand(command);
  const placed = placeSystem({
    argv: args,
    system,
    prompt,
    mode: process.env.MARBLE_CLI_SYSTEM || 'prepend',
  });

  return new Promise((resolve, reject) => {
    const child = spawn(bin, placed.argv, {
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd: process.env.MARBLE_CLI_CWD || os.tmpdir(),
      env: { ...process.env, ...placed.env },
      // Never a shell. See the header.
      shell: false,
    });

    // A person who closed the tab is not owed an answer.
    const onAbort = () => child.kill('SIGKILL');
    signal?.addEventListener('abort', onAbort, { once: true });

    let out = '';
    let err = '';
    let announced = false;

    const clock = watchdog({
      onIdle: (idle) => {
        child.kill('SIGKILL');
        reject(new Error(`${bin} went quiet for ${Math.round(idle / 1000)}s`));
      },
      onCeiling: (max) => {
        child.kill('SIGKILL');
        reject(new Error(`${bin} ran for ${Math.round(max / 1000)}s without finishing`));
      },
    });

    // Without a vendor event format there is still something true to report: that
    // bytes are arriving. A page that can see that does not have to claim it.
    const jsonl = process.env.MARBLE_CLI_JSONL === '1';
    let pending = '';

    const sawLine = (line) => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        return; // a diagnostic, not an event
      }
      // Deliberately shallow. Guessing at one CLI's event names would be a
      // vendor-specific parser wearing a generic name, and the text is already
      // being accumulated below.
      const text =
        message.delta?.text ?? message.text ?? message.content ?? message.response ?? null;
      if (typeof text === 'string' && text) {
        onEvent?.({ type: 'delta', channel: 'text', text });
      }
    };

    child.stdout.on('data', (chunk) => {
      clock.tick();
      const text = String(chunk);
      out += text;

      if (!announced) {
        announced = true;
        onEvent?.({ type: 'status', phase: 'writing' });
      }

      if (jsonl) {
        pending += text;
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        for (const line of lines) if (line.trim()) sawLine(line);
      } else {
        onEvent?.({ type: 'delta', channel: 'text', text });
      }
    });

    child.stderr.on('data', (chunk) => {
      // Progress is progress. Plenty of CLIs narrate on stderr, and a process
      // doing that is not a silent one.
      clock.tick();
      err += chunk;
    });

    child.on('error', (error) => {
      clock.stop();
      signal?.removeEventListener('abort', onAbort);
      reject(
        error.code === 'ENOENT'
          ? new Error(`${bin} is not on PATH — check MARBLE_CLI_CMD`)
          : error,
      );
    });

    child.on('close', (code) => {
      clock.stop();
      signal?.removeEventListener('abort', onAbort);
      if (jsonl && pending.trim()) sawLine(pending);

      if (signal?.aborted) {
        reject(Object.assign(new Error('the question was withdrawn'), { name: 'AbortError' }));
      } else if (code !== 0) {
        reject(new Error(err.trim() || `${bin} exited with ${code}`));
      } else if (!out.trim()) {
        reject(new Error(`${bin} answered with nothing`));
      } else {
        resolve(out);
      }
    });

    child.stdin.end(placed.prompt);
  });
}

// The same division claude-cli.js draws: a failure with a reason to pass back to
// the model is `resolveIntent`'s to retry, and a failure with nothing to say —
// the process died, the reply was not JSON — is answered by asking again in the
// same words.
const TRANSIENT =
  /exited with|went quiet|answered with nothing|no JSON object|Unexpected token|Unexpected end/i;
const ATTEMPTS = Number(process.env.MARBLE_CLI_ATTEMPTS ?? 2);

async function attempt(work) {
  let last;
  for (let n = 1; n <= Math.max(1, ATTEMPTS); n += 1) {
    try {
      return await work(n);
    } catch (err) {
      if (err.name === 'AbortError' || !TRANSIENT.test(err.message)) throw err;
      last = err;
      if (n >= ATTEMPTS) break;
      await new Promise((r) => setTimeout(r, 400 * n));
    }
  }
  throw last;
}

export default {
  name: 'cli',

  async complete({ system, user, correction, onEvent, signal }) {
    const prompt = correction ? `${user}\n\n---\n\n${correctionText(correction)}` : user;
    return attempt(async (n) => {
      if (n > 1) onEvent?.({ type: 'status', phase: 'retrying' });
      // extractJson is what makes this work against a CLI that opens with
      // "Sure! Here's the change:" — the JSON is found inside the prose or the
      // fence rather than required to be the whole reply.
      return extractJson(await run({ system, prompt, onEvent, signal }));
    });
  },

  // Opt-in, because the fast path wants the reply to *be* the phrase. A chatty
  // CLI would answer "Here's your rewritten phrase: …" and that whole sentence
  // would land in the document. server/index.js already reports a provider with
  // no text fast path legibly, so not offering one is the graceful answer.
  ...(process.env.MARBLE_CLI_TEXT === '1'
    ? {
        async completeText({ system, user, onEvent, signal }) {
          return attempt(async () => (await run({ system, prompt: user, onEvent, signal })).trim());
        },
      }
    : {}),
};
