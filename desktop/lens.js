// 단축키를 누른 순간의 화면 위에서 표시와 질문을 받는다. 그림과 글은 묻거나 저장할 때만 넘어간다.
// 캡처에서는 그림에 직접 표시하고 그림만 보낸다. 다이내믹에서는 마우스를 올린 버튼이나 글을 알아보고, 표시한 곳의 이름과 글도 함께 보낸다.
// 읽을 수 없는 프로그램에서는 그림에서 글 한 줄이나 아이콘을 찾아 테두리만 맞춘다(sight.js).
// 가리기를 켜면 표시하는 대신 누르거나 끈 곳이 가려진다. 가린 곳은 그림에서 칠하고, 거기에 있던 글도 보내지 않는다.
const $ = s => document.querySelector(s), img = $('#screen'), form = $('#form'), words = $('#words'), note = $('#note'), over = $('#over'), tag = $('#name'), tip = $('#tip');
const button = (icon, name, run, look = '') => { const b = document.createElement('button'), s = document.createElement('span'); b.type = 'button'; b.className = look; s.textContent = name; b.append(dualLensIcon(icon), s); b.addEventListener('click', run); return b; };
const quick = dualLensQuick(preset => send({ ask: true, preset }), () => program.send({ do: 'presets' })); words.before(quick.el);
const save = button('save', '저장', () => send({}), 'btn'), hand = button('code', '맡기기', () => send({ work: true, project: ways.project }), 'btn'), ask = button('ask', '묻기', () => send({ ask: true }), 'btn go'); $('#acts').append(save, hand, ask); hand.title = 'Ctrl+Enter';
const ways = dualLensWays(m => program.send({ do: 'choose', ...m })), open = () => form.querySelector(':popover-open'); $('#acts').before(ways.el, ways.where);
const flip = (box, all) => { box.append(...Object.values(all)); return k => { box.style.setProperty('--i', Object.keys(all).indexOf(k)); for (const [n, b] of Object.entries(all)) b.setAttribute('aria-pressed', n === k); }; };
const modes = flip($('#mode'), { capture: button('image', '캡처', () => turn('capture')), dynamic: button('pick', '다이내믹', () => turn('dynamic')) }), ties = flip($('#tie'), { follow: button('chat', '이어서', () => tie(true)), fresh: button('plus', '새 질문', () => tie(false)) });
const hide = button('hide', '가리기', () => veil(!marks.veiling), 'btn ico'); $('#mode').after(hide);
const marks = dualLensMarks(img, $('#marks'), place);
let moving = null, put = null, at = null, busy = false, holding = false; // put은 사용자가 질문 창을 직접 옮긴 자리, at은 지금 자리, holding은 보내기 전에 화면을 마저 읽기를 기다리는 중
let keys = { mode: 'Tab', hide: 'Alt+X' }, following = false, covered = ''; // following이면 답 창에 있는 답에 이어서 묻는다. covered는 parts에 마지막으로 알려 준 가린 곳
let mode = 'dynamic', parts = dualLensParts(), shot = 0, mouse = null, hot = null; // hot은 마우스 아래에 있는 것
let sight = null, since = 0, due = 0; // sight는 그림에서 덩어리를 찾는 것(처음 쓸 때 만든다), since는 읽기 시작한 때, due는 마우스 자리를 알리려고 맞춰 둔 시계

/* ---------- 질문 창 ---------- */

// 질문 창은 마지막 표시를 따라다니고, 끌어서 표시하는 동안에는 숨는다. 표시하고 손을 뗀 자리 아래에 묻기 버튼이 오게 한다.
const AWAY = 56; // 표시와 질문 창 사이. 바로 옆에 붙은 버튼이나 칸도 이어서 표시할 수 있게 띄운다
function place(drawing, stay) {
  form.hidden = drawing; if (drawing) return;
  cover(); caption(); const w = form.offsetWidth, h = form.offsetHeight, inside = p => ({ x: Math.min(Math.max(14, p.x), innerWidth - w - 14), y: Math.min(Math.max(14, p.y), innerHeight - h - 14) });
  at = inside(put || (marks.count ? dualLensBeside(marks, w, h, { gap: AWAY, hand: w - ask.offsetWidth / 2 - 8, stay: stay && at, inside }) : { x: (innerWidth - w) / 2, y: innerHeight - h - 60 }));
  Object.assign(form.style, { left: `${at.x}px`, top: `${at.y}px` });
  if (!open()) words.focus();
}
// 그림을 화면과 한 픽셀씩 맞춘다. 조금이라도 늘리거나 줄이면 글자가 흐려진다.
function fit() {
  const w = img.naturalWidth / devicePixelRatio, h = img.naturalHeight / devicePixelRatio, same = Math.abs(w - innerWidth) < 2 && Math.abs(h - innerHeight) < 2;
  img.style.width = same ? `${w}px` : ''; img.style.height = same ? `${h}px` : '';
}
const tell = (text, bad) => { note.textContent = text; note.hidden = !text; note.classList.toggle('bad', !!bad); };

