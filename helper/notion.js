// 노션과 주고받기. 노션에서 "Markdown 및 CSV"로 내보낸 zip을 읽어 문서로 만들고, 문서를 노션의 가져오기에 넣을 수 있는 zip으로 만든다.
import path from 'node:path';
import { unzip, zip } from './zip.js';
import { cleanBase, docName, fits } from './docs.js';
import { relink } from '../extension/app/md.js';

const HASH = /\s+[0-9a-f]{32}(?=(_all)?(\.\w+)?$)/i, PICTURE = /\.(png|jpe?g|gif|webp)$/i, NONE = '제목 없음';
export const kindOf = b => b[0] === 0x89 && b[1] === 0x50 ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b.subarray(0, 3).toString() === 'GIF' ? 'gif' : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'webp' : null;

export function readCsv(text) {
  const rows = [[]]; let cell = '', quote = false; const t = text.replace(/^\uFEFF/, ''); const end = () => { rows.at(-1).push(cell); cell = ''; };
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (quote) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quote = false; else cell += c; } else if (c === '"' && !cell) quote = true; else if (c === ',') end(); else if (c === '\n') { end(); rows.push([]); } else if (c !== '\r') cell += c; }
  end(); return rows.filter(r => r.length > 1 || r[0]);
}
const two = n => String(n).padStart(2, '0'), MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
export function readDate(s) { // 노션이 적는 날짜: 2026년 12월 30일 오후 2:00, December 30, 2026 2:00 PM, 2026/12/30. 기간은 →로 잇는다
  const [a, b, more] = s.split(/\s*→\s*/); if (more !== undefined) return null; if (b !== undefined) { const x = readDate(a), y = readDate(b); return x && y ? `${x}/${y}` : null; }
  let m, y, mo, d, rest; const t = a.trim(); if ((m = /^(\d{4})년 (\d{1,2})월 (\d{1,2})일(.*)$/.exec(t)) || (m = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(.*)$/.exec(t))) [, y, mo, d, rest] = m; else if ((m = /^([A-Za-z]+) (\d{1,2}), (\d{4})(.*)$/.exec(t)) && MONTHS.includes(m[1].toLowerCase())) { mo = MONTHS.indexOf(m[1].toLowerCase()) + 1; [, , d, y, rest] = m; } else return null;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null; const day = `${y}-${two(mo)}-${two(d)}`; if (!rest.trim()) return day; const c = /^[\sT]*(오전|오후)?\s*(\d{1,2}):(\d\d)(?::\d\d)?\s*(AM|PM)?(\s*\(.*\))?$/i.exec(rest); if (!c) return null;
  let h = Number(c[2]); const pm = c[1] === '오후' || /pm/i.test(c[4] || ''), am = c[1] === '오전' || /am/i.test(c[4] || ''); if (pm && h < 12) h += 12; if (am && h === 12) h = 0; return h < 24 ? `${day}T${two(h)}:${c[3]}` : null;
}
// 값들을 보고 속성의 종류를 짐작한다. 내보낸 파일에는 종류가 적혀 있지 않다
export function guess(name, values) {
  const v = values.filter(x => x.trim()), all = f => v.length > 0 && v.every(f), uniq = new Set(v); if (!v.length) return { name, type: 'rich_text' };
  if (all(x => /^(yes|no|예|아니요|true|false)$/i.test(x))) return { name, type: 'checkbox' }; if (all(x => readDate(x))) return { name, type: 'date' }; if (all(x => /^-?[\d,]+(\.\d+)?$/.test(x) && !/^0\d/.test(x))) return { name, type: 'number' };
  if (all(x => /^https?:\/\/\S+$/.test(x))) return { name, type: 'url' }; if (all(x => /^[^\s@]+@[^\s@]+\.\w+$/.test(x))) return { name, type: 'email' };
  if (v.some(x => x.length > 60 || /[\n()]/.test(x))) return { name, type: 'rich_text' }; const parts = v.flatMap(x => x.split(',').map(y => y.trim()).filter(Boolean)), some = new Set(parts);
  if (v.some(x => x.includes(',')) && parts.every(x => x.length <= 30) && some.size < parts.length) return { name, type: 'multi_select', options: [...some] }; if (uniq.size <= 30 && !v.some(x => x.includes(',')) && (uniq.size < v.length || /상태|status|단계|분류|종류|type|category|우선|priority/i.test(name)) && v.every(x => x.length <= 30)) return { name, type: 'select', options: [...uniq] }; return { name, type: 'rich_text' };
}
const value = (p, raw) => fits(p.type === 'date' ? readDate(raw || '') || '' : raw || '', p);

