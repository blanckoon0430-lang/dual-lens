// 문서를 글로 쓰고 다시 읽어도 달라지지 않는지 본다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ICON, NOTION, inline, parse, relink, settle, stringify, tidyInline } from '../extension/app/md.js';

const again = text => stringify(parse(text));
const kinds = text => parse(text).content.map(n => n.type === 'item' ? `${n.attrs.kind}${n.attrs.depth}` : n.type + (n.attrs?.depth || ''));

test('흔한 글은 한 글자도 달라지지 않는다', () => {
  const text = `# 제목\n\n본문 **굵게** *기울임* ~~지움~~ \`코드\` <u>밑줄</u> <mark>강조</mark> [링크](https://a.kr/b?c=1)\n두 번째 줄\n\n- 하나\n    - 둘\n        1. 셋\n        2. 넷\n- 다섯\n\n    목록 안의 문단\n\n- [ ] 할 일\n- [x] 한 일\n\n3. 셋부터\n4. 넷\n\n> 인용\n>\n> - 안의 목록\n\n<aside>\n💡 색 상자\n\n둘째 문단\n\n</aside>\n\n<details>\n<summary>접는 **글**</summary>\n\n안쪽\n\n</details>\n\n<columns>\n<column>\n\n왼쪽\n\n</column>\n<column>\n\n오른쪽\n\n</column>\n</columns>\n\n| 이름 | 값 |\n| --- | ---: |\n| a \\| b | 줄<br>바꿈 |\n\n\`\`\`js\nconst a = "**b**";\n\n    들여쓰기\n\`\`\`\n\n---\n\n![그림](file:a.png)\n\n![할 일](doc:abc123)\n\n[다른 문서](doc:xyz)를 보세요.\n`;
  assert.equal(again(text), text);
});
test('빈 문단은 빈 줄로 남는다', () => {
  assert.deepEqual(kinds('가\n\n\n\n나\n'), ['paragraph', 'paragraph', 'paragraph', 'paragraph']); assert.equal(again('가\n\n\n\n나\n'), '가\n\n\n\n나\n'); assert.equal(again(''), '');
});
test('다른 프로그램이 쓴 목록도 읽는다', () => {
  assert.deepEqual(kinds('* 하나\n  * 둘\n\t* 셋\n\n+ 넷'), ['bullet0', 'bullet1', 'bullet2', 'bullet0']);
  assert.deepEqual(kinds('1. 하나\n   - 둘\n2) 셋\n\n   문단'), ['number0', 'bullet1', 'number0', 'paragraph1']);
  assert.deepEqual(kinds('- [X] 됨\n-\n글'), ['todo0', 'bullet0']);
});
test('모르는 모양은 글자 그대로 둔다', () => {
  for (const t of ['<div class="a">\n<b>x</b>\n</div>\n', '$$\nx^2 + y\n\nz\n$$\n', '<!-- 메모 -->\n', '<details>\n닫지 않음\n', '각주[^1]와 [빈 괄호]와 a_b_c와 2 * 3 * 4\n\n[^1]: 설명\n', '문장 ![작은 그림](a.png) 중간\n']) assert.equal(again(t), t);
});
test('글자로 적은 기호가 모양으로 바뀌지 않는다', () => {
  for (const t of ['**별표**', '# 제목 아님', '- 목록 아님', '1. 번호 아님', '> 인용', '| 표 |', '---', '```', '[글](주소)', '<u>x</u>', '\\*', 'https://a.kr', '`코드`', '[ ] 할 일', '<aside>', '-', '_a_', '~~x~~', '![a](b)', 'doc: [a](doc:b)']) {
    for (const node of [{ type: 'paragraph', attrs: { depth: 0 } }, { type: 'item', attrs: { kind: 'bullet', checked: false, start: null, depth: 0 } }, { type: 'heading', attrs: { level: 2 } }]) { const doc = { type: 'doc', content: [{ ...node, content: [{ type: 'text', text: t }] }] }; assert.deepEqual(parse(stringify(doc)), doc, `${node.type}: ${t} → ${stringify(doc)}`); }
  }
});
test('링크만 바꾸고 코드 안은 그대로 둔다', () => {
  const up = h => h.startsWith('doc:') ? `../가 나/${h.slice(4)}.md` : null;
  assert.equal(relink('[a](doc:x) `[a](doc:x)` ![b](doc:y) [c](https://a.kr)\n```\n[a](doc:x)\n```', up), '[a](<../가 나/x.md>) `[a](doc:x)` ![b](<../가 나/y.md>) [c](https://a.kr)\n```\n[a](doc:x)\n```');
  assert.equal(relink('[a](<../가 나/x.md#x>)', h => h.endsWith('#x') ? 'doc:x' : null), '[a](doc:x)');
});

