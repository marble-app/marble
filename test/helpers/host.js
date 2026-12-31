// A real host on a folder of its own, and pages of it that are only HTTP.
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => ok(port)); }); });
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(what, { within = 8000, every = 25, says = 'what was waited for' } = {}) {
  const end = Date.now() + within;
  for (;;) { const got = await what(); if (got) return got; if (Date.now() > end) throw new Error(`timed out: ${says}`); await sleep(every); }
}

export async function startHost(env = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'marble-together-'));
  const port = await freePort(), url = `http://localhost:${port}`;
  let child = null, said = '';
  const host = {
    dir, url,
    file: (n) => path.join(dir, `${n}.mrbl`),
    read: (n) => fs.readFile(host.file(n), 'utf8'),
    log: () => said,
    async start() {
      child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(port), MARBLE_APPS: dir, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
      for (const s of [child.stdout, child.stderr]) s.on('data', (c) => { said += c; });
      await until(() => fetch(`${url}/docs`).then((r) => r.ok).catch(() => false), { says: `the host to start\n${said}` });
    },
    async stop() { if (!child) return; const c = child; child = null; c.kill(); await new Promise((r) => c.once('exit', r)); },
    async end() { await host.stop(); await fs.rm(dir, { recursive: true, force: true }); },
    async make(n, html) { await fs.writeFile(host.file(n), html); await fetch(`${url}/a/${n}`); },
  };
  await host.start();
  return host;
}

// One browser tab of somebody's, without the browser: what it sends and hears.
export function writer(host, app, me, { who = me, client = `${me}-1`, by } = {}) {
  let n = 0;
  const w = {
    at: app, v: null, together: null, heard: [],
    q: (more) => new URLSearchParams({ app: w.at, client, me, ...(who ? { who } : {}), ...(by ? { by } : {}), ...more }),
    async read(key = w.at) { const res = await fetch(`${host.url}/source?app=${encodeURIComponent(key)}`); w.v = Number(res.headers.get('x-marble-version')); return res.text(); },
    async post(ops, more = {}) {
      if (w.v === null) await w.read();
      const res = await fetch(`${host.url}/ops?${w.q({ base: w.v, both: 1, batch: `${client}-${n += 1}`, ...more })}`, { method: 'POST', body: JSON.stringify([ops].flat()) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      // As a page does it: into their own version, back out of one, or on.
      if (data.drafted) { w.at = data.drafted.key; await w.read(); } else if (data.moved) { w.at = data.moved; await w.read(); } else w.v = data.v;
      return data;
    },
    async ask(what, more = {}) {
      const res = await fetch(`${host.url}/together?${new URLSearchParams({ app, client, me, ...(who ? { who } : {}), ...(by ? { by } : {}) })}`, { method: 'POST', body: JSON.stringify({ do: what, ...more }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      return data;
    },
    state: async () => (await fetch(`${host.url}/together?app=${app}`)).json(),
    see: async (draft, pieces) => (await fetch(`${host.url}/together?${new URLSearchParams({ app, draft, ...(pieces ? { pieces } : {}) })}`)).json(),
    async listen() {
      const stop = new AbortController();
      const res = await fetch(`${host.url}/events?${w.q({})}`, { signal: stop.signal });
      (async () => {
        let buf = ''; const dec = new TextDecoder();
        for await (const c of res.body) {
          buf += dec.decode(c, { stream: true });
          for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
            const type = buf.slice(0, i).match(/^event: (.*)$/m)?.[1], data = buf.slice(0, i).match(/^data: (.*)$/m)?.[1];
            if (!type || !data) continue;
            const frame = JSON.parse(data);
            if (type === 'together') w.together = frame;
            w.heard.push({ type, ...frame });
          }
        }
      })().catch(() => {});
      w.leave = () => stop.abort();
      return w;
    },
    leave() {},
  };
  return w;
}