function open(name, data, deep = 0) { // 노션은 큰 내보내기를 zip 안의 zip으로 준다
  if (!/\.zip$/i.test(name)) return [{ name: path.posix.basename(name.replaceAll('\\', '/')), data }]; return unzip(data).flatMap(f => /\.zip$/i.test(f.name) && deep < 2 ? open(f.name, f.data, deep + 1) : [f]);
}
// 파일들을 문서로 만든다. 넣은 문서의 수와, 넣지 못한 파일의 수를 돌려준다
export function bring(docs, name, data, parent = '') {
  const files = new Map(); let skip = 0; for (const f of open(name, data)) files.set(path.posix.normalize(f.name).replace(/^(\.\.\/|\/)+/, ''), f.data);
  const bases = new Map(), pages = [], bare = p => p.replace(/\.(md|csv)$/i, '').replace(/_all$/, ''); for (const p of files.keys()) if (/\.csv$/i.test(p)) { const k = bare(p); if (!bases.has(k) || /_all\.csv$/i.test(p)) bases.set(k, p); } else if (/\.md$/i.test(p)) pages.push(p); else if (!PICTURE.test(p)) skip++;
  if (!bases.size && !pages.length) throw Object.assign(new Error('문서를 찾지 못했어요. 노션에서 "Markdown 및 CSV"로 내보낸 zip이나 .md, .csv 파일을 골라 주세요.'), { friendly: true, code: 400 });
  const folder = p => path.posix.dirname(p), clean = p => path.posix.basename(p).replace(HASH, '').trim(), at = new Map(), made = [], hashes = new Map(); docs.scan();
  const all = [...[...bases].map(([k, file]) => ({ k, file, kind: 'base' })), ...pages.filter(p => !bases.has(bare(p))).map(p => ({ k: bare(p), file: p, kind: 'page' }))].sort((a, b) => a.k.split('/').length - b.k.split('/').length || a.k.localeCompare(b.k, 'ko', { numeric: true })), known = new Set(all.map(x => x.k));
  for (const x of all) {
    const text = files.get(x.file).toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'); let up = folder(x.k); while (up !== '.' && !known.has(up)) up = folder(up); const over = at.get(up), hash = /([0-9a-f]{32})$/i.exec(x.k)?.[1].toLowerCase(); let id;
    if (x.kind === 'base') { const [head = [], ...rows] = readCsv(text), props = head.slice(1).map((n, i) => guess(n.trim() || `속성 ${i + 1}`, rows.map(r => r[i + 1] || ''))), base = cleanBase({ props }); id = docs.plant({ parent: over?.id || parent, kind: 'base', title: clean(x.k), base }, true); at.set(x.k, { ...x, id, base, rows, head, used: new Map() }); }
    else {
      let body = text, title = clean(x.k), props = {}, mine = -1; const h = /^\s*# (.*)\n?/.exec(body); if (h) { title = h[1].trim() || title; body = body.slice(h[0].length).replace(/^\n+/, ''); }
      if (over?.kind === 'base') { const row = over.rows.findIndex((r, i) => !over.used.has(i) && (r[0] || '').trim() === title), names = over.base.props, first = /^((?:[^\n:]{1,60}: .*\n?)+)(?:\n+|$)/.exec(body); if (first && first[1].trim().split('\n').every(l => names.some(p => l.startsWith(`${p.name}: `)))) { for (const l of first[1].trim().split('\n')) { const p = names.filter(q => l.startsWith(`${q.name}: `)).sort((a, b) => b.name.length - a.name.length)[0]; props[p.name] = value(p, l.slice(p.name.length + 2)); } body = body.slice(first[0].length); } if (row >= 0) { mine = row; names.forEach(p => { const i = over.head.findIndex(n => n.trim() === p.name); if (i > 0) props[p.name] = value(p, over.rows[row][i]); }); } }
      id = docs.plant({ parent: over?.id || parent, title: title === 'Untitled' ? '' : title, props, body: '' }, true); if (mine >= 0) over.used.set(mine, id); at.set(x.k, { ...x, id, body });
    }
    made.push(id); if (hash) hashes.set(hash, id);
  }
  for (const x of at.values()) if (x.kind === 'base') x.rows.forEach((r, i) => { if (x.used.has(i)) return; const props = {}; x.base.props.forEach(p => { const n = x.head.findIndex(h => h.trim() === p.name); if (n > 0) props[p.name] = value(p, r[n]); }); const id = docs.plant({ parent: x.id, title: (r[0] || '').trim(), props }, true); x.used.set(i, id); made.push(id); }); // 글이 없는 줄은 CSV에만 있다
  const order = docs.extra(); for (const x of at.values()) if (x.kind === 'base') order.order[x.id] = x.rows.map((_, i) => x.used.get(i)).filter(Boolean); docs.keep(order); docs.scan();
  let images = 0; for (const x of at.values()) if (x.kind === 'page') {
    const body = relink(x.body, href => {
      const web = /^https?:\/\/(?:www\.)?(?:notion\.so|app\.notion\.com)\/[^?#]*?([0-9a-f]{32})(?:[?#]|$)/i.exec(href); if (web) return hashes.has(web[1].toLowerCase()) ? `doc:${hashes.get(web[1].toLowerCase())}` : null; if (/^[a-z][a-z0-9+.-]*:|^#/i.test(href)) return null;
      let p; try { p = decodeURIComponent(href.split('#')[0]); } catch { return null; } const full = path.posix.normalize(path.posix.join(folder(x.file), p)); if (/\.(md|csv)$/i.test(full)) { const t = at.get(bare(full)); return t ? `doc:${t.id}` : null; } const data = files.get(full), type = data && kindOf(data); if (!type) return null; images++; return `file:${docs.addFile(data, type)}`;
    }).replace(/^\[((?:\\.|[^\]\\])*)\]\((doc:[a-z0-9]+)\)$/gm, (all, t, id) => docs.map.get(id.slice(4))?.kind === 'base' ? `![${t}](${id})` : all); // 한 줄에 데이터베이스 링크만 있으면 그 자리에 펼쳐 보인다
    if (body.trim()) docs.putPage(docs.need(x.id), {}, body.replace(/\n*$/, '\n'));
  }
  docs.scan(); docs.onChange(); return { count: made.length, images, skip, first: made[0] };
}

