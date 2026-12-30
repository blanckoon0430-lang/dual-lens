// 노션에 올리기. 사용자가 올리기를 눌렀을 때만 노션에 말을 건다. 글을 블록으로 바꾸는 것은 notion-blocks.js이다.
// 문서 하나가 노션의 페이지 하나와, 데이터베이스는 노션의 데이터베이스와 짝이 된다. 짝은 docs/.notion.json에 워크스페이스마다 적는다.
//   { 워크스페이스: { to: 마지막으로 올린 곳, docs: { 번호: { id, kind, source(데이터 소스), up(들어 있는 곳), hash(올린 글), wires(링크가 가리킨 곳), edited(올린 뒤의 고친 때), url, at, blocks: [[블록, 지문]], cols: { 속성: { id, sent } } } } } }
// 다시 올리면 바뀐 블록만 바꾼다. 노션에서도 고친 문서는 어떻게 할지 물은 다음에만 덮어쓴다. 노션에 있는 페이지는 지우지 않는다.
import fs from 'node:fs';
import { digest } from './config.js';
import { kindOf } from './notion.js';
import { blocksOf, emojiOf, filesIn, schemaOf, valueOf, words } from './notion-blocks.js';

const HOST = process.env.DUAL_LENS_NOTION || 'https://api.notion.com', VERSION = '2026-03-11', GAP = Number(process.env.DUAL_LENS_NOTION_GAP ?? 350); // 한 번에 1초에 세 번까지
const MOST = 20 * 1024 * 1024, sleep = ms => new Promise(r => setTimeout(r, ms)), same = (a, b) => String(a).replaceAll('-', '') === String(b).replaceAll('-', '');
const oops = (code, message, more) => Object.assign(new Error(message), { code, friendly: true, more });
const pool = async (list, run, n = 3) => { const left = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (left.length) await run(left.shift()); })); };
const nameIn = p => (p.title ? p.title : Object.values(p.properties || {}).find(x => x.type === 'title')?.title || []).map(t => t.plain_text).join('') || '제목 없음';

export class NotionUp {
  // lock은 열쇠를 이 윈도우 계정만 풀 수 있게 잠그는 것이다({ seal, open }). 프로그램 없이 켜면 없다. web은 윈도우의 프록시 설정을 따르는 fetch이다
  constructor({ config, docs, lock, web = () => fetch, onChange = () => {}, log = () => {} }) { Object.assign(this, { config, docs, lock, web, onChange, log, job: null, slot: 0, books: new WeakMap() }); }

  /* ---------- 노션에 말 걸기 ---------- */

  token() { const c = this.config.notion; if (!c) throw oops(400, '먼저 노션을 연결해 주세요.'); if (!c.sealed) return c.token; try { return this.lock().open(c.token); } catch { throw oops(400, '노션 열쇠를 읽지 못했어요. 설정에서 다시 연결해 주세요.'); } }
  async call(method, path, body, { token = this.token(), form, job } = {}) {
    for (let k = 0; ; k++) {
      if (job?.stopped) throw oops(400, '멈췄어요.'); const at = Math.max(Date.now(), this.slot); this.slot = at + GAP; if (at > Date.now()) await sleep(at - Date.now()); if (job?.stopped) throw oops(400, '멈췄어요.');
      let r, j; try { r = await this.web()(`${HOST}/v1/${path}`, { method, redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(form ? 180000 : 60000), headers: { authorization: `Bearer ${token}`, 'notion-version': VERSION, ...(body && { 'content-type': 'application/json' }) }, body: form || (body && JSON.stringify(body)) }); j = await r.json().catch(() => ({})); }
      catch (e) { if (method === 'GET' && k < 2) { await sleep(800); continue; } this.log(`노션 ${method} ${path.split('?')[0]} ${e.name} ${e.cause?.code || e.cause?.message || e.message}`); throw oops(502, e.name === 'TimeoutError' ? '노션의 응답이 늦어요. 잠시 뒤에 다시 올려 주세요.' : '노션에 연결하지 못했어요. 인터넷을 확인해 주세요.'); }
      if (r.ok) return j; const wait = Number(r.headers.get('retry-after')); // 만드는 일은 두 번 만들 수 있으므로, 노션이 받지 않았다고 분명히 말한 때만 다시 한다
      if (k < 5 && ([429, 529].includes(r.status) || (r.status >= 500 && /GET|DELETE/.test(method)))) { const ms = wait > 0 ? wait * 1000 : 1000 * 2 ** k; this.slot = Math.max(this.slot, Date.now() + ms); continue; }
      this.log(`노션 ${method} ${path.split('?')[0]} ${r.status} ${j.code || ''} ${String(j.message || '').slice(0, 300)}`);
      throw Object.assign(oops(r.status === 401 ? 400 : r.status >= 500 ? 502 : r.status, { 401: '노션 토큰이 끝났거나 맞지 않아요. 새 토큰으로 다시 연결해 주세요.', 403: '이 토큰으로는 할 수 없는 일이에요. 노션에서 토큰의 권한을 확인해 주세요.', 404: '노션에서 그 페이지를 찾지 못했어요.', 429: '노션이 잠시 쉬라고 해요. 조금 뒤에 다시 올려 주세요.' }[r.status] || (r.status >= 500 ? '노션에 문제가 생겼어요. 잠시 뒤에 다시 올려 주세요.' : `노션이 받아 주지 않았어요. (${String(j.message || j.code || r.status).slice(0, 200)})`)), { status: r.status });
    }
  }

