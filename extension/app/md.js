// 문서(.md)를 편집기가 쓰는 나무 모양으로 읽고, 다시 글로 쓴다. 편집기(editor.js)와 도우미(helper/docs.js), 시험이 함께 쓴다.
// 블록은 노션의 블록과 하나씩 짝이 맞는다(NOTION). 새 블록을 넣을 때는 노션에도 있는 것만 넣는다. 그래야 나중에 노션으로 올릴 수 있다.
// 모르는 모양(다른 프로그램에서 쓴 HTML이나 수식)은 raw로 두고 글자 그대로 다시 쓴다.
//
// 목록은 겹친 상자가 아니라 블록마다 깊이(depth)를 적어 나타낸다. 깊이는 paragraph, item, code, image에만 있고, 글에서는 한 단에 네 칸이다.
// 블록 사이의 빈 줄은 하나가 보통이고, 하나 더 있을 때마다 빈 문단 하나이다.

export const NOTION = {
  paragraph: 'paragraph', heading: 'heading_1~4', item: { bullet: 'bulleted_list_item', number: 'numbered_list_item', todo: 'to_do' }, quote: 'quote', callout: 'callout', toggle: 'toggle',
  columns: 'column_list', column: 'column', code: 'code', table: 'table', table_row: 'table_row', divider: 'divider', image: 'image', base: 'child_database', raw: 'code',
  marks: { strong: 'bold', em: 'italic', strike: 'strikethrough', underline: 'underline', highlight: 'color', code: 'code', link: 'link' }, mention: 'mention',
};
export const ICON = '💡';
const DEEP = new Set(['paragraph', 'item', 'code', 'image']), ORDER = ['link', 'strong', 'em', 'strike', 'underline', 'highlight', 'code'];
const TAGS = { u: 'underline', ins: 'underline', mark: 'highlight', strong: 'strong', b: 'strong', em: 'em', i: 'em', s: 'strike', del: 'strike' };
const PUNCT = /[!-/:-@[-`{-~]/, WORD = /[\p{L}\p{N}]/u;
export const empty = () => ({ type: 'paragraph', attrs: { depth: 0 } });
const isEmpty = n => n.type === 'paragraph' && !n.content?.length;

/* ---------- 글 한 줄 안의 모양 ---------- */

const sortMarks = marks => [...marks].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
const sameMarks = (a = [], b = []) => JSON.stringify(a) === JSON.stringify(b);
const textOf = (text, marks) => ({ type: 'text', text, ...(marks.length && { marks: sortMarks(marks) }) });
function join(list) { // 모양이 같은 이웃한 글을 하나로 합친다
  const out = []; for (const n of list) { const p = out.at(-1); if (n.type === 'text' && p?.type === 'text' && sameMarks(p.marks, n.marks)) out[out.length - 1] = { ...p, text: p.text + n.text }; else out.push(n); } return out;
}
const plain = nodes => nodes.map(n => n.text ?? n.attrs?.title ?? ' ').join('');
const add = (marks, type, attrs) => marks.some(m => m.type === type) ? marks : [...marks, attrs ? { type, attrs } : { type }];
const run = (s, i) => { let n = 1; while (s[i + n] === s[i]) n++; return n; };
function codeEnd(s, i) { const n = run(s, i); for (let j = i + n; j < s.length; j++) if (s[j] === '`') { const m = run(s, j); if (m === n) return j; j += m - 1; } return -1; }
const LINK = /^\((?:<([^<>\n]*)>|((?:\\.|[^\s()\\]|\([^\s()]*\))*))(?:\s+"((?:\\.|[^"\\])*)")?\)/;
function linkAt(s, i) { // s[i]가 [일 때 [글](주소)를 읽는다
  let deep = 0, j = i; for (; j < s.length; j++) { if (s[j] === '\\') { j++; continue; } if (s[j] === '`') { const e = codeEnd(s, j); j = e < 0 ? j + run(s, j) - 1 : e + run(s, j) - 1; continue; } if (s[j] === '[') deep++; else if (s[j] === ']' && !--deep) break; }
  const m = j < s.length && LINK.exec(s.slice(j + 1)); return m ? { text: s.slice(i + 1, j), href: m[1] ?? m[2].replace(/\\(.)/g, '$1'), title: m[3]?.replace(/\\(.)/g, '$1') || null, end: j + 1 + m[0].length } : null;
}
function closer(s, from, mark) { // 굵게나 기울임을 닫는 자리
  for (let j = from; j < s.length; j++) {
    const c = s[j]; if (c === '\\') { j++; continue; }
    if (c === '`') { const e = codeEnd(s, j); j = e < 0 ? j + run(s, j) - 1 : e + run(s, j) - 1; continue; }
    if (c === '[') { const l = linkAt(s, j); if (l) { j = l.end - 1; continue; } }
    if (c !== mark[0]) continue; const n = run(s, j), ok = j > from && !/\s/.test(s[j - 1]);
    if (mark === '_') { if (n === 1 && ok && !WORD.test(s[j + 1] || '')) return j; }
    else if (mark === '~~') { if (n === 2 && ok) return j; }
    else if (mark === '**') { if (n >= 2 && ok) return j + n - 2; }
    else if (n === 1 ? ok : n === 3 && ok) return j + n - 1;
    j += n - 1;
  }
  return -1;
}
function tagEnd(s, from, tag) { // <u> 같은 태그를 닫는 자리
  let deep = 1; for (let j = from; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; } if (s[j] === '`') { const e = codeEnd(s, j); j = e < 0 ? j + run(s, j) - 1 : e + run(s, j) - 1; continue; } if (s[j] === '[') { const l = linkAt(s, j); if (l) { j = l.end - 1; continue; } } if (s[j] !== '<') continue;
    const m = new RegExp(`^<(/?)${tag}>`, 'i').exec(s.slice(j, j + 12)); if (m && !(deep += m[1] ? -1 : 1)) return j;
  } return -1;
}
export function inline(s, marks = []) {
  const out = []; let buf = ''; const flush = () => { if (buf) out.push(textOf(buf, marks)); buf = ''; };
  for (let i = 0; i < s.length;) {
    const c = s[i], rest = () => s.slice(i); let m;
    if (c === '\\' && PUNCT.test(s[i + 1] || '')) { buf += s[i + 1]; i += 2; continue; }
    if (c === '\n') { flush(); out.push({ type: 'hard_break' }); i++; continue; }
    if (c === '`') {
      const n = run(s, i), e = codeEnd(s, i); if (e < 0) { buf += s.slice(i, i + n); i += n; continue; }
      let t = s.slice(i + n, e).replace(/\n/g, ' '); if (/^ .* $/.test(t) && t.trim()) t = t.slice(1, -1); flush(); out.push(textOf(t, add(marks, 'code'))); i = e + n; continue;
    }
    if (c === '<') {
      if ((m = /^<br\s*\/?>/i.exec(rest()))) { flush(); out.push({ type: 'hard_break' }); i += m[0].length; continue; }
      if ((m = /^<(https?:\/\/[^\s<>]+)>/.exec(rest())) && !marks.some(x => x.type === 'link')) { flush(); out.push(textOf(m[1], add(marks, 'link', { href: m[1], title: null }))); i += m[0].length; continue; }
      if ((m = /^<([a-z]+)>/i.exec(rest())) && Object.hasOwn(TAGS, m[1].toLowerCase())) {
        const tag = m[1].toLowerCase(), from = i + m[0].length, e = tagEnd(s, from, tag);
        if (e > from) { flush(); out.push(...inline(s.slice(from, e), add(marks, TAGS[tag]))); i = e + tag.length + 3; continue; }
      }
    }
    if (c === '[') {
      const l = linkAt(s, i);
      if (l && /^doc:./.test(l.href)) { flush(); out.push({ type: 'mention', attrs: { id: l.href.slice(4), title: plain(inline(l.text)) } }); i = l.end; continue; }
      if (l && l.text && l.href && !marks.some(x => x.type === 'link')) { flush(); out.push(...inline(l.text, add(marks, 'link', { href: l.href, title: l.title }))); i = l.end; continue; }
    }
    if (c === 'h' && !WORD.test(s[i - 1] || '') && !marks.some(x => x.type === 'link') && (m = /^https?:\/\/[^\s<>[\]"'`*]*[^\s<>[\]"'`*.,:;!?)}~\\|_]/.exec(rest()))) { flush(); out.push(textOf(m[0], add(marks, 'link', { href: m[0], title: null }))); i += m[0].length; continue; }
    if (c === '*' || c === '~' || c === '_') {
      const n = run(s, i), mark = c === '~' ? n === 2 && '~~' : c === '_' ? n === 1 && !WORD.test(s[i - 1] || '') && '_' : n >= 2 ? '**' : '*', from = i + (mark || '').length;
      if (mark && n < 4 && s[from] && !/\s/.test(s[from])) { const e = closer(s, from, mark); if (e > from) { flush(); out.push(...inline(s.slice(from, e), add(marks, { '**': 'strong', '*': 'em', _: 'em', '~~': 'strike' }[mark]))); i = e + mark.length; continue; } }
      buf += s.slice(i, i + n); i += n; continue;
    }
    buf += c; i++;
  }
  flush(); return join(out);
}

// 굵은 글의 앞뒤에 붙은 빈칸은 모양을 벗기고, 줄 처음과 끝의 빈칸은 뺀다. 글로 쓸 수 없는 것이라서 미리 맞춰 둔다.
export function tidyInline(nodes = []) {
  let out = []; for (const n of nodes) {
    if (n.type !== 'text' || !n.marks?.length || n.marks.some(m => m.type === 'code')) { out.push(n.type === 'text' && n.marks?.length ? textOf(n.text, n.marks) : n); continue; }
    const [, a, b, c] = /^(\s*)([^]*?)(\s*)$/.exec(n.text); if (a) out.push(textOf(a, [])); if (b) out.push(textOf(b, n.marks)); if (c) out.push(textOf(c, []));
  }
  out = join(out); const edge = (i, d) => { const n = out[i], near = out[i + d]; if (n?.type === 'text' && !n.marks && (!near || near.type === 'hard_break')) out[i] = { ...n, text: d < 0 ? n.text.trimStart() : n.text.trimEnd() }; };
  for (let i = 0; i < out.length; i++) { edge(i, -1); edge(i, 1); } return join(out.filter(n => n.type !== 'text' || n.text));
}
const WRAP = { strong: '**', em: '*', strike: '~~' }, HTML = { strong: 'strong', em: 'em', strike: 's', underline: 'u', highlight: 'mark' };
const hrefOf = (href, title) => `(${/[\s()<>\\]/.test(href) ? `<${href.replace(/[<>\n]/g, encodeURIComponent)}>` : href}${title ? ` "${title.replace(/["\\]/g, '\\$&')}"` : ''})`;
const bracket = text => text.replace(/[\\`*_~[\]<]/g, '\\$&');
function emit(nodes, level) {
  let out = '', on = []; const key = m => JSON.stringify(m);
  const open = m => m.type === 'link' ? '[' : m.type === 'code' ? '' : level < 2 && WRAP[m.type] || `<${HTML[m.type]}>`, close = m => m.type === 'link' ? `]${hrefOf(m.attrs.href, m.attrs.title)}` : m.type === 'code' ? '' : level < 2 && WRAP[m.type] || `</${HTML[m.type]}>`;
  const to = next => { let k = 0; while (k < on.length && k < next.length && key(on[k]) === key(next[k])) k++; while (on.length > k) out += close(on.pop()); for (const m of next.slice(k)) { out += open(m); on.push(m); } };
  nodes.forEach((n, i) => {
    const near = nodes[i + 1]?.marks || []; let marks = n.marks || [];
    if (n.type === 'hard_break') { to(on.filter(m => near.some(x => key(x) === key(m)))); out += i && nodes[i + 1] && nodes[i + 1].type !== 'hard_break' ? '\n' : '<br>'; return; }
    if (n.type === 'mention') { to([]); out += `[${bracket(n.attrs.title || '문서')}](doc:${n.attrs.id})`; return; }
    const link = marks.find(m => m.type === 'link'), bare = link && !link.attrs.title && link.attrs.href === n.text && /^https?:\/\//.test(n.text) && !nodes[i - 1]?.marks?.some(m => key(m) === key(link)) && !near.some(m => key(m) === key(link)) && level < 1; if (bare) marks = marks.filter(m => m !== link);
    to(marks.filter(m => m.type !== 'code'));
    if (marks.some(m => m.type === 'code')) { let f = '`'; while (n.text.includes(f)) f += '`'; const pad = /^`|`$|^ .* $/.test(n.text) ? ' ' : ''; out += f + pad + n.text + pad + f; }
    else out += level < 1 ? n.text : n.text.replace(/[\\`*_~[\]<>]/g, '\\$&').replace(/(https?)(?=:\/\/)/g, '$1\\');
  });
  to([]); return out;
}
// 되도록 읽기 쉬운 글로 쓰고, 다시 읽어서 같지 않을 때만 \를 붙인다. 그래도 다르면 굵게 같은 모양을 태그로 쓴다.
export function inlineText(nodes) { const want = tidyInline(nodes), goal = JSON.stringify(want); let out = ''; for (let level = 0; level < 3; level++) { out = emit(want, level); if (JSON.stringify(inline(out)) === goal) break; } return out; }

