// 서명한 앱 파일에 연결 정보를 적을 빈 칸을 만든다. PC가 내려줄 때마다 그 칸에 주소와 연결 번호를 적는다(helper/apk.js).
// APK 서명 블록에는 모르는 번호의 칸이 있어도 되고, 서명은 그 칸을 지키지 않는다. 그래서 내용을 바꿔도 서명이 깨지지 않는다.
import fs from 'node:fs';

const [from, to] = process.argv.slice(2), apk = fs.readFileSync(from), end = apk.length - 22, ID = 0x4c454e53, PADDING = 0x42726577;
if (apk.readUInt32LE(end) !== 0x06054b50) throw new Error('끝에 덧붙은 글이 있는 파일은 다룰 수 없다');
const list = apk.readUInt32LE(end + 16), size = Number(apk.readBigUInt64LE(list - 24)), start = list - size - 8;
if (apk.toString('latin1', list - 16, list) !== 'APK Sig Block 42' || Number(apk.readBigUInt64LE(start)) !== size) throw new Error('서명 블록이 없다');

const pairs = [];
for (let at = start + 8; at < list - 24;) { const long = Number(apk.readBigUInt64LE(at)); if (apk.readUInt32LE(at + 8) !== PADDING) pairs.push(apk.subarray(at, at + 8 + long)); at += 8 + long; }
const pair = (id, body) => { const head = Buffer.alloc(12); head.writeBigUInt64LE(BigInt(body.length + 4)); head.writeUInt32LE(id, 8); return Buffer.concat([head, body]); };
pairs.push(pair(ID, Buffer.concat([Buffer.from('DUALLENS-PAIR:'), Buffer.alloc(513)])));
const used = pairs.reduce((n, p) => n + p.length, 0) + 32 + 12; pairs.push(pair(PADDING, Buffer.alloc((4096 - used % 4096) % 4096))); // 전체를 4096의 배수로 맞춘다

const body = Buffer.concat(pairs), long = Buffer.alloc(8); long.writeBigUInt64LE(BigInt(body.length + 24));
const block = Buffer.concat([long, body, long, Buffer.from('APK Sig Block 42')]), tail = Buffer.from(apk.subarray(end)); tail.writeUInt32LE(start + block.length, 16);
fs.writeFileSync(to, Buffer.concat([apk.subarray(0, start), block, apk.subarray(list, end), tail]));
