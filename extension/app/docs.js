// 문서 화면. 왼쪽의 문서 목록, 문서 하나, 이전 버전, 휴지통, 가져오기, 그리고 질문에 붙일 문서 고르기. 파일은 도우미의 docs.js가 쓴다.
import { h, act, acts, ago, bar, btn, call, copy, diffLines, face, flip, get, go, key, post, row, sendFile, state, threads, tool, toast, PHONE, EXT, LENS, PANEL, choose, settled, enter, link as threadLink } from './app.js';
import { faces, float, menu } from './float.js';
import { baseView, propPanel } from './base.js';
import { uploadBox } from './notion.js';

let all = [], fav = [], byId = new Map(), listed = -1; const said = 'dl-tree', opened = new Set((() => { try { return JSON.parse(localStorage.getItem(said)) || []; } catch { return []; } })());
const remember = () => { try { localStorage.setItem(said, JSON.stringify([...opened].filter(id => byId.has(id) || id[0] === '-'))); } catch { /* 이번만 쓴다 */ } };
export const page = id => byId.get(id), nameOf = d => d?.title || '제목 없음', docLink = id => `#d:${id}`;
export const faceOf = d => d?.icon ? h('i', { class: 'fc' }, d.icon) : dualLensIcon(d?.kind === 'base' ? 'table' : 'page');
export async function load(rev) { if (rev !== undefined && rev === listed) return; const r = await get('/api/docs'); all = r.docs; fav = r.fav; byId = new Map(all.map(d => [d.id, d])); listed = rev ?? -1; paint(); }
export const pages = () => all.filter(d => !d.template), last = () => { let id = null; try { id = localStorage.getItem('dl-doc'); } catch { /* 없으면 처음 것 */ } return byId.has(id) ? id : pages().find(d => !d.parent)?.id || null; };

const pictures = new Map();
export const picture = name => { if (!pictures.has(name)) pictures.set(name, call('GET', `/api/docs/file?name=${encodeURIComponent(name)}`).then(r => r.blob()).then(b => URL.createObjectURL(b)).catch(e => { pictures.delete(name); throw e; })); return pictures.get(name); };
async function upload(file) { // 큰 사진은 줄이고, 움직이는 그림은 그대로 둔다
  let data = file; if (file.type !== 'image/gif' && (file.size > 3e6 || !/^image\/(png|jpeg|webp)$/.test(file.type))) { const bmp = await createImageBitmap(file).catch(() => { throw new Error('그림을 읽지 못했어요.'); }), k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) }), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); data = await new Promise(r => c.toBlob(r, 'image/jpeg', .88)); }
  const url = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('그림을 읽지 못했어요.')); r.readAsDataURL(data); }); return (await post('/api/docs/file', { data: url })).name;
}
export async function create(more) { const { id } = await post('/api/docs', more); if (more.parent) { opened.add(more.parent); remember(); } await load(); return id; }
const start = async more => { const id = await create(more); go(`d:${id}`); }, templates = () => all.filter(d => d.template && !d.parent);

/* ---------- 왼쪽 목록 ---------- */