/* ---------- 블록 ---------- */

const width = ws => [...ws].reduce((n, c) => n + (c === '\t' ? 4 : 1), 0), lead = l => /^[ \t]*/.exec(l)[0];
const FENCE = /^(`{3,}|~{3,})\s*([^`]*)$/, HEAD = /^(#{1,6})(?:[ \t]+(.*))?$/, RULE = /^([-*_])(?:[ \t]*\1){2,}$/, ITEM = /^([-*+]|\d{1,9}[.)])(?:[ \t]+(.*))?$/, TODO = /^\[([ xX])\](?:[ \t]+(.*))?$/;
const PIC = /^!\[((?:\\.|[^\]\\])*)\]\((?:<([^<>]*)>|([^)\s]+))\)$/, BAR = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?$/, BOX = /^<(details|aside|columns|column)(?:\s[^>]*)?>/i, RAW = /^(?:<(?!\/?(?:br|u|ins|mark|strong|b|em|i|s|del)\s*\/?>|https?:)[a-z!/?]|\$\$)/i;
const starts = s => FENCE.test(s) || HEAD.test(s) || RULE.test(s) || ITEM.test(s) || PIC.test(s) || RAW.test(s) || /^[>|]/.test(s);

// 번호 매기기. 같은 깊이에서 번호 목록이 이어지는 동안만 센다. 편집기에서 번호를 보일 때도 쓴다.
export function counter() {
  let at = []; return n => { const d = n.attrs?.depth || 0, on = n.type === 'item' && n.attrs.kind === 'number'; at.length = Math.min(at.length, d + (on ? 1 : 0)); if (!on) return null; const first = !at[d]; at[d] = first ? n.attrs.start || 1 : at[d] + 1; return { n: at[d], first }; };
}
// 깊이는 바로 위의 목록보다 한 단까지만 깊어질 수 있다. 목록 아래가 아니면 깊이가 없다.
export function settle(nodes) {
  let most = 0; return nodes.map(n => {
    if (isEmpty(n)) return n.attrs?.depth ? empty() : n; const d = DEEP.has(n.type) ? Math.min(n.attrs?.depth || 0, most) : 0; most = n.type === 'item' ? d + 1 : d;
    return DEEP.has(n.type) && d !== (n.attrs?.depth || 0) ? { ...n, attrs: { ...n.attrs, depth: d } } : n;
  });
}

