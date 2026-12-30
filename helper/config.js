// 이 PC에만 두는 설정. 저장 폴더 위치, 연결된 휴대폰과 프로젝트, 어느 쪽에 개발을 맡길지, AI마다 고른 모델과 추론 수준과 고정 프롬프트(ways), 질문 창 안에서 쓰는 단축키(keys), 테마와 밝기와 움직임(look)이 들어 있다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { readText, writeAtomic } from './files.js';

export const HOME = process.env.DUAL_LENS_HOME
  || (process.platform === 'win32' ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'dual-lens') : path.join(os.homedir(), '.config', 'dual-lens'));
const FILE = path.join(HOME, 'config.json');

export const secret = () => randomBytes(24).toString('base64url');
export const digest = text => createHash('sha256').update(String(text)).digest('hex');

export function loadConfig() {
  let saved = {};
  try { saved = JSON.parse(readText(FILE) || '{}'); } catch { /* 망가진 설정은 새로 만든다 */ }
  const config = { store: null, token: secret(), lan: false, devices: [], projects: [], develop: 'claude', ways: {}, keys: {}, look: { theme: 'lens', mode: 'auto', moves: true }, ...saved };
  config.save = () => { fs.mkdirSync(HOME, { recursive: true }); const { save, ...plain } = config; writeAtomic(FILE, JSON.stringify(plain, null, 2)); };
  Object.defineProperty(config, 'save', { enumerable: false });
  config.save();
  return config;
}