  /* ---------- 연결 ---------- */

  async connect(raw) {
    const token = String(raw || '').trim(); if (!/^[\w-]{20,200}$/.test(token)) throw oops(400, '토큰이 맞지 않아요. 노션에서 복사한 것을 그대로 붙여넣어 주세요.'); if (this.busy) throw oops(409, '올리는 일이 끝나면 바꿔 주세요.');
    const me = await this.call('GET', 'users/me', null, { token }), b = me.bot || {}; if (!b.workspace_id) throw oops(400, '이 토큰으로는 문서를 올릴 수 없어요. 개인 토큰을 새로 만들어 주세요.');
    const lock = this.lock?.(); this.config.notion = { token: lock ? lock.seal(token) : token, sealed: !!lock, ws: b.workspace_id, name: b.workspace_name || '노션', mine: b.owner?.type === 'user', limit: Math.min(MOST, b.workspace_limits?.max_file_upload_size_in_bytes || 5 * 1024 * 1024) }; this.config.save(); this.job = null; this.onChange();
  }
  leave() { if (this.busy) this.job.stopped = true; this.job = null; delete this.config.notion; this.config.save(); this.onChange(); }
  get busy() { return this.job?.state === 'run'; }

  /* ---------- 짝 ---------- */

  pairs(d) { if (!this.books.has(d)) this.books.set(d, d.pairs()); return this.books.get(d); }
  book(d) { const all = this.pairs(d), b = all[this.config.notion.ws] ||= {}; b.docs ||= {}; return b; }
  keep(d) { d.keepPairs(this.pairs(d)); }
  renamed(d, id, names) { // 속성의 이름을 바꾸면 노션에서도 새 속성을 만들지 않고 이름을 바꾸게 한다
    const all = this.pairs(d); let hit = false; for (const b of Object.values(all)) { const c = b.docs?.[id]?.cols; if (!c) continue; const next = {}; for (const [k, v] of Object.entries(c)) next[Object.hasOwn(names, k) ? names[k] : k] = v; b.docs[id].cols = next; hit = true; } if (hit) this.keep(d);
  }
  // 화면에 보일 것. id가 있으면 그 문서를 올린 곳과, 처음 올릴 때 먼저 권할 곳도 준다
  state(id) {
    const c = this.config.notion, j = this.job, out = { on: !!c, ...(c && { name: c.name, mine: c.mine }), job: j && { doc: j.doc, title: j.title, state: j.state, step: j.step, done: j.done, total: j.total, error: j.error, clash: j.clash, result: j.result } }; if (!c || !id) return out;
    const d = this.docs(); d.scan(); const n = d.need(id), b = this.book(d), r = b.docs[id], up = n.parent && b.docs[n.parent] && d.map.get(n.parent); return { ...out, kids: n.kind === 'page' ? this.below(d, n).length - 1 : 0, ...(r && { up: { url: r.url, at: r.at } }), to: up ? { doc: up.id, title: up.title || '제목 없음', icon: up.icon } : b.to || null };
  }
  async places(q) { // 올릴 곳 고르기
    const { results } = await this.call('POST', 'search', { query: String(q || '').slice(0, 200), filter: { property: 'object', value: 'page' }, page_size: 30, ...(!q && { sort: { timestamp: 'last_edited_time', direction: 'descending' } }) });
    return results.filter(p => !p.in_trash && p.parent?.type !== 'data_source_id').map(p => ({ id: p.id, title: nameIn(p), icon: p.icon?.type === 'emoji' ? p.icon.emoji : '' }));
  }

