// 연결한 프로젝트 폴더를 안전하게 읽는다. AI에게 보일 파일과 숨길 파일, 고쳐도 되는 파일을 여기서 가른다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WIN = process.platform === 'win32';
const say = (message, more) => Object.assign(new Error(message), { told: true, ...more }); // AI에게 그대로 보여 줄 말

/* ---------- 숨기거나 고치지 못하게 할 파일 ---------- */

const SKIP = new Set(['.git', '.hg', '.svn', 'node_modules', 'bower_components', '__pycache__', '.venv', 'venv', '.gradle', '.next', '.nuxt', '.svelte-kit', '.turbo', '.parcel-cache', '.cache', '.dart_tool', 'pods', '.vs', '$recycle.bin', 'system volume information']);
const BUILT = new Set(['dist', 'build', 'out', 'target', 'coverage', 'bin', 'obj']); // .gitignore가 없는 프로젝트에서만 건너뛴다

// 비밀번호나 열쇠가 들어 있는 파일은 이름만 알려 주고 내용은 어느 AI에게도 보내지 않는다.
const SECRET = /^(\.env(\..+)?|\.envrc|\.npmrc|\.pypirc|[._]netrc|\.git-credentials|\.htpasswd|credentials(\.json)?|service[-_]?account.*\.json|client[-_]?secret.*\.json|id_(rsa|dsa|ecdsa|ed25519).*|(local|key|keystore|signing)\.properties|.+\.(pem|key|pfx|p12|jks|keystore|kdbx|ppk|tfstate|tfvars))$/i;
export const isSecret = p => { const name = p.split('/').at(-1); return SECRET.test(name) && !/^\.env\.(example|sample|template|dist|defaults?)$/i.test(name); };

// 폴더를 열거나 명령을 칠 때 저절로 실행되는 설정은 읽기만 한다. Claude Code가 사람에게 묻지 않고는 고치지 않는 파일과 같다.
const GUARD = /(^|\/)(\.git|\.config\/git|\.vscode|\.idea|\.husky|\.cargo|\.devcontainer|\.yarn|\.mvn|\.claude|\.codex|\.cursor)(\/|$)|(^|\/)(\.gitconfig|\.gitmodules|\.yarnrc(\.yml)?|\.mcp\.json|\.claude\.json|\.(bash|zsh)(rc|_profile|env)|\.z?profile)$/i;
export const isGuarded = p => GUARD.test(p);

/* ---------- 경로 ---------- */