/* ---------- 캡처와 다이내믹 ---------- */

// 답 창을 띄워 둔 채로 단축키를 눌렀으면, 새로 찍은 화면으로 그 답에 이어서 물을 수 있다. 저장은 새 질문에만 있다.
function tie(on) { following = on; ties(on ? 'follow' : 'fresh'); save.hidden = on; words.placeholder = on ? '이어서 질문 (비우면 다음에 할 일을 물어봐요)' : '질문 (비우면 설명을 부탁해요)'; }
function veil(on) { marks.veil(on); hide.setAttribute('aria-pressed', on); document.body.classList.toggle('veiling', on); hover(); if (!form.hidden) place(false, true); }
// 가린 곳에 있던 이름과 글을 쓰지 않게 한다.
function cover() { const list = marks.veils.map(real), now = JSON.stringify(list); if (now !== covered) { covered = now; parts.cover(list); } }
const hidden = p => marks.veils.some(v => p.x >= v.x && p.x < v.x + v.w && p.y >= v.y && p.y < v.y + v.h);

function turn(next, quiet) {
  mode = next; modes(mode);
  $('#sends').textContent = mode === 'dynamic' ? '보내면 화면 전체 그림과 글이 Claude와 GPT로 가요' : '보내면 화면 전체 그림이 Claude와 GPT로 가요';
  if (!quiet) { since = performance.now(); program.send({ do: 'mode', mode, ...pointer() }); hover(); place(false); }
}
// 화면의 크기(px)와 구성요소의 자리(실제 픽셀) 사이를 오간다.
const ratio = () => parts.size[0] / innerWidth;
const real = m => { const k = ratio(); return { x0: m.x * k, y0: m.y * k, x1: (m.x + m.w) * k, y1: (m.y + m.h) * k }; };
const around = n => { const k = ratio(), r = parts.bounds(n), x = Math.max(0, r.x0 / k), y = Math.max(0, r.y0 / k); return { x, y, w: Math.min(innerWidth, r.x1 / k) - x, h: Math.min(innerHeight, r.y1 / k) - y }; };

const pointer = () => mouse && parts.size[0] > 1 ? { x: Math.round(mouse.x * ratio()), y: Math.round(mouse.y * ratio()) } : {};
// 그림에서 그 자리에 있는 덩어리를 찾는다. 묶음(box) 안을 가리켰으면 그 안에 든 것만 받는다.
function block(p, box) {
  if (!sight) { const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }); c.width = innerWidth; c.height = innerHeight; g.drawImage(img, 0, 0, c.width, c.height); sight = dualLensSight(g.getImageData(0, 0, c.width, c.height)); }
  const r = sight(p.x, p.y); return r && (!box || (r.at.x > box.x && r.at.x < box.x + box.w && r.at.y > box.y && r.at.y < box.y + box.h && r.w * r.h < box.w * box.h / 2)) ? r : null;
}
// 그 자리에 있는 것. 이름을 아는 것이면 part가 있고, 그림에서 찾은 것이면 자리만 있다. 그때 within은 그것이 든 묶음이다.
function under(p) {
  const at = q => parts.at(q.x * ratio(), q.y * ratio()), n = at(p), box = n && around(n); if (n && !parts.loose(n)) return { ...box, part: n };
  const r = parts.ready(p.x * ratio(), p.y * ratio()) || performance.now() - since > 700 ? block(p, box) : null; // 읽는 중이면 이름을 알 수 있을지도 몰라서 잠깐 기다린다
  const m = r && at(r.at); if (m && !parts.loose(m)) return { ...around(m), part: m }; // 조금 비켜서 가리켰을 뿐이면 그 옆에 있는 것이다
  return r ? { x: r.x, y: r.y, w: r.w, h: r.h, part: null, within: n } : n && { ...box, part: n };
}
const pick = p => { const n = under(p); return n && !(marks.veiling && n.w * n.h > innerWidth * innerHeight * .1) ? n : null; }; // 가릴 때는 넓은 묶음을 고르지 않는다. 빈 곳을 지날 때마다 화면이 어두워지고, 잘못 누르면 다 가려진다
const same = (a, b) => ['x', 'y', 'w', 'h'].every(k => a[k] === b[k]), marked = r => marks.all.some(m => m.known && same(m, r)); // 창을 다시 읽으면 같은 버튼도 새로 만들어져서 자리로 견준다

