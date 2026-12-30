// 윈도우와 맞닿는 부분: 설치와 로그인 창, 저장 폴더 추천, 모니터의 픽셀 수, 내 PC의 주소 찾기.
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const WIN = process.platform === 'win32';

// 눈에 보이는 새 창에서 공식 프로그램을 돌린다. 창이 닫히면 끝난 것이다.
// 폴더 이름의 띄어쓰기나 괄호 때문에 깨지지 않게, 그 폴더로 가서 이름만 부르고 나머지는 환경 변수로 넘긴다.
export function terminal(env) {
  return new Promise(done => {
    const cwd = path.join(path.dirname(fileURLToPath(import.meta.url)), 'windows');
    const child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', '"start "Ambilens" /wait cmd.exe /d /c .\\connect.cmd"'], { windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore', env, cwd });
    child.on('error', done); child.on('close', done);
  });
}

export function suggestFolder(home = os.homedir()) { const docs = path.join(home, 'Documents'); return path.join(fs.existsSync(docs) ? docs : home, 'Ambilens'); }

// 모니터의 실제 픽셀 수. 배율이 150%나 175%면 크기에 배율을 곱해도 한두 픽셀 어긋나고, 그대로 찍으면 글자가 흐려진다.
// 모니터의 픽셀 수는 2로 여러 번 나눠지는 수라서, 그 둘레에서 가장 여러 번 나눠지는 수를 고른다.
export function pixels(size, scale) {
  const about = size * scale; let best = Math.round(about);
  for (let n = Math.floor(about - scale) + 1; n < about + scale; n++) if ((n & -n) > (best & -best)) best = n;
  return best;
}

// 실제로 인터넷에 나갈 때 쓰는 주소를 먼저 보여 준다. 가상 어댑터 주소가 섞여 있어도 헷갈리지 않게 하기 위해서다.
export async function addresses(nets = os.networkInterfaces()) {
  const main = await new Promise(r => { const s = dgram.createSocket('udp4'); s.on('error', () => { s.close(); r(null); }); s.connect(53, '8.8.8.8', () => { const a = s.address().address; s.close(); r(a); }); });
  const list = Object.entries(nets).flatMap(([name, all]) => all.filter(a => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map(a => ({ name, ip: a.address })));
  const away = ip => { const [a, b] = ip.split('.').map(Number); return a === 100 && b >= 64 && b < 128; };
  return list.map(a => ({ ...a, main: a.ip === main, away: away(a.ip) })).sort((a, b) => b.main - a.main || b.away - a.away);
}