// 아무렇게나 만든 문서 3000개를 쓰고 다시 읽는다. 씨앗이 정해져 있어 늘 같은 문서가 나온다.
test('아무 문서나 쓰고 다시 읽으면 같다', () => {
  let seed = 7; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); }, one = l => l[rnd(l.length)];
  const words = ['가나다', 'abc', '*', '**', '_', '~~', '`', '[', ']', '(', ')', '<', '>', '#', '- ', '1. ', '|', '\\', ' ', '  ', '!', 'https://a.kr/x_y', '<br>', '</details>', '---', '💡', '.', '"', '$$', '[x](y)', '&nbsp;', '<b>'];
  const marks = () => ['strong', 'em', 'strike', 'underline', 'highlight', 'code', 'link'].filter(() => !rnd(5)).map(type => type === 'link' ? { type, attrs: { href: one(['https://b.kr', 'a b', 'x(1)y', '#z']), title: one([null, null, '말 "말"']) } } : { type });
  const texts = () => Array.from({ length: rnd(5) }, () => { const k = rnd(12); if (!k) return { type: 'hard_break' }; if (k === 1) return { type: 'mention', attrs: { id: 'ab12', title: one(['문서', 'a*b*', '[x]']) } }; const m = marks(), text = Array.from({ length: 1 + rnd(4) }, () => one(words)).join(''); return m.some(x => x.type === 'code') && !text.trim() ? { type: 'text', text: 'x' } : { type: 'text', text, ...(m.length && { marks: m }) }; });
  const words1 = n => { const c = tidyInline(texts()); return { ...n, ...(c.length && { content: c }) }; };
  const block = deep => {
    const depth = rnd(3); switch (rnd(deep ? 9 : 13)) {
      case 0: case 1: return words1({ type: 'paragraph', attrs: { depth } }); case 2: return words1({ type: 'heading', attrs: { level: 1 + rnd(6) } });
      case 3: case 4: case 5: { const kind = one(['bullet', 'number', 'todo']); return words1({ type: 'item', attrs: { kind, checked: kind === 'todo' && !!rnd(2), start: null, depth } }); }
      case 6: return { type: 'code', attrs: { lang: one(['', 'js']), depth }, content: [{ type: 'text', text: one(['a', '```\nb', '\n  c\n\n', '</aside>', '<details>', '| a |']) }] };
      case 7: return { type: 'divider' }; case 8: return one([{ type: 'image', attrs: { src: one(['file:a.png', 'https://a.kr/b c.png']), alt: one(['', '그림 [1]']), depth } }, { type: 'base', attrs: { id: 'q1', title: '표' } }]);
      case 9: return { type: 'quote', content: list(1) }; case 10: return { type: 'callout', attrs: { icon: one([ICON, '⚠️', '👩‍💻', '🇰🇷']) }, content: list(1) };
      case 11: return { type: 'toggle', attrs: { open: false }, content: [words1({ type: 'summary' }), ...list(1)] };
      default: return one([() => ({ type: 'columns', content: [{ type: 'column', content: list(1) }, { type: 'column', content: list(1) }] }), () => { const n = 1 + rnd(3); return { type: 'table', content: Array.from({ length: 1 + rnd(3) }, (_, y) => ({ type: 'table_row', content: Array.from({ length: n }, () => words1({ type: y ? 'table_cell' : 'table_header', attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null } })) })) }; }])();
    }
  };
  const bare = n => n.type === 'paragraph' && !n.content;
  const list = deep => { let l = settle(Array.from({ length: 1 + rnd(6) }, () => block(deep))); while (l.length > 1 && bare(l.at(-1))) l.pop(); return settle(l); };
  let bad = 0; for (let i = 0; i < 3000; i++) { const doc = { type: 'doc', content: list(0) }, text = stringify(doc), back = parse(text); try { assert.deepEqual(back, doc); assert.equal(stringify(back), text); } catch (e) { if (bad++ < 3) console.log(`${i}\n${text}\n${e.message.slice(0, 900)}`); } }
  assert.equal(bad, 0);
});
test('블록마다 노션의 짝이 있다', () => { for (const t of ['paragraph', 'heading', 'item', 'quote', 'callout', 'toggle', 'columns', 'column', 'code', 'table', 'divider', 'image', 'base', 'mention']) assert.ok(NOTION[t], t); assert.equal(inline('a').length, 1); });
