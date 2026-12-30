// 렌즈와 PC의 Ambilens 사이를 잇는다. 아이콘을 누른 탭에만 들어갈 수 있고, 누르기 전에는 어떤 사이트도 읽지 못한다.
const HELPER = 'http://127.0.0.1:47317';
const OFF = 'PC의 Ambilens가 꺼져 있어요. 켠 뒤 다시 눌러 주세요.';
let token = null;

async function call(method, path, body, again = true) {
  token ??= (await chrome.storage.session.get('token')).token;
  const send = (m, p, b) => fetch(HELPER + p, { method: m, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(b ? { 'content-type': 'application/json' } : {}) }, body: b && JSON.stringify(b) }).catch(() => { throw new Error(OFF); });
  if (!token) {
    const r = await send('POST', '/api/hello', {}); if (!r.ok) throw new Error(OFF);
    token = (await r.json()).token; await chrome.storage.session.set({ token });
  }
  const r = await send(method, path, body);
  if (r.status === 401 && again) { token = null; await chrome.storage.session.remove('token'); return call(method, path, body, false); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || OFF);
  return d;
}

const show = open => chrome.storage.session.set({ open: { ...open, n: Date.now() } });

// Ambilens를 업데이트하면 이 폴더의 파일은 바뀌지만, 브라우저는 다시 읽기 전까지 앞의 것을 쓴다. 그래서 번호가 달라졌으면 스스로 다시 켠다(옆 패널의 app.js도 본다).
const renew = () => fetch(chrome.runtime.getURL('manifest.json')).then(r => r.json()).then(m => { if (m.version !== chrome.runtime.getManifest().version) chrome.runtime.reload(); }).catch(() => {});
// 렌즈도 화면과 같은 모양(look.css)을 쓴다. 글꼴 파일은 사이트에서 찾게 되므로 뺀다.
const look = fetch(chrome.runtime.getURL('app/look.css')).then(r => r.text()).then(t => t.replace(/@font-face\{[^}]*\}/g, ''));
chrome.action.onClicked.addListener(tab => {
  chrome.sidePanel?.open({ windowId: tab.windowId }).catch(() => {}); // 누른 순간에만 열 수 있어서 맨 먼저 부른다
  renew(); const target = { tabId: tab.id };
  Promise.all([look, chrome.storage.local.get('worn')]).then(([css, { worn }]) => chrome.scripting.executeScript({ target, func: (text, look) => { globalThis.dualLensStyle = text; globalThis.dualLensWorn = look; }, args: [css, worn || null] })).then(() => chrome.scripting.executeScript({ target, files: ['app/theme.js', 'app/icons.js', 'app/marks.js', 'app/ways.js', 'app/quick.js', 'lens.js'] }))
    .catch(() => show({ note: '브라우저가 이 화면에는 렌즈를 막아 두었어요. 캡처해서 질문에 붙여넣어 주세요.', to: 'new' }));
});

// 보이는 화면을 찍어 AI가 읽기 좋은 크기로 줄인다.
async function shoot(windowId) {
  const shot = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' }).catch(() => { throw new Error('화면을 찍지 못했어요. Ambilens 아이콘을 다시 누른 뒤 보내 주세요.'); });
  const bitmap = await createImageBitmap(await (await fetch(shot)).blob());
  const k = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height)), canvas = new OffscreenCanvas(Math.round(bitmap.width * k), Math.round(bitmap.height * k));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: .88 });
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok({ image: r.result }); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
}

const jobs = {
  shoot: (m, tab) => shoot(tab.windowId),
  pins: m => call('GET', `/api/threads?url=${encodeURIComponent(m.url)}`),
  home: m => call('GET', `/api/home?url=${encodeURIComponent(m.url)}`).then(r => { chrome.storage.local.set({ worn: r.look }); return r; }), // 테마는 적어 두었다가 다음에 바로 입힌다. 이 주소에 연결한 프로젝트와, 질문 칸에서 고를 수 있는 것
  choose: ({ pick }) => pick.develop ? call('POST', '/api/develop', { who: pick.develop }) : call('POST', '/api/ways', pick),
  // follow는 이어서 물을 주석이다. 그때는 방금 찍은 화면을 새 화면(shot)으로 함께 보낸다.
  save: async ({ note, follow, ask, work, preset }) => { const { thread } = follow ? await call('POST', '/api/thread/ask', { id: follow, text: note.text, work, preset, shot: note }) : await call('POST', '/api/threads', { ...note, ask, work, preset }); await show({ id: thread.id }); return { id: thread.id, turn: thread.turns.length - 1 }; },
  open: async m => { await show({ id: m.id }); return {}; },
  edit: async () => { await show({ to: 'presets' }); return {}; }, // 프리셋을 고치는 화면
};
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || !Object.hasOwn(jobs, m?.type)) return;
  if (['open', 'edit'].includes(m.type) || (m.type === 'save' && (m.ask || m.work))) chrome.sidePanel?.open({ windowId: sender.tab.windowId }).catch(() => {});
  jobs[m.type](m, sender.tab).then(reply, e => reply({ error: e.message }));
  return true;
});
