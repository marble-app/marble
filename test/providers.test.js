// The providers that exist so the intent layer is not Anthropic-only.
//
// Both are exercised against fakes rather than a network: a `node -e` script
// standing in for an agent CLI, and a local http server speaking the OpenAI
// chat-completions shape. What is being asserted is the part that is ours — that
// a chatty reply still yields ops, that silence is given up on, that a document's
// text never reaches a shell — not that anyone's API works.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import cli, { splitCommand } from '../server/providers/cli.js';
import { chooseProvider } from '../server/providers/index.js';
import { OP_TYPES, TOOL_NAME, TOOL_PARAMETERS } from '../server/ops-schema.js';

// Each test sets its own environment; none of them should leak into the next.
function withEnv(vars, fn) {
  const was = {};
  for (const [key, value] of Object.entries(vars)) {
    was[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return (async () => fn())().finally(() => {
    for (const [key, value] of Object.entries(was)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

// Stand-ins for an agent CLI, written to real files rather than passed with
// `node -e`. Quoting a multi-line script into a command string means escaping it,
// and the escapes JSON.stringify emits (`\n` for a newline) are not the escapes a
// command line means (`\n` for the letter n) — so the file avoids a whole class
// of confusion that has nothing to do with what is being tested.
const scripts = fs.mkdtempSync(path.join(os.tmpdir(), 'marble-fake-cli-'));
let made = 0;

function fakeCli(body) {
  const file = path.join(scripts, `fake-${(made += 1)}.mjs`);
  fs.writeFileSync(file, body);
  // Quoted: a temp path is unlikely to hold a space, but the splitter is the
  // thing under test and should not be relied on to be lucky.
  return `${JSON.stringify(process.execPath)} ${JSON.stringify(file)}`;
}

// The same, for a fake that wants the prompt it was sent.
const answering = (body) =>
  fakeCli(`
let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
${body}
});
`);

// --- the shared schema ------------------------------------------------------

test('the op vocabulary is one list, and the doctor and providers see the same one', () => {
  // If a seventh op type is added, it has to be added here — which is the whole
  // reason this file exists rather than a copy inside each provider.
  assert.deepEqual(OP_TYPES, ['setText', 'setInner', 'setAttr', 'insert', 'move', 'remove']);
  assert.equal(TOOL_NAME, 'emit_ops');
  assert.deepEqual(TOOL_PARAMETERS.required, ['note', 'ops']);
  assert.deepEqual(TOOL_PARAMETERS.properties.ops.items.properties.type.enum, OP_TYPES);
});

// --- splitting the command --------------------------------------------------

test('a command splits on spaces but not inside quotes', () => {
  assert.deepEqual(splitCommand('codex exec -'), ['codex', 'exec', '-']);
  assert.deepEqual(splitCommand('  copilot   -p  '), ['copilot', '-p']);
  assert.deepEqual(splitCommand('agent --system "be nice" -p'), [
    'agent',
    '--system',
    'be nice',
    '-p',
  ]);
  assert.deepEqual(splitCommand("agent --flag 'a b'"), ['agent', '--flag', 'a b']);
});

test('an unclosed quote is refused rather than guessed at', () => {
  assert.throws(() => splitCommand('agent --system "unterminated'), /unclosed/);
});

test('a backslash escapes a quote, which is how a prompt carries one', () => {
  assert.deepEqual(splitCommand('agent --system "say \\"hi\\""'), ['agent', '--system', 'say "hi"']);
  // Inside single quotes nothing is special, which is the point of them.
  assert.deepEqual(splitCommand("agent 'a\\b'"), ['agent', 'a\\b']);
});

// --- the CLI provider -------------------------------------------------------

test('ops are recovered from a CLI that wraps them in prose', async () => {
  // The reason extractJson is reused rather than requiring a bare JSON reply:
  // most agent CLIs say something before they answer.
  const fence = '```';
  const chatty = `
    console.log("Sure! Here's the change you asked for:");
    console.log(${JSON.stringify(`${fence}json`)});
    console.log(JSON.stringify({ note: 'renamed it', ops: [{ type: 'setText', id: 'a', text: 'Hi' }] }));
    console.log(${JSON.stringify(fence)});
    console.log('Let me know if you want anything else.');
  `;

  await withEnv({ MARBLE_CLI_CMD: answering(chatty), MARBLE_CLI_SYSTEM: 'prepend' }, async () => {
    const answer = await cli.complete({ system: 'S', user: 'U' });
    assert.equal(answer.note, 'renamed it');
    assert.deepEqual(answer.ops, [{ type: 'setText', id: 'a', text: 'Hi' }]);
  });
});

test('the prompt reaches the process on stdin, not on the command line', async () => {
  // A document's text is arbitrary bytes belonging to whoever wrote the
  // document. On a command line it stops being data.
  const echo = `console.log(JSON.stringify({ note: input.trim(), ops: [] }));`;

  await withEnv({ MARBLE_CLI_CMD: answering(echo), MARBLE_CLI_SYSTEM: 'prepend' }, async () => {
    const answer = await cli.complete({ system: 'CONTRACT', user: 'the question' });
    assert.match(answer.note, /CONTRACT/, 'the system prompt should be prepended');
    assert.match(answer.note, /the question/);
  });
});

test('a shell metacharacter in the prompt is data, not syntax', async () => {
  const echo = `console.log(JSON.stringify({ note: input.trim(), ops: [] }));`;
  const nasty = 'rm -rf $HOME; echo `whoami` && x || y > /tmp/marble-should-not-exist';

  await withEnv({ MARBLE_CLI_CMD: answering(echo), MARBLE_CLI_SYSTEM: 'prepend' }, async () => {
    const answer = await cli.complete({ system: '', user: nasty });
    assert.match(answer.note, /rm -rf \$HOME/, 'it should arrive verbatim');
  });
});

test('the system prompt can go on a flag instead', async () => {
  const showArgv = `
    const i = process.argv.indexOf('--system-prompt');
    console.log(JSON.stringify({ note: process.argv[i + 1], ops: [] }));
  `;
  await withEnv(
    {
      MARBLE_CLI_CMD: answering(showArgv),
      MARBLE_CLI_SYSTEM: 'flag:--system-prompt',
    },
    async () => {
      const answer = await cli.complete({ system: 'THE CONTRACT', user: 'q' });
      assert.equal(answer.note, 'THE CONTRACT');
    },
  );
});

test('the system prompt can go in the environment instead', async () => {
  const showEnv = `console.log(JSON.stringify({ note: process.env.SYS ?? '', ops: [] }));`;
  await withEnv(
    { MARBLE_CLI_CMD: answering(showEnv), MARBLE_CLI_SYSTEM: 'env:SYS' },
    async () => {
      const answer = await cli.complete({ system: 'THE CONTRACT', user: 'q' });
      assert.equal(answer.note, 'THE CONTRACT');
    },
  );
});

test('a silent process is given up on, and says so', async () => {
  // The watchdog measures silence rather than duration, so a fast idle bound is
  // enough to test it without waiting.
  const silent = fakeCli('setTimeout(() => {}, 10_000);');
  await withEnv(
    { MARBLE_CLI_CMD: silent, MARBLE_INTENT_IDLE: '600', MARBLE_CLI_ATTEMPTS: '1' },
    async () => {
      await assert.rejects(cli.complete({ system: '', user: 'q' }), /went quiet/);
    },
  );
});

test('a command that is not there names itself', async () => {
  await withEnv(
    { MARBLE_CLI_CMD: 'marble-no-such-binary-anywhere', MARBLE_CLI_ATTEMPTS: '1' },
    async () => {
      await assert.rejects(cli.complete({ system: '', user: 'q' }), /not on PATH/);
    },
  );
});

test('a reply with no JSON in it fails after retrying', async () => {
  const useless = answering(`console.log('I would rather not.');`);
  await withEnv({ MARBLE_CLI_CMD: useless, MARBLE_CLI_ATTEMPTS: '2' }, async () => {
    await assert.rejects(cli.complete({ system: '', user: 'q' }), /no JSON object/);
  });
});

test('the text fast path is off unless it is asked for', async () => {
  // A chatty CLI would answer "Here's your phrase: …" and the whole sentence
  // would land in the document.
  assert.equal(typeof cli.completeText, 'undefined');
});

// --- choosing between them --------------------------------------------------

test('an explicitly named command outranks a key left over in the shell', async () => {
  await withEnv(
    {
      MARBLE_PROVIDER: undefined,
      MARBLE_CLI_CMD: 'codex exec -',
      ANTHROPIC_API_KEY: 'sk-ant-whatever',
      OPENAI_API_KEY: 'sk-whatever',
    },
    () => assert.equal(chooseProvider(), 'cli'),
  );
});

test('keys are used in order when no command was named', async () => {
  await withEnv(
    { MARBLE_PROVIDER: undefined, MARBLE_CLI_CMD: undefined, ANTHROPIC_API_KEY: 'sk-ant' },
    () => assert.equal(chooseProvider(), 'anthropic'),
  );
  await withEnv(
    {
      MARBLE_PROVIDER: undefined,
      MARBLE_CLI_CMD: undefined,
      ANTHROPIC_API_KEY: undefined,
      OPENAI_API_KEY: 'sk-openai',
    },
    () => assert.equal(chooseProvider(), 'openai'),
  );
});

test('an empty MARBLE_CLI_CMD is not a configured provider', async () => {
  await withEnv(
    {
      MARBLE_PROVIDER: undefined,
      MARBLE_CLI_CMD: '   ',
      ANTHROPIC_API_KEY: 'sk-ant',
    },
    () => assert.equal(chooseProvider(), 'anthropic'),
  );
});

test('an unknown provider name is refused, whoever chose it', async () => {
  await withEnv({ MARBLE_PROVIDER: undefined }, () => {
    assert.throws(() => chooseProvider('nonesuch'), /unknown provider/);
  });
});

// --- the OpenAI-shaped provider ---------------------------------------------

// A local server speaking chat-completions, so nothing leaves the machine.
async function fakeOpenAI(frames) {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const frame of frames) res.write(`data: ${JSON.stringify(frame)}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  });
  await new Promise((r) => server.listen(0, r));
  return { url: `http://localhost:${server.address().port}/v1`, close: () => server.close() };
}

const toolFrame = (args) => ({
  choices: [{ delta: { tool_calls: [{ function: { arguments: args } }] } }],
});

test('tool-call arguments are reassembled across deltas', async () => {
  const whole = JSON.stringify({ note: 'moved it', ops: [{ type: 'move', id: 'a' }] });
  // Split mid-token on purpose: the arguments arrive as a string in pieces, and
  // parsing them as they grow is the bug this guards against.
  const frames = [
    toolFrame(whole.slice(0, 9)),
    toolFrame(whole.slice(9, 20)),
    toolFrame(whole.slice(20)),
  ];

  const fake = await fakeOpenAI(frames);
  try {
    const openai = (await import('../server/providers/openai.js')).default;
    await withEnv({ MARBLE_OPENAI_BASE_URL: fake.url, OPENAI_API_KEY: 'test' }, async () => {
      const answer = await openai.complete({ system: 'S', user: 'U' });
      assert.equal(answer.note, 'moved it');
      assert.deepEqual(answer.ops, [{ type: 'move', id: 'a' }]);
    });
  } finally {
    fake.close();
  }
});

test('a server that ignores tool_choice still gets read', async () => {
  // Plenty of OpenAI-compatible servers do. The prose is all there is, and it is
  // exactly what extractJson is for.
  const prose = 'Here you go:\n```json\n{"note":"ok","ops":[]}\n```';
  const frames = [...prose].map((char) => ({ choices: [{ delta: { content: char } }] }));

  const fake = await fakeOpenAI(frames);
  try {
    const openai = (await import('../server/providers/openai.js')).default;
    await withEnv({ MARBLE_OPENAI_BASE_URL: fake.url, OPENAI_API_KEY: 'test' }, async () => {
      const answer = await openai.complete({ system: 'S', user: 'U' });
      assert.equal(answer.note, 'ok');
    });
  } finally {
    fake.close();
  }
});

test('an answer with neither a tool call nor prose says which happened', async () => {
  const fake = await fakeOpenAI([{ choices: [{ delta: {} }] }]);
  try {
    const openai = (await import('../server/providers/openai.js')).default;
    await withEnv({ MARBLE_OPENAI_BASE_URL: fake.url, OPENAI_API_KEY: 'test' }, async () => {
      await assert.rejects(openai.complete({ system: 'S', user: 'U' }), /without calling emit_ops/);
    });
  } finally {
    fake.close();
  }
});

// Finding the claude CLI must not go through a shell: Node deprecates passing
// arguments to a shell (DEP0190), and every host printed the warning at boot.
test('finding claude on PATH needs no shell, and finds it only when it is there', async () => {
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onpath-'));
  fs.writeFileSync(path.join(dir, 'claude'), '#!/bin/sh\n', { mode: 0o755 });
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'onpath-none-'));
  const choose = (PATH) => spawnSync(process.execPath, ['--throw-deprecation', '--input-type=module', '-e',
    `import { chooseProvider } from ${JSON.stringify(new URL('../server/providers/index.js', import.meta.url).href)}; console.log(String(chooseProvider()));`,
  ], { env: { PATH, HOME: os.tmpdir() }, encoding: 'utf8' });
  const found = choose(dir);
  assert.equal(found.status, 0, found.stderr);
  assert.equal(found.stdout.trim(), 'claude-cli');
  const none = choose(empty);
  assert.equal(none.status, 0, none.stderr);
  assert.equal(none.stdout.trim(), 'null');
});
