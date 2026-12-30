// 문서 편집기. 글은 md.js가 나무 모양으로 읽고 쓰며, 고치는 일은 ProseMirror(prose.js)가 맡는다. 블록의 종류는 md.js의 NOTION과 같다.
import * as P from './prose.js';
import { h, key, toast, tool } from './app.js';
import { counter, inlineText, parse, stringify } from './md.js';
import { faces, menu, put, write } from './float.js';

const TOUCH = matchMedia('(pointer:coarse)').matches, DEEP = new Set(['paragraph', 'item', 'pre', 'image']), HOLDS = new Set(['doc', 'quote', 'callout', 'toggle', 'column']);
const shift = n => n.attrs.depth ? { style: `--d:${n.attrs.depth}` } : {}, holes = (tag, more = {}) => ({ toDOM: () => [tag, 0], parseDOM: [{ tag }], ...more }), pair = { content: 'block+', group: 'block', defining: true };
const mark = (tag, ...also) => ({ parseDOM: [tag, ...also].map(t => ({ tag: t })), toDOM: () => [tag, 0] });
export const schema = new P.Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*', attrs: { depth: { default: 0 } }, parseDOM: [{ tag: 'p' }], toDOM: n => ['p', shift(n), 0] },
    heading: { group: 'block', content: 'inline*', defining: true, attrs: { level: { default: 1 } }, parseDOM: [1, 2, 3, 4, 5, 6].map(level => ({ tag: `h${level}`, attrs: { level } })), toDOM: n => [`h${n.attrs.level}`, 0] },
    item: { group: 'block', content: 'inline*', defining: true, attrs: { kind: { default: 'bullet' }, checked: { default: false }, start: { default: null }, depth: { default: 0 } }, parseDOM: [{ tag: 'div[data-li]', getAttrs: d => ({ kind: d.dataset.li, checked: d.dataset.on === '1', start: Number(d.dataset.from) || null, depth: Number(d.dataset.depth) || 0 }) }], toDOM: n => ['div', { 'data-li': n.attrs.kind, 'data-on': n.attrs.checked ? 1 : 0, 'data-depth': n.attrs.depth, ...(n.attrs.start && { 'data-from': n.attrs.start }) }, 0] },
    quote: { ...pair, ...holes('blockquote') },
    callout: { ...pair, attrs: { icon: { default: '💡' } }, parseDOM: [{ tag: 'aside', getAttrs: d => ({ icon: d.dataset.icon || '💡' }) }], toDOM: n => ['aside', { 'data-icon': n.attrs.icon }, 0] },
    toggle: { ...pair, content: 'summary block+', attrs: { open: { default: false } }, ...holes('details') },
    summary: { content: 'inline*', defining: true, ...holes('summary') },
    columns: { group: 'block', content: 'column column+', parseDOM: [{ tag: 'div[data-cols]' }], toDOM: () => ['div', { 'data-cols': '' }, 0] },
    column: { content: 'block+', isolating: true, parseDOM: [{ tag: 'div[data-col]' }], toDOM: () => ['div', { 'data-col': '' }, 0] },
    pre: { group: 'block', content: 'text*', marks: '', code: true, defining: true, attrs: { lang: { default: '' }, depth: { default: 0 } }, parseDOM: [{ tag: 'pre', preserveWhitespace: 'full' }], toDOM: () => ['pre', ['code', 0]] },
    ...P.tableNodes({ tableGroup: 'block', cellContent: 'inline*', cellAttributes: { align: { default: null, getFromDOM: d => d.style.textAlign || null, setDOMAttr: (v, a) => { if (v) a.style = `${a.style || ''}text-align:${v}`; } } } }),
    divider: { group: 'block', parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
    image: { group: 'block', attrs: { src: { default: '' }, alt: { default: '' }, depth: { default: 0 } }, parseDOM: [{ tag: 'img[data-src]', getAttrs: d => ({ src: d.dataset.src, alt: d.alt }) }], toDOM: n => ['img', { 'data-src': n.attrs.src, alt: n.attrs.alt }] },
    base: { group: 'block', attrs: { id: {}, title: { default: '' } }, parseDOM: [{ tag: 'div[data-base]', getAttrs: d => ({ id: d.dataset.base, title: d.title }) }], toDOM: n => ['div', { 'data-base': n.attrs.id, title: n.attrs.title }] },
    raw: { group: 'block', content: 'text*', marks: '', code: true, defining: true, parseDOM: [{ tag: 'pre[data-raw]', priority: 60, preserveWhitespace: 'full' }], toDOM: () => ['pre', { 'data-raw': '' }, 0] },
    text: { group: 'inline' },
    mention: { inline: true, group: 'inline', atom: true, attrs: { id: {}, title: { default: '' } }, parseDOM: [{ tag: 'a[data-doc]', priority: 60, getAttrs: d => ({ id: d.dataset.doc, title: d.textContent }) }], toDOM: n => ['a', { 'data-doc': n.attrs.id }, n.attrs.title] },
    hard_break: { inline: true, group: 'inline', selectable: false, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
  },
  marks: {
    link: { attrs: { href: {}, title: { default: null } }, inclusive: false, parseDOM: [{ tag: 'a[href]', getAttrs: d => /^(https?|mailto|tel):/i.test(d.getAttribute('href')) ? { href: d.getAttribute('href'), title: null } : false }], toDOM: m => ['a', { href: m.attrs.href, title: m.attrs.title, rel: 'noreferrer noopener' }, 0] },
    strong: mark('strong', 'b'), em: mark('em', 'i'), strike: mark('s', 'del', 'strike'), underline: mark('u', 'ins'), highlight: mark('mark'), code: mark('code'),
  },
});
const N = schema.nodes, M = schema.marks, para = (depth = 0, content = null) => N.paragraph.create({ depth }, content), rename = (n, from, to) => ({ ...n, ...(n.type === from && { type: to }), ...(n.content && { content: n.content.map(c => rename(c, from, to)) }) }); // 블록의 코드는 글자의 코드와 이름이 겹쳐서 여기서만 pre라고 부른다
const read = text => schema.nodeFromJSON(rename(parse(text), 'code', 'pre')), textOf = n => stringify(rename(n.toJSON(), 'pre', 'code'));

/* ---------- 고치는 명령. (state, dispatch) 모양이고, 할 일이 아니면 false를 돌려준다 ---------- */

const { TextSelection: T, NodeSelection } = P, near = (tr, pos, dir = 1) => tr.setSelection(P.Selection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size)), dir));
const empty = n => n.type === N.paragraph && !n.content.size, lines = n => { const out = []; n.textContent.split('\n').forEach((l, i) => { if (i) out.push(N.hard_break.create()); if (l) out.push(schema.text(l)); }); return out; };
// up의 i번째 블록과 함께 움직일 것의 끝. 목록이면 그 아래에 들여 쓴 것까지이다
function tail(up, i) { const n = up.child(i); let j = i + 1; if (n.type === N.item) while (j < up.childCount && DEEP.has(up.child(j).type.name) && (up.child(j).attrs.depth > n.attrs.depth)) j++; return j; }
const most = (up, i) => { const p = i > 0 && up.child(i - 1); return !p || !DEEP.has(p.type.name) ? 0 : p.attrs.depth + (p.type === N.item ? 1 : 0); };
const posOf = (up, start, i) => { let p = start; for (let k = 0; k < i; k++) p += up.child(k).nodeSize; return p; };