// 마우스 아래에 있는 것에 테두리를 두르고 이름을 띄운다. 위쪽 안내는 마우스가 가까이 오면 비켜서, 그 뒤에 있는 것에도 표시할 수 있게 한다.
function hover() {
  const t = tip.getBoundingClientRect(); tip.classList.toggle('aside', !!mouse && mouse.x > t.left - 8 && mouse.x < t.right + 8 && mouse.y > t.top - 8 && mouse.y < t.bottom + 8);
  const free = mode === 'dynamic' && mouse && !busy && !marks.drawing && !moving && !open();
  hot = free && !hidden(mouse) ? pick(mouse) : null; over.hidden = tag.hidden = !hot || (marked(hot) && !marks.veiling);
  $('#guide').textContent = marks.veiling ? '가릴 곳을 누르거나 끌어 주세요' : mode === 'capture' ? '물어볼 곳을 누르거나 끌어서 표시하세요' : !parts.done && !parts.count ? '화면의 버튼과 글을 읽고 있어요' : free && !hot && parts.blind(mouse.x * ratio(), mouse.y * ratio()) ? '여기 있는 버튼과 글은 읽을 수 없어요. 끌어서 표시하세요' : '버튼이나 글을 누르거나 끌어서 표시하세요';
  if (over.hidden) return;
  const x = Math.max(0, hot.x - 3), y = Math.max(0, hot.y - 3), r = { x, y, w: Math.min(innerWidth, hot.x + hot.w + 3) - x, h: Math.min(innerHeight, hot.y + hot.h + 3) - y }; Object.assign(over.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
  tag.textContent = hot.part ? parts.name(hot.part) : '이 부분'; Object.assign(tag.style, { left: `${Math.max(6, Math.min(r.x, innerWidth - tag.offsetWidth - 6))}px`, top: `${r.y > 36 ? r.y - 30 : Math.min(r.y + r.h + 4, innerHeight - 32)}px` });
}
// 다 읽기 전에 누른 표시는, 읽는 대로 누른 자리에 있는 것에 다시 맞춘다.
function settle() {
  let moved = false;
  for (const m of [...marks.all]) {
    const n = m.spot && under(m.spot); if (!n || (n.part === m.part && same(n, m))) continue;
    const twin = marks.all.find(o => o !== m && o.known && same(o, n)); moved = true;
    if (twin) marks.all.splice(marks.all.indexOf(m), 1); else Object.assign(m, n, { known: true });
  }
  if (moved) marks.draw();
}
// 표시한 것을 부르는 말. 질문 칸 위에 보이고, 다이내믹에서는 AI에게 넘기는 이름이 된다.
const what = m => m.part ? [m.part] : m.known ? [] : parts.inside(real(m));
function names() {
  const known = mode === 'dynamic' ? marks.all.map(what).filter(n => n.length === 1).map(n => parts.name(n[0])) : [], rest = marks.count - known.length;
  return known.length ? [...new Set(known)].join(', ') + (rest ? ` 외 ${rest}곳` : '') : '';
}
const caption = () => { $('#what').textContent = !marks.count ? '화면 전체' : names() || (marks.count > 1 ? `표시한 곳 ${marks.count}개` : '표시한 곳'); };
// 표시마다 무엇인지 적고, 첫 표시를 둘러싼 글을 붙인다. 캡처에서는 아무것도 붙이지 않는다.
function about() {
  if (mode !== 'dynamic' || !marks.count || !parts.count) return {};
  const found = marks.all.map(what), lines = found.map((n, i) => `${marks.count > 1 ? `${i + 1}. ` : ''}${n.length === 1 ? parts.tell(n[0]) : n.length ? `여러 개를 함께 표시한 곳. 안에 있는 것:\n${parts.list(n)}` : marks.all[i].within ? `${parts.name(marks.all[i].within)} 안에 있는 한 곳. 이름은 읽지 못했다` : '이름을 알 수 없는 곳'}`);
  const first = marks.all[0], n = first.part || first.within || parts.near(real(first));
  const label = names();
  return { label: label.length > 80 ? `${label.slice(0, 79)}…` : label, about: found.some(n => n.length) || marks.all.some(m => m.within) ? lines.join('\n') : '', nearby: n ? parts.around(n) : '', title: parts.title(real(first)) };
}

/* ---------- 마우스와 자판 ---------- */

const ours = e => form.contains(e.target);
addEventListener('pointerdown', e => {
  if (e.button || busy || e.target.closest('.gone')) return;
  if (open() && !e.target.closest('button,textarea,[popover]')) { e.preventDefault(); return; } // 고르던 판을 닫으려고 누른 것이다
  if (ours(e)) { if (!e.target.closest('button,textarea,[popover]')) { e.preventDefault(); moving = { x: e.clientX - form.offsetLeft, y: e.clientY - form.offsetTop }; } return; }
  e.preventDefault(); marks.down(e);
});
addEventListener('pointermove', e => {
  mouse = ours(e) || e.target.closest?.('.gone') || e.pointerType === 'touch' ? null : { x: e.clientX, y: e.clientY };
  if (moving) { put = { x: e.clientX - moving.x, y: e.clientY - moving.y }; place(); } else marks.move(e);
  hover(); if (mode === 'dynamic' && !parts.done) due ||= setTimeout(() => { due = 0; const p = pointer(); if ('x' in p && !parts.done) program.send({ do: 'point', ...p }); }, 80); // 다 읽기 전이면 마우스가 있는 곳부터 읽게 한다
});
addEventListener('pointerup', e => {
  if (moving) { moving = null; return; }
  if (!busy && !ours(e)) put = null; // 표시를 새로 하면 질문 창이 다시 따라간다
  marks.move(e); if (!marks.pressed) return;
  const spot = mode === 'dynamic' && !marks.dragged ? marks.pressed : null, n = spot && pick(spot);
  if (marks.veiling) { if (spot && hidden(spot)) marks.cancel(); else marks.up(e, n && { x: Math.max(0, n.x - 3), y: Math.max(0, n.y - 3), w: n.w + 6, h: n.h + 6 }); } // 글자 끝이 삐져나오지 않게 조금 넉넉히 가린다
  else if (n && marked(n)) marks.cancel(); else { marks.up(e, n && { ...n, known: true }); marks.last.spot = spot; }
  hover();
});
addEventListener('pointercancel', () => { moving = null; marks.cancel(); hover(); });
document.documentElement.addEventListener('pointerleave', () => { mouse = null; hover(); });
addEventListener('keydown', e => {
  const typing = e.isComposing || e.keyCode === 229, k = dualLensKey(e); if (holding && e.key === 'Escape') { holding = false; program.send({ do: 'close' }); } // 아직 보내지 않았으니 그만둘 수 있다
  if (busy || (typing && !e.ctrlKey && !e.altKey)) return; // 한글을 조합하는 데 쓰인 글쇠
  if (e.key === 'Escape') { if (open()) return; if (marks.veiling) veil(false); else program.send({ do: 'close' }); return; }
  // 글을 적다가도 바로 바꾼다. Tab이면 버튼으로 가려고 Shift와 함께 누른다. 버튼에 가 있을 때는 평소처럼 옮겨 다닌다.
  if (k === keys.mode ? k === 'Tab' && document.activeElement.closest('button') : k !== keys.hide && !quick.has(k)) return;
  e.preventDefault(); if (e.repeat) return;
  if (k === keys.mode) turn(mode === 'dynamic' ? 'capture' : 'dynamic'); else if (k === keys.hide) veil(!marks.veiling); else quick.press(k);
});
words.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); (e.ctrlKey ? hand : ask).click(); } });
form.addEventListener('toggle', () => { if (!open()) { words.focus(); hover(); } }, true); // 고르고 나면 이어서 적을 수 있게 한다
new ResizeObserver(() => { if (!form.hidden) place(false, true); }).observe(form); // 글이 길어져 창이 자라도 화면 안에 머문다. 표시를 가리게 될 때만 자리를 옮긴다

