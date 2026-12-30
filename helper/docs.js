// 내 문서. 저장 폴더의 docs 폴더에 문서 하나가 .md 파일 하나로 들어 있다. 이 폴더에 쓰는 것은 이 파일뿐이다.
//   회의록.md              문서. 맨 위의 --- 사이에 번호(id)와 아이콘, 데이터베이스의 속성이 있고 그 아래가 글이다(extension/app/md.js).
//   회의록/                그 문서의 하위 문서들
//   할 일.db.json          데이터베이스. 속성과 보기의 설정이 있고, 한 줄 한 줄은 할 일/ 폴더의 문서이다. 속성의 종류는 노션 API의 이름을 그대로 쓴다.
//   _files/                그림
//   _templates/            템플릿
//   .list.json, .history/  순서와 즐겨찾기, 이전 버전
//   .notion.json           노션에 올린 문서와 그 페이지의 짝(helper/notion-up.js)
// 글 안의 링크는 파일에는 상대 경로와 번호([제목](폴더/제목.md#번호))로 적어 다른 프로그램에서도 열리게 하고, 화면과 AI에게는 doc:번호, file:이름으로 바꿔 준다.
import fs from 'node:fs';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { digest } from './config.js';
import { exists, readText, retry, writeAtomic } from './files.js';
import { diff } from './diff.js';
import { relink } from '../extension/app/md.js';

export const KINDS = ['rich_text', 'number', 'select', 'multi_select', 'date', 'checkbox', 'url', 'email', 'phone_number', 'created_time', 'last_edited_time'];
const OURS = new Set(['id', 'title', 'icon', 'created']), VIEWS = ['table', 'board', 'calendar'], COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
const KEEP = 50, APART = 10 * 60 * 1000; // 이전 버전은 10분에 하나씩, 문서마다 50개까지
const own = (o, k) => Object.hasOwn(o, k), copy = x => structuredClone(x), stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
const letters = 'abcdefghijkmnpqrstuvwxyz23456789', newId = () => Array.from({ length: 12 }, (_, i) => letters[randomInt(i ? letters.length : 23)]).join('');
const oops = (message, more) => Object.assign(new Error(message), { friendly: true, code: 409, more });

// 문서 이름을 파일 이름으로. 윈도우에서 쓸 수 없는 글자를 빼고, 점과 _로 시작하지 않게 한다
export function docName(title) {
  const n = [...String(title).replace(/[<>:"/\\|?*#\u0000-\u001f\s]+/g, ' ').trim().replace(/^[._]+\s*/, '')].slice(0, 80).join('').replace(/[. ]+$/, '').replace(/\.(md|db)$/i, '');
  return !n ? '제목 없음' : /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n) ? `${n} -` : n;
}

/* ---------- 맨 위의 속성 ---------- */

const safe = s => /^[^\s\-?:,[\]{}#&*!|>'"%@`~+=.\d][^\n#"[\]{}]*$/.test(s) && !/\s$|:(\s|$)|,/.test(s) && !/^(true|false|null|yes|no|on|off)$/i.test(s);
const scalar = v => typeof v === 'number' || typeof v === 'boolean' ? String(v) : /^\d{4}-\d\d-\d\d(T\d\d:\d\d)?(\/\d{4}-\d\d-\d\d(T\d\d:\d\d)?)?$/.test(v) || safe(String(v)) ? String(v) : JSON.stringify(String(v));
const said = v => Array.isArray(v) ? `[${v.map(scalar).join(', ')}]` : scalar(v);
function read1(s) {
  s = s.trim(); if (/^"(?:[^"\\]|\\.)*"$/.test(s)) try { return JSON.parse(s); } catch { return s.slice(1, -1); } if (/^'.*'$/.test(s)) return s.slice(1, -1).replaceAll("''", "'");
  if (s === 'true' || s === 'false') return s === 'true'; return /^-?(0|[1-9]\d*)(\.\d+)?$/.test(s) && Number.isFinite(Number(s)) && s.length < 16 ? Number(s) : s;
}
const flow = s => (s.match(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,]+/g) || []).map(x => read1(x)).filter(x => x !== '');
// { keys: [이름, 적힌 줄들], values: { 이름: 값 }, body: 글 }. 모르는 모양의 줄은 적힌 그대로 두었다가 다시 쓴다.
export function split(text) {
  const t = String(text).replace(/\r\n?/g, '\n'), m = /^---\n([^]*?)(?:^|\n)---[ \t]*(?:\n|$)/.exec(t), keys = [], values = {}; if (!m) return { keys, values, body: t };
  for (const l of m[1].split('\n')) { const k = /^("(?:[^"\\]|\\.)*"|[^\s#:"'-][^:]*?)\s*:(?:\s+(.*))?$/.exec(l); if (k) keys.push([String(read1(k[1])), [l], k[2] || '']); else if (keys.length) keys.at(-1)[1].push(l); else keys.push(['', [l], '']); }
  for (const [k, lines, first] of keys) { if (!k) continue; const more = lines.slice(1).filter(l => l.trim()); if (/^\[.*\]$/.test(first.trim())) values[k] = flow(first.trim().slice(1, -1)); else if (!first.trim() && more.length && more.every(l => /^\s*-\s+\S/.test(l))) values[k] = more.map(l => read1(l.replace(/^\s*-\s+/, ''))); else if (!more.length) values[k] = first.trim() ? read1(first) : ''; }
  return { keys, values, body: t.slice(m[0].length).replace(/^\n/, '') };
}
// 바꾼 것만 새로 쓴다. set의 값이 null이면 그 줄을 뺀다.
export function merge(old, set, body) {
  const left = { ...set }, out = []; for (const [k, lines] of old.keys) { if (!k || !own(left, k)) { out.push(...lines); continue; } if (left[k] != null && left[k] !== '' && !(Array.isArray(left[k]) && !left[k].length)) out.push(line(k, left[k])); delete left[k]; }
  for (const [k, v] of Object.entries(left)) if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) out.push(line(k, v)); return `---\n${out.join('\n')}\n---\n\n${body}`;
}
const line = (k, v) => `${safe(k) ? k : JSON.stringify(k)}: ${said(v)}`;

