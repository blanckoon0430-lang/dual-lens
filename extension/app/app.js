// 프로그램의 대시보드와 답 창, 휴대폰과 갤럭시 앱, 브라우저 확장의 옆 패널이 함께 쓰는 화면.
import { MARKS, behind, keysOf, unmark, whole } from './point.js';

const EXT = location.protocol === 'chrome-extension:';
const BASE = EXT ? 'http://127.0.0.1:47317' : '';
if (EXT) fetch('/manifest.json').then(r => r.json()).then(m => { if (m.version !== chrome.runtime.getManifest().version) chrome.runtime.reload(); }).catch(() => {}); // 업데이트한 뒤 처음 열렸으면 확장을 다시 켠다(bg.js)
const PHONE = !EXT && !/^(127\.0\.0\.1|localhost)$/.test(location.hostname);
const APP = globalThis.phoneApp || null; // 갤럭시 앱 안에서만 있다. 앱이 하는 일은 android/의 Screen.java에 있다
const LENS = !!APP && location.search === '?lens'; // 갤럭시에서 보던 화면 위에 뜨는 질문과 답
const PANEL = LENS || (!EXT && !PHONE && location.search === '?panel'); // PC에서 질문하면 화면 위에 뜨는 답 창
const ANDROID = PHONE && !APP && /Android/.test(navigator.userAgent);
const WHO = { claude: 'Claude', gpt: 'GPT' };
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'files') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(x => x != null && x !== false));
  return e;
}
let toastTimer; const toast = text => { const t = $('#toast'); t.textContent = text; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200); };
async function copy(text) {
  try { await navigator.clipboard.writeText(text); } catch { const a = h('textarea', { value: text, style: 'position:fixed;opacity:0' }); document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); }
  toast('복사했어요.');
}

// PC에서는 엔터로 보내고 Shift+엔터로 줄을 바꾼다. 휴대폰 자판의 엔터는 줄바꿈이다. 한글을 조합하는 중의 엔터는 보내지 않는다.
const enter = e => { if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229 || PHONE) return false; e.preventDefault(); return true; };

/* ---------- 도우미와 말하기 ---------- */

let token = APP?.token() || null; if (!APP) try { token = localStorage.getItem('dl-token'); } catch { /* 저장이 막힌 브라우저 */ }
const keep = t => { token = t; try { t ? localStorage.setItem('dl-token', t) : localStorage.removeItem('dl-token'); } catch { /* 이번만 쓴다 */ } };
class Problem extends Error { constructor(status, body) { super(body?.error || 'PC의 Ambilens와 연결하지 못했어요.'); this.status = status; this.body = body; } }

async function raw(method, path, body) { // 파일(Blob)은 그대로 보낸다. 문서를 저장하는 일은 창을 닫아도 끝까지 간다
  const file = body instanceof Blob, said = file ? body : body && JSON.stringify(body);
  let r; try { r = await fetch(BASE + path, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': file ? 'application/octet-stream' : 'application/json' } : {}) }, body: said, keepalive: path === '/api/doc' && !!said && said.length < 20000 }); } catch { throw new Problem(0); }
  if (!r.ok) throw new Problem(r.status, await r.json().catch(() => null));
  return r;
}
const hello = async () => { keep(null); keep((await (await raw('POST', '/api/hello', {})).json()).token); }; // 이 PC에서는 열쇠를 스스로 받는다
async function call(method, path, body) {
  if (!token && !PHONE) await hello();
  try { return await raw(method, path, body); } catch (e) {
    if (e.status !== 401 || PHONE) throw e;
    await hello(); return raw(method, path, body);
  }
}
const get = async path => (await call('GET', path)).json();
const post = async (path, body = {}) => (await call('POST', path, body)).json(), sendFile = post;
const act = (button, fn) => async e => { e?.preventDefault(); const b = button || e.currentTarget; b.disabled = true; try { await fn(); } catch (x) { toast(x.message); } finally { b.disabled = false; } };

/* ---------- 버튼과 스위치. 이름은 동작만 짧게, 나란한 것끼리 같은 너비, 되도록 오른쪽 ---------- */

const face = (b, pic, name) => { b.replaceChildren(dualLensIcon(pic), h('span', null, name)); return b; };
const key = (pic, name, run, look = '') => face(h('button', { class: `btn ${look}`, type: 'button', onclick: run }), pic, name);
const btn = (pic, name, run, look) => key(pic, name, act(null, run), look);
const way = (pic, name, href, look = '') => face(h('a', { class: `btn ${look}`, href, ...(/^http/.test(href) ? { target: '_blank', rel: 'noreferrer noopener' } : {}) }), pic, name);
const tool = (pic, name, run, look = '') => btn(pic, name, run, `ico ${look}`); // 정사각형 아이콘 버튼. 이름은 마우스를 올리면 뜬다(tips.js)
const acts = (...kids) => h('div', { class: 'acts' }, kids);
const bar = (left, ...kids) => h('div', { class: 'bar' }, left, acts(kids));
// 묶음 안의 한 줄. 왼쪽은 이름과 설명, 오른쪽은 할 수 있는 일
const row = (name, note, ...right) => h('div', { class: 'row' }, h('div', null, name && h('b', null, name), note && (note.nodeType ? note : h('p', { class: 'small' }, note))), right);
// 같은 화면 안에서 바꿀 때 쓰는 스위치. 고른 칸으로 판이 미끄러진다. list는 [열쇠, 아이콘, 이름]
function flip(label, list, now, run) {
  const el = h('div', { class: 'flip', role: 'group', 'aria-label': label, style: `--n:${list.length}` }, list.map(([k, pic, name]) => h('button', { type: 'button', 'data-k': k, onclick: () => { el.to(k); run(k); } }, pic && dualLensIcon(pic), h('span', null, name))));
  el.to = k => { el.style.setProperty('--i', list.findIndex(x => x[0] === k)); for (const b of el.children) b.setAttribute('aria-pressed', String(b.dataset.k === k)); };
  el.to(now); return el;
}
// 켜고 끄는 스위치. 바꾸지 못하면 제자리로 돌아온다.
function toggle(label, on, run) {
  const el = h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-label': label, 'aria-checked': String(!!on), onclick: async () => {
    const next = el.getAttribute('aria-checked') !== 'true'; el.setAttribute('aria-checked', String(next)); el.disabled = true;
    try { await run(next); } catch (e) { el.setAttribute('aria-checked', String(!next)); toast(e.message); } finally { el.disabled = false; }
  } }); return el;
}
// 되돌리기 번거로운 일은 같은 자리를 한 번 더 눌러야 한다.
function sure(pic, name, run, look) {
  let armed = 0; const rest = () => { clearTimeout(armed); armed = 0; b.classList.remove('warn'); face(b, pic, name); };
  const b = btn(pic, name, async () => { if (armed) { rest(); return run(); } b.classList.add('warn'); face(b, 'check', '확인'); armed = setTimeout(rest, 4000); if (look) dualLensTip(b, `한 번 더 누르면 ${name}`); }, look); return b;
}
const keys = text => h('span', { class: 'keys' }, text.split('+').map(k => ({ Control: 'Ctrl', Super: 'Win' })[k] || k).join(' + '));

/* ---------- 테마. 색은 모든 화면이 따라가고, 움직이는 그림은 대시보드와 답 창과 휴대폰에 나온다 ---------- */

const system = matchMedia('(prefers-color-scheme:dark)'); let worn = null, play = null, tall = [0, 0]; // play는 돌고 있는 그림(scenes.js), tall은 그림을 그릴 너비와 높이
const solid = name => { const g = h('canvas').getContext('2d'); const probe = h('i', { style: `color:var(${name})` }); document.body.append(probe); g.fillStyle = getComputedStyle(probe).color; probe.remove(); g.fillRect(0, 0, 1, 1); return `#${[...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('')}`; }; // 휴대폰의 아래 줄에 칠할 색
function wear(look = worn) {
  if (!look) return; worn = look; try { localStorage.setItem('dl-look', JSON.stringify(look)); } catch { /* 이번만 쓴다 */ }
  const night = dualLensWear(document.documentElement, look), paper = dualLensThemes[look.theme]?.[night ? 2 : 1]; $('meta[name=theme-color]').content = paper;
  APP?.wear?.(JSON.stringify(look), night, LENS ? solid('--sheet') : paper); view?.dress?.(); if (LENS) return;
  const now = { theme: look.theme, night, still: !look.moves }, [ground, haze, front] = $$('body>canvas');
  if (play) play.set(now); else {
    play = dualScenes.start({ ...now, ground, haze, front, band: () => $('#body').getBoundingClientRect().top - ground.getBoundingClientRect().top, panes: () => $$('.pane,.plate').filter(e => e.checkVisibility()) });
    const lay = new ResizeObserver(() => play.layout()); for (const e of $$('.pane,.plate')) lay.observe(e);
  }
}
const last = () => { if (!worn) wear(dualLensWorn); }; // PC에 닿기 전에는 고른 테마를 모르니 지난번 테마로 그린다
// 답 창이 답을 따라 길어지거나 휴대폰에서 자판이 올라와도 그림은 다시 그리지 않게, 가장 컸던 높이로 둔다
const room = () => { if (!PANEL && !PHONE) return; tall = [innerWidth, Math.max(innerHeight, PANEL ? 560 : 0, tall[0] === innerWidth ? tall[1] : 0)]; document.body.style.setProperty('--tall', `${tall[1]}px`); };
room(); addEventListener('resize', room); system.addEventListener('change', () => wear());

/* ---------- 지금 상태 ---------- */

let state = null, threads = [], rev = 0, view = null, drawing = 0;
const route = () => { const s = decodeURIComponent(location.hash.slice(1)); return s.startsWith('t:') ? { name: 'thread', id: s.slice(2) } : s.startsWith('d:') ? { name: 'doc', id: s.slice(2) } : s === 'presets' ? { name: 'context', tab: s } : { name: ['new', 'context', 'settings', 'side', 'docs', 'trash'].includes(s) ? s : LENS ? 'lens' : 'list' }; };
const papery = () => ['docs', 'doc', 'trash'].includes(route().name); let docs = null; // 문서 화면(docs.js). 이 파일이 다 읽힌 뒤에 불러온다(boot)
const go = hash => { if (location.hash === `#${hash}`) draw(); else location.hash = hash; };
const hostOf = t => { try { return new URL(t.url).host || t.site; } catch { return t.site; } };
const nameOf = t => t.title || (t.url ? hostOf(t) : { photo: '캡처', screen: 'PC 화면', phone: '휴대폰 화면' }[t.kind] || '글');
const link = id => `#t:${encodeURIComponent(id)}`;

