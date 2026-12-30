(() => {
'use strict';
// 테마마다 뒤에서 움직이는 그림. 한 순간의 그림은 시간 t(초)만으로 정해져서, 멈춰도 다시 켜도 이어진다.
// 앞의 유리판 밑에는 같은 그림을 작게 줄였다 키워 흐리게 깐다(haze). 뒤를 흐리는 효과(backdrop-filter)를 쓰지 않아 느린 PC에서도 가볍다.
const TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, k) => a + (b - a) * k, ease = k => k * k * (3 - 2 * k), wave = (t, period, shift = 0) => Math.sin(t / period * TAU + shift);
const col = (l, c, h, a = 1) => `oklch(${l} ${c} ${h} / ${a})`;
const rand = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const stops = (q, list) => { list.forEach((s, i) => Array.isArray(s) ? q.addColorStop(s[0], s[1]) : q.addColorStop(list.length < 2 ? 0 : i / (list.length - 1), s)); return q; };
const line = (g, x0, y0, x1, y1, ...list) => stops(g.createLinearGradient(x0, y0, x1, y1), list);
const round = (g, x, y, r, ...list) => stops(g.createRadialGradient(x, y, 0, x, y, r), list);
const disc = (g, x, y, r) => { g.beginPath(); g.arc(x, y, Math.max(0, r), 0, TAU); };
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
// 미리 그려 두는 그림 한 장. 크기는 화면의 px이고, 실제로는 s배로 그린다
const sheet = (w, h, s, draw) => { const c = canvas(w * s, h * s), g = c.getContext('2d'); g.scale(s, s); draw(g, w, h); return { c, w, h, put: (g, x = 0, y = 0, k = 1) => g.drawImage(c, x, y, w * k, h * k) }; };
// 흐리게. filter를 모르는 브라우저에서는 줄였다 키운다
const FILTER = 'filter' in CanvasRenderingContext2D.prototype;
const blur = (src, r) => { const c = canvas(src.c.width, src.c.height), g = c.getContext('2d'), k = src.c.width / src.w; if (FILTER) { g.filter = `blur(${r * k}px)`; g.drawImage(src.c, 0, 0); } else { const q = Math.max(1, r * k / 1.6), a = canvas(c.width / q, c.height / q), d = a.getContext('2d'); d.imageSmoothingQuality = 'high'; d.drawImage(src.c, 0, 0, a.width, a.height); g.imageSmoothingQuality = 'high'; g.drawImage(a, 0, 0, c.width, c.height); } return { ...src, c, put: (g, x = 0, y = 0, k = 1) => g.drawImage(c, x, y, src.w * k, src.h * k) }; };
// 좌우로 이어지는 뭉게뭉게한 무늬(안개, 은하수). 0에서 1까지의 값
const cloudy = (w, h, seed, { cells = 4, tall = 4, octaves = 4, fall = .5 } = {}) => {
  const out = new Float32Array(w * h); let amp = 1, sum = 0;
  for (let o = 0; o < octaves; o++) { const nx = cells << o, ny = Math.max(2, tall << o), r = rand(seed + o * 97), v = Float32Array.from({ length: nx * (ny + 1) }, r); for (let y = 0; y < h; y++) { const fy = y / h * ny, iy = Math.floor(fy), ky = ease(fy - iy); for (let x = 0; x < w; x++) { const fx = x / w * nx, ix = Math.floor(fx), kx = ease(fx - ix), a = v[iy * nx + ix], b = v[iy * nx + (ix + 1) % nx], c = v[(iy + 1) * nx + ix], d = v[(iy + 1) * nx + (ix + 1) % nx]; out[y * w + x] += amp * mix(mix(a, b, kx), mix(c, d, kx), ky); } } sum += amp; amp *= fall; }
  for (let i = 0; i < out.length; i++) out[i] /= sum; return out;
};
const tint = (w, h, rgb, alpha) => { const c = canvas(w, h), g = c.getContext('2d'), d = g.createImageData(w, h); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { d.data[i * 4] = rgb[0]; d.data[i * 4 + 1] = rgb[1]; d.data[i * 4 + 2] = rgb[2]; d.data[i * 4 + 3] = 255 * clamp(alpha(x, y, i)); } g.putImageData(d, 0, 0); return c; };
// 어두운 바탕의 층이 지지 않게 아주 옅은 결을 얹는다
const grain = (() => { let c; return () => c ??= tint(180, 180, [255, 255, 255], (r => () => r() * .035)(rand(7))); })();
const scenes = {};
// 렌즈: 겹친 렌즈 두 개. 렌즈 밖은 흐리고 안은 크고 또렷하다. 밝게는 구름이 흐르는 하늘, 어둡게는 해파리가 떠다니는 깊은 바다
// 뭉게구름. 뭉글뭉글한 무늬를 구름 모양으로 오려 내고, 해가 있는 오른쪽 위로 구름이 두꺼울수록 어둡게 칠한다
const cloud = (w, h, s, seed, [hi, lo] = [[255, 255, 255], [140, 184, 222]]) => {
  const W = Math.ceil(w * s), H = Math.ceil(h * s), n = W * H, puff = new Float32Array(n), d = new Float32Array(n), r = rand(seed); let amp = 1, sum = 0;
  for (let o = 0; o < 5; o++) { const f = cloudy(W, H, seed + o * 31, { cells: 5 << o, tall: Math.max(2, Math.round((5 << o) * h / w)), octaves: 1 }); for (let i = 0; i < n; i++) puff[i] += amp * Math.abs(f[i] * 2 - 1); sum += amp; amp *= .56; }
  const humps = [[.5, .2, .56], [.3 + r() * .06, .13, .36], [.7 - r() * .06, .15, .42], [.42, .1, .2], [.18, .08, .16], [.84, .08, .18]], base = .8;
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { const u = x / W, v = y / H; let e = -9; for (const [cx, rx, up] of humps) { const dx = (u - cx) / rx, dy = (v - base + .08) / (v < base - .08 ? up : .11); e = Math.max(e, 1 - dx * dx - dy * dy); } d[i] = ease(clamp((e * .75 + (.42 - puff[i] / sum) * 2.1 - .12) / .34)) * ease(clamp((1 - Math.abs(u * 2 - 1)) * 8)); }
  const at = (x, y) => x < 0 || y < 0 || x >= W || y >= H ? 0 : d[(y | 0) * W + (x | 0)], c = canvas(W, H), g = c.getContext('2d'), q = g.createImageData(W, H);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { if (!d[i]) continue; let thick = 0; for (const [k, m] of [[3, .22], [7, .26], [13, .3], [21, .34], [32, .4], [46, .4]]) thick += m * at(x + k * s * .42, y - k * s * .9); const shade = clamp((1 - Math.exp(-thick * .62)) * (.62 + 1.5 * puff[i] / sum) - .06); for (let m = 0; m < 3; m++) q.data[i * 4 + m] = mix(hi[m], lo[m], shade); q.data[i * 4 + 3] = 255 * d[i]; }
  g.putImageData(q, 0, 0); return { c, w, h, put: (g, x = 0, y = 0, k = 1) => g.drawImage(c, x, y, w * k, h * k) };
};
const jelly = (g, x, y, R, t, h, a) => {
  const p = (Math.sin(t * 1.15) + 1) / 2, w = R * (1 - .13 * p), top = R * (.8 + .2 * p), lean = Math.sin(t * .31) * .16; g.save(); g.translate(x, y); g.rotate(lean); g.globalAlpha = a;
  g.fillStyle = round(g, 0, -top * .3, R * 2.4, col(.75, .1, h, .3), [.45, col(.6, .1, h, .1)], col(.5, .1, h, 0)); disc(g, 0, -top * .3, R * 2.4); g.fill();
  g.lineCap = 'round'; const drop = (x0, L, amp, k, wide, tone) => { g.beginPath(); g.moveTo(x0, 0); for (let i = 1; i <= 14; i++) { const u = i / 14; g.lineTo(x0 * (1 - u * .35) + Math.sin(u * k - t * 1.15 + x0) * amp * u, L * u * (1 - .06 * p)); } g.lineWidth = wide; g.strokeStyle = tone; g.stroke(); };
  for (let i = 0; i < 9; i++) drop((i / 8 * 2 - 1) * w * .92, R * (2.3 + .7 * Math.sin(i * 2.1)), R * .2, 5 + i % 3, Math.max(.6, R * .022), line(g, 0, 0, 0, R * 2.7, col(.93, .05, h, .62), col(.85, .08, h, 0)));
  for (let i = 0; i < 4; i++) drop((i - 1.5) * w * .24, R * 1.75, R * .22, 7.5 + i, R * .12, line(g, 0, 0, 0, R * 1.75, col(.9, .06, h, .3), col(.8, .08, h, 0)));
  g.beginPath(); g.moveTo(-w, 0); g.bezierCurveTo(-w * 1.06, -top * .72, -w * .6, -top, 0, -top); g.bezierCurveTo(w * .6, -top, w * 1.06, -top * .72, w, 0); for (let i = 8; i > 0; i--) { const a0 = (i / 8 * 2 - 1) * w, a1 = ((i - 1) / 8 * 2 - 1) * w; g.quadraticCurveTo((a0 + a1) / 2, -R * .13, a1, 0); }
  g.fillStyle = round(g, 0, -top * .1, R * 1.12, col(.6, .1, h, .2), [.62, col(.78, .09, h, .4)], col(.96, .04, h, .86)); g.fill(); g.lineWidth = Math.max(.7, R * .028); g.strokeStyle = col(.97, .03, h, .75); g.stroke();
  for (let i = -1; i < 2; i += 2) for (const [q, a2] of [[1, .3], [.6, .22]]) { g.beginPath(); g.ellipse(i * w * .27, -top * .44, w * .2 * q, top * .2 * q, i * .25, 0, TAU); g.fillStyle = col(.95, .06, h, a2); g.fill(); }
  g.beginPath(); g.ellipse(-w * .42, -top * .68, w * .2, top * .09, -.6, 0, TAU); g.fillStyle = col(1, 0, 0, .5); g.fill(); g.restore();
};
scenes.lens = ({ W, H, s, night, band }) => {
  const wide = W > 700, R = wide ? clamp(W * .235, 150, 320) : W * .52, far = [], r = rand(5);
  const base = sheet(W, H, 1, g => { g.fillStyle = night ? line(g, 0, 0, 0, H, col(.4, .085, 226), [.2, col(.29, .07, 232)], [.6, col(.19, .05, 240)], col(.125, .035, 246)) : line(g, 0, 0, 0, H, col(.71, .1, 240), [.35, col(.79, .075, 233)], col(.9, .04, 222)); g.fillRect(0, 0, W, H); });
  // 하늘
  const puffs = night ? [] : [0, 1, 2].map(i => cloud(360, 170, s * 1.35, 20 + i * 7)), soft = puffs.map(p => blur(p, 6)), sky = night ? [] : (wide ? [[.02, .02, 1.05, 0], [.3, .085, .8, 1], [.62, -.03, .95, 2], [.86, .1, .75, 0], [.13, .42, .9, 2], [.5, .52, 1.15, 0], [.88, .6, 1, 1], [.28, .85, 1.1, 1], [.7, .93, .95, 2]] : [[0, .01, .62, 0], [.62, .05, .55, 1], [.2, .3, .7, 2], [.8, .45, .7, 0], [.1, .7, .75, 1], [.65, .86, .7, 2]]).map(([x, y, k, i]) => ({ x: x * (W + 420), y: y * H - 60 * k, k, i, v: 3.2 + 3.4 * k }));
  // 바다
  const rays = night && blur(sheet(W, H, .5, g => { for (let i = 0; i < 7; i++) { const x = W * (.02 + i * .16), w = W * (.03 + .04 * r()), d = W * .2; g.beginPath(); g.moveTo(x, -20); g.lineTo(x + w, -20); g.lineTo(x + w * 2.6 - d, H * .95); g.lineTo(x - w * 1.2 - d, H * .95); g.fillStyle = line(g, 0, 0, 0, H * .95, col(.85, .08, 215, .3), [.4, col(.75, .09, 220, .1)], col(.7, .1, 225, 0)); g.fill(); } }), 10);
  const jellies = night ? (wide ? [[.36, .1, 34, 205, 0], [.555, .2, 26, 285, 2.1], [.13, .34, 30, 285, 4], [.72, .5, 44, 210, 1.2], [.95, .22, 24, 205, 3.1], [.27, .8, 36, 210, 5]] : [[.3, .1, 26, 205, 0], [.72, .2, 21, 285, 2], [.2, .6, 30, 285, 4], [.8, .75, 28, 205, 1]]) : [];
  const motes = Array.from({ length: night ? 70 : 0 }, () => ({ x: r() * W, y: r() * H, q: .6 + r() * 1.5, v: 3 + r() * 9, p: r() * TAU }));
  const world = (g, t, sharp) => {
    base.put(g);
    if (!night) { const span = W + 420; for (const c of sky) (sharp ? puffs : soft)[c.i].put(g, (c.x + t * c.v) % span - 390, c.y, c.k); return; }
    g.globalAlpha = .75 + .25 * wave(t, 17); rays.put(g, wave(t, 41) * 26 - 10, 0); g.globalAlpha = .5 + .3 * wave(t, 23, 2); rays.put(g, wave(t, 53, 1) * 40 + 60, 0); g.globalAlpha = 1;
    for (const [x, y, q, h, p] of jellies) jelly(g, x * W + wave(t, 47, p) * 26, y * H + wave(t, 31, p * 2) * 20, q, t + p * 3, h, sharp ? 1 : .55);
    for (const m of motes) { disc(g, (m.x + Math.sin(t * .3 + m.p) * 8 + W) % W, ((m.y - t * m.v) % H + H) % H, m.q * (sharp ? 1 : 1.5)); g.fillStyle = col(.93, .05, 210, (sharp ? .7 : .28) * (.55 + .45 * Math.sin(t * .9 + m.p))); g.fill(); }
  };
  const shadow = blur(sheet(R * 2.6, R * 2.6, .4, g => { disc(g, R * 1.3, R * 1.36, R); g.fillStyle = night ? col(.04, .02, 240, .8) : col(.42, .09, 240, .42); g.fill(); }), 16);
  const lens = (g, x, y, zoom, inside) => {
    shadow.put(g, x - R * 1.3, y - R * 1.3); g.save(); disc(g, x, y, R); g.clip();
    const at = k => { g.save(); g.translate(x, y); g.scale(k, k); g.translate(-x, -y); inside(); g.restore(); }; at(.82); disc(g, x, y, R * .955); g.save(); g.clip(); at(zoom); g.restore();
    g.fillStyle = round(g, x, y, R, col(1, 0, 0, 0), [.72, col(1, 0, 0, 0)], [.95, night ? col(.7, .1, 215, .2) : col(.5, .1, 240, .22)], night ? col(.85, .08, 210, .34) : col(.45, .1, 240, .34)); g.fillRect(x - R, y - R, R * 2, R * 2);
    g.beginPath(); g.arc(x, y, R * .945, 0, TAU); g.arc(x + R * .2, y + R * .26, R * 1.02, 0, TAU, true); g.fillStyle = line(g, x - R, y - R, x + R * .3, y + R * .4, col(1, 0, 0, night ? .2 : .55), [.5, col(1, 0, 0, night ? .05 : .16)], col(1, 0, 0, 0)); g.fill('evenodd'); g.restore();
    disc(g, x, y, R * .955); g.lineWidth = 1; g.strokeStyle = line(g, x - R, y - R, x + R, y + R, col(1, 0, 0, night ? .4 : .75), [.45, col(1, 0, 0, .06)], col(1, 0, 0, night ? .3 : .6)); g.stroke();
    disc(g, x, y, R - 1); g.lineWidth = 2.4; g.strokeStyle = line(g, x - R, y - R, x + R, y + R, col(1, 0, 0, night ? .8 : 1), [.35, col(.95, .03, 220, night ? .28 : .55)], [.65, col(.95, .03, 220, night ? .22 : .5)], col(1, 0, 0, night ? .62 : .95)); g.stroke();
  };
  return { draw(g, t) {
    world(g, t, false); const ax = W * (wide ? .335 : .34) + wave(t, 58) * R * .14, ay = band * .9 + (wide ? R * .24 : R * .5) + wave(t, 43, 1) * R * .07, bx = ax + R * (1.14 + .13 * wave(t, 71, 2)), by = ay + R * (.12 + .1 * wave(t, 49));
    const near = g2 => lens(g2, ax, ay, 1.32, () => world(g2, t, true)); near(g); lens(g, bx, by, 1.32, () => { world(g, t, true); near(g); });
  } };
};
// 온실: 유리 온실 안의 큰 잎들. 밝게는 아침 햇살과 떠다니는 먼지, 어둡게는 달빛과 반딧불. 잎은 줄기 끝을 축으로 천천히 흔들린다
// 잎은 모두 밑동이 (0,0)이고 위(-y)로 자란다. 왼쪽 반이 빛을 받는다
const LEAF = {
  // 몬스테라: 심장 모양에 깊이 갈라진 잎
  monstera(g, L, p, r) {
    const w = L * .5, n = 7, half = d => { g.beginPath(); g.moveTo(0, -L * .02); g.bezierCurveTo(d * w * .3, L * .1, d * w * .78, L * .08, d * w * .95, -L * .1); let px = w * .95, py = -L * .1; for (let i = 1; i <= n; i++) { const u = i / n, a = mix(-.05, 1.5, u), ex = i === n ? 0 : Math.cos(a) * w * (1.04 - .1 * u), ey = i === n ? -L * 1.02 : -L * .16 - Math.sin(a) * L * .8, cut = i === n ? 0 : mix(.62, .36, Math.abs(u - .5) * 2) + r() * .06; if (cut) { const mx = (px + ex) / 2, my = (py + ey) / 2, cx = mx * (1 - cut), cy = mix(my, -L * (.1 + .72 * u), cut) + L * .035; g.quadraticCurveTo(d * px * 1.02, py - L * .045, d * mix(px, cx, .35), mix(py, cy, .4) - L * .012); g.quadraticCurveTo(d * cx * .92, cy, d * mix(ex, cx, .42), mix(ey, cy, .5) + L * .012); g.quadraticCurveTo(d * ex * 1.03, ey + L * .05, d * ex, ey); } else g.bezierCurveTo(d * px * .82, py - L * .07, d * w * .1, -L * .97, 0, -L * 1.02); px = ex; py = ey; } g.closePath(); };
    for (const d of [-1, 1]) { half(d); g.fillStyle = d < 0 ? line(g, 0, 0, -w, -L * .55, p.lo, [.4, p.mid], p.hi) : line(g, 0, 0, w, -L * .5, p.deep, [.55, p.lo], p.mid); g.fill(); g.save(); g.clip(); for (let i = 0; i < n; i++) { const u = (i + .55) / n, y = -L * (.05 + .78 * u), a = mix(-.12, 1.2, u); g.beginPath(); g.moveTo(0, y); g.quadraticCurveTo(d * w * .5 * Math.cos(a * .6), y - w * .28 * Math.sin(a) - L * .02, d * w * Math.cos(a), y - w * Math.sin(a) * .95 - L * .02); g.lineWidth = L * .0075; g.strokeStyle = p.vein; g.stroke(); g.lineWidth = L * .05; g.globalAlpha = .16; g.strokeStyle = d < 0 ? p.shine : p.mid; g.stroke(); g.globalAlpha = 1; if (i > 0 && i < 5) { g.beginPath(); g.ellipse(d * w * .2, y - L * .06 - w * .08 * Math.sin(a), w * .055, w * .022, d * -(a + .2), 0, TAU); g.globalCompositeOperation = 'destination-out'; g.fill(); g.globalCompositeOperation = 'source-over'; } } g.restore(); half(d); g.lineWidth = L * .004; g.strokeStyle = d < 0 ? p.edge : p.vein; g.globalAlpha = d < 0 ? .9 : .4; g.stroke(); g.globalAlpha = 1; }
    g.beginPath(); g.moveTo(-L * .011, L * .22); g.lineTo(-L * .001, -L * .99); g.lineTo(L * .001, -L * .99); g.lineTo(L * .011, L * .22); g.closePath(); g.fillStyle = p.rib; g.fill();
  },
  // 바나나잎: 길고 넓은 잎에 결이 나란하고 가장자리가 조금 찢어져 있다
  banana(g, L, p, r) {
    const w = L * .17, side = d => { g.beginPath(); g.moveTo(0, 0); const n = 40; for (let i = 0; i <= n; i++) { const u = i / n, q = w * Math.max(0, Math.sin(Math.PI * Math.min(1, u * .98 + .02))) ** .56 * (1 - .3 * u ** 2) * (1 + .03 * Math.sin(i * 1.9 + d)), tear = i === 9 || i === 17 || i === 24; g.lineTo(d * q, -L * u); if (tear) { g.lineTo(d * q * (.35 + .2 * r()), -L * (u - .015)); g.lineTo(d * q * .99, -L * (u + .012)); } } g.lineTo(0, -L); g.closePath(); };
    for (const d of [-1, 1]) { side(d); g.fillStyle = d < 0 ? line(g, 0, 0, -w * 1.1, 0, p.mid, [.5, p.hi], p.mid) : line(g, 0, 0, w * 1.1, 0, p.deep, [.6, p.lo], p.mid); g.fill(); g.save(); g.clip(); for (let i = 0; i < 74; i++) { const y = -L * i / 72; g.beginPath(); g.moveTo(0, y); g.quadraticCurveTo(d * w * .5, y - L * .012, d * w * 1.1, y - L * .045); g.lineWidth = L * .0024; g.strokeStyle = i % 3 ? p.vein : p.shine; g.globalAlpha = i % 3 ? .34 : .3; g.stroke(); } g.restore(); g.globalAlpha = 1; }
    g.beginPath(); g.moveTo(-L * .012, L * .12); g.lineTo(-L * .001, -L * .985); g.lineTo(L * .001, -L * .985); g.lineTo(L * .012, L * .12); g.closePath(); g.fillStyle = p.rib; g.fill(); g.lineWidth = L * .0028; g.strokeStyle = p.edge; g.beginPath(); g.moveTo(-L * .004, 0); g.lineTo(0, -L * .93); g.stroke();
  },
  // 야자: 휜 줄기 양쪽으로 가는 잎이 줄지어 난다
  palm(g, L, p, r) {
    const at = u => [Math.sin(u * 1.15) * L * .24, -L * (u - .1 * u * u)], n = 27; for (const d of [1, -1]) for (let i = 1; i <= n; i++) { const u = .1 + .9 * i / n, [x, y] = at(u), [x2, y2] = at(u - .02), a = Math.atan2(y - y2, x - x2), b = a + d * mix(1.2, .3, u ** .8), l = L * .46 * Math.sin(Math.PI * Math.min(1, u * .74 + .2)) ** .8 * (.86 + r() * .26), drop = l * .16, ex = x + Math.cos(b) * l, ey = y + Math.sin(b) * l + drop, nx = -Math.sin(b), ny = Math.cos(b), q = L * .017 * (1.15 - .4 * u); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(mix(x, ex, .42) + nx * q, mix(y, ey, .42) + ny * q - drop * .4, ex, ey); g.quadraticCurveTo(mix(x, ex, .42) - nx * q, mix(y, ey, .42) - ny * q - drop * .4, x, y); g.fillStyle = line(g, x, y, ex, ey, d < 0 ? p.lo : p.deep, d < 0 ? p.hi : p.mid); g.fill(); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(mix(x, ex, .42), mix(y, ey, .42) - drop * .4, ex, ey); g.lineWidth = L * .0026; g.strokeStyle = d < 0 ? p.edge : p.vein; g.globalAlpha = .55; g.stroke(); g.globalAlpha = 1; }
    g.beginPath(); for (let i = 0; i <= 20; i++) g.lineTo(...at(i / 20)); g.lineWidth = L * .011; g.lineCap = 'round'; g.strokeStyle = p.rib; g.stroke();
  },
  // 고사리: 톱니가 있는 가는 잎이 줄지어 나고 끝으로 갈수록 짧아진다
  fern(g, L, p, r) {
    const at = u => [Math.sin(u * 1.7) * L * .17, -L * (u - .1 * u * u)], n = 24;
    for (const d of [1, -1]) for (let i = 1; i <= n; i++) {
      const u = .05 + .95 * (i / n) ** .92, [x, y] = at(u), [x2, y2] = at(u - .02), a = Math.atan2(y - y2, x - x2) + d * mix(1.32, .8, u), l = L * .3 * Math.sin(Math.PI * clamp(.18 + u * .8)) ** .9 * (1 - .25 * u) * (.94 + r() * .12) + L * .012, m = 11, cx = Math.cos(a), cy = Math.sin(a), pt = (v, o) => [x + cx * l * v - cy * o, y + cy * l * v + cx * o + l * .16 * v * v];
      g.beginPath(); g.moveTo(...pt(0, 0)); for (const e of [-1, 1]) { const step = e < 0 ? Array.from({ length: m }, (_, j) => j) : Array.from({ length: m }, (_, j) => m - 1 - j); for (const j of step) { const v = (j + .5) / m, w = l * .125 * (1 - v ** 1.6 * .86); if (e < 0) { g.lineTo(...pt(v - .3 / m, e * w * .34)); g.quadraticCurveTo(...pt(v + .05 / m, e * w * 1.02), ...pt(v + .52 / m, e * w)); } else { g.lineTo(...pt(v + .52 / m, e * w)); g.quadraticCurveTo(...pt(v + .05 / m, e * w * 1.02), ...pt(v - .3 / m, e * w * .34)); } } if (e < 0) g.lineTo(...pt(1.02, 0)); } g.closePath();
      const [ex, ey] = pt(1, 0); g.fillStyle = line(g, x, y, ex, ey, d < 0 ? p.lo : p.deep, [.5, d < 0 ? p.mid : p.lo], d < 0 ? p.hi : p.mid); g.fill(); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(...pt(.5, 0), ex, ey); g.lineWidth = L * .003; g.strokeStyle = d < 0 ? p.edge : p.vein; g.globalAlpha = .5; g.stroke(); g.globalAlpha = 1;
    }
    g.beginPath(); for (let i = 0; i <= 20; i++) g.lineTo(...at(i / 20)); g.lineWidth = L * .009; g.lineCap = 'round'; g.strokeStyle = p.rib; g.stroke();
  },
};
const leafy = (kind, L, s, p, seed) => { const m = L * 1.25, o = sheet(m * 1.2, m * 1.15, s, g => { g.translate(m * .6, m * 1.02); LEAF[kind](g, L, p, rand(seed)); }); o.ox = m * .6; o.oy = m * 1.02; return o; };
scenes.garden = ({ W, H, s, night, band }) => {
  const wide = W > 700, r = rand(41), U = wide ? 1 : .62, tone = (l, c, h) => col(l, c, h);
  const near = night ? { hi: tone(.5, .085, 160), mid: tone(.36, .07, 162), lo: tone(.25, .055, 165), deep: tone(.17, .04, 168), vein: tone(.56, .08, 160), shine: tone(.75, .08, 165), rib: tone(.62, .09, 155), edge: tone(.82, .075, 165) } : { hi: tone(.77, .15, 138), mid: tone(.63, .14, 145), lo: tone(.5, .115, 150), deep: tone(.4, .095, 153), vein: tone(.79, .12, 138), shine: tone(.92, .1, 130), rib: tone(.84, .11, 132), edge: tone(.94, .09, 128) };
  const mid = night ? { hi: tone(.36, .06, 165), mid: tone(.28, .05, 166), lo: tone(.21, .04, 168), deep: tone(.16, .034, 170), vein: tone(.4, .06, 165), shine: tone(.5, .06, 165), rib: tone(.42, .06, 160), edge: tone(.52, .06, 165) } : { hi: tone(.82, .11, 142), mid: tone(.74, .11, 147), lo: tone(.64, .1, 152), deep: tone(.55, .09, 155), vein: tone(.86, .09, 140), shine: tone(.93, .07, 135), rib: tone(.86, .085, 138), edge: tone(.93, .07, 135) };
  const base = sheet(W, H, 1, g => { g.fillStyle = night ? line(g, W, 0, W * .2, H, col(.31, .06, 175), [.35, col(.21, .045, 170)], col(.125, .03, 168)) : line(g, W, 0, W * .15, H, col(.965, .045, 118), [.35, col(.89, .065, 135)], col(.76, .085, 150)); g.fillRect(0, 0, W, H); });
  // 젖빛 유리 너머로 비치는 바깥의 나무
  const out = blur(sheet(W + 160, H, .5, g => { for (let i = 0; i < 26; i++) { const k = ['palm', 'banana', 'monstera'][i % 3], L = (150 + r() * 190) * U; g.save(); g.translate(r() * (W + 160), H * (.12 + r()) + 60); g.rotate((r() - .5) * 1.5); g.globalAlpha = .5; LEAF[k](g, L, mid, rand(i)); g.restore(); } }), 13);
  // 온실의 창살
  const bars = sheet(W, H, s, g => { const n = wide ? 6 : 3, y0 = band * .5, tint2 = night ? [col(.44, .045, 172, .85), col(.1, .02, 170, .5)] : [col(.995, .01, 130, .95), col(.6, .07, 150, .35)]; for (let i = 0; i <= n; i++) { const x = W * (i + .08) / n; g.fillStyle = tint2[1]; g.fillRect(x + 2.2, 0, 1.6, H); g.fillStyle = tint2[0]; g.fillRect(x - 2.2, 0, 4.4, H); } for (const y of [y0, H * .38, H * .72]) { g.fillStyle = tint2[1]; g.fillRect(0, y + 1.6, W, 1.4); g.fillStyle = tint2[0]; g.fillRect(0, y - 1.6, W, 3.2); } });
  const beams = blur(sheet(W, H, .4, g => { for (let i = 0; i < 6; i++) { const x = W * (.25 + i * .19), w = W * (.035 + .045 * r()); g.beginPath(); g.moveTo(x, -10); g.lineTo(x + w, -10); g.lineTo(x + w * 1.8 - H * .62, H + 10); g.lineTo(x - w * .4 - H * .62, H + 10); g.fillStyle = line(g, 0, 0, 0, H, night ? col(.85, .05, 185, .2) : col(1, .02, 110, .62), night ? col(.8, .05, 185, 0) : col(1, .02, 110, 0)); g.fill(); } }), 9);
  const P = (kind, x, y, L, a, pal, sway, seed) => ({ o: leafy(kind, L * U, s, pal, seed), x: x * W, y, a, sway, p: r() * TAU, v: 7 + r() * 5 });
  const list = wide ? [
    P('palm', .2, -34, 330, 2.62, mid, .035, 1), P('banana', .44, -60, 330, 3.5, mid, .03, 2), P('palm', .7, -40, 350, 3.55, mid, .035, 3), P('fern', .9, H + 60, 420, -.2, mid, .03, 4), P('banana', .27, H + 80, 640, .1, mid, .022, 5), P('palm', .5, H + 40, 460, .5, mid, .03, 6),
    P('monstera', .355, -46, 190, 2.86, near, .04, 7), P('palm', .4, -52, 250, 3.86, near, .04, 8), P('fern', .565, -40, 215, 2.75, near, .045, 9), P('monstera', .66, -70, 210, 3.42, near, .035, 10), P('banana', -.015, 210, 420, 2.36, near, .025, 11), P('monstera', -.02, H * .62, 250, 1.25, near, .03, 12), P('palm', -.02, H + 20, 440, .62, near, .03, 13), P('monstera', 1.02, H * .35, 270, -1.15, near, .03, 14), P('banana', 1.02, H + 40, 560, -.62, near, .022, 15), P('monstera', .27, H + 70, 260, -.16, near, .03, 16), P('fern', .62, H + 54, 260, .3, near, .035, 17), P('fern', .43, H + 60, 230, -.35, near, .035, 18),
  ] : [
    P('palm', .1, -30, 330, 2.7, mid, .035, 1), P('banana', .8, -50, 420, 3.6, mid, .03, 2), P('banana', .5, H + 60, 640, -.15, mid, .025, 5), P('monstera', .28, -46, 230, 2.8, near, .04, 7), P('palm', .7, -40, 300, 3.75, near, .04, 8), P('fern', .5, -36, 230, 3.2, near, .04, 9), P('monstera', -.05, H * .6, 300, 1.2, near, .03, 12), P('monstera', 1.05, H * .4, 300, -1.1, near, .03, 14), P('banana', 1.02, H + 30, 620, -.5, near, .022, 15), P('palm', -.02, H + 20, 480, .55, near, .03, 13),
  ];
  const motes = Array.from({ length: Math.round(W * H / (night ? 21000 : 13000)) }, () => ({ x: r() * W, y: r() * H, q: night ? 1.3 + r() * 1.3 : .7 + r() * 1.7, p: r() * TAU, v: .2 + r() * .5, a: 14 + r() * 34 })), glowing = sheet(40, 40, s, g => { g.fillStyle = round(g, 20, 20, 20, col(.97, .09, 160, .9), [.16, col(.9, .13, 158, .55)], [.45, col(.82, .13, 160, .14)], col(.8, .12, 160, 0)); g.fillRect(0, 0, 40, 40); });
  return { draw(g, t) {
    base.put(g); if (night) { g.fillStyle = round(g, W * .47, band * .55, 330 * U, col(.93, .035, 185, .4), [.18, col(.85, .05, 182, .24)], col(.7, .06, 180, 0)); g.fillRect(0, 0, W, H); disc(g, W * .47, band * .55, 24 * U); g.fillStyle = col(.965, .02, 175); g.fill(); }
    g.globalAlpha = night ? .75 : .62; out.put(g, -80 + wave(t, 26) * 9, wave(t, 19, 1) * 4); g.globalAlpha = 1; bars.put(g);
    for (const f of list) { g.save(); g.translate(f.x, f.y); g.rotate(f.a + f.sway * (Math.sin(t / f.v * TAU + f.p) + .4 * Math.sin(t / f.v * 2.3 * TAU + f.p * 2))); g.drawImage(f.o.c, -f.o.ox, -f.o.oy, f.o.w, f.o.h); g.restore(); }
    g.globalCompositeOperation = night ? 'lighter' : 'source-over'; g.globalAlpha = (night ? .7 : .55) + .25 * wave(t, 15); beams.put(g, wave(t, 38) * 26, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    for (const m of motes) { const x = m.x + Math.sin(t * m.v + m.p) * m.a, y = m.y + Math.cos(t * m.v * .8 + m.p * 2) * m.a * .7; if (night) { const on = Math.max(0, Math.sin(t * m.v * 2.1 + m.p * 3)) ** 1.4; g.globalAlpha = on; glowing.put(g, x - m.q * 6, y - m.q * 6, m.q * .3); disc(g, x, y, m.q * .8); g.fillStyle = col(.985, .05, 150); g.fill(); g.globalAlpha = 1; } else { disc(g, x, y, m.q); g.fillStyle = col(1, .02, 110, .35 + .5 * (.5 + .5 * Math.sin(t * m.v * 2 + m.p * 3))); g.fill(); } }
  } };
};
// 모래언덕: 겹겹이 이어진 모래 능선. 밝게는 해 질 녘, 어둡게는 별이 뜬 사막. 능선에서 모래가 날리고, 낙타 몇 마리가 먼 능선을 걷는다
// 몇 점을 지나는 매끈한 선. x마다 높이를 돌려준다(점 밖으로 튀지 않는다)
const curve = pts => { const n = pts.length, m = pts.map((p, i) => { if (!i || i === n - 1) { const [a, b] = i ? [pts[n - 2], pts[n - 1]] : [pts[0], pts[1]]; return (b[1] - a[1]) / (b[0] - a[0]); } const a = (p[1] - pts[i - 1][1]) / (p[0] - pts[i - 1][0]), b = (pts[i + 1][1] - p[1]) / (pts[i + 1][0] - p[0]); return p[2] ? null : a * b <= 0 ? 0 : 2 * a * b / (a + b); }); return x => { let i = 0; while (i < n - 2 && x > pts[i + 1][0]) i++; const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], d = x1 - x0, k = clamp((x - x0) / d), s = (y1 - y0) / d, a = (m[i] ?? s * 1.5) * d, b = (m[i + 1] ?? s * 1.7) * d; return (2 * k ** 3 - 3 * k * k + 1) * y0 + (k ** 3 - 2 * k * k + k) * a + (3 * k * k - 2 * k ** 3) * y1 + (k ** 3 - k * k) * b; }; };
const trace = (g, f, x0, x1, step = 4) => { for (let x = x0; x <= x1; x += step) g.lineTo(x, f(x)); g.lineTo(x1, f(x1)); };
const camel = (g, x, y, k, t, tone, load) => {
  g.save(); g.translate(x, y); g.scale(k, k); g.translate(-50, -80 + Math.abs(Math.sin(t * 2.6)) * 1.4); g.fillStyle = g.strokeStyle = tone; g.lineCap = g.lineJoin = 'round';
  g.beginPath(); g.moveTo(13, 40); g.bezierCurveTo(14, 32, 24, 31, 29, 29); g.bezierCurveTo(34, 24, 36, 11, 43, 11); g.bezierCurveTo(50, 11, 51, 25, 57, 30); g.bezierCurveTo(63, 34, 70, 39, 75, 33); g.bezierCurveTo(79, 27, 79, 17, 82, 11); g.bezierCurveTo(84, 6, 90, 6, 95, 9); g.bezierCurveTo(99, 11, 100, 14, 97, 16); g.bezierCurveTo(93, 18, 89, 17, 88, 20); g.bezierCurveTo(87, 33, 86, 47, 74, 53); g.bezierCurveTo(60, 58, 36, 56, 22, 54); g.bezierCurveTo(14, 52, 12, 46, 13, 40); g.fill();
  const leg = (x0, p, w) => { const a = Math.sin(t * 2.6 + p) * 7, b = Math.max(0, Math.cos(t * 2.6 + p)) * 5; g.lineWidth = w; g.beginPath(); g.moveTo(x0, 48); g.lineTo(x0 + a * .5 + 1, 64); g.lineTo(x0 + a, 80 - b); g.stroke(); }; leg(21, 0, 5); leg(27, Math.PI, 5); leg(66, Math.PI * .6, 5); leg(72, Math.PI * 1.6, 5);
  g.lineWidth = 2.4; g.beginPath(); g.moveTo(13, 40); g.quadraticCurveTo(8, 46, 9, 54); g.stroke(); if (load === 1) { g.beginPath(); g.ellipse(43, 6, 6, 9, 0, 0, TAU); g.fill(); disc(g, 44, -7, 5); g.fill(); } else if (load) { g.beginPath(); g.roundRect(28, 20, 30, 20, 5); g.fill(); } g.restore();
};
scenes.dune = ({ W, H, s, night, band }) => {
  const wide = W > 700, b = band / 76, r = rand(11), c = (d, n) => col(...(night ? n : d)), X = x => x * W, sx = X(wide ? .315 : .27), sy = 39 * b, sr = (wide ? 19 : 15) * (night ? .8 : 1);
  // 먼 것부터. pts의 셋째 값이 참이면 뾰족한 꼭대기. spine은 꼭대기에서 내려오며 햇빛과 그늘을 가르는 선
  const D = [
    { pts: [[-.05, 66], [.14, 57], [.3, 66], [.44, 60], [.6, 68], [.8, 55], [1.05, 66]], lit: [c([.86, .062, 58], [.3, .038, 40]), c([.8, .085, 55], [.27, .038, 42])], rim: 0 },
    { pts: [[-.05, 74], [.2, 80], [.38, 62], [.545, 27, 1], [.7, 66], [.86, 78], [1.05, 60]], peak: [.545, 27], spine: [[.52, 60], [.6, 120], [.5, 230], [.56, 420]], to: .9, lit: [c([.87, .085, 62], [.44, .055, 52]), c([.78, .115, 56], [.33, .05, 48])], dark: [c([.6, .115, 42], [.2, .034, 36]), c([.7, .12, 48], [.255, .042, 42])], rim: 1 },
    { pts: [[-.05, 100], [.1, 120], [.262, 78, 1], [.42, 190], [.62, 260], [.8, 200], [1.05, 118]], peak: [.262, 78], spine: [[.22, 160], [.33, 260], [.18, 440], [.27, 700]], to: .7, lit: [c([.84, .1, 60], [.4, .055, 50]), c([.73, .125, 53], [.29, .048, 46])], dark: [c([.54, .115, 40], [.17, .03, 34]), c([.68, .125, 47], [.235, .04, 42])], rim: 1 },
    { pts: [[-.05, 420], [.2, 470], [.45, 430], [.74, 250, 1], [.88, 330], [1.05, 380]], peak: [.74, 250], spine: [[.68, 340], [.8, 460], [.62, 600], [.72, 860]], to: 1.06, lit: [c([.81, .11, 58], [.37, .055, 48]), c([.7, .13, 52], [.26, .045, 44])], dark: [c([.5, .11, 39], [.15, .028, 33]), c([.63, .125, 45], [.21, .036, 40])], rim: 1 },
    { pts: [[-.05, H - 190], [.16, H - 150], [.4, H - 42, 1], [.62, H - 14], [.86, H - 34], [1.05, H - 60]], peak: [.4, H - 42], spine: [[.36, H], [.4, H + 20], [.36, H + 40], [.36, H + 60]], to: .75, lit: [c([.79, .115, 57], [.35, .055, 48]), c([.69, .13, 51], [.25, .045, 44])], dark: [c([.53, .115, 40], [.16, .03, 34]), c([.62, .125, 45], [.21, .036, 40])], rim: 1, plain: 1 },
  ].map(d => ({ ...d, f: curve(d.pts.map(([x, y, z]) => [X(x), d.plain ? y : y < 130 ? y * b : 130 * b + (y - 130) * (H - 130 * b) / 670, z])) }));
  const yy = y => y < 130 ? y * b : 130 * b + (y - 130) * (H - 130 * b) / 670;
  const sky = sheet(W, H, 1, g => { g.fillStyle = night ? line(g, 0, 0, 0, 96 * b, col(.135, .03, 320), [.55, col(.205, .04, 15)], col(.31, .065, 42)) : line(g, 0, 0, 0, 92 * b, col(.76, .105, 42), [.5, col(.86, .085, 58)], col(.93, .06, 74)); g.fillRect(0, 0, W, H); if (night) { const n = cloudy(256, 64, 3, { cells: 5, tall: 3, octaves: 5 }), m = tint(256, 64, [255, 226, 214], (x, y, i) => clamp((n[i] - .43) * 2.4) * Math.exp(-(((y / 64 - .42 - (x / 256 - .5) * .5) / .26) ** 2)) * .3); g.imageSmoothingQuality = 'high'; g.drawImage(m, 0, -20 * b, W, 150 * b); } });
  const land = sheet(W, H, s, g => { for (const d of D) {
    g.save(); g.beginPath(); g.moveTo(-10, H + 10); g.lineTo(-10, d.f(-10)); trace(g, d.f, -10, W + 10); g.lineTo(W + 10, H + 10); g.closePath(); g.clip();
    const top = Math.min(...d.pts.map(([x]) => d.f(X(x)))), deep = d.peak ? top + (d.plain ? 80 : 330) : H * .4; g.fillStyle = line(g, 0, top, 0, deep, ...d.lit); g.fillRect(-10, 0, W + 20, H + 10);
    if (d.peak) {
      const px = X(d.peak[0]), py = d.f(px), q = d.spine.map(([x, y]) => [X(x), d.plain ? y : yy(y)]), S = () => g.bezierCurveTo(q[0][0], q[0][1], q[1][0], q[1][1], (q[1][0] + q[2][0]) / 2, (q[1][1] + q[2][1]) / 2), E = () => g.bezierCurveTo(q[2][0], q[2][1], q[2][0], (q[2][1] + q[3][1]) / 2, q[3][0], q[3][1]);
      // 물결 무늬는 햇빛 받는 쪽에만
      for (let i = 1; i < 26; i++) { g.beginPath(); const y0 = i * 11 + i * i * .42; for (let x = -10; x <= px + 60; x += 8) { const y = d.f(Math.min(x, px)) + y0 + Math.sin(x * .021 + i * .8) * 3.2 + Math.sin(x * .057 + i * 1.7) * 1.3; x < 0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.lineWidth = 1 + i * .045; g.strokeStyle = night ? col(.5, .05, 52, .16) : col(.98, .05, 70, .2); g.stroke(); }
      g.beginPath(); g.moveTo(px, py); S(); E(); g.lineTo(W + 20, H + 40); g.lineTo(W + 20, d.f(W + 10)); for (let x = W + 10; x > px; x -= 5) g.lineTo(x, d.f(x)); g.closePath(); g.fillStyle = line(g, px, py, X(d.to), py + 190, d.dark[0], [.5, d.dark[1]], night ? col(.255, .042, 43) : col(.72, .122, 50)); g.fill();
      g.beginPath(); g.moveTo(px, py); S(); E(); g.lineWidth = 1.6; g.strokeStyle = line(g, 0, py, 0, py + 340, night ? col(.62, .06, 60, .9) : col(.97, .06, 78, .95), night ? col(.5, .06, 55, 0) : col(.92, .08, 70, 0)); g.stroke();
    }
    g.restore(); if (d.rim) { g.beginPath(); g.moveTo(-10, d.f(-10)); trace(g, d.f, -10, X(d.peak[0]), 3); g.lineWidth = 1.5; g.strokeStyle = line(g, 0, 0, X(d.peak[0]), 0, night ? col(.7, .05, 62, .1) : col(.98, .05, 80, .25), night ? col(.78, .05, 66, .9) : col(.99, .05, 82, 1)); g.stroke(); }
  } });
  const stars = night ? Array.from({ length: wide ? 150 : 70 }, () => ({ x: r() * W, y: r() ** 1.3 * 66 * b, q: .45 + r() ** 3 * 1.1, p: r() * TAU, v: .5 + r() * 1.7 })) : [];
  const dust = D.filter(d => d.peak && !d.plain).flatMap((d, i) => Array.from({ length: 64 }, () => ({ d, u: r(), life: 4 + r() * 5, p: r() * 10, up: r(), len: 3 + r() ** 2 * 15, i }))), shade = blur(sheet(560, 260, .25, g => { g.fillStyle = night ? col(.05, .02, 30, .9) : col(.42, .1, 40, .8); g.beginPath(); g.ellipse(280, 130, 190, 62, 0, 0, TAU); g.fill(); }), 34);
  const walk = D[0], herd = [0, 1, 2, 3].map(i => ({ i, k: [.2, .185, .205, .16][i] * (wide ? 1 : .8), load: [1, 2, 0, 2][i], p: i * 1.7 }));
  return { draw(g, t) {
    sky.put(g);
    if (night) {
      for (const q of stars) { disc(g, q.x, q.y, q.q); g.fillStyle = col(.97, .02, 70, .35 + .6 * (.5 + .5 * Math.sin(t * q.v + q.p))); g.fill(); }
      const k = (t % 19) / 1.1; if (k < 1) { const n = Math.floor(t / 19), x = W * (.3 + (n * .37) % .4) + k * 170, y = 4 + k * 40 * b; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 62 * Math.sin(k * Math.PI), y - 15 * Math.sin(k * Math.PI)); g.lineWidth = 1.5; g.strokeStyle = line(g, x, y, x - 62, y - 15, col(1, 0, 0, .95 * Math.sin(k * Math.PI)), col(1, 0, 0, 0)); g.stroke(); }
      g.fillStyle = round(g, sx, sy, 130 * b, col(.9, .05, 70, .34), [.35, col(.8, .06, 60, .1)], col(.8, .06, 60, 0)); g.fillRect(0, 0, W, 180 * b);
      g.beginPath(); g.arc(sx, sy, sr, .5, .5 + Math.PI); g.arc(sx + sr * .5, sy - sr * .27, sr * .92, .5 + Math.PI * 1.03, .5 - Math.PI * .03, true); g.closePath(); g.fillStyle = col(.965, .035, 78); g.fill();
    } else {
      const k = 1 + .05 * wave(t, 9); g.fillStyle = round(g, sx, sy, 250 * k * b, col(.99, .05, 84, .95), [.12, col(.97, .07, 78, .7)], [.45, col(.93, .08, 66, .25)], col(.9, .08, 60, 0)); g.fillRect(0, 0, W, 300 * b); disc(g, sx, sy, sr); g.fillStyle = line(g, 0, sy - sr, 0, sy + sr, col(.995, .03, 90), col(.95, .1, 70)); g.fill();
    }
    land.put(g);
    // 낙타 줄
    const span = W * .62, head = ((t * 3.1 + W * .3) % span); for (const q of herd) { const x = W * .1 + head - q.i * (wide ? 25 : 19), a = clamp((x - W * .12) / 40) * clamp((W * .47 - x) / 40); if (a > 0) { g.globalAlpha = a; camel(g, x, walk.f(x) + 1.5, q.k, t + q.p, c([.4, .09, 38], [.13, .025, 30]), q.load); } } g.globalAlpha = 1;
    // 구름 그늘
    g.globalAlpha = night ? .34 : .2; g.globalCompositeOperation = 'multiply'; for (let i = 0; i < 3; i++) { const x = ((t * (7 + i * 2) + i * 520) % (W + 900)) - 560; shade.put(g, x, H * (.2 + i * .26) - 90, 1.2 + i * .35); } g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    // 날리는 모래
    g.lineCap = 'round'; for (const q of dust) { const k = ((t + q.p) / q.life) % 1, x0 = X(q.d.peak[0]), far = 90 + q.i * 46, x = x0 - 170 + q.u * 178 + k * far, y = (x < x0 ? q.d.f(x) : mix(q.d.f(x0), q.d.f(x), .42)) - .5 - q.up ** 1.6 * 24 * k - Math.sin(k * 5 + q.p) * 2.4 * k, a = Math.sin(k * Math.PI) ** 1.5 * (night ? .34 : .72) * (1 - q.up * .6); g.beginPath(); g.moveTo(x, y); g.lineTo(x - q.len, y + q.len * .1); g.lineWidth = .6 + (1 - q.up) * .7; g.strokeStyle = night ? col(.82, .05, 62, a) : col(.985, .05, 80, a); g.stroke(); }
  } };
};
// 일식: 해와 달이 겹치는 순간. 밝게는 새벽하늘의 옅은 두 원, 어둡게는 검은 달과 빛의 고리
scenes.eclipse = ({ W, H, s, night, band }) => {
  const wide = W > 700, R = wide ? clamp(W * .088, 80, 112) : Math.min(W * .22, 104), cx = W * (wide ? .45 : .5), cy = night ? band + R * .3 : band * .92, r = rand(23);
  const sky = sheet(W, H, 1, g => {
    g.fillStyle = night ? line(g, 0, 0, 0, H, col(.13, .04, 292), [.5, col(.17, .055, 296)], col(.12, .035, 290)) : line(g, 0, 0, 0, H, col(.74, .085, 298), [.2, col(.81, .07, 312)], [.55, col(.88, .045, 335)], col(.93, .035, 20)); g.fillRect(0, 0, W, H);
    const n = cloudy(256, 160, 8, { cells: 3, tall: 3, octaves: 5 }); g.imageSmoothingQuality = 'high'; g.drawImage(tint(256, 160, night ? [150, 110, 235] : [255, 255, 255], (x, y, i) => clamp((n[i] - .47) * 3) * (night ? .2 : .26)), 0, 0, W, H);
  });
  const Q = Math.ceil(R * 3.4), ray = seed => { const k = 96, n = cloudy(512, 8, seed, { cells: 9, tall: 2, octaves: 4, fall: .62 }), m = 260, half = m / 2; const c = tint(m, m, [255, 255, 255], (x, y) => { const dx = (x - half) / half, dy = (y - half) / half, d = Math.hypot(dx, dy) * Q / R, a = (Math.atan2(dy, dx) / TAU + 1) % 1; if (d < .9 || d > Q / R) return 0; const v = n[3 * 512 + Math.min(511, a * 512 | 0)], long = .1 + Math.max(0, v - .36) * 2.3; return Math.exp(-Math.max(0, d - 1) / long) * (.12 + v * .8) * clamp((Q / R - d) * 2); }); return c; };
  const rays = night ? [ray(4), ray(31)].map(c => { const o = canvas(c.width, c.height), g = o.getContext('2d'); g.drawImage(c, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = round(g, o.width / 2, o.height / 2, o.width / 2, col(1, 0, 0), [R / Q, col(.97, .035, 305)], [R / Q * 1.35, col(.84, .11, 305)], [R / Q * 2, col(.7, .16, 300)], col(.6, .17, 296)); g.fillRect(0, 0, o.width, o.height); return o; }) : [];
  const stars = night ? Array.from({ length: wide ? 190 : 90 }, () => ({ x: r() * W, y: r() * H, q: .4 + r() ** 3 * 1.2, p: r() * TAU, v: .4 + r() * 1.6 })) : [];
  const wisps = [0, 1].map(i => { const n = cloudy(512, 64, 50 + i * 9, { cells: 3, tall: 5, octaves: 5 }); return tint(512, 64, night ? [120, 88, 190] : [255, 250, 252], (x, y, k) => clamp((n[k] - .5) * 3.4) * Math.sin(Math.PI * y / 64) ** 1.5 * (night ? .32 : .85)); });
  const flow = (g, c, y, h, v, t, a) => { const w = W * 1.7, x = -((t * v) % w); g.globalAlpha = a; g.drawImage(c, x, y, w, h); g.drawImage(c, x + w, y, w, h); g.globalAlpha = 1; };
  return { draw(g, t) {
    sky.put(g); g.imageSmoothingQuality = 'high';
    if (night) {
      for (const q of stars) { disc(g, q.x, q.y, q.q); g.fillStyle = col(.96, .03, 300, .25 + .6 * (.5 + .5 * Math.sin(t * q.v + q.p))); g.fill(); }
      const k = Math.sin(t / 64 * TAU) ** 3, off = k * .115 * R, open = Math.abs(k), breathe = 1 + .035 * wave(t, 7), mx = cx + off * .92, my = cy + off * .4;
      g.fillStyle = round(g, cx, cy, R * 4.4, col(.7, .16, 300, .5), [.227, col(.62, .17, 300, .42)], [.3, col(.5, .17, 298, .24)], [.55, col(.42, .15, 296, .1)], col(.4, .14, 295, 0)); g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter'; [[rays[0], 260, .62], [rays[1], -330, .5]].forEach(([c, period, a], i) => { g.save(); g.translate(cx, cy); g.rotate(t / period * TAU + i); g.scale(breathe + i * .06, breathe + i * .06); g.globalAlpha = a * (.86 + .14 * wave(t, 5.3, i * 2)); g.drawImage(c, -Q, -Q, Q * 2, Q * 2); g.restore(); }); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      g.fillStyle = round(g, cx, cy, R * 1.32, col(1, 0, 0, 0), [.74, col(1, 0, 0, 0)], [.755, col(.99, .02, 300, .95)], [.8, col(.93, .07, 305, .5)], col(.8, .13, 302, 0)); g.fillRect(cx - R * 1.4, cy - R * 1.4, R * 2.8, R * 2.8); disc(g, cx, cy, R * .998); g.fillStyle = col(.995, .012, 300); g.fill();
      if (open > .02) { const a = Math.atan2(-.4, -.92) + (k > 0 ? 0 : Math.PI), x = cx + Math.cos(a) * R, y = cy + Math.sin(a) * R, p = clamp(open * 1.5), q = R * (.95 + .1 * wave(t, 3.1)); g.fillStyle = round(g, x, y, q, col(1, 0, 0, p), [.08, col(.99, .02, 300, p * .8)], [.25, col(.85, .12, 303, p * .32)], col(.7, .15, 298, 0)); g.fillRect(x - q, y - q, q * 2, q * 2); }
      disc(g, mx, my, R); g.fillStyle = round(g, mx - R * .2, my - R * .3, R * 1.5, col(.17, .045, 295), [.7, col(.115, .03, 292)], col(.085, .025, 290)); g.fill(); disc(g, mx, my, R - .6); g.lineWidth = 1.2; g.strokeStyle = col(.8, .1, 305, .42 + .3 * open); g.stroke();
      flow(g, wisps[0], cy + R * .9, H * .34, 5, t, .8); flow(g, wisps[1], H * .62, H * .4, 8, t + 90, .7);
    } else {
      const k = .5 + .5 * wave(t, 76), d = mix(.42, 1.02, k) * R, a = -.42, sx = cx - Math.cos(a) * d * .5, sy = cy - Math.sin(a) * d * .5, mx = cx + Math.cos(a) * d * .5, my = cy + Math.sin(a) * d * .5;
      g.fillStyle = round(g, sx, sy, R * 3.4, col(.985, .035, 60, .9), [.32, col(.95, .05, 40, .42)], col(.9, .06, 350, 0)); g.fillRect(0, 0, W, H);
      disc(g, sx, sy, R); g.fillStyle = line(g, sx - R, sy - R, sx + R, sy + R, col(.985, .035, 80), [.55, col(.9, .085, 40)], col(.83, .11, 5)); g.fill(); g.lineWidth = 1.5; g.strokeStyle = col(1, 0, 0, .8); g.stroke();
      disc(g, mx, my, R); g.fillStyle = line(g, mx - R, my - R, mx + R, my + R, col(.86, .07, 300, .66), col(.66, .13, 298, .82)); g.fill();
      g.save(); disc(g, sx, sy, R); g.clip(); disc(g, mx, my, R); g.clip(); g.fillStyle = line(g, mx - R, my - R, mx + R * .4, my + R, col(.7, .14, 330, .75), col(.52, .16, 305, .85)); g.fillRect(cx - R * 2, cy - R * 2, R * 4, R * 4); g.restore();
      disc(g, mx, my, R - .7); g.lineWidth = 1.5; g.strokeStyle = line(g, mx - R, my - R, mx + R, my + R, col(1, 0, 0, .95), [.5, col(1, 0, 0, .25)], col(1, 0, 0, .7)); g.stroke();
      flow(g, wisps[0], 0, band * 1.5, 4, t, .55); flow(g, wisps[1], cy + R * .35, H * .3, 6, t + 60, .9); flow(g, wisps[0], H * .6, H * .42, 8.5, t + 200, .9);
    }
  } };
};
// 크리스마스: 판 위에 올라앉은 눈 마을과 커다란 트리. 눈이 내리고 전구가 깜빡이고, 가끔 썰매가 지나간다. 판 위에는 눈이 쌓인다(front)
const BULB = { peach: [.86, .1, 58], rose: [.72, .17, 16], white: [.97, .025, 70], mint: [.86, .09, 165], sky: [.84, .08, 235] };
// 전나무. 아래 가지부터 위로 겹쳐 그리고 가지 끝에 눈을 얹는다
const fir = (g, x, top, base, half, seed, { hi, lo, snow, tiers = 6, trunk = true, tips = 7, cover = .5 }) => {
  const r = rand(seed), H = base - top; if (trunk) { g.fillStyle = col(.3, .05, 40); g.fillRect(x - half * .07, base - H * .06, half * .14, H * .07); }
  for (let i = tiers - 1; i >= 0; i--) {
    const y0 = top + H * (i ? (i / tiers) ** 1.05 - .5 / tiers : 0), y1 = top + H * .96 * ((i + 1) / tiers) ** 1.02, hw = half * ((i + 1) / tiers) ** .92, n = Math.max(3, Math.round(tips * (.45 + .55 * (i + 1) / tiers))), tip = [];
    for (let k = 0; k <= n; k++) { const u = k / n * 2 - 1; tip.push([x + u * hw * (1 + (r() - .5) * .05), y1 - Math.abs(u) ** 2.2 * (y1 - y0) * .16 + (r() - .5) * H * .008]); }
    const body = () => { g.beginPath(); g.moveTo(x, y0); g.bezierCurveTo(x - hw * .1, y0 + (y1 - y0) * .42, x - hw * .5, y0 + (y1 - y0) * .72, tip[0][0], tip[0][1]); for (let k = 0; k < n; k++) { const [ax, ay] = tip[k], [bx, by] = tip[k + 1], mx = (ax + bx) / 2, d = (y1 - y0) * .13; g.quadraticCurveTo(ax + (mx - ax) * .55, ay + d * .2, mx, Math.min(ay, by) - d); g.quadraticCurveTo(bx - (bx - mx) * .55, by + d * .2, bx, by); } g.bezierCurveTo(x + hw * .5, y0 + (y1 - y0) * .72, x + hw * .1, y0 + (y1 - y0) * .42, x, y0); g.closePath(); };
    body(); g.fillStyle = line(g, x - hw, y0, x + hw * .7, y1, hi, lo); g.fill(); g.save(); g.clip();
    g.fillStyle = line(g, 0, y1 - (y1 - y0) * .45, 0, y1, col(0, 0, 0, 0), col(.12, .03, 165, .34)); g.fillRect(x - hw, y0, hw * 2, y1 - y0);
    if (snow) { g.fillStyle = snow; for (let k = 0; k <= n; k++) { const [tx, ty] = tip[k], u = k / n * 2 - 1, w = hw / n * (.95 + r() * .5), s = (y1 - y0) * cover * (.5 + .6 * r()); g.beginPath(); g.moveTo(x + u * hw * .5, y0 + (y1 - y0) * (.42 + .1 * r())); g.quadraticCurveTo(tx - w * .9, ty - s * .9, tx - w * .62, ty - (y1 - y0) * .05); g.quadraticCurveTo(tx, ty - (y1 - y0) * .17, tx + w * .62, ty - (y1 - y0) * .05); g.quadraticCurveTo(tx + w * .9, ty - s * .9, x + u * hw * .5, y0 + (y1 - y0) * (.42 + .1 * r())); g.fill(); } if (!i) { g.beginPath(); g.ellipse(x, y0, hw * .5, (y1 - y0) * .42, 0, 0, TAU); g.fill(); } }
    g.restore();
  }
};
// 가까이 있는 큰 나무. 가지 하나하나에 바늘잎을 그리고, 위를 보는 쪽에 눈을 얹는다. 아래 가지부터 그려 위 가지가 덮는다
const spruce = (g, x, top, base, half, seed, { hi, lo, deep, snow, frost = .5 }) => {
  const r = rand(seed), H = base - top, rows = Math.round(H / 15); g.lineCap = 'round'; g.fillStyle = col(.26, .045, 40); g.beginPath(); g.moveTo(x - half * .05, base - H * .07); g.lineTo(x - half * .065, base); g.lineTo(x + half * .065, base); g.lineTo(x + half * .05, base - H * .07); g.fill();
  const branch = (x0, y0, L, a, k, white) => {
    const dx = Math.cos(a) * L, dy = Math.sin(a) * L, sag = L * .16, at = u => [x0 + dx * u, y0 + dy * u + sag * u * u], n = Math.max(6, L / 2.7 | 0);
    for (const [w, tone, grow, shift] of [[2.3, deep, 1.12, 1.6], [1.25, k > .5 ? hi : lo, 1, 0]]) { g.beginPath(); for (let i = 1; i <= n; i++) { const u = i / n, [px, py] = at(u), l = (3.4 + L * .15 * (1 - u * .72)) * grow * (.85 + r() * .3), b = a + sag / L * 2 * u; for (const v of [-1, 1]) { const q = b + v * (.92 - .3 * u) ; g.moveTo(px, py + shift); g.lineTo(px + Math.cos(q) * l, py + shift + Math.sin(q) * l * .72 + l * .2); } } const [ex, ey] = at(1); g.moveTo(ex, ey + shift); g.lineTo(ex + Math.cos(a + .3) * 5, ey + shift + Math.sin(a + .3) * 5); g.lineWidth = w; g.strokeStyle = tone; g.stroke(); }
    if (white) { g.beginPath(); const from = .3 + r() * .2, m = 9; for (let i = 0; i <= m; i++) { const [px, py] = at(mix(from, 1, i / m)); i ? g.lineTo(px, py - 1.6 - Math.sin(i / m * Math.PI) * (1.6 + L * .035)) : g.moveTo(px, py); } for (let i = m; i >= 0; i--) { const [px, py] = at(mix(from, 1, i / m)); g.lineTo(px, py + Math.sin(i / m * Math.PI) * (1.2 + L * .028 * (i % 2 ? 1.9 : .4))); } g.closePath(); g.fillStyle = snow; g.fill(); }
  };
  for (let i = rows; i >= 0; i--) { const u = i / rows, y = top + H * .93 * u, w = half * u ** .9 * (.93 + .07 * Math.sin(i * 1.7)) + 4, n = Math.max(2, Math.round(3 + u * 9)); for (const j of Array.from({ length: n }, (_, j) => j).sort((p, q) => Math.abs(q - (n - 1) / 2) - Math.abs(p - (n - 1) / 2))) { const v = n > 1 ? j / (n - 1) * 2 - 1 : 0, L = w * (.42 + .5 * Math.abs(v)) * (.88 + r() * .22), a = Math.PI / 2 - v * (1.2 + .12 * r()); branch(x + v * w * .1, y - 4, Math.max(8, L * (1 - .3 * (1 - Math.abs(v)))), a, clamp(.62 - v * .5 + (r() - .5) * .7), r() < frost); } }
};
scenes.xmas = ({ W, H, s, night, band }) => {
  const wide = W > 700, r = rand(77), b = band, c = (d, n) => col(...(night ? n : d)), snowy = c([.985, .008, 20], [.86, .03, 14]), shade = c([.89, .03, 14], [.56, .055, 12]);
  const tx = W * (wide ? .271 : .17), ttop = b * .13, tbase = H * .975, thalf = wide ? 232 : 158, green = c([.5, .085, 165], [.37, .062, 168]), dark = c([.32, .07, 168], [.2, .042, 170]);
  // 불빛 한 점. 가운데가 밝고 둘레로 번진다
  const lamp = Object.fromEntries(Object.entries(BULB).map(([k, q]) => [k, sheet(40, 40, s, g => { g.fillStyle = round(g, 20, 20, 20, col(...q, .75), [.22, col(...q, .4)], [.5, col(...q, .12)], col(...q, 0)); g.fillRect(0, 0, 40, 40); })]));
  const shine = (g, x, y, q, k, on) => { const z = night ? 7.5 : 5; g.globalAlpha = (night ? 1 : .7) * on; lamp[k].put(g, x - q * z, y - q * z, q * z / 20); g.globalAlpha = 1; disc(g, x, y, q); g.fillStyle = col(mix(BULB[k][0] * .72, BULB[k][0], on), BULB[k][1] * mix(.8, 1.05, on), BULB[k][2]); g.fill(); disc(g, x - q * .3, y - q * .35, q * .32); g.fillStyle = col(1, 0, 0, .35 + .5 * on); g.fill(); };
  const hill = (pts, h0) => curve(pts.map(([x, y]) => [x * W, y * b + (h0 || 0)])), far = hill([[-.05, .78], [.12, .62], [.3, .8], [.52, .55], [.74, .74], [.9, .5], [1.05, .66]]), near = hill([[-.05, .95], [.2, .9], [.45, .98], [.7, .97], [.86, .84], [1.05, .74]]);
  const windows = [], smoke = [];
  const house = (g, x, w, h, roof, wall, { door = 1, tall = 0 } = {}) => {
    const y = b + 1, top = y - h; g.fillStyle = line(g, x, 0, x + w, 0, wall[0], wall[1]); g.fillRect(x, top, w, h); if (!tall) { const cx = x + w * .72; g.fillStyle = wall[1]; g.fillRect(cx, top - roof * .86, w * .13, roof * .8); g.fillStyle = snowy; g.beginPath(); g.roundRect(cx - 1, top - roof * .95, w * .13 + 2, 3, 1.5); g.fill(); smoke.push([cx + w * .065, top - roof]); }
    g.beginPath(); g.moveTo(x - w * .1, top + 1.5); g.lineTo(x + w / 2, top - roof); g.lineTo(x + w * 1.1, top + 1.5); g.closePath(); g.fillStyle = shade; g.fill(); g.beginPath(); g.moveTo(x - w * .13, top + 1); g.quadraticCurveTo(x + w * .3, top - roof * .5, x + w / 2, top - roof - 1.5); g.quadraticCurveTo(x + w * .7, top - roof * .5, x + w * 1.13, top + 1); g.quadraticCurveTo(x + w * 1.1, top + 4, x + w * 1.02, top + 2.4); g.lineTo(x + w / 2, top - roof + 5); g.lineTo(x - w * .02, top + 2.4); g.quadraticCurveTo(x - w * .1, top + 4, x - w * .13, top + 1); g.fillStyle = snowy; g.fill();
    const pane = (px, py, pw, ph) => { windows.push([px + pw / 2, py + ph / 2, Math.max(pw, ph)]); g.fillStyle = night ? line(g, 0, py, 0, py + ph, col(.93, .075, 72), col(.8, .13, 52)) : col(.93, .05, 66); g.fillRect(px, py, pw, ph); g.strokeStyle = wall[1]; g.lineWidth = .8; g.beginPath(); g.moveTo(px + pw / 2, py); g.lineTo(px + pw / 2, py + ph); g.moveTo(px, py + ph / 2); g.lineTo(px + pw, py + ph / 2); g.stroke(); g.fillStyle = snowy; g.fillRect(px - .8, py + ph, pw + 1.6, 1.4); };
    if (tall) { pane(x + w * .3, top + h * .5, w * .4, h * .22); disc(g, x + w / 2, top + h * .24, w * .23); g.fillStyle = c([.98, .01, 30], [.93, .06, 72]); g.fill(); g.strokeStyle = wall[1]; g.lineWidth = .8; g.stroke(); g.beginPath(); g.moveTo(x + w / 2, top + h * .24); g.lineTo(x + w / 2, top + h * .14); g.moveTo(x + w / 2, top + h * .24); g.lineTo(x + w * .62, top + h * .28); g.stroke(); return; }
    const n = w > 36 ? 3 : 2, pw = w * (n > 2 ? .17 : .22), ph = h * .34; for (let i = 0; i < n; i++) if (!(door && i === n - 1)) pane(x + w * (i + .5) / n - pw / 2, top + h * .3, pw, ph); if (door) { const dx = x + w * (n - .5) / n - pw * .55; g.fillStyle = c([.35, .08, 20], [.19, .05, 15]); g.beginPath(); g.roundRect(dx, top + h * .38, pw * 1.1, h * .62, [pw * .55, pw * .55, 0, 0]); g.fill(); disc(g, dx + pw * .55, top + h * .6, pw * .27); g.lineWidth = 1.3; g.strokeStyle = c([.6, .11, 155], [.6, .09, 160]); g.stroke(); }
  };
  const red = [c([.52, .16, 20], [.34, .1, 16]), c([.43, .145, 20], [.265, .08, 14])], rosy = [c([.8, .06, 22], [.42, .06, 16]), c([.71, .075, 20], [.33, .06, 14])], pine = [c([.47, .075, 165], [.31, .045, 172]), c([.39, .07, 168], [.24, .038, 174])], milk = [c([.95, .015, 40], [.5, .035, 20]), c([.87, .03, 30], [.39, .04, 16])];
  const k = wide ? Math.min(1.12, W / 1100) : .78, at = wide ? W * .318 : W * .36, vx = x => at + x * k;
  const back = sheet(W, H, s, g => {
    g.fillStyle = line(g, 0, 0, 0, b * 1.05, c([.72, .085, 14], [.155, .045, 6]), [.55, c([.83, .055, 18], [.225, .065, 12])], c([.93, .028, 26], [.32, .085, 18])); g.fillRect(0, 0, W, b * 1.1);
    if (night) for (let i = 0; i < 70; i++) { disc(g, r() * W, r() * b * .7, .4 + r() * .7); g.fillStyle = col(.95, .02, 40, .2 + r() * .6); g.fill(); }
    // 먼 언덕과 숲
    const forest = (f, n, lo, hi, tone, sn) => { for (let i = 0; i < n; i++) { const x = (i + r()) / n * (W + 20) - 10, h = lo + r() * (hi - lo), y = f(x) + 2; fir(g, x, y - h, y, h * .27, i * 7 + n, { hi: tone[0], lo: tone[1], snow: sn, tiers: 4, tips: 4, trunk: false }); } }, land = (f, a, z) => { g.beginPath(); g.moveTo(-10, H); g.lineTo(-10, f(-10)); trace(g, f, -10, W + 10, 6); g.lineTo(W + 10, H); g.closePath(); g.fillStyle = line(g, 0, b * .5, 0, b * 1.3, a, z); g.fill(); };
    forest(far, wide ? 74 : 30, 9, 21, [c([.72, .045, 40], [.31, .055, 12]), c([.68, .05, 30], [.27, .055, 10])]); land(far, c([.93, .025, 18], [.42, .06, 14]), c([.86, .04, 14], [.3, .06, 10]));
    forest(near, wide ? 40 : 17, 14, 32, [c([.56, .065, 160], [.29, .042, 165]), c([.45, .065, 165], [.2, .035, 168])], c([.97, .012, 20], [.6, .045, 14])); land(near, c([.975, .012, 20], [.56, .055, 14]), c([.9, .032, 14], [.34, .06, 10]));
    g.fillStyle = line(g, 0, b, 0, H, c([.93, .018, 18], [.3, .062, 10]), [.35, c([.87, .03, 15], [.22, .05, 8])], [.86, c([.84, .036, 14], [.2, .045, 8])], c([.9, .024, 16], [.24, .05, 10])); g.fillRect(0, b * 1.02, W, H);
    // 마을. 판의 위쪽 끝을 땅으로 삼는다
    const lampost = x => { g.fillStyle = c([.3, .04, 20], [.13, .03, 10]); g.fillRect(x - .9, b - 27 * k, 1.8, 28 * k); g.beginPath(); g.roundRect(x - 3.4, b - 34 * k, 6.8, 8 * k, 1.6); g.fill(); windows.push([x, b - 30 * k, 5]); g.fillStyle = col(.93, .08, 70); g.fillRect(x - 2, b - 32.6 * k, 4, 5 * k); g.fillStyle = snowy; g.beginPath(); g.ellipse(x, b - 34.5 * k, 4.6, 2, 0, 0, TAU); g.fill(); };
    const T = (x, h, q) => fir(g, vx(x), b + 1 - h * k, b + 2, q * k, x | 0, { hi: green, lo: dark, snow: snowy, tiers: 5, tips: 5 });
    T(-4, 34, 11); T(72, 42, 13); house(g, vx(12), 40 * k, 23 * k, 17 * k, red); house(g, vx(86), 32 * k, 28 * k, 15 * k, milk); T(131, 30, 10);
    const cx = vx(146); house(g, cx + 15 * k, 34 * k, 21 * k, 15 * k, rosy, { door: 0 }); house(g, cx, 17 * k, 38 * k, 21 * k, rosy, { tall: 1 }); lampost(vx(204));
    if (wide) { T(238, 46, 14); house(g, vx(250), 44 * k, 22 * k, 18 * k, pine); T(308, 33, 11); house(g, vx(322), 33 * k, 27 * k, 16 * k, red); T(366, 40, 12.5); T(384, 27, 9); lampost(vx(400)); }
    const mx = vx(wide ? 219 : 224), man = (y, q) => { disc(g, mx, b + 1 - y * k, q * k); g.fillStyle = round(g, mx - 2, b - y * k - 2, q * k * 1.6, c([1, 0, 0], [.97, .012, 20]), c([.84, .035, 14], [.66, .045, 14])); g.fill(); }; man(5.6, 6.4); man(15.4, 4.4); g.fillStyle = c([.52, .17, 20], [.55, .17, 20]); g.fillRect(mx - 4.2 * k, b - 12.2 * k, 8.4 * k, 2.2 * k); g.fillRect(mx + 1.4 * k, b - 11 * k, 2.1 * k, 5.4 * k); g.fillStyle = c([.24, .03, 20], [.13, .02, 10]); g.fillRect(mx - 4.8 * k, b - 19.6 * k, 9.6 * k, 1.4 * k); g.fillRect(mx - 3 * k, b - 24 * k, 6 * k, 4.8 * k); disc(g, mx - 1.5 * k, b - 15.6 * k, .7); g.fill(); disc(g, mx + 1.5 * k, b - 15.6 * k, .7); g.fill();
  });
  // 큰 트리와 양쪽 끝의 나무
  const tree = sheet(W, H, s, g => { const side = { hi: c([.44, .08, 166], [.3, .05, 170]), lo: c([.36, .075, 168], [.235, .042, 171]), deep: c([.25, .055, 170], [.14, .03, 172]), snow: c([.97, .012, 18], [.6, .045, 14]), frost: .62 }; if (wide) { spruce(g, W + 6, b * .5, H * .99, 170, 9, side); spruce(g, -14, b * 1.4, H * 1.02, 150, 5, side); } spruce(g, tx, ttop, tbase, thalf, 3, { hi: c([.52, .095, 163], [.42, .07, 167]), lo: c([.42, .085, 166], [.32, .057, 169]), deep: c([.27, .06, 169], [.16, .036, 171]), snow: c([.985, .008, 20], [.8, .035, 14]), frost: .4 }); });
  const bulbs = [], names = ['peach', 'rose', 'white', 'peach', 'mint', 'rose', 'white']; for (let i = 0; i < (wide ? 17 : 12); i++) { const u = (i + .75) / (wide ? 17.4 : 12.4), y = ttop + (tbase - ttop) * .95 * u ** 1.1, w = thalf * u * .74, n = Math.max(2, Math.round(w * 2 / 25)); for (let j = 0; j < n; j++) { const v = (j + .5 + (r() - .5) * .3) / n * 2 - 1; bulbs.push({ x: tx + v * w, y: y + (1 - v * v) * 9 * Math.min(1, u * 2.4) + (i % 2 ? 1 : -1) * v * 6 * u, q: 1.7 + 2.5 * Math.min(1, u * 1.5), k: names[(i * 3 + j) % names.length], p: r() * TAU, v: .8 + r() * 1.5 }); } }
  // 위쪽 끝에 늘어진 전구 줄
  const string = [], step = wide ? 148 : 98, sag = b * .2; for (let x = -step * .4; x < W + step; x += step) string.push(x); const drop = x => { const u = ((x + step * .4) % step + step) % step / step; return 1.5 + sag * (1 - (u * 2 - 1) ** 2); }, line2 = []; for (let x = 11, i = 0; x < W; x += 21, i++) line2.push({ x, k: names[i % names.length], p: i * 1.3 });
  const flakes = Array.from({ length: Math.round(W * H / 5600) }, () => { const z = r(); return { x: r() * (W + 60), y: r() * (H + 20), z, q: .7 + z ** 2.4 * 2.9, v: 13 + z * 34, a: 5 + r() * 16, p: r() * TAU, w: .3 + r() * .7 }; }), fluff = sheet(12, 12, s, g => { g.fillStyle = round(g, 6, 6, 6, col(1, 0, 0, 1), [.45, col(1, 0, 0, .9)], col(1, 0, 0, 0)); g.fillRect(0, 0, 12, 12); });
  const star = (g, x, y, q, t) => { g.save(); g.globalAlpha = (night ? .9 : .6) * (.85 + .15 * wave(t, 3.3)); lamp.peach.put(g, x - q * 4, y - q * 4, q * .2); g.globalAlpha = 1; g.translate(x, y); g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? q * .45 : q; g.lineTo(Math.cos(a) * d, Math.sin(a) * d); } g.closePath(); g.lineJoin = 'round'; g.lineWidth = 1.6; g.strokeStyle = g.fillStyle = line(g, 0, -q, 0, q, col(.985, .03, 75), col(.87, .1, 55)); g.stroke(); g.fill(); g.restore(); };
  // 썰매
  const sleigh = (g, x, y, k, t) => {
    const tone = c([.4, .13, 18], [.9, .04, 24]), run = i => { g.save(); g.translate(x + (22 + i * 21) * k, y + Math.sin(t * 5 + i) * 1.1 - i * 2.2 * k); g.scale(k, k); g.strokeStyle = g.fillStyle = tone; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.ellipse(0, 0, 6.6, 3.1, -.06, 0, TAU); g.fill(); g.lineWidth = 2.6; g.beginPath(); g.moveTo(4.6, -1); g.lineTo(8.4, -6); g.stroke(); g.beginPath(); g.ellipse(10, -6.8, 2.9, 1.5, .3, 0, TAU); g.fill(); g.lineWidth = .85; g.beginPath(); g.moveTo(8.6, -7.6); g.lineTo(7.4, -12); g.moveTo(8, -9.8); g.lineTo(10, -12); g.moveTo(8.4, -8.2); g.lineTo(5.4, -10.4); g.stroke(); g.lineWidth = 1.25; const a = Math.sin(t * 7 + i * 1.4) * 3; for (const [q, d] of [[-4.6, a], [-3.6, -a], [3.6, a], [4.8, -a]]) { g.beginPath(); g.moveTo(q, 1.4); g.lineTo(q + d * .5 + 1, 5); g.lineTo(q + d, 8.4); g.stroke(); } if (!i || i === 2) { g.lineWidth = 1; } g.restore(); };
    g.lineWidth = .8; g.strokeStyle = tone; g.beginPath(); g.moveTo(x + 8 * k, y - 1); g.quadraticCurveTo(x + 40 * k, y + 3, x + (22 + 42) * k, y - 5 * k); g.stroke(); for (let i = 0; i < 3; i++) run(i);
    g.save(); g.translate(x, y + Math.sin(t * 5 - 1) * .9 + 2 * k); g.scale(k, k); g.fillStyle = g.strokeStyle = tone; g.beginPath(); g.moveTo(-15, -8); g.quadraticCurveTo(-13, 3, -4, 3); g.lineTo(5, 3); g.quadraticCurveTo(10, 1, 9, -5); g.quadraticCurveTo(4, -2, -1, -3); g.quadraticCurveTo(-8, -4, -15, -8); g.fill(); g.lineWidth = 1.3; g.beginPath(); g.moveTo(-14, 7); g.lineTo(8, 7); g.quadraticCurveTo(13, 6, 12, 2); g.moveTo(-8, 3); g.lineTo(-8, 7); g.moveTo(3, 3); g.lineTo(3, 7); g.stroke(); disc(g, -8, -8, 5.2); g.fill(); g.beginPath(); g.ellipse(2, -6.4, 3.8, 4.6, 0, 0, TAU); g.fill(); disc(g, 2.6, -12.4, 2.5); g.fill(); g.beginPath(); g.moveTo(.2, -13.6); g.quadraticCurveTo(-1, -18, -4.4, -15.4); g.lineTo(4.8, -13.6); g.closePath(); g.fill(); disc(g, -4.6, -15, 1.1); g.fill(); g.restore();
    for (let i = 0; i < 16; i++) { const q = i / 16, a = .5 + .5 * Math.sin(t * 6 + i * 2.4); disc(g, x - (18 + i * 6.4) * k, y + 4 + Math.sin(i * 1.7) * 3.6 + q * 5, 1.15 * (1 - q * .6)); g.fillStyle = c([.99, .02, 60, a * (1 - q)], [.97, .04, 60, a * (1 - q)]); g.fill(); }
  };
  let caps = []; const pile = glass => glass.map((p, i) => { const q = rand(300 + i * 13), n = Math.max(4, Math.round(p.w / 30)), big = p.h > 100; return { ...p, top: Array.from({ length: n + 1 }, (_, j) => (big ? 5.2 : 3) + (big ? 5 : 2.4) * (.5 + .5 * Math.sin(j * .9 + i * 2)) * (.6 + .5 * q())), low: Array.from({ length: n + 1 }, () => (big ? 2 : 1.4) + (big ? 5.5 : 3) * q() ** 1.8) }; }); // 판마다 위에 쌓인 눈
  return {
    draw(g, t) {
      back.put(g); const cross = t % 52; if (cross > 6 && cross < 34) { const u = (cross - 6) / 28; g.save(); sleigh(g, mix(-120, W + 170, u), b * .44 - Math.sin(u * Math.PI) * b * .13 + Math.sin(u * 9) * 2, wide ? .95 : .72, t); g.restore(); }
      // 굴뚝 연기와 창문 불빛
      for (const [x, y] of smoke) for (let i = 0; i < 7; i++) { const u = ((t * .16 + i / 7 + x) % 1); disc(g, x + Math.sin(u * 5 + x + t * .4) * 3 * u + u * 13, y - u * 27, 1.5 + u * 5); g.fillStyle = c([1, 0, 0, .5 * (1 - u) * Math.min(1, u * 6)], [.75, .04, 16, .26 * (1 - u) * Math.min(1, u * 6)]); g.fill(); }
      if (night) windows.forEach(([x, y, q], i) => { g.globalAlpha = .5 + .12 * Math.sin(t * 1.7 + i * 2.1); lamp.peach.put(g, x - q * 1.9, y - q * 1.9, q * .095); }); g.globalAlpha = 1;
      tree.put(g); for (const q of bulbs) shine(g, q.x, q.y, q.q, q.k, .5 + .5 * Math.sin(t * q.v + q.p) ** 3 * .9 + .08); star(g, tx, ttop + 2, wide ? 11 : 9, t);
      const sway = x => drop(x) + Math.sin(t * .8 + x * .013) * 1.1; g.beginPath(); for (let x = 0; x <= W; x += 6) g.lineTo(x, sway(x)); g.lineWidth = 1.2; g.strokeStyle = c([.34, .06, 168], [.33, .045, 168]); g.stroke(); line2.forEach((q, i) => { const y = sway(q.x); g.fillStyle = c([.34, .06, 168], [.33, .045, 168]); g.fillRect(q.x - 1.1, y, 2.2, 2.6); shine(g, q.x, y + 4.8, 2.7, q.k, .5 + .5 * Math.sin(t * 1.9 - i * 1.05)); });
      for (const f of flakes) { const y = (f.y + t * f.v) % (H + 20) - 10, x = (f.x + Math.sin(t * f.w + f.p) * f.a + t * 5 * (.4 + f.z)) % (W + 60) - 30; g.globalAlpha = (night ? .5 : .72) + .4 * f.z * (night ? .7 : .7); fluff.put(g, x - f.q * 1.5, y - f.q * 1.5, f.q / 4); } g.globalAlpha = 1;
      g.beginPath(); g.moveTo(-10, H + 10); for (let x = -10; x <= W + 10; x += 14) g.lineTo(x, H - 9 - 5 * Math.sin(x * .011 + 1) - 3 * Math.sin(x * .027)); g.lineTo(W + 10, H + 10); g.closePath(); g.fillStyle = line(g, 0, H - 18, 0, H, snowy, shade); g.fill();
    },
    front(g, glass) { caps = pile(glass); for (const p of caps) { const n = p.top.length - 1, X = j => p.x + p.r * .42 + (p.w - p.r * .84) * j / n, Y = p.y + .5; g.beginPath(); g.moveTo(X(0) - p.r * .22, Y + p.r * .3); g.quadraticCurveTo(X(0) - 1, Y - p.top[0] * .5, X(.5), Y - p.top[1] * .85); for (let j = 1; j < n; j++) g.quadraticCurveTo(X(j), Y - p.top[j], X(j + .5), Y - (p.top[j] + p.top[j + 1]) / 2); g.quadraticCurveTo(X(n) + 1, Y - p.top[n] * .5, X(n) + p.r * .22, Y + p.r * .3); for (let j = n - 1; j >= 0; j--) g.quadraticCurveTo(X(j + .5), Y + p.low[j + 1] * 1.25, X(j) - (j ? 0 : p.r * .1), Y + (j ? .7 : p.r * .24)); g.closePath(); g.fillStyle = line(g, 0, Y - 9, 0, Y + 7, c([1, 0, 0], [.97, .012, 20]), c([.92, .026, 14], [.76, .045, 14])); g.save(); g.shadowColor = c([.4, .1, 15, .32], [.05, .03, 10, .6]); g.shadowBlur = 4 * s; g.shadowOffsetY = 1.5 * s; g.fill(); g.restore(); } },
  };
};
// 수묵: 겹겹의 먹산과 그 사이로 흐르는 안개. 밝게는 한지에 먹, 어둡게는 먹지에 달빛. 새가 날고 나룻배가 천천히 지나간다
scenes.ink = ({ W, H, s, night, band }) => {
  const wide = W > 700, r = rand(23), b = band, c = (d, n) => col(...(night ? n : d));
  // 산 하나의 윗선. 봉우리 몇 개를 합치고 잔 결을 얹는다. 값은 화면의 px 높이
  const noise = seed => { const q = rand(seed), v = Array.from({ length: 512 }, q); return x => { const i = Math.floor(x), k = ease(x - i); return mix(v[i & 511], v[i + 1 & 511], k); }; };
  const ridge = (seed, base, peaks, rough) => { const n = noise(seed), m = noise(seed + 5); return x => { let y = 0; for (const [px, h, w, lean = 0, round = 1.5] of peaks) { const at = (x / W - px) / w, d = Math.abs(at) * (at < 0 ? 1 + lean : 1 - lean); if (d < 1) { const u = 1 - d, v = h * (round > 1 ? u ** round * (1 + .5 * d) : (1 - d ** 2.2) ** 1.6); y = Math.max(y, v) + Math.min(y, v) * .22; } } const k = clamp(y / (rough * 9), .25, 1); return base - y - rough * k * ((Math.abs(n(x / 46) * 2 - 1) * -1.5 + 1) * 1.5 + (m(x / 17) - .5) * 1.3 + (n(x / 7 + 90) - .5) * .75 + (m(x / 2.6 + 40) - .5) * .28); }; };
  // 종이의 결
  const paper = (() => { const n = 256, a = cloudy(n, n, 5, { cells: 6, tall: 6, octaves: 5, fall: .62 }), q = rand(9), o = tint(n, n, night ? [190, 200, 215] : [70, 62, 50], (x, y, i) => (night ? .055 : .085) * (a[i] - .32) + q() * (night ? .018 : .03)), g = o.getContext('2d'); g.lineCap = 'round'; for (let i = 0; i < 90; i++) { const x = q() * n, y = q() * n, t = q() * TAU, l = 5 + q() * 20; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(t) * l * .5 + q() * 4, y + Math.sin(t) * l * .5 + q() * 4, x + Math.cos(t) * l, y + Math.sin(t) * l); g.lineWidth = .35 + q() * .5; g.strokeStyle = night ? `rgb(210 220 235 / ${.03 + q() * .05})` : `rgb(110 95 70 / ${.05 + q() * .09})`; g.stroke(); } return o; })();
  const back = sheet(W, H, s, g => { g.fillStyle = night ? line(g, 0, 0, 0, H, col(.3, .014, 245), [.12, col(.37, .014, 240)], [.45, col(.31, .014, 242)], col(.27, .013, 245)) : line(g, 0, 0, 0, H, col(.945, .012, 88), [.35, col(.925, .013, 86)], col(.875, .014, 84)); g.fillRect(0, 0, W, H); g.fillStyle = g.createPattern(paper, 'repeat'); g.fillRect(0, 0, W, H); });
  // 산 한 겹: 윗선은 진하고 아래로 갈수록 물에 풀리듯 옅어진다. 골짜기마다 붓으로 쓸어내린 결을 넣는다
  const stain = tint(256, 256, [0, 0, 0], (a => (x, y, i) => clamp((a[i] - .4) * 2.1) * .62)(cloudy(256, 256, 31, { cells: 4, tall: 5, octaves: 5, fall: .56 })));
  const range = (seed, base, peaks, rough, dark, fade, trees = 0) => sheet(W + 80, H, s, g => {
    const f = ridge(seed, base, peaks, rough), q = rand(seed * 3 + 1), ink = a => night ? col(mix(.23, .085, dark), .012, 248, a) : col(mix(.6, .2, dark), .008, 260, a), tone = mix(.5, 1, dark), body = () => { g.beginPath(); g.moveTo(-4, H); for (let x = -4; x <= W + 84; x += 1.5) g.lineTo(x, f(x - 40)); g.lineTo(W + 84, H); g.closePath(); };
    let top = H; for (let x = 0; x <= W + 80; x += 4) top = Math.min(top, f(x - 40)); body(); g.save(); g.clip();
    const wash = night ? 1.45 : 1; g.fillStyle = line(g, 0, top, 0, top + fade, ink(clamp(.86 * tone * wash)), [.32, ink(clamp(.58 * tone * wash))], [.7, ink(.17 * tone * wash)], ink(0)); g.fillRect(0, 0, W + 80, H);
    // 물이 번진 자국
    g.globalCompositeOperation = 'destination-out'; g.imageSmoothingQuality = 'high'; g.drawImage(stain, -((seed * 41) % 160), 0, W * 1.4 + 160, H); g.globalCompositeOperation = 'source-over';
    // 준법: 등성이에서 비탈을 따라 쓸어내린 짧은 붓자국
    g.lineCap = 'round'; for (let i = 0; i < W * .95; i++) { const x = q() * (W + 80), y0 = f(x - 40), sl = (f(x - 30) - f(x - 50)) / 20, up = base - y0; if (up < fade * .1) continue; const d = Math.sign(sl) || 1, down = q() ** 1.5 * Math.min(up * .75, fade * .42), l = (7 + q() * 24) * mix(.6, 1.1, dark), lean = clamp(1.05 / (Math.abs(sl) + .35), .25, 1.5); g.beginPath(); g.moveTo(x, y0 + down); g.quadraticCurveTo(x + d * l * .34 * lean, y0 + down + l * .34, x + d * l * .5 * lean, y0 + down + l); g.lineWidth = .5 + q() ** 2 * 2.7; g.strokeStyle = ink((.07 + q() * .2) * tone * (1 - down / (fade * .6))); g.stroke(); }
    for (let i = 0; i < 3; i++) { g.beginPath(); for (let x = -4; x <= W + 84; x += 1.5) g.lineTo(x, f(x - 40) + i * 2.4); g.lineWidth = [2, 6, 13][i]; g.strokeStyle = ink([.5, .2, .1][i] * tone); g.stroke(); }
    if (night) { g.beginPath(); for (let x = -4; x <= W + 84; x += 1.5) g.lineTo(x, f(x - 40) + .4); g.lineWidth = 1.3; g.strokeStyle = col(.78, .014, 235, .34); g.stroke(); }
    g.restore();
    // 능선의 소나무 무리
    for (let i = 0; i < trees; i++) { const cx = q() * (W + 80); for (let j = 0, n = 1 + q() * 4 | 0; j < n; j++) { const x = cx + (j - n / 2) * (5 + q() * 4), y = f(x - 40) + 2, h = (5 + q() * 8) * mix(.6, 1.25, dark), bend = (q() - .5) * h * .5; g.strokeStyle = g.fillStyle = ink(mix(.6, .95, dark)); g.lineWidth = .7 + h * .035; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + bend, y - h * .5, x + bend * .5, y - h); g.stroke(); for (let k = 0; k < 4; k++) { const v = .42 + k * .19; g.beginPath(); g.ellipse(x + bend * (1 - v * .5) + (q() - .5) * h * .34, y - h * v, h * mix(.4, .17, k / 3) * (.8 + q() * .4), h * .075, (q() - .5) * .3, 0, TAU); g.fill(); } } }
  });
  const U = wide ? 1 : .62, layers = [
    [range(3, b * 1.02, [[.37, b * .66, .13, .2, .9], [.3, b * .4, .1, 0, .9], [.52, b * .34, .13, -.2], [.66, b * .46, .1, .2, .9], [.83, b * .3, .18], [.1, b * .36, .16, .3]], 2.2, .1, 120), .9],
    [range(8, b * 1.42, [[.27, b * 1.12, .085, .3, 1.25], [.335, b * .78, .07, -.2, .9], [.405, b * .5, .08], [.565, b * .74, .1, -.35, 1.3], [.62, b * .56, .08, .2, .9], [.8, b * .5, .16, .3], [.97, b * .74, .12, .2, 1.3], [.03, b * .66, .13, -.2, 1.3], [.13, b * .4, .1]], 3.4, .42, 190, wide ? 22 : 9), 1.6],
    [range(15, H * .5, [[.0, H * .27, .17, -.2, 1.4], [.1, H * .17, .1, .2, .9], [.3, H * .1, .12, .3], [.44, H * .13, .08, 0, .9], [.7, H * .15, .11, -.3, 1.3], [.78, H * .11, .09, .2, .9], [1, H * .33, .17, .25, 1.35], [.9, H * .19, .09, 0, .9]], 7, .5, 330 * U, wide ? 22 : 9), 2.6],
    [range(29, H * .8, [[.1, H * .15, .13, .3, 1.35], [.2, H * .1, .1, -.2, .9], [.45, H * .07, .14, .2], [.62, H * .11, .1, -.3, 1.3], [.88, H * .24, .14, .2, 1.35], [.98, H * .17, .1, 0, .9]], 9, .76, 320 * U, wide ? 24 : 11), 4],
    [range(37, H * 1.03, [[.02, H * .13, .13, -.2, 1.3], [.14, H * .1, .1, .2, .9], [.27, H * .06, .12], [.7, H * .06, .12, .3], [.84, H * .1, .09, 0, .9], [1, H * .19, .14, .3, 1.35]], 8, 1, 240 * U, wide ? 22 : 11), 5.5],
  ];
  // 산 사이로 흐르는 안개
  const mist = Array.from({ length: 3 }, (_, i) => { const w = 512, h = 128, a = cloudy(w, h, 60 + i * 11, { cells: 3, tall: 2, octaves: 5, fall: .52 }); return tint(w, h, night ? [96, 104, 113] : [236, 231, 220], (x, y, k) => clamp((a[k] - .36) * 3) * Math.sin(Math.PI * (y + .5) / h) ** 1.1 * (night ? .62 : .96)); });
  const twice = mist.map(m => { const o = canvas(m.width * 2, m.height), g = o.getContext('2d'); g.drawImage(m, 0, 0); g.drawImage(m, m.width, 0); return o; });
  const fog = (g, i, y, h, speed, t, k = 1, z = 1) => { const m = twice[i], w = m.width / 2, wide2 = W * 1.5 * z; g.globalAlpha = k; g.imageSmoothingQuality = 'high'; g.drawImage(m, t * speed / wide2 % 1 * w, 0, w * W / wide2, m.height, 0, y, W, h); g.globalAlpha = 1; };
  // 해와 달
  const orb = { x: W * (wide ? .47 : .56), y: b * .44, q: b * .3 };
  // 새 한 마리. 날개를 접고 펴고 잠시 미끄러진다
  const bird = (g, x, y, q, t) => { const k = Math.sin(t * 5) * (.5 + .5 * Math.sin(t * .7)) + .22, u = -k * q * .55; g.beginPath(); g.moveTo(x - q, y + u * .75); g.quadraticCurveTo(x - q * .52, y + u * 1.25 - q * .13, x, y); g.quadraticCurveTo(x + q * .52, y + u * 1.25 - q * .13, x + q, y + u * .75); g.quadraticCurveTo(x + q * .5, y + u * .95, x, y + q * .13); g.quadraticCurveTo(x - q * .5, y + u * .95, x - q, y + u * .75); g.fillStyle = c([.24, .008, 260, .9], [.13, .012, 248, .95]); g.fill(); g.beginPath(); g.ellipse(x + q * .06, y + q * .05, q * .3, q * .085, -.12, 0, TAU); g.fill(); };
  const flock = Array.from({ length: 7 }, (_, i) => ({ d: i ? Math.ceil(i / 2) : 0, e: i % 2 ? 1 : -1, p: r() * 6, z: .8 + r() * .35 }));
  // 나룻배와 사공. 맨 아래 물 위를 지나간다
  const boat = (g, x, y, k, t) => { g.save(); g.translate(x, y + Math.sin(t * .9) * 1.2); g.rotate(Math.sin(t * .7) * .012); g.scale(k, k); g.fillStyle = g.strokeStyle = c([.2, .008, 260, .92], [.1, .012, 248, .96]); g.lineCap = 'round'; g.beginPath(); g.moveTo(-46, -7); g.quadraticCurveTo(-30, 4, 0, 4.4); g.quadraticCurveTo(28, 4, 48, -8); g.quadraticCurveTo(26, -1.5, 0, -1.2); g.quadraticCurveTo(-28, -1.4, -46, -7); g.fill(); g.beginPath(); g.moveTo(-20, -1.6); g.quadraticCurveTo(-18, -14, -4, -14); g.quadraticCurveTo(9, -14, 11, -1.4); g.lineTo(8, -1.4); g.quadraticCurveTo(6, -11, -4, -11); g.quadraticCurveTo(-15, -11, -17, -1.6); g.fill(); g.globalAlpha = .45; g.fill(); g.globalAlpha = 1; g.beginPath(); g.moveTo(28, -2); g.quadraticCurveTo(25.6, -11, 28, -15); g.quadraticCurveTo(32, -15.4, 33, -11); g.quadraticCurveTo(33.6, -6, 32.4, -2.4); g.fill(); g.beginPath(); g.moveTo(23.6, -15.6); g.quadraticCurveTo(29.6, -23, 36.6, -15.4); g.quadraticCurveTo(30, -17.4, 23.6, -15.6); g.fill(); g.lineWidth = 1.1; const a = Math.sin(t * .8) * 3; g.beginPath(); g.moveTo(31 + a * .3, -24 + Math.abs(a) * .3); g.lineTo(43 + a, 11); g.stroke(); g.lineWidth = .8; g.globalAlpha = .4; if (night) { g.globalAlpha = 1; g.fillStyle = round(g, -30, -13, 30, col(.86, .1, 62, .8), [.12, col(.82, .12, 58, .5)], [.4, col(.75, .12, 55, .16)], col(.7, .12, 55, 0)); g.fillRect(-60, -43, 60, 60); disc(g, -30, -13, 2.7); g.fillStyle = col(.94, .07, 72); g.fill(); g.globalAlpha = .4; } for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(-54 + i * 12, 8 + i * 3.4); g.quadraticCurveTo(0, 10 + i * 3.6, 58 - i * 9, 7.6 + i * 3.4); g.stroke(); } g.restore(); };
  // 위에서 드리운 솔가지
  const PW = 260, PH = 120, pk = wide ? 1 : .7, pine = sheet(PW * pk, PH * pk, s, g => {
    const q = rand(4); g.scale(pk, pk); g.translate(30, 0); g.lineCap = g.lineJoin = 'round'; const ink = a => c([.19, .008, 260, a], [.115, .012, 248, clamp(a * 1.15)]);
    const limb = [[4, -14], [26, 8], [58, 10], [92, 26], [130, 25], [168, 44]]; for (const [w, a] of [[8.4, .95], [4.6, .5]]) { limb.forEach(([x, y], i) => { if (!i) return; const [px, py] = limb[i - 1]; g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo((px + x) / 2 + 3, (py + y) / 2 + 6 * (i % 2 ? -1 : 1), x, y); g.lineWidth = w * (1 - i * .135); g.strokeStyle = ink(a); g.stroke(); }); }
    const twig = [[26, 8, 14, 32], [58, 10, 84, -3], [58, 10, 60, 40], [92, 26, 108, 58], [92, 26, 122, 7], [130, 25, 158, 15], [130, 25, 146, 66], [168, 44, 194, 42], [168, 44, 182, 72]]; for (const [x0, y0, x1, y1] of twig) { g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + 4, (y0 + y1) / 2 - 5, x1, y1); g.lineWidth = 1.7; g.strokeStyle = ink(.9); g.stroke(); }
    const tuft = (x, y, l) => { for (let i = 0; i < 44; i++) { const a = -Math.PI * (.01 + .98 * q()), m = l * (.72 + q() * .38); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * m * .5, y + Math.sin(a) * m * .5 - 1.5, x + Math.cos(a) * m, y + Math.sin(a) * m + 2.4); g.lineWidth = .5 + q() * .55; g.strokeStyle = ink(.4 + q() * .55); g.stroke(); } };
    for (const [, , x, y] of twig) { tuft(x, y, 19); tuft(x - 9, y - 2, 15); tuft(x + 8, y + 2, 13.5); } tuft(40, 9, 14); tuft(108, 26, 14);
  });
  // 낙관
  const seal = (g, x, y, q) => { g.save(); g.translate(x, y); g.rotate(-.03); g.fillStyle = c([.56, .19, 28, .95], [.6, .18, 27, .95]); g.beginPath(); g.roundRect(-q / 2, -q / 2, q, q, q * .16); g.fill(); g.strokeStyle = c([.94, .012, 88], [.2, .012, 250]); g.lineWidth = q * .07; disc(g, -q * .1, q * .06, q * .2); g.stroke(); disc(g, q * .13, -q * .08, q * .2); g.stroke(); g.restore(); };
  return { draw(g, t) {
    back.put(g); const { x, y, q } = orb;
    if (night) { g.fillStyle = round(g, x, y, q * 7, col(.9, .015, 235, .34), [.2, col(.8, .015, 235, .17)], col(.7, .015, 235, 0)); g.fillRect(0, 0, W, H); disc(g, x, y, q); g.fillStyle = round(g, x - q * .3, y - q * .3, q * 1.7, col(.975, .008, 95), col(.87, .014, 230)); g.fill(); } else { disc(g, x, y, q); g.fillStyle = line(g, 0, y - q, 0, y + q, col(.62, .19, 30), col(.68, .16, 34)); g.fill(); }
    layers.forEach(([o, k], i) => { o.put(g, -40 + wave(t, 90, i * .7) * k * 3, 0); if (!i) fog(g, 0, b * .56, b * .8, 7, t, night ? .85 : .95); if (i === 1) { fog(g, 1, b * 1.05, H * .2, 10, t + 40, night ? .9 : 1, 1.2); fog(g, 2, H * .22, H * .22, 6, t + 90, .8); } if (i === 2) fog(g, 0, H * .5, H * .28, 13, t + 20, night ? .9 : 1, 1.3); if (i === 3) { fog(g, 1, H * .78, H * .24, 16, t + 70, night ? .85 : .95, 1.1); } });
    // 새 떼가 해 앞을 지나간다
    const u = (t + 12) % 46 / 34; if (u < 1) { const fx = mix(-90, W + 120, u), fy = b * .5 - Math.sin(u * Math.PI) * b * .2; for (const f of flock) bird(g, fx - f.d * 17 * (wide ? 1 : .7), fy + f.e * f.d * 6.4 * (wide ? 1 : .7) + Math.sin(t * .9 + f.p) * 1.8, 7.4 * f.z * (wide ? 1 : .75), t + f.p); }
    // 물과 배
    const water = H * (wide ? .955 : .965); g.strokeStyle = c([.3, .008, 260, .16], [.72, .012, 240, .2]); g.lineWidth = 1; for (let i = 0; i < 26; i++) { const wx = (i * 137.5 + Math.sin(t * .23 + i) * 14) % W, wy = water - 10 + (i * 7.3) % 40, l = 24 + (i * 31) % 90; g.beginPath(); g.moveTo(wx, wy); g.quadraticCurveTo(wx + l / 2, wy + 1.8 * Math.sin(t * .8 + i), wx + l, wy); g.stroke(); }
    boat(g, W + 90 - ((t * 7 + W * .55) % (W + 180)), water, wide ? .95 : .7, t);
    g.save(); g.translate(wide ? W * .135 : W * .02, -2); g.rotate(Math.sin(t * .55) * .016 + Math.sin(t * 1.3) * .006); pine.put(g, 0, 0); g.restore(); seal(g, W - (wide ? 13 : 11), H - (wide ? 34 : 30), wide ? 15 : 12);
  } };
};
// 빗방울: 비 오는 창밖. 유리에 맺힌 방울마다 뒤집힌 거리가 비치고, 굵은 방울이 흘러내리며 길을 낸다. 어둡게는 차와 가게 불빛이 번진다
scenes.rain = ({ W, H, s, night, band }) => {
  const wide = W > 700, r = rand(52), b = band, c = (d, n) => col(...(night ? n : d)), U = wide ? 1 : .7;
  const LIGHT = night ? { peach: [.84, .12, 58], white: [.95, .03, 80], rose: [.66, .2, 20], teal: [.8, .1, 195], blue: [.72, .12, 250], mint: [.84, .11, 165] } : { peach: [.93, .07, 62], white: [.995, .008, 90], rose: [.76, .13, 20], teal: [.88, .055, 200], blue: [.84, .06, 245], mint: [.9, .06, 165] }, hues = ['peach', 'white', 'peach', 'blue', 'rose', 'teal', 'peach', 'white', 'mint'];
  // 초점이 나간 불빛 하나. 가운데보다 테두리가 조금 밝다
  const glow = Object.fromEntries(Object.entries(LIGHT).map(([k, q]) => [k, sheet(64, 64, s, g => { g.fillStyle = round(g, 32, 32, 32, col(...q, .5), [.72, col(...q, .56)], [.86, col(...q, .8)], [.93, col(...q, .5)], col(...q, 0)); g.fillRect(0, 0, 64, 64); })]));
  const lamp = (g, x, y, q, k, a) => { g.globalAlpha = a; glow[k].put(g, x - q, y - q, q / 32); g.globalAlpha = 1; };
  // 창밖의 거리
  const street = sheet(W, H, .6, g => {
    g.fillStyle = line(g, 0, 0, 0, H, c([.93, .018, 232], [.3, .05, 262]), [.09, c([.87, .027, 233], [.26, .05, 262])], [.42, c([.76, .035, 235], [.19, .04, 262])], c([.66, .036, 238], [.13, .03, 260])); g.fillRect(0, 0, W, H);
    for (const [y0, lo, hi, d, n, seed] of [[b * 1.5, b * .5, b * 1.25, [.8, .033, 235], [.215, .042, 262], 3], [H * .42, b * .7, b * 2.6, [.68, .04, 238], [.16, .035, 262], 9]]) { const q = rand(seed); let x = -20; while (x < W + 20) { const w = (34 + q() * 64) * U, h = lo + q() ** 1.4 * (hi - lo), y = y0 - h; g.fillStyle = line(g, 0, y, 0, y0 + 80, c(d, n), c([d[0] + .03, d[1], d[2]], [n[0] + .02, n[1], n[2]])); g.fillRect(x, y, w, H); if (q() < .3) g.fillRect(x + w * .4, y - 14 * U, 3, 14 * U); g.fillStyle = col(...LIGHT.peach, night ? .75 : .8); for (let i = 0; i < w * h / 520; i++) g.fillRect(x + 5 + q() * (w - 12), y + 6 + q() * Math.max(10, y0 - y - 10), 3.4, 4.6); x += w + q() * 12 * U; } }
    // 젖은 길에 비친 빛
    g.fillStyle = line(g, 0, H * .44, 0, H, c([.72, .035, 238, 0], [.2, .04, 262, 0]), [.2, c([.64, .036, 240], [.15, .034, 262])], c([.6, .035, 242], [.12, .028, 262])); g.fillRect(0, H * .44, W, H); for (let i = 0; i < 46; i++) { const x = r() * W, w = 5 + r() * 18, y = H * (.52 + r() * .4), h = 60 + r() * 170; g.fillStyle = line(g, 0, y, 0, y + h, col(...LIGHT[hues[i % 9]], 0), [.35, col(...LIGHT[hues[i % 9]], night ? .3 : .42)], col(...LIGHT[hues[i % 9]], 0)); g.fillRect(x, y, w, h); }
  });
  const still = Array.from({ length: wide ? 54 : 26 }, (_, i) => { const top = i % 3 < 2; return { x: r() * W, y: top ? b * (.12 + r() * .95) : H * (.2 + r() * .75), q: (top ? 7 + r() * 13 : 14 + r() * 30) * U, k: hues[(i * 5 + (r() * 3 | 0)) % 9], a: (night ? .34 : .3) + r() * .4, p: r() * TAU, v: .3 + r() * .8 }; });
  const cars = Array.from({ length: wide ? 16 : 9 }, (_, i) => { const back = i % 2; return { y: i < 9 ? b * (.62 + r() * .32) : H * (.5 + r() * .4), q: (i < 9 ? 6 + r() * 6 : 17 + r() * 17) * U, gap: (i < 9 ? 17 : 52) * U, k: back ? 'rose' : i % 4 ? 'white' : 'peach', v: (back ? -1 : 1) * (11 + r() * 17) * (i < 9 ? .8 : 1.7), o: r() * W * 1.4, a: .5 + r() * .35 }; });
  const paint = (g, lights) => { street.put(g); g.globalCompositeOperation = night ? 'lighter' : 'source-over'; if (lights) for (const q of still) lamp(g, q.x, q.y, q.q, q.k, q.a); g.globalCompositeOperation = 'source-over'; };
  const soft = blur(sheet(W, H, .5, g => street.put(g)), 9), clear = blur(sheet(W, H, .5, g => paint(g, 1)), 2.6), flip = sheet(W, H, .35, g => { g.translate(0, H); g.scale(1, -1); paint(g, 1); if (!night) { g.globalAlpha = .3; g.fillStyle = col(.4, .05, 245); g.fillRect(0, H * .55, W, H * .45); } });
  const fogged = sheet(W, H, .5, g => { g.fillStyle = c([.95, .012, 230, .26], [.62, .03, 250, .1]); g.fillRect(0, 0, W, H); });
  // 밖에 내리는 비
  const shower = sheet(W, H, Math.min(1, s), g => { for (let i = 0; i < W * H / 6200; i++) { const x = r() * W, y = r() * H, l = 26 + r() * 70; for (const d of [0, -H]) { g.beginPath(); g.moveTo(x, y + d); g.lineTo(x - l * .05, y + d + l); g.lineWidth = .7 + r() * .9; g.strokeStyle = line(g, 0, y + d, 0, y + d + l, c([1, 0, 0, 0], [.86, .03, 240, 0]), c([1, 0, 0, .1 + r() * .34], [.86, .03, 240, .06 + r() * .17])); g.stroke(); } } });
  // 물방울 하나. 안에는 거리가 거꾸로 비친다
  const shape = (g, x, y, a, h, k) => { g.beginPath(); if (a < 2.2) { g.ellipse(x, y, a, h, 0, 0, TAU); return; } g.moveTo(x, y - h); g.bezierCurveTo(x + a * (.62 + k * .2), y - h, x + a * 1.02, y - h * .3, x + a, y + h * .2); g.bezierCurveTo(x + a * .97, y + h * .78, x + a * (.5 - k * .12), y + h, x, y + h); g.bezierCurveTo(x - a * (.6 + k * .1), y + h, x - a * 1.03, y + h * .7, x - a, y + h * (.16 + k * .2)); g.bezierCurveTo(x - a * .98, y - h * .42, x - a * (.6 - k * .15), y - h, x, y - h); g.closePath(); };
  const drop = (g, x, y, a, h, k = 0) => {
    if (a > 1.6) { g.save(); g.translate(.4, a * .16 + .5); shape(g, x, y, a * 1.03, h * 1.02, k); g.fillStyle = c([.32, .05, 245, .3], [.03, .02, 260, .55]); g.fill(); g.restore(); }
    g.save(); shape(g, x, y, a, h, k); g.clip(); const w = Math.min(W, 150 * U + a * 9), z = flip.c.width / W, sx = clamp(x - w / 2, 0, W - w); g.drawImage(flip.c, sx * z, 0, w * z, flip.c.height, x - a, y - h, a * 2, h * 2);
    g.fillStyle = line(g, 0, y - h, 0, y + h, c([.25, .05, 245, .5], [.04, .02, 262, .62]), [.35, c([.4, .05, 245, .14], [.1, .03, 262, .2])], [.72, c([1, 0, 0, .06], [.8, .04, 240, .06])], c([1, 0, 0, .66], [.88, .04, 235, .42])); g.fillRect(x - a, y - h, a * 2, h * 2); g.restore();
    if (a > 1.5) { g.beginPath(); g.ellipse(x - a * .34, y - h * .46, a * .2, h * .15, -.5, 0, TAU); g.fillStyle = col(1, 0, 0, night ? .82 : .95); g.fill(); shape(g, x, y, a, h, k); g.lineWidth = .6; g.strokeStyle = c([.3, .05, 245, .34], [.86, .04, 240, .2]); g.stroke(); }
  };
  const beads = sheet(W, H, s, g => { for (const [n, lo, hi] of [[W * H / 900, .7, 1.7], [W * H / 5200, 1.8, 3.6], [W * H / 13000, 4, 8.2]]) for (let i = 0; i < n; i++) { const a = lo + r() ** 1.6 * (hi - lo); drop(g, r() * W, r() * H, a * (.92 + r() * .2), a * (1 + r() * .28), r()); } });
  const bead = Array.from({ length: 5 }, (_, i) => sheet(16, 18, s, g => drop(g, 8, 9, 6.4, 7.2, i / 4)));
  const slides = Array.from({ length: wide ? 17 : 9 }, (_, i) => { const n = wide ? 17 : 9; return { x: (i + .2 + r() * .6) / n * W, P: 10 + r() * 15, o: r(), p: r() * TAU, q: r() * TAU, a: (3.6 + r() * 3.8) * (wide ? 1 : .9), L: 190 + r() * 330, w: Array.from({ length: 60 }, r) }; });
  const at = (d, y) => d.x + 4.4 * Math.sin(y * .019 + d.p) + 2.1 * Math.sin(y * .053 + d.q) + 1 * Math.sin(y * .131 + d.p * 2), M = .5, mask = canvas(W * M, H * M), mg = mask.getContext('2d');
  return { draw(g, t) {
    soft.put(g, -W * .02, -H * .02, 1.04); g.globalCompositeOperation = night ? 'lighter' : 'source-over'; for (const q of still) lamp(g, q.x, q.y, q.q, q.k, q.a * (.82 + .18 * Math.sin(t * q.v + q.p)));
    for (const q of cars) { const w = W * 1.4, x = ((q.o + t * q.v) % w + w) % w - W * .2, y = q.y + Math.sin(x * .01) * 2; lamp(g, x, y, q.q, q.k, q.a); lamp(g, x + q.gap, y, q.q, q.k, q.a); } g.globalCompositeOperation = 'source-over';
    const fall = t * 760 % H; g.globalAlpha = .9; shower.put(g, 0, fall - H); shower.put(g, 0, fall); g.globalAlpha = 1; fogged.put(g); beads.put(g);
    // 흘러내린 길은 물기가 닦여 밖이 더 또렷하다
    mg.setTransform(M, 0, 0, M, 0, 0); mg.globalCompositeOperation = 'source-over'; mg.clearRect(0, 0, W, H); mg.lineCap = 'round'; mg.lineJoin = 'round'; const heads = [];
    for (const d of slides) { let u = (t / d.P + d.o) % 1; u += .034 * Math.sin(u * TAU * 3 + d.p) - .034 * Math.sin(d.p); const y = -24 + u * (H + d.L + 60), top = y - d.L; heads.push([d, y, top]); mg.beginPath(); for (let v = Math.max(-10, top); v < Math.min(y, H + 10); v += 9) mg.lineTo(at(d, v), v); mg.lineTo(at(d, Math.min(y, H + 10)), Math.min(y, H + 10)); mg.lineWidth = d.a * 1.72; mg.strokeStyle = line(mg, 0, top, 0, y, 'rgb(0 0 0 / 0)', [.55, 'rgb(0 0 0 / .72)'], 'rgb(0 0 0 / 1)'); mg.stroke(); }
    mg.globalCompositeOperation = 'source-in'; clear.put(mg); g.drawImage(mask, 0, 0, W, H);
    for (const [d, y, top] of heads) { for (let i = 0, v = 8; i < 60 && v < Math.min(y - d.a * 2.2, H + 8); i++, v += 9 + d.w[i] * 22) { if (v < top) continue; const k = (v - top) / d.L, a = d.a * (.16 + .3 * d.w[(i * 7) % 60]) * Math.min(1, k * 1.7); bead[i % 5].put(g, at(d, v) - a + (d.w[(i * 3) % 60] - .5) * d.a * .7, v - a * 1.1, a / 6.4 * .8); } if (y < H + 20) drop(g, at(d, y), y, d.a, d.a * 1.34, .5); }
  } };
};
// 그림을 돌린다. ground는 또렷한 바탕, haze는 유리판 밑에만 보이는 흐린 바탕, front는 판 앞에 얹는 것(크리스마스의 눈)
const first = { lens: 4, garden: 10, dune: 20, eclipse: 8, xmas: 12, ink: 20, rain: 6 };
function start({ ground, haze, front, panes = () => [], theme, night, band = 76, still = false, at = first[theme], fps = 30, heed = true, rest = false, fine = 1.5 }) {
  const calm = matchMedia('(prefers-reduced-motion:reduce)'), g = ground.getContext('2d', { alpha: false }), z = haze?.getContext('2d'), f = front?.getContext('2d'), tiny = canvas(1, 1), q = tiny.getContext('2d');
  let W = 0, H = 0, s = 1, now, key = '', seen = !rest, id = 0, last = -1e9, begun = 0, held = null, resting = null, glass = [], lain = '', old = null, cost = 0, count = 0, less = 1, gap = 1000 / fps, before = 0, drew = 0, since = 0, tired = false, ready = false, warm = 0, open = false;
  const quiet = () => still || tired || held !== null || heed && calm.matches, time = () => held ?? (resting ? at : (performance.now() - begun) / 1000);
  const paint = t => {
    if (!now) return; if (ground.style.visibility) ground.style.visibility = ''; g.setTransform(s, 0, 0, s, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; now.draw(g, t);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.fillStyle = g.createPattern(grain(), 'repeat'); g.fillRect(0, 0, W, H);
    if (old) { const k = clamp((performance.now() - old.at) / 700); if (k < 1) { g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1 - ease(k); g.drawImage(old.c, 0, 0, ground.width, ground.height); g.globalAlpha = 1; } else old = null; }
    if (z) { q.imageSmoothingQuality = z.imageSmoothingQuality = 'high'; q.drawImage(ground, 0, 0, tiny.width, tiny.height); z.drawImage(tiny, 0, 0, haze.width, haze.height); }
  };
  // 느린 PC나 휴대폰에서는 먼저 조금 덜 또렷하게 그리고, 그래도 느리면 덜 자주 그리고, 그래도 못 버티면 멈춘다.
  // 그리라고 시키는 데 걸린 때(drew)만으로는 그래픽 칩이 밀린 것을 모르므로, 그린 다음 차례가 얼마나 늦게 왔는지도 본다
  const loop = ms => {
    id = requestAnimationFrame(loop); if (drew) { const late = Math.min(1000, ms - before - 34); if (ms - before < 5000) { cost += (Math.max(drew, late) - cost) * Math.max(.12, 1 / ++count); } drew = 0; }
    if (!seen || ms - last < gap - 3) return; if (!old && (count >= 24 || count > 3 && ms - since > 2500)) {
      if (cost > 13 && less > .5) { less -= .25; since = ms; count = cost = 0; build(); return; } if (cost > 160) { tired = true; run(); return; } gap = Math.max(1000 / fps, Math.min(250, cost * 2.6)); }
    last = before = ms; since ||= ms; const from = performance.now(); paint(time()); drew = Math.max(.01, performance.now() - from);
  };
  const run = () => {
    const r = quiet(); if (r !== resting) { if (r && resting === false) at = (performance.now() - begun) / 1000; if (!r) begun = performance.now() - at * 1000; resting = r; }
    cancelAnimationFrame(id); clearTimeout(warm); id = drew = 0; if (!r) { if (ready) id = requestAnimationFrame(loop); else { paint(at); warm = setTimeout(() => { ready = true; begun = performance.now() - at * 1000; run(); }, 700); } return; } paint(time()); if (rest) { now = null; key = ''; }
  };
  // 판의 자리만 바뀌었으면(답 창이 길어질 때처럼) 그림은 그대로 두고 흐린 그림의 모양과 판 위의 눈만 맞춘다
  function lay() {
    const next = [key, ...glass.flatMap(p => [p.x, p.y, p.w, p.h].map(Math.round))].join(); if (next === lain) return; lain = next;
    if (haze) haze.style.clipPath = glass.length ? `path("${glass.map(({ x, y, w, h, r }) => { r = Math.min(r, w / 2, h / 2); return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`; }).join('')}")` : 'inset(50%)';
    if (f && now?.front) { f.setTransform(s, 0, 0, s, 0, 0); f.clearRect(0, 0, W, H); now.front(f, glass); }
  }
  function build() {
    if (!open) return; // 그림을 짓는 동안 멈칫하므로 글이 먼저 보인 다음에 짓는다
    const w = ground.clientWidth, h = ground.clientHeight; if (!w || !h || !seen && !now && rest) return; W = w; H = h; s = Math.max(.75, Math.min(globalThis.devicePixelRatio || 1, w < 600 ? 2 : fine) * less);
    const box = ground.getBoundingClientRect(), k = box.width / w || 1; glass = panes().map(e => { const r = e.getBoundingClientRect(); return { x: (r.left - box.left) / k, y: (r.top - box.top) / k, w: r.width / k, h: r.height / k, r: parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0, e }; }).filter(r => r.w && r.h);
    const top = typeof band === 'function' ? band() : band, next = [theme, night, W, H, s, top].join(); if (next === key) { lay(); if (quiet() !== resting) run(); return; } key = next;
    now = scenes[theme]({ W, H, s, night, band: top });
    const size = (c, w, h) => { w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } };
    size(ground, W * s, H * s); if (haze) { size(haze, Math.ceil(W / 10), Math.ceil(H / 10)); size(tiny, Math.ceil(W / 26), Math.ceil(H / 26)); } if (front) size(front, now.front ? W * s : 1, now.front ? H * s : 1); lay(); if (ready && !quiet()) paint(time()); run(); // 크기를 바꾸면 까맣게 비므로 다음 차례를 기다리지 않는다
  }
  const size = new ResizeObserver(() => build()), sight = new IntersectionObserver(e => { seen = e.at(-1).isIntersecting; if (seen && rest && !key) build(); }), still_ = () => run(); size.observe(ground); sight.observe(ground); calm.addEventListener('change', still_);
  ground.style.visibility = 'hidden'; requestAnimationFrame(() => setTimeout(() => { open = true; build(); })); // 아직 비어 있는 그림은 까맣게 보인다
  return {
    set(next) {
      if (still && next.still === false) { tired = false; since = count = cost = 0; }
      if (next.theme !== undefined && next.theme !== theme || next.night !== undefined && next.night !== night) { if (quiet() || ground.width < 2) old = null; else { const c = canvas(ground.width, ground.height); c.getContext('2d').drawImage(ground, 0, 0); old = { c, at: performance.now() }; } }
      if (next.theme !== undefined && next.theme !== theme) { at = first[next.theme]; begun = performance.now() - at * 1000; } ({ theme = theme, night = night, still = still, band = band } = next); build();
    },
    hold(t) { held = t; run(); }, layout: build,
    stop() { cancelAnimationFrame(id); clearTimeout(warm); size.disconnect(); sight.disconnect(); calm.removeEventListener('change', still_); },
  };
}
globalThis.dualScenes = { start, names: Object.keys(scenes) };
})();