function cells(line) { // 표의 한 줄. \|는 글자 |이다
  let s = line.trim(); if (s[0] === '|') s = s.slice(1); const out = ['']; for (let i = 0; i < s.length; i++) { if (s[i] === '\\' && s[i + 1]) { out[out.length - 1] += s[i + 1] === '|' ? '|' : s[i] + s[i + 1]; i++; } else if (s[i] === '|') out.push(''); else out[out.length - 1] += s[i]; }
  if (out.length > 1 && !out.at(-1).trim()) out.pop(); return out.map(c => c.trim());
}
function boxEnd(lines, i, tag) { // 여는 태그에 맞는 닫는 줄. 코드 안에 적힌 것은 세지 않는다
  const open = new RegExp(`^\\s*<${tag}(?:\\s[^>]*)?>`, 'i'), shut = new RegExp(`</${tag}>\\s*$`, 'i'); let deep = 0, fence = '';
  for (let j = i; j < lines.length; j++) { const s = lines[j].trim(), f = FENCE.exec(s); if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2]) fence = ''; continue; } if (f) { fence = f[1]; continue; } if (open.test(s)) deep++; if (shut.test(s) && !--deep) return j; } return -1;
}
const some = list => list.length ? list : [empty()];

function blocks(lines) {
  const out = [], stack = [], count = counter(); let blank = 0;
  const push = n => { const c = count(n); if (c && !c.first) n.attrs.start = null; out.push(n); };
  const body = (first, i) => { const got = [first]; while (++i < lines.length) { const s = lines[i].trim(); if (!s || starts(s)) break; got.push(s); } return { nodes: inline(got.join('\n')), next: i }; };
  for (let i = 0; i < lines.length;) {
    const l = lines[i], s = l.trim(); if (!s) { blank++; i++; continue; }
    for (let k = out.length ? blank - 1 : blank; k > 0; k--) push(empty()); blank = 0;
    const indent = width(lead(l)); while (stack.length && indent < stack.at(-1) + 2) stack.pop(); const depth = stack.length; let m;
    if ((m = FENCE.exec(s))) {
      const got = []; let j = i + 1; for (; j < lines.length; j++) { const f = FENCE.exec(lines[j].trim()); if (f && f[1][0] === m[1][0] && f[1].length >= m[1].length && !f[2]) break; let cut = 0, w = 0; while (w < indent && /[ \t]/.test(lines[j][cut] || '')) w += lines[j][cut++] === '\t' ? 4 : 1; got.push(lines[j].slice(cut)); }
      const text = got.join('\n'); push({ type: 'code', attrs: { lang: m[2].trim(), depth }, ...(text && { content: [{ type: 'text', text }] }) }); i = j + 1; continue;
    }
    if ((m = HEAD.exec(s))) { stack.length = 0; const c = tidyInline(inline(m[2] || '')); push({ type: 'heading', attrs: { level: m[1].length }, ...(c.length && { content: c }) }); i++; continue; }
    if (RULE.test(s)) { stack.length = 0; push({ type: 'divider' }); i++; continue; }
    if (s[0] === '>') { stack.length = 0; const got = []; while (i < lines.length && /^\s*>/.test(lines[i])) got.push(lines[i++].replace(/^\s*> ?/, '')); push({ type: 'quote', content: some(blocks(got)) }); continue; }
    if ((m = BOX.exec(s))) {
      const tag = m[1].toLowerCase(), e = boxEnd(lines, i, tag);
      if (e >= 0) { const inner = [s.slice(m[0].length), ...lines.slice(i + 1, e), e > i ? lines[e].trim() : '']; if (e === i) inner[0] = inner[0].replace(/<\/\w+>\s*$/, ''); else inner[inner.length - 1] = inner.at(-1).replace(/<\/\w+>$/, ''); if (!inner[0].trim()) inner.shift(); if (inner.length && !inner.at(-1).trim()) inner.pop(); const n = box(tag, inner); if (n) { stack.length = 0; push(n); i = e + 1; continue; } }
    }
    if ((m = PIC.exec(s))) { const href = m[2] ?? m[3], alt = plain(inline(m[1])); if (/^doc:./.test(href)) { stack.length = 0; push({ type: 'base', attrs: { id: href.slice(4), title: alt } }); } else push({ type: 'image', attrs: { src: href, alt, depth } }); i++; continue; }
    if (s[0] === '|' && BAR.test(lines[i + 1]?.trim() || '') && lines[i + 1].includes('|')) {
      stack.length = 0; const head = cells(s), side = cells(lines[i + 1]).map(c => /^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : null), rows = [head]; i += 2; while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(cells(lines[i++]));
      const n = Math.max(...rows.map(r => r.length)); push({ type: 'table', content: rows.map((r, y) => ({ type: 'table_row', content: Array.from({ length: n }, (_, x) => { const c = tidyInline(inline(r[x] || '')); return { type: y ? 'table_cell' : 'table_header', attrs: { colspan: 1, rowspan: 1, colwidth: null, align: side[x] || null }, ...(c.length && { content: c }) }; }) })) }); continue;
    }
    if (RAW.test(s)) { stack.length = 0; const got = [l]; i++; if (s.startsWith('$$') && !/^\$\$.+\$\$$/.test(s)) { while (i < lines.length) { got.push(lines[i]); if (lines[i++].trim().endsWith('$$')) break; } } else while (i < lines.length && lines[i].trim()) got.push(lines[i++]); push({ type: 'raw', content: [{ type: 'text', text: got.join('\n') }] }); continue; }
    if ((m = ITEM.exec(s))) {
      const n = parseInt(m[1], 10), t = !n && n !== 0 && TODO.exec(m[2] || ''), kind = t ? 'todo' : Number.isNaN(n) ? 'bullet' : 'number', b = body(t ? t[2] || '' : m[2] || '', i), c = tidyInline(b.nodes);
      push({ type: 'item', attrs: { kind, checked: !!t && t[1] !== ' ', start: kind === 'number' && n !== 1 ? n : null, depth }, ...(c.length && { content: c }) }); stack.push(indent); i = b.next; continue;
    }
    const b = body(s, i), c = tidyInline(b.nodes); push({ type: 'paragraph', attrs: { depth }, ...(c.length && { content: c }) }); i = b.next;
  }
  return settle(out);
}
function box(tag, inner) {
  if (tag === 'details') {
    const at = inner.findIndex(l => l.trim()), m = at >= 0 && /^\s*<summary>([^]*?)<\/summary>(.*)$/i.exec(inner[at]); const rest = m ? [m[2], ...inner.slice(at + 1)] : inner; while (rest.length && !rest[0].trim() && (m || rest.length === 1)) { rest.shift(); if (rest.length && !rest[0].trim()) { rest.shift(); } break; }
    const c = m ? tidyInline(inline(m[1])) : []; return { type: 'toggle', attrs: { open: false }, content: [{ type: 'summary', ...(c.length && { content: c }) }, ...some(blocks(rest))] };
  }
  if (tag === 'aside') {
    const at = inner.findIndex(l => l.trim()); if (at < 0) return { type: 'callout', attrs: { icon: ICON }, content: [empty()] };
    const m = /^\s*(\p{Extended_Pictographic}[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f\u20e3]*|[\u{1f1e6}-\u{1f1ff}]{2})[ \t]*(.*)$/u.exec(inner[at]), rest = m ? [m[2], ...inner.slice(at + 1)] : inner.slice(at); if (m && !m[2]) { rest.shift(); if (rest.length && !rest[0].trim()) rest.shift(); }
    return { type: 'callout', attrs: { icon: m ? m[1] : ICON }, content: some(blocks(rest)) };
  }
  if (tag === 'columns') { const got = []; for (let i = 0; i < inner.length;) { if (!/^\s*<column>/i.test(inner[i])) { if (inner[i].trim()) return null; i++; continue; } const e = boxEnd(inner, i, 'column'); if (e <= i) return null; const part = inner.slice(i + 1, e); if (part.length && !part[0].trim()) part.shift(); if (part.length && !part.at(-1).trim()) part.pop(); got.push({ type: 'column', content: some(blocks(part)) }); i = e + 1; } return got.length > 1 ? { type: 'columns', content: got } : null; }
  return null;
}
export const parse = text => ({ type: 'doc', content: some(blocks(String(text ?? '').replace(/\r\n?/g, '\n').split('\n'))) });