const ago = at => {
  const d = new Date(at), s = (Date.now() - d) / 1000, two = n => String(n).padStart(2, '0');
  if (s < 60) return '방금'; if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  return d.toDateString() === new Date().toDateString() ? `오늘 ${two(d.getHours())}:${two(d.getMinutes())}` : `${d.getMonth() + 1}월 ${d.getDate()}일`;
};
const spent = ms => { const s = Math.max(1, Math.round(ms / 1000)); return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`; };
// 답할 때 고른 것. 고르지 않은 것은 적지 않는다. 고른 모델을 쓸 수 없어서 다른 모델이 답했으면 둘 다 적는다.
const how = w => w ? [dualLensLevels[w.effort], (w.got ? `${w.model} 대신 ${w.got}` : w.model || '').replace(/^gpt-/i, ''), w.prompt].filter(Boolean) : [];
const progress = t => {
  if (!t.states) return '저장함';
  const s = Object.entries(t.states).filter(([, x]) => x !== 'idle');
  if (t.work === 'run' || s.some(([, x]) => x === 'waiting' || x === 'running')) return '작업 중';
  const left = { ready: '적용 전', split: '확인 필요', unchecked: '확인 필요', error: '끝내지 못함', stopped: '멈춤' }[t.work]; if (left) return left;
  const miss = s.filter(([, x]) => x !== 'done').map(([w]) => WHO[w]);
  return miss.length ? `${miss.join(', ')} 답 없음` : '';
};
// 두 AI의 상태를 겹친 렌즈 두 개로 그린다. 왼쪽이 Claude, 오른쪽이 GPT이고 답이 오면 채워진다.
function lenses(states) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); for (const [k, v] of Object.entries({ viewBox: '0 0 27 18', class: 'duo', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  Object.keys(WHO).forEach((w, i) => { const c = document.createElementNS(NS, 'circle'); for (const [k, v] of Object.entries({ cx: 9 + i * 9, cy: 9, r: 8, class: states?.[w] || 'none' })) c.setAttribute(k, v); svg.append(c); }); return svg;
}

/* ---------- 목록 ---------- */

const find = h('input', { type: 'search', id: 'find', placeholder: '주석 찾기', 'aria-label': '주석 찾기', oninput: () => drawItems() });
const items = h('ul', { class: 'items' }), empty = h('div', { class: 'none' });
$('#list').append(h('div', { class: 'find' }, find), items, empty);
function drawItems() {
  const word = find.value.trim().toLowerCase(), now = route().id;
  const show = threads.filter(t => !word || `${t.text} ${t.last} ${t.title} ${t.site} ${t.target?.label || ''}`.toLowerCase().includes(word));
  const paper = papery(); if (docs) docs.tree.hidden = !paper; $('#list').setAttribute('aria-label', paper ? '문서 목록' : '주석 목록'); items.hidden = empty.hidden = paper;
  find.parentElement.hidden = paper || (threads.length < 6 && !word);
  items.replaceChildren(...show.map(t => h('li', null, h('a', { href: link(t.id), 'aria-current': t.id === now && 'page' }, h('span', null, h('b', null, t.text), lenses(t.states)), h('span', null, h('span', { class: 'small' }, nameOf(t)), h('span', { class: 'small when' }, progress(t) || [h('span', { class: 'sr' }, '답 도착 '), ago(t.at)]))))));
  empty.replaceChildren(...(show.length ? [] : word ? [h('p', null, '찾는 주석이 없어요.')] : [h('h2', null, '아직 주석이 없어요'),
    h('p', { class: 'small' }, PHONE ? '캡처나 사이트 주소에 표시해서 둘에게 물어보세요.' : state?.hotkey ? '어디서든 단축키를 누르면 지금 보이는 화면에 물어볼 수 있어요.' : '캡처를 붙여넣거나 사이트 주소를 넣어 물어보세요.'), !PHONE && state?.hotkey && keys(state.hotkey), acts(way('plus', '질문', '#new', 'go'))].filter(Boolean)));
}

/* ---------- 답 꾸미기. 글자는 모두 글자로만 넣는다 ---------- */

// 답에서 화면의 한 곳을 짚은 표시([[12]])는 spot이 만든 번호로 바꾼다. 어디인지 모르는 것은 뺀다.
const PARTS = new RegExp(String.raw`\`([^\`]+)\`|\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>)[\]]+)| ?${MARKS.source}`, 'g');
function inline(text, spot) {
  const out = [], re = new RegExp(PARTS); let at = 0, m;
  while ((m = re.exec(text))) {
    let word = text.slice(at, m.index); const dots = m[6] ? keysOf(m[6]).map(k => spot?.(k)).filter(Boolean) : null;
    if (dots?.length) { const last = /\S{1,20}$/.exec(word)?.[0] || ''; word = word.slice(0, word.length - last.length); dots.unshift(last); } // 번호만 다음 줄로 넘어가지 않게 앞말과 붙여 둔다
    if (word) out.push(word);
    out.push(...(dots ? dots.length ? [h('span', { class: `stay${dots[0] || out.length ? '' : ' first'}` }, dots)] : [] : [m[1] ? h('code', null, m[1]) : m[2] ? h('strong', null, inline(m[2], spot)) : h('a', { href: m[4] || m[5], target: '_blank', rel: 'noreferrer noopener' }, m[3] || m[5])]));
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}
// 답의 첫 줄(결론)과 나머지로 나눈다. 두 AI에게 첫 줄에 결론을 한 문장으로 적게 한다(helper/prompt.js의 FIRST). 그렇게 오지 않은 답은, 긴 문단이면 첫 문장을 결론으로 보고 목록이나 코드로 시작하면 나누지 않는다.
// on은 아직 적는 중이라는 뜻이다. 첫 줄이 다 오기 전에는 보일 것이 없다.
function lead(text, on) {
  const all = text.trim(), end = all.indexOf('\n'), line = (end < 0 ? all : all.slice(0, end)).trim().replace(/^#{1,6}\s+/, ''), rest = end < 0 ? '' : all.slice(end).trim(), said = unmark(line);
  if (on && end < 0) return { head: '', rest: '' };
  if (/^(```|[-*•]\s|\d+[.)]\s|[|>])/.test(line) || /[:：]$/.test(said)) return { head: '', rest: all };
  const one = /^(.{10,150}?[.!?](?: ?\[\[[^\]]*\]\])*)\s+(?=\S)/.exec(line); if (said.length <= 70 || (said.length <= 150 && !one)) return { head: line, rest };
  return one ? { head: one[1], rest: `${line.slice(one[0].length)}${rest && `\n\n${rest}`}` } : { head: '', rest: all };
}
function rich(text, spot) {
  const box = h('div', { class: 'text' }), lines = String(text).split('\n'); let list = null, para = null;
  const close = () => { list = para = null; };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], fence = /^\s*```/.test(l), li = /^(\s*)(?:([-*•])|(\d+)[.)])\s+(.*)$/.exec(l), head = /^#{1,6}\s+(.*)$/.exec(l);
    if (fence) { const code = []; while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]); close(); box.append(h('pre', null, h('code', null, code.join('\n')))); }
    else if (!l.trim() || /^\s*([-*_])\1{2,}\s*$/.test(l)) para = null;
    else if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) { // 표
      const cells = r => r.trim().slice(1, -1).split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|')), line = (r, el) => h('tr', null, cells(r).map(c => h(el, null, inline(c, spot)))), rows = []; const top = line(l, 'th'); i++; while (/^\s*\|.*\|\s*$/.test(lines[i + 1] || '')) rows.push(line(lines[++i], 'td')); close(); box.append(h('div', { class: 'grid' }, h('table', null, h('thead', null, top), h('tbody', null, rows))));
    }
    else if (head) { close(); box.append(h('p', null, h('strong', null, inline(head[1].replace(/\*\*/g, ''), spot)))); }
    else if (li) {
      para = null; const kind = li[3] ? 'ol' : 'ul';
      if (li[1].length > 1 && list?.lastElementChild) { let sub = list.lastElementChild.querySelector(':scope>ul,:scope>ol'); if (!sub) list.lastElementChild.append(sub = h(kind)); sub.append(h('li', null, inline(li[4], spot))); }
      else { if (!list || list.localName !== kind) box.append(list = h(kind, li[3] && li[3] !== '1' ? { start: li[3] } : null)); list.append(h('li', null, inline(li[4], spot))); }
    }
    else if (list && /^\s{2,}/.test(l) && list.lastElementChild) list.lastElementChild.append(' ', ...inline(l.trim(), spot));
    else { list = null; if (para) para.append(h('br'), ...inline(l, spot)); else box.append(para = h('p', null, inline(l, spot))); }
  }
  return box;
}

/* ---------- 주석 하나 ---------- */

const pictures = new Map();
const picture = (t, i) => { const at = `/api/image?id=${encodeURIComponent(t.id)}${i ? `&turn=${i}` : ''}&at=${encodeURIComponent(t.at)}`; if (!pictures.has(at)) pictures.set(at, call('GET', at).then(r => r.blob()).then(b => URL.createObjectURL(b)).catch(e => { pictures.delete(at); throw e; })); return pictures.get(at); };
// 찍어 둔 화면 하나. 누르면 커지고, 두 AI가 짚은 자리는 커졌을 때 번호를 달아 보인다. i는 그 화면을 찍은 질문의 차례다.
function shotOf(t, i, name) {
  let points = [], on = 0; const img = h('img', { alt: name }), layer = h('span', { class: 'spots' }), big = () => el.getAttribute('aria-expanded') === 'true';
  const el = h('button', { class: 'shot', type: 'button', 'aria-expanded': 'false', 'aria-label': '캡처 크게 보기', onclick: () => size(!big()) }, img, layer);
  const draw = () => dualLensPoint(layer, big() ? points : [], on), size = now => { el.setAttribute('aria-expanded', String(now)); on = 0; draw(); };
  new ResizeObserver(draw).observe(img); picture(t, i).then(src => { img.src = src; }).catch(() => el.remove());
  return { el, set: list => { points = list || []; draw(); }, async show(list, n) { points = list; if (!big()) size(true); on = n; await img.decode().catch(() => {}); draw(); layer.querySelector('.on')?.scrollIntoView({ block: 'center' }); } };
}
const working = t => { const r = t.turns.at(-1); return r?.work?.state === 'run' || Object.values(r?.answers || {}).some(a => a.state === 'waiting' || a.state === 'running'); };

// 고른 것은 도우미에 적어 두고, 다음 질문부터 그대로 쓴다. 묻기 전에는 방금 고른 것이 적힐 때까지 기다린다(settled).
let settled = Promise.resolve();
const choose = m => { const said = post(m.develop ? '/api/develop' : '/api/ways', m.develop ? { who: m.develop } : m); settled = said.catch(() => {}); return said.then(r => { Object.assign(state, r); return r; }, e => { toast(e.message); throw e; }); };
// 묻기 옆에서 고르는 것과 맡기기 버튼. 주소가 있는 화면은 그 주소를 연결한 프로젝트에만 맡길 수 있다. home은 그 프로젝트이고, 없으면 빈 글, 주소가 없는 화면이면 null이다.
const homeOf = async url => url ? (await get(`/api/home?url=${encodeURIComponent(url)}`)).project || '' : null;
function handing(run, later) {
  const ways = dualLensWays(choose);
  const button = btn('code', '맡기기', () => state.projects.length ? run(ways.project) : later()); if (!PHONE) button.title = 'Ctrl+Enter'; button.hidden = true;
  const set = (home, busy = false) => { const projects = home === '' ? [] : state.projects.filter(p => home == null || p.id === home), { agents, prompts, project, develop } = state, can = !!projects.length || !(PHONE || home === ''); ways.set({ agents, ways: state.ways, prompts, projects, project, develop, busy }); button.hidden = busy || !can; return can; };
  return { el: ways.el, where: ways.where, button, set, typed: e => { if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.isComposing || e.keyCode === 229 || button.hidden) return false; e.preventDefault(); button.click(); return true; } };
}
const connect = kept => { toast(kept === true ? '주석은 저장해 뒀어요. 프로젝트를 연결한 뒤 그 주석에서 맡기세요.' : '먼저 맡길 프로젝트를 연결해 주세요.'); if (PANEL) window.open('/#settings'); else go('settings'); };

