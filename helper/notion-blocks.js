// 문서의 글을 노션 API의 블록으로 바꾼다. 여기서는 바꾸기만 하고, 보내는 것은 notion-up.js이다.
// 블록 하나는 { type, data, kids }이다. 그림은 file에 이름을 적어 두었다가 보낼 때 올린다. 문서 자리에 펼쳐 둔 데이터베이스는 { base: 번호 }로 남긴다.
import { parse } from '../extension/app/md.js';

const LANGS = new Set('abap,abc,agda,arduino,ascii art,assembly,bash,basic,bnf,c,c#,c++,clojure,coffeescript,coq,css,dart,dhall,diff,docker,ebnf,elixir,elm,erlang,f#,flow,fortran,gherkin,glsl,go,graphql,groovy,haskell,hcl,html,idris,java,javascript,json,julia,kotlin,latex,less,lisp,livescript,llvm ir,lua,makefile,markdown,markup,matlab,mathematica,mermaid,nix,notion formula,objective-c,ocaml,pascal,perl,php,plain text,powershell,prolog,protobuf,purescript,python,r,racket,reason,ruby,rust,sass,scala,scheme,scss,shell,smalltalk,solidity,sql,swift,toml,typescript,vb.net,verilog,vhdl,visual basic,webassembly,xml,yaml'.split(','));
const ALIAS = { js: 'javascript', jsx: 'javascript', mjs: 'javascript', node: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', rb: 'ruby', rs: 'rust', sh: 'shell', zsh: 'shell', console: 'shell', ps1: 'powershell', ps: 'powershell', bat: 'shell', cmd: 'shell', yml: 'yaml', md: 'markdown', cs: 'c#', csharp: 'c#', cpp: 'c++', cc: 'c++', h: 'c', hpp: 'c++', fs: 'f#', kt: 'kotlin', golang: 'go', objc: 'objective-c', dockerfile: 'docker', make: 'makefile', tex: 'latex', wasm: 'webassembly', vb: 'visual basic', svg: 'xml', asm: 'assembly', proto: 'protobuf', tf: 'hcl', jsonc: 'json', json5: 'json' };
export const langOf = s => { const l = String(s || '').trim().toLowerCase().split(/\s/)[0], whole = String(s || '').trim().toLowerCase(); return LANGS.has(whole) ? whole : LANGS.has(l) ? l : ALIAS[l] || 'plain text'; };
export const emojiOf = s => /^(\p{Extended_Pictographic}[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f\u20e3]*|[\u{1f1e6}-\u{1f1ff}]{2}|[0-9#*]\ufe0f?\u20e3)$/u.test(s || '') ? { type: 'emoji', emoji: s } : null;
export const urlOf = s => { try { const u = new URL(s); return /^(https?|mailto|tel):$/.test(u.protocol) && s.length <= 2000 ? s : null; } catch { return null; } };

// 노션은 글 한 조각을 2,000자까지 받는다. 이모지 가운데를 자르지 않는다
export function pieces(s, n = 2000) { const out = []; for (let i = 0; i < s.length;) { let e = Math.min(s.length, i + n); if (e < s.length && /[\ud800-\udbff]/.test(s[e - 1])) e--; out.push(s.slice(i, e)); i = e; } return out; }
export const words = s => pieces(String(s ?? '')).map(content => ({ type: 'text', text: { content } }));
const STYLE = { strong: ['bold', true], em: ['italic', true], strike: ['strikethrough', true], underline: ['underline', true], code: ['code', true], highlight: ['color', 'yellow_background'] };
// where(번호)는 노션에 올라가 있는 문서면 { type: 'page' | 'database', id }, 아니면 null이다
export function rich(nodes = [], where = () => null) {
  const out = [], put = (content, look, url) => { for (const c of pieces(content)) out.push({ type: 'text', text: { content: c, ...(url && { link: { url } }) }, ...(look && { annotations: look }) }); };
  for (const n of nodes) {
    if (n.type === 'hard_break') { const p = out.at(-1); if (p?.type === 'text' && p.text.content.length < 2000) p.text.content += '\n'; else put('\n'); continue; }
    if (n.type === 'mention') { const to = where(n.attrs.id); if (to) out.push({ type: 'mention', mention: { type: to.type, [to.type]: { id: to.id } } }); else put(n.attrs.title || '제목 없음'); continue; }
    if (n.type !== 'text' || !n.text) continue; const look = Object.fromEntries((n.marks || []).filter(m => STYLE[m.type]).map(m => STYLE[m.type])), link = n.marks?.find(m => m.type === 'link'); put(n.text, Object.keys(look).length ? look : null, link && urlOf(link.attrs.href));
  }
  return out;
}

const HUNDRED = 100, node = (type, data, kids = []) => ({ type, data, kids });
const blank = n => n?.type === 'paragraph' && !n.content?.length;
// 블록 하나의 글은 100조각까지이고 한 번에 보내는 것은 500KB까지다. 넘치는 글은 이어지는 블록으로 나눈다
function spread(type, text, data, kids, rest = 'paragraph') {
  const parts = [[]]; let size = 0; for (const t of text) { const n = Buffer.byteLength(JSON.stringify(t)); if (parts.at(-1).length === HUNDRED || (size + n > 200000 && parts.at(-1).length)) { parts.push([]); size = 0; } parts.at(-1).push(t); size += n; }
  return parts.map((p, i) => i ? node(rest, { rich_text: p, ...(rest === 'code' && data) }) : node(type, { rich_text: p, ...data }, kids));
}

// env: { where, picture(이름)은 올릴 수 있는 그림인지, here(번호)는 이 페이지에 펼쳐 둘 데이터베이스인지 }
export function blocksOf(text, env = {}) {
  const { where = () => null, picture = () => true, here = () => false } = env, shown = new Set();
  const link = n => { const to = where(n.attrs.id); return node('paragraph', { rich_text: to ? [{ type: 'mention', mention: { type: to.type, [to.type]: { id: to.id } } }] : words(n.attrs.title || '제목 없음') }); };
  const first = list => list[0]?.type === 'paragraph' && !list[0].attrs?.depth ? [rich(list[0].content, where), list.slice(1)] : [[], list], inside = list => list.length === 1 && blank(list[0]) ? [] : tree(list, false);
  function one(n, top) {
    const say = () => rich(n.content, where);
    switch (n.type) {
      case 'paragraph': return spread('paragraph', say());
      case 'heading': return spread(`heading_${Math.min(4, n.attrs.level)}`, say());
      case 'item': return spread({ bullet: 'bulleted_list_item', number: 'numbered_list_item', todo: 'to_do' }[n.attrs.kind], say(), n.attrs.kind === 'todo' ? { checked: !!n.attrs.checked } : undefined);
      case 'quote': { const [t, rest] = first(n.content); return spread('quote', t, undefined, inside(rest)); }
      case 'callout': { const [t, rest] = first(n.content), icon = emojiOf(n.attrs.icon); return spread('callout', t, icon ? { icon } : undefined, inside(rest)); }
      case 'toggle': return spread('toggle', rich(n.content[0].content, where), undefined, inside(n.content.slice(1)));
      case 'columns': return [node('column_list', {}, n.content.map(c => node('column', {}, tree(c.content, false))))];
      case 'code': return spread('code', words((n.content || []).map(t => t.text).join('')), { language: langOf(n.attrs.lang) }, [], 'code');
      case 'raw': { const t = (n.content || []).map(x => x.text).join(''), m = /^\$\$([^]+)\$\$$/.exec(t.trim()); return m && m[1].trim().length <= 1000 ? [node('equation', { expression: m[1].trim() })] : spread('code', words(t), { language: m ? 'latex' : 'html' }, [], 'code'); }
      case 'table': return [node('table', { table_width: n.content[0].content.length, has_column_header: true, has_row_header: false }, n.content.map(r => node('table_row', { cells: r.content.map(c => rich(c.content, where).slice(0, HUNDRED)) })))];
      case 'divider': return [node('divider', {})];
      case 'image': {
        const caption = words(n.attrs.alt || '').slice(0, 1), m = /^file:(.+)$/.exec(n.attrs.src || ''), url = !m && urlOf(n.attrs.src);
        if (m && picture(m[1])) return [{ type: 'image', data: { caption }, kids: [], file: m[1] }]; if (url && /^http/.test(url)) return [node('image', { type: 'external', external: { url }, caption })]; return [node('paragraph', { rich_text: words(`(그림) ${n.attrs.alt || ''}`.trim()) })];
      }
      case 'base': if (top && here(n.attrs.id) && !shown.has(n.attrs.id)) { shown.add(n.attrs.id); return [{ base: n.attrs.id }]; } return [link(n)];
      default: return [];
    }
  }
  function tree(list, top) { // 깊이를 적어 둔 목록을 겹친 모양으로 바꾼다
    const out = [], over = []; for (const n of list) { const d = n.attrs?.depth || 0, made = one(n, top), into = d && over[d - 1] ? over[d - 1].kids : out; into.push(...made); over.length = Math.min(over.length, d); if (n.type === 'item') over[d] = made[0]; } return out;
  }
  const { content } = parse(text); return content.length === 1 && blank(content[0]) ? [] : tree(content, true);
}
export const filesIn = n => n.base ? [] : [...(n.file ? [n.file] : []), ...n.kids.flatMap(filesIn)];

/* ---------- 데이터베이스의 속성 ---------- */

export const schemaOf = p => ({ [p.type]: /select$/.test(p.type) ? { options: p.options.map(o => ({ name: o.name, color: o.color })) } : {} });
export function valueOf(v, p, zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  switch (p.type) {
    case 'rich_text': return { rich_text: words(v ?? '') }; case 'checkbox': return { checkbox: !!v }; case 'multi_select': return { multi_select: (v || []).slice(0, HUNDRED).map(name => ({ name })) }; case 'select': return { select: v ? { name: v } : null };
    case 'date': { if (!v) return { date: null }; const [start, end] = v.split('/'); return { date: { start, ...(end && { end }), ...(/T/.test(v) && { time_zone: zone }) } }; } // 시각에는 이 PC의 시간대를 붙인다
    case 'created_time': case 'last_edited_time': return null; default: return { [p.type]: v ?? null };
  }
}