/* ---------- 프로그램과 주고받기 ---------- */

const rest = ms => new Promise(done => setTimeout(done, ms)), lock = on => { busy = on; for (const b of [...form.querySelectorAll('.head button'), save, hand, ask]) b.disabled = on; quick.busy(on); };
// 적지 않고 물으면 표시한 곳을(이어서 물을 때는 다음에 할 일을) 설명해 달라는 말이 된다(helper/server.js의 BLANK). preset이 있으면 거기에 정해 둔 질문이다.
async function send(more) {
  const text = words.value.trim(); if (busy) return;
  if (!text && !more.ask) { tell(more.work ? '맡길 일을 적어 주세요.' : '남길 말을 적어 주세요.', true); words.focus(); return; }
  lock(true); tell(''); hover(); const dynamic = mode === 'dynamic', count = marks.count, veils = marks.veils.length;
  // 막 켠 참이면 화면의 버튼과 글을 마저 읽게 잠깐 기다린다. 두 AI가 짚을 수 있는 것이 는다. 그사이 닫으면 보내지 않는다.
  const late = setTimeout(() => tell('화면을 읽고 있어요.'), 400); holding = true; while (holding && dynamic && !parts.done && performance.now() - since < 2500) await rest(50);
  clearTimeout(late); if (!holding) return lock(false); holding = false;
  cover(); const { x, y, w, h } = marks.last || {}, near = count ? { x, y, w, h } : null, spot = near && real(near), said = about();
  if (veils) { if (dynamic && parts.done && parts.count) said.title = parts.title(count ? real(marks.all[0]) : null); else delete said.title; } // 가린 글이 창 제목에 있는지 알 수 없으면 제목을 적지 않는다. 프로그램이 이름만 남기고 뗀다
  const r = await program.send({ do: 'note', ...more, text, follow: following, count, near, hidden: veils, things: dynamic ? parts.things(spot && [(spot.x0 + spot.x1) / 2, (spot.y0 + spot.y1) / 2]) : [], ...said, ...marks.out() });
  if (r.error) tell(r.error, true); else if (!more.ask && !more.work) { tell('저장했어요.'); await rest(700); await program.send({ do: 'close' }); }
  lock(false);
}

