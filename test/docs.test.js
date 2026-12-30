// 문서 저장: 파일의 모양, 링크, 옮기기, 데이터베이스, 이전 버전, 휴지통.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { temp } from './rig.mjs';
process.env.DUAL_LENS_HOME = temp();
const { Docs, docName, merge, split } = await import('../helper/docs.js');

const make = () => { const dir = temp(), d = new Docs(dir); return { d, dir, read: p => fs.readFileSync(path.join(dir, 'docs', p), 'utf8'), write: (p, t) => { const f = path.join(dir, 'docs', p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }, has: p => fs.existsSync(path.join(dir, 'docs', p)) }; };
const titles = d => d.list().docs.filter(x => !x.template).map(x => x.title);

test('문서는 이름 그대로 .md 파일이 되고 하위 문서는 폴더에 들어간다', () => {
  const { d, read, has } = make(), a = d.create({ title: '기획: 1/2?', icon: '🧭', body: '# 안녕\n' }), b = d.create({ parent: a, title: '세부', body: `[위](doc:${a})\n` });
  assert.match(read('기획 1 2.md'), /^---\nid: [a-z0-9]{12}\ncreated: .*\ntitle: "기획: 1\/2\?"\nicon: 🧭\n---\n\n# 안녕\n$/); assert.match(read('기획 1 2/세부.md'), new RegExp(`\\[위\\]\\(<\\.\\./기획 1 2\\.md#${a}>\\)`));
  assert.equal(d.get(b).text, `[위](doc:${a})\n`); assert.deepEqual(d.get(b).crumbs.map(c => c.title), ['기획: 1/2?']); assert.deepEqual(d.get(a).links.map(l => l.id), [b]); assert.ok(has('_templates/회의록.md')); assert.equal(docName('con'), 'con -'); assert.equal(docName('...'), '제목 없음');
});
test('이름을 바꾸거나 옮겨도 링크와 그림이 끊기지 않는다', () => {
  const { d, read, has } = make(), a = d.create({ title: '가' }), b = d.create({ title: '나', body: `[가](doc:${a}) ![그림](file:x.png)\n` }), c = d.create({ parent: a, title: '다', body: `[나](doc:${b})\n` }), at = d.get(b).at;
  d.patch(a, { title: '가나다' }); assert.ok(has('가나다/다.md') && !has('가.md') && !has('가')); assert.match(read('나.md'), /\(가나다\.md#/); assert.ok(Math.abs(d.get(b).at - at) < 2);
  d.move(b, { parent: c }); assert.match(read('가나다/다/나.md'), /\[가\]\(\.\.\/\.\.\/가나다\.md#.*!\[그림\]\(\.\.\/\.\.\/_files\/x\.png\)/); assert.match(read('가나다/다.md'), /\(다\/나\.md#/); assert.equal(d.get(b).text, `[가](doc:${a}) ![그림](file:x.png)\n`);
  assert.throws(() => d.move(a, { parent: b }), /자기 안/); const e = d.create({ title: '라' }); d.move(e, { before: a }); assert.deepEqual(titles(d), ['라', '가나다', '다', '나']); d.create({ title: '라' }); assert.ok(has('라 2.md')); assert.equal(titles(d).filter(t => t === '라').length, 2);
});
test('링크의 글자는 문서의 지금 제목으로 두 AI에게 간다', () => {
  const { d } = make(), a = d.create({ title: '가' }), b = d.create({ title: '나', body: `[옛 이름](doc:${a})\n` }); d.patch(a, { title: '새 [이름]' }); assert.match(d.forAI(b).text, /\[새 \\\[이름\\\]\]\(doc:/);
});
test('메모장으로 넣은 파일과 적어 둔 속성을 건드리지 않는다', () => {
  const { d, read, write } = make(); write('밖에서.md', '---\ntags:\n  - 하나\n  - 둘\nmeta: {a: 1}\n# 메모\n---\n본문\n'); write('그냥.md', '글만\r\n'); write('빈 폴더/안.md', '[그냥](../그냥.md) [없음](없음.md)\n');
  const all = d.list().docs, of = t => all.find(x => x.title === t).id; assert.equal(read('그냥.md'), '글만\r\n'); assert.equal(d.get(of('안')).text, `[그냥](doc:${of('그냥')}) [없음](없음.md)\n`); assert.equal(d.get(of('안')).crumbs[0].title, '빈 폴더');
  d.save(of('밖에서'), '고침\n'); assert.match(read('밖에서.md'), /^---\ntags:\n {2}- 하나\n {2}- 둘\nmeta: \{a: 1\}\n# 메모\nid: \w+\ncreated: .*\n---\n\n고침\n$/); assert.equal(d.list().docs.find(x => x.title === '밖에서').id, of('밖에서'));
  d.patch(of('그냥'), { title: '이름' }); assert.match(read('빈 폴더/안.md'), /\[그냥\]\(\.\.\/이름\.md#/);
});
test('다른 곳에서 먼저 고쳤으면 덮어쓰지 않고, 이전 버전으로 돌아갈 수 있다', () => {
  const { d } = make(), a = d.create({ title: '글', body: '하나\n' }), v = d.get(a).version; d.save(a, '둘\n', v); assert.throws(() => d.save(a, '셋\n', v), e => e.more.text === '둘\n'); assert.equal(d.history(a).length, 1);
  const [{ at }] = d.history(a); assert.deepEqual([d.version(a, at).add, d.version(a, at).del], [1, 1]); d.back(a, at); assert.equal(d.get(a).text, '하나\n'); assert.equal(d.history(a).length, 2);
});
test('지운 문서는 하위 문서와 함께 휴지통에서 되살아난다', () => {
  const { d, dir } = make(), up = d.create({ title: '위' }), a = d.create({ parent: up, title: '가', body: `[위](doc:${up})\n` }), b = d.create({ parent: a, title: '나' }); d.star(a, true); d.remove(a); assert.deepEqual(titles(d), ['위']); assert.deepEqual(d.list().fav, []);
  assert.equal(d.trash()[0].title, '가'); d.restore(d.trash()[0].key); assert.deepEqual(titles(d), ['위', '가', '나']); assert.equal(d.get(b).parent, a); assert.equal(d.trash().length, 0);
  d.remove(a); d.remove(up); assert.equal(d.restore(d.trash().find(t => t.title === '가').key), a); assert.equal(d.get(a).parent, ''); assert.equal(fs.readdirSync(path.join(dir, 'trash/docs')).length, 1); assert.throws(() => d.restore('../..'));
});
test('데이터베이스의 줄은 속성이 적힌 문서이다', () => {
  const { d, read } = make(), t = d.create({ kind: 'base', title: '할 일' }), r = d.create({ parent: t, title: '청소', props: { 상태: '진행 중', 날짜: '2026-12-31', 없는것: 'x' } }); assert.match(read('할 일/청소.md'), /\n상태: 진행 중\n날짜: 2026-12-31\n---/);
  d.patch(r, { props: { 상태: '미룸' } }); let b = d.get(t); assert.deepEqual(b.props[0].options.map(o => o.name), ['시작 전', '진행 중', '완료', '미룸']); assert.deepEqual(b.rows[0].props, { 상태: '미룸', 날짜: '2026-12-31' }); assert.equal(b.views[1].group, '상태');
  b.props[0].name = '단계'; b.props.push({ name: '태그', type: 'multi_select' }, { name: '값', type: 'number' }, { name: '끝', type: 'checkbox' }); d.setBase(t, b, b.version, { 상태: '단계' }); d.patch(r, { props: { 태그: ['a, b', '#c'], 값: '1,200', 끝: true } }); b = d.get(t); assert.deepEqual(b.rows[0].props, { 단계: '미룸', 날짜: '2026-12-31', 태그: ['a b', '#c'], 값: 1200, 끝: true }); assert.equal(b.views[1].group, '단계');
  assert.throws(() => d.setBase(t, { ...b, props: [...b.props, { name: 'id', type: 'number' }] }, b.version), /쓸 수 없는/); assert.throws(() => d.setBase(t, b, 'x'), /먼저/); assert.ok(d.list().docs.find(x => x.id === r).row); assert.match(d.forAI(t).text, /\| 청소 \| 미룸 \| 2026-12-31 \| a b, #c \| 1200 \| true \|/); assert.equal(d.find('미룸')[0].id, r);
  const two = d.create({ from: t }); assert.equal(d.get(two).title, '할 일 사본'); assert.deepEqual(d.get(two).rows[0].props, d.get(t).rows[0].props); assert.equal(split(merge({ keys: [] }, { a: '예: "b"\n', c: ['1', 'yes'] }, '')).values.a, '예: "b"\n');
});

test('찾은 글에는 마크다운과 태그가 보이지 않는다', () => {
  const d = new Docs(temp()); d.create({ title: '계획', body: '**급한 것**\n\n<aside>\n💡\n\n가격은 [회의](https://a.b/c)에서\n\n</aside>\n' }); const [x] = d.find('가격'); assert.equal(x.text, '급한 것 💡 가격은 회의에서');
});
