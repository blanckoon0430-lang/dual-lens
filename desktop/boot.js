// 가장 먼저 도는 파일. 받아 둔 업데이트가 있으면 아무 파일도 쓰이지 않는 지금 바꿔 넣고, 새 버전이 켜지지 않으면 이전 버전으로 되돌린다.
// resources/update/에 next(새 파일), old(이전 파일), state.json이 있다. phase는 ready(받아 둠) → moving(바꾸는 중) → trying(켜 보는 중) → done이고, 되돌렸으면 failed이다. done과 failed는 main.js가 알린 뒤 지운다.
// 다른 파일이 깨져도 되돌릴 수 있어야 하므로, 여기서는 이 프로그램의 다른 파일을 먼저 부르지 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const hard = run => { for (let i = 0; ; i++) try { return run(); } catch (e) { if (!/^(EPERM|EBUSY|EACCES)$/.test(e.code) || i > 14) throw e; pause(30 + i * 20); } }; // 백신이 잠깐 잡고 있어도 견딘다
const list = (dir, at = '') => { let all; try { all = fs.readdirSync(path.join(dir, at), { withFileTypes: true }); } catch { return []; } return all.flatMap(f => f.isDirectory() ? list(dir, path.join(at, f.name)) : [path.join(at, f.name)]); };
const move = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); hard(() => fs.renameSync(from, to)); };

export function swap(root) { // 돌려주는 것은 지금의 phase이다. 할 일이 없으면 빈 글이다
  const dir = path.join(path.dirname(root), 'update'), file = path.join(dir, 'state.json'), old = path.join(dir, 'old'), next = path.join(dir, 'next'); let s; try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return ''; }
  const note = more => { Object.assign(s, more); fs.writeFileSync(`${file}.tmp`, JSON.stringify(s)); hard(() => fs.renameSync(`${file}.tmp`, file)); };
  const undo = () => { const was = new Set(s.was); for (const f of list(root)) if (!was.has(f)) hard(() => fs.rmSync(path.join(root, f), { force: true })); for (const f of list(old)) { hard(() => fs.rmSync(path.join(root, f), { force: true })); move(path.join(old, f), path.join(root, f)); } note({ phase: 'failed', was: undefined }); };
  if (s.phase === 'moving' || (s.phase === 'trying' && s.tries >= 2)) undo(); else if (s.phase === 'trying') note({ tries: s.tries + 1 });
  else if (s.phase === 'ready') {
    note({ phase: 'moving', was: list(root) }); try { for (const f of s.was) move(path.join(root, f), path.join(old, f)); for (const f of list(next)) move(path.join(next, f), path.join(root, f)); note({ phase: 'trying', tries: 1 }); } catch (e) { note({ error: String(e.message) }); undo(); }
  }
  return s.phase;
}
export { list };

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (process.versions.electron && process.type === 'browser') {
  const { app } = await import('electron'); let phase = '';
  if (app.isPackaged && !process.argv.includes('--quit') && fs.existsSync(path.join(root, '..', 'update', 'state.json'))) {
    const home = process.env.DUAL_LENS_HOME || (process.platform === 'win32' ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'dual-lens') : path.join(os.homedir(), '.config', 'dual-lens')); // helper/config.js의 HOME과 같다
    app.setPath('userData', path.join(home, 'window')); if (app.requestSingleInstanceLock()) phase = swap(root); // 이미 켜져 있으면 파일을 건드리지 않는다
  }
  try { await import('./main.js'); } catch (e) {
    if (phase !== 'trying') throw e; const file = path.join(root, '..', 'update', 'state.json'); fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), tries: 9, error: String(e.stack) })); app.relaunch(); app.exit(1); // 다음에 켜질 때 되돌린다
  }
}
