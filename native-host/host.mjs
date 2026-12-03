#!/usr/bin/env node
// LIVE Copilot local helper: a Chrome native messaging host that runs the person's own Claude Code CLI.
// Chrome starts it (through run.sh, which install.sh writes) when the extension connects, and stops it
// when the extension disconnects. Messages are 4-byte little-endian length + JSON, both ways.
//
// Requests from the extension:
//   { id, kind: 'ping' }                                   -> { id, ok, version, claude }
//   { id, kind: 'analyze', prompt, schema, model }         -> { id, ok, result }   (live-insights skill as system prompt)
//   { id, kind: 'json', system, prompt, schema, model }    -> { id, ok, result }   (one-off task, e.g. summary bullets)
// One claude call runs at a time; requests queue.

import { spawn, execFile } from 'node:child_process';
import { readFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const VERSION = '1.1.0';
const HOME = join(homedir(), '.live-copilot');
const WORK = join(HOME, 'work'); // empty folder, so no project CLAUDE.md or settings get picked up
const LOG = join(HOME, 'helper.log');
const CLAUDE = process.env.LIVE_COPILOT_CLAUDE || 'claude';
mkdirSync(WORK, { recursive: true });

const log = (...a) => {
  try {
    appendFileSync(LOG, `${new Date().toISOString()} ${a.join(' ')}\n`);
  } catch {}
};

function skillRubric() {
  for (const p of [join(homedir(), '.claude/skills/live-insights/SKILL.md'), join(HOME, 'skill/live-insights/SKILL.md')]) {
    try {
      return readFileSync(p, 'utf8').replace(/^---[\s\S]*?---\s*/, '');
    } catch {}
  }
  throw new Error('live-insights skill not found. Run native-host/install.sh again.');
}

function send(obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length, 0);
  process.stdout.write(Buffer.concat([head, body]));
}

function claudeVersion() {
  return new Promise((res) => execFile(CLAUDE, ['--version'], { timeout: 10_000 }, (err, out) => res(err ? null : String(out).trim())));
}

/** Runs `claude -p` once: no tools, no session saved, structured JSON out. The prompt goes in on stdin. */
function runClaude({ system, prompt, schema, model }) {
  return new Promise((resolve, reject) => {
    // Lean run: no tools, MCP servers, settings, plugins' slash commands or saved session. Thinking off:
    // with it on, every call spent 5-6K tokens thinking and took 40-60 s; off, about 7 s with the same answers' shape.
    const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--system-prompt', system];
    if (schema) args.push('--json-schema', JSON.stringify(schema));
    if (model && model !== 'default') args.push('--model', model);
    const t0 = Date.now();
    const child = spawn(CLAUDE, args, { cwd: WORK, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'live-copilot', MAX_THINKING_TOKENS: '0' } });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), 85_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(e.code === 'ENOENT' ? 'Claude Code CLI not found. Install it, then run native-host/install.sh again.' : e.message));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      log(`claude exit ${code} in ${Date.now() - t0}ms`);
      let j;
      try {
        j = JSON.parse(out);
      } catch {
        return reject(new Error((err || out || `claude exited with ${code}`).trim().slice(0, 300)));
      }
      if (j.is_error) return reject(new Error(String(j.result || j.error || 'claude error').slice(0, 300)));
      // With --json-schema the parsed object is in structured_output; otherwise parse the text result.
      resolve(j.structured_output ?? j.result);
    });
    child.stdin.end(prompt);
  });
}

let chain = Promise.resolve();
async function handle(msg) {
  const { id, kind } = msg;
  try {
    if (kind === 'ping') {
      const v = await claudeVersion();
      return send(v ? { id, ok: true, version: VERSION, claude: v } : { id, ok: true, version: VERSION, claude: null, error: `Claude Code CLI not found (${CLAUDE})` });
    }
    if (kind === 'analyze' || kind === 'json') {
      const system = kind === 'analyze' ? skillRubric() : String(msg.system || '');
      const result = await (chain = chain.then(
        () => runClaude({ system, prompt: String(msg.prompt || ''), schema: msg.schema, model: msg.model }),
        () => runClaude({ system, prompt: String(msg.prompt || ''), schema: msg.schema, model: msg.model }),
      ));
      return send({ id, ok: true, result });
    }
    send({ id, ok: false, error: `unknown kind ${kind}` });
  } catch (e) {
    log('error', e.message);
    send({ id, ok: false, error: e.message });
  }
}

let buf = Buffer.alloc(0);
process.stdin.on('data', (d) => {
  buf = Buffer.concat([buf, d]);
  while (buf.length >= 4) {
    const n = buf.readUInt32LE(0);
    if (buf.length < 4 + n) break;
    const body = buf.subarray(4, 4 + n).toString('utf8');
    buf = buf.subarray(4 + n);
    try {
      void handle(JSON.parse(body));
    } catch (e) {
      log('bad message', e.message);
    }
  }
});
process.stdin.on('end', () => process.exit(0));
log('started', VERSION);
