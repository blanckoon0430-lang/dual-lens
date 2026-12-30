// 두 AI에게 주는 파일 도구(MCP). Claude Code와 Codex가 이 파일을 따로 켜고 표준 입출력으로 말을 주고받는다.
// 원본은 읽기만 하고, 고친 것은 작업본에만 쓴다. 검토하는 AI에게는 읽는 도구만 준다.
// 켜는 법: node tools.js <프로젝트 폴더> <작업본 폴더> <이름> <write|read>
import { createInterface } from 'node:readline';
import { Work } from './work.js';

const [root, dir, name, mode] = process.argv.slice(2), work = new Work(root, dir, name);
const text = (description, more) => ({ type: 'string', description, ...more });
const shape = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const file = text('프로젝트 폴더에서 본 경로. 예: src/app.js');

const TOOLS = [
  { name: 'list_files', run: a => work.toolList(a), read: true, description: '프로젝트의 파일 목록을 봅니다. 맨 먼저 쓰세요.', inputSchema: shape({ path: text('이 폴더 안만 봅니다'), pattern: text('이름 무늬. 예: *.css, src/**/*.ts') }) },
  { name: 'search_files', run: a => work.toolSearch(a), read: true, description: '파일 안의 글을 찾아 "경로:줄 번호: 줄"로 보여 줍니다. 대소문자는 가리지 않습니다.', inputSchema: shape({ query: text('찾을 글'), regex: { type: 'boolean', description: 'query를 정규식으로 읽습니다' }, path: text('이 폴더나 파일 안만 찾습니다'), pattern: text('이름 무늬. 예: *.js') }, ['query']) },
  { name: 'read_file', run: a => work.toolRead(a), read: true, description: '글 파일을 읽습니다. 긴 파일은 나눠서 보여 줍니다.', inputSchema: shape({ path: file, offset: { type: 'integer', description: '몇 번째 줄부터 읽을지' }, limit: { type: 'integer', description: '몇 줄까지 읽을지' } }, ['path']) },
  { name: 'edit_file', run: a => work.toolEdit(a), description: '파일의 한 부분을 바꿉니다. old_string은 파일에 있는 그대로여야 하고 한 곳만 가리켜야 합니다. 고치기 전에 read_file로 읽으세요.', inputSchema: shape({ path: file, old_string: text('바꿀 글. 파일에 있는 그대로'), new_string: text('새 글'), replace_all: { type: 'boolean', description: '똑같은 곳을 모두 바꿉니다' } }, ['path', 'old_string', 'new_string']) },
  { name: 'write_file', run: a => work.toolWrite(a), description: '새 파일을 만들거나 파일 전체를 다시 씁니다. 있는 파일을 다시 쓰려면 먼저 read_file로 읽어야 합니다. 일부만 바꿀 때는 edit_file을 쓰세요.', inputSchema: shape({ path: file, content: text('파일 전체 내용') }, ['path', 'content']) },
  { name: 'move_file', run: a => work.toolMove(a), description: '파일을 옮기거나 이름을 바꿉니다.', inputSchema: shape({ from: file, to: text('새 경로') }, ['from', 'to']) },
  { name: 'delete_file', run: a => work.toolDelete(a), description: '파일을 지웁니다.', inputSchema: shape({ path: file }, ['path']) },
].filter(t => t.read || mode === 'write');

const send = m => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
const answer = {
  initialize: p => ({ protocolVersion: p?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'dual-lens-files', version: '1.0.0' } }),
  ping: () => ({}),
  'tools/list': () => ({ tools: TOOLS.map(({ run, read, ...t }) => ({ ...t, annotations: { readOnlyHint: !!read, destructiveHint: false, openWorldHint: false }, _meta: { 'anthropic/maxResultSizeChars': 200000 } })) }),
  'tools/call': p => {
    const t = TOOLS.find(x => x.name === p?.name), say = (words, isError) => ({ content: [{ type: 'text', text: words }], ...(isError ? { isError } : {}) });
    if (!t) return say(`없는 도구입니다: ${p?.name}`, true);
    try { return say(t.run(p.arguments || {})); } catch (e) { return say(e.told ? e.message : `하지 못했습니다: ${e.code || e.message}`, true); }
  },
};
createInterface({ input: process.stdin }).on('line', line => {
  let m; try { m = JSON.parse(line); } catch { return; }
  for (const x of Array.isArray(m) ? m : [m]) {
    if (x?.id === undefined || !x.method) continue; // 알림에는 답하지 않는다
    if (answer[x.method]) send({ id: x.id, result: answer[x.method](x.params) }); else send({ id: x.id, error: { code: -32601, message: 'Method not found' } });
  }
}).on('close', () => process.exit(0));