/* ---------- 데이터베이스의 설정 ---------- */

const text = (v, n) => typeof v === 'string' ? [...v.replace(/\s+/g, ' ').trim()].slice(0, n).join('') : '';
const label = v => typeof v === 'string' ? text(v.replaceAll(',', ' '), 100) : ''; // 고를 것의 이름. 노션처럼 쉼표를 쓸 수 없다
export function cleanBase(b) {
  const seen = new Set(), props = []; for (const p of Array.isArray(b?.props) ? b.props : []) {
    const name = text(p?.name, 60); if (!name || seen.has(name.toLowerCase()) || OURS.has(name.toLowerCase()) || !KINDS.includes(p.type)) continue; seen.add(name.toLowerCase());
    const had = new Set(), options = (Array.isArray(p.options) ? p.options : []).map(o => ({ name: label(typeof o === 'string' ? o : o?.name), color: COLORS.includes(o?.color) ? o.color : 'default' })).filter(o => o.name && !had.has(o.name) && had.add(o.name)).slice(0, 100); props.push({ name, type: p.type, ...(/select$/.test(p.type) && { options }) });
  }
  const has = (n, ...types) => props.some(p => p.name === n && (!types.length || types.includes(p.type))) ? n : '';
  const views = VIEWS.map(type => { const v = (Array.isArray(b?.views) ? b.views : []).find(x => x?.type === type) || {}; return { type, filters: (Array.isArray(v.filters) ? v.filters : []).filter(f => f && (f.prop === '' || has(f.prop)) && typeof f.op === 'string').slice(0, 10).map(f => ({ prop: f.prop, op: f.op.slice(0, 20), value: typeof f.value === 'boolean' ? f.value : text(String(f.value ?? ''), 200) })), sorts: (Array.isArray(v.sorts) ? v.sorts : []).filter(s => s && (s.prop === '' || has(s.prop))).slice(0, 3).map(s => ({ prop: s.prop, down: !!s.down })), hidden: (Array.isArray(v.hidden) ? v.hidden : []).filter(n => has(n)), ...(type === 'board' && { group: has(v.group, 'select') || props.find(p => p.type === 'select')?.name || '' }), ...(type === 'calendar' && { date: has(v.date, 'date') || props.find(p => p.type === 'date')?.name || '' }) }; });
  return { props, views, view: VIEWS.includes(b?.view) ? b.view : 'table' };
}
export const BASE = { props: [{ name: '상태', type: 'select', options: [{ name: '시작 전', color: 'gray' }, { name: '진행 중', color: 'blue' }, { name: '완료', color: 'green' }] }, { name: '날짜', type: 'date' }], views: [], view: 'table' };
// 적힌 값을 속성의 종류에 맞춘다. 맞지 않으면 null이다
export function fits(v, p) {
  if (v == null || v === '') return null; const s = Array.isArray(v) ? v.join(', ') : String(v);
  switch (p.type) {
    case 'number': { const n = Number(s.replace(/,/g, '')); return Number.isFinite(n) ? n : null; } case 'checkbox': return v === true || /^(true|yes|예|1)$/i.test(s);
    case 'multi_select': return [...new Set((Array.isArray(v) ? v : s.split(',')).map(x => label(String(x))).filter(Boolean))]; case 'select': return label(s) || null;
    case 'date': return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(T([01]\d|2[0-3]):[0-5]\d)?(\/\d{4}-\d\d-\d\d(T\d\d:\d\d)?)?$/.test(s) ? s : null; case 'created_time': case 'last_edited_time': return null; default: return s.slice(0, 2000);
  }
}

