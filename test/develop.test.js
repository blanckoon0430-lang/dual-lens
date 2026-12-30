import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { helper, pause, setup, temp } from './rig.mjs';

const { compare, diff, unified } = await import('../helper/diff.js');
const { cleanPath, decode, encode, glob, isGuarded, isSecret, scan } = await import('../helper/project.js');
const { Work } = await import('../helper/work.js');

test('바뀐 곳을 줄 단위로 비교하고 둘레 세 줄만 보인다', () => {
  assert.deepEqual(compare('a\nb\nc\n', 'a\nB\nc\nd\n').map(o => o.join('')), [' a', '-b', '+B', ' c', '+d']);
  const long = Array.from({ length: 40 }, (_, i) => `줄 ${i + 1}`), d = diff(long.join('\n'), long.map((l, i) => i === 4 || i === 30 ? `${l}!` : l).join('\n'));
  assert.equal(d.add, 2); assert.equal(d.hunks.length, 2); assert.equal(d.hunks[0].lines.length, 8); assert.match(unified(d), /^@@ -2,7 \+2,7 @@\n 줄 2/);
  assert.deepEqual(diff(null, 'x\r\ny\r\n'), { add: 2, del: 0, hunks: [{ a: 1, b: 1, lines: ['+x', '+y'] }] }); assert.equal(diff('x\r\ny', 'x\ny\n').hunks.length, 0);
});

test('프로젝트 밖이나 .git을 가리키는 경로는 받지 않는다', () => {
  assert.equal(cleanPath('./src\\app.js'), 'src/app.js'); assert.equal(cleanPath('/src//app.js/'), 'src/app.js'); assert.equal(cleanPath('app/[...slug].tsx'), 'app/[...slug].tsx');
  for (const p of ['../a.js', 'src/../../a.js', '.git/config', 'a/.GIT/hooks/x', 'GIT~1/config', 'C:/a.js', 'a.js:stream', 'nul', 'src/con.txt', 'a.js.', 'a\u0000b']) assert.throws(() => cleanPath(p), e => e.told, p);
});

test('비밀 파일은 이름만 보이고, 저절로 실행되는 설정은 읽기만 한다', () => {
  for (const p of ['.env', 'api/.env.local', '.npmrc', 'key.pem', 'android/app.jks', 'id_rsa', 'service-account.json', '.envrc']) assert.ok(isSecret(p), p);
  for (const p of ['.env.example', 'src/env.js', 'keys.js', 'credentials.ts', 'package.json']) assert.ok(!isSecret(p), p);
  for (const p of ['.vscode/tasks.json', '.husky/pre-commit', 'a/.claude/settings.json', '.mcp.json', '.gitmodules']) assert.ok(isGuarded(p), p);
  for (const p of ['.gitignore', '.github/workflows/ci.yml', 'src/vscode.js', '.eslintrc.json']) assert.ok(!isGuarded(p), p);
  const { work } = setup({ '.env': 'KEY=abc', 'a.js': 'const key = "abc";\n', '.vscode/tasks.json': '{}' });
  assert.match(work.toolList(), /\.env \(내용은 볼 수 없음\)/); assert.throws(() => work.toolRead({ path: '.env' }), /볼 수 없는/); assert.equal(work.toolSearch({ query: 'abc' }), 'a.js:1: const key = "abc";');
  for (const f of [() => work.toolWrite({ path: '.env', content: 'x' }), () => work.toolDelete({ path: '.env' }), () => work.toolMove({ from: '.env', to: 'b.txt' }), () => work.toolWrite({ path: '.vscode/tasks.json', content: '{"a":1}' }), () => work.toolMove({ from: '.vscode/tasks.json', to: 't.json' }), () => work.toolMove({ from: 'a.js', to: '.husky/pre-commit' })]) assert.throws(f, e => e.told);
  assert.equal(work.toolRead({ path: '.vscode/tasks.json' }), '{}'); assert.deepEqual(work.changes(), []);
});

test('.gitignore에 적힌 것과 설치된 패키지는 목록에서 뺀다', () => {
  const { root } = setup({ '.gitignore': '/dist\n*.log\n!keep.log\ntmp/\n# 설명\nsrc/**/*.gen.js\n', 'dist/a.js': '', 'src/dist/b.js': '', 'x.log': '', 'keep.log': '', 'tmp/c.js': '', 'src/tmp.js': '', 'src/a/b.gen.js': '', 'node_modules/p/i.js': '', 'docs/.gitignore': 'draft*\n', 'docs/draft1.md': '', 'docs/ok.md': '', '.git/config': '' });
  assert.deepEqual(scan(root).files, ['.gitignore', 'docs/.gitignore', 'docs/ok.md', 'keep.log', 'src/dist/b.js', 'src/tmp.js']);
  assert.deepEqual(scan(setup({ 'build/a.js': '', 'a.js': '' }).root).files, ['a.js']); // .gitignore가 없으면 만들어진 폴더를 짐작해서 뺀다
  assert.ok(glob('*.{js,ts}').test('src/a.ts')); assert.ok(!glob('*.{js,ts}').test('src/a.css')); assert.ok(glob('src/*.js').test('src/a.js')); assert.ok(!glob('src/*.js').test('src/b/a.js'));
});

