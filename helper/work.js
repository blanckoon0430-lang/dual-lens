// 맡긴 일의 작업본. 원본 프로젝트는 읽기만 하고, 고친 파일은 이 프로그램의 폴더에 따로 모은다. 적용을 눌러야 원본에 쓴다.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readText, retry, writeAtomic } from './files.js';
import { BIGGEST, cleanPath, decode, encode, glob, isGuarded, isSecret, place, realFolder, say, scan } from './project.js';
import { diff } from './diff.js';

const WIN = process.platform === 'win32';
const hash = b => createHash('sha256').update(b).digest('hex');
const LINES = 2000, CHARS = 40000, HITS = 200, ROWS = 600; // 한 번에 이보다 길게 주면 두 프로그램이 가운데를 자르거나 파일로 빼돌린다

export class Work {
  // root는 프로젝트 폴더, dir은 이 주석의 작업본을 둘 곳, name은 그중 몇 번째 맡김인지다.
  // files에는 손댄 파일마다 고치기 전(base)과 지금(now) 내용의 이름표가 있고, 내용은 blobs에 이름표대로 들어 있다. 없던 파일이거나 지운 파일은 null이다.
  constructor(root, dir, name) {
    this.root = realFolder(root); this.dir = dir; this.file = path.join(dir, `${name}.json`);
    const saved = JSON.parse(readText(this.file) || 'null');
    if (saved && saved.root !== this.root) throw say('작업본이 다른 폴더의 것이에요.');
    this.files = saved?.files || {}; this.made = saved?.made || []; this.seen = new Map(); // seen은 AI가 읽은 내용의 이름표
  }
  static has(dir, name) { return fs.existsSync(path.join(dir, `${name}.json`)); }
  save() { fs.mkdirSync(this.dir, { recursive: true }); writeAtomic(this.file, JSON.stringify({ root: this.root, files: this.files, made: this.made })); }
  keep(b) {
    if (!b) return null;
    const name = hash(b), file = path.join(this.dir, 'blobs', name);
    if (!fs.existsSync(file)) { fs.mkdirSync(path.dirname(file), { recursive: true }); writeAtomic(file, b); }
    return name;
  }
  blob(name) { return name && fs.readFileSync(path.join(this.dir, 'blobs', name)); }

  /* ---------- 원본과 작업본 읽기 ---------- */

