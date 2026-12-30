// 업데이트를 만든다. node tools/release.mjs <빌드가 만든 resources/app> <서명하는 열쇠> <내보낼 폴더> <바뀐 것> [바뀐 것 …]
// 작은 설치 파일은 내보낼 폴더에 미리 넣어 둔다. 서명하는 열쇠는 이 저장소 밖에 둔다.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { zip, unzip } from '../helper/zip.js';
import { KEY, readFeed } from '../helper/update.js';
import { list } from '../desktop/boot.js';

const [app, keyFile, out, ...notes] = process.argv.slice(2), { version } = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8')), files = list(app).map(f => ({ name: f.replaceAll('\\', '/'), data: fs.readFileSync(path.join(app, f)) }));
if (files.some(f => /\.(jks|key|pem)$/.test(f.name))) throw new Error('열쇠가 들어 있다'); const data = zip(files); if (unzip(data).length !== files.length) throw new Error('빠지는 파일이 있다');
const file = `dual-lens-${version}.zip`, setup = `DualLens-Setup-${version}-small.exe`; fs.mkdirSync(out, { recursive: true }); if (!fs.existsSync(path.join(out, setup))) throw new Error(`${setup}를 먼저 넣어 둔다`);
const say = JSON.stringify({ version, need: Number(process.env.NEED || 45), file, size: data.length, sha256: createHash('sha256').update(data).digest('hex'), setup, notes }), text = JSON.stringify({ data: say, sig: sign(null, Buffer.from(say), createPrivateKey(fs.readFileSync(keyFile))).toString('base64') }, null, 1);
readFeed(text, KEY); fs.writeFileSync(path.join(out, file), data); fs.writeFileSync(path.join(out, 'latest.json'), text); console.log(version, files.length, '개', data.length, 'B');