test('링크를 따라 프로젝트 밖을 읽거나 쓰지 않는다', () => {
  const out = temp(); fs.writeFileSync(path.join(out, 'secret.txt'), '비밀');
  const { root, work } = setup({ 'a.js': '1\n' }); fs.symlinkSync(out, path.join(root, 'link')); fs.symlinkSync(path.join(out, 'secret.txt'), path.join(root, 'one.txt'));
  assert.deepEqual(work.list().files, ['a.js']);
  for (const f of [() => work.toolRead({ path: 'link/secret.txt' }), () => work.toolRead({ path: 'one.txt' }), () => work.toolWrite({ path: 'link/new.txt', content: 'x' }), () => work.toolWrite({ path: 'one.txt', content: 'x' })]) assert.throws(f, /링크/);
  assert.equal(fs.readFileSync(path.join(out, 'secret.txt'), 'utf8'), '비밀');
});

test('고쳐도 원본은 그대로이고, 적용하면 바뀌고, 되돌리면 처음과 똑같다', () => {
  const { work, read, has, root, dir } = setup({ 'a.js': 'one\r\ntwo\r\nthree\r\n', 'b.css': '\uFEFFbody{}\n', 'old.txt': '지울 것' });
  work.toolEdit({ path: 'a.js', old_string: 'one\ntwo', new_string: 'ONE\nTWO\nplus' }); work.toolEdit({ path: 'b.css', old_string: 'body{}', new_string: 'body{color:red}' });
  work.toolWrite({ path: 'new/deep/c.js', content: 'new\n' }); work.toolDelete({ path: 'old.txt' });
  assert.equal(read('a.js').toString(), 'one\r\ntwo\r\nthree\r\n'); assert.ok(!has('new')); assert.ok(has('old.txt'));
  assert.equal(work.toolRead({ path: 'a.js' }), 'ONE\nTWO\nplus\nthree\n'); assert.deepEqual(work.list().files, ['a.js', 'b.css', 'new/deep/c.js']);
  const again = new Work(root, dir, '1'); // 다른 프로그램이 열어도 같은 작업본이다
  assert.deepEqual(again.view().map(c => [c.path, c.kind, c.add, c.del]), [['a.js', 'update', 3, 2], ['b.css', 'update', 1, 1], ['new/deep/c.js', 'add', 1, 0], ['old.txt', 'delete', 0, 1]]);
  assert.deepEqual(again.apply(), { ok: true });
  assert.equal(read('a.js').toString(), 'ONE\r\nTWO\r\nplus\r\nthree\r\n'); assert.equal(read('b.css').toString(), '\uFEFFbody{color:red}\n'); assert.equal(read('new/deep/c.js').toString(), 'new\n'); assert.ok(!has('old.txt'));
  assert.deepEqual(again.apply(), { ok: true }); // 두 번 눌러도 그대로다
  assert.deepEqual(new Work(root, dir, '1').undo(), { ok: true });
  assert.equal(read('a.js').toString(), 'one\r\ntwo\r\nthree\r\n'); assert.equal(read('b.css').toString(), '\uFEFFbody{}\n'); assert.equal(read('old.txt').toString(), '지울 것'); assert.ok(!has('new'));
});

test('그사이 사용자가 고친 파일이 있으면 아무것도 쓰지 않고 알린다', () => {
  const { work, read, root } = setup({ 'a.js': '1\n', 'b.js': '2\n' });
  work.toolEdit({ path: 'a.js', old_string: '1', new_string: '10' }); work.toolEdit({ path: 'b.js', old_string: '2', new_string: '20' }); work.toolWrite({ path: 'c.js', content: '3\n' });
  fs.writeFileSync(path.join(root, 'b.js'), '내가 고침\n'); fs.writeFileSync(path.join(root, 'c.js'), '내가 만듦\n');
  assert.deepEqual(work.apply(), { stray: ['b.js', 'c.js'] }); assert.equal(read('a.js').toString(), '1\n'); assert.equal(read('c.js').toString(), '내가 만듦\n');
  fs.writeFileSync(path.join(root, 'b.js'), '2\n'); fs.rmSync(path.join(root, 'c.js')); assert.ok(work.apply().ok);
  fs.writeFileSync(path.join(root, 'a.js'), '적용한 뒤 고침\n'); assert.deepEqual(work.undo(), { stray: ['a.js'] }); assert.equal(read('b.js').toString(), '20\n');
});