const csv = rows => `\uFEFF${rows.map(r => r.map(v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; }).join(',')).join('\n')}\n`;
const said = (v, p) => p.type === 'checkbox' ? (v ? 'Yes' : 'No') : p.type === 'date' ? String(v ?? '').replace('/', ' → ').replaceAll('T', ' ') : [v ?? ''].flat().join(', ');
// 문서와 그 아래 것들을 노션이 읽는 zip으로 만든다. 제목은 첫 줄의 큰 제목이 되고, 데이터베이스는 CSV와 줄마다의 문서가 된다
export function take(docs, id) {
  docs.scan(); const top = docs.need(id), out = [], pics = new Set(), where = new Map(), name = n => docName(n.title || NONE);
  const place = (n, dir, taken) => { let s = name(n); for (let i = 2; taken.has(s.toLowerCase()); i++) s = `${name(n)} ${i}`; taken.add(s.toLowerCase()); where.set(n.id, `${dir}${s}`); const mine = new Set(); for (const k of docs.kids(n.id)) place(k, `${dir}${s}/`, mine); }; place(top, '', new Set());
  const enc = s => s.split('/').map(encodeURIComponent).join('/');
  for (const [k, at] of where) {
    const n = docs.need(k); if (n.kind === 'base') { const t = docs.table(n); out.push({ name: `${at}.csv`, data: csv([['이름', ...t.props.map(p => p.name)], ...t.rows.map(r => [r.title || NONE, ...t.props.map(p => said(r.props[p.name], p))])]) }); continue; }
    const from = path.posix.dirname(at), link = to => enc(path.posix.relative(from === '.' ? '' : from, to)), up = docs.map.get(n.parent), props = up?.kind === 'base' && k !== id ? up.e.base.props.map(p => [p, docs.props(n, up.e.base)[p.name]]).filter(([, v]) => v != null).map(([p, v]) => `${p.name}: ${said(v, p)}`).join('\n') : '';
    const body = relink(docs.live(n), h => { if (h.startsWith('file:')) { const f = path.basename(h.slice(5)); pics.add(f); return link(`files/${f}`); } if (h.startsWith('doc:')) { const to = h.slice(4); return where.has(to) ? link(`${where.get(to)}${docs.need(to).kind === 'base' ? '.csv' : '.md'}`) : null; } return null; }).replace(/!(\[(?:\\.|[^\]\\])*\]\([^)]*\.csv\))/g, '$1').replace(/!?\[((?:\\.|[^\]\\])*)\]\(doc:[^)]*\)/g, '$1'); // 함께 내보내지 않는 문서는 이름만 남긴다
    out.push({ name: `${at}.md`, data: `# ${n.title || NONE}\n\n${props && `${props}\n\n`}${body}` });
  }
  for (const f of pics) { const p = docs.file(f); if (p) out.push({ name: `files/${f}`, data: docs.readFile(p) }); } return { name: `${name(top)}.zip`, data: zip(out) };
}
