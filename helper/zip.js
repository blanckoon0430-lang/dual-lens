// zip 파일을 읽고 쓴다. 노션에서 내보낸 파일을 열고, 노션에 넣을 파일을 만들 때 쓴다.
import zlib from 'node:zlib';

const MOST = 1024 * 1024 * 1024, FILES = 50000; // 풀었을 때 이보다 크거나 많으면 열지 않는다
const bad = message => Object.assign(new Error(message), { friendly: true, code: 400 });

export function unzip(buf) {
  let end = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw bad('zip 파일이 아니거나 끝까지 받지 못한 파일이에요.');
  const count = buf.readUInt16LE(end + 10), out = []; let at = buf.readUInt32LE(end + 16), left = MOST; if (at === 0xffffffff || count === 0xffff) throw bad('너무 큰 zip 파일이에요. 노션에서 페이지를 나눠서 내보내 주세요.'); if (count > FILES) throw bad('파일이 너무 많아요.');
  try {
    for (let n = 0; n < count; n++) {
      if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('목록이 깨졌다'); const flags = buf.readUInt16LE(at + 8), how = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20), long = buf.readUInt16LE(at + 28), extra = buf.readUInt16LE(at + 30), more = buf.readUInt16LE(at + 32), head = buf.readUInt32LE(at + 42), raw = buf.subarray(at + 46, at + 46 + long); at += 46 + long + extra + more;
      const name = raw.toString('utf8').replaceAll('\\', '/'); if (name.endsWith('/') || /(^|\/)(__MACOSX\/|\.)/.test(name)) continue; if (flags & 1) throw bad('암호가 걸린 zip 파일은 열 수 없어요.');
      if (buf.readUInt32LE(head) !== 0x04034b50) throw new Error('파일이 깨졌다'); const from = head + 30 + buf.readUInt16LE(head + 26) + buf.readUInt16LE(head + 28), body = buf.subarray(from, from + size); if (left <= 0) throw bad('풀면 너무 큰 zip 파일이에요.');
      const data = how === 0 ? body : how === 8 ? zlib.inflateRawSync(body, { maxOutputLength: left }) : null; if (!data) throw bad('풀 수 없는 zip 파일이에요.'); left -= data.length; out.push({ name, data });
    }
  } catch (e) { if (e.friendly) throw e; throw bad(e.code === 'ERR_BUFFER_TOO_LARGE' ? '풀면 너무 큰 zip 파일이에요.' : 'zip 파일이 깨져서 열 수 없어요.'); }
  return out;
}

export function zip(files) { // files는 [{ name, data }]
  const parts = [], list = []; let at = 0; const now = new Date(), time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, date = now.getFullYear() - 1980 << 9 | now.getMonth() + 1 << 5 | now.getDate();
  for (const f of files) {
    const name = Buffer.from(f.name), raw = Buffer.from(f.data), body = zlib.deflateRawSync(raw), h = Buffer.alloc(26); h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(time, 6); h.writeUInt16LE(date, 8); h.writeUInt32LE(zlib.crc32(raw), 10); h.writeUInt32LE(body.length, 14); h.writeUInt32LE(raw.length, 18); h.writeUInt16LE(name.length, 22);
    parts.push(Buffer.from([0x50, 0x4b, 3, 4]), h, name, body); const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10); list.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), h, tail, name); at += 30 + name.length + body.length;
  }
  const dir = Buffer.concat(list), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16); return Buffer.concat([...parts, dir, end]);
}