function threadView(first) {
  let t = first, skew = 0, side = 'claude', held = null, home = null, clip = null, told = ''; const page = h('article', { class: 'page' }), turns = h('div', { class: 'turns' }), cells = new Map(); // clip은 이어서 물을 때 함께 보낼, 붙여 넣은 그림
  const shot = !PANEL && t.image ? shotOf(t, 0, `주석을 찍은 화면 ${t.target?.label || ''}`) : null;

  const text = h('textarea', { id: 'more', rows: 1, placeholder: '이어서 물어보기', 'aria-label': '이어서 물어보기', onkeydown: e => { if (!hand.typed(e) && enter(e) && !send.hidden) send.click(); } });
  // 이어서 물을 때 함께 볼 문서와, 앞에서 문서를 고쳤으면 또 고칠지
  const was = t.turns.at(-1), papers = docs.picker((was?.docs || []).map(d => d.id)), fixing = () => t.turns.findLast(r => r.edit)?.edit; let mode = was?.edit ? 'edit' : 'ask';
  const mend = flip('무엇을 할지', [['ask', 'chat', '질문'], ['edit', 'edit', '수정']], mode, m => { mode = m; sync(); text.focus(); });
  const push = async more => { await settled; await post('/api/thread/ask', { id: t.id, ...(!more.work && !more.retry && { docs: papers.ids, ...(mode === 'edit' && fixing() && more.text && { edit: fixing().id }) }), ...more, ...(clip && { shot: { kind: 'photo', image: await fitted(clip.src) } }) }); attach(null); held = {}; await refresh(); follow(); };
  const clipped = h('div', { class: 'clip', hidden: true });
  function attach(file) {
    if (clip) URL.revokeObjectURL(clip.src); clip = file ? { src: URL.createObjectURL(file) } : null; clipped.hidden = !clip;
    clipped.replaceChildren(...(clip ? [h('img', { src: clip.src, alt: '함께 보낼 그림' }), dualLensGone('그림 빼기', () => { attach(null); text.focus(); })] : [])); if (clip) text.focus();
  }
  // 방금 물은 질문이 위에 오게 하고, 답이 길어지는 동안에도 그 자리를 지킨다. 사람이 화면을 움직이면 그만둔다.
  function follow() { const m = page; if (!held) return; if (Math.abs(m.scrollTop - (held.at ?? m.scrollTop)) > 2) { held = null; return; } turns.lastElementChild?.scrollIntoView({ block: 'start' }); held = working(t) ? { at: m.scrollTop } : null; }
  const send = btn('ask', '묻기', async () => { const q = text.value.trim(); if (!q && !clip) { text.focus(); return; } await push({ text: q }); text.value = ''; }, 'go');
  const swap = btn('swap', '비교', () => push({ text: '상대방의 답을 읽고, 동의하는 점과 다르게 보는 점, 빠진 점을 짧게 알려 주세요.' })); swap.title = '서로의 답을 읽고 비교하게 해요';
  const hand = handing(async project => { await push({ text: text.value.trim(), work: true, project }); text.value = ''; }, connect); // 적은 글이 없으면 위에서 나눈 이야기대로 고친다
  const halt = btn('stop', '중지', () => post('/api/thread/stop', { id: t.id }).then(refresh)), dock = h('div', { class: 'dock asks' }, clipped, text, papers.el, h('div', { class: 'choice' }, hand.el, !LENS && papers.button), mend, hand.where, acts(swap, hand.button, send, halt));
  const saved = handing(project => push({ work: true, project }), connect), asks = btn('ask', '묻기', () => push({}), 'go'); // 저장만 해 둔 주석에서

  // 답에 붙은 번호를 누르면 그 자리를 보여 준다. PC의 답 창은 지금 화면 위에, 갤럭시는 뒤에 깔린 화면에, 대시보드는 그때 찍은 그림에 보인다. 옆 패널은 보고 있는 페이지에 렌즈가 떠 있으면 그 위에 보인다.
  const point = async (turn, i, n) => {
    if (LENS) return lens?.point(turn.points, n);
    if (PANEL) { if (!(await post('/api/point', { id: t.id, turn: i, n }).catch(() => ({}))).seen) toast('지금 화면에는 없어요. 대시보드에서 그때 화면을 볼 수 있어요.'); return; }
    if (EXT && await onPage(i, n)) return; const from = t.turns.slice(0, i + 1).findLastIndex(r => r.shot); (from < 0 ? shot : cells.get(from)?.shot)?.show(turn.points, n);
  };
  const onPage = (i, n) => chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => chrome.tabs.sendMessage(tab.id, { type: 'point', id: t.id, turn: i, points: t.turns[i].points, n })).then(r => !!r?.seen, () => false); // 렌즈(lens.js)가 받는다
  // 답 한 칸. 결론 한 줄만 먼저 보이고, 그 줄이나 펼치기를 누르면 나머지가 나온다. 적는 동안에는 그 자리에 작업 중이라고 쓴다. 번역처럼 결론이 따로 없는 프리셋(whole)은 처음부터 다 보인다.
  function answer(turn, i, who, card) {
    const a = turn.answers[who] || { state: 'stopped' }, last = i === t.turns.length - 1, w = turn.work, dev = w?.dev === who, on = a.state === 'running', said = behind(on ? whole(a.text || '') : a.text || '');
    const { head, rest } = turn.whole ? { head: '', rest: said.trim() } : lead(said, on), step = a.step || (a.search ? '웹에서 찾는 중' : dev && w.round > 1 ? '다시 고치는 중' : head || rest ? '작업 중' : '');
    const verdict = w && !dev && a.state === 'done' && (a.ok ? '통과' : a.ok === false ? '고칠 점' : '판정 없음'), open = card.hasAttribute('data-open');
    const spot = at => { const p = turn.points?.find(x => x.at === at); return p && h('button', { class: 'at', type: 'button', 'data-tip': p.label || '대략 이쯤이에요', 'aria-label': `${p.n}번 자리 보기${p.label ? `, ${p.label}` : ''}`, onclick: e => { e.stopPropagation(); point(turn, i, p.n); } }, p.n); };
    const fold = head && rest && h('button', { class: 'btn ico fold', type: 'button', 'aria-expanded': String(open), onclick: () => { const now = card.toggleAttribute('data-open'); fold.setAttribute('aria-expanded', String(now)); fold.lastChild.textContent = now ? '접기' : '펼치기'; } }, dualLensIcon('down'), h('span', null, open ? '접기' : '펼치기'));
    const kids = [bar(h('h3', null, WHO[who], w && h('span', { class: 'tag' }, dev ? '개발' : '검토'), verdict && h('b', null, verdict), on ? h('span', { class: 'live', 'data-since': a.startedAt + skew, 'data-word': step }, step) : a.state === 'done' && a.ms ? h('span', null, [spent(a.ms), ...how(a.way)].join(', ')) : null),
      fold, a.state === 'done' && a.text ? [tool('copy', '복사', () => copy(a.draft ? `# ${a.draft.title}\n\n${a.draft.text}` : unmark(a.text, turn.points))), !LENS && !turn.edit && !a.draft && key('page', '문서', e => docs.keep(e.currentTarget, t.id, i, who, Object.values(turn.answers).filter(x => x.state === 'done').length > 1), 'ico')] : last && (a.state === 'error' || a.state === 'stopped') && tool('retry', '다시', () => post('/api/thread/ask', { id: t.id, retry: w ? 'work' : who }).then(refresh)))];
    if (head) kids.push(h('p', { class: `lead${fold ? ' more' : ''}`, onclick: () => { if (!String(getSelection())) fold?.click(); } }, inline(head, spot)));
    else if (a.state === 'waiting' || (on && !rest)) kids.push(h('p', { class: 'lead wait' }, on ? '작업 중' : '차례를 기다리는 중'));
    if (rest) kids.push(rich(rest, spot)); if (a.doc && a.state === 'done') kids.push(docs.edited(t, i, who)); if (a.draft && a.state === 'done') kids.push(docs.drafted(t, i, who, rich(a.draft.text), refresh));
    if (a.state === 'idle') kids.push(h('p', { class: 'small' }, w?.state === 'run' ? '개발이 끝나면 저절로 검토해요.' : w?.state === 'none' ? '고친 것이 없어서 검토하지 않았어요.' : '개발이 끝나지 않아서 검토하지 않았어요.'));
    if (a.state === 'stopped') kids.push(h('p', { class: 'small' }, '멈췄어요.'));
    if (a.state === 'error') kids.push(h('p', { class: 'bad' }, a.error), a.detail && h('details', { class: 'small' }, h('summary', null, '자세히'), a.detail));
    const past = w && !dev ? w.past.filter(p => p.review !== a.text) : []; // 다시 고치는 동안에는 방금 돌려보낸 검토가 위에 그대로 보인다
    if (past.length) kids.push(h('details', { class: 'small past' }, h('summary', null, `돌려보낸 검토 ${past.length}번`), past.map((p, n) => h('div', null, h('b', null, `${n + 1}번째`), rich(p.review)))));
    if (a.memory?.length) kids.push(h('div', { class: 'mem' }, h('p', { class: 'small' }, '두 AI가 계속 기억하면 좋을 내용'), a.memory.map((m, index) => h('div', { class: 'row' }, h('span', null, m.text), m.kept ? h('span', { class: 'small' }, '기억했어요') : btn('pin', '기억', () => post('/api/thread/remember', { id: t.id, turn: i, who, index }).then(refresh))))));
    return kids;
  }

  /* 맡긴 일에서 바뀐 곳. 파일을 누르면 바뀐 줄이 펼쳐지고, 적용을 눌러야 원본이 바뀐다 */
  const done = { run: '아직 원본은 그대로예요.', ready: '검토를 통과했어요. 적용을 누르면 원본이 바뀌어요.', split: '두 AI의 의견이 갈렸어요. 읽어 보고 정해 주세요.', unchecked: '아직 검토하지 못했어요. 검토 없이 적용할 수도 있어요.', error: '다시 고치다가 멈췄어요. 여기 있는 것은 그 전까지 고친 내용이에요.', undone: '원본을 되돌렸어요. 적용을 누르면 다시 바뀌어요.', applied: '원본에 적용했어요.', dropped: '적용하지 않고 버렸어요.', joined: '다음에 맡긴 일로 이어졌어요.' };
  function changes(turn, i, c) {
    const { files, state: now, undone } = turn.work, on = working(t), can = ['ready', 'split', 'unchecked', 'error', 'stopped'].includes(now) && !on, last = i === t.turns.length - 1, sum = k => files.reduce((n, f) => n + f[k], 0);
    const change = (what, then) => async () => { try { await post(`/api/thread/${what}`, { id: t.id, turn: i }); c.stray = null; toast(then); } catch (e) { if (!e.body?.stray) throw e; c.stray = { what, files: e.body.stray }; } await refresh(); };
    const told = done[can && undone ? 'undone' : now === 'stopped' ? 'error' : now];
    const buttons = PHONE || on ? [] : now === 'applied' ? [btn('undo', '되돌리기', change('undo', '원본을 되돌렸어요.'))] : !can ? [] : [sure('trash', '버리기', change('drop', '버렸어요.')), c.stray && last ? btn('retry', '다시', () => { c.stray = null; return push({ retry: 'work' }); }, 'go') : btn('check', '적용', change('apply', '원본에 적용했어요.'), 'go')];
    const why = c.stray && (can || now === 'applied') ? h('p', { class: 'small bad' }, `${c.stray.what === 'undo' ? '적용한 뒤에 바뀌어서 되돌리지 않은 파일' : '맡긴 뒤에 원본이 바뀌어서 적용하지 않은 파일'}: ${c.stray.files.join(', ')}${c.stray.what === 'undo' ? '' : last ? '. 다시를 누르면 지금 파일에 맞춰 고쳐요.' : '. 이어서 맡기면 지금 파일에 맞춰 고쳐요.'}`)
      : h('p', { class: 'small' }, !PHONE || !can ? told : told.includes('적용을') ? told.replace('적용을', 'PC에서 적용을') : `${told} 적용은 PC에서 눌러 주세요.`);
    return h('section', { class: 'changes', 'aria-label': '바뀐 곳' }, h('div', { class: 'bar' }, h('div', null, h('h3', null, '바뀐 곳', h('span', null, `파일 ${files.length}개, +${sum('add')} −${sum('del')}`)), why), acts(buttons)), files.map(f => file(f, i, c)));
  }
  function file(f, i, c) {
    const body = h('div', { class: 'diff' }), fill = async () => {
      if (body.firstChild) return; body.append(h('p', { class: 'small' }, '여는 중'));
      c.lines ||= get(`/api/thread/changes?id=${encodeURIComponent(t.id)}&turn=${i}`).catch(e => { c.lines = null; throw e; });
      try { const d = (await c.lines).files.find(x => x.path === f.path); body.replaceChildren(...diffLines(d)); } catch (e) { body.replaceChildren(h('p', { class: 'small bad' }, e.message)); }
    };
    const el = h('details', { class: 'file', open: c.open.has(f.path), ontoggle: () => { if (el.open) { c.open.add(f.path); fill(); } else c.open.delete(f.path); } }, h('summary', null, h('span', null, h('span', null, f.path), h('span', { class: 'small' }, f.binary ? '글이 아닌 파일' : `${{ add: '새 파일, ', delete: '지운 파일, ' }[f.kind] || ''}+${f.add} −${f.del}`))), body); return el;
  }
  // 좁은 화면에서는 두 답이 위아래로 온다. 접지 않고 다 보이는 답(whole)은 길어서 질문마다 있는 스위치로 바꿔 본다. 한 번 바꾸면 모든 질문이 함께 바뀐다.
  const look = (who, el) => { const y = el?.getBoundingClientRect().top; side = turns.dataset.side = who; for (const c of cells.values()) c.who?.to(who); if (el) page.scrollTop += el.getBoundingClientRect().top - y; };
  function cell(turn, i) {
    const w = turn.work, p = turn.preset, order = w ? [w.dev, w.review] : Object.keys(WHO), who = turn.whole && flip('볼 답', order.map(x => [x, null, WHO[x]]), side, x => look(x, who)), pic = turn.shot?.image && !PANEL ? shotOf(t, i, '이어서 물은 화면') : null;
    const pair = Object.fromEntries(order.map(x => [x, h('section', { class: `ans ${x}`, 'aria-label': `${WHO[x]}의 ${!w ? '답' : x === w.dev ? '개발' : '검토'}` })])), more = h('div', { class: 'more' });
    turns.append(h('section', { class: `turn${turn.whole ? ' whole' : ''}` }, h('div', { class: 'top' }, h('div', { class: 'q' }, h('p', null, p ? [h('span', { class: 'preset' }, dualLensIcon(p.icon || 'spark'), p.name), p.more] : turn.q), w && h('p', { class: 'small' }, `${w.name}에 맡긴 일`), (turn.edit || turn.docs) && h('div', { class: 'chips' }, [turn.edit && [turn.edit, '고칠 문서'], ...(turn.docs || []).map(d => [d])].filter(Boolean).map(([d, tag]) => h('a', { class: 'chip', href: `${PANEL ? '/' : ''}#d:${d.id}`, target: PANEL ? '_blank' : null }, docs.faceOf(d), docs.nameOf(d), tag && h('small', null, tag))))), who), pic?.el, h('div', { class: 'pair' }, Object.values(pair)), more));
    return { pair, who, more, shot: pic, seen: {}, open: new Set(), stray: null, lines: null };
  }
  function update(next, now, linked) {
    t = next; if (now) skew = Date.now() - now; if (linked !== undefined) home = linked;
    if (!t.turns.length && !turns.firstChild) turns.append(h('section', { class: 'turn' }, h('div', { class: 'q' }, h('p', null, t.text)), h('div', { class: 'asks' }, saved.el, saved.where, acts(saved.button, asks))));
    if (t.turns.length && !cells.size) turns.replaceChildren(); else if (PANEL && t.turns.length > cells.size) held = {}; // 단축키로 이어서 물은 것도 그 질문이 위에 오게 한다
    const on = working(t);
    t.turns.forEach((turn, i) => {
      if (!cells.has(i)) cells.set(i, cell(turn, i));
      const c = cells.get(i), last = i === t.turns.length - 1, w = turn.work, fresh = (key, value, draw) => { const s = JSON.stringify(value); if (c.seen[key] !== s) { c.seen[key] = s; draw(); } };
      for (const b of c.who ? c.who.children : []) b.dataset.state = turn.answers[b.dataset.k]?.state || 'stopped';
      for (const who of Object.keys(WHO)) fresh(who, [turn.answers[who], last, w?.state, w?.round, turn.points, turn.edit?.used], () => c.pair[who].replaceChildren(...answer(turn, i, who, c.pair[who]).filter(Boolean)));
      if (w?.state === 'run') c.stray = null;
      if (w) fresh('files', [w.files, w.round], () => { c.lines = null; }); // 고친 것이 달라졌으면 바뀐 줄도 새로 읽는다
      if (w) fresh('work', [w.files, w.round, w.state, w.undone, on, last, c.stray], () => c.more.replaceChildren(...(w.files.length ? [changes(turn, i, c)] : [])));
    });
    let from = -1, seen = null; const put = () => (from < 0 ? shot : cells.get(from).shot)?.set(seen); // 찍어 둔 화면마다, 그 화면을 보고 답한 마지막 질문에서 짚은 자리를 보인다
    t.turns.forEach((r, i) => { if (r.shot) { put(); from = i; seen = null; } if (r.points?.length) seen = r.points; }); put(); if (LENS) lens?.point(t.turns.at(-1)?.points);
    if (EXT) { const i = t.turns.length - 1, now = JSON.stringify([i, t.turns[i]?.points]); if (now !== told && (told || on) && t.turns[i]?.points?.length) onPage(i); told = now; } // 답이 새로 짚는 대로 페이지에도 보인다
    sync(); dock.hidden = !t.turns.length; halt.hidden = !on; send.hidden = on;
    swap.hidden = on || !!t.turns.at(-1)?.work || Object.values(t.turns.at(-1)?.answers || {}).filter(a => a.state === 'done').length < 2;
    tick(); follow();
  }
  // PC의 답 창은 마지막 질문과 답의 길이에 맞춰 커지고 줄어든다. 보던 화면과 짚은 자리를 덜 가린다. 어디까지 커질지는 프로그램이 정한다(desktop/main.js의 fit).
  const fit = () => {
    const last = turns.lastElementChild; if (!page.isConnected || !last) return; const s = getComputedStyle(page), px = k => parseFloat(s[k]) || 0;
    resizeTo(outerWidth, Math.ceil(innerHeight - page.clientHeight + px('paddingTop') + last.offsetHeight + px('paddingBottom')));
  };
  if (PANEL && !LENS) { const watch = new ResizeObserver(fit); watch.observe(turns); watch.observe(dock); }
  function sync() { const can = hand.set(home, working(t)); saved.set(home); mend.hidden = !fixing() || working(t); if (!send.disabled) { const fix = !mend.hidden && mode === 'edit'; face(send, fix ? 'edit' : 'ask', fix ? '맡기기' : '묻기'); } hand.where.classList.toggle('off', !mend.hidden); if (!mend.hidden) hand.button.hidden = true; text.placeholder = !mend.hidden && mode === 'edit' ? '문서를 어떻게 고칠까요?' : can ? '이어서 묻거나 맡기기' : '이어서 물어보기'; }
  look(side);
  const name = nameOf(t), when = ago(t.at);
  if (PANEL) { $('#what').replaceChildren(name, h('span', null, when)); page.append(turns); return { el: [page, dock], update, attach, key: `t:${t.id}` }; } // 답 창에서는 화면이 바로 뒤에 보이니 답만 둔다
  page.append(
    h('div', { class: 'head' }, shot?.el, h('div', { class: 'about' }, h('h1', null, name), h('p', { class: 'small' }, [t.target?.label, t.url && hostOf(t), when].filter(Boolean).join(', '))),
      acts(/^https?:/.test(t.url) && way('out', '열기', t.url, 'ico'), sure('trash', '삭제', () => post('/api/thread/remove', { id: t.id }).then(() => { go(''); return refresh(); }), 'ico'))),
    turns);
  return { el: [page, dock], update, attach, key: `t:${t.id}`, idle: () => !working(t) };
}
// 바뀐 줄. +는 더한 줄, −는 뺀 줄이다.
function diffLines(d) {
  if (!d || d.binary) return [h('p', { class: 'small' }, '글이 아닌 파일이라 여기서는 볼 수 없어요.')];
  if (!d.hunks.length) return [h('p', { class: 'small' }, d.kind === 'update' ? '줄 끝이나 빈칸 같은 보이지 않는 것만 바뀌었어요.' : '빈 파일이에요.')];
  return [...d.hunks.flatMap((k, n) => [(n || k.b > 1) && h('p', { class: 'small' }, `${Math.max(1, k.b)}번째 줄부터`), ...k.lines.map(l => h('div', { class: { '+': 'add', '-': 'del' }[l[0]] || 'same' }, l.slice(1)))]).filter(Boolean), d.cut && h('p', { class: 'small' }, '길어서 여기까지만 보여요. 나머지는 적용한 뒤 파일에서 볼 수 있어요.')].filter(Boolean);
}
function tick() { document.querySelectorAll('[data-since]').forEach(e => { e.textContent = `${e.dataset.word} ${spent(Date.now() - e.dataset.since)}`.trim(); }); }
setInterval(tick, 1000);