function enter(s, go) {
  if (s.selection instanceof P.CellSelection || !s.selection.$from.parent.isTextblock) return false; const tr = s.tr; if (!s.selection.empty) tr.deleteSelection();
  const { $from: f } = tr.selection, n = f.parent, pos = f.before(), a = n.attrs, end = () => { go?.(tr.scrollIntoView()); return true; };
  if (n.type === N.item) {
    if (!n.content.size) { tr.setNodeMarkup(pos, a.depth ? null : N.paragraph, a.depth ? { ...a, depth: a.depth - 1 } : { depth: 0 }); return end(); }
    if (!f.parentOffset) { tr.insert(pos, N.item.create({ ...a, checked: false })); return end(); } tr.split(f.pos, 1, [{ type: N.item, attrs: { ...a, checked: false, start: null } }]); return end();
  }
  if (n.type === N.paragraph && a.depth) { if (!n.content.size) tr.setNodeMarkup(pos, null, { depth: a.depth - 1 }); else tr.split(f.pos, 1, [{ type: N.paragraph, attrs: a }]); return end(); }
  if (n.type === N.summary) {
    const t = f.node(-1), at = f.before(-1), rest = n.content.cut(f.parentOffset); if (!n.content.size && t.childCount === 2 && empty(t.child(1))) { tr.replaceWith(at, at + t.nodeSize, para()); near(tr, at + 1); return end(); }
    tr.delete(f.pos, f.end()); if (t.attrs.open) { const to = tr.selection.$from.after(); tr.insert(to, para(0, rest)); near(tr, to + 1); } else { const to = tr.selection.$from.after(-1); tr.insert(to, N.toggle.create(null, [N.summary.create(null, rest), para()])); near(tr, to + 2); } return end();
  }
  if (P.isInTable(s)) { // 표에서는 아래 칸으로 간다. 마지막 줄이면 한 줄을 더한다
    const r = P.selectedRect(s); if (r.top + 1 >= r.map.height) { if (go) { P.addRowAfter(s, t => go(t)); } return !go ? true : 'next'; } const to = r.tableStart + r.map.map[(r.top + 1) * r.map.width + r.left]; near(tr, to + 1); return end();
  }
  return false;
}
function back(s, go) {
  const { empty: none, $from: f } = s.selection; if (!none || f.parentOffset || !f.parent.isTextblock) return false; const n = f.parent, pos = f.before(), a = n.attrs, tr = s.tr, end = () => { go?.(tr.scrollIntoView()); return true; };
  if (n.type === N.item) { tr.setNodeMarkup(pos, N.paragraph, { depth: a.depth }); return end(); } if (n.type === N.paragraph && a.depth) { tr.setNodeMarkup(pos, null, { depth: a.depth - 1 }); return end(); } if (n.type === N.heading) { tr.setNodeMarkup(pos, N.paragraph); return end(); }
  if (n.type === N.pre || n.type === N.raw) { if (n.content.size) return false; tr.setNodeMarkup(pos, N.paragraph); return end(); }
  if (n.type === N.summary) { const t = f.node(-1), at = f.before(-1), kids = [para(0, n.content)]; t.forEach((c, _, i) => { if (i && !(t.childCount === 2 && empty(c))) kids.push(c); }); tr.replaceWith(at, at + t.nodeSize, kids); near(tr, at + 1); return end(); }
  const i = f.index(-1), before = i && f.node(-1).child(i - 1);
  if (before && before.type === N.toggle && !before.attrs.open) { const to = pos - before.nodeSize + 1 + before.child(0).nodeSize; if (!n.content.size) tr.delete(pos, pos + n.nodeSize); tr.setSelection(T.create(tr.doc, to - 1)); return end(); }
  if (before && before.isTextblock && !before.type.spec.code && n.type === N.paragraph) { tr.join(pos); return end(); } return false;
}
const indent = dir => (s, go) => {
  const { $from: f, $to: t } = s.selection; if (f.parent.type === N.pre && f.sameParent(t)) { if (dir > 0) go?.(s.tr.insertText('  ')); return true; } const r = f.blockRange(t); if (!r || !HOLDS.has(r.parent.type.name)) return false;
  const up = r.parent, first = up.child(r.startIndex); if (!DEEP.has(first.type.name)) return true; if (dir > 0 ? first.attrs.depth >= most(up, r.startIndex) : !first.attrs.depth) return true;
  const last = tail(up, r.endIndex - 1), tr = s.tr; for (let i = r.startIndex; i < last; i++) { const n = up.child(i); if (DEEP.has(n.type.name)) tr.setNodeMarkup(posOf(up, f.start(r.depth), i), null, { ...n.attrs, depth: Math.max(0, n.attrs.depth + dir) }); } go?.(tr); return true;
};
// 블록의 종류를 바꾼다. 골라 둔 블록이 여럿이면 모두 바뀐다
export const turn = (type, attrs = {}) => (s, go) => {
  const { from, to, $from: f } = s.selection, tr = s.tr, some = []; s.doc.nodesBetween(from, to, (n, pos, up) => { if (n.isTextblock && HOLDS.has(up.type.name) && n.type !== N.summary) some.push([n, pos]); return !n.isTextblock; });
  if (!some.length) { if (f.parent.type !== N.summary) return false; const t = f.node(-1), at = f.before(-1); if (type === 'toggle') return true; const kids = [N.paragraph.create(null, f.parent.content)]; t.forEach((c, _, i) => { if (i) kids.push(c); }); tr.replaceWith(at, at + t.nodeSize, kids); near(tr, at + 1); go?.(tr); return true; }
  if (!go) return true;
  for (const [n, was] of some.reverse()) {
    const text = n.type.spec.code ? lines(n) : n.content, depth = n.attrs.depth || 0; let next;
    if (type === 'pre') next = N.pre.create({ lang: '', depth }, n.textBetween(0, n.content.size, '\n', x => x.attrs.title || '\n') ? schema.text(n.textBetween(0, n.content.size, '\n', x => x.attrs.title || '\n')) : null);
    else if (type === 'toggle') next = N.toggle.create({ open: true }, [N.summary.create(null, text), para()]); else if (type === 'quote' || type === 'callout') next = N[type].create(null, para(0, text)); else next = N[type].create({ ...attrs, ...(DEEP.has(type) && { depth }) }, text);
    const at = s.selection.$from.pos; tr.replaceWith(was, was + n.nodeSize, next); if (some.length === 1) { const inside = type === 'toggle' || type === 'quote' || type === 'callout' ? 2 : 1; tr.setSelection(T.create(tr.doc, Math.min(was + inside + (n.type.spec.code || type === 'pre' ? 0 : at - was - 1), was + next.nodeSize - 1))); if (!tr.selection.$from.parent.isTextblock) near(tr, was + 1); }
  } go(tr.scrollIntoView()); return true;
};
// 새 블록을 넣는다. 빈 줄이면 그 자리에, 아니면 아래에
function add(view, node, inside) {
  const { state: s } = view; let f = s.selection.$from, d = f.depth; while (d > 0 && !(HOLDS.has(f.node(d - 1).type.name) && f.node(d).type !== N.summary)) d--; const tr = s.tr; let at;
  if (!d) { at = s.selection.to; tr.insert(at, node); } else if (empty(f.node(d))) { at = f.before(d); tr.replaceWith(at, f.after(d), node); } else { at = f.after(d); tr.insert(at, node); }
  const end = at + node.nodeSize, r = tr.doc.resolve(end); if (inside) near(tr, at + 1); else { if (!r.nodeAfter?.isTextblock) tr.insert(end, para()); near(tr, end + 1); } view.dispatch(tr.scrollIntoView()); view.focus();
}
const table = (w, t) => N.table.create(null, Array.from({ length: t }, (_, y) => N.table_row.create(null, Array.from({ length: w }, () => (y ? N.table_cell : N.table_header).create()))));
const cols = n => N.columns.create(null, Array.from({ length: n }, () => N.column.create(null, para())));

