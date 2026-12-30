// Ambilens 윈도우 프로그램. 도우미를 안에서 돌리고, 단축키를 누르면 지금 보이는 화면 위에 질문 창을 띄운다.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, Menu, Tray, app, desktopCapturer, dialog, globalShortcut, ipcMain, nativeTheme, net, powerSaveBlocker, safeStorage, screen, session, shell } from 'electron';
import { HOME } from '../helper/config.js';
import { picture, read } from './eyes.js';
import * as seek from './seek.js';
import './parts.js';
import '../extension/app/marks.js';
import '../extension/app/theme.js';

const HERE = path.dirname(fileURLToPath(import.meta.url)), WIN = process.platform === 'win32';
const ICON = path.join(HERE, WIN ? 'icon.ico' : 'icon.png');
const KEYS = ['Control+Alt+Q', 'Control+Alt+X', 'Control+Alt+W']; // 처음 켤 때 비어 있는 것을 고른다
const LOGIN = { name: 'Dual Lens', args: ['--hidden'] };
const MOST = { width: 1180, height: 800 }; // 대시보드 창은 처음 크기가 가장 큰 크기다(app.css도 같다). 내용이 더 길면 판 안에서 넘긴다
const PANEL = { width: 700, height: 560 }, LEAST = 300, EDGE = 12; // 답 창은 답의 길이에 맞춰 LEAST에서 이 높이까지 커진다. 사용자가 크기를 바꾸면(config.panel) 그 높이까지다. EDGE는 화면 끝과의 사이
const DONE = { ready: '검토를 통과했어요. 보고 적용하세요.', split: '두 AI의 의견이 갈렸어요. 보고 정해 주세요.', unchecked: '개발은 끝났는데 검토를 못 했어요.', none: '고칠 것이 없다고 해요.', error: '개발을 끝내지 못했어요.' }; // 맡긴 일이 끝났을 때의 알림
const wait = ms => new Promise(r => setTimeout(r, ms));
const say = keys => keys.split('+').map(k => ({ Control: 'Ctrl', Super: 'Win' })[k] || k).join(' + ');

let helper = null, tray = null, bound = null, quitting = false;
let lens = null, front = null, busyUntil = 0, pressed = 0; // 화면 위 질문 창과, 그 창이 담고 있는 화면
let eyes = null, shots = 0; // 화면의 구성요소를 읽고 있는 작은 프로그램
let panel = null, board = null, told = null; // 답 창과 대시보드, 그리고 답 창에 있는 주석(id)과 그것을 물었을 때의 화면
let awake = null, news = ''; // 맡긴 일을 하는 동안 PC가 잠들지 않게 붙드는 것과, 마지막 알림을 누르면 열 화면

app.setPath('userData', path.join(HOME, 'window'));
app.setAppUserModelId('com.duallens.desktop');
const only = app.requestSingleInstanceLock(); // 이미 켜져 있으면 그쪽에 second-instance로 알려진다
if (process.argv.includes('--quit')) leave(); else if (only) app.whenReady().then(run); else app.exit(0);
app.on('second-instance', (_, argv) => { if (argv.includes('--quit')) setTimeout(() => app.quit(), 100); else if (helper) openBoard(); }); // 바로 끄면 부른 쪽이 대답을 못 받고 오래 기다린다
app.on('window-all-closed', () => {}); // 창을 다 닫아도 단축키를 기다린다
app.on('before-quit', e => { e.preventDefault(); if (quitting) return; quitting = true; Promise.resolve(helper?.stop()).finally(() => app.exit(0)); });

// 새 버전을 깔거나 지울 때 설치 파일이 --quit으로 부른다. 켜져 있던 프로그램이 꺼질 때까지 기다렸다가 함께 끝난다.
async function leave() { app.disableHardwareAcceleration(); for (let i = 0; i < 40 && !app.hasSingleInstanceLock(); i++) { await wait(200); app.requestSingleInstanceLock(); } await wait(500); app.exit(0); }