const find = h('input', { type: 'search', placeholder: '문서와 주석 찾기', 'aria-label': '문서와 주석 찾기', oninput: () => { clearTimeout(waiting); waiting = setTimeout(search, 180); } }); let waiting = 0, asked = 0;
const bring = h('input', { type: 'file', accept: '.zip,.md,.csv', hidden: true, onchange: () => { const f = bring.files[0]; bring.value = ''; if (f) act(more, () => importing(f))(); } }), more = key('plus', '추가', () => addMenu(more), 'ico go');
const rows = h('div', { class: 'tree', role: 'tree', 'aria-label': '문서' }), found = h('div', { class: 'tree', hidden: true });
export const tree = h('div', { class: 'docs', hidden: true }, h('div', { class: 'find' }, find, more), rows, found, bring);
async function importing(f) { toast(`${f.name}을 가져오는 중이에요.`); const r = await sendFile(`/api/docs/import?name=${encodeURIComponent(f.name)}`, f); await load(); toast(`문서 ${r.count}개를 가져왔어요.${r.skip ? ` 그림이 아닌 첨부 파일 ${r.skip}개는 뺐어요.` : ''}`); go(`d:${r.first}`); }
function addMenu(at, parent = '') {
  menu(at, [{ icon: 'page', name: '빈 문서', run: () => act(more, () => start({ parent }))() }, { icon: 'table', name: '데이터베이스', run: () => act(more, () => start({ parent, kind: 'base' }))() }, templates().length && { icon: 'template', name: '템플릿', run: () => menu(at, templates().map(t => ({ mark: t.icon, icon: t.icon ? '' : 'page', name: nameOf(t), run: () => act(more, () => start({ from: t.id, parent }))() })), { label: '템플릿' }) }, !parent && { icon: 'bring', name: '가져오기', note: '노션 zip, md, csv', run: () => bring.click() }], { label: '추가', right: true });
}
async function search() {
  const word = find.value.trim(), me = ++asked; rows.hidden = !!word; found.hidden = !word; if (!word) return; const r = (await get(`/api/docs/search?q=${encodeURIComponent(word)}`).catch(() => ({ found: [] }))).found; if (me !== asked) return;
  const w = word.toLowerCase(), notes = threads.filter(t => `${t.text} ${t.last} ${t.title} ${t.site}`.toLowerCase().includes(w)).slice(0, 20), hit = (href, pic, name, note) => h('a', { class: 'hit', href }, pic, h('span', null, h('b', null, name), note && h('span', { class: 'small' }, note)));
  found.replaceChildren(...[r.length && h('h3', null, '문서'), ...r.map(d => hit(docLink(d.id), faceOf(d), nameOf(d), d.text || d.near)), notes.length && h('h3', null, '주석'), ...notes.map(t => hit(threadLink(t.id), dualLensIcon('notes'), t.text, t.title || t.site)), !r.length && !notes.length && h('p', { class: 'small none' }, '찾는 것이 없어요.')].filter(Boolean));
}
const now = () => { const m = /^#d:([a-z0-9]+)/i.exec(location.hash); return m && m[1]; }, kidsOf = id => all.filter(d => d.parent === id && !d.row);
function lineOf(d, depth, star) {
  const kids = star ? [] : kidsOf(d.id), open = opened.has(d.id), el = h('div', { class: 'leaf', role: 'treeitem', 'aria-level': depth + 1, 'aria-expanded': kids.length ? String(open) : null, style: `--d:${depth}`, 'data-id': d.id }, h('button', { type: 'button', class: 'tw', 'aria-label': open ? '접기' : '펼치기', disabled: !kids.length, onclick: () => { opened[open ? 'delete' : 'add'](d.id); remember(); paint(); } }, kids.length ? dualLensIcon('next2') : null),
    h('a', { href: docLink(d.id), 'aria-current': d.id === now() && 'page', draggable: 'false' }, faceOf(d), h('span', null, nameOf(d))), !star && !d.template && h('button', { type: 'button', class: 'ico sub', 'data-tip': '안에 추가', 'aria-label': '안에 추가', onclick: e => addMenu(e.currentTarget, d.id) }, dualLensIcon('plus')));
  el.addEventListener('contextmenu', e => { e.preventDefault(); leafMenu(d, { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }); }); return el;
}
const leafMenu = (d, at, done) => menu(at, [!d.template && { icon: 'star', name: fav.includes(d.id) ? '즐겨찾기 빼기' : '즐겨찾기', run: () => act(more, async () => { await post('/api/doc/star', { id: d.id, on: !fav.includes(d.id) }); await load(); })() }, { icon: 'copy', name: '복제', run: () => act(more, () => start({ from: d.id, parent: d.parent, template: !!d.template }))() }, { icon: 'trash', name: '삭제', run: () => act(more, () => remove(d.id, done))() }]);
async function remove(id) { const up = byId.get(id)?.parent, here = view1?.id === id || view1?.under(id); if (here) await view1.flush(); await post('/api/doc/remove', { id }); await load(); toast('휴지통으로 옮겼어요.'); if (here) { view1?.drop(); up && byId.has(up) ? go(`d:${up}`) : go('docs'); } }
const head = (k, name) => { const open = !opened.has(k); return h('button', { type: 'button', class: 'part', 'aria-expanded': String(open), onclick: () => { opened[open ? 'add' : 'delete'](k); remember(); paint(); } }, name, dualLensIcon('next2')); };
function paint() {
  if (drag?.on) return; const out = [], put = (id, depth) => { for (const d of all.filter(x => x.parent === id && !x.row && !x.template)) { out.push(lineOf(d, depth)); if (opened.has(d.id)) put(d.id, depth + 1); } };
  const stars = fav.map(id => byId.get(id)).filter(Boolean), own = templates(); if (stars.length) { out.push(head('-fav', '즐겨찾기')); if (!opened.has('-fav')) out.push(...stars.map(d => lineOf(d, 0, true))); }
  out.push(head('-docs', '문서')); if (!opened.has('-docs')) { const n = out.length; put('', 0); if (out.length === n) out.push(h('p', { class: 'small none' }, '아직 문서가 없어요. 위의 추가를 눌러 시작하세요.')); }
  if (own.length) { const open = opened.has('-tpl'); out.push(h('button', { type: 'button', class: 'part', 'aria-expanded': String(open), onclick: () => { opened[open ? 'delete' : 'add']('-tpl'); remember(); paint(); } }, '템플릿', dualLensIcon('next2'))); if (open) out.push(...own.map(d => lineOf(d, 0, true))); }
  out.push(h('a', { class: 'part', href: '#trash', 'aria-current': location.hash === '#trash' && 'page' }, '휴지통', dualLensIcon('trash'))); const top = rows.scrollTop; rows.replaceChildren(...out); rows.scrollTop = top;
}
export const mark = () => paint();
// 끌어서 차례를 바꾸거나 다른 문서 안에 넣는다
let drag = null; rows.addEventListener('pointerdown', e => { const l = e.target.closest('.leaf'); if (e.button || e.pointerType === 'touch' || !l || e.target.closest('button') || byId.get(l.dataset.id)?.template) return; drag = { id: l.dataset.id, el: l, x: e.clientX, y: e.clientY }; });
addEventListener('pointermove', e => {
  if (!drag) return; if (!drag.on) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return; drag.on = true; drag.el.classList.add('lift'); document.body.dataset.drag = ''; } e.preventDefault(); rows.querySelectorAll('[data-drop]').forEach(x => delete x.dataset.drop);
  const l = document.elementFromPoint(e.clientX, e.clientY)?.closest('.leaf'); drag.to = null; if (!l || l === drag.el || !rows.contains(l)) return; const d = byId.get(l.dataset.id), r = l.getBoundingClientRect(), k = (e.clientY - r.top) / r.height; for (let p = d; p; p = byId.get(p.parent)) if (p.id === drag.id) return; if (d.template) return;
  const where = k < .28 ? 'before' : k > .72 && !(opened.has(d.id) && kidsOf(d.id).length) ? 'after' : 'in'; l.dataset.drop = where; const next = all.filter(x => x.parent === d.parent && !x.row && !x.template), i = next.indexOf(d); drag.to = where === 'in' ? { parent: d.id } : { parent: d.parent, before: where === 'before' ? d.id : next[i + 1]?.id || '' };
});
addEventListener('pointerup', () => { const d = drag; drag = null; if (!d?.on) return; delete document.body.dataset.drag; const stop = e => { e.preventDefault(); e.stopPropagation(); }; addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => removeEventListener('click', stop, true)); if (d.to) { if (d.to.before === d.id) return paint(); if (d.to.parent) opened.add(d.to.parent); post('/api/doc/move', { id: d.id, ...d.to }).then(() => load(), e => { toast(e.message); paint(); }); } else paint(); });

