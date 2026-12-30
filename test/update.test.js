import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { temp } from './rig.mjs';
import { swap, list } from '../desktop/boot.js';
import { zip } from '../helper/zip.js';

const keys = generateKeyPairSync('ed25519'), other = generateKeyPairSync('ed25519'); process.env.DUAL_LENS_UPDATE_KEY = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'); process.env.DUAL_LENS_UPDATES = 'https://feed.test/updates/';
const { Update, newer, readFeed } = await import('../helper/update.js');
const CORE = { 'desktop/boot.js': 'boot', 'desktop/main.js': 'main', 'helper/server.js': 'server' };
const put = (root, files) => { for (const [n, d] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, n)), { recursive: true }); fs.writeFileSync(path.join(root, n), d); } }, all = root => Object.fromEntries(list(root).sort().map(f => [f, fs.readFileSync(path.join(root, f), 'utf8')]));
function rig(files = {}, { key = keys, more = {}, edit = x => x } = {}) {
  const root = path.join(temp(), 'app'); put(root, { ...CORE, 'package.json': '{"version":"1.0.0"}', 'old/gone.js': '1' }); const data = zip(Object.entries({ ...CORE, 'desktop/main.js': 'main2', 'package.json': '{"version":"1.1.0"}', 'new/a.js': 'a', ...files }).map(([name, d]) => ({ name, data: d })));
  const say = JSON.stringify({ version: '1.1.0', need: 45, file: 'a.zip', size: data.length, sha256: createHash('sha256').update(data).digest('hex'), setup: 's.exe', notes: ['고침'], ...more }), feed = JSON.stringify({ data: say, sig: sign(null, Buffer.from(say), key.privateKey).toString('base64') }); let again = 0, busy = false;
  const u = new Update({ root, electron: '45.8.2', restart: () => again++, busy: () => busy, web: () => async url => new Response(url.endsWith('latest.json') ? feed : edit(data)) }); clearInterval(u.timer); return { u, root, dir: path.join(root, '..', 'update'), before: all(root), hold: v => { busy = v; }, again: () => again };
}
const stateOf = r => JSON.parse(fs.readFileSync(path.join(r.dir, 'state.json'), 'utf8'));

test('버전을 견준다', () => { assert.ok(newer('0.12.0', '0.9.9')); assert.ok(newer('1.0.0', '0.99.0')); assert.ok(!newer('0.12.0', '0.12.0')); assert.ok(!newer('0.11.9', '0.12.0')); });

test('받아서 확인하고, 다시 켜질 때 바꿔 넣는다', async () => {
  const r = rig(); await r.u.check(); assert.equal(r.u.state().next.version, '1.1.0'); r.hold(true); await assert.rejects(r.u.apply(), /끝나면/); r.hold(false); await r.u.apply(); assert.deepEqual(all(r.root), r.before); assert.equal(stateOf(r).phase, 'ready'); await new Promise(x => setTimeout(x, 350)); assert.equal(r.again(), 1);
  assert.equal(swap(r.root), 'trying'); const now = all(r.root); assert.equal(now['desktop/main.js'], 'main2'); assert.equal(now['new/a.js'], 'a'); assert.ok(!('old/gone.js' in now)); assert.equal(swap(r.root), 'trying'); assert.equal(swap(r.root), 'failed'); assert.deepEqual(all(r.root), r.before); assert.equal(swap(r.root), 'failed'); // 두 번 켜도 안 되면 되돌린다
});

test('바꾸다가 끊겨도 이전 것으로 돌아간다', async () => {
  const r = rig(); await r.u.check(); await r.u.apply(); const real = fs.renameSync; for (let stop = 3; stop < 20; stop += 3) {
    let n = 0; fs.renameSync = (a, b) => { if (++n >= stop) throw Object.assign(new Error('꺼짐'), { code: 'EIO' }); return real(a, b); }; let end = ''; try { end = swap(r.root); } catch { end = '꺼짐'; } finally { fs.renameSync = real; }
    if (end === 'trying') break; assert.equal(end, '꺼짐'); assert.equal(swap(r.root), 'failed', `${stop}`); assert.deepEqual(all(r.root), r.before, `${stop}`); fs.rmSync(r.dir, { recursive: true }); r.u.doing = null; await r.u.apply();
  }
});

test('서명이나 내용이 다르면 받지 않는다', async () => {
  const wrong = rig({}, { key: other }); await wrong.u.check(); assert.equal(wrong.u.next, null); assert.ok(wrong.u.error); assert.throws(() => readFeed('{}')); const old = rig({}, { more: { version: '0.9.0' } }); await old.u.check(); assert.equal(old.u.next, null); assert.equal(old.u.error, '');
  for (const r of [rig({}, { edit: d => Buffer.concat([d.subarray(0, -1), Buffer.from([1])]) }), rig({}, { edit: d => Buffer.concat([d, Buffer.from('x')]) }), rig({ 'package.json': '{"version":"1.2.0"}' })]) { await r.u.check(); await assert.rejects(r.u.apply(), /받지 못했어요/); assert.deepEqual(all(r.root), r.before); assert.ok(!fs.existsSync(r.dir)); assert.equal(swap(r.root), ''); }
  const out = rig({ '../../out.js': 'x', 'a/../../../b.js': 'x', '../next2/c.js': 'x' }); await out.u.check(); await out.u.apply(); assert.ok(!list(path.join(out.root, '..')).some(f => /(out|b|c)\.js$/.test(f))); // 폴더 밖을 가리키는 이름은 풀지 않는다
  const big = rig({}, { more: { need: 46 } }); await big.u.check(); assert.equal(big.u.state().next.big, true); assert.equal(big.u.state().next.setup, 'https://feed.test/updates/s.exe'); await assert.rejects(big.u.apply(), /설치 파일/);
});
