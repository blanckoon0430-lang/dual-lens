// 두 AI가 답에서 짚은 자리를 지금 화면에서 찾아 번호를 띄운다. 그러느라 화면을 다시 읽지만 이 PC 안에서만 쓰고, 저장하거나 보내지 않는다.
// 화면을 넘기면 번호도 따라 움직이고, 마우스가 그 자리에 머물면 걷힌다. 있는지 확실하지 않으면 띄우지 않는다. 엉뚱한 곳을 누르게 하는 것보다 낫다.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, screen } from 'electron';
import { picture, read } from './eyes.js';
import './parts.js';
import './sight.js';
import '../extension/app/marks.js';

const HERE = path.dirname(fileURLToPath(import.meta.url)), WIN = process.platform === 'win32', STAY = 30000; // 마지막으로 짚은 뒤 이만큼 지나면 걷는다
const UNSEEN = WIN && Number(process.getSystemVersion().split('.')[2]) >= 19041; // 우리 창을 찍은 그림에서 뺄 수 있는 윈도우. 그보다 옛것에서는 창이 까맣게 찍힌다
export const SMALL = 640; // 그림에서 본 자리를 견줄 때 쓰는 그림의 너비

let now = null, rings = null, loaded = null; // now는 지금 짚고 있는 답, rings는 번호를 그리는 투명한 창

// 마우스가 그대로 지나가는 창이라 뒤에 있는 것을 바로 누를 수 있다. 도구 창이어야 크롬과 엣지가 가려졌다고 여겨 멈추지 않는다.
function open() {
  if (rings && !rings.isDestroyed()) return loaded;
  rings = new BrowserWindow({ ...(WIN && { type: 'toolbar' }), show: false, frame: false, thickFrame: false, transparent: true, hasShadow: false, focusable: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, webPreferences: { preload: path.join(HERE, 'preload.cjs'), backgroundThrottling: false, spellcheck: false } });
  rings.setAlwaysOnTop(true, 'screen-saver'); rings.setIgnoreMouseEvents(true); if (UNSEEN) rings.setContentProtection(true);
  rings.webContents.on('render-process-gone', () => hide(true));
  return loaded = rings.loadFile(path.join(HERE, 'rings.html'));
}
const shown = () => !!rings && !rings.isDestroyed() && rings.isVisible();
// 번호를 걷는다. 떠 있던 것이 있었으면 true. 답 창을 닫았으면(away) 창까지 없앤다.
export function hide(away) {
  const was = shown(); if (now) { clearInterval(now.clock); now.reader?.stop(); now = null; }
  if (was) rings.hide(); if (away && rings) { rings.destroy(); rings = null; } return was;
}

// job은 짚은 답이다. key는 그 답의 이름표, points는 짚은 자리, display는 모니터, panel은 답 창, clear는 번호를 띄우기 전에 그 자리를 알려 줄 함수다. 답 창이 가리고 있으면 비켜난다.
// old는 물었을 때의 화면으로, 그때 있던 것의 목록(things)과 창 목록(windows)과 줄인 그림(small)이 들어 있다. n은 사용자가 누른 번호다. 그 번호가(없으면 하나라도) 지금 화면에 있으면 true
export async function show(job, n = 0) {
  if (now?.key !== job.key || n) { hide(); const mine = now = { ...job, found: new Map(), told: new Map(), gone: new Set(), on: n, wait: 0 }; mine.clock = setInterval(() => tick(mine), 150); } else now.points = job.points; // told는 띄운 번호와 그때 마우스가 있던 자리, gone은 마우스가 다녀간 번호
  const mine = now; mine.until = Date.now() + STAY; await scan(mine); return n ? mine.found.has(n) : mine.found.size > 0;
}

