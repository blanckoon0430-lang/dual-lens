// 시험에서 함께 쓰는 것: 임시 폴더, 작은 프로젝트, 가짜 claude와 codex(fake-ai.mjs)로 통째로 돌리는 도우미.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { Work } from '../helper/work.js';

const made = [];
export const temp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dual-lens-test-'))); made.push(d); return d; };
test.after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

// 작은 프로젝트와 작업본을 만든다. files는 {경로: 글이나 Buffer}이다.
export function setup(files) {
  const root = temp(), dir = temp();
  for (const [p, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), b); }
  return { root, dir, work: new Work(root, dir, '1'), read: p => fs.readFileSync(path.join(root, p)), has: p => fs.existsSync(path.join(root, p)) };
}

export const pause = ms => new Promise(r => setTimeout(r, ms));
const free = () => new Promise(ok => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); }); // 시험 파일들이 한꺼번에 돌아도 겹치지 않게 빈 포트를 받는다
export async function helper(plan, { files = { 'src/app.js': 'const color = "red";\n', 'AGENTS.md': '# 규칙\n- 세미콜론을 쓴다\n' }, sites = '' } = {}) {
  const home = temp(), fake = temp(), bin = temp(), store = temp(), { root, read, has } = setup(files), port = await free();
  const set = p => { fs.writeFileSync(path.join(fake, 'plan.json'), JSON.stringify(p)); fs.rmSync(path.join(fake, 'log.jsonl'), { force: true }); fs.rmSync(path.join(fake, 'tools.txt'), { force: true }); }; set(plan);
  for (const [name, who] of [['claude', 'claude'], ['codex', 'gpt']]) fs.writeFileSync(path.join(bin, name), `#!${process.execPath}\nimport(${JSON.stringify(path.join(import.meta.dirname, 'fake-ai.mjs'))}).then(m => m.fake('${who}'));\n`, { mode: 0o755 });
  const base = `http://127.0.0.1:${port}`, h = { root, read, has, set, home, store, base }; let child, token;
  h.start = async () => {
    child = spawn(process.execPath, ['helper/server.js'], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, DUAL_LENS_PORT: String(port), DUAL_LENS_HOME: home, DUAL_LENS_FAKE: fake, PATH: `${bin}:${process.env.PATH}` }, stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise(r => child.stdout.once('data', r)); token = (await (await fetch(`${base}/api/hello`, { method: 'POST', headers: { origin: base } })).json()).token;
  };
  h.stop = async (signal = 'SIGTERM') => { const end = new Promise(r => child.on('close', r)); child.kill(signal); await end; };
  h.call = async (route, body, as = token) => { const [method, url] = route.split(' '), r = await fetch(`${base}/api/${url}`, { method, headers: { authorization: `Bearer ${as}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return { code: r.status, ...await r.json() }; };
  h.thread = async id => (await h.call(`GET thread?id=${encodeURIComponent(id)}`)).thread;
  h.until = async (id, ok = t => t.turns.at(-1).work.state !== 'run') => { for (let i = 0; i < 400; i++) { const t = await h.thread(id); if (ok(t)) return t; await pause(25); } throw new Error(`끝나지 않음: ${JSON.stringify(await h.thread(id))}`); };
  h.log = () => fs.readFileSync(path.join(fake, 'log.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)); h.tools = () => fs.readFileSync(path.join(fake, 'tools.txt'), 'utf8');
  await h.start(); await h.call('POST store', { path: store }); h.project = (await h.call('POST project', { path: root, name: '쇼핑몰', sites })).project;
  return h;
}