  /* ---------- 올리기 ---------- */

  below(d, n) { // 문서와 그 아래 것들. 글에 펼쳐 둔 데이터베이스가 먼저 만들어지게 앞에 둔다
    const at = n.kind === 'page' ? [...d.body(n).matchAll(/!\[[^\]]*\]\(doc:(\w+)\)/g)].map(m => m[1]) : [], rank = k => { const i = k.kind === 'base' ? at.indexOf(k.id) : -1; return i < 0 ? 1e9 : i; };
    return [n, ...d.kids(n.id).sort((a, b) => rank(a) - rank(b)).flatMap(k => this.below(d, k))];
  }
  up({ id, to, clash, fresh, alone }) {
    if (this.busy) throw oops(409, '다른 문서를 올리는 중이에요. 끝나면 올려 주세요.'); this.token(); const d = this.docs(); d.scan(); const top = d.need(id), b = this.book(d);
    if (fresh || !b.docs[id]) { if (to?.doc ? !b.docs[to.doc] : !to?.top && !/^[0-9a-f-]{32,36}$/i.test(to?.id || '')) throw oops(400, '올릴 곳을 골라 주세요.'); }
    const job = this.job = { doc: id, title: top.title, state: 'run', step: 'check', done: 0, total: 0, stopped: false }; this.onChange();
    this.work(job, d, top, b, { to, clash: ['skip', 'over'].includes(clash) ? clash : '', fresh: !!fresh, alone: !!alone && top.kind === 'page' }).catch(e => { if (!e.friendly) this.log(e.stack); job.state = job.stopped ? 'stopped' : 'error'; job.error = e.friendly ? e.message : '올리다가 문제가 생겼어요.'; }).finally(() => this.onChange()); return job;
  }
  stop() { if (this.busy) this.job.stopped = true; }

  async work(job, d, top, book, { to, clash, fresh, alone }) {
    const list = alone ? [top] : this.below(d, top), recs = book.docs, call = (m, p, b, o) => this.call(m, p, b, { ...o, job }), live = new Map(), made = new Set(), touched = new Set(), result = { made: 0, changed: 0, same: 0, kept: 0, left: 0 }, hashes = new Map();
    const step = (name, total = list.length) => { job.step = name; job.done = 0; job.total = total; }, baseOf = n => { const p = d.map.get(n.parent); return p?.kind === 'base' ? p : null; }, propsOf = n => { const b = baseOf(n); return b ? d.props(n, b.e.base) : {}; };
    const olds = {}; if (fresh) for (const n of list) { if (recs[n.id]) olds[n.id] = recs[n.id]; delete recs[n.id]; }
    for (const n of list) { hashes.set(n.id, digest(JSON.stringify([n.title, n.icon, n.kind === 'base' ? n.e.base.props : propsOf(n), n.kind === 'base' ? '' : d.body(n)]))); if (recs[n.id] && recs[n.id].kind !== n.kind) delete recs[n.id]; }

    // 1. 노션에 있는 짝이 그대로인지 본다
    const paired = list.filter(n => recs[n.id]); step('check', paired.length);
    await pool(paired, async n => { const r = recs[n.id]; try { const p = await call('GET', `${n.kind === 'base' ? 'databases' : 'pages'}/${r.id}`); if (!p.in_trash && !p.archived && !p.is_archived) live.set(n.id, p); } catch (e) { if (e.status !== 404) throw e; } job.done++; });
    const moved = n => n.kind === 'page' && live.has(n.id) && !!recs[n.id].edited && live.get(n.id).last_edited_time !== recs[n.id].edited, both = list.filter(n => moved(n) && hashes.get(n.id) !== recs[n.id].hash);
    if (both.length && !clash) { job.state = 'ask'; job.clash = both.map(n => ({ id: n.id, title: n.title, icon: n.icon, url: live.get(n.id).url })); return; }
    const kept = new Set(clash === 'skip' ? both.map(n => n.id) : []), over = new Set(both.filter(n => !kept.has(n.id)).map(n => n.id));

    const note = async (id, ask = call) => { const p = await ask('GET', `pages/${recs[id].id}`); recs[id].edited = p.last_edited_time; recs[id].url = p.url; touched.delete(id); }, ours = id => recs[id]?.kind === 'page' && !kept.has(id) && (made.has(id) || over.has(id) || !live.has(id) || live.get(id).last_edited_time === recs[id].edited);
    try {

    // 2. 페이지와 데이터베이스의 자리를 만든다. 링크를 이으려면 모두 있어야 한다
    const gone = new Set(), into = n => { let p = d.map.get(n.parent); while (n.kind === 'base' && p?.kind === 'base' && list.includes(p)) { if (p === top) return JSON.parse(recs[top.id].up); p = d.map.get(p.parent); } const r = recs[p.id]; return p.kind === 'base' ? { type: 'data_source_id', data_source_id: r.source } : { type: 'page_id', page_id: r.id }; };
    const home = () => { if (to?.doc) { const r = recs[to.doc]; if (r) return r.kind === 'base' && top.kind === 'page' ? { type: 'data_source_id', data_source_id: r.source } : r.kind === 'base' ? JSON.parse(r.up) : { type: 'page_id', page_id: r.id }; } if (to?.top) return { type: 'workspace', workspace: true }; if (to?.id) return { type: 'page_id', page_id: to.id }; return recs[top.id]?.up ? JSON.parse(recs[top.id].up) : null; };
    const cols = (n, parent) => { const b = baseOf(n), c = b && parent.type === 'data_source_id' && recs[b.id]?.cols; if (!c) return {}; const p = propsOf(n), out = {}; for (const x of b.e.base.props) { const v = c[x.name] && valueOf(p[x.name], x); if (v) out[c[x.name].now] = v; } return out; };
    const face = n => { const icon = emojiOf(n.icon); return icon ? { icon } : {}; }; step('make'); if (to && !to.doc && (fresh || !recs[top.id])) book.to = { ...(to.top ? { top: true } : { id: to.id }), title: String(to.title || '').slice(0, 200), icon: String(to.icon || '').slice(0, 16) };
    for (const n of list) {
      let r = live.has(n.id) ? recs[n.id] : null; const old = recs[n.id], up = n === top ? r ? JSON.parse(r.up) : home() : into(n), key = JSON.stringify(up); if (!up) throw oops(400, '올릴 곳을 골라 주세요.');
      if (r && n !== top && r.up !== key) { // 문서를 옮겼으면 노션에서도 옮긴다. 들어 있던 페이지가 지워졌으면 새로 만든다
        if (gone.has(r.up)) r = null; else try { if (n.kind === 'base') await call('PATCH', `databases/${r.id}`, { parent: up }); else await call('POST', `pages/${r.id}/move`, { parent: up }); r.up = key; touched.add(n.id); } catch (e) { if (![400, 404].includes(e.status)) throw e; r = null; }
      }
      if (!r) {
        if (old) gone.add(JSON.stringify(old.kind === 'base' ? { type: 'data_source_id', data_source_id: old.source } : { type: 'page_id', page_id: old.id })); let p;
        try {
          if (n.kind === 'base') p = await call('POST', 'databases', { parent: up, title: words(n.title), ...face(n), is_inline: up.type === 'page_id' && d.map.get(n.parent)?.kind === 'page' && d.body(d.map.get(n.parent)).includes(`(doc:${n.id})`), initial_data_source: { properties: { [this.first(n)]: { title: {} }, ...Object.fromEntries(n.e.base.props.map(x => [x.name, schemaOf(x)])) } } });
          else p = await call('POST', 'pages', { parent: up, ...face(n), properties: { title: { title: words(n.title) }, ...cols(n, up) } });
        } catch (e) { if (n === top && e.status === 404) { delete recs[n.id]; this.keep(d); throw oops(404, '노션에서 올릴 곳을 찾지 못했어요. 올릴 곳을 다시 골라 주세요.'); } throw e; }
        r = recs[n.id] = { id: p.id, kind: n.kind, up: key, url: p.url, at: new Date().toISOString(), ...(n.kind === 'base' && { source: p.data_sources[0].id }) }; made.add(n.id); result.made++; if (n.parent && recs[n.parent] && d.map.get(n.parent)?.kind === 'page') touched.add(n.parent); this.keep(d);
      } else if (hashes.get(n.id) !== r.hash && !kept.has(n.id)) {
        const icon = emojiOf(n.icon); if (n.kind === 'base') await call('PATCH', `databases/${r.id}`, { title: words(n.title), ...(icon && { icon }) }); else await call('PATCH', `pages/${r.id}`, { icon, properties: { title: { title: words(n.title) }, ...cols(n, JSON.parse(r.up)) } });
      }
      if (n.kind === 'base') { await this.columns(call, n, r, made.has(n.id)); if (!made.has(n.id)) result[r.hash === hashes.get(n.id) ? 'same' : 'changed']++; r.hash = hashes.get(n.id); r.at = new Date().toISOString(); this.keep(d); }
      job.done++;
    }

    // 3. 글을 채운다. 다른 곳을 가리키는 링크만 바뀐 것이면, 노션에서 고친 문서는 건드리지 않는다
    step('write'); const sent = new Map(), where = id => recs[id] && d.map.has(id) ? { type: recs[id].kind === 'base' ? 'database' : 'page', id: recs[id].id } : null;
    for (const n of list) {
      job.done++; if (n.kind === 'base') continue; const r = recs[n.id]; if (kept.has(n.id)) { result.kept++; continue; }
      const body = d.live(n), wires = digest([...body.matchAll(/\(doc:(\w+)\)/g)].map(m => where(m[1])?.id || '').join()), text = hashes.get(n.id) !== r.hash; if (!made.has(n.id) && !text && (r.wires === wires || moved(n))) { result.same++; continue; }
      const picture = name => { const f = d.file(name), size = f && fs.statSync(f).size; const ok = !!f && size <= this.config.notion.limit; if (!ok) result.left++; return ok; };
      const here = id => { const b = d.map.get(id); return b?.kind === 'base' && b.parent === n.id && !!recs[id] && recs[id].up === JSON.stringify({ type: 'page_id', page_id: r.id }); };
      await this.fill(call, d, r, blocksOf(body, { where, picture, here }), { recs, sent, fresh: made.has(n.id), whole: over.has(n.id) }); r.hash = hashes.get(n.id); r.wires = wires; r.at = new Date().toISOString(); if (!made.has(n.id)) result.changed++; await note(n.id); this.keep(d);
    }

    // 4. 하위 문서를 넣느라 바뀐 때도 적어 둔다. 다음에 이보다 뒤에 고친 것이 있으면 노션에서 고친 것이다
    const more = [...touched].filter(ours); step('note', more.length); await pool(more, async id => { await note(id); job.done++; });
    } catch (e) { for (const id of [...touched].filter(x => ours(x) && recs[x].edited).slice(0, 20)) await note(id, (m, p) => this.call(m, p)).catch(() => {}); this.keep(d); throw e; }
    this.keep(d); job.state = 'done'; job.result = { ...result, url: recs[top.id].url };
  }
  first(n) { return ['이름', '제목', 'Name', 'Title'].find(x => !n.e.base.props.some(p => p.name === x)) || '문서 이름'; } // 제목이 되는 속성의 이름
  // 데이터베이스의 속성을 맞춘다. 노션에만 있는 속성과 고를 것은 그대로 둔다
  async columns(call, n, r, made) {
    const read = async () => Object.entries((await call('GET', `data_sources/${r.source}`)).properties).map(([name, p]) => ({ ...p, name })); let now = await read(); const cols = r.cols || {}, set = {}, next = {};
    for (const p of n.e.base.props) {
      const c = cols[p.name], x = (c && now.find(y => y.id === c.id)) || now.find(y => y.name === p.name && y.type !== 'title'); if (!x) { set[p.name] = schemaOf(p); continue; }
      const change = {}; if (c && c.sent !== p.name && x.name !== p.name) change.name = p.name; if (x.type !== p.type) Object.assign(change, schemaOf(p)); else if (/select$/.test(p.type)) { const had = x[p.type].options, more = p.options.filter(o => !had.some(y => y.name === o.name)); if (more.length) change[p.type] = { options: [...had.map(o => ({ id: o.id, name: o.name, color: o.color })), ...more] }; }
      if (Object.keys(change).length) set[x.id] = change;
    }
    if (!made && Object.keys(set).length) { await call('PATCH', `data_sources/${r.source}`, { properties: set }); now = await read(); }
    for (const p of n.e.base.props) { const x = now.find(y => y.id === cols[p.name]?.id) || now.find(y => y.name === p.name); if (x) next[p.name] = { id: x.id, sent: p.name, now: x.name }; } r.cols = next;
  }

  /* ---------- 블록 ---------- */

  // 앞뒤의 같은 블록은 두고 가운데만 바꾼다. 새것을 먼저 넣고 옛것을 나중에 지워서, 가운데 끊겨도 글이 사라지지 않는다
  async fill(call, d, r, items, { recs, sent, fresh, whole }) {
    const mark = x => x.base ? `b:${x.base}` : digest(JSON.stringify(x)).slice(0, 16), want = items.map(x => [x, mark(x)]); let old = fresh ? [] : !whole && r.blocks; if (!old) { old = []; for (let next = ''; next != null;) { const p = await call('GET', `blocks/${r.id}/children?page_size=100${next && `&start_cursor=${encodeURIComponent(next)}`}`); for (const b of p.results) if (!['child_page', 'child_database'].includes(b.type)) old.push([b.id, '']); next = p.has_more ? p.next_cursor : null; } }
    let a = 0, z = 0; while (a < old.length && a < want.length && old[a][1] === want[a][1]) a++; while (z < old.length - a && z < want.length - a && old.at(-1 - z)[1] === want.at(-1 - z)[1]) z++;
    const mid = want.slice(a, want.length - z), out = [], added = []; let after = a ? old[a - 1][0] : null;
    try {
      for (let i = 0; i < mid.length;) {
        const from = out.length, at = i; if (mid[i][0].base) { after = recs[mid[i][0].base].id; out.push([after, mid[i][1]]); i++; continue; } let e = i; while (e < mid.length && !mid[e][0].base) e++;
        await this.put(call, d, r.id, mid.slice(i, e).map(x => x[0]), after ? { type: 'after_block', after_block: { id: after } } : { type: 'start' }, sent, ids => { for (const id of ids) { added.push(id); out.push([id, mid[at + out.length - from][1]]); after = id; } }); i = e;
      }
    } catch (e) { const quiet = (m, p) => this.call(m, p); for (const id of added) await quiet('DELETE', `blocks/${id}`).catch(() => {}); try { r.edited = (await quiet('GET', `pages/${r.id}`)).last_edited_time; this.keep(d); } catch { /* 다음에 올릴 때 묻게 된다 */ } throw e; }
    await pool(old.slice(a, old.length - z).filter(x => !String(x[1]).startsWith('b:')), x => call('DELETE', `blocks/${x[0]}`).catch(e => { if (e.status !== 404) throw e; })); r.blocks = [...old.slice(0, a), ...out, ...old.slice(old.length - z)];
  }
  async file(call, d, name, sent) { // 올린 그림은 한 시간 안에 써야 한다
    const was = sent.get(name); if (was && Date.now() - was.at < 40 * 60000) return was.id; const data = fs.readFileSync(d.file(name)), kind = kindOf(data) || 'png', type = `image/${kind === 'jpg' ? 'jpeg' : kind}`, filename = `${name.replace(/\.\w+$/, '')}.${kind}`;
    const { id } = await call('POST', 'file_uploads', { mode: 'single_part', filename, content_type: type }), form = new FormData(); form.append('file', new Blob([data], { type }), filename); await call('POST', `file_uploads/${id}/send`, null, { form }); sent.set(name, { id, at: Date.now() }); return id;
  }
  // 한 번에 블록 100개, 두 단 아래까지 보낼 수 있다. 더 깊거나 많은 것은 만들어진 블록의 번호를 읽어서 이어 넣는다
  async put(call, d, parent, nodes, position, sent, got = () => {}) {
    for (const f of new Set(nodes.flatMap(filesIn))) await this.file(call, d, f, sent); const pic = f => ({ type: 'file_upload', file_upload: { id: sent.get(f).id } });
    const need = n => n.type === 'table' ? 1 : /^column/.test(n.type) ? 1 + Math.max(0, ...n.kids.slice(0, 100).map(need)) : 0, // 비워서는 만들 수 없는 것이 차지하는 단. 여러 단 안의 표는 세 단까지 받는다
       fits = (n, left) => left > 0 && n.kids.every(k => need(k) <= left - 1);
    const json = (n, left, most) => ({ object: 'block', type: n.type, [n.type]: { ...(n.file && pic(n.file)), ...n.data, ...(n.kids.length && fits(n, left) && { children: n.kids.slice(0, most).map(k => json(k, left - 1, most)) }) } }), count = x => 1 + (x[x.type].children || []).reduce((s, k) => s + count(k), 0);
    const pack = n => { for (const [left, most] of [[Math.max(2, need(n)), 100], [Math.max(1, need(n)), 100], [need(n), 100], [need(n), 20], [need(n), 5]]) { const j = json(n, left, most), size = Buffer.byteLength(JSON.stringify(j)); if ((count(j) <= 900 && size <= 400000) || most === 5) return { n, left, most, j, count: count(j), size }; } };
    const rest = async (n, id, left, most) => { // 함께 보내지 못한 아래 블록
      if (!n.kids.length) return; if (!fits(n, left)) return this.put(call, d, id, n.kids, null, sent); const whole = (k, l) => !k.kids.length || (fits(k, l) && k.kids.length <= most && k.kids.every(x => whole(x, l - 1))), first = n.kids.slice(0, most);
      if (!first.every(k => whole(k, left - 1))) { const { results } = await call('GET', `blocks/${id}/children?page_size=100`); for (let i = 0; i < first.length; i++) if (!whole(first[i], left - 1)) await rest(first[i], results[i].id, left - 1, most); } if (n.kids.length > most) await this.put(call, d, id, n.kids.slice(most), null, sent);
    };
    const packed = nodes.map(pack); for (let i = 0; i < packed.length;) {
      let e = i, blocks = 0, size = 0; while (e < packed.length && e - i < 100 && (e === i || (blocks + packed[e].count <= 950 && size + packed[e].size <= 450000))) { blocks += packed[e].count; size += packed[e].size; e++; }
      const part = packed.slice(i, e), { results } = await call('PATCH', `blocks/${parent}/children`, { children: part.map(x => x.j), ...(position && { position }) }), ids = results.slice(0, part.length).map(b => b.id); got(ids); if (ids.length < part.length) throw oops(502, '노션이 글을 다 받지 못했어요. 다시 올려 주세요.');
      for (let k = 0; k < part.length; k++) await rest(part[k].n, ids[k], part[k].left, part[k].most); if (position) position = { type: 'after_block', after_block: { id: ids.at(-1) } }; i = e;
    }
  }
}
