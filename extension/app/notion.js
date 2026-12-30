// 노션 화면. 설정의 연결 칸과, 문서의 더 보기에서 여는 올리기 칸이다. 보내는 일은 도우미의 notion-up.js가 한다. PC에서만 쓴다.
import { h, acts, ago, bar, btn, get, go, key, post, row, sure, toast, toggle, tool, way } from './app.js';
import { float } from './float.js';

const GUIDE = 'https://developers.notion.com/guides/get-started/personal-access-tokens';
const web = url => /^https:\/\/([\w-]+\.)*notion\.(so|com|site)\//.test(url || '') ? url : null, open = url => web(url) && way('out', '열기', url), called = d => `${d.icon ? `${d.icon} ` : ''}${d.title || '제목 없음'}`;

export function notionBox() {
  const box = h('div', { class: 'box' });
  async function draw() {
    const s = await get('/api/notion'), typed = box.querySelector('input')?.value; if (!s.on && box.querySelector('input')) return; // 적던 것을 지우지 않는다
    if (s.on) { box.replaceChildren(h('h2', null, '노션'), row(s.name, s.mine ? '내 계정으로 올려요.' : '연결해 둔 페이지에만 올릴 수 있어요.', sure('unlink', '해제', async () => { await post('/api/notion/leave'); await draw(); }))); return; }
    const field = h('input', { type: 'password', value: typed || '', placeholder: '노션 토큰', 'aria-label': '노션 토큰', autocomplete: 'off', spellcheck: 'false', onkeydown: e => { if (e.key === 'Enter') join.click(); } }), join = btn('link', '연결', async () => { if (!field.value.trim()) { field.focus(); return; } await post('/api/notion/connect', { token: field.value }); field.remove(); await draw(); toast('연결했어요. 문서의 더 보기에서 올릴 수 있어요.'); }, 'go');
    box.replaceChildren(h('h2', null, '노션'), h('p', { class: 'small' }, '연결하면 문서를 노션에 올릴 수 있어요. 요금은 들지 않아요.'), h('div', { class: 'one-line' }, field, acts(join)),
      h('details', { class: 'small' }, h('summary', null, '토큰 만들기'), h('ol', null, h('li', null, '노션 개발자 화면에서 Personal access tokens를 여세요.'), h('li', null, 'New token을 누르고 이름을 적은 뒤 Notion API를 고르세요.'), h('li', null, '만들어진 토큰은 한 번만 보여요. 복사해서 위에 붙여넣으세요.')), h('div', { class: 'bar' }, h('p', { class: 'small' }, '회사 워크스페이스는 관리자가 허용해야 할 수 있어요.'), acts(way('out', '안내', GUIDE)))),
      h('p', { class: 'small' }, '토큰은 이 PC에만 두고, 휴대폰과 두 AI에게는 보내지 않아요.'));
  }
  return { el: box, draw };
}

// 올릴 곳 고르기. 적으면 노션에서 찾는다
function choosePlace(at, run) {
  const rows = h('div', { class: 'rowsof' }); let timer = 0, turn = 0; const word = h('input', { type: 'text', placeholder: '노션 페이지 찾기', 'aria-label': '노션 페이지 찾기', spellcheck: 'false', oninput: () => { clearTimeout(timer); timer = setTimeout(fill, 350); } });
  const line = (p, note) => h('button', { type: 'button', onclick: () => { box.hidePopover(); run(p); } }, p.top ? dualLensIcon('docs') : p.icon ? h('i', null, p.icon) : dualLensIcon('page'), h('span', null, p.title), note && h('small', null, note));
  async function fill() { const n = ++turn, q = word.value.trim(), top = q ? [] : [line({ top: true, title: '맨 위' }, '개인 페이지')]; if (!rows.firstChild) rows.replaceChildren(h('p', { class: 'small' }, '찾는 중')); try { const { places } = await get(`/api/notion/places?q=${encodeURIComponent(q)}`); if (n === turn) rows.replaceChildren(...top, ...places.map(p => line(p)), ...(places.length || top.length ? [] : [h('p', { class: 'small' }, '없어요. 다른 말로 찾아보세요.')])); } catch (e) { if (n === turn) rows.replaceChildren(h('p', { class: 'small bad' }, e.message)); } }
  const box = float(at, h('div', { class: 'menu sheet pics', 'aria-label': '올릴 곳' }, word, rows), true); word.focus(); fill();
}

