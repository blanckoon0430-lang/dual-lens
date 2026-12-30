// 노션에서 내보낸 모양의 zip을 읽고, 내보낸 것을 다시 읽는다.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { temp } from './rig.mjs';
process.env.DUAL_LENS_HOME = temp();
const { Docs } = await import('../helper/docs.js'), { bring, guess, readCsv, readDate, take } = await import('../helper/notion.js'), { unzip, zip } = await import('../helper/zip.js');
const h = n => String(n).repeat(32).slice(0, 32), png = Buffer.from('89504e470d0a1a0a00000000', 'hex'), enc = encodeURIComponent, of = (d, t) => d.list().docs.find(x => x.title === t && !x.template);

test('zip을 쓰고 읽는다', () => {
  const files = [{ name: '가 나/다.md', data: Buffer.from('안녕'.repeat(1000)) }, { name: '빈.txt', data: Buffer.alloc(0) }], buf = zip(files); assert.deepEqual(unzip(buf), files);
  const dir = temp(), f = path.join(dir, 'a.zip'); fs.writeFileSync(f, buf); assert.equal(execFileSync('python3', ['-I', '-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip(),z.namelist()[0])', f]).toString().trim(), 'None 가 나/다.md');
  assert.throws(() => unzip(Buffer.from('아무 글')), /zip 파일이 아니거나/); assert.throws(() => unzip(Buffer.concat([buf.subarray(40), Buffer.alloc(0)])), /깨져서/);
});
test('노션이 적는 날짜와 CSV를 읽는다', () => {
  assert.equal(readDate('2026년 12월 30일'), '2026-12-30'); assert.equal(readDate('2026년 12월 30일 오후 2:05'), '2026-12-30T14:05'); assert.equal(readDate('December 30, 2026 12:00 AM (GMT+9)'), '2026-12-30T00:00'); assert.equal(readDate('2026/12/30 → 2027/01/02'), '2026-12-30/2027-01-02'); assert.equal(readDate('내일'), null);
  assert.deepEqual(readCsv('\uFEFF이름,값\r\n"a, ""b""","1\n2"\r\n'), [['이름', '값'], ['a, "b"', '1\n2']]); assert.equal(guess('상태', ['완료', '진행']).type, 'select'); assert.deepEqual(guess('태그', ['a, b', 'a']).options, ['a', 'b']); assert.equal(guess('전화', ['010-1', '02-3']).type, 'rich_text');
});
test('노션에서 내보낸 것을 가져온다', () => {
  const d = new Docs(temp()), db = `프로젝트 ${h('a')}/할 일 ${h('b')}`, inner = zip([
    { name: `프로젝트 ${h('a')}.md`, data: `# 프로젝트\n\n<aside>\n💡 알림\n\n</aside>\n\n[세부: 계획](${enc(`프로젝트 ${h('a')}`)}/${enc(`세부 계획 ${h('c')}`)}.md)\n\n[할 일](${db.split('/').map(enc).join('/')}.csv)\n\n![그림](${enc(`프로젝트 ${h('a')}`)}/image.png)\n\n[다른 것](https://www.notion.so/x-${h('c')}?pvs=4)\n` },
    { name: `프로젝트 ${h('a')}/세부 계획 ${h('c')}.md`, data: '# 세부: 계획\n\n- 하나\n    - 둘\n' }, { name: `프로젝트 ${h('a')}/image.png`, data: png }, { name: `프로젝트 ${h('a')}/자료.pdf`, data: 'x' },
    { name: `${db}.csv`, data: '\uFEFF이름,상태\n청소,완료\n' }, { name: `${db}_all.csv`, data: '\uFEFF이름,상태,마감,끝\n청소,완료,2026년 12월 30일,Yes\n빨래,시작 전,,No\n' }, { name: `${db}/청소 ${h('d')}.md`, data: '# 청소\n\n상태: 완료\n마감: 2026년 12월 30일\n끝: Yes\n\n바닥부터\n' },
  ]);
  const r = bring(d, 'Export.zip', zip([{ name: 'ExportBlock-1-Part-1.zip', data: inner }])); assert.deepEqual([r.count, r.images, r.skip], [5, 1, 1]);
  const text = d.get(of(d, '프로젝트').id).text, sub = of(d, '세부: 계획').id, base = of(d, '할 일').id; assert.match(text, /^<aside>\n💡 알림\n\n<\/aside>/); assert.ok(text.includes(`[세부: 계획](doc:${sub})`) && text.includes(`![할 일](doc:${base})`) && /!\[그림\]\(file:\w+\.png\)/.test(text) && text.includes(`[다른 것](doc:${sub})`), text);
  const t = d.get(base); assert.deepEqual(t.props.map(p => p.type), ['select', 'date', 'checkbox']); assert.deepEqual(t.rows.map(x => [x.title, x.props]), [['청소', { 상태: '완료', 마감: '2026-12-30', 끝: true }], ['빨래', { 상태: '시작 전', 끝: false }]]); assert.equal(d.get(of(d, '청소').id).text, '바닥부터\n');
  const out = take(d, of(d, '프로젝트').id), names = unzip(out.data).map(f => f.name); assert.equal(out.name, '프로젝트.zip'); assert.deepEqual(names.slice(0, 5), ['프로젝트.md', '프로젝트/세부 계획.md', '프로젝트/할 일.csv', '프로젝트/할 일/청소.md', '프로젝트/할 일/빨래.md']);
  const e = new Docs(temp()); bring(e, out.name, out.data); const again = e.get(of(e, '할 일').id); assert.deepEqual(again.rows.map(x => [x.title, x.props]), t.rows.map(x => [x.title, x.props])); assert.equal(e.get(of(e, '프로젝트').id).text.replace(/(doc|file):\w+/g, '$1'), text.replace('[다른 것]', '[세부: 계획]').replace(/(doc|file):\w+/g, '$1')); assert.throws(() => bring(e, 'a.txt', Buffer.from('x')), /찾지 못했어요/);
});
test('줄이 많은 데이터베이스도 오래 걸리지 않는다', () => {
  const d = new Docs(temp()), t = Date.now(), r = bring(d, '큰 표.csv', Buffer.from(`이름,값\n${Array.from({ length: 1500 }, (_, i) => `줄 ${i},${i}`).join('\n')}`)); assert.equal(r.count, 1501); const b = d.get(r.first); assert.equal(b.rows.length, 1500); assert.deepEqual([b.rows[1499].title, b.rows[1499].props.값], ['줄 1499', 1499]); assert.ok(Date.now() - t < 15000, `${Date.now() - t}`); console.log(`가져오기 ${Date.now() - t}ms`); const u = Date.now(); d.list(); console.log(`다시 훑기 ${Date.now() - u}ms`);
});