test('쓰다가 막히면 이미 쓴 것까지 되돌린다', { skip: process.platform === 'win32' }, () => {
  const { work, read, root, has } = setup({ 'a.js': '1\n', 'z/b.js': '2\n' });
  work.toolEdit({ path: 'a.js', old_string: '1', new_string: '10' }); work.toolWrite({ path: 'n/new.js', content: 'x' }); work.toolEdit({ path: 'z/b.js', old_string: '2', new_string: '20' });
  const open = fs.openSync; fs.openSync = (f, ...a) => { if (f === path.join(root, 'z/b.js') && a[0] !== 'r') throw Object.assign(new Error('막힘'), { code: 'EROFS' }); return open(f, ...a); };
  try { assert.throws(() => work.apply(), /막힘/); } finally { fs.openSync = open; }
  assert.equal(read('a.js').toString(), '1\n'); assert.equal(read('z/b.js').toString(), '2\n'); assert.ok(!has('n')); assert.ok(work.apply().ok); assert.equal(read('z/b.js').toString(), '20\n');
});

test('한 곳만 고치고, 나머지는 줄 끝과 글자 방식까지 그대로 둔다', () => {
  const korean = encode('제목: 안녕\r\n값: 1\r\n', 'euc-kr'); assert.equal(decode(korean).kind, 'euc-kr');
  const { work } = setup({ 'mixed.txt': 'a\r\nb\nc\r\nd\n', 'k.txt': korean, 'pic.png': Buffer.from([137, 80, 78, 71, 0, 1]), 'w.txt': Buffer.from('\uFEFF윈도우\r\n', 'utf16le') });
  work.toolEdit({ path: 'mixed.txt', old_string: 'c', new_string: 'C' }); assert.equal(work.bytes('mixed.txt').toString(), 'a\r\nb\nC\r\nd\n');
  work.toolEdit({ path: 'mixed.txt', old_string: 'a\nb\n', new_string: 'A\nB\n' }); assert.equal(work.bytes('mixed.txt').toString().split('\n').slice(2).join('\n'), 'C\r\nd\n');
  work.toolEdit({ path: 'k.txt', old_string: '안녕', new_string: '반가워요' }); assert.deepEqual(work.bytes('k.txt'), encode('제목: 반가워요\r\n값: 1\r\n', 'euc-kr'));
  assert.throws(() => work.toolEdit({ path: 'k.txt', old_string: '값', new_string: '😀' }), /EUC-KR/);
  work.toolEdit({ path: 'w.txt', old_string: '윈도우', new_string: '창' }); assert.deepEqual(work.bytes('w.txt'), Buffer.from('\uFEFF창\r\n', 'utf16le'));
  assert.throws(() => work.toolRead({ path: 'pic.png' }), /글이 아닌/); assert.throws(() => work.toolWrite({ path: 'pic.png', content: 'x' }), /글이 아닌/);
  const { work: w } = setup({ 'a.txt': 'x x\n' }); assert.throws(() => w.toolEdit({ path: 'a.txt', old_string: 'x', new_string: 'y' }), /2군데/); assert.throws(() => w.toolEdit({ path: 'a.txt', old_string: 'z', new_string: 'y' }), /똑같은 곳이 없/);
  w.toolEdit({ path: 'a.txt', old_string: 'x', new_string: 'y$&', replace_all: true }); assert.equal(w.bytes('a.txt').toString(), 'y$& y$&\n');
  w.toolEdit({ path: 'a.txt', old_string: 'y$& y$&', new_string: 'x x' }); assert.deepEqual(w.changes(), []); // 처음으로 돌아오면 바뀐 것이 없다
});