const oneLine = nodes => inlineText(nodes || []).replace(/\n/g, '<br>');
const guard = line => starts(line) ? line.replace(/^(\d+)(?=[.)])|^/, (m, n) => n ? `${n}\\` : '\\') : line; // 목록이나 제목으로 읽힐 줄 앞에 \를 붙인다
const pad = (text, n) => n ? text.split('\n').map(l => l && ' '.repeat(n) + l).join('\n') : text;
function block(n, num) {
  const at = (n.attrs?.depth || 0) * 4, words = () => inlineText(n.content || []).split('\n').map(l => l.trim());
  switch (n.type) {
    case 'paragraph': return pad(words().map(guard).join('\n'), at);
    case 'heading': return `${'#'.repeat(n.attrs.level)} ${oneLine(n.content)}`.trimEnd();
    case 'item': { const [first = '', ...rest] = words(), mark = n.attrs.kind === 'number' ? `${num.n}.` : n.attrs.kind === 'todo' ? `- [${n.attrs.checked ? 'x' : ' '}]` : '-', head = n.attrs.kind === 'bullet' && (TODO.test(first) || RULE.test(`- ${first}`)) ? `\\${first}` : first; return pad([`${mark} ${head}`.trimEnd(), ...rest.map(l => `  ${guard(l)}`)].join('\n'), at); }
    case 'quote': return write(n.content).split('\n').map(l => l ? `> ${l}` : '>').join('\n');
    case 'callout': { const [a] = n.content, text = write(n.content); return `<aside>\n${n.attrs.icon || ICON}${a.type === 'paragraph' && a.content?.length ? ' ' : '\n\n'}${text}\n\n</aside>`; }
    case 'toggle': return `<details>\n<summary>${oneLine(n.content[0].content)}</summary>\n\n${write(n.content.slice(1))}\n\n</details>`;
    case 'columns': return `<columns>\n${n.content.map(c => `<column>\n\n${write(c.content)}\n\n</column>`).join('\n')}\n</columns>`;
    case 'code': { const text = (n.content || []).map(t => t.text).join(''); let f = '```'; while (text.includes(f)) f += '`'; return pad(`${f}${(n.attrs.lang || '').replace(/[`\n]/g, '')}\n${text}${text ? '\n' : ''}${f}`, at); }
    case 'table': { const row = r => `| ${r.content.map(c => oneLine(c.content).replace(/\\.|\|/g, m => m === '|' ? '\\|' : m)).join(' | ')} |`, [head, ...rest] = n.content; return [row(head), `| ${head.content.map(c => ({ center: ':---:', right: '---:' })[c.attrs?.align] || '---').join(' | ')} |`, ...rest.map(row)].join('\n'); }
    case 'divider': return '---';
    case 'image': return pad(`![${bracket(n.attrs.alt || '')}]${hrefOf(n.attrs.src || '')}`, at);
    case 'base': return `![${bracket(n.attrs.title || '')}](doc:${n.attrs.id})`;
    case 'raw': return (n.content || []).map(t => t.text).join('');
    default: return '';
  }
}
function write(list) {
  const nodes = settle(list || []), count = counter(); let out = '', gap = 0, prev = null;
  for (const n of nodes) {
    const num = count(n); if (n.type === 'paragraph' && !tidyInline(n.content).length) { gap++; continue; }
    const text = block(n, num); out += prev ? !gap && prev.type === 'item' && n.type === 'item' && (prev.attrs.kind === n.attrs.kind || n.attrs.depth || prev.attrs.depth) ? '\n' : '\n'.repeat(gap + 2) : '\n'.repeat(gap); out += text; gap = 0; prev = n;
  }
  return out;
}
export const stringify = doc => { const text = write(doc.content); return text.trim() ? `${text}\n` : ''; };

// 문서 링크(doc:번호)와 그림(file:이름)의 주소만 바꾼다. 코드 안에 적힌 것은 그대로 둔다. swap은 주소를 받아 새 주소를 돌려주고, 바꿀 것이 없으면 null을 돌려준다.
export function relink(text, swap) {
  let fence = ''; return String(text).split('\n').map(l => {
    const f = FENCE.exec(l.trim()); if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2]) fence = ''; return l; } if (f) { fence = f[1]; return l; }
    return l.replace(/(`+)[^]*?\1|\]\((?:<([^<>]*)>|((?:\\.|[^\s()\\]|\([^\s()]*\))+))/g, (all, tick, a, b) => { if (tick) return all; const next = swap(a ?? b); return next == null ? all : `](${/[\s()]/.test(next) ? `<${next}>` : next}`; });
  }).join('\n');
}
