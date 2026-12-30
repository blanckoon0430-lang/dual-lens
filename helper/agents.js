// Claude Code와 Codex를 구독 로그인 그대로 실행한다. 질문할 때는 답만 하게 하고, 맡긴 일에서는 우리 파일 도구(tools.js)만 준다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { system } from './prompt.js';

const WIN = process.platform === 'win32', TOOLS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tools.js'), MINUTE = 60 * 1000;
export const COMMAND = { claude: 'claude', gpt: 'codex' };

// API 키가 PC에 설정돼 있으면 구독 대신 키로 요금이 나갈 수 있어서 빼고 실행한다.
const DROP = /^(ANTHROPIC_(API_KEY|AUTH_TOKEN|BASE_URL)|CLAUDE_CODE_USE_\w+|CLAUDECODE|CLAUDE_CODE_(ENTRYPOINT|SESSION_ID|SSE_PORT)|OPENAI_(API_KEY|BASE_URL)|CODEX_API_KEY)$/i;
export function cleanEnv(env = process.env) {
  return { ...Object.fromEntries(Object.entries(env).filter(([k]) => !DROP.test(k))), ENABLE_CLAUDEAI_MCP_SERVERS: 'false', NO_COLOR: '1' };
}

/* ---------- 실행 파일 찾기 ---------- */