const TEMPLATES = {
  '회의록': { icon: '📝', body: '## 참석자\n\n- \n\n## 이야기한 것\n\n- \n\n## 정한 것\n\n- \n\n## 할 일\n\n- [ ] \n' },
  '작업 기록': { icon: '🛠️', body: '## 목표\n\n\n\n## 한 일\n\n- \n\n## 막힌 것\n\n- \n\n## 다음\n\n- [ ] \n' },
  '기획': { icon: '🧭', body: '<aside>\n💡 한 줄로 말하면\n\n</aside>\n\n## 왜 필요한가\n\n\n\n## 무엇을 만드나\n\n- \n\n## 만들지 않는 것\n\n- \n\n## 정해야 할 것\n\n- [ ] \n' },
};

export class Docs {
  constructor(store, onChange = () => {}, shotOf = () => null) { // shotOf는 그 질문의 캡처를 읽는다
    this.shotOf = shotOf;
    this.root = path.join(store, 'docs'); this.bin = path.join(store, 'trash', 'docs'); this.onChange = onChange; this.seen = new Map(); this.map = new Map();
    if (exists(this.root)) return; fs.mkdirSync(this.at('_files'), { recursive: true }); fs.mkdirSync(this.at('_templates')); // 템플릿의 보기는 처음 한 번만 넣는다
    for (const [name, t] of Object.entries(TEMPLATES)) fs.writeFileSync(this.at('_templates', `${name}.md`), merge({ keys: [] }, { id: newId(), icon: t.icon }, t.body));
  }
  at(...p) { return path.join(this.root, ...p); }

  /* ---------- 읽기 ---------- */

  // 폴더를 다시 훑는다. 메모장이나 탐색기에서 고친 것도 보이도록 늘 파일에서 읽고, 바뀌지 않은 파일은 다시 읽지 않는다
  scan() {
    const map = new Map(), fresh = new Map(), late = [];
    const entry = (rel, kind, st, raw) => { // rel은 확장자를 뺀 자리
      const key = `${rel}|${kind}`, was = this.seen.get(key), mark = st ? `${st.mtimeMs} ${st.size}` : ''; let e = was?.mark === mark && was; if (e) { fresh.set(key, e); return e; }
      e = { mark, rel, kind, file: st ? this.at(kind === 'base' ? `${rel}.db.json` : `${rel}.md`) : null, at: st?.mtimeMs || 0, raw: '', meta: {}, head: null };
      if (st) try { e.raw = readText(e.file) ?? ''; if (kind === 'base') { const j = JSON.parse(e.raw || '{}'); e.meta = { id: j.id, title: j.title, icon: j.icon, created: j.created }; e.base = cleanBase(j); } else { e.head = split(e.raw); e.meta = e.head.values; } } catch { e.broken = true; e.base &&= null; if (kind === 'base') e.base = cleanBase(null); }
      fresh.set(key, e); return e;
    };
    const walk = (dir, parent, template) => {
      let list; try { list = fs.readdirSync(this.at(dir), { withFileTypes: true }); } catch { return; } const names = new Map(), slot = n => names.get(n) || names.set(n, {}).get(n);
      for (const f of list) { if (/^[._]/.test(f.name) || /\.tmp$/.test(f.name)) continue; if (f.isDirectory()) slot(f.name).dir = true; else if (/\.db\.json$/i.test(f.name)) slot(f.name.slice(0, -8)).base = f.name; else if (/\.md$/i.test(f.name)) slot(f.name.slice(0, -3)).page = f.name; }
      for (const [name, s] of [...names].sort((a, b) => a[0].localeCompare(b[0], 'ko', { numeric: true }))) {
        const rel = dir ? `${dir}/${name}` : name, made = []; for (const kind of ['page', 'base']) if (s[kind]) { const st = exists(this.at(dir, s[kind])); if (st) made.push(entry(rel, kind, st)); }
        if (!made.length) { if (!s.dir) continue; made.push(entry(rel, 'page', null)); }
        made.forEach((e, i) => { const n = { e, rel, kind: e.kind, parent, template, name, owner: !i }, id = /^[a-z0-9]{6,40}$/i.test(String(e.meta.id || '')) ? String(e.meta.id) : ''; n.id = id && !map.has(id) ? id : `p${digest(`${rel}|${e.kind}`).slice(0, 15)}`; n.title = text(typeof e.meta.title === 'string' ? e.meta.title : '', 200) || (name === '제목 없음' ? '' : name); n.icon = text(String(e.meta.icon ?? ''), 16); map.set(n.id, n); });
        if (s.dir) late.push([rel, [...map.values()].at(-made.length).id, template]);
      }
    };
    walk('', '', false); walk('_templates', '', true); while (late.length) walk(...late.shift());
    this.seen = fresh; this.map = map; return map;
  }
  extra() { try { const x = JSON.parse(readText(this.at('.list.json')) || '{}'); return { fav: Array.isArray(x.fav) ? x.fav : [], order: x.order && typeof x.order === 'object' ? x.order : {} }; } catch { return { fav: [], order: {} }; } }
  keep(x) { writeAtomic(this.at('.list.json'), JSON.stringify(x, null, 1)); }
  // 노션에 올린 문서와 페이지의 짝. 열쇠는 여기에 두지 않는다
  pairs() { try { const x = JSON.parse(readText(this.at('.notion.json')) || '{}'); return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; } catch { return {}; } }
  keepPairs(x) { writeAtomic(this.at('.notion.json'), JSON.stringify(x)); }
  need(id) { const n = this.map.get(id) || this.scan().get(id); if (!n) throw Object.assign(oops('그 문서를 찾지 못했어요.'), { code: 404 }); return n; }
  kids(id, list = [...this.map.values()], order = this.extra().order) { const o = Array.isArray(order[id]) ? order[id] : [], at = n => { const i = o.indexOf(n.id); return i < 0 ? 1e9 : i; }; return list.filter(n => n.parent === id).sort((a, b) => at(a) - at(b)); }
  isRow(n) { return !!n.parent && this.map.get(n.parent)?.kind === 'base'; }
  // 왼쪽 목록에 보일 것. 데이터베이스의 줄은 row를 붙인다
  list() {
    const map = this.scan(), { fav, order } = this.extra(), out = [], group = Map.groupBy(map.values(), n => n.parent); // 문서가 많아도 한 번만 훑는다
    const go = (id, template) => { for (const n of this.kids(id, group.get(id) || [], order)) { if (!id && n.template !== template) continue; out.push({ id: n.id, kind: n.kind, title: n.title, icon: n.icon, parent: n.parent, at: n.e.at, ...(n.template && { template: true }), ...(this.isRow(n) && { row: true }) }); go(n.id, template); } };
    go('', false); go('', true); return { docs: out, fav: fav.filter(id => map.has(id)) };
  }
  crumbs(n) { const out = []; for (let p = n.parent; p; p = this.map.get(p)?.parent) { const x = this.map.get(p); if (!x) break; out.unshift({ id: x.id, title: x.title, icon: x.icon, kind: x.kind }); } return out; }

