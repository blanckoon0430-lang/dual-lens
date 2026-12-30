// 시험할 때 claude와 codex 자리에 놓는 대역. 진짜처럼 파일 도구(tools.js)를 직접 켜서 쓰고, 계획에 적힌 대로 답한다.
// 계획은 DUAL_LENS_FAKE 폴더의 plan.json이다: { "claude": [부를 때마다 할 일], "gpt": [...] }, 할 일은 { "tools": [["edit_file", {...}]], "text": "답", "wait": 밀리초, "fail": "오류" }. 답에 {{버튼 "저장"}}이라고 적으면 화면에 있는 것의 목록에서 찾은 그 번호가 된다. "part"를 적으면 답의 그 앞부분만 먼저 보내고 기다린다(claude만. codex는 답을 한꺼번에 준다).
// "unknown": ["옵션"]을 적으면 그 옵션을 모르는 버전처럼 군다. 받은 프롬프트와 옵션은 같은 폴더의 log.jsonl에 남긴다.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const dir = process.env.DUAL_LENS_FAKE, wait = ms => new Promise(r => setTimeout(r, ms)), out = x => process.stdout.write(`${typeof x === 'string' ? x : JSON.stringify(x)}\n`);
// 진짜 프로그램이 주는 목록에서 우리가 읽는 것만 적었다.
const CLAUDE = [['default', 'Default (recommended)', 'Sonnet 5.6 · Everyday', 'claude-sonnet-5-6'], ['opus', 'Opus', 'Opus 5.6 · Complex work', 'claude-opus-5-6'], ['sonnet', 'Sonnet', 'Sonnet 5.6 · Everyday', 'claude-sonnet-5-6'], ['haiku', 'Haiku', 'Haiku 5.5 · Quick', 'claude-haiku-5-5']]
  .map(([value, displayName, description, resolvedModel]) => ({ value, displayName, description, resolvedModel, supportsEffort: value !== 'haiku', ...(value !== 'haiku' && { supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] }) }));
const MODELS = [['gpt-6-luna', 'GPT-6-Luna', 8, 'max'], ['gpt-6.2-sol', 'GPT-6.2-Sol', 2, 'ultra'], ['gpt-6.3-astra', 'GPT-6.3-Astra', 1, 'xhigh'], ['gpt-5.5', 'GPT-5.5', 14, 'xhigh', 'gpt-6-sol'], ['codex-auto-review', 'Codex Auto Review', 43, 'max', null, 'hide']]
  .map(([slug, display_name, priority, top, upgrade, visibility = 'list']) => { const all = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']; return { slug, display_name, priority, upgrade: upgrade ? { model: upgrade } : null, visibility, supported_reasoning_levels: all.slice(0, all.indexOf(top) + 1).map(effort => ({ effort })) }; });
export async function fake(who) {
  const a = process.argv.slice(2), after = f => a.includes(f) ? a[a.indexOf(f) + 1] : '';
  if (a[0] === '--version') return out(who === 'claude' ? '2.1.358 (Claude Code)' : 'codex-cli 0.180.0');
  if (a[0] === 'auth') return out({ loggedIn: true, authMethod: 'claude.ai' });
  if (a[0] === 'login') return out('Logged in using ChatGPT');
  if (a[0] === '--help') return out('--tools --strict-mcp-config --mcp-config --permission-mode --include-partial-messages --no-session-persistence --safe-mode --restricted --model --effort <level> (low, medium, high, xhigh, max)');
  const read = () => JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8')), strange = (read().unknown || []).find(k => a.some(x => x.startsWith(`${k}=`)));
  if (strange) { process.stderr.write(`Error: unknown configuration field ${strange}\n`); process.exitCode = 1; return; }
  if (a[0] === 'features') return out('shell_tool stable true');
  if (a[1] === '--help') return out('--sandbox --json --ephemeral --ignore-user-config --ignore-rules --web-search --model --effort --color --cd');
  if (a[0] === 'debug') return out({ models: MODELS });
  let input = ''; for await (const d of process.stdin) input += d;
  if (/"subtype":"initialize"/.test(input)) return out({ type: 'control_response', response: { response: { models: CLAUDE } } });
  const plan = read(), n = fs.existsSync(path.join(dir, 'log.jsonl')) ? fs.readFileSync(path.join(dir, 'log.jsonl'), 'utf8').split('\n').filter(l => l.startsWith(`{"who":"${who}"`)).length : 0;
  const system = who === 'claude' ? after('--system-prompt') : '', prompt = who === 'claude' ? JSON.parse(input).message.content.at(-1).text : input;
  fs.appendFileSync(path.join(dir, 'log.jsonl'), `${JSON.stringify({ who, system, prompt, args: a.filter(x => x !== system) })}\n`);
  const act = plan[who][n] || { text: '더 할 일이 없어요.' };
  if (act.text) act.text = act.text.replace(/\{\{(.+?)\}\}/g, (all, name) => prompt.split('\n').map(l => /^(\d+)\. (.*) \(\d+%, \d+%\)$/.exec(l)).find(m => m?.[2] === name)?.[1] || all);
  const { command, args, env } = who === 'claude' ? (a.includes('--mcp-config') ? JSON.parse(fs.readFileSync(after('--mcp-config'), 'utf8')).mcpServers.files : {}) : Object.fromEntries(a.filter(x => /^mcp_servers\.files\.(command|args)=/.test(x)).map(x => [x.split('=')[0].slice(18), JSON.parse(x.slice(x.indexOf('=') + 1))]));
  if (act.tools) {
    const p = spawn(command, args, { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ...env }, stdio: ['pipe', 'pipe', 'inherit'] }), lines = createInterface({ input: p.stdout })[Symbol.asyncIterator](); let id = 0;
    const call = async (method, params) => { p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })}\n`); return JSON.parse((await lines.next()).value).result; };
    await call('initialize', { protocolVersion: '2025-06-18' });
    for (const [name, input] of act.tools) {
      if (who === 'claude') out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: `mcp__files__${name}`, input }] } }); else out({ type: 'item.started', item: { type: 'mcp_tool_call', server: 'files', tool: name, arguments: input } });
      const r = await call('tools/call', { name, arguments: input }); fs.appendFileSync(path.join(dir, 'tools.txt'), `${who} ${name}: ${r.content[0].text}\n`); if (act.slow) await wait(act.slow);
    }
    p.stdin.end();
  }
  const start = () => out({ type: 'stream_event', event: { type: 'message_start', message: { model: act.model || CLAUDE.find(m => m.value === (after('--model') || 'default'))?.resolvedModel } } }), type = text => out({ type: 'stream_event', event: { delta: { type: 'text_delta', text } } }), part = who === 'claude' && act.part || '';
  if (part) { start(); type(part); }
  if (act.wait) await wait(act.wait);
  if (act.fail) { if (who === 'claude') out({ type: 'result', subtype: 'success', is_error: true, result: act.fail }); else out({ type: 'turn.failed', error: { message: act.fail } }); return; }
  if (who === 'claude') { if (!part) start(); type(act.text.slice(part.length)); out({ type: 'result', subtype: 'success', result: act.text }); }
  else { out({ type: 'item.completed', item: { type: 'agent_message', text: act.text } }); out({ type: 'turn.completed' }); }
}