/* ---------- 새 질문: 캡처, 주소, 글 ---------- */

// 그림을 AI가 읽을 수 있는 크기로 줄인다. 긴 화면은 at(위에서부터의 비율) 둘레만 자른다. paint는 줄인 그림 위에 더 그릴 것이다.
async function fitted(src, at, paint) {
  const img = typeof src === 'string' ? h('img', { src }) : src; await img.decode().catch(() => {});
  const W = img.naturalWidth, H = img.naturalHeight, tall = at == null ? H : Math.min(H, Math.round(W * 2.2)), top = Math.min(H - tall, Math.max(0, Math.round((at || 0) * H - tall / 2))), k = Math.min(1, 1800 / Math.max(W, tall)), c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(tall * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, top, W, tall, 0, 0, c.width, c.height); paint?.(g, r => ({ x: r.x * W * k, y: (r.y * H - top) * k, w: r.w * W * k, h: r.h * H * k }));
  return c.toDataURL('image/jpeg', .86);
}
function marker(src, hint, ...others) {
  const img = h('img', { src, alt: '물어볼 화면', draggable: 'false' }), cover = h('div', { class: 'covers' }), frame = h('div', null, img, cover), grip = h('i'), pick = h('div', { class: 'pick' }, frame), touch = matchMedia('(pointer:coarse)').matches; let box = null, mark = null, drag = null, drew = false, veils = [], veiling = false;
  const clear = dualLensGone('표시 지우기', e => { e.stopPropagation(); mark.remove(); mark = box = null; }), told = h('p', { class: 'small' }, hint);
  // 보내기 싫은 곳을 가린다. 켜 둔 동안에는 표시하는 대신 누르거나 끈 곳이 가려진다.
  const hide = key('hide', '가리기', () => veil(!veiling), 'ico'), veil = on => { veiling = on; hide.setAttribute('aria-pressed', String(on)); told.textContent = on ? '가릴 곳을 누르거나 끌어 주세요. 가린 곳은 까맣게 칠해서 보내요.' : hint; pick.classList.toggle('veiling', on); }; hide.setAttribute('aria-pressed', 'false');
  const size = () => ({ w: img.clientWidth, h: img.clientHeight }), px = (r, all) => ({ x: r.x * all.w, y: r.y * all.h, w: r.w * all.w, h: r.h * all.h });
  // 테두리와 버튼은 표시한 곳 바깥에 둔다. 그림이 줄어서 표의 한 칸이 몇 픽셀뿐이어도 안이 보인다.
  const place = () => {
    const all = size(); if (!all.w) return; const hides = drag?.veil && drag.box ? [...veils, drag.box] : veils, shown = hides.map(v => px(v, all)); cover.replaceChildren(...dualLensVeils(shown, all, !drag && (m => { veils.splice(shown.indexOf(m), 1); place(); })));
    if (!box) return; if (!mark) { mark = h('div', { class: 'mark' }, grip, clear); frame.append(mark); }
    const m = px(box, all), r = dualLensEdge(m, all, 4), dot = grip.offsetWidth, put = (e, x, y) => { e.style.left = `${x - r.x - 3}px`; e.style.top = `${y - r.y - 3}px`; }; // 테두리의 두께가 3px
    Object.assign(mark.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    const g = { x: Math.min(all.w - dot, m.x + m.w - dot / 4), y: Math.min(all.h - dot, m.y + m.h - dot / 4), w: dot, h: dot }, c = dualLensBadge(m, all, [m, { x: g.x + dot * .3, y: g.y + dot * .3, w: dot / 2, h: dot / 2 }], true); put(grip, g.x, g.y); put(clear, c.x, c.y);
  };
  new ResizeObserver(place).observe(img);
  img.addEventListener('load', () => { const { naturalWidth: w, naturalHeight: t } = img, k = t > w * 1.7 ? Math.min(1, 420 / w) : 1; pick.classList.toggle('long', t > w * 1.2); pick.style.setProperty('--pw', w * k); pick.style.setProperty('--ph', t * k); }); // 휴대폰 화면은 휴대폰만 한 너비로 보여 준다
  const least = touch ? 28 : 8, fit = b => { b.w = Math.min(1, Math.max(least / img.clientWidth, b.w)); b.h = Math.min(1, Math.max(least / img.clientHeight, b.h)); b.x = Math.min(1 - b.w, Math.max(0, b.x)); b.y = Math.min(1 - b.h, Math.max(0, b.y)); return b; };
  const spot = e => { const r = img.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
  const around = e => { const r = img.getBoundingClientRect(), k = touch ? 1 : Math.min(1, Math.max(.4, r.width / img.naturalWidth)), w = Math.min(.4, 150 * k / r.width), hh = Math.min(.3, 64 * k / r.height), p = spot(e); return fit({ x: p.x - w / 2, y: p.y - hh / 2, w, h: hh }); };
  frame.addEventListener('click', e => { if (drew || mark?.contains(e.target) || cover.contains(e.target)) { drew = false; return; } box = around(e); place(); });
  // 마우스로는 끌어서 바로 그린다. 손가락으로는 화면을 넘겨야 하니 눌러서 놓고, 놓인 표시를 끌어 옮긴다. 가릴 때는 손가락으로도 바로 끈다.
  frame.addEventListener('pointerdown', e => {
    const on = !veiling && mark?.contains(e.target); if (e.button || e.target.closest('.gone') || (!on && !veiling && e.pointerType !== 'mouse')) return;
    e.preventDefault(); drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: on ? { ...box } : { ...spot(e), w: 0, h: 0 }, size: e.target === grip, draw: !on, veil: veiling };
    (on ? mark : frame).setPointerCapture(e.pointerId);
  });
  frame.addEventListener('pointermove', e => { if (drag?.id !== e.pointerId) return;
    if (drag.draw) { const { x, y } = spot(e), f = drag.from; if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return; drag.moved = true; const b = fit({ x: Math.min(f.x, x), y: Math.min(f.y, y), w: Math.abs(x - f.x), h: Math.abs(y - f.y) }); if (drag.veil) drag.box = b; else box = b; place(); return; }
    const dx = (e.clientX - drag.x) / img.clientWidth, dy = (e.clientY - drag.y) / img.clientHeight, f = drag.from; box = fit(drag.size ? { ...f, w: Math.min(1 - f.x, f.w + dx), h: Math.min(1 - f.y, f.h + dy) } : { ...f, x: f.x + dx, y: f.y + dy }); place(); });
  for (const n of ['pointerup', 'pointercancel']) frame.addEventListener(n, e => { const d = drag; drag = null; drew = n === 'pointerup' && !!(d?.moved || d?.veil); if (d?.veil) { if (n === 'pointerup') veils.push(d.box || around(e)); place(); } });
  const el = h('div', { class: 'box' }, bar(told, hide, others), pick);
  // 표시와 가린 곳을 그림에 그려 넣고, 긴 화면은 표시한 곳 둘레만 잘라 AI가 글자를 읽을 수 있는 크기로 보낸다.
  const out = async () => ({ image: await fitted(img, box ? box.y + box.h / 2 : 0, (g, at) => { for (const v of veils) dualLensVeil(g, at(v)); if (box) dualLensFrame(g, at(box), Math.max(3, g.canvas.width * .003)); }), hidden: veils.length, target: { marked: !!box, rect: box && { x: box.x, y: box.y, w: box.w, h: box.h } } });
  return { el, out, veil, get veiling() { return veiling; }, get veils() { return veils.length; } };
}

function newView() {
  let kind = 'photo', shot = null, page = null, home = null; const place = h('div', { class: 'place' }), quick = dualLensQuick(preset => { if (!ask.disabled) act(ask, send({ ask: true, preset }))(); }, () => go('presets'));
  const seg = flip('묻는 방법', [['photo', 'image', '캡처'], ['address', 'globe', '주소'], ['text', 'text', '글만']], kind, k => { if (k !== kind) { kind = k; shot = page = home = null; draw(); } });
  const words = h('textarea', { id: 'words', rows: 2, placeholder: '무엇이 궁금한가요?', 'aria-label': '질문', onkeydown: e => { if (!hand.typed(e) && enter(e)) ask.click(); } });
  // 그림이 있으면 적지 않고 물어도 된다. 그때는 설명해 달라는 말이 된다(helper/server.js의 BLANK).
  const submit = async more => {
    const text = words.value.trim(); if (kind !== 'text' && !shot) throw new Error(kind === 'photo' ? '캡처나 사진을 먼저 골라 주세요.' : '주소를 먼저 열어 주세요.');
    if (!text && (kind === 'text' || !more.ask)) { words.focus(); throw new Error(more.work ? '맡길 일을 적어 주세요.' : more.ask ? '물어볼 내용을 적어 주세요.' : '남길 말을 적어 주세요.'); }
    await settled; const seen = kind === 'text' ? {} : await shot.out(), { thread } = await post('/api/threads', { kind, text, docs: papers.ids, ...more, ...(kind === 'address' ? { ...page, ...(seen.hidden && { pageText: '' }) } : {}), ...seen }); // 가린 곳의 글이 어느 것인지 알 수 없어서, 가렸으면 페이지의 글은 보내지 않는다
    await refresh(); return () => go(`t:${encodeURIComponent(thread.id)}`);
  };
  const send = more => async () => (await submit(more))(), ask = btn('ask', '묻기', send({ ask: true }), 'go'), save = btn('save', '저장', send({}));
  const papers = docs.picker(), hand = handing(project => send({ work: true, project })(), async () => { const some = !!words.value.trim(); if (some) await submit({}); connect(some); }); // 연결한 프로젝트가 없으면 적은 것을 저장해 두고 설정으로 간다
  const note = h('p', { class: 'small' }), form = h('div', { class: 'box' }, quick.el, words, papers.el, h('div', { class: 'asks' }, h('div', { class: 'choice' }, hand.el, papers.button), hand.where, acts(save, hand.button, ask), note));
  const file = h('input', { type: 'file', accept: 'image/*', id: 'file', hidden: true, onchange: e => { load(e.target.files[0]); e.target.value = ''; } });
  const load = f => { if (!f?.type.startsWith('image/')) { if (f) toast('그림 파일을 골라 주세요.'); return; } kind = 'photo'; shot = marker(URL.createObjectURL(f), PHONE ? '물어볼 곳을 눌러 표시하세요. 끌어서 옮기고, 모서리로 크기를 바꿔요.' : '물어볼 곳을 누르거나 끌어서 표시하세요.', tool('image', '변경', () => file.click())); draw(); };
  const pickers = {
    photo: () => shot ? shot.el : h('div', { class: 'box drop' }, bar(h('p', { class: 'small' }, PHONE ? '로그인한 화면이나 앱 화면은 휴대폰에서 캡처한 뒤 고르면 돼요.' : 'Win+Shift+S로 캡처한 뒤 여기서 Ctrl+V를 누르거나, 그림을 끌어다 놓으세요.'), btn('image', '선택', () => file.click())), dualLensIcon('image')),
    address: () => {
      const url = h('input', { type: 'text', inputmode: 'url', id: 'url', placeholder: '예: naver.com', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': '사이트 주소', value: page?.url || '', onkeydown: e => { if (e.key === 'Enter') open.click(); } });
      const help = h('p', { class: 'small', role: 'status' }, shot ? '' : 'PC가 휴대폰 크기로 열어 찍어 줘요. 로그인이 필요 없는 화면에만 쓸 수 있어요.');
      const open = btn('globe', '열기', async () => {
        if (!url.value.trim()) { url.focus(); return; }
        const said = help.textContent; help.textContent = 'PC가 열어서 찍는 중이에요.'; try { const { image, ...rest } = await post('/api/capture', { url: url.value }); page = rest; home = await homeOf(rest.url); shot = marker(image, `${rest.title || rest.url} 화면이에요. 물어볼 곳을 눌러 표시하세요.`); draw(); } finally { help.textContent = said; }
      });
      return shot ? [h('div', { class: 'box' }, h('div', { class: 'bar' }, url, acts(open)), help), shot.el] : h('div', { class: 'box drop' }, h('div', null, h('div', { class: 'bar' }, url, acts(open)), help), dualLensIcon('globe'));
    },
    text: () => null,
  };
  function draw() {
    seg.to(kind); const kids = [pickers[kind]()].flat().filter(Boolean); place.replaceChildren(...kids); place.hidden = !kids.length;
    sync();
  }
  function sync() { hand.set(home); quick.set(state.presets); words.placeholder = kind === 'text' ? '무엇이 궁금한가요?' : '질문 (비우면 설명을 부탁해요)'; note.textContent = `${kind === 'text' ? '적은 글과 공통 맥락이' : '캡처, 적은 글, 공통 맥락이'} Claude와 GPT로 전송돼요.${hand.where.hidden ? '' : ' 맡기면 두 AI가 읽은 코드도 전송돼요.'}`; }
  draw();
  if (APP?.given()) fetch('/shot.jpg').then(r => r.blob()).then(load, () => toast('그림을 열지 못했어요. 다시 공유해 주세요.')); // 다른 앱에서 공유한 그림
  const el = h('div', { class: 'page new' }, bar(h('h1', null, '질문'), seg), place, form, file);
  el.addEventListener('dragover', e => e.preventDefault()); el.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]); });
  // 질문 창에서 쓰는 단축키가 여기서도 듣는다
  const keyed = e => { const k = dualLensKey(e); if (k === state.keys.hide && shot) shot.veil(!shot.veiling); else if (e.key === 'Escape' && shot?.veiling) shot.veil(false); else if (!quick.press(k)) return; e.preventDefault(); };
  return { el, key: 'new', paste: load, sync, keyed };
}
addEventListener('keydown', e => { if (!PHONE && !e.repeat && !((e.isComposing || e.keyCode === 229) && !(e.ctrlKey || e.altKey)) && !e.target.closest?.('[popover]')) view?.keyed?.(e); });
// 이어서 묻는 칸에 있거나 답 창이면 그 이야기에 붙이고, 아니면 새 질문을 연다.
addEventListener('paste', e => {
  const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/')); if (e.defaultPrevented || !f || !state?.store) return; e.preventDefault();
  if (view?.attach && (PANEL || document.activeElement?.id === 'more') && $('#more')?.offsetParent) return view.attach(f);
  if (route().name === 'doc') return view?.paste?.(f);
  if (view?.key !== 'new') { history.pushState(null, '', '#new'); show(newView()); mark(); } view.paste(f);
});