async function run() {
  Menu.setApplicationMenu(null);
  session.defaultSession.setSpellCheckerLanguages([]); // 맞춤법 사전을 내려받지 않는다
  session.defaultSession.setPermissionRequestHandler((_, what, ok) => ok(what === 'clipboard-sanitized-write'));
  helper = await import('../helper/server.js'); wear(dualLensLook(helper.config.look));
  const host = {
    hotkey: () => bound, bind, wear,
    fetch: (url, options) => net.fetch(url, options),
    lock: safeStorage.isEncryptionAvailable() ? { seal: s => safeStorage.encryptString(s).toString('base64'), open: s => safeStorage.decryptString(Buffer.from(s, 'base64')) } : null, // 노션 토큰을 이 윈도우 계정으로 잠근다
    pick: async (now, title) => { const r = await dialog.showOpenDialog(board, { title, defaultPath: now || undefined, properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; },
    reveal: dir => shell.openPath(dir),
    electron: app.isPackaged ? process.versions.electron : null, // 깔린 프로그램일 때만 업데이트한다
    found: v => { drawTray(); if (!BrowserWindow.getFocusedWindow()) tell(`${v} 버전이 나왔어요. 설정에서 업데이트하세요.`, '#settings'); },
    restart: () => { app.relaunch({ args: [...process.argv.slice(1).filter(a => !/^--(hidden|updated)$/.test(a)), '--updated'] }); app.quit(); },
    autostarts: () => (app.getLoginItemSettings(LOGIN).launchItems || []).some(i => i.name === LOGIN.name && i.enabled),
    autostart: on => app.setLoginItemSettings({ ...LOGIN, openAtLogin: on }),
    busy: on => { if (on) awake ??= powerSaveBlocker.start('prevent-app-suspension'); else if (awake != null) { powerSaveBlocker.stop(awake); awake = null; } },
    pointed: point, // 답이 화면의 한 곳을 짚었다
    point, // 답에 붙은 번호를 눌렀다
    finished: (t, turn) => { if (!BrowserWindow.getFocusedWindow()) tell(`${turn.work.name}: ${DONE[turn.work.state] || '맡긴 일이 끝났어요.'}`, `#t:${encodeURIComponent(t.id)}`); }, // 보고 있을 때는 알리지 않는다
  };
  for (;;) {
    try { await helper.start(host); break; } catch (e) {
      if (dialog.showMessageBoxSync({ type: 'error', icon: ICON, title: 'Ambilens', message: 'Ambilens를 켜지 못했어요', detail: e.message, buttons: ['다시', '종료'], cancelId: 1, noLink: true }) === 1) return app.exit(1);
    }
  }
  makeLens();
  tray = new Tray(ICON); tray.on('click', () => openBoard()); tray.on('balloon-click', () => openBoard(news));
  const { config } = helper;
  if (config.hotkey) bind(config.hotkey); else { config.hotkey = KEYS.find(bind); config.save(); }
  drawTray();
  if (!bound) tell('단축키를 다른 프로그램이 쓰고 있어요. 설정에서 바꿔 주세요.');
  // 예전 버전이 남긴 자동 시작은 이 프로그램으로 바꾼다.
  if (WIN) execFile('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', LOGIN.name], { windowsHide: true }, (e, out) => { if (!e && /dual-lens\.cmd/i.test(out)) host.autostart(true); });
  const after = updated(); if (after || !process.argv.includes('--hidden') || !helper.ready()) openBoard(after ? '#settings' : undefined);
}

// 업데이트한 뒤 여기까지 왔으면 새 버전이 잘 켜진 것이다. 결과를 알리고 받아 둔 것을 지운다(boot.js).
function updated() {
  if (!app.isPackaged) return ''; const dir = path.join(HERE, '..', '..', 'update'), file = path.join(dir, 'state.json'); let s; try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return ''; }
  if (!['trying', 'failed'].includes(s.phase)) return ''; if (s.error) helper.log(`업데이트: ${s.error}`); try { fs.rmSync(file, { force: true }); fs.rm(dir, { recursive: true, force: true }, () => {}); } catch { /* 다음에 켤 때 다시 지운다 */ }
  helper.after(s.phase === 'trying' ? { version: s.version } : { version: s.version, back: s.from }); return s.phase;
}

