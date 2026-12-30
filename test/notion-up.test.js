import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Docs } from '../helper/docs.js';
import { temp, helper } from './rig.mjs';
import { fakeNotion, TOKEN } from './fake-notion.mjs';
import { blocksOf, emojiOf, langOf, pieces, urlOf, valueOf } from '../helper/notion-blocks.js';

const fake = await fakeNotion(); process.env.DUAL_LENS_NOTION = fake.url; process.env.DUAL_LENS_NOTION_GAP = '0'; test.after(() => fake.stop());
const { NotionUp } = await import('../helper/notion-up.js');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function rig(config = {}) {
  const d = new Docs(temp()), up = new NotionUp({ config: { save() {}, ...config }, docs: () => d }); await up.connect(TOKEN); const home = fake.seed('집');
  const go = async (id, more = {}) => { up.up({ id, to: { id: home, title: '집' }, ...more }); while (up.busy) await new Promise(r => setTimeout(r, 5)); return up.job; }, put = (id, text) => d.save(id, text, d.get(id).version); return { d, up, home, go, put, page: id => up.book(d).docs[id].id };
}

test('글을 노션의 블록으로 바꾼다', () => {
  const b = blocksOf('# 하나\n\n##### 다섯\n\n**굵게** <mark>형광</mark> [밖](https://a.com) [안](doc:x) [위험](javascript:alert) 줄\n\n- 가\n    - 나\n        1. 다\n- [x] 끝\n\n```js\na\n```\n', { where: () => ({ type: 'page', id: 'P' }) });
  assert.deepEqual(b.map(x => x.type), ['heading_1', 'heading_4', 'paragraph', 'bulleted_list_item', 'to_do', 'code']); assert.equal(b[3].kids[0].kids[0].type, 'numbered_list_item'); assert.equal(b[4].data.checked, true); assert.equal(b[5].data.language, 'javascript');
  const t = b[2].data.rich_text; assert.deepEqual(t[0].annotations, { bold: true }); assert.ok(t.some(x => x.annotations?.color === 'yellow_background')); assert.ok(t.some(x => x.text?.link?.url === 'https://a.com')); assert.ok(t.some(x => x.mention?.page.id === 'P')); assert.ok(!JSON.stringify(t).includes('"url":"javascript'));
  assert.deepEqual(blocksOf(''), []); assert.equal(langOf('TSX'), 'typescript'); assert.equal(langOf('뭐지'), 'plain text'); assert.equal(urlOf('/a'), null); assert.ok(emojiOf('🛠️') && emojiOf('👨‍👩‍👧') && emojiOf('🇰🇷') && emojiOf('1️⃣')); assert.equal(emojiOf('가'), null); assert.equal(emojiOf(''), null);
  const p = pieces(`${'a'.repeat(1999)}😀b`); assert.equal(p.join(''), `${'a'.repeat(1999)}😀b`); assert.equal(p[0].length, 1999);
  assert.deepEqual(valueOf('2026-01-02T09:00/2026-01-03T10:00', { type: 'date' }, 'Asia/Seoul').date, { start: '2026-01-02T09:00', end: '2026-01-03T10:00', time_zone: 'Asia/Seoul' }); assert.deepEqual(valueOf(null, { type: 'select' }), { select: null });
});

