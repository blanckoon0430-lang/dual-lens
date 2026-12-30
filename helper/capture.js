// 휴대폰에서 주소만 보내면, PC에 있는 엣지나 크롬이 보이지 않게 그 화면을 휴대폰 폭으로 찍어 준다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const WIDTH = 412, HEIGHT = 915, TALLEST = 6000;
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fail = message => Object.assign(new Error(message), { friendly: true });

export function browserPaths(env = process.env) {
  if (env.DUAL_LENS_BROWSER) return [env.DUAL_LENS_BROWSER];
  const roots = [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean);
  return ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe'].flatMap(p => roots.map(r => path.win32.join(r, p)));
}

async function connect(url) {
  const ws = new WebSocket(url), waiting = new Map(), listeners = new Set(); let id = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(fail('PC 브라우저에 연결하지 못했어요.')); });
  ws.onmessage = e => { const m = JSON.parse(e.data); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); } else listeners.forEach(l => l(m)); };
  ws.onclose = () => { for (const w of waiting.values()) w.no(fail('PC 브라우저가 닫혔어요.')); waiting.clear(); };
  return { close: () => ws.close(), on: l => listeners.add(l), send: (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); }) };
}

export async function capture(address) {
  let url; const near = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[|[^/:]+\.local\b)/i.test(address); // 개발 중인 내 서버는 http인 경우가 많다
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(address) ? address : `${near ? 'http' : 'https'}://${address}`); } catch { throw fail('주소를 다시 확인해 주세요.'); }
  if (!/^https?:$/.test(url.protocol)) throw fail('http나 https로 시작하는 주소만 열 수 있어요.');
  const exe = browserPaths().find(p => fs.existsSync(p));
  if (!exe) throw fail('PC에서 엣지나 크롬을 찾지 못했어요.');

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dual-lens-view-')); // 내 로그인이 없는 빈 브라우저로 연다
  const child = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars', '--mute-audio', ...(process.env.DUAL_LENS_BROWSER_ARGS || '').split(' ').filter(Boolean), 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let died = false; child.on('error', () => { died = true; }); child.on('exit', () => { died = true; });
  let cdp;
  try {
    const portFile = path.join(profile, 'DevToolsActivePort'); let lines = [];
    for (let i = 0; i < 150 && lines.length < 2; i++) { if (died) throw fail('PC 브라우저를 켜지 못했어요.'); await sleep(100); try { lines = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/); } catch { /* 아직 준비 중 */ } }
    if (lines.length < 2) throw fail('PC 브라우저가 응답하지 않아요.');
    cdp = await connect(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const page = (m, p) => cdp.send(m, p, sessionId);
    let loaded; const load = new Promise(r => { loaded = r; });
    cdp.on(m => { if (m.sessionId !== sessionId) return; if (m.method === 'Page.loadEventFired') loaded(); if (m.method === 'Page.javascriptDialogOpening') page('Page.handleJavaScriptDialog', { accept: false }).catch(() => {}); });
    await page('Page.enable');
    await page('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 2, mobile: true });
    await page('Emulation.setUserAgentOverride', { userAgent: UA, platform: 'Android', userAgentMetadata: { platform: 'Android', platformVersion: '10', architecture: '', model: 'K', mobile: true, brands: [{ brand: 'Chromium', version: '143' }] } });
    const nav = await page('Page.navigate', { url: url.href });
    if (nav.errorText) throw fail('그 주소를 열지 못했어요. 주소가 맞는지, PC에서 열리는 곳인지 확인해 주세요.');
    await Promise.race([load, sleep(15000)]);
    const value = async expression => (await page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
    // 스크롤해야 나타나는 그림을 불러온 뒤 맨 위로 돌아온다.
    await value(`(async()=>{for(let y=0;y<Math.min(document.documentElement.scrollHeight,${TALLEST});y+=${HEIGHT}){scrollTo(0,y);await new Promise(r=>setTimeout(r,120))}scrollTo(0,0);await new Promise(r=>setTimeout(r,500))})()`);
    const info = await value(`({url:location.href,title:document.title,text:(document.body?.innerText||'').slice(0,8000),width:Math.max(innerWidth,document.documentElement.scrollWidth),height:Math.max(document.documentElement.scrollHeight,document.body?.scrollHeight||0)})`);
    // 휴대폰용으로 만들지 않은 사이트는 더 넓게 그려진다. 오른쪽이 잘리지 않게 그 폭 그대로 찍는다.
    const width = Math.min(Math.max(info.width || WIDTH, WIDTH), 1600), height = Math.min(Math.max(info.height || HEIGHT, HEIGHT), TALLEST);
    const shot = await page('Page.captureScreenshot', { format: 'jpeg', quality: 82, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: Math.min(1, 620 / width) } });
    return { url: info.url, title: info.title, pageText: info.text, image: `data:image/jpeg;base64,${shot.data}` };
  } finally {
    try { await Promise.race([cdp?.send('Browser.close'), sleep(1500)]); } catch { /* 이미 닫힘 */ }
    cdp?.close(); if (!died) child.kill();
    fs.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }, () => {});
  }
}