// 고른 블록 하나(pos)의 자리. 움직이거나 지울 때 쓴다
function chunk(doc, pos) { const r = doc.resolve(pos), up = r.parent, i = r.index(), j = tail(up, i); let to = pos; for (let k = i; k < j; k++) to += up.child(k).nodeSize; return { up, i, j, from: pos, to, start: r.start() }; }
function cut(tr, c) { if (c.up.childCount === c.j - c.i) tr.replaceWith(c.from, c.to, para()); else tr.delete(c.from, c.to); }
function hop(dir) { return (s, go) => { // 한 칸 위나 아래로
  const { $from: f } = s.selection; let d = f.depth; if (s.selection instanceof NodeSelection) d++; while (d > 0 && !(HOLDS.has((d - 1 <= f.depth ? f.node(d - 1) : f.parent).type.name) && (d > f.depth || f.node(d).type !== N.summary))) d--; if (!d) return false;
  const c = chunk(s.doc, d > f.depth ? s.selection.from : f.before(d)), least = c.up.type === N.toggle ? 1 : 0; let to; if (dir < 0) { let i = c.i - 1; if (i < least) return true; const deep = c.up.child(c.i).attrs.depth || 0; while (i > least && (c.up.child(i).attrs.depth || 0) > deep) i--; to = posOf(c.up, c.start, i); } else { if (c.j >= c.up.childCount) return true; to = posOf(c.up, c.start, tail(c.up, c.j)); }
  if (go) { const tr = s.tr, kids = s.doc.slice(c.from, c.to).content, off = s.selection.from - c.from, node = s.selection instanceof NodeSelection; tr.insert(to, kids); const m = tr.mapping.map(c.from); tr.delete(m, m + c.to - c.from); const at = (dir < 0 ? to : to - (c.to - c.from)) + off; tr.setSelection(node ? NodeSelection.create(tr.doc, at) : T.create(tr.doc, at)); go(tr.scrollIntoView()); } return true;
}; }

/* ---------- 저절로 맞추는 것: 들여쓰기의 깊이, 표의 첫 줄, 번호, 빈 줄의 안내 ---------- */

const tidy = new P.Plugin({ appendTransaction(trs, _, s) {
  if (!trs.some(t => t.docChanged)) return null; const tr = s.tr; const walk = (up, start) => {
    let top = 0, pos = start; up.forEach((n, _, i) => {
      if (HOLDS.has(up.type.name)) { const has = n.attrs.depth || 0, d = DEEP.has(n.type.name) ? Math.min(has, top) : 0; if (d !== has) tr.setNodeMarkup(pos, null, { ...n.attrs, depth: d }); if (!empty(n)) top = n.type === N.item ? d + 1 : d; }
      if (n.type === N.table) n.forEach((r, a, y) => r.forEach((c, b) => { const type = y ? N.table_cell : N.table_header; if (c.type !== type) tr.setNodeMarkup(pos + 1 + a + 1 + b, type, c.attrs); })); else if (!n.isTextblock && !n.isLeaf) walk(n, pos + 1); pos += n.nodeSize;
    }); }; walk(s.doc, 0); return tr.docChanged ? tr : null;
} });
function numbers(doc) { const out = []; const walk = (up, start) => { const count = counter(); up.forEach((n, off) => { const c = count({ type: n.type === N.pre ? 'code' : n.type.name, attrs: n.attrs }); if (c) out.push(P.Decoration.node(start + off, start + off + n.nodeSize, { style: `--n:"${c.n}."` })); if (HOLDS.has(n.type.name) || n.type === N.columns) walk(n, start + off + 1); }); }; walk(doc, 0); return P.DecorationSet.create(doc, out); }
const counts = new P.Plugin({ state: { init: (_, s) => numbers(s.doc), apply: (tr, old) => tr.docChanged ? numbers(tr.doc) : old }, props: { decorations(s) { return this.getState(s); } } });
const hints = new P.Plugin({ props: { decorations(s) {
  const out = [], { $from: f, empty: none } = s.selection, on = none && f.parent.isTextblock && !f.parent.content.size ? f.before() : -1;
  s.doc.descendants((n, pos, up) => { if (!n.isTextblock) return true; if (!n.content.size) { const say = n.type === N.heading ? `제목 ${n.attrs.level}` : n.type === N.summary ? '접는 글의 제목' : (s.doc.childCount === 1 || pos === on) && n.type === N.paragraph && up.type !== N.table_cell ? (up.type === N.toggle ? '접어 둘 글' : TOUCH ? '글 적기' : '글을 적거나 /를 눌러 고르기') : ''; if (say) out.push(P.Decoration.node(pos, pos + n.nodeSize, { class: 'hint', 'data-hint': say })); } return false; }); return P.DecorationSet.create(s.doc, out);
} } });

/* ---------- 적는 대로 바뀌는 것 ---------- */

