// 작은 설치 파일을 만든다. 용량의 대부분인 Electron은 빼고, 설치할 때 공식 배포처에서 받게 한다.
// npm run build를 먼저 한다. 설치한 결과는 그때 만든 설치 파일로 설치한 것과 같다.
// 쓰는 법: node desktop/small.mjs [받아 둔 electron zip]
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { downloadArtifact } from '@electron/get'
import builder from 'electron-builder'

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const version = pkg.devDependencies.electron, exe = `${pkg.build.executableName}.exe`
const name = `electron-v${version}-win32-x64.zip`
const dist = path.resolve('dist'), full = path.join(dist, 'win-unpacked'), small = path.join(dist, 'small')
const sha256 = data => createHash('sha256').update(data).digest('hex')

// zip 안의 파일 이름과 내용을 꺼내는 함수
function unzip(buf) {
  const files = new Map(), end = buf.lastIndexOf('PK\x05\x06', undefined, 'latin1')
  for (let n = buf.readUInt16LE(end + 10), at = buf.readUInt32LE(end + 16); n--;) {
    const packed = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20), long = buf.readUInt16LE(at + 28), head = buf.readUInt32LE(at + 42)
    const file = buf.toString('utf8', at + 46, at + 46 + long), start = head + 30 + buf.readUInt16LE(head + 26) + buf.readUInt16LE(head + 28)
    if (!file.endsWith('/')) files.set(file, () => packed ? inflateRawSync(buf.subarray(start, start + size)) : buf.subarray(start, start + size))
    at += 46 + long + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32)
  }
  return files
}
const zip = fs.readFileSync(process.argv[2] || await downloadArtifact({ version, platform: 'win32', arch: 'x64', artifactName: 'electron' }))
const electron = unzip(zip), unused = new Set(electron.keys())
let bytes = 0

// Electron에 있는 파일은 빼고 나머지만 담는다. 내용이 다르면 설치 결과도 달라지므로 멈춘다.
const renamed = { [exe]: 'electron.exe', 'LICENSE.electron.txt': 'LICENSE' }
fs.rmSync(small, { recursive: true, force: true })
for (const f of fs.readdirSync(full, { recursive: true, withFileTypes: true })) {
  if (!f.isFile()) continue
  bytes += fs.statSync(path.join(f.parentPath, f.name)).size
  const from = path.join(f.parentPath, f.name), file = path.relative(full, from).split(path.sep).join('/'), same = renamed[file] || file
  if (!electron.has(same)) fs.cpSync(from, path.join(small, file))
  else if (file !== exe && !electron.get(same)().equals(fs.readFileSync(from))) throw new Error(`Electron의 파일과 달라요: ${file}`)
  unused.delete(same)
}

// 실행 파일은 이름과 아이콘만 다르다. 다른 자리만 잘라서 담는다.
const a = electron.get('electron.exe')(), b = fs.readFileSync(path.join(full, exe)), parts = []
for (let at = 0; at < b.length; at += 4096) {
  if (a.subarray(at, at + 4096).equals(b.subarray(at, at + 4096))) continue
  if (parts.at(-1)?.end !== at) parts.push({ at })
  parts.at(-1).end = Math.min(at + 4096, b.length)
}
if (a.length !== b.length || parts.reduce((n, p) => n + p.end - p.at, 0) > 2e6) throw new Error('실행 파일이 Electron과 너무 많이 달라요. icon.ico가 36KB보다 크면 이렇게 돼요.')
fs.mkdirSync(path.join(small, 'small'))
parts.forEach((p, i) => fs.writeFileSync(path.join(small, 'small', `${i}.bin`), b.subarray(p.at, p.end)))

const include = path.join(dist, 'small.nsh')
fs.writeFileSync(include, `!define ELECTRON_FILE "${name}"
!define ELECTRON_URL "${process.env.ELECTRON_URL || `https://github.com/electron/electron/releases/download/v${version}/${name}`}"
!define ELECTRON_SHA256 "${sha256(zip)}"
!define EXE_SHA256 "${sha256(b)}"
!undef ESTIMATED_SIZE
!define ESTIMATED_SIZE ${Math.round(bytes / 1024)}
!macro putParts
${parts.map((p, i) => `  !insertmacro putPart "${i}.bin" ${p.at} ${p.end - p.at}`).join('\n')}
!macroend
!macro deleteUnused
${[...unused].map(file => `  Delete "$INSTDIR\\${file.replaceAll('/', '\\')}"`).join('\n')}
!macroend
!include "\${PROJECT_DIR}/desktop/small.nsh"
`)
await builder.build({
  targets: builder.Platform.WINDOWS.createTarget('nsis', builder.Arch.x64), prepackaged: small, publish: 'never',
  config: { nsis: { ...pkg.build.nsis, include, artifactName: 'DualLens-Setup-${version}-small.${ext}', differentialPackage: false } }
})