/* ---------- 문서 하나 ---------- */

let view1 = null; // 지금 열린 문서
export const homeView = () => ({ key: 'docs', el: h('div', { class: 'page slim' }, h('div', { class: 'box empty' }, dualLensIcon('docs'), h('h1', null, '문서'), h('p', null, '이 PC의 저장 폴더에 .md 파일로 저장돼요. 노션에서 내보낸 zip도 가져올 수 있어요.'), acts(key('bring', '가져오기', () => bring.click()), btn('page', '새 문서', () => start({}), 'go')))) });
export async function docView(id) {
  const [first, { editor }] = await Promise.all([get(`/api/doc?id=${encodeURIComponent(id)}`).then(r => r.doc), import('./editor.js'), load(state.rev)]); let doc = first, version = doc.version, sent = doc.text, timer = 0, busy = null, dead = false, clash = null; try { if (!doc.template) localStorage.setItem('dl-doc', id); } catch { /* 다음에는 처음 것을 연다 */ }
  const told = h('span', { class: 'small told', role: 'status' }), say = t => { told.textContent = t; }, body = h('div', { class: 'doc-body' }), top = h('div', { class: 'doc-top' }), under = h('div', { class: 'doc-more' }), warn = h('div', { class: 'box clash', hidden: true }), extra = h('div', { hidden: true }), barEl = h('div', { class: 'keybar plate', hidden: true });

  // 저장. 적기를 멈추면 0.8초 뒤에, 다른 곳으로 가면 바로 한다
  const dirty = () => ed && !dead && !clash && ed.text() !== sent; const soon = () => { say('적는 중'); clearTimeout(timer); timer = setTimeout(() => save().catch(e => say(e.message)), 800); };
  async function save(force) {
    clearTimeout(timer); if (busy) await busy.catch(() => {}); if (!ed || dead || (clash && !force)) return; const text = ed.text(); moves++; if (text === sent && !force) { say(''); return; }
    busy = post('/api/doc', { id, text, version, ...(force && { force }) }); try { const r = await busy; version = r.version; sent = text; clash = null; warn.hidden = true; say('저장함'); setTimeout(() => { if (told.textContent === '저장함') say(''); }, 1500); if (ed.text() !== text) soon(); } catch (e) {
      if (e.status === 409 && e.body?.version) { clash = e.body; say(''); warn.replaceChildren(bar(h('p', null, '다른 곳에서 먼저 고쳤어요. 어느 쪽을 남길까요?'), key('retry', '불러오기', () => { const c = clash; clash = null; warn.hidden = true; version = c.version; sent = c.text; ed.set(c.text); }), btn('save', '덮어쓰기', () => save(true), 'go'))); warn.hidden = false; } else { say('저장하지 못했어요'); timer = setTimeout(() => save().catch(() => {}), 4000); throw e; }
    } finally { busy = null; moves++; }
  }
  const flush = async () => { clearTimeout(naming); if (title.value.trim() !== doc.title) await name(); if (dirty()) await save(); };

  // 제목과 아이콘
  let naming = 0, moves = 0; const patch = async more => { moves++; doc = { ...doc, ...(await post('/api/doc/patch', { id, ...more })).doc }; await load(); }, name = () => patch({ title: title.value.trim() });
  const title = h('textarea', { class: 'doc-title', rows: 1, value: doc.title, placeholder: '제목 없음', 'aria-label': '제목', maxlength: 200, spellcheck: 'false', oninput: () => { if (title.value.includes('\n')) title.value = title.value.replace(/\s*\n\s*/g, ' '); clearTimeout(naming); naming = setTimeout(() => name().catch(e => toast(e.message)), 900); }, onkeydown: e => { if ((e.key === 'Enter' || (e.key === 'ArrowDown' && title.selectionStart === title.value.length)) && !e.isComposing) { e.preventDefault(); ed?.focus(); } } });
  const icon = h('button', { type: 'button', class: 'doc-icon', 'aria-label': '아이콘', onclick: () => faces(icon, doc.icon, v => patch({ icon: v }).then(paintHead, e => toast(e.message)), true) });
  const star = key('star', '즐겨찾기', act(null, async () => { await post('/api/doc/star', { id, on: !fav.includes(id) }); await load(); paintHead(); }), 'ico'), dots = key('more', '더 보기', () => menu(dots, [
    { icon: 'copy', name: '복제', run: () => act(dots, async () => { await flush(); await start({ from: id, parent: doc.parent, template: !!doc.template }); })() }, doc.template ? { icon: 'page', name: '이 템플릿으로 쓰기', run: () => act(dots, () => start({ from: id }))() } : { icon: 'template', name: '템플릿으로 저장', run: () => act(dots, async () => { await flush(); await create({ from: id, template: true, title: nameOf(doc) }); toast('템플릿에 넣었어요. 추가에서 고를 수 있어요.'); })() },
    doc.kind !== 'base' && { icon: 'history', name: '이전 버전', run: () => act(dots, history)() }, doc.kind !== 'base' && { icon: 'text', name: '마크다운 복사', run: () => copy(ed.text()) }, !PHONE && { icon: 'take', name: '내보내기', note: '노션용 zip', run: () => act(dots, async () => { await flush(); const b = await (await call('GET', `/api/docs/export?id=${id}`)).blob(), a = h('a', { href: URL.createObjectURL(b), download: `${nameOf(doc).replace(/[<>:"/\\|?*]/g, ' ')}.zip` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); })() }, !PHONE && !doc.template && { icon: 'send', name: '올리기', note: '노션', run: () => act(dots, upload1)() }, { icon: 'trash', name: '삭제', run: () => act(dots, () => remove(id))() },
  ], { label: '문서', right: true }), 'ico');
  const path = h('nav', { class: 'crumbs', 'aria-label': '위 문서' });
  function paintHead() {
    icon.replaceChildren(doc.icon ? doc.icon : dualLensIcon(doc.kind === 'base' ? 'table' : 'page')); icon.toggleAttribute('data-none', !doc.icon); star.setAttribute('aria-pressed', String(fav.includes(id))); star.hidden = !!doc.template;
    path.replaceChildren(...[!PHONE && innerWidth >= 800 ? null : h('a', { href: '#docs' }, '문서'), doc.template && h('span', null, '템플릿'), ...doc.crumbs.map(c => h('a', { href: docLink(c.id) }, nameOf(c)))].filter(Boolean)); if (document.activeElement !== title && title.value.trim() !== doc.title) title.value = doc.title;
    under.replaceChildren(...(doc.links?.length ? [h('p', { class: 'small' }, '이 문서로 걸린 링크'), h('div', { class: 'chips' }, doc.links.map(l => h('a', { class: 'chip', href: docLink(l.id) }, faceOf(l), nameOf(l))))] : []));
  }
  // 하위 문서는 글에 링크로 넣지 않았어도 여기서 보인다
  const subs = h('div', { class: 'chips subs' }), paintSubs = () => { const kids = doc.kind === 'base' ? [] : kidsOf(id); subs.replaceChildren(...kids.map(k => h('a', { class: 'chip', href: docLink(k.id) }, faceOf(k), nameOf(k)))); subs.hidden = !kids.length; };

  /* 노션에 올리기 */
  let sending = null; const upload1 = async () => { await flush(); sending?.drop(); sending = await uploadBox(id, { flush, shut: () => { extra.hidden = true; extra.replaceChildren(); } }); extra.replaceChildren(h('div', { class: 'past-list' }, sending.el)); extra.hidden = false; extra.scrollIntoView({ block: 'nearest' }); };

  /* 이전 버전 */
  async function history() {
    await flush(); sending?.drop(); const { versions } = await get(`/api/doc/history?id=${id}`); extra.hidden = false; const shut = () => { extra.hidden = true; extra.replaceChildren(); };
    const one = v => { const lines = h('div', { class: 'diff' }), el = h('details', { class: 'file', ontoggle: async () => { if (!el.open || lines.firstChild) return; try { const d = await get(`/api/doc/version?id=${id}&at=${v.at}`); lines.append(...(d.hunks.length ? diffLines(d) : [h('p', { class: 'small' }, '지금 글과 같아요.')])); } catch (e) { lines.append(h('p', { class: 'small bad' }, e.message)); } } }, h('summary', null, h('span', null, h('span', null, new Date(v.at).toLocaleString('ko', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })), h('span', { class: 'small' }, ago(new Date(v.at).toISOString())))), h('p', { class: 'small' }, '−는 그때 있던 줄, +는 지금 있는 줄이에요.'), lines, acts(btn('undo', '복원', async () => { await post('/api/doc/back', { id, at: v.at }); shut(); await update(); toast('그때 글로 돌렸어요. 지금까지의 글도 이전 버전에 남아 있어요.'); }, 'go'))); return el; };
    extra.replaceChildren(h('div', { class: 'box past-list' }, bar(h('h2', null, '이전 버전'), tool('close', '닫기', shut)), versions.length ? versions.map(one) : h('p', { class: 'small' }, '아직 없어요. 글을 고치면 10분에 하나씩 남아요.'))); extra.scrollIntoView({ block: 'nearest' });
  }

  /* 두 AI에게 묻거나 고쳐 달라고 하기 */
  let mode = 'ask'; const words = h('textarea', { id: 'more', rows: 1, 'aria-label': '이 문서에 대해 묻기', onkeydown: e => { if (enter(e)) sendBtn.click(); } }), ways = dualLensWays(choose), swap = doc.kind !== 'base' && flip('무엇을 할지', [['ask', 'chat', '질문'], ['edit', 'edit', '수정']], mode, m => { mode = m; hint(); words.focus(); });
  const hint = () => { words.placeholder = mode === 'edit' ? PHONE ? '어떻게 고칠까요?' : '어떻게 고칠까요? 바뀐 곳을 보고 적용해요' : PHONE ? '둘에게 묻기' : '이 문서에 대해 둘에게 묻기'; face(sendBtn, mode === 'edit' ? 'edit' : 'ask', mode === 'edit' ? '맡기기' : '묻기'); };
  const sendBtn = btn('ask', '묻기', async () => { const text = words.value.trim(); if (!text) { words.focus(); return; } await flush(); await settled; const { thread } = await post('/api/threads', { kind: 'text', title: nameOf(doc), text, ask: true, ...(mode === 'edit' ? { edit: id, docs: [] } : { docs: [id] }) }); words.value = ''; go(`t:${encodeURIComponent(thread.id)}`); }, 'go'), dock = h('div', { class: 'dock asks' }, words, h('div', { class: 'choice' }, ways.el), swap, acts(sendBtn)); hint(); const sync = () => ways.set({ agents: state.agents, ways: state.ways, prompts: state.prompts, projects: [] }); sync();

  const pageEl = h('article', { class: `page doc${doc.kind === 'base' ? ' wide' : ''}` }, top, warn, extra, body, subs, under); top.append(h('div', { class: 'bar' }, h('div', { class: 'where-am' }, path, told), acts(star, dots)), h('div', { class: 'title-row' }, icon, title));
  let ed = null, table = null, side = null;
  if (doc.kind === 'base') { table = baseView(id, { doc }); body.append(table.el); body.classList.add('full'); }
  else {
    if (doc.base) { side = propPanel(doc, async () => { doc = { ...doc, ...(await get(`/api/doc?id=${id}`)).doc }; side.set(doc); }); top.append(side.el); }
    ed = editor(doc.text, { picture, upload, page, pages, copy, open: x => go(`d:${x}`), saved: () => save(), onchange: soon, bar: matchMedia('(pointer:coarse)').matches ? barEl : null, base: (x, t) => { const d = page(x); return d ? baseView(x, { embed: true }) : { el: h('p', { class: 'small' }, `${t || '데이터베이스'}를 찾지 못했어요.`) }; }, make: async (kind, t) => { const x = await create({ parent: id, kind, title: t }); return { id: x, title: page(x)?.title || '제목 없음' }; } });
    body.append(ed.el); pageEl.addEventListener('click', e => { if ((e.target === pageEl || e.target === body || e.target === ed.el) && e.clientY > (ed.view.dom.lastElementChild?.getBoundingClientRect().bottom || 0)) ed.end(); }); pageEl.addEventListener('scroll', () => ed.refit(), { passive: true }); ed.fresh();
  }
  paintHead(); paintSubs();
  async function update() {
    if (dead) return; await load(state.rev); dispatchEvent(new Event('dl-docs')); if (!byId.has(id)) { const back = view1 === self; self.drop(); if (back) go('docs'); return; } const was = moves, d = (await get(`/api/doc?id=${encodeURIComponent(id)}`)).doc; if (dead || was !== moves || busy) return; /* 읽는 사이에 저장한 것보다 낡은 글이다. 저장한 뒤에 다시 불린다 */ const typing = dirty() || busy; doc = { ...d }; paintHead(); paintSubs(); side?.set(doc); table?.update(doc);
    if (ed) { ed.fresh(); if (!clash && d.version !== version && !typing) { version = d.version; sent = d.text; ed.set(d.text); } else if (d.version !== version && d.text === sent) version = d.version; }
  }
  const self = { id, el: [pageEl, barEl, dock], key: `d:${id}`, update, sync, flush, under: x => doc.crumbs.some(c => c.id === x), drop() { dead = true; sending?.drop(); }, async leave() { sending?.drop(); if (view1 === self) view1 = null; try { if (!dead) { if (clash) { await save(true); toast('다른 곳에서 고친 글은 이전 버전에 남아 있어요.'); } else await flush(); } } catch (e) { toast(`저장하지 못했어요. ${e.message}`); } dead = true; ed?.destroy(); table?.destroy?.(); }, paste: f => ed?.images([f]), started() { view1 = self; if (!doc.title && !doc.text && !matchMedia('(pointer:coarse)').matches) title.focus(); } }; return self;
}
addEventListener('beforeunload', () => { view1?.flush().catch(() => {}); }); document.addEventListener('visibilitychange', () => { if (document.hidden) view1?.flush().catch(() => {}); });

