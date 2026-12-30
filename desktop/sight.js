// 구성요소를 읽을 수 없는 곳(화면을 스스로 그리는 프로그램, 관리자 권한으로 켠 창 등)에서 그림만 보고 마우스 아래에 있는 덩어리를 찾는다.
// 획이나 윤곽처럼 색이 바뀌는 곳을 작은 칸으로 모으고, 마우스에서 가장 가까운 칸부터 이어 붙여 글 한 줄이나 아이콘 하나를 만든다.
// 길고 곧은 선은 칸막이나 테두리라서 세지 않고, 그 선을 넘어 잇지도 않는다. 자리는 모두 그림의 픽셀이다. test/에서 그대로 시험한다.
globalThis.dualLensSight ??= ({ data, width: W, height: H }) => {
  const CELL = 4, EDGE = 60, FLAT = 40, UPRIGHT = 28; // 칸의 크기, 색이 바뀌었다고 볼 차이(빨강, 초록, 파랑을 더한 값), 이보다 길면 선으로 치는 가로와 세로
  const w = Math.ceil(W / CELL), h = Math.ceil(H / CELL), ink = new Uint8Array(W * H), rule = new Uint8Array(W * H), cells = new Uint8Array(w * h), floor = new Uint8Array(w * h), wall = new Uint8Array(w * h);
  const differ = (a, b) => Math.abs(data[a] - data[b]) + Math.abs(data[a + 1] - data[b + 1]) + Math.abs(data[a + 2] - data[b + 2]) >= EDGE;
  // 한 줄을 따라가며 이어진 곳을 찾는다. 짧으면 획, 길면(straight) 선이다.
  function runs(lines, length, step, across, straight, line) {
    for (let l = 0; l < lines; l++) for (let i = 0, from = -1, at = l * across; i <= length; i++, at += step) {
      if (i < length && differ(at * 4, (at + across) * 4)) { if (from < 0) from = i; continue; }
      if (from < 0) continue;
      if (!straight(l, from, i)) for (let k = from; k < i; k++) ink[l * across + k * step] = 1;
      else for (let k = from; k < i; k++) line(l, k);
      from = -1;
    }
  }
  runs(H - 1, W, 1, W, (y, a, b) => b - a >= FLAT, (y, x) => { rule[y * W + x] = 1; floor[(y / CELL | 0) * w + (x / CELL | 0)] = 1; });
  // 짧은 세로선이라도 바로 위아래의 가로선 사이를 거의 다 채우면 버튼의 옆 테두리다. 모서리가 둥글면 조금 모자란다.
  const lid = (x, y, step) => { for (let d = 0; d < 8; d++) for (let a = Math.max(0, x - 7); a <= Math.min(W - 1, x + 7); a++) if (rule[(y + d * step) * W + a]) return y + d * step; return -1; };
  const side = (x, a, b) => { if (b - a < 12) return false; const top = lid(x, a, -1), low = lid(x, b - 1, 1); return top >= 0 && low >= 0 && b - a > (low - top) * .7; };
  runs(W - 1, H, W, 1, (x, a, b) => b - a >= UPRIGHT || side(x, a, b), (x, y) => { wall[(y / CELL | 0) * w + (x / CELL | 0)] = 1; });
  for (let y = 0, at = 0; y < H; y++) for (let x = 0; x < W; x++, at++) if (ink[at]) { const c = (y / CELL | 0) * w + (x / CELL | 0); if (cells[c] < 255) cells[c]++; }
  const full = (x, y) => x >= 0 && y >= 0 && x < w && y < h && cells[y * w + x] > 1; // 점 하나는 티끌로 본다

  // 맞닿은 칸을 모은다. 가로로는 한 칸이 비어도 잇는다.
  function gather(x, y, seen) {
    const r = { x0: x, y0: y, x1: x, y1: y }, todo = [y * w + x]; seen.add(todo[0]);
    while (todo.length && seen.size < 60000) {
      const c = todo.pop(), cx = c % w, cy = c / w | 0; r.x0 = Math.min(r.x0, cx); r.x1 = Math.max(r.x1, cx); r.y0 = Math.min(r.y0, cy); r.y1 = Math.max(r.y1, cy);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = cx + dx, ny = cy + dy, n = ny * w + nx; if (!full(nx, ny) || seen.has(n)) continue;
        if ((dy && floor[Math.min(cy, ny) * w + cx] && floor[Math.min(cy, ny) * w + nx]) || (dx && wall[cy * w + Math.min(cx, nx)])) continue;
        seen.add(n); todo.push(n);
      }
    }
    return r;
  }
  // 같은 줄에 가까이 놓인 것을 이어 붙인다(낱말 사이, 아이콘과 글). 훨씬 큰 것(사진, 얼굴 그림)은 다른 것으로 본다.
  function stretch(r, seen) {
    for (let more = true; more && r.y1 - r.y0 < 10;) {
      more = false; const tall = r.y1 - r.y0 + 1, gap = Math.max(3, Math.round(tall * .4));
      for (const side of [-1, 1]) for (let d = 1; d <= gap && !more; d++) {
        const x = side < 0 ? r.x0 - d : r.x1 + d; let shut = false;
        for (let y = r.y0; y <= r.y1; y++) if (wall[y * w + (side < 0 ? x : x - 1)]) shut = true;
        if (shut) break;
        for (let y = r.y0; y <= r.y1 && !more; y++) if (full(x, y) && !seen.has(y * w + x)) {
          const o = gather(x, y, seen), over = Math.min(o.y1, r.y1) - Math.max(o.y0, r.y0) + 1;
          if (o.y1 - o.y0 + 1 > tall * 2.2 || over < Math.min(tall, o.y1 - o.y0 + 1) / 2) continue;
          r.x0 = Math.min(r.x0, o.x0); r.x1 = Math.max(r.x1, o.x1); r.y0 = Math.min(r.y0, o.y0); r.y1 = Math.max(r.y1, o.y1); more = true;
        }
      }
    }
    return r;
  }
  return (px, py) => {
    const cx = px / CELL | 0, cy = py / CELL | 0; let near = null, least = 8; // 이만큼(px) 안에 있는 것만 가리킨 것으로 본다
    for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 3; x <= cx + 3; x++) if (full(x, y)) {
      const far = Math.hypot(Math.max(0, x * CELL - px, px - x * CELL - CELL), Math.max(0, y * CELL - py, py - y * CELL - CELL) * 1.4); if (far < least) { near = [x, y]; least = far; }
    }
    if (!near) return null;
    const seen = new Set(), r = stretch(gather(...near, seen), seen); let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = r.y0 * CELL; y < Math.min(H, (r.y1 + 1) * CELL); y++) for (let x = r.x0 * CELL; x < Math.min(W, (r.x1 + 1) * CELL); x++) if (ink[y * W + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const wide = x1 - x0 + 2, tall = y1 - y0 + 2; // 색이 바뀐 자리는 그 오른쪽(아래쪽) 픽셀까지다
    return Math.max(wide, tall) < 7 || wide * tall > W * H * .1 || tall > H * .5 ? null : { x: x0, y: y0, w: wide, h: tall, at: { x: (near[0] + .5) * CELL, y: (near[1] + .5) * CELL } }; // at은 마우스에서 가장 가까운 획
  };
};
// 두 그림에서 떼어 낸 같은 크기의 조각이 같은 곳인지. 밝기만 적은 두 목록을 받아 밝고 어두운 무늬를 견준다. 무늬가 거의 없는 곳이면 밝기만 견준다.
globalThis.dualLensAlike ??= (a, b) => {
  const mean = l => l.reduce((s, v) => s + v, 0) / l.length, ma = mean(a), mb = mean(b), spread = (l, m) => Math.sqrt(mean(l.map(v => (v - m) ** 2))), sa = spread(a, ma), sb = spread(b, mb);
  return sa < 4 || sb < 4 ? Math.abs(ma - mb) < 14 && Math.abs(sa - sb) < 4 : mean(a.map((v, i) => (v - ma) * (b[i] - mb))) / (sa * sb) > .7;
};
