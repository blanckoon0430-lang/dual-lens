// 파일을 안전하게 읽고 쓰는 도구. 윈도우의 백신이나 동기화 프로그램이 파일을 잠깐 잡고 있어도 견딘다.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function retry(fn, tries = 12) {
  for (let i = 0; ; i++) {
    try { return fn(); } catch (e) {
      if (!BUSY.has(e.code) || i >= tries) throw e;
      pause(20 + i * 15);
    }
  }
}

// 임시 파일에 다 쓴 뒤 이름을 바꾼다. 중간에 꺼져도 반쯤 쓰인 파일이 남지 않는다.
export function writeAtomic(file, data) {
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, data);
  try { retry(() => fs.renameSync(tmp, file)); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}

export function readText(file) {
  try { return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

export function writeIfMissing(file, text) {
  try { fs.writeFileSync(file, text, { flag: 'wx' }); return true; } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
}

// 윈도우에서 폴더 이름으로 쓸 수 없는 글자와 예약어(con, nul 등)를 피한다.
export function folderName(text) {
  const name = String(text).toLowerCase().replace(/[^\p{L}\p{N}.-]+/gu, '_').replace(/^[._]+|[._]+$/g, '').slice(0, 60).replace(/[._]+$/, '') || 'site';
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/.test(name) ? `_${name}` : name;
}

// 사용자가 붙인 이름을 되도록 그대로 파일 이름으로 쓴다. 윈도우에서 쓸 수 없는 글자만 뺀다.
export function fileTitle(text) {
  const name = [...String(text).replace(/[<>:"/\\|?*\u0000-\u001f\s]+/g, ' ').trim().replace(/^\.+/, '')].slice(0, 30).join('').replace(/[. ]+$/, '');
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? `_${name}` : name;
}

export const exists = file => { try { return fs.statSync(file); } catch { return null; } };
export const isInside = (parent, child) => { const r = path.relative(parent, child); return r !== '' && !r.startsWith('..') && !path.isAbsolute(r); };