test('문서와 하위 문서, 데이터베이스, 그림을 올리고, 다시 올리면 바뀐 곳만 바꾼다', async () => {
  const { d, up, go, put, page, home } = await rig(), pic = d.addFile(PNG, 'png'), a = d.create({ title: '기획', icon: '🧭' }), kid = d.create({ parent: a, title: '하위' }), base = d.create({ parent: a, kind: 'base', title: '할 일', base: { props: [{ name: '상태', type: 'select', options: [{ name: '완료', color: 'green' }] }, { name: '날짜', type: 'date' }, { name: '점수', type: 'number' }, { name: '만든 때', type: 'created_time' }] } }), row = d.create({ parent: base, title: '첫 줄', props: { 상태: '완료', 날짜: '2026-12-30', 점수: 3 }, body: '줄의 글' });
  put(kid, `위로 [기획](doc:${a})\n`); put(a, `# 시작\n\n[하위](doc:${kid})\n\n![할 일](doc:${base})\n\n![그림](file:${pic})\n\n| 가 | 나 |\n| --- | --- |\n| 1 | 2 |\n\n끝\n`);
  const j = await go(a); assert.equal(j.state, 'done', j.error); assert.deepEqual([j.result.made, j.result.left], [4, 0]); const P = page(a);
  assert.deepEqual(fake.outline(P), ['heading_1 시작', 'paragraph @하위', 'child_database 할 일', 'image', 'table', '  table_row 가|나', '  table_row 1|2', 'paragraph 끝', 'child_page 하위']); assert.deepEqual(fake.outline(page(kid)), ['paragraph 위로 @기획']); assert.deepEqual(fake.outline(page(row)), ['paragraph 줄의 글']);
  assert.equal(fake.pages.get(P).parent.page_id, home); assert.equal(fake.pages.get(P).icon.emoji, '🧭'); const R = fake.pages.get(page(row)).properties; assert.equal(R.상태.select.name, '완료'); assert.equal(R.점수.number, 3); assert.equal(R.날짜.date.start, '2026-12-30'); assert.equal(fake.files.size, 1);
  assert.ok(!fs.readFileSync(d.at('.notion.json'), 'utf8').includes(TOKEN));

  fake.log.length = 0; const same = await go(a); assert.equal(same.state, 'done', same.error); assert.deepEqual([same.result.made, same.result.changed, same.result.same], [0, 0, 4]); assert.deepEqual(fake.log.filter(l => !l.startsWith('GET')), []);
  const before = [...fake.pages.get(P).kids]; put(a, d.get(a).text.replace('끝', '진짜 끝')); fake.log.length = 0; const next = await go(a); assert.equal(next.result.changed, 1, next.error); const after = fake.pages.get(P).kids; assert.deepEqual(after.slice(0, 5), before.slice(0, 5)); assert.equal(after.length, before.length); assert.equal(fake.outline(P).at(-2), 'paragraph 진짜 끝'); assert.equal(fake.log.filter(l => l.startsWith('DELETE')).length, 1);
  d.patch(row, { title: '바꾼 줄', props: { 상태: '새것', 날짜: null } }); await go(a); assert.equal(fake.pages.get(page(row)).title, '바꾼 줄'); assert.equal(fake.pages.get(page(row)).properties.상태.select.name, '새것'); assert.equal(fake.pages.get(page(row)).properties.날짜.date, null);
  const b = d.get(base), props = [{ ...b.props[0], name: '진행', options: [...b.props[0].options, { name: '보류', color: 'red' }] }, ...b.props.slice(1), { name: '링크', type: 'url' }]; d.setBase(base, { ...b, props }, b.version, { 상태: '진행' }); up.renamed(d, base, { 상태: '진행' }); const r = await go(a); assert.equal(r.state, 'done', r.error); const S = fake.sources.get(up.book(d).docs[base].source).properties; assert.ok(S.진행 && !S.상태 && S.링크.type === 'url'); assert.deepEqual(S.진행.select.options.map(o => o.name), ['완료', '새것', '보류']);
});

test('노션에서도 고친 문서는 묻고, 남기거나 덮어쓴다', async () => {
  const { d, go, put, page } = await rig(), a = d.create({ title: '회의', body: '하나\n\n둘\n' }), kid = d.create({ parent: a, title: '안쪽', body: '가\n' }); await go(a); const P = page(a);
  fake.touch(P); fake.log.length = 0; assert.equal((await go(a)).result.same, 2); assert.ok(!fake.log.some(l => !l.startsWith('GET')));
  put(a, '하나\n\n셋\n'); put(kid, '나\n'); fake.log.length = 0; const ask = await go(a); assert.equal(ask.state, 'ask'); assert.deepEqual(ask.clash.map(c => c.title), ['회의']); assert.ok(!fake.log.some(l => !l.startsWith('GET')));
  const skip = await go(a, { clash: 'skip' }); assert.deepEqual([skip.result.kept, skip.result.changed], [1, 1]); assert.deepEqual(fake.outline(P).slice(0, 2), ['paragraph 하나', 'paragraph 둘']); assert.deepEqual(fake.outline(page(kid)), ['paragraph 나']); assert.equal((await go(a)).state, 'ask');
  const over = await go(a, { clash: 'over' }); assert.equal(over.state, 'done', over.error); assert.deepEqual(fake.outline(P), ['paragraph 하나', 'paragraph 셋', 'child_page 안쪽']); assert.equal((await go(a)).result.same, 2);
});