// 답이 오는 동안 새로 짚은 것은, 찾던 것을 다 찾은 뒤에 한꺼번에 찾는다.
function scan(mine) {
  if (mine.next) return mine.next;
  const job = Promise.resolve(mine.work).then(() => { mine.next = null; return look(mine); }); mine.next = job; mine.work = job.catch(() => {}); return job;
}
// 이름을 아는 것은 이름과 자리로, 그림에서 본 자리는 그 둘레의 그림이 그대로인지로 찾는다. 다 읽지 못해 알 수 없는 것은 앞에서 찾은 대로 둔다.
async function look(mine) {
  if (now !== mine) return;
  const left = mine.points.filter(p => !p.twin && !mine.gone.has(p.n)), exact = left.filter(p => !p.rough), rough = left.filter(p => p.rough);
  const [names, places] = await Promise.all([exact.length ? find(mine, exact) : [], rough.length ? alike(mine, rough) : [], open()]); if (now !== mine) return;
  for (const [n, hit] of [...names, ...places]) if (hit) mine.found.set(n, hit); else mine.found.delete(n);
  mine.wait = Date.now() + 5000 * (left.every(p => mine.found.has(p.n)) ? 1 : 2); draw(mine);
}
// 짚은 것이 있던 자리부터 읽고, 다 찾으면 그만 읽는다. 번호마다 자리를, 그 창을 다 읽어도 없으면 null을 준다.
function find(mine, points) {
  return new Promise(done => {
    const parts = dualLensParts(mine.display.scaleFactor), out = new Map(), center = p => [Math.round((p.rect.x + p.rect.w / 2) * parts.size[0]), Math.round((p.rect.y + p.rect.h / 2) * parts.size[1])]; let over = false, first = null, soon = null;
    const end = () => { if (over) return; over = true; clearTimeout(late); clearTimeout(soon); mine.reader?.stop(); mine.reader = null; done(out); };
    const match = last => {
      soon = null; if (over) return; if (parts.size[0] < 2) return last ? end() : undefined;
      const hits = parts.seek(points.filter(p => !out.has(p.n)), mine.old);
      for (const p of points) if (!out.has(p.n)) { const hit = hits.get(p.n), sure = parts.done || parts.ready(...center(p)); if (hit && (hit.still || sure || last)) out.set(p.n, hit); else if (!hit && sure) out.set(p.n, null); }
      const next = points.find(p => !out.has(p.n)); if (!next || last) return end();
      if (next !== first) { first = next; const [x, y] = center(next); mine.reader?.at({ x, y }); }
    };
    const late = setTimeout(() => match(true), 4000);
    const reader = read(mine.display, mine.panel, lines => { if (over) return; for (const l of lines) try { parts.add(JSON.parse(l)); } catch { /* 끊긴 줄 */ } if (parts.done) match(true); else soon ||= setTimeout(match, 90); });
    if (over) reader.stop(); else mine.reader = reader;
  });
}
// 그림에서 본 자리(rough)는 이름이 없다. 그 둘레가 물었을 때의 그림과 닮았으면 아직 거기에 있는 것으로 본다. 답 창과 번호는 그 뒤를 볼 수 있게 빼고 찍는다.
async function alike(mine, points) {
  const old = mine.old.small, { panel } = mine; if (!old) return [];
  try {
    if (!UNSEEN && shown()) rings.hide(); if (WIN && !panel.isDestroyed()) panel.setContentProtection(true); await new Promise(r => setTimeout(r, 60));
    const shot = await picture(mine.display, SMALL), { width: W, height: H } = old.getSize(), a = old.toBitmap(), b = shot.resize({ width: W, height: H }).toBitmap(), light = (d, i) => d[i] * .11 + d[i + 1] * .59 + d[i + 2] * .3;
    return points.map(p => {
      const x0 = Math.max(0, Math.round(p.rect.x * W) - 30), x1 = Math.min(W, x0 + 60), y0 = Math.max(0, Math.round(p.rect.y * H) - 18), y1 = Math.min(H, y0 + 36), A = [], B = [];
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * W + x) * 4; A.push(light(a, i)); B.push(light(b, i)); }
      return [p.n, dualLensAlike(A, B) ? { rect: p.rect, rough: true } : null];
    });
  } catch { return []; } finally { if (WIN && !panel.isDestroyed()) panel.setContentProtection(false); }
}

// 테두리가 놓이는 자리(marks.js의 dualLensPoint와 같다)
const place = ({ rect, rough }, { bounds: b }) => { const more = rough ? Math.max(40, Math.min(72, b.width * .06)) / 2 : 5; return { x: b.x + rect.x * b.width - more, y: b.y + rect.y * b.height - more, w: rect.w * b.width + more * 2, h: rect.h * b.height + more * 2 }; };
function draw(mine) {
  const list = [...mine.found].filter(([n]) => !mine.gone.has(n)).map(([n, { rect, rough }]) => ({ n, rect, rough })), { display, panel } = mine, { bounds } = display, fresh = list.filter(p => !mine.told.has(p.n));
  if (!list.length) { if (shown()) rings.hide(); return; }
  if (fresh.length) mine.clear(list.map(p => place(p, display)), !!mine.on);
  for (const p of fresh) mine.told.set(p.n, screen.getCursorScreenPoint());
  const said = JSON.stringify(list); if (said === mine.said && shown()) return; mine.said = said;
  rings.webContents.send('point', list, mine.on, bounds); mine.on = 0;
  if (!shown()) { const all = { ...bounds, height: bounds.height - 1 }; rings.setBounds(all); rings.showInactive(); rings.setBounds(all); if (!panel.isDestroyed()) panel.moveTop(); } // 화면과 크기가 똑같으면 윈도우가 전체 화면 프로그램으로 여겨 작업 표시줄이 뒤로 가기도 한다
}
// 마우스가 짚은 자리에 머물면(지나가기만 한 것은 치지 않는다) 그 번호를 걷는다. 화면이 바뀌었을 수 있으면 다시 찾는다. 마우스를 움직였으면 조금 일찍, 번호 자리에 다녀갔으면 더 일찍 본다.
function tick(mine) {
  if (now !== mine) return; if (Date.now() > mine.until) return hide();
  const p = screen.getCursorScreenPoint(), sooner = ms => { mine.wait = Math.min(mine.wait, Date.now() + ms); }; if (mine.mouse && (p.x !== mine.mouse.x || p.y !== mine.mouse.y) && !mine.moved) { mine.moved = true; sooner(1500); } mine.mouse = p;
  const over = shown() && [...mine.found].find(([n, hit]) => { const r = place(hit, mine.display), from = mine.told.get(n); return from && !mine.gone.has(n) && (from.x !== p.x || from.y !== p.y) && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h; })?.[0];
  if (over && over === mine.over) { mine.gone.add(over); draw(mine); sooner(700); } mine.over = over;
  if (!mine.next && Date.now() > mine.wait && mine.points.some(p => !mine.gone.has(p.n))) { mine.wait = Infinity; mine.moved = false; scan(mine).catch(() => hide()); }
}