/* ---------- 갤럭시 앱: 보던 화면 위에서 표시하고 묻기 ---------- */

let lens = null; // 한 번만 만든다. 답이 나온 뒤에도 보던 화면은 뒤에 그대로 깔려 있다
function lensView() {
  if (lens) return lens;
  const shot = JSON.parse(APP.shot()), asked = () => route().name === 'thread'; let wide = 0, full = 0, top = 0, ready = false, sending = false, typing = false;
  const hide = key('hide', '가리기', () => veil(!marks.veiling)), veil = on => { marks.veil(on); hide.setAttribute('aria-pressed', String(on)); tip.textContent = on ? '가릴 곳을 누르거나 끌어 주세요' : '물어볼 곳을 누르거나 끌어서 표시하세요'; };
  const pill = acts(key('close', '닫기', leave), hide, key('text', '질문', () => { fold(false); words.focus(); }, 'go')); pill.id = 'pill'; pill.classList.add('sheet');
  const img = h('img', { alt: '물어볼 화면', draggable: 'false' }), layer = h('div'), found = h('div', { class: 'spots' }), sheet = h('div', null, img, layer, found), tip = h('p', { id: 'tip', class: 'sheet' }), stage = h('div', { id: 'stage' }, sheet, tip, pill); let points = [], on = 0; // found에는 답에서 짚은 자리가 그려진다
  const save = btn('save', '저장', () => submit({})), ask = btn('ask', '묻기', () => submit({ ask: true }), 'go'), hand = handing(project => submit({ work: true, project })), note = h('p', { class: 'small' }), quick = dualLensQuick(preset => { if (!ask.disabled) act(ask, () => submit({ ask: true, preset }))(); }, () => APP.open('#presets')); let home = null;
  const words = h('textarea', { id: 'words', rows: 1, placeholder: shot.picture ? '질문 (비우면 설명을 부탁해요)' : '무엇이 궁금한가요?', 'aria-label': '질문' });
  const marks = dualLensMarks(img, layer, () => look()); veil(false);

  // 처음에는 화면 전체를 보여 주고, 표시하거나 질문을 누르면 질문 칸이 올라온다. 접으면 화면 아래쪽에도 표시할 수 있다.
  function fold(on) { if (on) words.blur(); else { veil(false); sync(); } document.body.toggleAttribute('data-ask', !on); look(); }
  // 보던 화면의 주소가 연결한 프로젝트의 것이면 거기에, 주소가 없는 앱이면 고른 프로젝트에 맡길 수 있다. 주소는 늦게 알려 줄 때도 있다.
  const sync = async () => { const { url } = JSON.parse(APP.shot()); quick.set(state.presets); home = await homeOf(url).catch(() => ''); const can = hand.set(home); note.textContent = shot.picture ? `${can ? '묻거나 맡기면' : '묻기를 누르면'} 화면 전체가 Claude와 GPT로 전송돼요.` : '적은 글과 공통 맥락이 Claude와 GPT로 전송돼요.'; look(); };

  // 자판이 올라와 창이 낮아져도 그림은 처음 크기 그대로 둔다.
  function fit() {
    if (innerWidth !== wide) { wide = innerWidth; full = 0; marks.clear(); } full = Math.max(full, innerHeight);
    const k = Math.min(wide / img.naturalWidth, full / img.naturalHeight), w = img.naturalWidth * k, hh = img.naturalHeight * k; top = (full - hh) / 2;
    Object.assign(sheet.style, { width: `${w}px`, height: `${hh}px`, left: `${(wide - w) / 2}px`, top: `${top}px` }); dualLensPoint(found, points, on);
  }
  // 답에서 짚은 자리를 뒤에 깔린 화면에 보인다. n은 방금 누른 번호다
  function point(list = [], n = 0) { if (!ready || (!n && JSON.stringify(list) === JSON.stringify(points))) return; points = list; on = n; dualLensPoint(found, points, on); look(); }
  // 표시한 곳이 질문 칸이나 답에 가리지 않게 그림을 밀어 올린다. 여러 곳을 표시했으면 다 보이게, 그만한 자리가 없으면 마지막 표시가 보이게 한다. 답이 나온 뒤에는 짚은 자리가 있으면 그것을, 없으면 표시한 곳을 남은 자리의 가운데에 둔다.
  function look() {
    if (!ready) return;
    const room = $('header').offsetParent ? $('header').getBoundingClientRect().top : innerHeight, ends = l => [top + Math.min(...l.map(m => m.y)), top + Math.max(...l.map(m => m.y + m.h))], out = 34; // out은 번호와 지우는 버튼이 표시 밖으로 나온 만큼
    const W = sheet.offsetWidth, H = sheet.offsetHeight, spots = asked() ? (on ? points.filter(p => p.n === on) : points).map(p => ({ y: p.rect.y * H - (p.rough ? W * .03 : 0), h: p.rect.h * H + (p.rough ? W * .06 : 0) })) : [], all = spots.length ? spots : marks.all;
    let [a, b] = ends(all); if (b - a > room - out * 2) [a, b] = ends(spots.length ? all.slice(0, 1) : all.slice(-1));
    const up = !all.length ? 0 : asked() ? (a + b - room) / 2 : Math.min(b + out - room, a - out);
    sheet.style.transform = `translateY(${-Math.round(Math.max(0, Math.min(up, top + sheet.offsetHeight - room)))}px)`;
  }
  // 질문을 적던 중에 화면을 누르면 자판만 닫는다. 끌면 그대로 표시가 된다.
  stage.addEventListener('pointerdown', e => { if (!ready || sending || asked() || !e.isPrimary || e.target.closest('button')) return; typing = document.activeElement === words; words.blur(); stage.setPointerCapture(e.pointerId); stage.dataset.down = ''; marks.down(e); });
  stage.addEventListener('pointermove', e => { if (e.isPrimary) marks.move(e); });
  const lift = () => { const was = 'down' in stage.dataset; delete stage.dataset.down; return was; };
  stage.addEventListener('pointerup', e => { if (!e.isPrimary || !lift()) return; if (typing && !marks.drawing) marks.cancel(); else { marks.up(e); if (!marks.veiling) fold(false); } }); // 가리는 동안에는 이어서 더 가릴 수 있게 둔다
  stage.addEventListener('pointercancel', () => { lift(); marks.cancel(); });

  const submit = async more => {
    const go = more.ask || more.work, text = words.value.trim(); if (!text && !(more.ask && ready)) { words.focus(); throw new Error(more.work ? '맡길 일을 적어 주세요.' : go ? '물어볼 내용을 적어 주세요.' : '남길 말을 적어 주세요.'); }
    sending = true;
    try {
      await settled; const { title, url } = JSON.parse(APP.shot()), bare = !more.work && marks.veils.some(v => v.y < sheet.offsetHeight * .16), { thread } = await post('/api/threads', { kind: ready ? 'phone' : 'text', title, url: bare ? '' : url, text, ...more, hidden: marks.veils.length, target: { marked: marks.count > 0, count: marks.count }, ...(ready ? marks.out() : {}) }); // 위쪽 끝을 가렸으면 주소창을 가린 것일 수 있어서 주소도 보내지 않는다
      if (go) { words.blur(); location.hash = `t:${encodeURIComponent(thread.id)}`; } else { toast('저장했어요.'); await sleep(700); APP.close(); }
    } finally { sending = false; }
  };
  const why = !shot.picture && h('p', null, shot.off ? '휴대폰 설정에서 화면 이미지 사용이 꺼져 있어요. 켜면 보던 화면에 물어볼 수 있어요.' : '화면을 볼 수 없어요. 캡처를 막아 둔 앱에서는 글로만 물어볼 수 있어요.');
  const el = h('div', { class: 'page' }, why, quick.el, words, h('div', { class: 'asks' }, hand.el, hand.where, acts(shot.off && btn('settings', '설정', () => APP.choose()), save, hand.button, ask), note));
  $('#what').textContent = [shot.title, shot.url && hostOf(shot)].filter(Boolean).join(', ') || '지금 화면';
  if (!shot.picture) fold(false); else (async () => {
    img.src = '/shot.jpg'; await img.decode(); ready = true; fit(); marks.draw(); document.body.prepend(stage);
    addEventListener('resize', () => { fit(); marks.draw(); }); const watch = new ResizeObserver(look); watch.observe($('#main')); watch.observe($('header'));
  })().catch(() => toast('화면을 읽지 못했어요. 닫고 다시 눌러 주세요.'));
  return lens = { key: 'lens', el, look, sync, point, fold: shot.picture && fold };
}

// 측면 버튼에 Ambilens를 정하는 방법. 다른 앱은 이 자리를 대신 정할 수 없어서 직접 골라야 한다.
const LOOSE = '휴대폰이 이 설정을 풀었어요. 설정에서 다른 앱을 골랐다가 Ambilens를 다시 고르세요.';
function sideView() {
  const state = h('p'), draw = () => { const on = APP.assistant(); state.replaceChildren(on ? APP.used() ? '다 됐어요. 아무 화면에서나 측면 버튼을 길게 누르세요.' : 'Ambilens로 정했어요. 이제 아무 화면에서나 측면 버튼을 길게 눌러 보세요.' : APP.stuck?.() ? LOOSE : '아직 정하지 않았어요.'); state.className = on ? '' : 'bad'; };
  draw();
  return { key: 'side', update: draw, el: h('div', { class: 'page' }, h('h1', null, '측면 버튼'), h('p', null, '측면 버튼을 길게 누르면 보던 화면에 바로 표시하고 물어볼 수 있어요. 처음 한 번만 정하면 돼요.'),
    h('div', { class: 'box' }, h('ol', null, h('li', null, '아래 설정을 누르고 디지털 어시스턴트 앱을 Ambilens로 바꾸세요.'), h('li', null, '측면 버튼을 길게 눌러도 Ambilens가 안 뜨면, 휴대폰 설정의 유용한 기능에서 측면 버튼을 열고 길게 누르기를 디지털 어시스턴트로 바꾸세요.')), state, acts(way('notes', '주석', '#'), btn('settings', '설정', () => APP.choose(), 'go'))),
    h('p', { class: 'small' }, '정하지 않아도 쓸 수 있어요. 캡처한 뒤 공유에서 Ambilens를 고르면 그 그림에 물어봐요.')) };
}

/* ---------- 공통 맥락 ---------- */