test('깊은 목록, 긴 글, 많은 블록도 한도 안에서 순서대로 올린다', async () => {
  const { d, go, page } = await rig(), deep = Array.from({ length: 7 }, (_, i) => `${'    '.repeat(i)}- 깊이${i}`).join('\n'), many = Array.from({ length: 230 }, (_, i) => `줄${i}`).join('\n\n');
  const rows = Array.from({ length: 150 }, (_, i) => `| ${i} | ${'나'.repeat(40)} |`).join('\n'), inner = Array.from({ length: 130 }, (_, i) => `- 속${i}\n    - 더${i}\n        - 또${i}`).join('\n');
  const a = d.create({ title: '긴 글', body: `${deep}\n\n${many}\n\n${'가'.repeat(250000)}\n\n| 번호 | 글 |\n| --- | --- |\n${rows}\n\n<details>\n<summary>접음</summary>\n\n${inner}\n\n</details>\n\n<columns>\n<column>\n\n${deep}\n\n</column>\n<column>\n\n| 가 | 나 |\n| --- | --- |\n| 1 | 2 |\n\n</column>\n</columns>\n\n마지막\n` }), j = await go(a); assert.equal(j.state, 'done', j.error);
  const o = fake.outline(page(a)); for (let i = 0; i < 7; i++) assert.equal(o[i], `${'  '.repeat(i)}bulleted_list_item 깊이${i}`); assert.deepEqual(o.slice(7, 237), Array.from({ length: 230 }, (_, i) => `paragraph 줄${i}`)); const long = o.slice(237).filter(l => l.startsWith('paragraph 가')); assert.ok(long.length >= 2); assert.equal(long.map(l => l.slice(10)).join('').length, 250000);
  assert.deepEqual(o.filter(l => l.startsWith('  table_row')).slice(1).map(l => parseInt(l.slice(12))), Array.from({ length: 150 }, (_, i) => i)); assert.deepEqual(o.filter(l => l.trim().startsWith('bulleted_list_item 또')).map(l => l.trim().slice(20)), Array.from({ length: 130 }, (_, i) => String(i))); assert.equal(o.at(-1), 'paragraph 마지막'); assert.ok(o.some(l => l.includes('column_list'))); assert.equal(o.filter(l => l.trim() === 'bulleted_list_item 깊이6').length, 2); assert.equal(o.filter(l => /^ {4,}table_row/.test(l)).length, 2);
});

test('멈추거나 거절당해도 노션의 글을 잃지 않고, 다시 올리면 이어진다', async () => {
  const { d, up, go, put, page } = await rig(), a = d.create({ title: '가', body: '처음\n\n가운데\n\n끝\n' }), kid = d.create({ parent: a, title: '나', body: '글\n' }); await go(a);
  put(a, '처음\n\n바뀜\n\n- 하나\n    - 둘\n        - 셋\n            - 넷\n\n끝\n'); let n = 0; fake.ctl.fail = (m, p) => m === 'PATCH' && /children$/.test(p) && ++n === 2; const bad = await go(a); fake.ctl.fail = null; assert.equal(bad.state, 'error'); assert.match(bad.error, /받아 주지 않았어요/); assert.deepEqual(fake.outline(page(a)), ['paragraph 처음', 'paragraph 가운데', 'paragraph 끝', 'child_page 나']);
  const ok = await go(a); assert.equal(ok.state, 'done', ok.error); assert.deepEqual(fake.outline(page(a)), ['paragraph 처음', 'paragraph 바뀜', 'bulleted_list_item 하나', '  bulleted_list_item 둘', '    bulleted_list_item 셋', '      bulleted_list_item 넷', 'paragraph 끝', 'child_page 나']);
  const count = fake.pages.size, b = d.create({ title: '새 글', body: '글\n' }); d.create({ parent: b, title: '새 하위', body: '글\n' }); fake.ctl.fail = (m, p) => { if (/children$/.test(p)) up.stop(); return false; }; assert.equal((await go(b)).state, 'stopped'); fake.ctl.fail = null; assert.equal((await go(b)).state, 'done'); assert.equal(fake.pages.size, count + 2); assert.deepEqual(fake.outline(page(b)), ['paragraph 글', 'child_page 새 하위']);
  fake.ctl.busy = 1; const t = Date.now(); put(kid, '쉬고\n'); assert.equal((await go(a)).state, 'done'); assert.ok(Date.now() - t >= 900);
});