program.onShot(async (image, now, picks, follow) => {
  dualLensWear(document.documentElement, picks.look);
  URL.revokeObjectURL(img.src); marks.clear(); moving = put = mouse = sight = null; holding = false; since = performance.now(); words.value = ''; tell(''); open()?.hidePopover(); ways.set(picks); quick.set(picks.presets); turn(now, true); veil(false);
  keys = picks.keys; for (const e of document.querySelectorAll('[data-key]')) e.textContent = dualLensSay(keys[e.dataset.key]); hide.dataset.tip = `가리기 ${dualLensSay(keys.hide)}`; $('#tie').hidden = !follow; tie(!!follow);
  img.src = URL.createObjectURL(new Blob([image], { type: 'image/jpeg' })); await Promise.race([img.decode().catch(() => {}), new Promise(done => setTimeout(done, 600))]); // 그림이 늦게 풀려도 질문 창은 띄운다
  fit(); marks.draw(); await program.send({ do: 'ready' }); fit(); marks.draw();
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  program.send({ do: 'drawn' }); setTimeout(hover, 750); // 아직도 읽는 중이면 그림에서라도 찾는다
});
// 구성요소는 그림보다 먼저 오기도 하고, 질문 창이 뜬 뒤에도 조금씩 더 온다.
program.onParts((from, lines) => {
  if (from.id < shot) return; // 앞 화면을 읽던 것이 늦게 보낸 것
  if (from.id !== shot) { shot = from.id; parts = dualLensParts(from.scale); covered = ''; }
  for (const l of lines) try { parts.add(JSON.parse(l)); } catch { /* 끊긴 줄 */ }
  cover(); if (mode === 'dynamic') settle(); hover(); caption();
});
addEventListener('resize', () => { fit(); marks.draw(); hover(); });