async function contextView(tab = 'context') {
  const d = await get('/api/context');
  const editor = (file, title, help, now) => {
    let version = now.version, saved = now.text; const area = h('textarea', { class: 'code', id: file, value: now.text, spellcheck: 'false', 'aria-label': title, oninput: () => count() });
    const n = h('p', { class: 'small', role: 'status' }), count = () => { const dirty = area.value !== saved; button.disabled = !dirty; seg?.children[file === 'rules' ? 1 : 0].toggleAttribute('data-dirty', dirty); n.textContent = file === 'context' && area.value.length > d.limit ? `${area.value.length}자. ${d.limit}자가 넘으면 가운데가 빠진 채 전달돼요.` : dirty ? '아직 저장하지 않았어요.' : help; };
    const button = key('save', '저장', async () => {
      button.disabled = true;
      try { const r = await post('/api/context', { file, text: area.value, version }); version = r.version; saved = r.text; toast('저장했어요. 다음 질문부터 두 AI가 읽어요.'); } catch (e) {
        if (e.status === 409 && e.body?.version) { version = e.body.version; saved = e.body.text; area.value = `${area.value.trimEnd()}\n\n(다른 곳에서 먼저 저장된 내용)\n${e.body.text}`; toast('다른 곳에서 먼저 고쳐서 두 내용을 이어 붙였어요. 정리한 뒤 저장해 주세요.'); } else toast(e.message);
      }
      count();
    }, 'go');
    return { el: h('div', { class: 'box' }, area, bar(n, button)), count, dirty: () => area.value !== saved, take: x => { version = x.version; saved = area.value = x.text; count(); } };
  };
  let seg = null; const dirty = i => on => seg?.children[i].toggleAttribute('data-dirty', on), prompts = promptBox(d, dirty(2)), presets = presetBox(dirty(3)), both = { context: editor('context', '공통 맥락', '질문할 때마다 Claude와 GPT가 함께 읽어요. 목표와 결정을 적어 두면 다시 설명하지 않아도 돼요.', d.context), rules: editor('rules', '공통 규칙', '두 AI가 답하는 방식을 정해요.', d.rules) };
  const look = k => { for (const [name, x] of Object.entries({ ...both, prompts, presets })) x.el.hidden = name !== k; page.classList.toggle('tall', !!both[k]); }; // 글 칸은 남은 높이를 다 쓰고, 목록은 넘치면 넘긴다
  seg = flip('고칠 글', [['context', 'context', '맥락'], ['rules', 'rules', '규칙'], ['prompts', 'prompt', '프롬프트'], ['presets', 'preset', '프리셋']], tab, look); const page = h('div', { class: 'page slim tabs' }, bar(h('h1', null, '맥락'), seg), both.context.el, both.rules.el, prompts.el, presets.el); look(tab); both.context.count(); both.rules.count();
  return { el: page, key: 'context', update: async () => { const x = await get('/api/context'); for (const k of Object.keys(both)) if (!both[k].dirty()) both[k].take(x[k]); prompts.take(x.prompts); presets.draw(); } };
}
// 고정 프롬프트. 묻기 옆의 버튼에서 AI마다 하나씩 골라 쓰는 글이다. 고치기는 그 줄에서 바로 한다.
function promptBox({ prompts, most }, mark) {
  let list = prompts, open = null; const rows = h('div', { class: 'rows' }), add = key('plus', '추가', () => write('')), none = h('p', { class: 'small' }, '아직 없어요. 추가를 눌러 자주 쓰는 지시를 적어 두세요.'); // open은 고치고 있는 것의 이름. 새로 적는 중이면 빈 글, 아니면 null
  const write = name => { open = name; draw(); rows.querySelector(name === '' ? 'input' : 'textarea')?.focus(); };
  const load = async () => { list = (await get('/api/context')).prompts; };
  const line = p => row([p.name, Object.keys(WHO).filter(w => state.ways[w].prompt === p.name).map(w => h('span', { class: 'tag' }, WHO[w]))], h('p', { class: 'small peek' }, p.text), acts(key('edit', '편집', () => write(p.name), 'ico'), sure('trash', '삭제', async () => { await post('/api/prompt/remove', { name: p.name }); await load(); draw(); }, 'ico')));
  function form(p) {
    let version = p?.version; const count = () => { const dirty = name.value !== (p?.name || '') || text.value !== (p?.text || ''); mark(dirty); save.disabled = !dirty || !name.value.trim() || !text.value.trim(); note.textContent = text.value.length > most ? `${text.value.length}자. ${most}자가 넘으면 가운데가 빠진 채 전달돼요.` : ''; };
    const name = h('input', { type: 'text', value: p?.name || '', maxlength: 30, placeholder: '이름 (예: 짧게)', 'aria-label': '프롬프트 이름', spellcheck: 'false', oninput: () => count() }), text = h('textarea', { rows: 4, value: p?.text || '', placeholder: '늘 함께 전할 지시 (예: 핵심만 세 줄로 답하세요.)', 'aria-label': '프롬프트', spellcheck: 'false', oninput: () => count() }), note = h('p', { class: 'small', role: 'status' });
    const save = btn('save', '저장', async () => {
      try { await post('/api/prompt', { name: name.value, text: text.value, was: p?.name || '', version }); } catch (e) { if (e.body && 'now' in e.body) version = e.body.now?.version; throw e; } // 다른 곳에서 먼저 고쳤으면 한 번 더 눌러야 덮어쓴다
      toast('저장했어요. 묻기 옆에서 AI마다 골라 쓰세요.'); await load(); close();
    }, 'go'), el = h('div', { class: 'row' }, h('div', { class: 'write' }, name, text), h('div', { class: 'bar' }, note, acts(key('close', '취소', () => close()), save))); count(); return el;
  }
  const close = () => { open = null; mark(false); draw(); };
  function draw() { add.disabled = open === ''; none.hidden = !!list.length || open === ''; rows.replaceChildren(...(open === '' ? [form()] : []), ...list.map(p => p.name === open ? form(p) : line(p))); }
  draw(); return { el: h('div', { class: 'box prompts' }, bar(h('p', { class: 'small' }, '묻기 옆의 Claude, GPT 버튼에서 하나씩 골라 두면, 고른 AI에게만 질문과 함께 전해요.'), add), none, rows), take: next => { list = next; if (open === null) draw(); } };
}

// 프리셋. 질문 칸 위의 버튼 하나로 묻는 것들이다. 질문과 AI마다 답하는 방법, 단축키를 한 묶음으로 정해 둔다.
const ICONS = [['bulb', '전구'], ['language', '번역'], ['summary', '요약'], ['wrench', '공구'], ['spell', '맞춤법'], ['code', '코드'], ['chat', '말풍선'], ['spark', '반짝임']];
function presetBox(mark) {
  let open = null, seen = ''; const rows = h('div', { class: 'rows' }), add = key('plus', '추가', () => write('')), none = h('p', { class: 'small' }, '아직 없어요. 추가를 눌러 자주 하는 질문을 적어 두세요.'); // open은 고치고 있는 것의 이름. 새로 적는 중이면 빈 글, 아니면 null
  const write = name => { open = name; draw(); rows.querySelector(name === '' ? 'input' : 'textarea')?.focus(); };
  const said = p => [...Object.keys(WHO).map(who => { const w = p.ways[who], all = how({ ...w, model: w.model && (state.agents[who]?.models?.find(m => m.id === w.model)?.name || w.model) }); return all.length && `${WHO[who]} ${all.join(' ')}`; }), p.whole && '전체 보기'].filter(Boolean).join(', ');
  const line = (p, i) => row([dualLensIcon(p.icon || 'spark'), p.name, p.key && !PHONE && keys(p.key)], h('div', null, h('p', { class: 'small peek' }, p.text), said(p) && h('p', { class: 'small' }, said(p))),
    acts(Object.assign(tool('up', '앞으로', async () => { await post('/api/preset/lift', { name: p.name }); await refresh(); }), { disabled: !i }), key('edit', '편집', () => write(p.name), 'ico'), sure('trash', '삭제', async () => { await post('/api/preset/remove', { name: p.name }); await refresh(); }, 'ico')));
  function form(p) {
    const next = structuredClone(p || { icon: 'spark', key: '', whole: false, ways: { claude: {}, gpt: {} } }), was = JSON.stringify([p?.name || '', p?.text || '', next]); let version = p?.version;
    const count = () => { const dirty = JSON.stringify([name.value, text.value, next]) !== was; mark(dirty); save.disabled = !dirty || !name.value.trim() || !text.value.trim(); };
    const name = h('input', { type: 'text', value: p?.name || '', maxlength: 12, placeholder: '이름 (예: 맞춤법)', 'aria-label': '프리셋 이름', spellcheck: 'false', oninput: () => count() }), text = h('textarea', { rows: 3, maxlength: 2000, value: p?.text || '', placeholder: '버튼을 누르면 보낼 질문 (예: 표시한 글의 맞춤법을 고쳐 주세요.)', 'aria-label': '질문', spellcheck: 'false', oninput: () => count() });
    // 여기서 고르는 것은 이 프리셋에만 적힌다. 모델을 바꿔서 쓸 수 없게 된 추론 수준은 기본으로 돌린다.
    const ways = dualLensWays(({ who, ...more }) => { const w = Object.assign(next.ways[who], more), a = state.agents[who], can = (a?.models?.find(m => m.id === w.model) || a)?.levels || []; if (w.effort && can.length && !can.includes(w.effort)) w.effort = ''; count(); return { ways: structuredClone(next.ways) }; }); ways.set({ agents: state.agents, ways: structuredClone(next.ways), prompts: state.prompts, projects: [] });
    const icons = flip('아이콘', ICONS.map(([k, name]) => [k, k, name]), next.icon || 'spark', k => { next.icon = k; count(); }); icons.classList.add('icons');
    const save = btn('save', '저장', async () => {
      try { await post('/api/preset', { ...next, name: name.value, text: text.value, was: p?.name || '', version }); } catch (e) { if (e.body && 'now' in e.body) version = e.body.now?.version; throw e; } // 다른 곳에서 먼저 고쳤으면 한 번 더 눌러야 덮어쓴다
      toast('저장했어요. 질문 칸 위에 버튼으로 있어요.'); open = null; mark(false); await refresh(); draw();
    }, 'go');
    const el = h('div', { class: 'row' }, h('div', { class: 'write' }, name, text, icons, ways.el, h('div', { class: 'rows' }, !PHONE && keyLine('단축키', '질문 창에서 누르면 바로 물어봐요.', () => next.key, k => { next.key = k; count(); }, true), row('결론 먼저', '첫 줄의 결론만 먼저 보여요. 끄면 처음부터 다 보여요.', toggle('결론 먼저', !next.whole, on => { next.whole = !on; count(); })))), h('div', { class: 'bar' }, h('p'), acts(key('close', '취소', () => { open = null; mark(false); draw(); }), save)));
    count(); return el;
  }
  // 고치고 있는 동안에는 다른 곳에서 바뀐 것이 와도 적던 칸을 건드리지 않는다. 바뀐 것이 없으면 다시 그리지 않아야 한 번 더 누르기를 기다리는 버튼이 그대로 있다.
  function draw() { const list = state.presets, now = JSON.stringify([open, open === null && [list, state.agents]]); if (now === seen) return; seen = now; add.disabled = open === ''; none.hidden = !!list.length || open === ''; rows.replaceChildren(...(open === '' ? [form()] : []), ...list.map((p, i) => p.name === open ? form(p) : line(p, i))); }
  draw(); return { el: h('div', { class: 'box prompts presets' }, bar(h('p', { class: 'small' }, `질문 칸 위의 버튼을 누르면 정해 둔 질문으로 바로 물어봐요.${PHONE ? '' : ' 적어 둔 글이 있으면 함께 보내요.'}`), add), none, rows), draw };
}

/* ---------- 설정 ---------- */