test('노션에서 지운 페이지는 새로 만들고, 옮긴 문서는 옮긴다', async () => {
  const { d, go, page, home, up } = await rig(), a = d.create({ title: '가', body: '글\n' }), b = d.create({ parent: a, title: '나', body: '글\n' }), c = d.create({ parent: b, title: '다', body: '글\n' }); await go(a); const C = page(c); d.move(c, { parent: a }); let j = await go(a); assert.equal(j.state, 'done', j.error); assert.equal(page(c), C); assert.equal(fake.pages.get(C).parent.page_id, page(a));
  fake.pages.get(page(b)).in_trash = true; j = await go(a); assert.equal(j.result.made, 1, j.error); assert.equal(fake.pages.get(page(b)).in_trash, false); fake.pages.get(page(a)).in_trash = true; j = await go(a); assert.equal(j.state, 'done', j.error); assert.equal(fake.pages.get(page(a)).parent.page_id, home); assert.equal(fake.outline(page(a)).length, 3);
  const old = page(a), other = fake.seed('다른 집'); j = await go(a, { to: { id: other, title: '다른 집' }, fresh: true }); assert.equal(j.result.made, 3, j.error); assert.notEqual(page(a), old); assert.equal(fake.pages.get(old).in_trash, false); assert.equal(up.state(a).to.title, '다른 집');
  fake.pages.get(page(a)).in_trash = true; fake.pages.get(other).in_trash = true; up.up({ id: a }); while (up.busy) await new Promise(r => setTimeout(r, 5)); assert.match(up.job.error, /다시 골라/); assert.equal(up.state(a).up, undefined);
  const one = d.create({ title: '혼자', body: '글\n' }); d.create({ parent: one, title: '안 감' }); j = await go(one, { to: { top: true }, alone: true }); assert.equal(j.result.made, 1, j.error); assert.ok(!fake.byTitle('안 감')); d.addFile(PNG, 'png');
});

test('큰 그림은 빼고 이름만 적고, 토큰은 잠가 둔다', async () => {
  fake.ctl.limit = 10; const { d, go, page, up } = await rig(), pic = d.addFile(PNG, 'png'), a = d.create({ title: '그림', body: `![풍경](file:${pic})\n` }), j = await go(a); fake.ctl.limit = 5 * 1024 * 1024; assert.equal(j.result.left, 1, j.error); assert.deepEqual(fake.outline(page(a)), ['paragraph (그림) 풍경']); await assert.rejects(up.connect('짧음'), /맞지 않아요/); await assert.rejects(up.connect(`${TOKEN}x`), /끝났거나/);
  const config = { save() {} }, u = new NotionUp({ config, docs: () => d, lock: () => ({ seal: s => [...s].reverse().join(''), open: s => [...s].reverse().join('') }) }); await u.connect(TOKEN); assert.ok(!JSON.stringify(config).includes(TOKEN)); assert.ok((await u.places('')).some(p => p.title === '집')); assert.ok(!JSON.stringify(u.state()).includes('ntn')); u.leave(); assert.equal(u.state().on, false); assert.throws(() => u.up({ id: a }), /먼저 노션/);
});

test('올리기는 PC에서만 하고 토큰을 돌려주지 않는다', async () => {
  const h = await helper({ claude: [], gpt: [] }); try {
    assert.equal((await h.call('GET notion')).on, false); assert.equal((await h.call('POST notion/connect', { token: TOKEN })).ok, true); const s = await h.call('GET notion'); assert.equal(s.name, '우리 집'); assert.ok(!JSON.stringify([s, await h.call('GET state')]).includes(TOKEN)); assert.equal((await h.call('GET notion', undefined, 'x')).code, 401);
    const { id } = await h.call('POST docs', { title: '문서', body: '글\n' }); assert.equal((await h.call('POST notion/up', { id })).code, 400); assert.equal((await h.call('POST notion/up', { id, to: { top: true } })).ok, true); for (let i = 0; i < 100 && (await h.call('GET notion')).job.state === 'run'; i++) await new Promise(r => setTimeout(r, 20)); const e = await h.call(`GET notion?id=${id}`); assert.equal(e.job.state, 'done', e.job.error); assert.match(e.up.url, /notion\.so/); assert.ok(fs.existsSync(path.join(h.store, 'docs', '.notion.json')));
  } finally { await h.stop(); }
});

test('화면에 물은 답을 문서로 남겨 노션까지 올린다', async () => {
  const h = await helper({ claude: [{ text: '저장을 누르세요.' }], gpt: [{ text: '오른쪽 위예요.' }] }); try {
    let th = (await h.call('POST threads', { kind: 'screen', title: '창', text: '어디야?', ask: true, image: `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff]).toString('base64')}`, target: { marked: true } })).thread; th = await h.until(th.id, x => x.turns.length && Object.values(x.turns[0].answers).every(a => a.state === 'done'));
    const { id } = await h.call('POST thread/keep', { id: th.id, turn: 0 }); await h.call('POST notion/connect', { token: TOKEN }); assert.equal((await h.call('POST notion/up', { id, to: { top: true } })).ok, true); for (let i = 0; i < 100 && (await h.call('GET notion')).job.state === 'run'; i++) await new Promise(r => setTimeout(r, 20));
    const e = await h.call(`GET notion?id=${id}`); assert.equal(e.job.state, 'done', e.job.error); const said = JSON.stringify([...fake.blocks.values()]); for (const x of ['어디야?', '저장을 누르세요.', '오른쪽 위예요.']) assert.ok(said.includes(x), x); assert.ok(said.includes('file_upload'), '캡처');
  } finally { await h.stop(); }
});