/* ---------- 단축키와 트레이 ---------- */

// 새 단축키를 먼저 잡아 보고, 잡히면 전에 쓰던 것을 놓는다.
function bind(keys) {
  if (keys === bound) return true;
  let ok = false; try { ok = globalShortcut.register(keys, press); } catch { /* 쓸 수 없는 조합 */ }
  if (ok) { if (bound) globalShortcut.unregister(bound); bound = keys; if (tray) drawTray(); }
  return ok;
}
// 길게 누르고 있으면 단축키가 계속 다시 들어온다. 그때마다 창이 켜졌다 꺼지지 않게, 바로 이어서 온 것은 넘긴다.
function press() { const held = Date.now() - pressed < 800; pressed = Date.now(); if (!held) ask(); }
function drawTray() {
  tray.setToolTip(`Ambilens${bound ? `  ${say(bound)}` : ''}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: bound ? `묻기\t${say(bound)}` : '묻기', click: () => wait(250).then(ask) }, // 메뉴가 사라진 뒤에 찍는다
    { label: '대시보드', click: () => openBoard() }, { label: '설정', click: () => openBoard('#settings') }, ...(helper.update()?.next ? [{ label: '업데이트', click: () => openBoard('#settings') }] : []), { type: 'separator' }, { label: '종료', click: quit },
  ]));
}
function tell(content, at = '') { news = at; if (WIN) tray.displayBalloon({ title: 'Ambilens', content }); }
function quit() { if (awake == null || dialog.showMessageBoxSync({ type: 'question', icon: ICON, title: 'Ambilens', message: '맡긴 일을 하고 있어요', detail: '종료하면 하던 일을 멈춰요. 원본은 그대로예요.', buttons: ['종료', '취소'], defaultId: 1, cancelId: 1, noLink: true }) === 0) app.quit(); }

/* ---------- 화면 위 질문 창 ---------- */

// 도구 창(toolbar)으로 만들어야 크롬과 엣지가 화면이 가려졌다고 여겨 멈추지 않는다. 멈추면 페이지의 버튼과 글을 읽을 수 없다.
function makeLens() {
  lens = new BrowserWindow({ ...(WIN && { type: 'toolbar' }), show: false, frame: false, thickFrame: false, roundedCorners: false, hasShadow: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, backgroundColor: ground(), icon: ICON, webPreferences: { preload: path.join(HERE, 'preload.cjs'), backgroundThrottling: false, spellcheck: false } });
  lens.setAlwaysOnTop(true, 'screen-saver');
  lens.on('close', e => { if (!quitting) { e.preventDefault(); shut(); } });
  lens.webContents.on('render-process-gone', () => { if (!quitting) { lens.destroy(); front = null; makeLens(); } });
  lens.loadFile(path.join(HERE, 'lens.html'));
}

// 마우스가 있는 모니터를 한 번 읽어 질문 창에 깐다. 단축키를 누르기 전에는 화면을 읽지 않는다.
async function ask() {
  if (lens.isVisible()) return shut();
  if (Date.now() < busyUntil) return;
  if (!helper.ready()) return openBoard();
  busyUntil = Date.now() + 2500; const panelWas = !!panel?.isVisible(), rang = seek.hide();
  try {
    if (panelWas) { if (WIN) panel.setContentProtection(true); panel.hide(); }
    if (panelWas || rang) await wait(90); // 답 창과 번호가 그림에 찍히지 않게 한다
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), mode = helper.config.mode === 'capture' ? 'capture' : 'dynamic', seen = look(display, mode === 'dynamic'), shot = await picture(display);
    front = { display, panelWas, title: frontTitle(), seen: Object.assign(seen, { small: shot.resize({ width: seek.SMALL }) }), follow: panelWas && helper.idle(told.id) ? told.id : null }; // 답 창을 띄워 둔 채로 눌렀으면 그 답에 이어서 물을 수 있다
    lens.setBounds(display.bounds); lens.webContents.send('shot', shot.toJPEG(94), mode, helper.picks(), !!front.follow);
  } catch (e) {
    helper.log(e.stack); eyes?.stop(); front = null; busyUntil = 0; tell('화면을 읽지 못했어요. 한 번 더 눌러 주세요.'); if (panelWas) backPanel();
  }
}
// 화면에 보이는 버튼과 글을 읽어서 나오는 대로 질문 창에 넘긴다. 캡처 모드에서는 창 목록만 적어 두고 기다린다. 읽지 못하면 질문 창은 그림만으로 쓴다.
// 돌려주는 것에는 그때 떠 있던 창들의 자리와 제목(windows)이 적힌다. 나중에 답이 짚은 자리를 다시 찾을 때 쓴다.
function look(display, now) {
  eyes?.stop(); const from = { id: ++shots, scale: display.scaleFactor }, seen = { windows: null }, pass = lines => {
    if (!seen.windows && lines[0]?.startsWith('{"size"')) try { seen.windows = JSON.parse(lines[0]).windows; } catch { /* 없으면 없는 대로 쓴다 */ }
    if (!lens.isDestroyed()) lens.webContents.send('parts', from, lines);
  };
  pass([]); // 빈 것을 먼저 보내서, 앞 화면에서 읽은 것이 새 그림 위에 남지 않게 한다
  eyes = read(display, lens, pass, { wait: !now, fail: e => helper.log(`화면의 버튼과 글을 읽지 못함: ${e.message}`) }); return seen;
}
// 맨 앞에 있던 창의 이름. 늦게 올 때도 있어서 기다리지 않고 질문 창부터 띄운다.
function frontTitle() {
  const number = id => id.split(':')[1], ours = BrowserWindow.getAllWindows().map(w => number(w.getMediaSourceId()));
  const names = desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } }).then(all => all.find(w => w.name && !dualLensInner(w.name) && !ours.includes(number(w.id)))?.name || '', () => ''); // 앞에 있는 창부터 온다
  return Promise.race([names, wait(3000).then(() => '')]);
}
// 감췄던 답 창을 다시 보인다. 새 질문일 때는 앞 질문의 답이 비치지 않게 투명하게 띄웠다가, 새 내용이 그려진 뒤에 보이게 한다.
function backPanel(fresh) {
  if (!panel) return;
  panel.setContentProtection(false); if (fresh) { panel.setOpacity(0); setTimeout(() => panel?.setOpacity(1), 200); }
  unveil(panel, 'showInactive');
}
function shut() { lens.hide(); eyes?.stop(); if (front?.panelWas) backPanel(); front = null; }
// 가린 곳이 있는데 그 글이 제목에도 있는지 알 수 없을 때는 프로그램 이름만 보낸다. 대화 상대의 이름만 적힌 제목도 있어서, 나눌 수 없으면 비운다.
const bare = title => { const all = title.split(/\s[-–—|]\s/); return all.length > 1 ? all.at(-1).trim() : ''; };

ipcMain.handle('lens', async (e, m) => {
  if (e.sender !== lens.webContents || !front) return {};
  if (m.do === 'close') shut();
  if (m.do === 'mode') { helper.config.mode = m.mode === 'capture' ? 'capture' : 'dynamic'; helper.config.save(); if (helper.config.mode === 'dynamic') eyes?.at(m); }
  if (m.do === 'point') eyes?.at(m);
  if (m.do === 'presets') { shut(); openBoard('#presets'); }
  if (m.do === 'choose') return helper.pick(m).catch(x => ({ error: x.message })); // AI마다 답하는 방법이나 개발 맡길 쪽
  if (m.do === 'ready') { // 감춰 둔 동안의 옛 그림이 비치지 않게 투명하게 띄우고, 새 그림이 나오면(늦어도 0.2초 뒤) 보이게 한다
    busyUntil = 0; lens.setOpacity(0); lens.show(); lens.setBounds(front.display.bounds); lens.focus(); // 배율이 다른 모니터로 옮기면 크기를 한 번 더 맞춰야 한다
    setTimeout(() => { if (!lens.isDestroyed()) lens.setOpacity(1); }, 200);
  }
  if (m.do === 'drawn') lens.setOpacity(1);
  if (m.do === 'note') {
    try {
      const { display, title, seen, follow } = front, work = !!m.work && helper.config.projects.length > 0, go = { text: m.text, preset: m.preset, ask: m.ask, work, project: m.project };
      const shot = { kind: 'screen', title: m.hidden ? m.title ?? bare(await title) : m.title || await title, image: m.image, details: m.details, things: m.things, hidden: m.hidden, pageText: m.nearby, target: { marked: m.count > 0, count: m.count, label: m.label, text: m.about } };
      const { id } = m.follow && follow && (m.ask || work) ? await helper.follow({ id: follow, ...go, shot }) : await helper.note({ ...shot, ...go });
      if (m.ask || m.work) { lens.hide(); eyes?.stop(); front = null; if (m.ask || work) answers(id, display, m.near, seen); else { openBoard('#settings'); tell('주석은 저장해 뒀어요. 프로젝트를 연결한 뒤 그 주석에서 맡기세요.', `#t:${encodeURIComponent(id)}`); } } // 연결한 프로젝트가 없으면 저장해 두고 설정을 연다
      return { id };
    } catch (x) { if (!x.friendly) helper.log(x.stack); return { error: x.friendly ? x.message : '저장하지 못했어요. 저장 폴더를 확인해 주세요.' }; }
  }
  return {};
});

