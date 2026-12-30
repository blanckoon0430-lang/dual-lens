// 고치기 전과 뒤를 줄 단위로 비교한다. 화면에 보여 줄 때와 검토하는 AI에게 넘길 때 함께 쓴다.

const split = text => { if (!text) return []; const l = text.replace(/\r\n/g, '\n').split('\n'); if (l.at(-1) === '') l.pop(); return l; };
const LIMIT = 4000; // 이보다 많이 다르면 하나씩 맞춰 보지 않고 통째로 바뀐 것으로 본다

// 두 글의 줄을 [' ' 그대로 | '-' 지움 | '+' 넣음, 줄] 목록으로 만든다(Myers 방식).
export function compare(before, after) {
  const a = split(before), b = split(after); let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail), y = b.slice(head, b.length - tail);
  return [...a.slice(0, head).map(l => [' ', l]), ...middle(x, y), ...a.slice(a.length - tail).map(l => [' ', l])];
}
function middle(a, b) {
  const whole = () => [...a.map(l => ['-', l]), ...b.map(l => ['+', l])], n = a.length, m = b.length;
  if (!n || !m) return whole();
  const max = Math.min(n + m, LIMIT), v = new Int32Array(2 * max + 3), at = k => k + max + 1, steps = [];
  let d = 0, found = false;
  for (; d <= max && !found; d++) {
    steps.push(v.slice(at(-d) - 1, at(d) + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[at(k - 1)] < v[at(k + 1)]) ? v[at(k + 1)] : v[at(k - 1)] + 1, y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[at(k)] = x;
      if (x >= n && y >= m) { found = true; break; }
    }
  }
  if (!found) return whole();
  const out = []; let x = n, y = m;
  for (d = d - 1; d >= 0; d--) {
    const s = steps[d], g = k => s[k + d + 1], k = x - y, down = k === -d || (k !== d && g(k - 1) < g(k + 1)), px = d ? (down ? g(k + 1) : g(k - 1)) : 0, py = d ? px - (down ? k + 1 : k - 1) : 0;
    while (x > px && y > py && x > 0 && y > 0 && a[x - 1] === b[y - 1]) { out.push([' ', a[--x]]); y--; }
    if (!d) break;
    if (down) out.push(['+', b[--y]]); else out.push(['-', a[--x]]);
  }
  return tidy(out.reverse());
}
// 바뀐 묶음 안에서는 지운 줄을 먼저, 넣은 줄을 나중에 둔다.
function tidy(ops) {
  const out = []; let del = [], add = [];
  const flush = () => { out.push(...del, ...add); del = []; add = []; };
  for (const o of ops) if (o[0] === '-') del.push(o); else if (o[0] === '+') add.push(o); else { flush(); out.push(o); }
  flush(); return out;
}

// 바뀐 곳과 그 둘레 세 줄만 묶음으로 자른다. a와 b는 고치기 전과 뒤에서 그 묶음이 시작하는 줄 번호다.
export function hunks(ops, around = 3) {
  const out = []; let a = 1, b = 1, now = null, quiet = 0;
  ops.forEach(([kind, line], i) => {
    if (kind !== ' ') {
      if (!now) { const lead = ops.slice(Math.max(0, i - around), i).reverse(), keep = []; for (const o of lead) { if (o[0] !== ' ') break; keep.unshift(o); } now = { a: a - keep.length, b: b - keep.length, lines: keep.map(o => ` ${o[1]}`) }; out.push(now); }
      now.lines.push(kind + line); quiet = 0;
    } else if (now) {
      const more = ops.slice(i, i + around * 2 + 1 - quiet).some(o => o[0] !== ' ');
      if (quiet < around || more) { now.lines.push(` ${line}`); quiet++; } else { now = null; quiet = 0; }
    }
    if (kind !== '+') a++; if (kind !== '-') b++;
  });
  return out;
}

export function diff(before, after) {
  const ops = compare(before ?? '', after ?? '');
  return { add: ops.filter(o => o[0] === '+').length, del: ops.filter(o => o[0] === '-').length, hunks: hunks(ops) };
}
export const unified = d => d.hunks.map(h => `@@ -${h.a},${h.lines.filter(l => l[0] !== '+').length} +${h.b},${h.lines.filter(l => l[0] !== '-').length} @@\n${h.lines.join('\n')}`).join('\n');
