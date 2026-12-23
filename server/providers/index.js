// Which model answers an intent is a decision that should stay reversible, so
// it is a module boundary rather than a branch. A provider is anything with a
// name and `complete({system, user, correction, onEvent}) -> {note, ops}`.
//
// `correction` is a rejected answer and the reason, to be answered again — how it
// is put to the model is the provider's business, since a CLI has one prompt and
// the API has a turn structure. `onEvent` is optional and is how thinking reaches
// the page: `{type:'status'|'delta'|'usage', …}`. A provider that ignores it still
// works; it just makes the page wait in the dark.

import fs from 'node:fs';
import path from 'node:path';

const registry = {
  'claude-cli': () => import('./claude-cli.js'),
  // Any agent CLI, named by MARBLE_CLI_CMD.
  cli: () => import('./cli.js'),
  anthropic: () => import('./anthropic.js'),
  // The OpenAI chat-completions shape, which is also what most local servers speak.
  openai: () => import('./openai.js'),
  // A test seam, not a model: only an explicit MARBLE_PROVIDER=stub reaches it.
  stub: () => import('./stub.js'),
};

// Looked for in PATH directly, not by asking a shell: Node deprecates passing
// arguments to a shell (DEP0190), and every host printed that warning at boot.
function onPath(bin) {
  if (bin.includes('/')) return isExecutable(bin);
  return (process.env.PATH ?? '').split(path.delimiter).some((dir) => dir && isExecutable(path.join(dir, bin)));
}

function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

// The CLI is the default because it works with nothing configured. An API is
// preferred once a key exists, since the gesture techniques are latency-bound and
// their ops are schema-checked at decode time rather than parsed out of prose.
//
// MARBLE_CLI_CMD sits above both keys, and that ordering is the point rather than
// an accident: it is the only rung somebody had to type on purpose. A Cursor or
// Codex user who set it and also has a key left over in their shell from
// something else meant the command they just named, and a fallback order that
// quietly preferred the key would be very hard to argue with from the outside.
export function chooseProvider(name = process.env.MARBLE_PROVIDER) {
  if (name) {
    if (!registry[name]) {
      throw new Error(`unknown provider "${name}" — try ${Object.keys(registry).join(' or ')}`);
    }
    return name;
  }
  if (process.env.MARBLE_CLI_CMD?.trim()) return 'cli';
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
  if (process.env.OPENAI_API_KEY) return 'openai';
  if (onPath(process.env.MARBLE_CLAUDE_BIN || 'claude')) return 'claude-cli';
  return null;
}

export async function loadProvider(name) {
  const chosen = name ?? chooseProvider();
  if (!chosen) {
    // Every way out, in the order they are worth trying — and the last line,
    // because this reads as a failure and describes a supported way to run.
    //
    // 503 rather than 400: nothing is wrong with the request, and the same
    // request will work once the host is configured. A page told "bad request"
    // has no reason to suggest what to do about it.
    throw Object.assign(
      new Error(
        'no intent provider configured. Set MARBLE_CLI_CMD to an agent CLI you already ' +
          'have (e.g. "codex exec -"), or set ANTHROPIC_API_KEY or OPENAI_API_KEY, or ' +
          'install the Claude CLI. Everything except the intent layer works without one.',
      ),
      { status: 503, hint: 'no-provider' },
    );
  }
  // The name can come off the wire, where `chooseProvider`'s check never ran —
  // so an unknown one used to surface as a TypeError about a registry lookup,
  // and `stub`, which that check exists to keep unreachable, was one POST body
  // away. Ask the same question of every name, whoever chose it.
  return (await registry[chooseProvider(chosen)]()).default;
}