  // 파일의 링크를 번호로, 번호를 파일의 링크로
  toIds(raw, n) {
    const dir = path.posix.dirname(n.rel), byPath = null; let paths = byPath;
    return relink(raw, href => {
      if (/^[a-z][a-z0-9+.-]*:|^#|^\//i.test(href)) return null; let p; const [where, hash = ''] = href.split('#'); try { p = decodeURIComponent(where); } catch { p = where; } if (!/\.(md|db\.json)$/i.test(p)) { const f = path.posix.normalize(path.posix.join(dir, p)); return /^_files\/[^/]+$/.test(f) ? `file:${f.slice(7)}` : null; }
      if (hash && this.map.has(hash)) return `doc:${hash}`; paths ||= new Map([...this.map.values()].map(x => [`${x.rel}${x.kind === 'base' ? '.db.json' : '.md'}`, x.id])); const id = paths.get(path.posix.normalize(path.posix.join(dir, p))); return id ? `doc:${id}` : null;
    });
  }
  toPaths(body, n) {
    const dir = path.posix.dirname(n.rel), from = dir === '.' ? '' : dir, enc = s => s.replace(/[%#<>?]/g, encodeURIComponent);
    return relink(body, href => { if (href.startsWith('file:')) return enc(path.posix.relative(from, `_files/${path.posix.basename(href.slice(5))}`)); if (!href.startsWith('doc:')) return null; const x = this.map.get(href.slice(4)); return x ? `${enc(path.posix.relative(from, `${x.rel}${x.kind === 'base' ? '.db.json' : '.md'}`))}#${x.id}` : null; });
  }
  // 링크의 글자는 그 문서의 지금 제목이다. 파일에는 다음에 고칠 때 적히므로, 두 AI에게 보이거나 내보낼 때는 여기서 바꾼다
  live(n) { return this.body(n).replace(/\[((?:\\.|[^\]\\])*)\]\(doc:(\w+)\)/g, (all, _, id) => { const x = this.map.get(id); return x ? `[${(x.title || '제목 없음').replace(/[\\[\]*_~`<=]/g, '\\$&')}](doc:${id})` : all; }); }
  body(n) { return n.e.head ? this.toIds(n.e.head.body, n) : ''; }
  // 데이터베이스의 줄 하나에 적힌 속성
  props(n, base) { const v = n.e.meta, out = {}; for (const p of base.props) { const x = p.type === 'created_time' ? v.created || '' : p.type === 'last_edited_time' ? new Date(n.e.at).toISOString() : own(v, p.name) ? fits(v[p.name], p) : null; if (x != null && x !== '') out[p.name] = x; } return out; }
  get(id) {
    this.scan(); const n = this.need(id), text = this.body(n), up = this.map.get(n.parent), out = { id: n.id, kind: n.kind, title: n.title, icon: n.icon, parent: n.parent, at: n.e.at, crumbs: this.crumbs(n), ...(n.template && { template: true }), ...(n.e.broken && { broken: true }) };
    if (n.kind === 'base') Object.assign(out, this.table(n)); else Object.assign(out, { text, version: digest(text) }); if (up?.kind === 'base') Object.assign(out, { base: up.e.base.props, props: this.props(n, up.e.base) });
    out.links = [...this.map.values()].filter(x => x !== n && x.e.raw.includes(`#${n.id}`)).map(x => ({ id: x.id, title: x.title, icon: x.icon })); return out;
  }
  table(n) { return { ...copy(n.e.base), version: digest(n.e.raw), rows: this.kids(n.id).map(x => ({ id: x.id, title: x.title, icon: x.icon, at: x.e.at, props: this.props(x, n.e.base) })) }; }
  // 두 AI에게 줄 글. 데이터베이스는 표로 적는다
  forAI(id) {
    this.scan(); const n = this.need(id); if (n.kind !== 'base') { const props = this.isRow(n) ? Object.entries(this.props(n, this.map.get(n.parent).e.base)).map(([k, v]) => `${k}: ${[v].flat().join(', ')}`) : []; return { title: n.title || '제목 없음', text: [props.join('\n'), this.live(n)].filter(Boolean).join('\n\n') }; }
    const t = this.table(n), cell = v => String([v ?? ''].flat().join(', ')).replace(/\s+/g, ' ').replaceAll('|', '\\|'), row = l => `| ${l.map(cell).join(' | ')} |`; return { title: n.title || '제목 없음', text: [row(['이름', ...t.props.map(p => p.name)]), row(['---', ...t.props.map(() => '---')]), ...t.rows.map(r => row([r.title, ...t.props.map(p => r.props[p.name])]))].join('\n') };
  }
  find(q) {
    this.scan(); const w = q.toLowerCase().trim(); if (!w) return []; const out = [];
    for (const n of this.map.values()) { const title = n.title.toLowerCase().includes(w), body = n.e.head?.body || '', i = body.toLowerCase().indexOf(w), props = !title && i < 0 && this.isRow(n) && Object.values(this.props(n, this.map.get(n.parent).e.base)).flat().find(v => String(v).toLowerCase().includes(w)); if (!title && i < 0 && !props) continue; const plain = i < 0 ? '' : body.replace(/<\/?[a-z][^>\n]*>/gi, ' ').replace(/\]\([^)]*\)/g, '').replace(/[*`[\]]+/g, '').replace(/[#>|\n]+/g, ' ').replace(/\s+/g, ' ').trim(), from = Math.max(0, plain.toLowerCase().indexOf(w) - 10); out.push({ id: n.id, title: n.title, icon: n.icon, kind: n.kind, near: this.crumbs(n).map(c => c.title || '제목 없음').join(' / '), text: i >= 0 ? `${from ? '…' : ''}${plain.slice(from, from + 120).trim()}` : props ? String(props) : '', rank: title ? 0 : 1, at: n.e.at }); }
    return out.sort((a, b) => a.rank - b.rank || b.at - a.at).slice(0, 60);
  }

  /* ---------- 쓰기 ---------- */

  put(n, data) { fs.mkdirSync(path.dirname(this.at(n.rel)), { recursive: true }); writeAtomic(this.at(n.kind === 'base' ? `${n.rel}.db.json` : `${n.rel}.md`), data); }
  putBase(n, base, more = {}) { const { id, title, icon, created } = { ...n.e.meta, id: n.id, ...more }; this.put(n, `${JSON.stringify({ id, ...(title && { title }), ...(icon && { icon }), created: created || new Date().toISOString(), ...cleanBase(base) }, null, 2)}\n`); }
  // 문서에서 바뀐 것만 새로 쓴다. set은 맨 위의 속성, body는 글(번호로 된 링크)
  putPage(n, set, body) { const head = n.e.head || { keys: [], body: '' }; this.put(n, merge(head, { id: n.id, ...(n.e.meta.created ? {} : { created: new Date(n.e.at || Date.now()).toISOString() }), ...set }, body == null ? head.body : this.toPaths(body, n))); }
  free(dir, title, but) { // 그 자리에 없는 이름
    const name = docName(title), taken = new Set(); try { for (const f of fs.readdirSync(this.at(dir))) taken.add(f.replace(/(\.md|\.db\.json)$/i, '').toLowerCase()); } catch { /* 아직 없는 폴더 */ }
    if (but) taken.delete(but.toLowerCase()); for (let i = 1; ; i++) { const s = i > 1 ? `${name} ${i}` : name; if (!taken.has(s.toLowerCase())) return s; }
  }
  dirOf(parent, template) { if (!parent) return template ? '_templates' : ''; const n = this.need(parent); return n.rel; }
  room(parent) { const up = parent && this.need(parent); if (up && !up.owner) throw oops('같은 이름의 문서와 데이터베이스가 함께 있어요. 하나의 이름을 바꾼 뒤 다시 해 주세요.'); return up; }

  create({ parent = '', kind = 'page', title = '', icon = '', body = '', props = {}, from = '', template = false, base } = {}) {
    this.scan(); this.room(parent); if (from) return this.duplicate(from, { parent, title, template });
    const n = this.plant({ parent, kind, title, icon, body, props, template, base }); this.last(parent, n); this.onChange(); return n;
  }
  plant({ parent, kind = 'page', title, icon = '', body = '', props = {}, template, base, created }, quiet) { // 한꺼번에 여럿을 만들 때는 quiet로 두고 끝나면 scan을 부른다
    const up = parent && this.need(parent), dir = this.dirOf(parent, template), name = this.free(dir, title), id = newId(), clean = text(title, 200), n = { id, kind, rel: dir ? `${dir}/${name}` : name, parent, name, owner: true, template: !!template || !!up?.template, title: clean, icon, e: { meta: {}, head: null, at: Date.now(), raw: '', ...(kind === 'base' && { base: cleanBase(base || BASE) }) } }; this.map.set(id, n);
    const named = clean && clean !== name ? clean : null; if (kind === 'base') this.putBase(n, base || BASE, { title: named, icon, created }); else { const put = {}; if (up?.kind === 'base') for (const p of up.e.base.props) if (own(props, p.name)) put[p.name] = fits(props[p.name], p); this.putPage(n, { title: named, icon, created: created || new Date().toISOString(), ...put }, body); }
    if (!quiet) this.scan(); return id;
  }
  last(parent, id, before) { const x = this.extra(), l = this.kids(parent, undefined, x.order).map(n => n.id).filter(k => k !== id), at = before ? l.indexOf(before) : -1; l.splice(at < 0 ? l.length : at, 0, id); x.order[parent] = l; this.keep(x); }
  duplicate(from, { parent, title, template } = {}) { // 하위 문서까지 함께 복사한다
    const n = this.need(from), ids = new Map(), top = parent ?? n.parent, all = []; const go = (x, up) => { const id = this.plant({ parent: up, kind: x.kind, title: x === n ? title || (n.template && !template ? x.title : x.title && `${x.title} 사본`) : x.title, icon: x.icon, template: x === n && (template ?? n.template), base: x.e.base }, true); ids.set(x.id, id); all.push([x, id]); for (const k of this.kids(x.id)) go(k, id); };
    const inside = p => { for (; p; p = this.map.get(p)?.parent) if (p === from) return true; return false; }; if (inside(top)) throw oops('문서를 자기 안에 복사할 수는 없어요.'); const kept = new Map(this.map); go(n, top); this.scan();
    for (const [x, id] of all) if (x.kind !== 'base') { const y = this.map.get(id), { id: a, title: b, icon: c, created: d, ...rest } = x.e.meta; this.putPage(y, rest, relink(this.body(kept.get(x.id)), h => h.startsWith('doc:') && ids.has(h.slice(4)) ? `doc:${ids.get(h.slice(4))}` : null)); }
    this.scan(); const id = ids.get(from); this.last(top, id); this.onChange(); return id;
  }

  save(id, body, version, why) {
    this.scan(); const n = this.need(id), now = this.body(n); if (n.kind === 'base') throw oops('데이터베이스에는 글을 쓸 수 없어요.'); if (version && version !== digest(now)) throw oops('다른 곳에서 먼저 고쳤어요.', { text: now, version: digest(now) });
    if (body === now) return { version: digest(now) }; if (now.trim()) this.snap(n, why); this.putPage(n, {}, body); this.scan(); this.onChange(); return { version: digest(this.body(this.need(id))) };
  }
  // 제목, 아이콘, 속성을 바꾼다. 제목이 바뀌면 파일과 하위 폴더의 이름도 바뀌고, 이 문서로 걸린 링크도 따라간다
  patch(id, { title, icon, props }) {
    this.scan(); let n = this.need(id); const at = n.e.at;
    if (props) { const up = this.map.get(n.parent), set = {}; if (up?.kind !== 'base') throw oops('데이터베이스의 줄이 아니에요.'); for (const p of up.e.base.props) if (own(props, p.name) && !/_time$/.test(p.type)) { set[p.name] = props[p.name] === false ? null : fits(props[p.name], p); if (/select$/.test(p.type)) this.offer(up, p, [set[p.name] ?? []].flat()); } this.putPage(n, set); this.scan(); n = this.need(id); }
    if (icon !== undefined) { const i = text(icon, 16); if (n.kind === 'base') this.putBase(n, n.e.base, { icon: i }); else this.putPage(n, { icon: i }); this.scan(); n = this.need(id); }
    if (title !== undefined) { const t = text(title, 200), dir = path.posix.dirname(n.rel), name = this.free(dir === '.' ? '' : dir, t, n.name); if (name !== n.name) this.shift(n, dir === '.' ? name : `${dir}/${name}`); n = this.need(id); const named = t && t !== n.name ? t : null; if ((n.e.meta.title ?? null) !== named || !n.e.meta.id) { if (n.kind === 'base') this.putBase(n, n.e.base, { title: named }); else this.putPage(n, { title: named }); } }
    this.scan(); this.onChange(); return at;
  }
  offer(up, p, names) { const fresh = names.filter(x => !p.options.some(o => o.name === x)); if (!fresh.length) return; const b = copy(up.e.base); b.props.find(x => x.name === p.name).options.push(...fresh.map((name, i) => ({ name, color: COLORS[1 + (p.options.length + i) % 9] }))); this.putBase(up, b); this.scan(); } // 처음 쓰는 값은 고를 것에 넣는다
  // 문서와 그 아래 폴더를 옮기고, 걸린 링크를 새 자리로 고친다. 링크만 바뀐 문서는 고친 때가 그대로다
  shift(n, rel, more = () => {}) {
    const under = x => x === n || x.rel.startsWith(`${n.rel}/`), moved = new Set([...this.map.values()].filter(under).map(x => x.id)), touched = [...this.map.values()].filter(x => x.kind === 'page' && x.e.head && (moved.has(x.id) || [...moved].some(id => x.e.raw.includes(`#${id}`)) || /\]\([^)]*\.(md|db\.json)/.test(x.e.raw))).map(x => [x.id, this.body(x), x.e.at]);
    if (!n.e.meta.id && n.e.file) { if (n.kind === 'base') this.putBase(n, n.e.base); else this.putPage(n, {}); } // 번호를 적어 두어야 이름이 바뀌어도 같은 문서로 안다
    fs.mkdirSync(path.dirname(this.at(rel)), { recursive: true }); const go = (a, b) => { if (exists(this.at(a))) retry(() => fs.renameSync(this.at(a), this.at(b))); }, ext = n.kind === 'base' ? '.db.json' : '.md'; go(n.rel + ext, rel + ext); if (n.owner) go(n.rel, rel); more(); this.scan();
    for (const [id, body, at] of touched) { const x = this.map.get(id); if (!x) continue; const next = this.toPaths(body, x); if (next === x.e.head.body) continue; this.putPage(x, {}, body); try { fs.utimesSync(x.e.file, new Date(), new Date(at)); } catch { /* 때를 못 맞춰도 된다 */ } } this.scan();
  }
  move(id, { parent = '', before = '' }) {
    this.scan(); const n = this.need(id); this.room(parent); for (let p = parent; p; p = this.map.get(p)?.parent) if (p === id) throw oops('문서를 자기 안으로 옮길 수는 없어요.');
    if (parent !== n.parent) { const was = n.parent, dir = this.dirOf(parent, n.template), name = this.free(dir, n.title || n.name); this.shift(n, dir ? `${dir}/${name}` : name, () => { const x = this.extra(); if (x.order[was]) { x.order[was] = x.order[was].filter(k => k !== id); this.keep(x); } }); } this.last(parent, id, before); this.onChange();
  }
  star(id, on) { this.scan(); this.need(id); const x = this.extra(); x.fav = x.fav.filter(k => k !== id && this.map.has(k)); if (on) x.fav.push(id); this.keep(x); this.onChange(); }

  // 속성과 보기를 바꾼다. renamed는 { 옛 이름: 새 이름 }이고, 줄마다 적힌 이름도 함께 바꾼다
  setBase(id, base, version, renamed = {}) {
    this.scan(); const n = this.need(id); if (n.kind !== 'base') throw oops('데이터베이스가 아니에요.'); if (version !== digest(n.e.raw)) throw oops('다른 곳에서 먼저 고쳤어요. 다시 해 주세요.'); if (n.e.broken) { fs.mkdirSync(this.bin, { recursive: true }); fs.copyFileSync(n.e.file, path.join(this.bin, `${stamp()} ${n.name}.db.json`)); }
    const next = cleanBase(base); for (const p of base.props || []) if (!next.props.some(x => x.name === text(p?.name, 60))) throw oops(OURS.has(text(p?.name, 60).toLowerCase()) ? '쓸 수 없는 이름이에요. 다른 이름을 적어 주세요.' : '이름이 비었거나 같은 이름이 있어요.');
    this.putBase(n, next); const pairs = Object.entries(renamed).filter(([a, b]) => a !== b && n.e.base.props.some(p => p.name === a) && next.props.some(p => p.name === b));
    if (pairs.length) for (const r of this.kids(id)) if (r.e.head && pairs.some(([a]) => own(r.e.meta, a))) { const set = {}; for (const [a] of pairs) set[a] = null; for (const [a, b] of pairs) if (own(r.e.meta, a)) set[b] = r.e.meta[a]; this.putPage(r, set); }
    this.scan(); this.onChange();
  }

  /* ---------- 이전 버전과 휴지통 ---------- */

  snap(n, why) { // 지금 글을 남긴다. 방금 남긴 것이 있으면 건너뛰고, 왜 남기는지(why)가 있으면 늘 남긴다
    const dir = this.at('.history', n.id); fs.mkdirSync(dir, { recursive: true }); const all = this.past(n.id); if (!why && all[0] && Date.now() - all[0].at < APART) return;
    fs.writeFileSync(path.join(dir, `${Date.now()}.md`), this.body(n)); for (const x of all.slice(KEEP - 1)) fs.rmSync(path.join(dir, `${x.at}.md`), { force: true });
  }
  past(id) { try { return fs.readdirSync(this.at('.history', id)).map(f => Number(/^(\d+)\.md$/.exec(f)?.[1])).filter(Boolean).sort((a, b) => b - a).map(at => ({ at })); } catch { return []; } }
  history(id) { this.scan(); this.need(id); return this.past(id); }
  version(id, at) { this.scan(); const n = this.need(id), text = this.past(id).some(x => x.at === at) ? readText(this.at('.history', id, `${at}.md`)) : null; if (text == null) throw oops('그 버전을 찾지 못했어요.'); return { text, ...diff(text, this.body(n)) }; }
  back(id, at) { const { text } = this.version(id, at); return this.save(id, text, '', 'back'); }

  remove(id) {
    this.scan(); const n = this.need(id), to = path.join(this.bin, `${stamp()} ${n.name}`.slice(0, 120).trimEnd()), x = this.extra(); fs.mkdirSync(to, { recursive: true });
    fs.writeFileSync(path.join(to, 'where.json'), JSON.stringify({ id: n.id, title: n.title, icon: n.icon, kind: n.kind, parent: n.parent, template: n.template, name: n.name, at: new Date().toISOString(), rel: n.rel }));
    const go = f => { if (exists(this.at(f))) retry(() => fs.renameSync(this.at(f), path.join(to, path.basename(f)))); }; if (n.owner) go(n.rel); go(n.kind === 'base' ? `${n.rel}.db.json` : `${n.rel}.md`); x.fav = x.fav.filter(k => k !== id); this.keep(x); this.scan(); this.onChange();
  }
  trash() { let all = []; try { all = fs.readdirSync(this.bin, { withFileTypes: true }); } catch { /* 비었다 */ } return all.filter(d => d.isDirectory()).map(d => { try { const w = JSON.parse(readText(path.join(this.bin, d.name, 'where.json'))); return { key: d.name, title: w.title, icon: w.icon, kind: w.kind, at: w.at }; } catch { return null; } }).filter(Boolean).sort((a, b) => b.at.localeCompare(a.at)); }
  restore(key) {
    this.scan(); const dir = path.join(this.bin, path.basename(String(key))), raw = this.trash().some(t => t.key === key) && readText(path.join(dir, 'where.json')); if (!raw) throw oops('휴지통에서 찾지 못했어요.'); const w = JSON.parse(raw);
    const parent = this.map.has(w.parent) ? w.parent : '', to = this.dirOf(parent, w.template), name = this.free(to, w.name), rel = to ? `${to}/${name}` : name; fs.mkdirSync(this.at(to), { recursive: true });
    for (const f of fs.readdirSync(dir)) if (f !== 'where.json') retry(() => fs.renameSync(path.join(dir, f), this.at(rel + f.slice(w.name.length)))); fs.rmSync(path.join(dir, 'where.json')); fs.rmdirSync(dir); this.scan();
    const n = [...this.map.values()].find(x => x.rel === rel && x.kind === w.kind), under = [...this.map.values()].filter(x => x === n || x.rel.startsWith(`${rel}/`)); for (const x of under) if (x.kind === 'page' && x.e.head) { const was = { ...x, rel: w.rel + x.rel.slice(rel.length) }, body = this.toIds(x.e.head.body, was), next = this.toPaths(body, x); if (next !== x.e.head.body) this.putPage(x, {}, body); } // 다른 자리로 돌아왔으면 링크를 고친다
    this.scan(); if (n) this.last(parent, n.id); this.onChange(); return n?.id || '';
  }

  /* ---------- 그림 ---------- */

  addFile(buffer, type) { const name = `${digest(buffer).slice(0, 16)}.${type}`; fs.mkdirSync(this.at('_files'), { recursive: true }); if (!exists(this.at('_files', name))) writeAtomic(this.at('_files', name), buffer); return name; }
  readFile(p) { return fs.readFileSync(p); }
  file(name) { const f = this.at('_files', path.basename(String(name))); return exists(f)?.isFile() ? f : null; }
}