const plainOnly = s => { const { $from: f } = s.selection; return HOLDS.has(f.node(-1)?.type.name) && f.parent.type !== N.summary && !f.parent.type.spec.code; };
const line = (re, type, attrs) => new P.InputRule(re, (s, m, from, to) => { if (!plainOnly(s)) return null; const a = typeof attrs === 'function' ? attrs(m) : attrs || {}, cleared = s.apply(s.tr.delete(from, to)); let out = null; turn(type, a)(cleared, tr => { out = tr; }); if (!out) return null; const tr = s.tr.delete(from, to); for (const st of out.steps) tr.step(st); tr.setSelection(P.Selection.fromJSON(tr.doc, out.selection.toJSON())); return tr; });
const wrap = (re, type) => new P.InputRule(re, (s, m, from, to) => { if (s.selection.$from.parent.type.spec.code) return null; const text = m[2], start = from + m[1].length, tr = s.tr; tr.replaceWith(start, to, schema.text(text, M[type].create().addToSet(s.doc.resolve(start).marks()))); return tr.removeStoredMark(M[type]); });
const typed = P.inputRules({ rules: [
  line(/^\s*[-*+]\s$/, 'item', { kind: 'bullet' }), line(/^(\d{1,3})[.)]\s$/, 'item', m => ({ kind: 'number', start: Number(m[1]) === 1 ? null : Number(m[1]) })), line(/^\[([ xX])?\]\s$/, 'item', m => ({ kind: 'todo', checked: /x/i.test(m[1] || '') })), line(/^(#{1,4})\s$/, 'heading', m => ({ level: m[1].length })), line(/^>\s$/, 'toggle'), line(/^["|]\s$/, 'quote'), line(/^```$/, 'pre'),
  new P.InputRule(/^(---|—-)$/, (s, m, from, to) => { if (!plainOnly(s)) return null; const at = s.selection.$from.before(), n = s.selection.$from.parent; if (n.content.size !== to - from) return null; const tr = s.tr.replaceWith(at, at + n.nodeSize, [N.divider.create(), para()]); return tr.setSelection(T.create(tr.doc, at + 2)); }),
  ...[[/(^|[^*])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, 'strong'], [/(^|[^*\w])\*([^*\s](?:[^*]*[^*\s])?)\*$/, 'em'], [/(^|[^~])~~([^~\s](?:[^~]*[^~\s])?)~~$/, 'strike'], [/(^|[^`])`([^`]+)`$/, 'code'], [/(^|[^=])==([^=\s](?:[^=]*[^=\s])?)==$/, 'highlight']].map(x => wrap(...x)),
] });

/* ---------- 붙여 넣기 ---------- */

// 다른 곳에서 복사한 HTML의 겹친 목록을 깊이를 적은 줄로 펴고, 칸을 합친 표는 푼다. 웹에 있는 그림은 링크로 남긴다
function flat(html) {
  if (/data-pm-slice/.test(html)) return html; const d = new DOMParser().parseFromString(html, 'text/html'); d.querySelectorAll('script,style,meta,title,button,svg').forEach(e => e.remove()); d.querySelectorAll('[colspan],[rowspan]').forEach(e => { e.removeAttribute('colspan'); e.removeAttribute('rowspan'); }); d.querySelectorAll('b[style*="font-weight:normal"],b[style*="font-weight: normal"]').forEach(e => e.replaceWith(...e.childNodes));
  d.querySelectorAll('img').forEach(e => { const src = e.getAttribute('src') || ''; if (/^https?:/.test(src)) { const a = d.createElement('a'); a.href = src; a.textContent = e.alt || src; e.replaceWith(a); } else e.remove(); });
  const rows = (list, depth) => [...list.children].flatMap(li => { if (/^(UL|OL)$/.test(li.tagName)) return rows(li, depth + 1); const sub = [...li.querySelectorAll('ul,ol')].filter(x => x.parentElement.closest('li') === li), box = li.querySelector('input[type=checkbox]'), out = d.createElement('div'); out.dataset.li = box ? 'todo' : list.tagName === 'OL' ? 'number' : 'bullet'; if (box?.checked || box?.hasAttribute('checked')) out.dataset.on = '1'; out.dataset.depth = depth; box?.remove(); sub.forEach(x => x.remove()); li.querySelectorAll('p,div,label').forEach((x, i) => { if (i) x.before(d.createElement('br')); x.replaceWith(...x.childNodes); }); out.append(...li.childNodes); return [out, ...sub.flatMap(x => rows(x, depth + 1))]; });
  for (const list of [...d.querySelectorAll('ul,ol')].filter(x => !x.parentElement.closest('ul,ol'))) list.replaceWith(...rows(list, 0)); return d.body.innerHTML;
}
const ends = c => new P.Slice(c, c.firstChild?.type === N.paragraph ? 1 : 0, c.lastChild?.type === N.paragraph ? 1 : 0);

/* ---------- 편집기 ---------- */

// 넣을 수 있는 것. say는 찾을 때 함께 보는 말, kind는 바꾸기로도 되는 것
const KINDS = [
  ['글', 'text', 'text paragraph', 'paragraph'], ['제목 1', 'h1', 'heading title 큰제목 #', 'heading', { level: 1 }], ['제목 2', 'h2', 'heading title ##', 'heading', { level: 2 }], ['제목 3', 'h3', 'heading title ###', 'heading', { level: 3 }],
  ['할 일', 'todo', 'todo 체크 []', 'item', { kind: 'todo' }], ['글머리', 'list', 'bullet list 목록 -', 'item', { kind: 'bullet' }], ['번호', 'numbers', 'number list 목록 1.', 'item', { kind: 'number' }], ['접는 글', 'fold', 'toggle 토글 >', 'toggle'], ['인용', 'quote', 'quote "', 'quote'], ['색 상자', 'note', 'callout 콜아웃', 'callout'], ['코드', 'code', 'code ```', 'pre'],
];

// deps: picture(이름) 그림의 주소, upload(파일) 이름, page(번호) 문서, pages() 문서 목록, open(번호), base(번호) 안에 펼칠 데이터베이스, make(kind, 제목) 하위 문서 만들기, onchange, bar 휴대폰의 아래 막대
export function editor(text, deps) {
  let view = null, pop = null, held = null, busy = false; const mentions = new Set(), grip = h('div', { class: 'grip', hidden: true }), here = h('i', { class: 'here', hidden: true }), wrapEl = h('div', { class: 'doc-text' }), run = f => { f(view.state, view.dispatch, view); view.focus(); };
  const change = (get, attrs, quiet) => { const pos = get(), n = view.state.doc.nodeAt(pos); if (!n) return; const tr = view.state.tr.setNodeMarkup(pos, null, { ...n.attrs, ...attrs }); if (quiet) tr.setMeta('addToHistory', false); view.dispatch(tr); };
  const files = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => { images([...files.files]); files.value = ''; } });
  async function images(list, at) { for (const f of list.filter(x => x.type.startsWith('image/'))) { try { const src = `file:${await deps.upload(f)}`, node = N.image.create({ src, alt: '' }); if (at != null) { view.dispatch(view.state.tr.insert(at, node)); at += node.nodeSize; } else add(view, node); } catch (e) { toast(e.message); } } }

  // 넣기 목록
  const insert = [
    ['표', 'table', 'table', () => add(view, table(3, 3), true)], ['그림', 'image', 'image picture 이미지 사진', () => files.click()], ['구분선', 'line', 'divider hr ---', () => add(view, N.divider.create())], ['2단', 'cols', 'columns 두 단', () => add(view, cols(2), true)], ['3단', 'cols', 'columns 세 단', () => add(view, cols(3), true)],
    ['문서 링크', 'link', 'link mention page @', () => { view.dispatch(view.state.tr.insertText('@')); open('@', view.state.selection.from - 1); }], ['새 문서', 'page', 'page 페이지 하위', () => below('page')], ['데이터베이스', 'table', 'database db 보드 달력 board calendar', () => below('base')],
  ];
  async function below(kind) { try { const { id, title } = await deps.make(kind, ''); if (kind === 'base') add(view, N.base.create({ id, title })); else { run((s, go) => go(s.tr.replaceSelectionWith(N.mention.create({ id, title }), false))); await deps.saved?.(); deps.open(id); } } catch (e) { toast(e.message); } }
  const kinds = KINDS.map(([name, icon, say, type, attrs]) => ({ name, icon, say, run: () => run(turn(type, attrs)) })), things = [...kinds, ...insert.map(([name, icon, say, go]) => ({ name, icon, say, run: go }))];

  // 적는 자리에 뜨는 목록. / 는 넣을 것, @ 와 [[ 는 문서
  const list = h('div', { class: 'menu sheet pics', role: 'listbox', 'aria-label': '고르기', popover: 'manual' }); let shown = [], at = 0;
  const close = () => { if (!pop) return; pop = null; list.hidePopover(); list.remove(); }, open = (kind, from) => { pop = { kind, from }; at = 0; document.body.append(list); list.showPopover(); fill(); };
  const pickNow = x => { const { from } = pop, to = view.state.selection.from; close(); view.dispatch(view.state.tr.delete(from, to)); x.run(); };
  function fill() {
    const { kind, from } = pop, { state: s } = view, f = s.selection.from, head = s.doc.textBetween(from, Math.min(from + kind.length, s.doc.content.size)); if (!s.selection.empty || f < from + kind.length || head !== kind || !s.doc.resolve(from).sameParent(s.doc.resolve(f))) return close();
    const word = s.doc.textBetween(from + kind.length, f).toLowerCase(), bare = word.replace(/\s/g, ''); if (word.length > 30 || /^\s/.test(word)) return close();
    if (kind === '/') shown = things.filter(x => !bare || `${x.name} ${x.say}`.toLowerCase().replace(/\s/g, '').includes(bare)); else { const put1 = p => run((st, go) => go(st.tr.replaceSelectionWith(N.mention.create({ id: p.id, title: p.title || '제목 없음' }), false).insertText(' '))); shown = deps.pages().filter(p => !bare || p.title.toLowerCase().replace(/\s/g, '').includes(bare)).slice(0, 30).map(p => ({ name: p.title || '제목 없음', mark: p.icon, icon: p.icon ? '' : p.kind === 'base' ? 'table' : 'page', run: () => put1(p) })); if (word.trim()) shown.push({ name: `새 문서: ${word.trim()}`, icon: 'plus', run: async () => { try { put1(await deps.make('page', word.trim())); } catch (e) { toast(e.message); } } }); }
    if (!shown.length) { if (bare.length > 3 || !shown.length && kind === '/' && bare.length > 1) return close(); } at = Math.min(at, Math.max(0, shown.length - 1));
    list.replaceChildren(h('div', { class: 'rowsof' }, shown.length ? shown.map((x, i) => h('button', { type: 'button', role: 'option', 'aria-selected': String(i === at), onpointerdown: e => e.preventDefault(), onclick: () => pickNow(x) }, x.icon ? dualLensIcon(x.icon) : h('i', null, x.mark || ''), h('span', null, x.name))) : h('p', { class: 'small' }, '찾는 것이 없어요.'))); const c = view.coordsAtPos(from); put(list, c); list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }
  const popper = new P.Plugin({
    props: {
      handleTextInput(v, from, to, t) { // 글자가 들어간 뒤에 목록을 연다
        const f = v.state.doc.resolve(from), before = f.parent.textBetween(0, f.parentOffset, '\n', ' '), code = f.parent.type.spec.code; if (code) return false; const last = t.at(-1), prev = (before + t).at(-2) || '';
        const kind = last === '/' && (!prev || /\s/.test(prev)) ? '/' : last === '@' && (!prev || /\s/.test(prev)) ? '@' : last === '[' && prev === '[' ? '[[' : ''; if (kind) setTimeout(() => { const p = from + t.length - kind.length; if (!v.isDestroyed && p > 0 && v.state.doc.content.size > p + kind.length && v.state.doc.textBetween(p, p + kind.length) === kind) open(kind, p); }); return false;
      },
      handleKeyDown(v, e) { if (!pop) return false; if (e.key === 'Escape') { close(); return true; } if (!shown.length) return false; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; fill(); return true; } if (e.key === 'Enter' || e.key === 'Tab') { pickNow(shown[at]); return true; } return false; },
      handleDOMEvents: { blur: () => { setTimeout(() => { if (!view.hasFocus()) { close(); hideBar(); } }, 120); return false; } },
    }, view: () => ({ update: () => { if (pop) fill(); } }),
  });

  // 고른 글 위에 뜨는 막대와, 표에 있을 때 뜨는 막대
  const word = h('div', { class: 'marks sheet', popover: 'manual', onpointerdown: e => e.preventDefault() }), grid = h('div', { class: 'marks sheet', popover: 'manual', onpointerdown: e => e.preventDefault() }); let down = false;
  const linkNow = () => { const { from, to, $from: f } = view.state.selection, now = M.link.isInSet(view.state.doc.rangeHasMark(from, to, M.link) ? f.marksAcross(view.state.doc.resolve(to)) || f.marks() : f.marks()) || null, c = view.coordsAtPos(from); write({ left: c.left, right: c.right, top: c.top, bottom: view.coordsAtPos(to).bottom }, { label: '링크 주소', value: now?.attrs.href || '', placeholder: 'https://', drop: now && (() => run((s, go) => go(s.tr.removeMark(from, to, M.link)))) }, v => { if (!v) return false; const href = /^(https?|mailto|tel):/i.test(v) ? v : `https://${v}`; run((s, go) => go(from === to ? s.tr.insert(from, schema.text(href, [M.link.create({ href })])) : s.tr.addMark(from, to, M.link.create({ href })))); }); };
  const marksOf = [['strong', 'bold', '굵게'], ['em', 'italic', '기울임'], ['underline', 'under', '밑줄'], ['strike', 'strike', '취소선'], ['highlight', 'marker', '형광펜'], ['code', 'code', '코드']], markOn = m => { const { from, to } = view.state.selection; return view.state.doc.rangeHasMark(from, to, M[m]); };
  const markBtns = marksOf.map(([m, pic, name]) => { const b = key(pic, name, () => run(P.toggleMark(M[m])), 'ico'); b.dataset.m = m; return b; }); word.append(...markBtns, key('link', '링크', linkNow, 'ico'));
  const inGrid = f => () => run(f); grid.append(key('rowadd', '줄 추가', inGrid(P.addRowAfter), 'ico'), key('coladd', '칸 추가', inGrid(P.addColumnAfter), 'ico'), key('rowdel', '줄 삭제', inGrid((s, go) => { const r = P.selectedRect(s); return r.top === 0 && r.bottom >= r.map.height ? P.deleteTable(s, go) : P.deleteRow(s, go); }), 'ico'), key('coldel', '칸 삭제', inGrid((s, go) => P.selectedRect(s).map.width < 2 ? P.deleteTable(s, go) : P.deleteColumn(s, go)), 'ico'), key('align', '정렬', () => alignNext(), 'ico'), key('trash', '표 삭제', inGrid(P.deleteTable), 'ico'));
  function alignNext() { const s = view.state, r = P.selectedRect(s), now = s.selection.$from.parent.attrs.align, next = now === 'center' ? 'right' : now === 'right' ? null : 'center', tr = s.tr; for (let y = 0; y < r.map.height; y++) for (let x = r.left; x < r.right; x++) { const p = r.tableStart + r.map.map[y * r.map.width + x]; tr.setNodeMarkup(p, null, { ...s.doc.nodeAt(p).attrs, align: next }); } view.dispatch(tr); view.focus(); }
  const showBar = (b, on, at) => { const has = b.matches(':popover-open'); if (!on) { if (has) b.hidePopover(); return; } if (!b.isConnected) document.body.append(b); if (!has) b.showPopover(); const w = b.offsetWidth, t = b.offsetHeight; b.style.left = `${Math.max(8, Math.min(at.left, innerWidth - w - 8))}px`; b.style.top = `${at.top - t - 7 > 8 ? at.top - t - 7 : Math.min(at.bottom + 7, innerHeight - t - 8)}px`; }, hideBar = () => { showBar(word, false); showBar(grid, false); };
  function bars() {
    const { state: s } = view, sel = s.selection, on = view.hasFocus() && !down, inside = on && P.isInTable(s), text = on && !(sel instanceof NodeSelection) && !sel.empty && !sel.$from.parent.type.spec.code; const box = wrapEl.parentElement?.closest('.page')?.getBoundingClientRect(), seen = c => !box || (c.bottom > box.top && c.top < box.bottom);
    if (text && !(sel instanceof P.CellSelection)) { const a = view.coordsAtPos(sel.from), b = view.coordsAtPos(sel.to); for (const x of markBtns) x.setAttribute('aria-pressed', String(markOn(x.dataset.m))); showBar(word, seen(a) && !TOUCH, { left: Math.min(a.left, b.left), top: a.top, bottom: b.bottom }); showBar(grid, false); }
    else { showBar(word, false); if (inside) { const t = view.domAtPos(P.selectedRect(s).tableStart).node; const r = (t.closest?.('.grid') || t.parentElement.closest('.grid'))?.getBoundingClientRect(); showBar(grid, !!r && seen(r), r || {}); } else showBar(grid, false); }
  }
  const barring = new P.Plugin({ props: { handleDOMEvents: { pointerdown: () => { down = true; return false; } } }, view: () => ({ update: () => { bars(); tools?.fresh(); } }) }), up = () => { if (down) { down = false; setTimeout(() => view && !view.isDestroyed && bars()); } }; addEventListener('pointerup', up);

  /* 블록마다의 모양 */
  const quiet = box => m => m.type !== 'selection' && !box?.contains(m.target), press = e => e.preventDefault();
  const looks = {
    item(node, _, get) {
      const pin = h('span', { class: 'mk', contenteditable: 'false' }), contentDOM = h('div', { class: 'w' }), dom = h('div', { class: 'li' }, pin, contentDOM), box = h('button', { type: 'button', class: 'tick', role: 'checkbox', 'aria-label': '한 일', onmousedown: press, onclick: () => change(get, { checked: box.getAttribute('aria-checked') !== 'true' }) }, dualLensIcon('check'));
      const paint = n => { const { kind, checked, depth } = n.attrs; dom.dataset.li = kind; dom.style.setProperty('--d', depth); dom.toggleAttribute('data-done', kind === 'todo' && checked); box.setAttribute('aria-checked', String(checked)); if (kind === 'todo' ? !box.isConnected : box.parentElement) kind === 'todo' ? pin.replaceChildren(box) : pin.replaceChildren(); }; paint(node);
      return { dom, contentDOM, update: n => n.type === N.item && (paint(n), true), ignoreMutation: quiet(contentDOM), stopEvent: e => pin.contains(e.target) };
    },
    toggle(node, _, get) {
      const contentDOM = h('div', { class: 'in' }), b = h('button', { type: 'button', class: 'tw', 'aria-label': '펼치기', contenteditable: 'false', onmousedown: press, onclick: () => { const open = !dom.hasAttribute('data-open'); if (!open) { const pos = get(), n = view.state.doc.nodeAt(pos), { from } = view.state.selection; if (from > pos + 1 + n.child(0).nodeSize && from < pos + n.nodeSize) view.dispatch(view.state.tr.setSelection(T.create(view.state.doc, pos + n.child(0).nodeSize))); } change(get, { open }, true); } }, dualLensIcon('next2')), dom = h('div', { class: 'toggle' }, b, contentDOM);
      const paint = n => { dom.toggleAttribute('data-open', n.attrs.open); b.setAttribute('aria-expanded', String(n.attrs.open)); }; paint(node); return { dom, contentDOM, update: n => n.type === N.toggle && (paint(n), true), ignoreMutation: quiet(contentDOM), stopEvent: e => b.contains(e.target) };
    },
    callout(node, _, get) { const contentDOM = h('div', { class: 'in' }), b = h('button', { type: 'button', class: 'em', 'aria-label': '아이콘', contenteditable: 'false', onmousedown: press, onclick: () => faces(b, b.textContent, icon => change(get, { icon })) }), dom = h('div', { class: 'callout' }, b, contentDOM), paint = n => { if (b.textContent !== n.attrs.icon) b.textContent = n.attrs.icon; }; paint(node); return { dom, contentDOM, update: n => n.type === N.callout && (paint(n), true), ignoreMutation: quiet(contentDOM), stopEvent: e => b.contains(e.target) }; },
    pre(node, _, get) {
      const contentDOM = h('code', { spellcheck: 'false' }), lang = h('button', { type: 'button', class: 'lang', onmousedown: press, onclick: () => write(lang, { label: '언어', value: view.state.doc.nodeAt(get()).attrs.lang, placeholder: '예: js, python' }, v => { change(get, { lang: v.replace(/[`\s]/g, '').slice(0, 30) }); view.focus(); }) }), top = h('div', { class: 'code-top', contenteditable: 'false' }, lang, tool('copy', '복사', () => deps.copy(view.state.doc.nodeAt(get()).textContent))), dom = h('div', { class: 'codebox' }, top, h('pre', null, contentDOM));
      const paint = n => { lang.textContent = n.attrs.lang || '언어'; dom.style.setProperty('--d', n.attrs.depth); }; paint(node); return { dom, contentDOM, update: n => n.type === N.pre && (paint(n), true), ignoreMutation: quiet(contentDOM), stopEvent: e => top.contains(e.target) };
    },
    table() { const contentDOM = h('tbody'), dom = h('div', { class: 'grid' }, h('table', null, contentDOM)); return { dom, contentDOM, update: n => n.type === N.table, ignoreMutation: quiet(contentDOM) }; },
    image(node) {
      const dom = h('figure', { contenteditable: 'false' }); let src = null; const paint = n => { dom.style.setProperty('--d', n.attrs.depth); if (n.attrs.src === src) return; src = n.attrs.src; const web = /^https?:/.test(src); if (web || !src.startsWith('file:')) { dom.replaceChildren(h('p', { class: 'small' }, web ? ['웹에 있는 그림 ', h('a', { href: src, target: '_blank', rel: 'noreferrer noopener' }, n.attrs.alt || src)] : `그림을 찾지 못했어요: ${src}`)); return; } const img = h('img', { alt: n.attrs.alt }); dom.replaceChildren(img); deps.picture(src.slice(5)).then(u => { img.src = u; }, () => dom.replaceChildren(h('p', { class: 'small' }, '그림을 찾지 못했어요.'))); }; paint(node);
      return { dom, update: n => n.type === N.image && (paint(n), true), ignoreMutation: () => true };
    },
    base(node) { const dom = h('div', { class: 'embed', contenteditable: 'false' }), inner = deps.base(node.attrs.id, node.attrs.title); dom.append(inner.el); return { dom, update: n => n.type === N.base && n.attrs.id === node.attrs.id, ignoreMutation: () => true, stopEvent: () => true, destroy: () => inner.destroy?.() }; },
    raw() { const contentDOM = h('pre'), dom = h('div', { class: 'rawbox', 'data-tip': '여기서는 고칠 수 없는 모양이라 글자 그대로 보여요' }, contentDOM); return { dom, contentDOM }; },
    mention(node) { const dom = h('a', { class: 'mention', href: `#d:${node.attrs.id}`, onclick: e => { e.preventDefault(); if (deps.page(node.attrs.id)) deps.open(node.attrs.id); } }), paint = () => { const p = deps.page(node.attrs.id); dom.classList.toggle('lost', !p); dom.replaceChildren(p?.icon ? h('i', null, p.icon) : dualLensIcon(p?.kind === 'base' ? 'table' : 'page'), h('span', null, p ? p.title || '제목 없음' : node.attrs.title || '지워진 문서')); }; paint(); mentions.add(paint); return { dom, ignoreMutation: () => true, stopEvent: e => /^(mouse|pointer|click)/.test(e.type), destroy: () => mentions.delete(paint) }; },
  };

  /* 블록 왼쪽의 손잡이. 끌면 옮기고, 누르면 할 수 있는 일이 뜬다 */
  function under(x, y) { // 그 높이에 있는 블록
    const r = view.dom.getBoundingClientRect(), hit = view.posAtCoords({ left: Math.max(r.left + 3, Math.min(x, r.right - 3)), top: y }); if (!hit) return null; const doc = view.state.doc; let pos = -1, leaf = hit.inside >= 0 && doc.nodeAt(hit.inside); const f = doc.resolve(leaf && leaf.isBlock && leaf.isLeaf ? hit.inside : hit.pos);
    if (leaf && leaf.isBlock && leaf.isLeaf && HOLDS.has(f.parent.type.name)) pos = hit.inside; let d = f.depth; const good = k => HOLDS.has(f.node(k - 1).type.name) && f.node(k).type !== N.summary; if (pos < 0) { while (d > 0 && !good(d)) d--; if (!d) return null; pos = f.before(d); }
    for (;;) { const el = view.nodeDOM(pos), b = el?.getBoundingClientRect?.(); if (!b) return null; let k = doc.resolve(pos).depth; if (x >= b.left - 52 || !k) return { pos, box: b, node: doc.nodeAt(pos) }; while (k > 0 && !good(k)) k--; if (!k) return { pos, box: b, node: doc.nodeAt(pos) }; pos = doc.resolve(pos).before(k); }
  }
  const more = h('button', { type: 'button', class: 'ico', 'data-tip': '넣기', 'aria-label': '아래에 넣기', onclick: () => { const c = chunk(view.state.doc, held.pos), n = view.state.doc.nodeAt(held.pos), tr = view.state.tr; let to = held.pos; if (empty(n)) near(tr, held.pos + 1); else { to = c.to; tr.insert(to, para()); near(tr, to + 1); } tr.insertText('/'); view.dispatch(tr); view.focus(); open('/', view.state.selection.from - 1); } }, dualLensIcon('plus')), hold = h('button', { type: 'button', class: 'ico', 'data-tip': '끌어서 옮기기', 'aria-label': '블록' }, dualLensIcon('grip')); grip.append(more, hold);
  const place = t => { held = t; grip.hidden = !t; if (!t) return; const r = wrapEl.getBoundingClientRect(), first = view.nodeDOM(t.pos), s = getComputedStyle(first), lh = t.node.isLeaf || !t.node.isTextblock && t.node.type !== N.toggle ? 30 : parseFloat(getComputedStyle(first).lineHeight) || 24; grip.style.left = `${t.box.left - r.left - 47}px`; grip.style.top = `${t.box.top - r.top + (parseFloat(s.paddingTop) || 0) + lh / 2 - 13}px`; };
  let drag = null; const over = e => { if (e.pointerType === 'touch' || drag || e.buttons) return; if (grip.contains(e.target)) return; const t = under(e.clientX, e.clientY); if (t?.pos !== held?.pos || t?.box.top !== held?.box.top || t?.box.left !== held?.box.left) place(t); };
  const target = e => { const t = under(e.clientX, e.clientY); if (!t || (t.pos >= drag.c.from && t.pos < drag.c.to)) return null; const doc = view.state.doc, r = doc.resolve(t.pos), up = r.parent, i = r.index(), first = e.clientY < t.box.top + t.box.height / 2 && !(up.type === N.toggle && !i), at = first ? t.pos : t.pos + t.node.nodeSize; if (at >= drag.c.from && at <= drag.c.to && up === drag.c.up && drag.c.from === at && !DEEP.has(drag.node.type.name)) return null;
    const j = first ? i : i + 1, base = view.nodeDOM(t.pos).getBoundingClientRect().left - (t.node.attrs.depth || 0) * 26, can = DEEP.has(drag.node.type.name) ? most(up, j) : 0, depth = Math.max(0, Math.min(can, Math.round((e.clientX - base - 8) / 26))); return { at, depth, y: first ? t.box.top - 1 : t.box.bottom + 1, x: base + depth * 26, w: t.box.right - base - depth * 26 }; };
  hold.addEventListener('pointerdown', e => { if (!held || e.button) return; e.preventDefault(); hold.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, c: chunk(view.state.doc, held.pos), node: held.node, pos: held.pos, to: null }; });
  hold.addEventListener('pointermove', e => {
    if (!drag) return; if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return; if (!drag.on) { drag.on = true; wrapEl.dataset.drag = ''; hideBar(); for (let p = drag.c.from; p < drag.c.to; p += view.state.doc.nodeAt(p).nodeSize) view.nodeDOM(p)?.classList?.add('lift'); }
    const page = wrapEl.closest('.page'), pr = page?.getBoundingClientRect(); if (pr) { if (e.clientY < pr.top + 40) page.scrollTop -= 12; else if (e.clientY > pr.bottom - 40) page.scrollTop += 12; } const to = drag.to = target(e); here.hidden = !to; if (to) { const r = wrapEl.getBoundingClientRect(); Object.assign(here.style, { left: `${to.x - r.left}px`, top: `${to.y - r.top}px`, width: `${to.w}px` }); }
  });
  for (const n of ['pointerup', 'pointercancel']) hold.addEventListener(n, () => { const d = drag; drag = null; here.hidden = true; delete wrapEl.dataset.drag; wrapEl.querySelectorAll('.lift').forEach(x => x.classList.remove('lift')); if (!d || n !== 'pointerup') return; if (!d.on) { setTimeout(() => blockMenu(d.pos)); return; } if (d.to) shiftTo(d.c, d.to); place(null); });
  function shiftTo(c, { at, depth }) {
    const s = view.state, tr = s.tr, first = s.doc.nodeAt(c.from).attrs.depth || 0, kids = []; s.doc.slice(c.from, c.to).content.forEach(n => kids.push(DEEP.has(n.type.name) ? n.type.create({ ...n.attrs, depth: Math.max(0, (n.attrs.depth || 0) - first + depth) }, n.content, n.marks) : n));
    if (at >= c.from && at <= c.to) { tr.replaceWith(c.from, c.to, kids); view.dispatch(tr); return; } tr.insert(at, kids); const from = tr.mapping.map(c.from), to = from + c.to - c.from; cut(tr, { ...c, from, to }); view.dispatch(tr); view.focus();
  }
  const select = pos => { const n = view.state.doc.nodeAt(pos); view.dispatch(n.isTextblock ? view.state.tr.setSelection(T.create(view.state.doc, pos + 1, pos + 1)) : view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos))); };
  function blockMenu(pos, anchor = hold) {
    const n = view.state.doc.nodeAt(pos), c = chunk(view.state.doc, pos), kids = view.state.doc.slice(c.from, c.to).content, can = n.isTextblock && n.type !== N.raw, un = [N.quote, N.callout, N.columns, N.toggle].includes(n.type);
    menu(anchor, [can && { icon: 'swap', name: '바꾸기', run: () => { select(pos); menu(anchor, kinds, { label: '바꿀 모양' }); } }, un && { icon: 'unlink', name: '풀기', run: () => { const out = []; n.forEach(x => { if (x.type === N.column) x.forEach(y => out.push(y)); else out.push(x.type === N.summary ? para(0, x.content) : x); }); run((s, go) => go(s.tr.replaceWith(pos, pos + n.nodeSize, out))); } }, { icon: 'copy', name: '복제', note: TOUCH ? '' : 'Ctrl+D', run: () => run((s, go) => go(s.tr.insert(c.to, kids))) }, { icon: 'up', name: '위로', note: TOUCH ? '' : 'Alt+Shift+↑', run: () => { select(pos); run(hop(-1)); } }, { icon: 'down2', name: '아래로', note: TOUCH ? '' : 'Alt+Shift+↓', run: () => { select(pos); run(hop(1)); } }, { icon: 'trash', name: '삭제', run: () => run((s, go) => { const tr = s.tr; cut(tr, c); go(tr); }) }], { label: '블록' });
  }
  const now = () => { const { selection: sel } = view.state; if (sel instanceof NodeSelection && HOLDS.has(sel.$from.parent.type.name)) return sel.from; const f = sel.$from; for (let d = f.depth; d > 0; d--) if (HOLDS.has(f.node(d - 1).type.name) && f.node(d).type !== N.summary) return f.before(d); return null; };

  /* 휴대폰에서 자판 위에 놓는 막대 */
  const tools = deps.bar && (() => { const el = deps.bar, go = f => () => run(f), list = [key('plus', '넣기', () => menu(el, things.map(x => ({ ...x, run: () => { const p = now(), n = p != null && view.state.doc.nodeAt(p); if (n && !empty(n)) { const tr = view.state.tr, { to } = chunk(tr.doc, p); tr.insert(to, para()); near(tr, to + 1); view.dispatch(tr); } x.run(); } })), { label: '넣기' }), 'ico'), key('swap', '바꾸기', () => { const p = now(); if (p != null) menu(el, kinds, { label: '바꿀 모양' }); }, 'ico'), key('indent', '들이기', go(indent(1)), 'ico'), key('outdent', '내기', go(indent(-1)), 'ico'), key('up', '위로', go(hop(-1)), 'ico'), key('down2', '아래로', go(hop(1)), 'ico'), key('bold', '굵게', go(P.toggleMark(M.strong)), 'ico'), key('link', '링크', linkNow, 'ico'), key('undo', '취소', go(P.undo), 'ico'), key('trash', '삭제', () => { const p = now(); if (p != null) run((s, d) => { const tr = s.tr; cut(tr, chunk(s.doc, p)); d(tr); }); }, 'ico')]; el.replaceChildren(...list); for (const b of list) b.addEventListener('pointerdown', press); return { fresh: () => { el.hidden = !view?.hasFocus(); } }; })();

  const rows = { 'Mod-b': 'strong', 'Mod-i': 'em', 'Mod-u': 'underline', 'Mod-Shift-s': 'strike', 'Mod-Shift-x': 'strike', 'Mod-e': 'code', 'Mod-Shift-h': 'highlight' }, slashKeys = {
    ...Object.fromEntries(Object.entries(rows).map(([k, m]) => [k, P.toggleMark(M[m])])), 'Mod-k': () => { linkNow(); return true; }, 'Mod-z': P.undo, 'Mod-y': P.redo, 'Mod-Shift-z': P.redo,
    Enter: (s, go, v) => { const r = enter(s, go); if (r === 'next') enter(v.state, go); return !!r; }, 'Shift-Enter': (s, go) => { if (s.selection.$from.parent.type.spec.code) return P.exitCode(s, go); go?.(s.tr.replaceSelectionWith(N.hard_break.create()).scrollIntoView()); return true; },
    'Mod-Enter': (s, go) => { const f = s.selection.$from, n = f.parent; if (n.type === N.item && n.attrs.kind === 'todo') { go?.(s.tr.setNodeMarkup(f.before(), null, { ...n.attrs, checked: !n.attrs.checked })); return true; } for (let d = f.depth; d > 0; d--) if (f.node(d).type === N.toggle) { go?.(s.tr.setNodeMarkup(f.before(d), null, { open: !f.node(d).attrs.open }).setMeta('addToHistory', false)); return true; } return P.exitCode(s, go); },
    Backspace: back, Tab: (s, go) => { if (!P.isInTable(s)) return indent(1)(s, go); if (P.goToNextCell(1)(s, go)) return true; const r = P.selectedRect(s); P.addRowAfter(s, go); const { state } = view; const p = r.tableStart + P.selectedRect(state).map.map[(r.top + 1) * r.map.width]; view.dispatch(near(state.tr, p + 1)); return true; }, 'Shift-Tab': (s, go) => P.isInTable(s) ? (P.goToNextCell(-1)(s, go), true) : indent(-1)(s, go), 'Alt-Shift-ArrowUp': hop(-1), 'Alt-Shift-ArrowDown': hop(1),
    'Mod-d': (s, go) => { const p = now(); if (p == null) return true; const c = chunk(s.doc, p); go?.(s.tr.insert(c.to, s.doc.slice(c.from, c.to).content)); return true; }, Escape: () => { if (word.matches(':popover-open')) { showBar(word, false); return true; } return false; }, ...Object.fromEntries([['0', 'paragraph', {}], ['1', 'heading', { level: 1 }], ['2', 'heading', { level: 2 }], ['3', 'heading', { level: 3 }], ['4', 'item', { kind: 'todo' }], ['5', 'item', { kind: 'bullet' }], ['6', 'item', { kind: 'number' }]].map(([k, t, a]) => [`Mod-Alt-${k}`, turn(t, a)])),
  };
  const make = doc => P.EditorState.create({ doc, plugins: [popper, barring, typed, P.keymap(slashKeys), P.keymap(P.baseKeymap), P.history(), P.tableEditing(), P.gapCursor(), tidy, counts, hints] });
  view = new P.EditorView({ mount: h('div', { class: 'prose', 'aria-label': '본문', role: 'textbox', 'aria-multiline': 'true', spellcheck: 'false' }) }, {
    state: make(read(text)), nodeViews: looks, transformPastedHTML: flat,
    scrollMargin: { top: 40, bottom: 40, left: 5, right: 5 }, scrollThreshold: { top: 20, bottom: 30, left: 0, right: 0 },
    dispatchTransaction(tr) { view.updateState(view.state.apply(tr)); if (tr.docChanged) { if (held) place(null); if (!busy) deps.onchange(); } },
    clipboardTextParser: (t, f, plain) => { if (f.parent.type.spec.code) return new P.Slice(P.Fragment.from(schema.text(t.replace(/\r\n?/g, '\n'))), 0, 0); if (plain) return ends(P.Fragment.from(t.split(/\r?\n/).map(l => para(0, l ? schema.text(l) : null)))); return ends(read(t).content); },
    clipboardTextSerializer: s => { const kids = (s.content.toJSON() || []).map(k => rename(k, 'pre', 'code')); return kids.length === 1 && s.openStart && s.content.firstChild.isTextblock ? inlineText(kids[0].content || []) : s.content.firstChild?.isInline ? inlineText(kids) : stringify({ content: kids[0]?.type === 'column' ? kids.flatMap(c => c.content) : kids.map(k => /^table_/.test(k.type) || k.type === 'summary' ? { type: 'paragraph', content: k.content?.flatMap?.(c => c.content || c) } : k) }).trimEnd(); },
    handlePaste: (v, e) => { const list = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/')); if (list.length && !/<table|<p|<li/i.test(e.clipboardData.getData('text/html'))) { images(list); return true; } const t = e.clipboardData?.getData('text/plain')?.trim(), s = v.state.selection; if (t && !s.empty && /^https?:\/\/\S+$/.test(t) && s.$from.sameParent(s.$to) && !s.$from.parent.type.spec.code) { v.dispatch(v.state.tr.addMark(s.from, s.to, M.link.create({ href: t }))); return true; } return false; },
    handleDrop: (v, e) => { const list = [...(e.dataTransfer?.files || [])]; if (!list.some(f => f.type.startsWith('image/'))) return false; const t = under(e.clientX, e.clientY); images(list, t ? t.pos + t.node.nodeSize : null); return true; },
    handleClick: (v, _, e) => { const a = e.target.closest?.('a[href]'); if (!a || a.dataset.doc || e.shiftKey || !/^(https?|mailto|tel):/i.test(a.getAttribute('href'))) return false; window.open(a.getAttribute('href'), '_blank', 'noreferrer'); return true; },
  });
  wrapEl.append(view.dom, grip, here, files); if (!TOUCH) { wrapEl.addEventListener('pointermove', over); wrapEl.addEventListener('pointerleave', () => { if (!drag && !document.querySelector('.menu:popover-open')) place(null); }); }
  // 글 아래의 빈 곳을 누르면 이어서 적는다
  const end = () => { const last = view.state.doc.lastChild; if (!empty(last)) view.dispatch(view.state.tr.insert(view.state.doc.content.size, para())); view.dispatch(near(view.state.tr, view.state.doc.content.size, -1).scrollIntoView()); view.focus(); };
  const live = doc => { const tr = []; doc.descendants((n, pos) => { if (n.type === N.mention || n.type === N.base) { const p = deps.page(n.attrs.id); if (p && (p.title || '제목 없음') !== n.attrs.title) tr.push([pos, { ...n.attrs, title: p.title || '제목 없음' }]); } }); return tr; };
  return {
    el: wrapEl, view, end, images, focus: () => view.focus(),
    text: () => textOf(view.state.doc),
    set(next) { if (next === textOf(view.state.doc)) return; const s = view.state, doc = read(next), at = s.selection.from; busy = true; const tr = s.tr.replaceWith(0, s.doc.content.size, doc.content); near(tr, Math.min(at, tr.doc.content.size)); view.dispatch(tr.setMeta('addToHistory', false)); busy = false; },
    fresh() { for (const p of mentions) p(); const all = live(view.state.doc); if (all.length && !view.composing) { busy = true; const tr = view.state.tr.setMeta('addToHistory', false); for (const [pos, a] of all) tr.setNodeMarkup(pos, null, a); view.dispatch(tr); busy = false; } }, // 다른 문서의 제목이 바뀌면 링크의 글도 바꾼다
    refit: () => { place(null); if (!TOUCH) bars(); if (pop) fill(); },
    destroy() { removeEventListener('pointerup', up); close(); hideBar(); word.remove(); grid.remove(); view.destroy(); },
  };
}