  original(p) {
    const { file } = place(this.root, p);
    try { return fs.statSync(file).isFile() ? fs.readFileSync(file) : null; } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; throw e; }
  }
  // 적은 경로를 작업본의 열쇠로 바꾼다. 윈도우에서는 대소문자가 달라도 이미 있는 파일을 가리킨다.
  key(text) {
    const p = place(this.root, cleanPath(text) || (() => { throw say('파일 경로를 적으세요.'); })()).path;
    return !WIN || this.files[p] ? p : Object.keys(this.files).find(k => k.toLowerCase() === p.toLowerCase()) || p;
  }
  bytes(p) { const f = this.files[p]; return f ? this.blob(f.now) : this.original(p); }
  list() {
    const { files, more } = scan(this.root), all = new Set(files);
    for (const [p, f] of Object.entries(this.files)) if (f.now) all.add(p); else all.delete(p);
    return { files: [...all].sort(), more };
  }
  text(p) { // 고칠 수 있는 글 파일만 연다
    if (isSecret(p)) throw say(`비밀번호나 열쇠가 들어 있을 수 있어 내용을 볼 수 없는 파일입니다: ${p}`);
    const b = this.bytes(p);
    if (!b) throw say(`파일이 없습니다: ${p}`);
    if (b.length > BIGGEST) throw say(`너무 큰 파일입니다(${Math.round(b.length / 1024 / 1024)}MB): ${p}`);
    return decode(b) || (() => { throw say(`글이 아닌 파일(그림, 압축 등)이거나 글자 방식을 알 수 없습니다: ${p}`); })();
  }

  /* ---------- 작업본에 쓰기 ---------- */

  put(p, b) {
    if (isSecret(p) || isGuarded(p)) throw say(`고칠 수 없게 막아 둔 파일입니다: ${p}`);
    if (b && b.length > BIGGEST) throw say('파일 하나에 2MB까지 쓸 수 있습니다.');
    if (b && !this.files[p] && Object.keys(this.files).length >= 300) throw say('한 번에 고칠 수 있는 파일은 300개까지입니다.');
    for (let up = path.posix.dirname(p); up !== '.'; up = path.posix.dirname(up)) if (this.bytes(up)) throw say(`${up}는 폴더가 아니라 파일입니다.`);
    if (b) { let s = null; try { s = fs.statSync(place(this.root, p).file); } catch { /* 새 파일 */ } if (s?.isDirectory()) throw say(`${p}는 파일이 아니라 폴더입니다.`); }
    const f = this.files[p] || { base: this.keep(this.original(p)) };
    f.now = this.keep(b);
    if (f.now === f.base) delete this.files[p]; else this.files[p] = f; // 처음으로 돌아왔으면 손대지 않은 것과 같다
    this.save();
  }

  /* ---------- 두 AI가 쓰는 도구 ---------- */

  toolList({ path: at = '', pattern = '' } = {}) {
    const base = cleanPath(at), test = pattern ? glob(String(pattern)) : null, { files, more } = this.list();
    const all = files.filter(p => (!base || p.startsWith(`${base}/`)) && (!test || test.test(p) || test.test(p.slice(base ? base.length + 1 : 0))));
    if (!all.length) throw say('맞는 파일이 없습니다.');
    let rows = all.map(p => isSecret(p) ? `${p} (내용은 볼 수 없음)` : p), short = false;
    for (let depth = 6; rows.length > ROWS && depth > 0; depth--) { // 너무 많으면 깊은 폴더부터 접는다
      const seen = new Map(); short = true;
      for (const p of all) { const parts = p.slice(base ? base.length + 1 : 0).split('/'), k = parts.length > depth ? `${base ? `${base}/` : ''}${parts.slice(0, depth).join('/')}/` : p; seen.set(k, (seen.get(k) || 0) + 1); }
      rows = [...seen].map(([k, n]) => k.endsWith('/') ? `${k} (파일 ${n}개)` : k);
    }
    return `${rows.slice(0, ROWS).join('\n')}\n\n파일 ${all.length}개${more ? ' 이상' : ''}.${short ? ' 많아서 폴더로 접었습니다. path나 pattern으로 좁혀 보세요.' : ''}`;
  }
  toolSearch({ query, regex = false, path: at = '', pattern = '' } = {}) {
    if (!query) throw say('찾을 글을 적으세요.');
    let find; try { find = regex ? new RegExp(query, 'iu') : null; } catch (e) { throw say(`정규식이 잘못됐습니다: ${e.message}`); }
    const base = cleanPath(at), test = pattern ? glob(String(pattern)) : null, low = String(query).toLowerCase(), out = [], until = Date.now() + 15000; let late = false;
    for (const p of this.list().files) {
      if (base && p !== base && !p.startsWith(`${base}/`) || test && !test.test(p) || isSecret(p)) continue;
      if (Date.now() > until) { late = true; break; }
      let b; try { b = this.bytes(p); } catch { continue; }
      const t = b && b.length <= BIGGEST && decode(b, false)?.text;
      if (!t) continue;
      t.split('\n').forEach((l, i) => { if (out.length <= HITS && (find ? find.test(l.slice(0, 2000)) : l.toLowerCase().includes(low))) out.push(`${p}:${i + 1}: ${l.trim().slice(0, 300)}`); });
      if (out.length > HITS) break;
    }
    if (!out.length) return late ? '시간이 오래 걸려 멈췄습니다. path나 pattern으로 좁혀 보세요.' : '찾은 곳이 없습니다.';
    return out.slice(0, HITS).join('\n') + (out.length > HITS || late ? '\n\n더 있습니다. path나 pattern으로 좁혀 보세요.' : '');
  }
  toolRead({ path: at, offset = 1, limit = LINES } = {}) {
    const p = this.key(at), lines = this.text(p).text.replace(/\r\n/g, '\n').split('\n'); this.seen.set(p, hash(this.bytes(p)));
    const from = Math.max(1, Math.floor(offset) || 1), out = []; let size = 0;
    if (from > lines.length) throw say(`${lines.length}줄까지 있는 파일입니다.`);
    for (let i = from - 1; i < lines.length && out.length < Math.min(LINES, Math.max(1, limit)); i++) { size += lines[i].length; if (out.length && size > CHARS) break; out.push(lines[i].slice(0, CHARS)); }
    const to = from + out.length - 1;
    return from === 1 && to === lines.length ? out.join('\n') : `${out.join('\n')}\n\n(${p}의 ${lines.length}줄 중 ${from}~${to}줄.${to < lines.length ? ` 이어서 보려면 offset을 ${to + 1}로 하세요.` : ''})`;
  }
  toolEdit({ path: at, old_string: a, new_string: b, replace_all: all = false } = {}) {
    if (typeof a !== 'string' || typeof b !== 'string' || !a) throw say('old_string과 new_string을 적으세요. 새 파일은 write_file로 만드세요.');
    const p = this.key(at), { text, kind } = this.text(p), crlf = text.includes('\r\n');
    // 줄 끝(CRLF)이 달라도 찾을 수 있게 맞춰 보고, 바꾸는 곳 말고는 원래 줄 끝을 그대로 둔다.
    const cr = []; let flat = text; if (crlf) { let n = 0; flat = text.replace(/\r\n/g, (_, i) => { cr.push(i - n++); return '\n'; }); }
    const back = i => { let lo = 0, hi = cr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (cr[m] < i) lo = m + 1; else hi = m; } return i + lo; };
    const from = a.replace(/\r\n/g, '\n'), to = b.replace(/\r\n/g, '\n').replace(/\n/g, crlf && cr.length * 2 > flat.split('\n').length - 1 ? '\r\n' : '\n'), at2 = [];
    for (let i = flat.indexOf(from); i >= 0; i = flat.indexOf(from, i + from.length)) at2.push(i);
    if (!at2.length) throw say('old_string과 똑같은 곳이 없습니다. read_file로 다시 읽고 띄어쓰기까지 그대로 옮겨 적으세요.');
    if (at2.length > 1 && !all) throw say(`old_string과 똑같은 곳이 ${at2.length}군데입니다. 앞뒤 줄을 더 넣어 한 곳만 가리키거나 replace_all을 켜세요.`);
    let out = '', last = 0; for (const i of at2) { out += text.slice(last, back(i)) + to; last = back(i + from.length); }
    const was = hash(this.bytes(p)), next = encode(out + text.slice(last), kind); this.put(p, next);
    if (this.seen.get(p) === was) this.seen.set(p, hash(next));
    return `고쳤습니다: ${p}${at2.length > 1 ? ` (${at2.length}곳)` : ''}`;
  }
  toolWrite({ path: at, content } = {}) {
    if (typeof content !== 'string') throw say('content를 적으세요.');
    const p = this.key(at), had = this.bytes(p), old = had && !isSecret(p) ? decode(had) : null;
    if (had && !old && !isSecret(p)) throw say(`글이 아닌 파일에는 쓸 수 없습니다: ${p}`);
    if (old && this.seen.get(p) !== hash(had)) throw say(`이미 있는 파일입니다. read_file로 지금 내용을 읽은 뒤에 쓰세요: ${p}`); // 읽은 뒤에 사용자가 고친 것을 모르고 덮어쓰지 않는다
    const text = content.replace(/\r\n/g, '\n'), crlf = old ? /\r\n/.test(old.text) : /\.(bat|cmd)$/i.test(p), next = encode(crlf ? text.replace(/\n/g, '\r\n') : text, old?.kind || 'utf8');
    this.put(p, next); this.seen.set(p, hash(next));
    return `${had ? '다시 썼습니다' : '만들었습니다'}: ${p}`;
  }
  toolMove({ from, to } = {}) {
    const a = this.key(from), b = this.key(to), had = this.bytes(a);
    if (!had || isSecret(a)) throw say(`옮길 수 없는 파일입니다: ${a}`);
    if (this.bytes(b)) throw say(`이미 있는 파일입니다: ${b}`);
    if (isGuarded(a)) throw say(`고칠 수 없게 막아 둔 파일입니다: ${a}`);
    this.put(b, had); this.put(a, null);
    return `옮겼습니다: ${a} → ${b}`;
  }
  toolDelete({ path: at } = {}) {
    const p = this.key(at);
    if (!this.bytes(p)) throw say(`파일이 없습니다: ${p}`);
    this.put(p, null);
    return `지웠습니다: ${p}`;
  }

  /* ---------- 바뀐 곳, 적용, 되돌리기 ---------- */

  changes() { return Object.entries(this.files).map(([p, f]) => ({ path: p, kind: !f.base ? 'add' : !f.now ? 'delete' : 'update', ...f })).sort((a, b) => a.path < b.path ? -1 : 1); }
  view() {
    return this.changes().map(({ path: p, kind, base, now }) => {
      const a = base && decode(this.blob(base)), b = now && decode(this.blob(now));
      return { path: p, kind, ...((base && !a) || (now && !b) ? { add: 0, del: 0, hunks: [], binary: true } : diff(a?.text, b?.text)) };
    });
  }
  // 원본에서 아직 to가 아닌 파일(todo)과, 그중 우리가 아는 from도 아닌 파일(stray). stray는 사용자가 그사이 고친 것이라 덮어쓰지 않는다.
  compare(from, to) {
    const todo = [], stray = [];
    for (const c of this.changes()) { const b = this.original(c.path), h = b && hash(b); if (h === (c[to] || null)) continue; todo.push(c); if (h !== (c[from] || null)) stray.push(c.path); }
    return { todo, stray };
  }
  same(other) { return JSON.stringify(this.changes()) === JSON.stringify(other.changes()); }
  // 다른 작업본에서 고친 것을 그대로 가져온다. 내용(blobs)은 같은 폴더에 있어서 이름표만 옮기면 된다.
  take(other) { this.files = structuredClone(other.files); this.save(); return this; }
  // 원본이 그사이 바뀐 파일은 작업본에서 빼고, 고쳤던 내용을 돌려준다. AI가 지금 원본에 맞춰 다시 고친다.
  settle() {
    const { todo, stray } = this.compare('base', 'now'), lost = this.view().filter(c => stray.includes(c.path)), fine = todo.map(c => c.path).filter(p => !stray.includes(p));
    for (const p of Object.keys(this.files)) if (!fine.includes(p)) delete this.files[p]; // 원본이 이미 고친 것과 같아진 파일도 더 들고 있을 까닭이 없다
    this.save(); return lost;
  }
  apply() {
    const { todo, stray } = this.compare('base', 'now');
    if (stray.length) return { stray };
    this.made = [...this.made, ...this.pour(todo, 'base', 'now')]; this.save();
    return { ok: true };
  }
  undo() {
    const { todo, stray } = this.compare('now', 'base');
    if (stray.length) return { stray };
    this.pour(todo, 'now', 'base');
    this.sweep(this.made); this.made = []; this.save();
    return { ok: true };
  }
  // 원본에 쓰는 곳은 여기뿐이다. 하나라도 못 쓰면 이미 쓴 것까지 되돌려서 반만 바뀐 채로 남지 않게 한다.
  pour(list, from, to) {
    const made = [];
    const write = (p, b, begun) => retry(() => {
      const { file } = place(this.root, p);
      if (!b) { fs.rmSync(file, { force: true }); return begun?.(); }
      const need = []; for (let up = path.dirname(file); !fs.existsSync(up); up = path.dirname(up)) need.unshift(up);
      for (const d of need) { fs.mkdirSync(d); made.push(path.relative(this.root, d)); }
      const old = fs.existsSync(file), fd = fs.openSync(file, old ? 'r+' : 'wx'); // 있던 파일은 그 자리에서 고쳐 써서 권한과 속성을 지킨다
      begun?.();
      try { if (old) fs.ftruncateSync(fd, 0); fs.writeFileSync(fd, b); } finally { fs.closeSync(fd); }
    }, 6);
    const done = new Set();
    try { for (const c of list) write(c.path, this.blob(c[to]), () => done.add(c)); } catch (e) {
      for (const c of [...done].reverse()) try { write(c.path, this.blob(c[from])); } catch { /* 처음 내용은 blobs에 남아 있다 */ }
      this.sweep(made); throw e;
    }
    return made;
  }
  sweep(made) { for (const d of [...made].sort((a, b) => b.length - a.length)) try { fs.rmdirSync(path.join(this.root, d)); } catch { /* 다른 파일이 들어 있으면 둔다 */ } }
}