export function places(name, env = process.env, win = WIN) {
  const P = win ? path.win32 : path.posix;
  let list = (env.PATH || env.Path || '').split(win ? ';' : ':').map(d => d.replace(/^"|"$/g, '')).filter(Boolean);
  const home = env.USERPROFILE || env.HOME || os.homedir();
  // 윈도우에서는 공식 설치 위치를 먼저 본다. 방금 설치하면 PATH에 아직 없고, WindowsApps에는 이름만 같은 앱 바로가기가 있을 수 있다.
  if (win) list = [P.join(home, '.local', 'bin'), ...(env.LOCALAPPDATA ? [P.join(env.LOCALAPPDATA, 'Programs', 'OpenAI', 'Codex', 'bin')] : []), ...(env.APPDATA ? [P.join(env.APPDATA, 'npm')] : []),
    ...(env.LOCALAPPDATA ? [P.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links')] : []), ...list.filter(d => !/[\\/]WindowsApps[\\/]?$/i.test(d))];
  else list.push(P.join(home, '.local', 'bin'), '/usr/local/bin');
  return list.flatMap(d => (win ? ['.exe', '.cmd', '.bat'] : ['']).map(ext => P.join(d, name + ext)));
}

// npm이 만든 .cmd는 진짜 프로그램을 부르는 껍데기다. 껍데기를 거치지 않아야 글자가 깨지거나 명령이 섞이지 않는다.
export function unwrap(file, text, node = process.execPath) {
  const m = [...text.matchAll(/"%(?:~dp0|dp0%)\\?([^"%]+\.(?:c?js|mjs|exe))"[^\r\n]*%\*/gi)].at(-1);
  if (!m) return null;
  const target = path.win32.join(path.win32.dirname(file), m[1]);
  return /\.exe$/i.test(target) ? { cmd: target, pre: [] } : { cmd: node, pre: [target] };
}

// npm으로 설치한 것은 자바스크립트라서 Node.js로 연다. 창이 없는 이 프로그램으로 열면 그 안에서 켜지는 명령마다 검은 창이 새로 뜬다.
// 그래서 PC에 있는 node.exe를 먼저 쓰고, 못 찾을 때만 이 프로그램이 그 역할을 한다.
export function nodeFor(file, env = process.env, has = f => fs.existsSync(f)) {
  const P = path.win32, dirs = [P.dirname(file), ...(env.PATH || env.Path || '').split(';').map(d => d.replace(/^"|"$/g, '')).filter(Boolean), P.join(env.ProgramFiles || 'C:\\Program Files', 'nodejs')];
  return dirs.map(d => P.join(d, 'node.exe')).find(has) || process.execPath;
}

export function locate(name) {
  for (const file of places(name)) {
    try { if (!fs.statSync(file).isFile()) continue; if (!WIN) fs.accessSync(file, fs.constants.X_OK); } catch { continue; }
    if (!/\.(cmd|bat)$/i.test(file)) return { file, cmd: file, pre: [] };
    const real = unwrap(file, fs.readFileSync(file, 'utf8'), process.versions.electron ? nodeFor(file) : process.execPath);
    if (real) return { file, ...real };
    return { file, cmd: file, pre: [], shell: true };
  }
  return null;
}

const asNode = at => at.pre.length && at.cmd === process.execPath && process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {};
const quote = a => `"${String(a).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`.replace(/([()\][%!^"`<>&|;, *?])/g, '^$1');
function launch(at, args, { env, ...options }) {
  const o = { windowsHide: true, env: { ...cleanEnv(), ...asNode(at), ...env }, detached: !WIN, ...options };
  if (!at.shell) return spawn(at.cmd, [...at.pre, ...args], o);
  const line = [at.cmd.replace(/([()\][%!^"`<>&|;, *?])/g, '^$1'), ...args.map(a => quote(a).replace(/([()\][%!^"`<>&|;, *?])/g, '^$1'))].join(' ');
  return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], { ...o, windowsVerbatimArguments: true });
}
function kill(child) {
  if (child.exitCode !== null || !child.pid) return;
  if (WIN) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill());
  else try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
}

// out은 오류까지 함께, said는 표준 출력만 담는다. 켜지 못했거나 20초 안에 끝나지 않았으면 잘못된 답으로 읽지 않게 오류로 알린다.
function read(at, args, input) {
  return new Promise((done, fail) => {
    let out = '', said = '', late = false; const child = launch(at, args, { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => { late = true; kill(child); }, 20000);
    if (input) { child.stdin.on('error', () => {}); child.stdin.end(input); }
    child.stdout.setEncoding('utf8').on('data', d => { out += d; said += d; }); child.stderr.setEncoding('utf8').on('data', d => { out += d; });
    child.on('error', e => { clearTimeout(timer); fail(e); });
    child.on('close', code => { clearTimeout(timer); if (late) fail(new Error(`20초가 지나도 끝나지 않음: ${args.join(' ')}`)); else done({ code, out, said }); });
  });
}

/* ---------- 설치와 로그인 확인 ---------- */

export function readLogin(who, { code, out }) {
  if (who === 'gpt') return code !== 0 ? 'none' : /api key/i.test(out) ? 'key' : 'plan';
  let s = {}; try { s = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); } catch { return code === 0 ? 'plan' : 'none'; }
  return !s.loggedIn ? 'none' : /api_key|third_party/.test(s.authMethod || '') ? 'key' : 'plan';
}
export async function status(who) {
  const at = locate(COMMAND[who]);
  if (!at) return { found: false, login: 'none', version: '' };
  const [v, l] = await Promise.all([read(at, ['--version']), read(at, who === 'claude' ? ['auth', 'status'] : ['login', 'status'])]);
  return { found: true, login: readLogin(who, l), version: v.out.match(/\d+\.\d+\.\d+/)?.[0] || '' };
}

/* ---------- 실행 옵션. 설치된 버전이 아는 것만 쓴다 ---------- */

const OFF = ['shell_tool', 'unified_exec', 'unified_exec_tty', 'shell_snapshot', 'apps', 'plugins', 'remote_plugin', 'hooks', 'browser_use', 'browser_use_external', 'computer_use', 'in_app_browser', 'image_generation', 'multi_agent', 'view_image', 'memories', 'skill_mcp_dependency_install', 'tool_suggest', 'goals', 'sleep_tool', 'daemon_auto_start'];
const known = new Map();
async function abilities(who, at) {
  const key = `${at.file}:${fs.statSync(at.file).mtimeMs}`;
  if (!known.has(key)) known.set(key, Promise.all((who === 'claude' ? [['--help']] : [['exec', '--help'], ['features', 'list']]).map(a => read(at, a))));
  // 제대로 읽지 못했으면 켜지 않는다. 무엇을 꺼야 하는지 모르기 때문이다. 기억해 두지도 않아서 다음에 다시 읽는다.
  const all = await known.get(key).catch(e => { known.delete(key); throw e; }), no = all.find(r => r.code); if (no) { known.delete(key); throw new Error(no.out.slice(0, 300) || `종료 코드 ${no.code}`); }
  return { help: all[0].out, features: all[1]?.out || '' };
}

const old = what => Object.assign(new Error(what), { old: true });
const knows = help => f => new RegExp(`${f}\\b`).test(help);
// tools는 맡긴 일에서만 있다. Claude에게는 파일 도구를 적은 파일, Codex에게는 파일 도구를 켜는 옵션들(codexTools)이다.
// 이때는 웹 검색을 끈다. 코드를 읽은 AI가 밖으로 말을 걸 길을 두지 않는다. way는 사용자가 고른 모델과 추론 수준이고, 비어 있으면 그 프로그램의 기본을 쓴다.
export function claudeArgs(help, systemText, tools, way = {}) {
  const has = knows(help);
  // 이것들이 없으면 다른 도구를 막을 수 없으니 실행하지 않는다.
  for (const f of ['--tools', '--strict-mcp-config', '--permission-mode', ...(tools ? ['--mcp-config'] : [])]) if (!has(f)) throw old(f);
  return ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    ...(has('--include-partial-messages') ? ['--include-partial-messages'] : []),
    ...(has('--no-session-persistence') ? ['--no-session-persistence'] : []),
    ...(!tools && has('--safe-mode') ? ['--safe-mode'] : []), // 이것을 켜면 파일 도구까지 빠진다
    ...(has('--restricted') ? ['--restricted'] : tools && has('--setting-sources') ? ['--setting-sources', ''] : []),
    ...(way.model && has('--model') ? ['--model', way.model] : []), ...(way.effort && has('--effort') ? ['--effort', way.effort] : []),
    '--strict-mcp-config', ...(tools ? ['--mcp-config', tools, '--tools', '', '--allowedTools', 'mcp__files'] : ['--tools', 'WebSearch', '--allowedTools', 'WebSearch']), '--permission-mode', 'dontAsk', '--system-prompt', systemText];
}
export function codexArgs(help, features, { cwd, images = [], tools, way = {} }) {
  const has = knows(help);
  for (const f of ['--sandbox', ...(tools ? ['--ignore-user-config'] : [])]) if (!has(f)) throw old(f);
  const off = OFF.filter(f => new RegExp(`^${f}\\s.*\\btrue\\s*$`, 'm').test(features));
  // --image는 뒤에 오는 값을 계속 이미지로 읽으므로 맨 앞에 둔다.
  return ['exec', ...(images.length ? ['--image', ...images] : []), '--sandbox', 'read-only', '--json', '--skip-git-repo-check',
    ...(has('--ephemeral') ? ['--ephemeral'] : []), ...(has('--ignore-user-config') ? ['--ignore-user-config'] : []), ...(has('--ignore-rules') ? ['--ignore-rules'] : []),
    ...['--no-subagents', '--no-read-memories'].filter(has), ...(has('--web-search') ? ['--web-search', tools ? 'disabled' : 'cached'] : []),
    ...(way.model && has('--model') ? ['--model', way.model] : []), ...(!way.effort ? [] : has('--effort') ? ['--effort', way.effort] : ['-c', `model_reasoning_effort="${way.effort}"`]), ...off.flatMap(f => ['--disable', f]), ...(tools || []).flatMap(o => ['-c', o]), '--color', 'never', '--cd', cwd, '-'];
}

// 이 프로그램을 Node.js로 한 번 더 켜서 파일 도구로 쓴다. files는 { root, dir, name, mode }이다(tools.js).
const server = f => ({ command: process.execPath, args: [TOOLS, f.root, f.dir, f.name, f.mode], env: { ELECTRON_RUN_AS_NODE: '1' } });
// Codex는 모르는 옵션이 하나라도 있으면 켜지지 않는다. 버전마다 아는 것이 달라서 먼저 물어보고, 아는 것만 쓴다.
async function codexTools(at, f) {
  const { command, args } = server(f), key = `${at.file}:${fs.statSync(at.file).mtimeMs}:tools`;
  const must = [`mcp_servers.files.command=${JSON.stringify(command)}`, `mcp_servers.files.args=${JSON.stringify(args)}`, 'mcp_servers.files.env={ELECTRON_RUN_AS_NODE="1"}', 'mcp_servers.files.default_tools_approval_mode="approve"', 'mcp_servers.files.required=true'];
  const more = ['approval_policy="never"', 'tool_output_token_limit=100000', 'mcp_servers.files.startup_timeout_sec=60', 'mcp_servers.files.tool_timeout_sec=60', 'features.code_mode.direct_only_tool_namespaces=["mcp__files"]'];
  const takes = async list => (await read(at, ['features', 'list', ...list.flatMap(o => ['-c', o])])).code === 0;
  if (!known.has(key)) known.set(key, (async () => {
    if (await takes([...must, ...more])) return more;
    if (!await takes(must)) throw old('mcp_servers');
    const each = await Promise.all(more.map(o => takes([...must, o]))); return more.filter((_, i) => each[i]);
  })().catch(e => { known.delete(key); throw e; }));
  return [...must, ...await known.get(key)];
}

/* ---------- 고를 수 있는 모델과 추론 수준 ---------- */

export const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max']; // 두 프로그램이 같은 이름을 쓴다. 높일수록 오래 생각하고 구독 한도를 더 쓴다
// 고른 수준을 그 모델이 모르면, 그보다 낮은 것 가운데 가장 높은 것으로 낮춘다.
export const fit = (effort, levels) => levels.includes(effort) ? effort : LEVELS.slice(0, Math.max(0, LEVELS.indexOf(effort))).findLast(l => levels.includes(l)) || '';

// 설치된 프로그램에 물어본 목록이다. models는 [{ id, name, levels, paid }], usual은 고르지 않았을 때 쓰이는 모델의 이름(모르면 빈 글), levels는 그때 고를 수 있는 수준이다.
const HELLO = `${JSON.stringify({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } })}\n`; // 질문을 보내지 않으므로 구독 사용량을 쓰지 않는다
export function claudeModels(said, help) {
  const has = knows(help), text = help.split(/--effort\b/)[1]?.split(/\s--/)[0], levels = has('--effort') ? LEVELS.filter(l => new RegExp(`\\b${l}\\b`).test(text)) : [], can = m => m.supportsEffort === false ? [] : levels.filter(l => !m.supportedEffortLevels || m.supportedEffortLevels.includes(l));
  const all = said.split('\n').flatMap(l => { try { return JSON.parse(l).response?.response?.models || []; } catch { return []; } }), first = m => String(m.description || '').split(' · ')[0].trim();
  if (!has('--model')) return { models: [], usual: '', levels };
  if (!all.length) return { models: ['opus', 'sonnet', 'haiku'].map(id => ({ id, name: id[0].toUpperCase() + id.slice(1), levels })), usual: '', levels }; // 목록을 주지 않는 버전에서는 늘 최신을 가리키는 이름만
  const usual = all.find(m => m.value === 'default'), now = /^(?:Use the default model \(currently )?([A-Z][a-z]+ \d[\d.]*)\)?$/.exec(usual ? first(usual) : '')?.[1] || '';
  return { models: all.filter(m => m !== usual && ID.test(m.value)).map(m => ({ id: m.value, name: first(m).startsWith(m.displayName?.split(' ')[0]) && first(m).length <= 40 ? first(m) : m.displayName || m.value, real: m.resolvedModel, levels: can(m), ...(PAID.test(`${m.value} ${m.description}`) && { paid: true }) })), usual: now, levels: usual ? can(usual) : levels };
}
export function codexModels(said, help) {
  let all = []; try { all = JSON.parse(said.slice(said.indexOf('{'), said.lastIndexOf('}') + 1)).models || []; } catch { /* 목록을 주지 않는 버전 */ }
  const models = !knows(help)('--model') ? [] : all.filter(m => m.visibility === 'list' && !m.upgrade && ID.test(m.slug)).sort((a, b) => a.priority - b.priority) // 더 새 것으로 바꾸라고 적힌 옛 모델은 뺀다
    .map(m => ({ id: m.slug, name: m.display_name || m.slug, levels: LEVELS.filter(l => (m.supported_reasoning_levels || []).some(x => x.effort === l)) }));
  return { models, usual: '', levels: models.length ? LEVELS.filter(l => models.every(m => m.levels.includes(l))) : LEVELS.slice(0, 3) }; // 무엇이 기본인지 모르므로 모두가 아는 수준만
}
// 요금제에 따라 구독과 따로 요금이 나가는 모델. 이렇게 프로그램으로 부르면 묻지 않고 청구되므로(https://code.claude.com/docs/en/model-config) 고를 때 알려 준다.
const PAID = /fable|usage credits|extra usage/i;
const ID = /^[a-z0-9][\w.:[\]-]{0,80}$/i;
export async function choices(who) {
  const at = locate(COMMAND[who]); if (!at) return { models: [], usual: '', levels: [] };
  const { help } = await abilities(who, at), has = knows(help);
  if (who === 'gpt') return codexModels((await read(at, ['debug', 'models'])).said, help);
  return claudeModels(has('--model') && has('--strict-mcp-config') ? (await read(at, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', ...(has('--safe-mode') ? ['--safe-mode'] : []), '--strict-mcp-config', '--tools', '', '--permission-mode', 'dontAsk'], HELLO)).said : '', help);
}

/* ---------- 결과 읽기 ---------- */

const DOING = { list_files: '파일 찾는 중', search_files: '코드 찾는 중', read_file: '읽는 중', edit_file: '고치는 중', write_file: '쓰는 중', move_file: '옮기는 중', delete_file: '지우는 중' };
function doing(tool, input) {
  const name = String(input?.path || input?.from || '').split(/[\\/]/).filter(Boolean).at(-1);
  return !DOING[tool] ? '' : /^(list|search)_/.test(tool) ? DOING[tool] : `${name ? name.slice(0, 60) : '파일'} ${DOING[tool]}`;
}
export function reader(who, onText) {
  const r = { text: '', final: null, error: null, search: false, step: '' }, step = (tool, input) => { r.step = doing(tool, input) || r.step; onText(r); };
  r.line = line => {
    let d; try { d = JSON.parse(line); } catch { return; }
    if (who === 'claude') {
      const e = d.type === 'stream_event' && !d.parent_tool_use_id ? d.event : null;
      if (e?.type === 'message_start') { r.text = ''; r.model = e.message?.model || r.model; }
      if (e?.type === 'content_block_start' && /tool_use/.test(e.content_block?.type || '')) { if (/^mcp__files__/.test(e.content_block.name)) step(e.content_block.name.slice(12)); else { r.search = true; onText(r); } }
      if (d.type === 'assistant') for (const c of d.message?.content || []) if (c.type === 'tool_use' && /^mcp__files__/.test(c.name)) step(c.name.slice(12), c.input); // 무엇을 고치는지는 다 적은 뒤에야 온다
      if (d.type === 'system' && d.subtype === 'init' && /fail/.test(d.mcp_servers?.find(s => s.name === 'files')?.status || '')) r.broken = true;
      if (e?.delta?.type === 'text_delta') { r.text += e.delta.text; r.search = false; onText(r); }
      if (d.type === 'result') { if (d.is_error || d.subtype !== 'success') r.error = d.result || (d.errors || []).join(' ') || d.subtype; else r.final = d.result; }
    } else {
      if (d.type === 'item.started' && d.item?.type === 'web_search') { r.search = true; onText(r); }
      if (d.type === 'item.started' && d.item?.type === 'mcp_tool_call') step(d.item.tool, d.item.arguments);
      if (d.type === 'item.completed' && d.item?.type === 'agent_message') { r.final = r.text = d.item.text; r.search = false; onText(r); }
      if (d.type === 'turn.failed') r.error = d.error?.message || 'turn failed';
      if (d.type === 'error') r.last = d.message;
    }
  };
  return r;
}

const NAME = { claude: 'Claude', gpt: 'GPT' };
export function explain(who, raw) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim(), detail = text.slice(0, 300);
  const say = m => ({ message: m, detail });
  if (/requires? (usage credits|extra usage)|needs usage credits|(usage credits|extra usage) (are|is) required/i.test(text)) return say('고른 모델은 구독과 따로 요금이 나가요. 다른 모델로 바꾼 뒤 다시 눌러 주세요.');
  if (/usage limit|hit your .{0,20}limit|limit reached|rate.?limit|\b429\b|exceed your|out of (extra )?(usage|credits)|credit balance/i.test(text)) return say(`${NAME[who]} 구독 한도에 닿았어요. 한도가 풀린 뒤 다시 시도해 주세요.`);
  if (/not logged in|please run \/login|codex login|log ?in again|sign in|logged out|\b401\b|unauthorized|authenticat|invalid api key|token.{0,20}expired/i.test(text)) return say(`${NAME[who]} 로그인이 필요해요. PC의 Ambilens 설정에서 로그인해 주세요.`);
  if (/ENOTFOUND|ECONN|EAI_AGAIN|offline|\bdns\b|connection error|unable to connect|error sending request|stream disconnected|network/i.test(text)) return say('인터넷 연결을 확인해 주세요.');
  if (/issue with the selected model|\bmodel\b.{0,160}(not (supported|available|found)|(does|may) not exist|unavailable|not have access)|(effort|reasoning).{0,80}not supported/i.test(text)) return say('고른 모델이나 추론 수준을 지금 구독에서 쓸 수 없어요. 다른 것으로 바꾼 뒤 다시 눌러 주세요.');
  if (/required MCP servers? failed|mcp.{0,40}failed to (start|initialize)/i.test(text)) return say('파일을 여는 도구를 켜지 못했어요.');
  if (/unknown option|unexpected argument|unrecognized|unknown feature|invalid value|unknown configuration/i.test(text)) return say(`${COMMAND[who]}의 버전이 맞지 않아요. 최신 버전으로 업데이트해 주세요.`);
  return say(`${NAME[who]}가 답하지 못했어요.`);
}

/* ---------- 질문이나 맡긴 일 하나를 AI 하나에게 ---------- */

// 질문은 6분까지 기다린다. 맡긴 일은 오래 걸리는 것이 보통이라, 10분 동안 아무 움직임이 없거나 한 시간이 넘었을 때만 멈춘다.
const QUIET = { ask: 6 * MINUTE, work: 10 * MINUTE }, LONGEST = 60 * MINUTE;
const TITLE = { claude: 'Claude Code', gpt: 'Codex' };

// role은 맡긴 일에서 맡은 몫(dev나 review), files는 그때 줄 파일 도구가 볼 작업본이다. 질문할 때는 둘 다 없다. way는 사용자가 고른 모델, 추론 수준, 고정 프롬프트의 글이다.
export function run(who, { prompt, images = [], role, files, way = {} }, onProgress = () => {}) {
  let child = null, stopped = false;
  const stop = () => { stopped = true; if (child) kill(child); };
  const done = (async () => {
    const at = locate(COMMAND[who]);
    if (!at) return { error: { message: `${TITLE[who]}가 설치되어 있지 않아요. PC의 Ambilens 설정에서 설치해 주세요.`, detail: '' } };
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dual-lens-')); // 빈 폴더에서 실행해 PC의 다른 파일과 떼어 놓는다
    try {
      const can = await abilities(who, at), tools = files && (who === 'gpt' ? await codexTools(at, files) : path.join(temp, 'tools.json'));
      if (stopped) return { stopped: true };
      let args, input;
      if (who === 'claude') {
        if (tools) fs.writeFileSync(tools, JSON.stringify({ mcpServers: { files: { type: 'stdio', ...server(files) } } }));
        args = claudeArgs(can.help, system(who, role, way.prompt), tools, way);
        const content = [...images.map(file => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: fs.readFileSync(file).toString('base64') } })), { type: 'text', text: prompt }];
        input = `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`;
      } else {
        args = codexArgs(can.help, can.features, { cwd: temp, images, tools, way });
        input = `${system(who, role, way.prompt)}\n\n${prompt}`;
      }
      return await new Promise(resolve => {
        const r = reader(who, onProgress); let rest = '', err = '', late = '';
        const env = { ...(files && { MAX_MCP_OUTPUT_TOKENS: '100000', MCP_TIMEOUT: '60000' }), ...(way.effort && { CLAUDE_CODE_EFFORT_LEVEL: undefined }) }; // PC에 정해 둔 수준이 고른 것보다 앞서지 않게 한다
        child = launch(at, args, { cwd: temp, stdio: ['pipe', 'pipe', 'pipe'], env });
        if (stopped) kill(child);
        const end = why => { late ||= why; kill(child); }, quiet = setTimeout(end, files ? QUIET.work : QUIET.ask, files ? '10분 동안 아무 움직임이 없어서 멈췄어요.' : '6분이 지나도 답이 없어서 멈췄어요.'), longest = setTimeout(end, LONGEST, '한 시간이 지나도 끝나지 않아서 멈췄어요.');
        const over = () => { clearTimeout(quiet); clearTimeout(longest); };
        child.stdin.on('error', () => {}); child.stdin.end(input);
        child.stdout.setEncoding('utf8').on('data', d => { if (files) quiet.refresh(); rest += d; const lines = rest.split('\n'); rest = lines.pop(); lines.forEach(r.line); if (r.broken) end('파일을 여는 도구를 켜지 못했어요.'); });
        child.stderr.setEncoding('utf8').on('data', d => { err = (err + d).slice(-4000); });
        child.on('error', e => { over(); resolve({ error: explain(who, e.message) }); });
        child.on('close', code => {
          over(); if (rest) r.line(rest);
          if (stopped) return resolve({ stopped: true });
          if (late) return resolve({ error: { message: late, detail: '' } });
          if (r.final != null && !r.error) return resolve({ text: r.final, model: r.model });
          resolve({ error: explain(who, r.error || r.last || err || `종료 코드 ${code}`) });
        });
      });
    } catch (e) {
      return { error: e.old ? { message: `${TITLE[who]}가 오래된 버전이에요. 업데이트해 주세요.`, detail: '' } : explain(who, e.message) };
    } finally { fs.rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }, () => {}); }
  })();
  return { done, stop };
}
