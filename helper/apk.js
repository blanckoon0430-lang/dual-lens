// 갤럭시 앱 파일을 내준다. 파일 안의 빈 칸에 이 PC의 주소와 연결 번호를 적어서, 설치하고 열면 바로 연결되게 한다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'android');
const MARK = Buffer.from('DUALLENS-PAIR:'), ROOM = 512; // android/seal.mjs가 만든 칸. 서명이 지키지 않는 자리라서 적어도 서명이 깨지지 않는다

export const appVersion = () => { try { return Number(/versionCode="(\d+)"/.exec(fs.readFileSync(path.join(HERE, 'AndroidManifest.xml'), 'utf8'))[1]); } catch { return 0; } };

export function appFile(pair) {
  const file = fs.readFileSync(path.join(HERE, 'dual-lens.apk')), at = file.lastIndexOf(MARK) + MARK.length, text = Buffer.from(pair ? JSON.stringify(pair) : '');
  if (at < MARK.length || text.length >= ROOM) return file;
  file.fill(0, at, at + ROOM); text.copy(file, at); return file;
}