test('두 AI에게 주는 도구는 정해진 말로 주고받고, 검토할 때는 읽기만 된다', async () => {
  const { root, dir, read } = setup({ 'a.js': '1\n' });
  const talk = async (mode, calls) => {
    const p = spawn(process.execPath, ['helper/tools.js', root, dir, '1', mode], { stdio: ['pipe', 'pipe', 'inherit'] }); let out = '';
    p.stdout.setEncoding('utf8').on('data', d => { out += d; }); calls.forEach((c, i) => p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: i, ...c })}\n`)); p.stdin.end();
    await new Promise(r => p.on('close', r)); return out.trim().split('\n').map(l => JSON.parse(l));
  };
  const call = (name, args) => ({ method: 'tools/call', params: { name, arguments: args } });
  const w = await talk('write', [{ method: 'initialize', params: { protocolVersion: '2025-03-26' } }, { method: 'tools/list' }, call('edit_file', { path: 'a.js', old_string: '1', new_string: '2' }), call('read_file', { path: '../x' }), { method: 'nope' }]);
  assert.equal(w[0].result.protocolVersion, '2025-03-26'); assert.equal(w[1].result.tools.length, 7); assert.match(w[2].result.content[0].text, /고쳤습니다/); assert.equal(w[3].result.isError, true); assert.equal(w[4].error.code, -32601);
  const r = await talk('read', [{ method: 'tools/list' }, call('read_file', { path: 'a.js' }), call('write_file', { path: 'a.js', content: 'x' })]);
  assert.deepEqual(r[0].result.tools.map(t => t.name), ['list_files', 'search_files', 'read_file']); assert.equal(r[1].result.content[0].text, '2\n'); assert.equal(r[2].result.isError, true); assert.equal(read('a.js').toString(), '1\n');
});

/* ---------- 맡기기부터 적용까지. 가짜 claude와 codex(fake-ai.mjs)로 도우미를 통째로 돌린다 ---------- */

const edit = (from, to, file = 'src/app.js') => ['edit_file', { path: file, old_string: from, new_string: to }], newNote = { kind: 'text', text: '버튼을 파란색으로 바꿔 줘', work: true };

test('한쪽이 고치면 다른 쪽이 저절로 검토하고, 적용을 눌러야 원본이 바뀐다', async () => {
  const h = await helper({ claude: [{ tools: [['read_file', { path: 'src/app.js' }], edit('red', 'blue')], text: '파란색으로 바꿨어요.\n기억: 버튼은 파란색' }], gpt: [{ tools: [['read_file', { path: 'src/app.js' }], ['write_file', { path: 'src/app.js', content: 'x' }]], text: '판정: 통과\n\n한 곳만 바뀌었어요.' }] });
  try {
    const { thread } = await h.call('POST threads', newNote), t = await h.until(thread.id), turn = t.turns[0];
    assert.equal(turn.work.state, 'ready'); assert.deepEqual(turn.work.files, [{ path: 'src/app.js', kind: 'update', add: 1, del: 1 }]);
    assert.equal(turn.answers.claude.text, '파란색으로 바꿨어요.'); assert.equal(turn.answers.claude.memory[0].text, '버튼은 파란색'); assert.deepEqual([turn.answers.gpt.ok, turn.answers.gpt.text], [true, '한 곳만 바뀌었어요.']);
    const [dev, review] = h.log(); assert.deepEqual([dev.who, review.who], ['claude', 'gpt']); assert.match(dev.system, /맡긴 개발/); assert.match(dev.prompt, /세미콜론을 쓴다/); assert.match(review.prompt, /결과를 검토합니다[\s\S]*\[Claude가 한 일\]\n파란색으로[\s\S]*-const color = "red";\n\+const color = "blue";/);
    assert.ok(!dev.args.includes('WebSearch') && !dev.args.includes('--safe-mode')); assert.equal(review.args[review.args.indexOf('--web-search') + 1], 'disabled'); assert.match(h.tools(), /gpt read_file: const color = "blue";/); assert.match(h.tools(), /gpt write_file: 없는 도구/);
    assert.equal(h.read('src/app.js').toString(), 'const color = "red";\n'); // 아직 원본은 그대로다
    const seen = await h.call(`GET thread/changes?id=${encodeURIComponent(t.id)}&turn=0`); assert.deepEqual(seen.files[0].hunks[0].lines, ['-const color = "red";', '+const color = "blue";']);
    assert.equal((await h.call('POST thread/apply', { id: t.id, turn: 0 })).ok, true); assert.equal(h.read('src/app.js').toString(), 'const color = "blue";\n'); assert.equal((await h.thread(t.id)).turns[0].work.state, 'applied');
    assert.equal((await h.call('POST thread/apply', { id: t.id, turn: 0 })).code, 409);
    assert.equal((await h.call('POST thread/undo', { id: t.id, turn: 0 })).ok, true); assert.equal(h.read('src/app.js').toString(), 'const color = "red";\n'); assert.equal((await h.thread(t.id)).turns[0].work.state, 'ready');
    fs.writeFileSync(path.join(h.root, 'src/app.js'), '내가 고침 "red"\n'); const no = await h.call('POST thread/apply', { id: t.id, turn: 0 }); assert.deepEqual([no.code, no.stray], [409, ['src/app.js']]); assert.equal(h.read('src/app.js').toString(), '내가 고침 "red"\n');
    // 다시 맡기면 지금 원본에 맞춰 고친다
    h.set({ claude: [{ tools: [edit('red', 'blue')], text: '다시 했어요.' }], gpt: [{ text: '**판정: 통과**\n좋아요.' }] }); await h.call('POST thread/ask', { id: t.id, retry: 'work' }); const again = await h.until(t.id);
    assert.equal(again.turns.length, 1); assert.equal(again.turns[0].work.undone, undefined); assert.match(h.log()[0].prompt, /\[다시 고쳐야 하는 것\][\s\S]*\+const color = "blue";/); await h.call('POST thread/apply', { id: t.id, turn: 0 }); assert.equal(h.read('src/app.js').toString(), '내가 고침 "blue"\n');
    assert.ok(fs.readdirSync(path.join(h.home, 'work')).length); await h.call('POST thread/remove', { id: t.id }); await pause(300); assert.deepEqual(fs.readdirSync(path.join(h.home, 'work')), []); // 주석을 지우면 작업본도 지운다
  } finally { await h.stop(); }
});

test('GPT에게 맡기면 Claude가 검토하고, 고칠 점은 두 번까지만 돌려보낸다', async () => {
  const no = n => ({ text: `판정: 고칠 점\n\n${n}번째 지적` }), h = await helper({ gpt: [{ tools: [edit('red', 'a')], text: '첫 번째' }, { tools: [edit('"a"', '"b"')], text: '두 번째' }, { text: '이대로가 맞아요.' }], claude: [no(1), no(2), no(3)] });
  try {
    await h.call('POST develop', { who: 'gpt' }); const { thread } = await h.call('POST threads', newNote), t = await h.until(thread.id), w = t.turns[0].work;
    assert.equal(w.state, 'split'); assert.equal(w.round, 3); assert.deepEqual([w.dev, w.review], ['gpt', 'claude']); assert.deepEqual(w.past, [{ dev: '첫 번째', review: '1번째 지적' }, { dev: '두 번째', review: '2번째 지적' }]); assert.equal(t.turns[0].answers.claude.ok, false);
    const log = h.log(); assert.deepEqual(log.map(l => l.who), ['gpt', 'claude', 'gpt', 'claude', 'gpt', 'claude']); assert.match(log[2].prompt, /\[작업본에 이미 고쳐져 있는 것\][\s\S]*\[Claude의 검토\]\n1번째 지적/); assert.match(log[3].prompt, /\[지난번 검토\]\n1번째 지적/); assert.match(log[5].prompt, /\[GPT가 한 일\]\n이대로가 맞아요\./);
    // 갈린 채로 다시 맡기면 고친 데서 이어 가고, 앞의 일은 거기에 합쳐진다
    h.set({ gpt: [{ tools: [edit('"b"', '"c"')], text: '정한 대로 했어요.' }], claude: [{ text: '판정: 통과\n' }] }); await h.call('POST thread/ask', { id: t.id, text: 'c로 해 줘', work: true }); const next = await h.until(t.id);
    assert.deepEqual(next.turns.map(r => r.work.state), ['joined', 'ready']); assert.match(h.log()[0].prompt, /사용자가 맡긴 일: 버튼을 파란색으로[\s\S]*GPT\(개발\): 이대로가 맞아요\.\n결과: 아직 적용하지 않았습니다|Claude\(검토\)/);
    assert.equal((await h.call('POST thread/apply', { id: t.id, turn: 0 })).code, 409); await h.call('POST thread/apply', { id: t.id, turn: 1 }); assert.equal(h.read('src/app.js').toString(), 'const color = "c";\n');
  } finally { await h.stop(); }
});

test('고친 것이 없으면 검토하지 않고, 멈추거나 실패하면 거기서부터 다시 한다', async () => {
  const h = await helper({ claude: [{ text: '어느 버튼인가요?' }], gpt: [] });
  try {
    const { thread: { id } } = await h.call('POST threads', newNote); let t = await h.until(id); assert.equal(t.turns[0].work.state, 'none'); assert.equal(t.turns[0].answers.gpt.state, 'idle'); assert.equal(h.log().length, 1);
    // 고치다가 멈추면 반쯤 고친 것은 남지 않는다
    h.set({ claude: [{ tools: [edit('red', 'half')], wait: 20000 }] }); await h.call('POST thread/ask', { id, text: '맨 위 버튼', work: true }); await h.until(id, x => x.turns[1].answers.claude.step === 'app.js 고치는 중'); assert.equal((await h.call('POST thread/ask', { id, text: '또', work: true })).code, 409);
    await h.call('POST thread/stop', { id }); t = await h.until(id); assert.equal(t.turns[1].work.state, 'stopped'); assert.deepEqual(t.turns[1].work.files, []);
    h.set({ claude: [{ tools: [edit('red', 'blue')], text: '했어요.' }], gpt: [{ fail: 'usage limit reached' }] }); await h.call('POST thread/ask', { id, retry: 'work' }); t = await h.until(id); assert.equal(t.turns[1].work.state, 'unchecked'); assert.match(t.turns[1].answers.gpt.error, /구독 한도/);
    h.set({ gpt: [{ text: '판정: 통과\n확인했어요.' }] }); await h.call('POST thread/ask', { id, retry: 'work' }); t = await h.until(id); assert.equal(t.turns[1].work.state, 'ready'); assert.deepEqual(h.log().map(l => l.who), ['gpt']); // 검토만 다시 했다
    // 버리면 다음에 맡길 때 원본에서 새로 시작한다
    await h.call('POST thread/drop', { id, turn: 1 }); assert.equal((await h.thread(id)).turns[1].work.state, 'dropped'); h.set({ claude: [{ tools: [edit('red', 'green')], text: '초록으로 했어요.' }], gpt: [{ text: '판정: 통과\n' }] }); await h.call('POST thread/ask', { id, text: '초록으로', work: true }); t = await h.until(id); assert.equal(t.turns[2].work.state, 'ready'); assert.match(h.tools(), /claude edit_file: 고쳤습니다/);
    // 일하다가 갑자기 꺼져도, 다시 켜면 이어서 할 수 있다
    h.set({ claude: [{ tools: [edit('green', 'x')], wait: 20000 }] }); await h.call('POST thread/ask', { id, text: 'x로', work: true }); await h.until(id, x => x.turns[3].answers.claude.step); await h.stop('SIGKILL'); await h.start(); t = await h.thread(id);
    assert.equal(t.turns[3].work.state, 'error'); assert.match(t.turns[3].answers.claude.error, /꺼졌어요/); assert.equal(t.turns[2].work.state, 'ready'); // 앞에 고친 것은 그대로 적용할 수 있다
    h.set({ claude: [{ tools: [edit('green', 'x')], text: '했어요.' }], gpt: [{ text: '판정: 고칠 점 없음\n좋아요.' }] }); await h.call('POST thread/ask', { id, retry: 'work' }); t = await h.until(id); assert.deepEqual(t.turns.map(r => r.work.state), ['none', 'dropped', 'joined', 'ready']);
  } finally { await h.stop(); }
});

test('주소가 있는 화면은 연결한 주소에서만 맡길 수 있고, 휴대폰에서는 적용할 수 없다', async () => {
  const h = await helper({ claude: [{ tools: [edit('red', 'blue')], text: '했어요.' }], gpt: [{ text: '판정: 통과\n' }] }, { sites: 'https://shop.example.com/admin/, localhost:3000' });
  try {
    assert.deepEqual(h.project.sites, ['shop.example.com/admin', 'localhost:3000']);
    const at = url => ({ ...newNote, kind: 'lens', url }), no = await h.call('POST threads', at('https://shop.example.com/')); assert.equal(no.code, 409); assert.equal((await h.call('GET threads')).threads.length, 0);
    for (const [url, ok] of [['https://shop.example.com/admin/new?x=1', true], ['https://shop.example.com/administrator', false], ['http://127.0.0.1:3000/a', true], ['http://localhost:3001/', false], [`file://${h.root}/index.html`, true], ['file:///etc/passwd', false]]) assert.equal(!!(await h.call(`GET home?url=${encodeURIComponent(url)}`)).project, ok, url);
    const { thread } = await h.call('POST threads', at('https://www.shop.example.com/admin')); await h.until(thread.id); assert.equal((await h.call(`GET thread?id=${encodeURIComponent(thread.id)}`)).home, h.project.id);
    // 연결된 휴대폰의 열쇠로는 보고 맡길 수만 있다
    const config = JSON.parse(fs.readFileSync(path.join(h.home, 'config.json'), 'utf8')), { createHash } = await import('node:crypto'); await h.stop(); config.devices = [{ id: 'p', name: '갤럭시', hash: createHash('sha256').update('phone').digest('hex') }]; fs.writeFileSync(path.join(h.home, 'config.json'), JSON.stringify(config)); await h.start();
    const state = await h.call('GET state', null, 'phone'); assert.deepEqual(Object.keys(state.projects[0]), ['id', 'name', 'sites']); assert.equal((await h.call('POST thread/apply', { id: thread.id, turn: 0 }, 'phone')).code, 403); assert.equal((await h.call('POST project', { path: '/etc' }, 'phone')).code, 403); assert.equal((await h.call(`GET thread/changes?id=${encodeURIComponent(thread.id)}&turn=0`, null, 'phone')).files.length, 1);
    // 너무 넓은 폴더나 저장 폴더, 이 프로그램의 폴더는 연결하지 않는다
    for (const dir of ['/', os.homedir(), h.home, path.join(h.home, 'work'), path.dirname(h.home), h.store, path.join(h.store, 'notes'), path.join(h.root, '없는 폴더'), 'src']) assert.equal((await h.call('POST project', { path: dir })).code, 400, dir);
    assert.equal((await h.call('POST project', { path: h.root })).code, 409); for (const sites of ['ht!tp://', 'javascript:alert(1)', 'ftp://a.kr', '하루']) { const r = await h.call('POST project', { id: h.project.id, sites }); assert.equal(r.code, 400); assert.match(r.error, /알아볼 수 없는 주소예요/); }
    for (const [dir, name] of [['shop/api', 'api'], ['admin/api', 'admin/api']]) { fs.mkdirSync(path.join(h.root, dir), { recursive: true }); assert.equal((await h.call('POST project', { path: path.join(h.root, dir) })).project.name, name); } // 폴더 이름이 같으면 윗폴더까지 적는다
    await h.call('POST project/remove', { id: h.project.id }); assert.equal((await h.call('POST thread/apply', { id: thread.id, turn: 0 })).code, 409); assert.ok(h.has('src/app.js'));
  } finally { await h.stop(); }
});