const INSTALL = { claude: ['irm https://claude.ai/install.ps1 | iex', 'claude auth login'], gpt: ['irm https://chatgpt.com/codex/install.ps1 | iex', 'codex login'] };
function agentRow(who) {
  const a = state.agents[who], product = who === 'claude' ? 'Claude Code' : 'Codex', well = a?.found && a.login === 'plan';
  const words = !a ? '확인하는 중' : !a.found ? `${product}가 설치되어 있지 않아요` : a.login === 'late' ? '응답이 늦어요. 잠시 뒤에 새로고침을 눌러 주세요' : a.login === 'none' ? '로그인이 필요해요' : a.login === 'key' ? 'API 키로 로그인되어 있어요. 구독이 아니라 쓴 만큼 요금이 나가요' : `구독으로 연결됨${a.version ? `, ${a.version}` : ''}`;
  const fix = a && !well && a.login !== 'late' && (a.found ? INSTALL[who][1] : INSTALL[who][0]);
  return row(WHO[who], h('p', { class: a && !well ? 'small bad' : 'small' }, words),
    well ? h('span', { class: 'fine' }, dualLensIcon('check')) : fix && state.win && !PHONE && btn(a.found ? 'login' : 'install', a.found ? '로그인' : '설치', async () => { await post('/api/agents/setup', { who }); toast('새로 열린 창에서 이어서 해 주세요.'); }, 'go'),
    fix && !PHONE && h('details', { class: 'small', open: !state.win }, h('summary', null, '직접 하려면'), h('p', null, 'PowerShell에 이 명령을 붙여넣고, 끝나면 새로고침을 누르세요.'), h('div', { class: 'bar' }, h('p', { class: 'path' }, fix), acts(tool('copy', '복사', () => copy(fix))))));
}
// 테마와 밝기와 움직임. 고르면 모든 화면에 바로 입힌다
function lookBox() {
  const save = more => { const was = worn; wear({ ...worn, ...more }); return post('/api/look', more).then(r => { state.look = r.look; }).catch(e => { wear(was); throw e; }); };
  const themes = h('div', { class: 'themes', role: 'group', 'aria-label': '테마' }, Object.entries(dualLensThemes).map(([k, [name]]) => h('button', { type: 'button', 'data-k': k, onclick: () => save({ theme: k }).catch(e => toast(e.message)) }, h('img', { alt: '', width: 160, height: 103 }), h('span', null, name))));
  const mode = flip('밝기', Object.entries(dualLensModes).map(([k, name]) => [k, null, name]), worn.mode, mode => save({ mode }).catch(e => toast(e.message))), moves = toggle('움직임', worn.moves, moves => save({ moves }));
  function draw() { const night = document.documentElement.hasAttribute('data-night') ? 'dark' : 'light'; for (const b of themes.children) { b.setAttribute('aria-pressed', String(b.dataset.k === worn.theme)); const pic = `theme-${b.dataset.k}-${night}.webp`, img = b.firstChild; if (img.getAttribute('src') !== pic) img.src = pic; } mode.to(worn.mode); if (!moves.disabled) moves.setAttribute('aria-checked', String(worn.moves)); }
  draw(); return { draw, el: h('div', { class: 'box screen' }, h('h2', null, '화면'), themes, h('div', { class: 'rows' }, row('밝기', `자동은 ${PHONE ? '휴대폰을' : '윈도우를'} 따라가요.`, mode), row('움직임', '끄면 배경이 멈춰요.', moves))) };
}
// 지금 버전과 새 버전. 설치한 프로그램에서만 보인다. 업데이트를 누르면 받아서 확인한 뒤 프로그램이 저절로 다시 켜진다
function updateBox() {
  const box = h('div', { class: 'box', hidden: true }); let timer = 0;
  const paint = u => {
    clearTimeout(timer); box.hidden = !u.version; if (!u.version) return; const d = u.doing, n = u.next, l = u.landed; if (d) timer = setTimeout(() => draw().catch(() => {}), 500);
    const again = tool('retry', '확인', async () => { const r = await post('/api/update/check'); paint(r); toast(r.error || (r.next ? `${r.next.version} 버전이 나왔어요.` : '지금이 최신이에요.')); });
    box.replaceChildren(bar(h('h2', null, '업데이트'), !d && again), ...[l && h('p', { class: l.back ? 'bad' : '', role: 'status' }, l.back ? `${l.version} 버전이 켜지지 않아서 ${l.back} 버전으로 돌아왔어요.` : `${l.version} 버전으로 업데이트했어요.`), u.error && h('p', { class: 'small bad' }, u.error),
      d ? h('p', { role: 'status' }, d.got < d.total ? '받는 중' : '다시 켜는 중') : n ? h('p', null, h('b', null, `${n.version} 버전이 나왔어요`), h('span', { class: 'small' }, ` 지금은 ${u.version}`)) : h('p', { class: 'small' }, `${u.version}, ${u.at ? '최신이에요' : '아직 확인하지 않았어요'}`),
      d && h('progress', { max: d.total, value: d.got, 'aria-label': '받은 만큼' }), !d && n?.notes.length && h('ul', { class: 'small' }, n.notes.map(x => h('li', null, x))), !d && n && h('p', { class: 'small' }, n.big ? '이번에는 설치 파일로 바꿔요. 지금 것 위에 설치하면 돼요.' : '프로그램이 잠깐 꺼졌다 켜져요. 설정과 문서는 그대로예요.'), !d && n && acts(n.big ? way('install', '받기', n.setup, 'go') : btn('install', '업데이트', async () => { await post('/api/update'); await draw(); }, 'go'))].filter(Boolean));
  }, draw = async () => paint(await get('/api/update')); return { el: box, draw };
}
const card = (name, ...kids) => h('div', { class: 'box' }, h('h2', null, name), kids);
async function settingsView() {
  const pc = PHONE ? null : await get('/api/pc'), ai = h('div', { class: 'box' }), phone = h('div', { class: 'box' }), devices = h('div', { class: 'rows' }), screen = lookBox();
  const drawAi = () => ai.replaceChildren(bar(h('h2', null, 'AI 연결'), tool('retry', '새로고침', async () => { state.agents = (await post('/api/agents/check')).agents; drawAi(); })), agentRow('claude'), agentRow('gpt'));
  drawAi();
  if (PHONE) {
    const side = h('div', { class: 'box' }), drawSide = () => APP && side.replaceChildren(row('측면 버튼', APP.assistant() ? '길게 누르면 보던 화면에 바로 물어볼 수 있어요.' : APP.stuck?.() ? LOOSE : '아직 Ambilens로 정하지 않았어요.', way('screen', '방법', '#side'))); drawSide();
    const fresh = APP && state.app > APP.version() && h('div', { class: 'box' }, row('새 버전', '내려받은 파일을 열어 설치하면 연결과 설정은 그대로예요.', btn('install', '설치', () => APP.update(), 'go')));
    return { key: 'settings', dress: screen.draw, update: () => { drawAi(); drawSide(); }, el: h('div', { class: 'page slim' }, h('h1', null, '설정'), fresh, screen.el, APP && side, ai, card('저장 폴더', h('p', { class: 'path' }, state.store || '아직 고르지 않았어요'), h('p', { class: 'small' }, '폴더는 PC에서 바꿀 수 있어요.')),
      card('프로젝트', h('p', null, state.projects.map(p => p.name).join(', ') || '아직 연결하지 않았어요'), h('p', { class: 'small' }, 'PC의 설정에서 연결하면 휴대폰에서도 맡길 수 있어요. 적용은 PC에서 눌러요.')),
      ANDROID && card('앱', h('p', { class: 'small' }, '앱으로 쓰면 측면 버튼을 길게 눌러 보던 화면에 바로 물어볼 수 있어요. PC의 Ambilens 설정에서 휴대폰의 QR을 새로 띄워 찍으면 설치가 나와요.')),
      h('div', { class: 'box' }, row('이 휴대폰', 'PC와 연결되어 있어요.', sure('unlink', '해제', async () => { await post('/api/leave').catch(() => {}); if (APP) { APP.forget(); return; } keep(null); location.hash = ''; boot(); })))) };
  }

  const drawDevices = list => devices.replaceChildren(...list.map(d => row(d.name, `${ago(d.at)} 연결`, sure('unlink', '해제', async () => { await post('/api/phone/remove', { id: d.id }); drawDevices((await get('/api/pc')).devices); }))));
  const drawPhone = inv => phone.replaceChildren(bar(h('h2', null, '휴대폰'), toggle('휴대폰 연결', inv || pc.phone, async on => { const r = await post('/api/phone', { on }); pc.phone = on; drawPhone(on && r); })),
    inv ? h('div', { class: 'qr' }, h('img', { src: inv.qr, alt: '휴대폰 연결 QR' }), h('div', null, h('p', null, '휴대폰을 PC와 같은 와이파이에 연결하고 카메라로 QR을 찍으세요. 갤럭시에서는 앱을 설치하는 화면이 나와요.'), h('p', { class: 'small' }, 'QR은 10분 동안 한 번만 쓸 수 있어요. 못 찍으면 주소를 열고 번호를 넣으세요.'), h('p', { class: 'path' }, inv.url.split('/#')[0]), h('p', { class: 'num' }, inv.typed.replace(/(\d{4})/, '$1 ')),
      h('p', { class: 'small' }, '윈도우가 방화벽을 물으면 허용하세요. 그래도 안 열리면 윈도우 설정에서 이 와이파이를 개인 네트워크로 바꿔 주세요.')))
      : h('p', { class: 'small' }, '켜면 QR이 나와요. 휴대폰으로 찍으면 같은 주석과 맥락을 쓰고, 갤럭시에서는 보던 화면에 바로 물어볼 수 있어요. 집처럼 믿을 수 있는 와이파이에서만 켜세요.'),
    ...(inv ? inv.addresses.filter(a => a.ip !== inv.ip).map(a => row('', `안 열리면 다른 주소: ${a.ip}${a.away ? ' (Tailscale, 밖에서도 됨)' : ''}`, btn('qr', 'QR', async () => drawPhone(await post('/api/phone', { on: true, ip: a.ip }))))) : [pc.phone && row('', '다른 휴대폰을 연결하려면 QR을 새로 띄우세요.', btn('qr', 'QR', async () => drawPhone(await post('/api/phone', { on: true }))))].filter(Boolean)), devices);
  drawPhone(); drawDevices(pc.devices);

  const lensOn = h('p', { hidden: !pc.lens }, '연결됐어요. 물어볼 화면에서 Ambilens 아이콘이나 Alt+L을 누르세요.');
  const chrome = h('details', { class: 'box' }, h('summary', null, h('h2', null, '브라우저 확장 (선택)')), h('p', { class: 'small' }, '사이트에 남긴 표시를 그 자리에서 다시 보고 싶을 때만 넣으세요.'), lensOn,
    h('ol', null, h('li', null, '주소창에 chrome://extensions 를 넣어 여세요. 엣지는 edge://extensions 예요.'), h('li', null, '개발자 모드를 켜세요.'), h('li', null, '압축해제된 확장 프로그램 로드를 누르고 아래 폴더를 고르세요. 엣지에서는 압축 풀린 파일 로드예요.'), h('li', null, '퍼즐 모양 아이콘을 눌러 Ambilens를 고정하세요.')),
    h('div', { class: 'bar' }, h('p', { class: 'path' }, pc.extension), acts(state.desktop && tool('folder', '열기', () => post('/api/folder', { what: 'extension' })), tool('copy', '복사', () => copy(pc.extension)))));
  const work = projectBox(), notion = (await import('./notion.js')).notionBox(), news = updateBox(); await Promise.all([notion.draw(), news.draw()]);
  return { key: 'settings', dress: screen.draw, update: async () => { drawAi(); work.draw(); await Promise.all([notion.draw(), news.draw()]); const now = await get('/api/pc'); lensOn.hidden = !now.lens; drawDevices(now.devices); },
    el: h('div', { class: 'page' }, h('h1', null, '설정'), h('div', { class: 'cards' }, h('div', null, news.el, screen.el, ai, state.desktop && card('PC', keyRows(), pc.autostart != null && row('자동 시작', '윈도우를 켜면 함께 켜져요.', toggle('자동 시작', pc.autostart, on => post('/api/autostart', { on })))), chrome), h('div', null, work.el, phone, notion.el, storeBox(false)))) };
}
// 단축키 하나를 보이고 바꾸는 줄. now는 지금 것, save는 새로 누른 것을 받는다. save가 받아 주지 않으면 까닭을 알리고 다시 기다린다. inner면 질문 창 안에서만 듣는 것이라 Tab도 되고, 비울 수 있으면(empty) 지우기도 있다.
function keyLine(name, note, now, save, empty, inner = true) {
  const box = h('div', { class: 'rows' });
  const rest = () => box.replaceChildren(row([name, now() && keys(now())], typeof note === 'function' ? note() : note, acts(empty && now() && btn('trash', '삭제', async () => { await save(''); rest(); }), btn('keys', '변경', listen))));
  const listen = () => {
    const field = h('input', { type: 'text', readonly: true, id: 'keys', placeholder: '새 단축키를 누르세요', 'aria-label': `${name} 새 단축키`, onblur: rest, onkeydown: async e => {
      const k = dualLensKey(e); e.stopPropagation(); if (e.key === 'Escape' || k === 'Shift+Tab' || (k === 'Tab' && !inner)) { rest(); return; } e.preventDefault();
      field.value = keys(k).textContent; if (!k || k.endsWith('+')) return;
      try { await save(k); rest(); } catch (x) { toast(x.message); field.value = ''; }
    } });
    box.replaceChildren(row(name, inner ? 'Ctrl이나 Alt와 함께 누르거나 F1 같은 글쇠를 누르세요.' : 'Ctrl, Alt, Win 중 하나와 글자를 함께 누르세요.', key('close', '취소', rest)), field); field.focus();
  };
  rest(); return box;
}
// 질문 창을 여는 단축키는 윈도우에 등록하고, 나머지는 그 창 안에서만 듣는다. 프리셋의 단축키는 맥락의 프리셋에서 정한다.
const keyRows = () => [
  keyLine('단축키', () => state.hotkey ? '어디서든 누르면 지금 보이는 화면에 물어봐요.' : h('p', { class: 'small bad' }, '다른 프로그램이 쓰고 있어요. 새로 정해 주세요.'), () => state.hotkey, async keys => { state.hotkey = (await post('/api/hotkey', { keys })).hotkey; toast('바꿨어요.'); }, false, false),
  ...[['mode', '모드 전환', '질문 창에서 다이내믹과 캡처를 바꿔요.'], ['hide', '가리기', '질문 창에서 보내기 싫은 곳을 가려요.']].map(([what, name, note]) => keyLine(name, note, () => state.keys[what], async keys => { state.keys = (await post('/api/keys', { what, keys })).keys; toast('바꿨어요.'); })),
];
// 맡길 수 있는 프로젝트와, 개발을 맡길 쪽. 주소를 적으면 그 사이트에 남긴 주석도 그 프로젝트에 맡길 수 있다.
function projectBox() {
  const list = h('div', { class: 'rows' }), dev = flip('개발 맡길 쪽', Object.entries(WHO).map(([k, name]) => [k, null, name]), state.develop, develop => { roles(develop); choose({ develop }).catch(() => roles(state.develop)); }), lines = new Map(), none = h('p', { class: 'small' }, '추가를 눌러 코드가 있는 폴더를 고르세요.');
  const roles = who => { dev.to(who); for (const b of dev.children) b.textContent = `${WHO[b.dataset.k]} ${b.dataset.k === who ? '개발' : '검토'}`; }; // 한쪽이 개발하면 나머지가 검토한다
  const add = async path => { if (!path) return; await post('/api/project', { path }); toast('연결했어요. 이제 맡길 수 있어요.'); await refresh(); };
  const path = !state.pick && h('input', { type: 'text', placeholder: '코드가 있는 폴더의 전체 경로', 'aria-label': '프로젝트 폴더 경로', spellcheck: 'false' }); // 프로그램 없이 도우미만 켰을 때
  const line = p => {
    const saved = p.sites.join(', '), sites = h('input', { type: 'text', value: saved, placeholder: '예: localhost:3000, myshop.kr', 'aria-label': `${p.name}의 주소`, spellcheck: 'false', oninput: () => now(), onkeydown: e => { if (e.key === 'Enter' && !save.hidden) save.click(); } });
    const save = tool('save', '저장', async () => { await post('/api/project', { id: p.id, sites: sites.value }); toast('저장했어요.'); await refresh(); }, 'go'), undo = key('close', '취소', () => { sites.value = saved; now(); }, 'ico');
    const now = () => { save.hidden = undo.hidden = sites.value.trim() === saved; }; now();
    return h('div', { class: 'row' }, h('div', null, h('b', null, p.name), h('p', { class: 'small' }, p.dir)), acts(state.desktop && tool('folder', '열기', () => post('/api/folder', { what: p.id })), sure('unlink', '해제', async () => { await post('/api/project/remove', { id: p.id }); await refresh(); }, 'ico')), h('div', { class: 'bar' }, h('label', { class: 'small' }, '주소', sites), acts(undo, save)));
  };
  const draw = () => { // 바뀐 프로젝트의 줄만 새로 만든다. 적고 있는 주소는 건드리지 않는다
    roles(state.develop); none.hidden = state.projects.length > 0; const old = new Map(lines); lines.clear();
    for (const p of state.projects) { const k = JSON.stringify(p); lines.set(k, old.get(k) || line(p)); } const next = [...lines.values()];
    if (next.length !== list.children.length || next.some((e, i) => e !== list.children[i])) list.replaceChildren(...next);
  };
  draw(); return { draw, el: h('div', { class: 'box' }, bar(h('h2', null, '프로젝트'), btn('plus', '추가', async () => add(path ? path.value.trim() : (await post('/api/project/pick')).path))), path,
    h('p', { class: 'small' }, '맡기면 한쪽이 고치고 나머지가 저절로 검토해요. 원본은 적용을 눌러야 바뀌어요. 두 AI가 읽은 코드는 Claude와 GPT로 전송돼요.'), row('개발', '맡길 때마다 바꿀 수도 있어요.', dev), none, list) };
}
function storeBox(first) {
  const path = h('input', { type: 'text', id: 'path', value: state.store || state.suggest, spellcheck: 'false', 'aria-label': '저장 폴더 경로', oninput: () => now(), onkeydown: e => { if (e.key === 'Enter' && !save.disabled && !save.hidden) save.click(); } });
  let start = true; const auto = first && state.desktop && row('자동 시작', '윈도우를 켜면 함께 켜져요.', toggle('자동 시작', start, async on => { start = on; }));
  const save = key(first ? 'check' : 'save', first ? '시작' : '저장', async () => {
    save.disabled = true;
    try { await post('/api/store', { path: path.value }); if (auto) await post('/api/autostart', { on: start }).catch(e => toast(e.message)); toast('이 폴더에 모아 둘게요.'); if (first) history.replaceState(null, '', '#settings'); await refresh(); draw(); } catch (e) { toast(e.message); } // 처음이면 이어서 AI 연결로 간다
    now();
  }, first ? 'go' : 'ico go');
  const open = !first && state.desktop && tool('folder', '열기', () => post('/api/folder', { what: 'store' })), undo = key('close', '취소', () => { path.value = state.store; now(); }, 'ico');
  const find = state.pick && tool('find', '찾기', async () => { const r = await post('/api/store/pick', { path: path.value }); if (r.path) { path.value = r.path; now(); } }), note = h('p', { class: 'small' });
  // 경로를 고치면 같은 자리의 버튼이 취소와 저장으로 바뀐다
  function now() {
    const same = path.value.trim() === state.store; save.disabled = !path.value.trim() || same; if (first) return;
    save.hidden = undo.hidden = same; if (open) open.hidden = !same; note.textContent = same ? 'Claude Code나 Codex에서 이 폴더를 열면 그쪽 대화도 같은 맥락을 읽어요.' : '전에 쓰던 폴더의 내용은 그대로 남아요.';
  }
  now(); return card('저장 폴더', h('p', { class: 'small' }, '주석, 두 AI의 답, 공통 맥락이 모두 이 폴더에 모여요.'), h('div', { class: 'bar' }, path, acts(open, find, !first && [undo, save])), auto, first ? acts(save) : note);
}

