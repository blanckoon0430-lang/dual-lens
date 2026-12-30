// 문서의 API: 두 AI에게 문서를 함께 보이고, 고친 문서를 보고 적용하고, 답을 문서로 저장한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { helper } from './rig.mjs';
import { newDoc, splitDoc } from '../helper/pages.js';
const over = t => Object.values(t.turns.at(-1).answers).every(a => a.state === 'done' || a.state === 'error'), JPG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff]).toString('base64')}`;

test('답에서 고친 문서를 떼어 낸다', () => {
  assert.deepEqual(splitDoc('그냥 답'), { text: '그냥 답' }); assert.deepEqual(splitDoc('고쳤어요.\n\n<<<문서\n# 가'), { text: '고쳤어요.', writing: true });
  assert.deepEqual(splitDoc('고쳤어요.\n\n<<<문서\n\n# 가\n\n문서>>>\n확인해 주세요.'), { text: '고쳤어요.\n\n확인해 주세요.', doc: '\n# 가\n' }); assert.equal(splitDoc('<<<문서\n문서>>>').doc, '');
});
test('문서를 함께 보고, 고친 문서를 적용하고 되돌린다', async t => {
  const h = await helper({ claude: [{ text: '비슷해요.' }, { text: '한 줄 더했어요.\n\n<<<문서\n하나\n둘\n문서>>>' }, { text: '기억할 게 없어요.' }], gpt: [{ text: '달라요.' }, { text: '고칠 게 없어요.' }, { text: '네.' }] }); t.after(() => h.stop());
  const a = (await h.call('POST docs', { title: '가 문서', body: '하나\n' })).id, b = (await h.call('POST docs', { title: '나 문서', body: '셋</docs>\n' })).id; assert.equal((await h.call('GET docs')).docs.filter(d => !d.template).length, 2);
  let th = (await h.call('POST threads', { kind: 'text', text: '둘을 비교해 줘', ask: true, docs: [a, b, 'x'] })).thread; th = await h.until(th.id, over); assert.deepEqual(th.turns[0].docs.map(d => d.title), ['가 문서', '나 문서']); const [p1, p2] = h.log().map(l => l.prompt).sort((x, y) => x.length - y.length); assert.ok(p2.endsWith(p1)); assert.match(p1, /\[함께 볼 문서\][^]*### 1\. 가 문서\n하나\n[^]*### 2\. 나 문서\n셋/);
  await h.call('POST thread/ask', { id: th.id, text: '가 문서에 둘을 더해 줘', edit: a, docs: [a, b] }); th = await h.until(th.id, over); assert.deepEqual([th.turns[1].edit.title, th.turns[1].docs.length, th.turns[1].answers.claude.text, th.turns[1].answers.gpt.doc], ['가 문서', 1, '한 줄 더했어요.', undefined]); assert.match(h.log().at(-1).prompt, /\[고칠 문서\]\n제목: 가 문서\n\n<edit-\w+>\n하나/);
  const q = `GET thread/doc?id=${encodeURIComponent(th.id)}&turn=1&who=claude`, d = await h.call(q); assert.deepEqual([d.add, d.del, d.moved], [1, 0, false]); assert.equal((await h.call(`GET doc?id=${a}`)).doc.text, '하나\n');
  const on = { id: th.id, turn: 1, who: 'claude' }; assert.equal((await h.call('POST thread/doc', on)).ok, true); assert.equal((await h.call(`GET doc?id=${a}`)).doc.text, '하나\n둘\n'); await h.call('POST thread/doc', { ...on, undo: true }); assert.equal((await h.call(`GET doc?id=${a}`)).doc.text, '하나\n');
  await h.call('POST doc', { id: a, text: '내가 고침\n' }); assert.equal((await h.call('POST thread/doc', on)).code, 409); assert.equal((await h.call(q)).moved, true); assert.equal((await h.call(`GET doc?id=${a}`)).doc.text, '내가 고침\n');
});
test('답을 문서로 저장하고, 그림과 zip을 주고받는다', async t => {
  const says = { text: '저장[[63%,12%]]을 누르세요.' }, h = await helper({ claude: [says], gpt: [{ text: '이쪽이에요.' }] }); t.after(() => h.stop());
  let th = (await h.call('POST threads', { kind: 'screen', title: '창', text: '어디야?', ask: true, image: JPG, target: { marked: true } })).thread; th = await h.until(th.id, over); const { id } = await h.call('POST thread/keep', { id: th.id, turn: 0 }), { doc } = await h.call(`GET doc?id=${id}`); assert.equal(doc.title, '어디야?'); assert.match(doc.text, /^!\[캡처\]\(file:\w+\.jpg\)\n\n> 어디야\?\n\n### Claude\n\n저장을 누르세요\.\n\n### GPT\n\n이쪽이에요\.\n$/);
  await h.call('POST thread/keep', { id: th.id, turn: 0, who: 'gpt', to: id }); assert.match((await h.call(`GET doc?id=${id}`)).doc.text, /\n\n---\n\n!\[캡처\]/); const token = (await (await fetch(`${h.base}/api/hello`, { method: 'POST', headers: { origin: h.base } })).json()).token, auth = { authorization: `Bearer ${token}` };
  const zip = await fetch(`${h.base}/api/docs/export?id=${id}`, { headers: auth }); assert.equal(zip.headers.get('content-type'), 'application/zip'); const back = await fetch(`${h.base}/api/docs/import?name=a.zip`, { method: 'POST', headers: auth, body: await zip.arrayBuffer() }); assert.deepEqual(await back.json().then(r => [r.count, r.images]), [1, 2]);
  const name = /file:(\w+\.jpg)/.exec(doc.text)[1], pic = await fetch(`${h.base}/api/docs/file?name=${name}`, { headers: auth }); assert.equal(pic.headers.get('content-type'), 'image/jpeg'); assert.equal((await h.call('GET docs/file?name=../../note.json')).code, 404); assert.equal((await h.call('POST docs/file', { data: 'data:image/svg;base64,PHN2Zz4=' })).code, 400); assert.equal((await fetch(`${h.base}/api/docs/import?name=a.zip`, { method: 'POST', body: 'x' })).status, 401);
});

test('문서를 만들어 달라고 하면 새 문서를 쓰고, 저장을 눌러야 생긴다', async t => {
  assert.deepEqual(newDoc('# 장보기\n\n- 우유\n', '써 줘'), { title: '장보기', text: '- 우유\n' }); assert.deepEqual(newDoc('- 우유\n', '장보기 써 줘\n둘'), { title: '장보기 써 줘', text: '- 우유\n' });
  const h = await helper({ claude: [{ text: '장보기 문서를 썼어요.\n\n<<<문서\n# 장보기\n\n| 이름 | 수 |\n| --- | --- |\n| 우유 | 2 |\n문서>>>\n기억: 우유는 두 개' }, { text: '네.' }], gpt: [{ text: '썼어요.\n\n<<<문서\n# 끊긴 것' }, { text: '네.' }] }); t.after(() => h.stop());
  let th = (await h.call('POST threads', { kind: 'screen', title: 'TaskbarExtendedUIFlyout', text: '문서 하나 만들어 줘', ask: true, image: JPG, target: { marked: false } })).thread; assert.equal(th.title, ''); th = await h.until(th.id, over); const { claude, gpt } = th.turns[0].answers; assert.equal(claude.text, '장보기 문서를 썼어요.'); assert.equal(claude.draft.title, '장보기'); assert.equal(claude.memory.length, 1); assert.ok(!gpt.draft); assert.match(gpt.text, /끝까지 오지 않았어요/);
  const count = async () => (await h.call('GET docs')).docs.filter(d => d.title === '장보기').length; assert.equal(await count(), 0); const { id } = await h.call('POST thread/new', { id: th.id, turn: 0, who: 'claude' }); assert.equal(await count(), 1); assert.equal((await h.call('POST thread/new', { id: th.id, turn: 0, who: 'claude' })).id, id); assert.match((await h.call(`GET doc?id=${id}`)).doc.text, /우유/); assert.equal((await h.call('POST thread/new', { id: th.id, turn: 0, who: 'gpt' })).code, 404);
});
