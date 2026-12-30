// 업데이트. 새 버전이 있는지 보고, 사용자가 업데이트를 누르면 받아서 서명을 확인한 뒤 풀어 둔다. 바꿔 넣는 것은 다시 켜질 때 desktop/boot.js가 한다.
// 받는 곳(FEED)에는 latest.json과 zip이 있다. latest.json은 { data, sig }이고, data는 { version, need, file, size, sha256, setup, notes }를 적은 글, sig는 그 글의 서명이다. tools/release.mjs가 만든다.
// need는 새 코드가 돌아가는 데 필요한 Electron의 큰 버전이다. 깔린 것이 그보다 낮으면 설치 파일(setup)을 받게 한다.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { retry, writeAtomic } from './files.js';
import { unzip } from './zip.js';

export const FEED = process.env.DUAL_LENS_UPDATES || 'https://raw.githubusercontent.com/blanckoon0430-lang/dual-lens/main/updates/';
export const KEY = process.env.DUAL_LENS_UPDATE_KEY || 'MCowBQYDK2VwAyEAukjXKKHIl8rmcY85aRHzpWWr4FnmuZSemzQZXgcIkK4='; // 서명을 확인하는 열쇠. 서명하는 열쇠는 저장소에 두지 않는다
const MOST = 60 * 1024 * 1024, EVERY = 6 * 3600 * 1000, LATE = 30000;
const oops = message => Object.assign(new Error(message), { friendly: true, code: 409 });
export const newer = (a, b) => { const [x, y] = [a, b].map(v => String(v).split('.').map(Number)); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
export function readFeed(text, key = KEY) { // 서명이 맞고 모양이 맞을 때만 돌려준다
  const { data, sig } = JSON.parse(text); if (typeof data !== 'string' || typeof sig !== 'string' || !verify(null, Buffer.from(data), createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }), Buffer.from(sig, 'base64'))) throw new Error('서명이 맞지 않음');
  const d = JSON.parse(data); if (!/^\d+\.\d+\.\d+$/.test(d.version) || !/^[\w.-]+\.zip$/.test(d.file) || !/^[\w.-]+$/.test(d.setup) || !/^[0-9a-f]{64}$/.test(d.sha256) || !(d.size > 0 && d.size <= MOST) || !Number.isInteger(d.need) || !Array.isArray(d.notes)) throw new Error('모양이 맞지 않음'); return d;
}

export class Update {
  // root는 프로그램의 코드가 있는 폴더(resources/app)이다. 풀어 둘 곳은 그 옆의 update 폴더이다
  constructor({ root, electron, web = () => fetch, busy = () => false, restart, log = () => {}, onChange = () => {} }) {
    Object.assign(this, { root, web, busy, restart, log, onChange, next: null, at: 0, error: '', doing: null, dir: path.join(path.dirname(root), 'update'), major: parseInt(electron, 10) });
    this.version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version; this.timer = setInterval(() => this.check().catch(() => {}), EVERY); this.timer.unref(); setTimeout(() => this.check().catch(() => {}), 4000).unref();
  }
  get big() { return !!this.next && this.next.need > this.major; }
  state() { return { version: this.version, at: this.at, error: this.error, doing: this.doing, ...(this.next && { next: { version: this.next.version, notes: this.next.notes.slice(0, 8).map(n => String(n).slice(0, 200)), big: this.big, setup: new URL(this.next.setup, FEED).href } }) }; }
  async check() {
    if (this.doing) return this.state(); const was = this.next?.version; try {
      const r = await this.web()(`${FEED}latest.json`, { redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(LATE) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); const text = await r.text(); if (text.length > 100000) throw new Error('너무 김');
      const d = readFeed(text); this.next = newer(d.version, this.version) ? d : null; this.at = Date.now(); this.error = '';
    } catch (e) { this.log(`업데이트 확인 실패: ${e.cause?.code || e.message}`); this.error = '새 버전을 확인하지 못했어요. 인터넷을 확인해 주세요.'; }
    if (was !== this.next?.version) this.onChange(); return this.state();
  }
  async apply() {
    if (this.doing) throw oops('이미 업데이트하고 있어요.'); if (!this.next) throw oops('지금이 최신이에요.'); if (this.big) throw oops('이번에는 설치 파일로 바꿔야 해요.'); if (this.busy()) throw oops('하던 일이 끝나면 업데이트해 주세요.');
    const d = this.next; this.doing = { got: 0, total: d.size }; this.error = ''; this.onChange();
    try {
      const r = await this.web()(FEED + d.file, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(300000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); const parts = []; let got = 0;
      for await (const c of r.body) { parts.push(Buffer.from(c)); got += c.length; if (got > d.size) break; this.doing.got = got; } const data = Buffer.concat(parts); if (data.length !== d.size || createHash('sha256').update(data).digest('hex') !== d.sha256) throw new Error('받은 파일이 다름');
      if (this.busy()) throw oops('하던 일이 끝나면 업데이트해 주세요.'); this.unpack(data, d.version);
    } catch (e) { this.log(`업데이트 실패: ${e.stack}`); this.doing = null; try { fs.rmSync(this.dir, { recursive: true, force: true }); } catch { /* 다음에 다시 지운다 */ } this.onChange(); throw e.friendly ? e : oops(/^E(PERM|ACCES|BUSY|NOSPC|ROFS)$/.test(e.code) ? '프로그램 폴더에 쓸 수 없어요. 디스크 공간과 백신을 확인해 주세요.' : '새 버전을 받지 못했어요. 잠시 뒤에 다시 해 주세요.'); }
    setTimeout(() => this.restart(), 300);
  }
  unpack(data, version) {
    const files = unzip(data), names = new Set(files.map(f => f.name)); for (const need of ['package.json', 'desktop/boot.js', 'desktop/main.js', 'helper/server.js']) if (!names.has(need)) throw new Error(`${need} 없음`);
    for (const n of names) if (!/^[\w][\w.-]*(\/[\w][\w.-]*)*$/.test(n)) throw new Error(`이름이 이상함: ${n}`); if (JSON.parse(files.find(f => f.name === 'package.json').data).version !== version) throw new Error('버전이 다름');
    retry(() => fs.rmSync(this.dir, { recursive: true, force: true })); for (const f of files) { const to = path.join(this.dir, 'next', f.name); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, f.data); } writeAtomic(path.join(this.dir, 'state.json'), JSON.stringify({ phase: 'ready', from: this.version, version })); // 다 푼 다음에만 적는다
  }
}