/* ---------- 답 창과 대시보드. 둘 다 도우미가 내보내는 같은 화면이다 ---------- */

// 테마의 바탕색과, 맨 위에 얹히는 윈도우 창 버튼의 색. 설정에서 테마나 밝기를 바꾸면 모든 창이 따라간다. 자동이면 윈도우를 따라간다.
const ground = () => dualLensThemes[dualLensLook(helper.config.look).theme][nativeTheme.shouldUseDarkColors ? 2 : 1];
const buttons = () => ({ color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#f0f0f0' : '#1c1c1c', height: 32 });
function dress() { for (const w of [lens, panel, board]) if (w && !w.isDestroyed()) w.setBackgroundColor(ground()); board?.setTitleBarOverlay?.(buttons()); }
const wear = ({ mode }) => { const to = mode === 'auto' ? 'system' : mode; if (nativeTheme.themeSource !== to) nativeTheme.themeSource = to; dress(); };
nativeTheme.on('updated', () => { if (helper) dress(); });

function page(options) {
  const local = url => url.startsWith(helper.address), w = new BrowserWindow({ show: false, icon: ICON, backgroundColor: ground(), webPreferences: { spellcheck: false }, ...options });
  w.webContents.setWindowOpenHandler(({ url }) => { if (local(url)) { openBoard(new URL(url).hash); if (w === panel) panel.close(); } else if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', (e, url) => { if (!local(url)) e.preventDefault(); });
  return w;
}

// 다 그려지면 보여 준다. 그래픽 문제로 그 신호가 오지 않아도 3초 뒤에는 띄운다.
function appear(w, how) {
  let done = false; const go = () => { if (done || w.isDestroyed()) return; done = true; unveil(w, how); };
  w.once('ready-to-show', go); setTimeout(go, 3000);
}
// 그래픽 가속이 없는 PC에서는 숨어 있을 때 그린 부분이 까맣게 남을 수 있어서, 띄운 뒤 한 번 더 그린다.
function unveil(w, how) { w[how](); setTimeout(() => { if (!w.isDestroyed()) w.webContents.invalidate(); }, 150); }

// 표시한 곳을 가리지 않는 자리와 크기. 옆이 조금 좁으면 폭을 줄여서라도 옆에 두고, 그래도 안 되면 표시한 곳에서 먼 구석에 둔다.
function beside(m, a, want) {
  const gap = 16, edge = EDGE, height = Math.min(want.height, a.height - edge * 2), most = Math.min(want.width, a.width - edge * 2), at = (x, y, width) => ({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) });
  if (m) {
    const right = a.x + a.width - edge - (m.x + m.w + gap), left = m.x - gap - (a.x + edge), y = Math.min(Math.max(a.y + edge, m.y - 60), a.y + a.height - height - edge);
    if (right >= Math.min(most, 480) && (right >= left || right >= most)) return at(m.x + m.w + gap, y, Math.min(most, right));
    if (left >= Math.min(most, 480)) { const w = Math.min(most, left); return at(m.x - gap - w, y, w); }
  }
  const low = m && m.y + m.h / 2 > a.y + a.height / 2, far = m && m.x + m.w / 2 > a.x + a.width / 2;
  return at(far ? a.x + edge : a.x + a.width - most - edge, low ? a.y + edge : a.y + a.height - height - edge, most);
}
// seen은 물었을 때의 화면이다. 같은 주석에 이어서 물었으면(same) 답 창은 그 주석을 이미 보이고 있다. 새로 표시한 곳을 가리지만 않으면 있던 자리에 그대로 둔다.
function answers(id, display, near, seen) {
  const { config } = helper, fresh = !panel, same = !fresh && told.id === id, b = panel?.getBounds(), m = near && { ...near, x: near.x + display.bounds.x, y: near.y + display.bounds.y };
  const stay = same && screen.getDisplayMatching(b).id === display.id && (!m || b.x >= m.x + m.w || b.x + b.width <= m.x || b.y >= m.y + m.h || b.y + b.height <= m.y);
  if (fresh) {
    panel = page({ frame: false, skipTaskbar: true, minWidth: 380, minHeight: LEAST, maximizable: false, fullscreenable: false });
    panel.setAlwaysOnTop(true, 'floating');
    panel.webContents.on('content-bounds-updated', (e, { height }) => { e.preventDefault(); fit(height); }); // 답 창의 화면이 원하는 높이를 알려 준 것(app.js)
    panel.on('will-resize', () => { told.from ??= panel.getBounds().height; }); // 사용자가 끌어서 크기를 바꾸는 중
    panel.on('resized', () => { const [width, height] = panel.getSize(), most = config.panel?.height || PANEL.height; told.sized ||= height !== told.from; told.from = null; config.panel = { width, height: told.sized ? height : most }; config.save(); if (!told.sized) fit(told.want); }); // 너비만 바꿨으면 높이는 앞으로도 답의 길이를 따라간다
    panel.on('will-move', () => { told.fixed = true; told.top = null; });
    panel.on('closed', () => { panel = null; seek.hide(true); });
  }
  told = { ...(stay && told), id, display, seen }; if (!stay) { const to = beside(m, display.workArea, { width: config.panel?.width || PANEL.width, height: LEAST }); told.top = to.y; panel.setBounds(to); }
  if (!same) panel.loadURL(`${helper.address}?panel#t:${encodeURIComponent(id)}`);
  if (fresh) appear(panel, 'showInactive'); else backPanel(!same); // 하던 일에서 커서를 빼앗지 않는다
}
// 답 창은 답의 길이에 맞춰 커지고 줄어든다. 아래가 모자라면 위로 올라갔다가, 줄어들면 있던 높이(top)로 돌아온다. 사용자가 크기를 바꿨으면(sized) 그대로 둔다.
function fit(height) {
  told.want = height; if (!panel || told.sized || told.from) return; const b = panel.getBounds(), { workArea: a } = screen.getDisplayMatching(b), h = Math.round(Math.min(Math.max(LEAST, height + b.height - panel.getContentBounds().height), helper.config.panel?.height || PANEL.height, a.height - EDGE * 2));
  if (h !== b.height) panel.setBounds({ ...b, height: h, y: Math.max(a.y + EDGE, Math.min(told.top ?? b.y, a.y + a.height - EDGE - h)) });
}
// 번호를 띄울 자리(taken)를 답 창이 가리고 있으면, 어느 자리도 가리지 않는 가까운 곳으로 비켜난다. 사용자가 옮겨 두었거나 답 창에서 글을 쓰고 있으면 번호를 눌렀을 때만(asked) 옮긴다.
function dodge(taken, asked) {
  if (!panel || (!asked && (told.fixed || panel.isFocused()))) return;
  const b = panel.getBounds(), { workArea: a } = told.display, xs = [a.x + EDGE, a.x + a.width - b.width - EDGE], ys = [a.y + EDGE, a.y + a.height - b.height - EDGE], far = p => Math.hypot(p.x - b.x, p.y - b.y);
  const to = dualLensSpot([{ x: b.x, y: b.y }, ...[...xs.flatMap(x => [b.y, ...ys].map(y => ({ x, y }))), ...ys.map(y => ({ x: b.x, y }))].sort((p, q) => far(p) - far(q))], b.width, b.height, taken);
  if (to.x !== b.x || to.y !== b.y) { told.top = to.y; panel.setBounds({ ...b, ...to }); }
}
// 답 창에 있는 답이 짚은 자리를 화면 위에 번호로 띄운다. n은 답에서 누른 번호다. 앞에서 찍은 화면을 짚은 답이면, 그때의 창 목록과 그림은 남아 있지 않다.
async function point(t, turn, n) {
  const display = panel && told.id === t.id && screen.getAllDisplays().find(d => d.id === told.display.id); if (!display || front || Date.now() < busyUntil || (!n && turn !== t.turns.at(-1))) return false;
  try { const { things, last } = helper.shown(t, turn); return await seek.show({ key: `${t.id} ${t.turns.indexOf(turn)}`, points: turn.points, display, panel, clear: dodge, old: { things, ...(last && told.seen) } }, n); } catch (e) { helper.log(e.stack); return false; }
}

function openBoard(hash = '') {
  if (board) { if (hash) board.loadURL(helper.address + hash); if (board.isMinimized()) board.restore(); board.show(); board.focus(); return; }
  const { config } = helper, b = config.board, on = b && screen.getAllDisplays().map(d => d.workArea).find(a => b.x + 100 < a.x + a.width && b.x + b.width - 100 > a.x && b.y + 40 < a.y + a.height && b.y >= a.y - 8);
  const room = on || screen.getPrimaryDisplay().workArea, side = k => Math.min(MOST[k], room[k], on ? b[k] : Infinity); // 지난번 자리가 아직 화면 안이면 거기에 연다
  board = page({ width: side('width'), height: side('height'), ...(on && { x: b.x, y: b.y }), minWidth: 380, minHeight: 480, maxWidth: MOST.width, maxHeight: MOST.height, maximizable: false, fullscreenable: false, titleBarStyle: 'hidden', titleBarOverlay: buttons() });
  board.on('close', () => { config.board = board.getNormalBounds(); if (!config.told && helper.ready() && bound) { config.told = true; tell(`창을 닫아도 계속 켜져 있어요. 단축키: ${say(bound)}`); } config.save(); });
  board.on('closed', () => { board = null; });
  appear(board, 'show'); board.loadURL(helper.address + hash);
}
