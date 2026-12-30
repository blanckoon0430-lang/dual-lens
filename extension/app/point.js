// 두 AI가 답에서 화면의 한 곳을 짚은 자리를 읽는다. 화면에 있는 것의 목록에서 고른 번호는 [[12]], 목록에 없는 곳은 그림에서 본 자리로 [[63%,12%]]처럼 적혀 온다(helper/prompt.js가 그렇게 부탁한다).
// 도우미(helper/)와 답을 보이는 화면(app.js)이 함께 쓴다.
const MARK = String.raw`\[\[\s*(\d{1,3}(?:\.\d+)?\s*%\s*,\s*\d{1,3}(?:\.\d+)?\s*%|\d{1,3}\s*번?(?:\s*,\s*\d{1,3}\s*번?)*)\s*\]\]`;
export const MARKS = new RegExp(MARK, 'g');
// 괄호 안에 적힌 것을 열쇠로 나눈다. '12, 13'은 두 곳이고 '63%, 12%'는 한 곳이다.
export const keysOf = inside => inside.includes('%') ? [inside.replace(/[^\d.,%]/g, '')] : inside.match(/\d+/g).map(n => String(Number(n)));
export const keysIn = text => [...new Set([...String(text).matchAll(MARKS)].flatMap(m => keysOf(m[1])))];
// 짚은 표시를 뺀 글. 복사하거나 파일에 적거나 다음 질문에 넣을 때 쓴다.
// '이제 [[12]]를 누르세요'처럼 이름이 올 자리에 번호만 적혀 왔으면 짚은 것(places)의 이름을 넣고 조사를 맞춘다. 이름을 모르면 '그곳'이라고 적는다.
export const unmark = (text, places = []) => String(text).replace(new RegExp(`(\\*\\*|["'])(${MARK})\\1`, 'g'), '$2').replace(new RegExp(`(^|[ (])${MARK}(?: (?=[을를은는]\\s))?(을|를|이|가|은|는|과|와|으로|로)?(?=[가-힣]|[\\s.,!?)]|$)`, 'gm'), (all, gap, inside, josa, i, whole) => {
  if (!josa && !/[가-힣]/.test(whole[i + all.length] || '')) return all; // 문장 끝이나 다른 말 앞에 붙은 표시
  const before = whole.slice(0, i), names = keysOf(inside).map(at => /"(.+)"$/.exec(places.find(p => p.at === at)?.label || '')?.[1] || ''), last = names.at(-1);
  if (last && SAID.test(before.slice(before.lastIndexOf(last) + last.length)) && before.includes(last)) return josa || ''; // 바로 앞에서 이름을 말했다
  return gap + (names.every(Boolean) ? names.map(n => `"${n}"`).join(', ') : '그곳') + (josa ? suited(names.every(Boolean) ? last : '그곳', josa) : '');
}).replace(new RegExp(`^${MARK} ?| ?${MARK}(?: ?${MARK})*(?=[\\s.,!?)…]|$)|${MARK}`, 'gm'), '');
const SAID = /^["'*)\s]*(?:버튼|링크|메뉴|탭|칸|항목|아이콘|스위치|상자|목록|글|이미지|제목|창)?["'*)\s]*$/;
// 앞말의 받침에 맞는 조사. 한글로 끝나지 않는 이름이면 적혀 온 그대로 둔다.
function suited(word, josa) {
  const pair = [['을', '를'], ['이', '가'], ['은', '는'], ['과', '와'], ['으로', '로']].find(p => p.includes(josa)), end = word.replace(/[^가-힣a-z\d]+$/i, '').slice(-1).charCodeAt(0) - 0xac00;
  return end >= 0 && end < 11172 ? pair[end % 28 && !(pair[1] === '로' && end % 28 === 8) ? 0 : 1] : josa;
}
// '누르세요 [[2]].'처럼 마침표 앞에 적혀 오면 마침표 뒤로 옮긴다. 화면에 보이는 번호는 문장 끝에 붙는 것이 읽기 좋다.
export const behind = text => String(text).replace(new RegExp(` ?((?:${MARK} ?)+)([.,!?…]+)`, 'g'), (_, marks, ...m) => `${m[1]} ${marks.trim()}`);
// 답이 오는 동안에는 끝에서 덜 온 표시를 숨긴다.
export const whole = text => String(text).replace(/\[\[?[\d.,%\s번]*\]?$/, '');

// 답에서 새로 짚은 자리를 places에 더한다. 번호는 두 답에서 처음 나온 차례이고, 같은 곳을 짚으면 같은 번호를 쓴다(twin). 그때 자리는 먼저 적힌 것이 맡고, 목록에서 고른 정확한 자리를 알게 되면 거기로 바꾼다. 더한 것이 있으면 true
export function gather(places, text, things) {
  const was = places.length;
  for (const at of keysIn(text)) {
    if (places.some(p => p.at === at) || new Set(places.map(p => p.n)).size >= 12) continue;
    const next = Math.max(0, ...places.map(p => p.n)) + 1;
    if (!at.includes('%')) {
      const t = things[at - 1], same = t && places.find(p => p.rough && !p.twin && holds(t.rect, p.rect)); if (!t) continue;
      if (same) { delete same.rough; Object.assign(same, t); } places.push({ at, n: next, ...t, ...(same && { n: same.n, twin: true }) }); continue;
    }
    const [x, y] = at.split(',').map(v => parseFloat(v) / 100); if (!(x <= 1 && y <= 1)) continue;
    const same = places.find(p => !p.twin && (p.rough ? Math.hypot(p.rect.x - x, p.rect.y - y) < .02 : holds(p.rect, { x, y })));
    places.push({ at, n: next, rough: true, rect: { x, y, w: 0, h: 0 }, ...(same && { n: same.n, twin: true }) });
  }
  return places.length > was;
}
const holds = (r, p) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
// 다 적힌 답(texts)에 남아 있지 않은 자리를 뺀다. 자리를 맡던 것이 빠지면 같은 번호를 쓰던 것이 맡는다.
export function still(places, texts) {
  const used = new Set(texts.flatMap(keysIn)), left = places.filter(p => used.has(p.at)), held = new Set(left.filter(p => !p.twin).map(p => p.n));
  for (const p of left) if (p.twin && !held.has(p.n)) { delete p.twin; held.add(p.n); } return left;
}