/* ---------- 화면 바꾸기 ---------- */

function show(next) { if (view !== next) view?.leave?.(); view = next; $('#main').replaceChildren(...[next.el].flat()); $('#main').scrollTop = 0; tick(); lens?.look(); next.started?.(); }
function mark() {
  const n = route().name, all = $$('[data-nav]'), at = all.findIndex(a => a.dataset.nav === n || (a.dataset.nav === 'list' && n === 'thread') || (a.dataset.nav === 'docs' && papery()));
  document.body.dataset.view = n; play?.layout(); all.forEach((a, i) => a.toggleAttribute('aria-current', i === at)); $('nav')?.toggleAttribute('data-off', at < 0); if (at >= 0) $('nav')?.style.setProperty('--i', at); drawItems(); docs?.mark();
}
async function draw() {
  if (!state) return;
  if (state.store && threads.length && !LENS && innerWidth >= 800 && route().name === 'list') history.replaceState(null, '', link(threads[0].id)); // 넓은 화면에서는 가장 최근 주석을 바로 연다
  const turn = ++drawing; let r = route(); await view?.flush?.().catch(() => {}); if (turn !== drawing) return; if (r.name === 'docs' && state.store && innerWidth >= 800) { await docs.load(rev).catch(() => {}); const id = docs.last(); if (turn !== drawing) return; if (id) { history.replaceState(null, '', `#d:${id}`); r = route(); } } mark();
  if (!state.store) { document.body.dataset.view = 'first'; show({ key: 'first', el: h('div', { class: 'page slim first' }, h('h1', null, '시작하기'), h('p', null, PHONE ? 'PC에서 먼저 저장 폴더를 골라 주세요.' : '주석을 모아 둘 폴더부터 골라 주세요.'), !PHONE && storeBox(true)) }); return; }
  try {
    let next;
    if (r.name === 'thread') { const d = await get(`/api/thread?id=${encodeURIComponent(r.id)}`); next = threadView(d.thread); next.update(d.thread, d.now, d.home); }
    else if (r.name === 'doc') next = await docs.docView(r.id);
    else if (r.name === 'trash') { await docs.load(rev); next = await docs.trashView(); }
    else if (r.name === 'docs') { await docs.load(rev); next = innerWidth < 800 ? { key: 'docs', el: h('div') } : docs.homeView(); }
    else if (r.name === 'new') next = newView();
    else if (r.name === 'context') next = await contextView(r.tab);
    else if (r.name === 'settings') next = await settingsView();
    else if (r.name === 'side' && APP) next = sideView();
    else if (LENS) next = lensView();
    else next = innerWidth < 800 ? { key: 'list', el: h('div') } : newView();
    if (turn === drawing) show(next); else next.leave?.();
  } catch (e) { if (!e.status) console.error(e); if (turn === drawing && e.status) { if (e.status === 404) r.name === 'doc' ? docs.lost() : gone(); toast(e.message); } }
}
const leave = () => LENS ? APP.close() : window.close();
const gone = () => PANEL ? leave() : go(''); // 다른 곳에서 지운 주석
async function refresh() {
  const s = await get('/api/state'); const had = state?.store; state = s; rev = s.rev; wear(s.look);
  if (APP && s.at) APP.know(JSON.stringify(s.at)); // PC의 주소가 바뀌거나 늘어도 다음에 찾을 수 있게 알려 둔다
  threads = s.store ? (await get('/api/threads')).threads : [];
  $('[data-nav=settings]')?.toggleAttribute('data-new', !!state?.update);
  if (had !== s.store) return draw();
  drawItems();
  const r = route(); if (papery()) await docs.load(rev);
  if (r.name === 'thread' && view?.key === `t:${r.id}`) { const d = await get(`/api/thread?id=${encodeURIComponent(r.id)}`).catch(e => { if (e.status !== 404) throw e; }); if (view?.key === `t:${r.id}`) d ? view.update(d.thread, d.now, d.home) : gone(); }
  else { view?.sync?.(); if (view?.key !== 'new' && view?.key !== 'first') await view?.update?.(); }
}

/* ---------- 연결 ---------- */

function pairView(message) {
  const code = h('input', { type: 'text', inputmode: 'numeric', id: 'code', placeholder: '1234 5678', autocomplete: 'off', 'aria-label': '연결 번호' });
  document.body.dataset.view = 'pair'; last();
  show({ key: 'pair', el: h('div', { class: 'page slim first' }, h('h1', null, 'PC와 연결하기'), h('p', null, 'PC의 Ambilens 설정에서 휴대폰의 QR을 띄운 뒤, QR을 찍거나 번호를 넣으세요.'), code, message && h('p', { class: 'bad' }, message), acts(btn('link', '연결', () => pair(code.value), 'go'))) });
}
// 안드로이드에서는 앱부터 권한다. 내려받는 앱 파일에 연결 번호가 함께 담겨서, 설치하고 열면 바로 연결된다.
function appView(code) {
  const back = encodeURIComponent(`${location.origin}/#pair=${code}`), at = `intent://pair?code=${encodeURIComponent(code)}&at=${encodeURIComponent(location.host)}#Intent;scheme=duallens;package=kr.duallens.app;S.browser_fallback_url=${back};end`;
  document.body.dataset.view = 'pair'; last();
  show({ key: 'pair', el: h('div', { class: 'page slim' }, h('h1', null, '휴대폰에서 쓰기'), h('p', null, '앱을 설치하면 측면 버튼을 길게 눌러 보던 화면에 바로 물어볼 수 있어요.'),
    h('div', { class: 'box' }, h('ol', null, h('li', null, '설치를 누르고 내려받은 파일을 여세요. 유해할 수 있다거나 출처를 모른다는 말이 나오면 허용하세요. PC의 Ambilens가 보내는 파일이에요.'), h('li', null, '설치가 끝나면 열기를 누르세요. PC와 바로 연결돼요.')), acts(way('link', '연결', at), way('install', '설치', `/dual-lens.apk?c=${encodeURIComponent(code)}`, 'go')), h('p', { class: 'small' }, '이미 설치했으면 연결을 누르세요.')),
    h('details', { class: 'box' }, h('summary', null, h('h2', null, '설치가 막히면')), h('p', null, '휴대폰 설정의 보안 및 개인정보 보호에서 보안 위험 자동 차단을 잠깐 끄고 설치하세요. 설치한 뒤에는 다시 켜도 돼요.')),
    h('div', { class: 'box' }, row('', '앱 없이 이 브라우저에서도 쓸 수 있어요.', btn('globe', '열기', () => pair(code))))) });
}
async function pair(code) {
  const ua = navigator.userAgent, name = /iPad/.test(ua) ? '아이패드' : /iPhone/.test(ua) ? '아이폰' : /Android/.test(ua) ? '안드로이드 브라우저' : '다른 기기';
  keep((await post('/api/pair', { code, name })).token); if (location.hash) history.replaceState(null, '', '/'); await boot(); // 번호가 주소에 남아 있으면 설치 안내로 되돌아간다
}
const banner = text => { $('#banner').textContent = text || ''; $('#banner').hidden = !text; };
let running = 0;
async function boot() {
  const me = ++running; let lost = 0; docs ||= await import('./docs.js'); if (!docs.tree.isConnected) $('#list').append(docs.tree);
  const m = /^#pair=([\w-]+)$/.exec(location.hash);
  if (m && ANDROID) { appView(m[1]); return; }
  if (m && PHONE) { history.replaceState(null, '', '/'); try { await pair(m[1]); return; } catch (e) { if (!token) { pairView(e.message); return; } } }
  if (PHONE && !token) { APP ? APP.lost() : pairView(); return; }
  for (let first = true; me === running;) {
    try {
      if (document.hidden && !EXT) await new Promise(r => document.addEventListener('visibilitychange', r, { once: true }));
      if (first) { state = null; await refresh(); banner(''); first = false; lost = 0; continue; }
      const r = await get(`/api/wait?rev=${rev}`); if (r.rev !== rev) await refresh();
    } catch (e) {
      if (me !== running) return;
      if (e.status === 401) { if (APP) { APP.lost(); return; } keep(null); pairView(e.message); return; }
      last(); first = true; banner(PHONE ? 'PC와 연결이 끊겼어요. PC가 켜져 있고 같은 와이파이인지 확인해 주세요.' : 'Ambilens가 꺼져 있어요. PC에서 Ambilens를 켜 주세요.'); if (APP && ++lost > 1) APP.again(location.hash); await sleep(2000); // 앱은 PC의 새 주소도 찾아본다
    }
  }
}
addEventListener('hashchange', () => { if (/^#pair=/.test(location.hash)) boot(); else draw(); });
if (APP) { // 글을 쓰느라 화면이 낮아진 동안에는 아래 메뉴를 접어 입력 칸을 가리지 않는다
  let wide = 0, full = 0; const low = () => { if (innerWidth !== wide) { wide = innerWidth; full = 0; } full = Math.max(full, innerHeight); document.body.toggleAttribute('data-typing', innerHeight < full * .75 && !!document.activeElement?.matches('textarea, input, .prose')); play?.layout(); };
  addEventListener('resize', low); addEventListener('focusin', low); addEventListener('focusout', () => setTimeout(low)); low();
}
if (APP) document.addEventListener('visibilitychange', () => { if (!document.hidden && ['side', 'settings'].includes(view?.key)) view.update(); }); // 휴대폰 설정에서 바꾸고 돌아온 것을 바로 보인다
for (const a of $$('[data-nav]')) face(a, a.dataset.icon, a.textContent);
$('.name')?.prepend(lenses({ claude: 'done', gpt: 'done' }));
if (PANEL) { // 제목 줄을 끌어 옮긴다. 대시보드로 열면 답 창은 닫힌다
  document.body.dataset.panel = ''; if (LENS) document.body.dataset.lens = '';
  const again = LENS && key('pick', '표시', () => lens.fold(true)), board = tool('board', LENS ? '열기' : '대시보드', () => LENS ? APP.open(location.hash) : window.open(`/${location.hash}`)); if (again) again.id = 'again'; board.id = 'board';
  const tools = acts(again, board, tool('close', '닫기', leave)); tools.classList.add('plate'); $('header').replaceChildren(h('b', { id: 'what', class: 'plate' }), tools);
  addEventListener('keydown', e => { if (e.key === 'Escape' && !e.isComposing && !$('#more')?.value.trim() && !$(':popover-open')) leave(); });
}
if (EXT) { // 렌즈에서 찍으면 옆 패널이 그 주석을 연다
  const open = v => { if (!v) return; chrome.storage.session.remove('open'); if (v.id) go(`t:${encodeURIComponent(v.id)}`); else if (v.to) go(v.to); if (v.note) toast(v.note); };
  chrome.storage.session.get('open').then(s => open(s.open));
  chrome.storage.session.onChanged.addListener(c => open(c.open?.newValue));
  // 렌즈를 다시 켜면 지금 열린 답에 이어서 물을 수 있는지 물어 온다. 같은 창의 옆 패널만 답한다.
  let here = null; chrome.windows.getCurrent().then(w => { here = w.id; });
  chrome.runtime.onMessage.addListener((m, { id, tab }, reply) => { if (m?.type === 'showing' && id === chrome.runtime.id && tab?.windowId === here) reply({ id: view?.idle?.() ? view.key.slice(2) : null }); });
}
document.body.dataset.on = ''; // 여기까지 준비되기 전에는 빈 틀이 보이지 않게 한다
boot();
export { $, h, act, acts, ago, bar, btn, call, choose, copy, diffLines, enter, face, flip, get, go, key, link, post, row, sendFile, settled, state, sure, threads, toast, toggle, tool, way, EXT, LENS, PANEL, PHONE };