export const lost = () => { try { localStorage.removeItem('dl-doc'); } catch { /* 없던 셈 친다 */ } go('docs'); }; // 지워진 문서의 주소
export async function trashView() {
  const list = h('div', { class: 'box' }), fill = async () => { const { trash } = await get('/api/docs/trash'); list.replaceChildren(...(trash.length ? trash.map(t => row([faceOf(t), nameOf(t)], ago(t.at), acts(btn('undo', '복원', async () => { const { id } = await post('/api/docs/restore', { key: t.key }); await load(); go(`d:${id}`); })))) : [h('p', { class: 'small' }, '비어 있어요. 삭제한 문서가 여기에 남아요.')])); }; await fill();
  return { key: 'trash', el: h('div', { class: 'page slim' }, bar(h('h1', null, '휴지통'), !PHONE && !EXT && btn('folder', '폴더', () => post('/api/folder', {}))), list), update: fill };
}

/* ---------- 질문에 붙일 문서 고르기 ---------- */

// 버튼 하나와 고른 문서들. Claude와 GPT가 함께 읽는다
export function picker(ids = []) {
  const chosen = new Set(ids), el = h('div', { class: 'papers' }), count = h('span', null, '문서'), button = h('button', { type: 'button', class: 'one paper', 'aria-label': '함께 볼 문서', onclick: () => open() }, dualLensIcon('page'), count), paintIt = () => { el.replaceChildren(...[...chosen].map(id => h('span', { class: 'chip' }, faceOf(page(id)), nameOf(page(id)), h('button', { type: 'button', 'aria-label': '빼기', onclick: () => { chosen.delete(id); paintIt(); } }, dualLensIcon('close'))))); el.hidden = !chosen.size; count.textContent = chosen.size ? `문서 ${chosen.size}` : '문서'; };
  const open = async () => {
    await load(state.rev).catch(e => toast(e.message)); const rowsOf = h('div', { class: 'rowsof' }), fill = (w = '') => rowsOf.replaceChildren(...pages().filter(d => !w || d.title.toLowerCase().includes(w)).slice(0, 60).map(d => h('button', { type: 'button', role: 'menuitemcheckbox', 'aria-checked': String(chosen.has(d.id)), onclick: e => { if (chosen.has(d.id)) chosen.delete(d.id); else if (chosen.size >= 10) return toast('열 개까지 고를 수 있어요.'); else chosen.add(d.id); e.currentTarget.setAttribute('aria-checked', String(chosen.has(d.id))); paintIt(); } }, faceOf(d), h('span', null, nameOf(d)), d.parent && h('small', null, nameOf(page(d.parent))))));
    const word = h('input', { type: 'text', placeholder: '함께 볼 문서', 'aria-label': '함께 볼 문서', spellcheck: 'false', oninput: () => fill(word.value.trim().toLowerCase()) }); fill(); float(button, h('div', { class: 'menu sheet pics' }, word, pages().length ? rowsOf : h('p', { class: 'small' }, '아직 문서가 없어요.')), true); word.focus();
  };
  load(state.rev).then(() => { for (const id of chosen) if (!page(id)) chosen.delete(id); paintIt(); }, () => {}); paintIt(); return { el, button, get ids() { return [...chosen]; }, set(next) { chosen.clear(); next.filter(id => page(id)).forEach(id => chosen.add(id)); paintIt(); }, clear() { chosen.clear(); paintIt(); } };
}
// 답을 문서로 저장한다. 새 문서이거나 이미 있는 문서의 끝이다
export async function keep(at, id, turn, who, both) {
  await load(state.rev); const put = more => act(at, async () => { const r = await post('/api/thread/keep', { id, turn, who, ...more }); toast('문서로 저장했어요.'); if (PANEL) window.open(`/${docLink(r.id)}`); else go(`d:${r.id}`); })();
  menu(at, [{ icon: 'plus', name: '새 문서', run: () => put({}) }, both && { icon: 'plus', name: '새 문서에 두 답 모두', run: () => put({ who: '' }) }, ...pages().filter(d => !d.row).map(d => ({ mark: d.icon, icon: d.icon ? '' : d.kind === 'base' ? 'table' : 'page', name: nameOf(d), note: d.kind === 'base' ? '새 줄' : '끝에 붙이기', run: () => put({ to: d.id }) }))], { label: '저장할 곳', right: true, find: '저장할 곳' });
}
// 두 AI 가운데 하나가 새로 쓴 문서. 저장을 누르면 문서가 된다
export function drafted(t, i, who, text, refresh) {
  const d = t.turns[i].answers[who].draft, open = id => { if (PANEL) window.open(`/${docLink(id)}`); else go(`d:${id}`); };
  const save = async () => { const { id } = await post('/api/thread/new', { id: t.id, turn: i, who }); toast('문서로 저장했어요.'); await load(); await refresh(); if (!PANEL && !LENS) open(id); };
  return h('section', { class: 'changes', 'aria-label': '새 문서' }, h('div', { class: 'bar' }, h('div', null, h('h3', null, d.title || '제목 없음'), h('p', { class: 'small' }, d.id ? '문서에 저장했어요.' : '저장을 누르면 문서에 들어가요.')), acts(!d.id ? btn('save', '저장', save, 'go') : LENS ? null : key('page', '열기', async () => { const r = await post('/api/thread/new', { id: t.id, turn: i, who }); await load(); open(r.id); }))), h('div', { class: 'draft', tabindex: '0', role: 'region', 'aria-label': '미리 보기' }, text));
}
// 두 AI 가운데 하나가 고친 문서. 바뀐 줄을 보고 적용한다
export function edited(t, i, who) {
  const e = t.turns[i].edit, at = `id=${encodeURIComponent(t.id)}&turn=${i}&who=${who}`, lines = h('div', { class: 'diff' }, h('p', { class: 'small' }, '여는 중')), note = h('p', { class: 'small' }), sum = h('span'), used = e.used === who, box = h('section', { class: 'changes', 'aria-label': '고친 문서' }, h('div', { class: 'bar' }, h('div', null, h('h3', null, '바뀐 곳', sum), note), acts(PANEL ? null : key('page', '열기', () => go(`d:${e.id}`)), used ? btn('undo', '되돌리기', () => post('/api/thread/doc', { id: t.id, turn: i, who, undo: true })) : btn('check', '적용', () => post('/api/thread/doc', { id: t.id, turn: i, who }), 'go'))), lines);
  get(`/api/thread/doc?${at}`).then(d => { sum.textContent = `+${d.add} −${d.del}`; note.textContent = d.gone ? '그 문서가 지워졌어요.' : d.same ? '문서와 같아요.' : used ? '문서에 적용했어요.' : e.used ? '다른 쪽이 고친 것을 적용했어요. 적용을 누르면 이것으로 바뀌어요.' : d.moved ? '그사이 문서가 바뀌었어요. 다시 물어봐 주세요.' : '적용을 누르면 문서가 바뀌어요.'; lines.replaceChildren(...diffLines(d)); if (d.gone || d.same || (!used && !e.used && d.moved)) box.querySelector('.acts .go')?.setAttribute('disabled', ''); }, x => lines.replaceChildren(h('p', { class: 'small bad' }, x.message))); return box;
}