// AI가 적은 경로를 프로젝트 안의 경로로 바꾼다. 밖을 가리키거나, 윈도우가 다르게 읽는 이름은 받지 않는다.
export function cleanPath(text) {
  const parts = String(text ?? '').trim().replace(/\\/g, '/').split('/').filter(s => s && s !== '.');
  for (const s of parts) {
    if (s === '..') throw say('프로젝트 폴더 밖은 볼 수 없습니다.');
    if (/^(\.git|git~\d+)$/i.test(s)) throw say('.git 폴더는 다룰 수 없습니다.');
    if (/[<>:"|?*\u0000-\u001f]|[. ]$/.test(s) || /^(con|prn|aux|nul|com\d|lpt\d|conin\$|conout\$)(\.|$)/i.test(s)) throw say(`쓸 수 없는 이름입니다: ${s}`);
  }
  return parts.join('/');
}

export const realFolder = dir => { try { return fs.realpathSync.native(dir); } catch { return fs.realpathSync(dir); } };
const sameName = WIN ? (a, b) => a.toLowerCase() === b.toLowerCase() : (a, b) => a === b;

// 프로젝트 안의 진짜 위치. 바로가기(링크)나 짧은 이름을 거치면 폴더 밖이나 .git으로 샐 수 있어서 받지 않는다.
// 윈도우에서는 대소문자가 달라도 같은 파일이라, 디스크에 적힌 대로 고친 경로도 함께 돌려준다.
export function place(root, p) {
  const full = path.join(root, ...p.split('/')); let up = full;
  while (up !== root) { try { fs.lstatSync(up); break; } catch { up = path.dirname(up); } }
  const real = up === root ? root : realFolder(up);
  if (!sameName(real, up)) throw say(`링크로 연결된 곳은 다룰 수 없습니다: ${p}`);
  const file = path.join(real, path.relative(up, full));
  return { file, path: path.relative(root, file).split(path.sep).join('/') };
}

/* ---------- 파일 목록 ---------- */

// "*.js"나 "src/**/*.css" 같은 무늬를 정규식으로 바꾼다. .gitignore의 규칙과 같다.
export function glob(pattern) {
  let p = pattern.replace(/^\//, ''), out = '';
  const free = !pattern.replace(/\/$/, '').includes('/');
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '*' && p[i + 1] === '*') { if (p[i + 2] === '/') { out += '(?:.*/)?'; i += 2; } else { out += '.*'; i++; } }
    else if (c === '*') out += '[^/]*';
    else if (c === '?') out += '[^/]';
    else if (c === '[' && p.indexOf(']', i + 2) > 0) { const end = p.indexOf(']', i + 2); out += `[${p.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\').replace(/\[/g, '\\[')}]`; i = end; }
    else if (c === '{' && p.indexOf('}', i) > 0) { const end = p.indexOf('}', i); out += `(?:${p.slice(i + 1, end).split(',').map(s => glob(`/${s}`).source.slice(1, -1)).join('|')})`; i = end; }
    else if (c === '\\' && i + 1 < p.length) out += p[++i].replace(/[^\w]/g, '\\$&');
    else out += c.replace(/[^\w]/g, '\\$&');
  }
  return new RegExp(`^${free ? '(?:.*/)?' : ''}${out}$`, WIN ? 'i' : '');
}
function ignores(dir, base) {
  let text; try { text = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'); } catch { return null; }
  return text.replace(/^\uFEFF/, '').split(/\r?\n/).map(l => l.replace(/(?<!\\)\s+$/, '')).filter(l => l && l[0] !== '#').map(l => {
    const no = l[0] === '!', p = (no ? l.slice(1) : l).replace(/^\\([!#])/, '$1');
    try { return { no, base, folder: p.endsWith('/'), test: glob(p.replace(/\/$/, '')) }; } catch { return null; }
  }).filter(Boolean);
}

export const MOST = 20000;
// 프로젝트의 파일을 모두 찾는다. .gitignore에 적힌 것, 설치된 패키지, 링크는 뺀다.
export function scan(root) {
  const files = [], top = ignores(root, '') || []; let more = false;
  const known = top.length > 0, hidden = (rules, p, folder) => { let out = false; for (const r of rules) if ((!r.folder || folder) && r.test.test(p.slice(r.base.length))) out = !r.no; return out; };
  const walk = (dir, base, rules) => {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list.sort((a, b) => a.name < b.name ? -1 : 1)) {
      if (files.length >= MOST) { more = true; return; }
      const p = base + e.name, full = path.join(dir, e.name); let kind = e;
      if (e.isSymbolicLink()) { try { kind = fs.lstatSync(full); } catch { continue; } if (kind.isSymbolicLink()) continue; } // 원드라이브 파일도 링크처럼 보일 때가 있어 한 번 더 본다
      if (kind.isDirectory()) {
        const name = e.name.toLowerCase();
        if (SKIP.has(name) || (!known && BUILT.has(name)) || hidden(rules, p, true)) continue;
        walk(full, `${p}/`, [...rules, ...(ignores(full, `${p}/`) || [])]);
      } else if (kind.isFile() && !hidden(rules, p, false)) files.push(p);
    }
  };
  walk(root, '', top);
  return { files, more };
}

/* ---------- 글자 방식 ---------- */

export const BIGGEST = 2 * 1024 * 1024;
let korean = null; // 오래된 윈도우 프로젝트에 많은 EUC-KR(CP949)로 되쓰는 표. 처음 쓸 때 만든다
function koreanTable() {
  if (korean) return korean;
  korean = new Map(); const d = new TextDecoder('euc-kr');
  for (let a = 0x81; a < 0xff; a++) for (let b = 0x41; b < 0xff; b++) { const c = d.decode(Uint8Array.of(a, b)); if (c.length === 1 && c !== '\uFFFD' && c.charCodeAt(0) > 0x7f && !korean.has(c)) korean.set(c, [a, b]); }
  return korean;
}
export function encode(text, kind) {
  if (kind === 'utf8') return Buffer.from(text, 'utf8');
  if (kind === 'utf8-bom') return Buffer.from(`\uFEFF${text}`, 'utf8');
  if (kind === 'utf16le') return Buffer.from(`\uFEFF${text}`, 'utf16le');
  if (kind === 'utf16be') return Buffer.from(`\uFEFF${text}`, 'utf16le').swap16();
  const table = koreanTable(), out = [];
  for (const c of text) { const n = c.codePointAt(0); if (n < 0x80) out.push(n); else { const pair = table.get(c); if (!pair) throw say(`이 파일은 EUC-KR 방식이라 "${c}" 글자를 넣을 수 없습니다. 다른 글자로 바꿔 쓰세요.`); out.push(...pair); } }
  return Buffer.from(out);
}
// 글 파일이면 글과 글자 방식을, 그림이나 실행 파일이면 null을 돌려준다. 고칠 때는 되썼을 때 한 바이트도 달라지지 않는 방식만 쓴다(sure).
export function decode(b, sure = true) {
  const as = (label, kind, from = 0) => { try { const text = new TextDecoder(label, { fatal: true, ignoreBOM: true }).decode(b.subarray(from)); return !sure || encode(text, kind).equals(b) ? { text, kind } : null; } catch { return null; } };
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return as('utf-8', 'utf8-bom', 3);
  if (b[0] === 0xff && b[1] === 0xfe) return as('utf-16le', 'utf16le', 2);
  if (b[0] === 0xfe && b[1] === 0xff) return as('utf-16be', 'utf16be', 2);
  if (b.includes(0)) return null;
  return as('utf-8', 'utf8') || as('euc-kr', 'euc-kr');
}

/* ---------- 연결할 폴더와 주소 ---------- */

const within = (a, b) => { const r = path.relative(a, b); return !r || (!r.startsWith('..') && !path.isAbsolute(r)); }; // b가 a와 같거나 그 안에 있는지
// 연결할 수 있는 폴더면 진짜 경로를, 아니면 까닭을 던진다. 드라이브 전체나 사용자 폴더 전체, 이 프로그램의 폴더(home)는 AI에게 열어 주지 않는다.
export function linkable(dir, store, home) {
  if (!path.isAbsolute(dir)) throw new Error('D:\\작업\\쇼핑몰처럼 전체 경로를 적어 주세요.');
  let real; try { real = realFolder(dir); if (!fs.statSync(real).isDirectory()) throw 0; } catch { throw new Error('그 폴더를 찾지 못했어요.'); }
  if (real === path.parse(real).root || within(real, realFolder(os.homedir())) || (home && (within(real, realFolder(home)) || within(realFolder(home), real)))) throw new Error('너무 넓은 폴더예요. 프로젝트 폴더 하나만 골라 주세요.');
  if (store && within(realFolder(store), real)) throw new Error('저장 폴더는 연결할 수 없어요. 코드가 있는 폴더를 골라 주세요.');
  return real;
}
// 적은 주소들을 "example.com/shop"이나 "localhost:3000" 모양으로 맞춘다.
export function cleanSites(text) {
  return [...new Set(String(text || '').split(/[\s,]+/).filter(Boolean).map(s => {
    const bare = s.replace(/^https?:\/\//i, ''); let u; try { u = new URL(`${/^https:/i.test(s) ? 'https' : 'http'}://${bare}`); } catch { /* 아래에서 알린다 */ }
    if (!u || bare.includes('//') || !/^(\[[\da-f:.]+\]|[\w-]+(\.[\w-]+)*)$/.test(u.hostname) || /^xn--[^.]*$/.test(u.hostname)) throw new Error(`알아볼 수 없는 주소예요: ${s.slice(0, 60)}`);
    return u.host + u.pathname.replace(/\/+$/, '');
  }))].slice(0, 20);
}
// 이 주소가 그 프로젝트의 것인지. 연결한 주소이거나, 프로젝트 폴더 안의 파일을 브라우저로 연 것이면 맞다.
export function owns(project, url) {
  let u; try { u = new URL(url); } catch { return false; }
  if (u.protocol === 'file:') { try { return within(project.dir, realFolder(path.dirname(fileURLToPath(u)))); } catch { return false; } }
  const name = h => h.replace(/^www\./, '').replace(/^(127\.0\.0\.1|\[::1\])$/, 'localhost');
  return /^https?:$/.test(u.protocol) && project.sites.some(s => { const [, host, port, at] = /^(\[[^\]]*\]|[^:/]*)(?::(\d+))?(.*)$/.exec(s); return name(host) === name(u.hostname) && (!port || port === u.port) && (!at || u.pathname === at || u.pathname.startsWith(`${at}/`)); });
}
// 그 프로젝트가 AI에게 남긴 안내. 두 AI가 저마다 읽는 파일이 달라서, 있는 것을 모두 모아 둘 다에게 준다.
export function guide(root) {
  return ['AGENTS.md', 'CLAUDE.md'].map(name => {
    let text = ''; try { const { file } = place(root, name); if (fs.statSync(file).size <= BIGGEST) text = decode(fs.readFileSync(file), false)?.text.trim() || ''; } catch { /* 없는 파일 */ }
    return text && !/^@[^\s]+$/.test(text) ? `${name}:\n${text.length > 8000 ? `${text.slice(0, 8000)}\n(뒤는 줄였습니다. read_file로 보세요)` : text}` : '';
  }).filter(Boolean).join('\n\n');
}
export { say };