test('설치된 Codex가 모르는 옵션은 빼고, 꼭 있어야 할 것을 모르면 업데이트를 부탁한다', async () => {
  const has = (l, k) => l.args.some(x => x.startsWith(`${k}=`)), h = await helper({ unknown: ['mcp_servers.files.required'], gpt: [] });
  try {
    await h.call('POST develop', { who: 'gpt' }); const { thread: { id } } = await h.call('POST threads', newNote); let t = await h.until(id); assert.equal(t.turns[0].work.state, 'error'); assert.match(t.turns[0].answers.gpt.error, /오래된 버전/);
    h.set({ unknown: ['tool_output_token_limit', 'features.code_mode.direct_only_tool_namespaces'], gpt: [{ tools: [edit('red', 'blue')], text: '했어요.' }], claude: [{ text: '판정: 통과\n' }] }); await h.call('POST thread/ask', { id, retry: 'work' }); t = await h.until(id); assert.equal(t.turns[0].work.state, 'ready');
    const [dev] = h.log(); assert.equal(dev.who, 'gpt'); assert.ok(has(dev, 'approval_policy') && has(dev, 'mcp_servers.files.tool_timeout_sec') && !has(dev, 'tool_output_token_limit') && !has(dev, 'features.code_mode.direct_only_tool_namespaces'));
  } finally { await h.stop(); }
});