const STEP = { check: '노션과 맞춰 보는 중', make: '페이지를 만드는 중', write: '글을 올리는 중', note: '마무리하는 중' };
// 문서 위에 펼치는 칸. 다른 곳에 갔다 와도 올리는 일은 이어진다
export async function uploadBox(id, { flush, shut }) {
  const box = h('div', { class: 'box' }); let s = null, to = null, fresh = false, whole = true, timer = 0, dead = false, told = false;
  const read = async () => { s = await get(`/api/notion?id=${encodeURIComponent(id)}`); if (!dead) draw(); };
  const up = async more => { await flush(); told = true; await post('/api/notion/up', { id, alone: !whole, ...(to && { to, fresh }), ...more }); await read(); };
  const head = (...tools) => bar(h('h2', null, '노션에 올리기'), ...tools, tool('close', '닫기', () => { drop(); shut(); }));
  function draw() {
    clearTimeout(timer); const j = s.job, here = j?.doc === id;
    if (!s.on) { box.replaceChildren(head(), h('p', { class: 'small' }, '먼저 설정에서 노션을 연결해 주세요.'), acts(btn('settings', '설정', () => go('settings'), 'go'))); return; }
    if (j?.state === 'run') {
      timer = setTimeout(() => read().catch(() => { timer = setTimeout(read, 3000); }), 600);
      box.replaceChildren(head(), h('p', { role: 'status' }, here ? '' : `${j.title || '제목 없음'}: `, STEP[j.step] || '올리는 중', j.total ? h('span', { class: 'small' }, ` ${j.done}/${j.total}`) : null), h('progress', { max: j.total || 1, value: j.done, 'aria-label': '올린 만큼' }), acts(btn('stop', '멈춤', () => post('/api/notion/stop')))); return;
    }
    if (here && j.state === 'ask') { box.replaceChildren(head(), h('p', null, `노션에서도 고친 문서가 ${j.clash.length}개 있어요.`), h('div', { class: 'rows' }, j.clash.map(d => row(called(d), null, open(d.url)))), h('p', { class: 'small' }, '덮어쓰면 노션에서 고친 글이 사라져요. 남기면 이 문서들만 빼고 올려요.'), acts(btn('pin', '남기기', () => up({ clash: 'skip' })), btn('save', '덮어쓰기', () => up({ clash: 'over' })))); return; }
    const place = to || (s.up ? null : s.to), at = h('div', { class: 'rows' }), change = key('folder', '변경', () => choosePlace(change, p => { to = p; fresh = !!s.up; draw(); }));
    if (s.up && !to) at.append(row('노션에 있음', `${ago(s.up.at)} 올림`, acts(change, open(s.up.url)))); else at.append(row('올릴 곳', place ? called(place) : '아직 고르지 않았어요', change));
    if (s.kids) at.append(row('하위 문서', `${s.kids}개를 함께 올려요.`, toggle('하위 문서', whole, async on => { whole = on; })));
    const r = here && told && j.state === 'done' && j.result, did = r && [r.made && `새로 ${r.made}개`, r.changed && `고침 ${r.changed}개`, r.same && `그대로 ${r.same}개`, r.kept && `남김 ${r.kept}개`].filter(Boolean).join(', '), bad = here && told && ['error', 'stopped'].includes(j.state) && j.error;
    box.replaceChildren(head(), ...[r && h('p', { role: 'status' }, `올렸어요. ${did}`), r?.left && h('p', { class: 'small' }, `너무 크거나 없는 그림 ${r.left}개는 빼고 이름만 적었어요.`), bad && h('p', { class: 'bad', role: 'alert' }, bad, j.state === 'stopped' ? ' 다시 올리면 이어서 해요.' : ''), at, h('p', { class: 'small' }, s.up && fresh ? '그곳에 새로 만들어요. 전에 올린 페이지는 노션에 그대로 남아요.' : s.up ? '바뀐 곳만 노션에 넣어요. 노션에서 고친 글은 여기로 오지 않아요.' : '이 PC의 문서는 그대로 두고 노션에 똑같이 만들어요.'), acts(btn('send', '올리기', () => up({}), 'go'))].filter(Boolean));
    if (r && to) { to = null; fresh = false; draw(); }
  }
  const drop = () => { dead = true; clearTimeout(timer); }; await read(); return { el: box, drop };
}