test('AI마다 고른 모델과 추론 수준과 고정 프롬프트로 묻고, 고르지 않으면 기본으로 묻는다', async () => {
  const h = await helper({ claude: [{ text: '답이에요.' }], gpt: [{ text: '답이에요.' }] }), after = (l, f) => l.args.includes(f) ? l.args[l.args.indexOf(f) + 1] : null, note = { kind: 'text', text: '어때?', ask: true };
  const ask = async plan => { h.set(plan || { claude: [{ text: '답' }], gpt: [{ text: '답' }] }); const { thread } = await h.call('POST threads', note), t = await h.until(thread.id, x => Object.values(x.turns[0].answers).every(a => a.state === 'done')), by = Object.fromEntries(h.log().map(l => [l.who, l])); return { a: t.turns[0].answers, ...by }; };
  const state = async () => { for (let i = 0; i < 200; i++) { const s = await h.call('GET state'); if (s.agents.claude?.models && s.agents.gpt?.models) return s; await pause(25); } throw new Error('목록이 오지 않음'); };
  try {
    const { agents, ways, prompts } = await state(), ALL = ['low', 'medium', 'high', 'xhigh', 'max'];
    assert.deepEqual(agents.claude.models.map(m => [m.id, m.name, m.levels.length]), [['opus', 'Opus 5.6', 5], ['sonnet', 'Sonnet 5.6', 5], ['haiku', 'Haiku 5.5', 0]]); assert.equal(agents.claude.usual, 'Sonnet 5.6'); assert.deepEqual(agents.claude.levels, ALL);
    assert.deepEqual(agents.gpt.models.map(m => m.id), ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna']); assert.deepEqual(agents.gpt.levels, ALL.slice(0, 4)); assert.deepEqual(agents.gpt.models[1].levels, ALL);
    assert.deepEqual(prompts, ['따져 보기', '쉽게', '짧게']); assert.deepEqual(ways.claude, { model: '', effort: '', prompt: '' });
    let r = await ask(); assert.deepEqual([after(r.claude, '--model'), after(r.claude, '--effort'), after(r.gpt, '--model'), r.a.claude.way], [null, null, null, undefined]); assert.ok(!r.gpt.args.some(x => /effort/.test(x)));
    // 한쪽만 바꿔도 되고, 그 모델이 모르는 수준은 아는 데까지 낮춘다
    await h.call('POST ways', { who: 'claude', model: 'opus', effort: 'high', prompt: '짧게' }); await h.call('POST ways', { who: 'gpt', effort: 'max' }); assert.deepEqual((await h.call('POST ways', { who: 'gpt', model: 'gpt-6.3-astra' })).ways.gpt, { model: 'gpt-6.3-astra', effort: 'xhigh', prompt: '' });
    for (const bad of [{ model: 'opus-9' }, { model: '--help' }, { effort: 'ultra' }, { prompt: '../context' }, { prompt: '없는 것' }]) assert.equal((await h.call('POST ways', { who: 'claude', ...bad })).code, 400, JSON.stringify(bad));
    r = await ask(); assert.deepEqual([after(r.claude, '--model'), after(r.claude, '--effort'), after(r.gpt, '--model'), after(r.gpt, '--effort')], ['opus', 'high', 'gpt-6.3-astra', 'xhigh']);
    assert.match(r.claude.system, /\[고정 프롬프트\][\s\S]*공통 규칙과 다르면 이쪽을[\s\S]*세 줄 안으로/); assert.ok(!r.gpt.prompt.includes('[고정 프롬프트]')); assert.ok(r.gpt.prompt.endsWith(r.claude.prompt)); // 맥락과 질문은 둘이 똑같이 받는다
    assert.deepEqual([r.a.claude.way, r.a.gpt.way], [{ model: 'Opus 5.6', effort: 'high', prompt: '짧게' }, { model: 'GPT-6.3-Astra', effort: 'xhigh' }]);
    r = await ask({ claude: [{ text: '답', model: 'claude-sonnet-5-6' }], gpt: [{ text: '답' }] }); assert.equal(r.a.claude.way.got, 'Sonnet 5.6'); // 고른 모델을 못 써서 다른 모델이 답했다
    // 이름을 바꾸면 고른 것도 따라가고, 고친 글은 다음 질문부터 쓴다. 지우면 고르지 않은 것이 된다
    const old = (await h.call('GET context')).prompts.find(p => p.name === '짧게'), made = await h.call('POST prompt', { name: '한 줄로: 짧게?', text: '한 줄로 답하세요.', was: '짧게', version: old.version }); assert.equal(made.name, '한 줄로 짧게'); assert.equal((await h.call('GET state')).ways.claude.prompt, '한 줄로 짧게');
    assert.equal((await h.call('POST prompt', { name: '쉽게', text: 'x' })).code, 409); assert.equal((await h.call('POST prompt', { name: '한 줄로 짧게', text: 'x', was: '한 줄로 짧게', version: '예전 것' })).code, 409); assert.equal((await h.call('POST prompt', { name: ' ', text: 'x' })).code, 409);
    r = await ask(); assert.match(r.claude.system, /한 줄로 답하세요\.$/); await h.call('POST prompt/remove', { name: '한 줄로 짧게' }); assert.equal((await h.call('GET state')).ways.claude.prompt, ''); assert.ok(fs.existsSync(path.join(h.store, 'trash', 'prompts', '한 줄로 짧게.md')));
    // 맡긴 일에서도 쓰고, 검토의 판정은 그대로 읽는다
    await h.call('POST ways', { who: 'gpt', prompt: '따져 보기' }); h.set({ claude: [{ tools: [edit('red', 'blue')], text: '했어요.' }], gpt: [{ text: '판정: 통과\n좋아요.' }] }); const { thread } = await h.call('POST threads', newNote), t = await h.until(thread.id), [dev, review] = h.log();
    assert.equal(t.turns[0].work.state, 'ready'); assert.equal(after(dev, '--effort'), 'high'); assert.match(review.prompt, /판정: 통과[\s\S]*부딪치지 않으면[\s\S]*빠진 점/); assert.equal(t.turns[0].answers.gpt.way.prompt, '따져 보기');
  } finally { await h.stop(); }
});
