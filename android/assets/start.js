// PC에 닿기 전에 앱이 스스로 보이는 화면. 연결되면 PC가 주는 화면으로 바뀐다.
const LENS = location.search === '?lens', APP = phoneApp;
const camera = ['image', '카메라', () => APP.camera(), 'go'], close = ['close', '닫기', () => APP.close()], again = ['retry', '다시', () => APP.retry()], app = ['board', '열기', () => APP.open(''), 'go'];
const SAY = {
  wait: ['PC와 연결하는 중이에요', '', LENS && close],
  none: ['PC와 연결하기', 'PC의 Ambilens에서 설정을 열고, 휴대폰의 QR을 띄우세요. 이 휴대폰의 카메라로 찍고 연결을 누르면 돼요.', LENS ? close : null, LENS ? app : camera],
  off: ['PC와 연결하지 못했어요', 'PC가 켜져 있고 Ambilens가 실행 중인지, 휴대폰이 같은 와이파이에 있는지 확인해 주세요. 밖에서는 PC와 휴대폰에 모두 Tailscale이 켜져 있어야 해요.', LENS && close, [...again, 'go']],
  cut: ['연결이 해제됐어요', 'PC에서 이 휴대폰의 연결을 해제했어요. PC의 Ambilens 설정에서 휴대폰의 QR을 새로 띄워 찍어 주세요.', LENS ? close : again, LENS ? app : camera],
  ask: ['이 PC와 연결할까요?', '내 PC의 Ambilens에서 띄운 QR을 찍었을 때만 연결하세요. 연결하면 물어보는 화면이 그 PC로 가요.', ['close', '취소', () => { APP.retry(); }], ['link', '연결', () => APP.agree(), 'go']],
  fail: ['연결하지 못했어요', '', ['retry', '다시', () => APP.agree()], camera],
};
function draw() {
  const what = location.hash.slice(1), [title, text, ...keys] = SAY[what] || SAY.wait, make = (tag, words, look) => { const e = document.createElement(tag); e.textContent = words; if (look) e.className = look; return e; };
  const acts = make('div', '', 'acts'); for (const [pic, name, run, look = ''] of keys.filter(Boolean)) { const b = make('button', '', `btn ${look}`), s = make('span', name); b.type = 'button'; b.append(dualLensIcon(pic), s); b.onclick = run; acts.append(b); }
  document.querySelector('#say').replaceChildren(...[make('h1', title), (text || what === 'fail') && make('p', text || APP.detail()), what === 'ask' && make('p', APP.detail().replace(/:\d+$/, ''), 'path'), keys.some(Boolean) && acts].filter(Boolean));
}
document.body.classList.toggle('lens', LENS); document.querySelector('#say').className = LENS ? 'sheet' : 'glass'; addEventListener('hashchange', draw); draw(); document.body.dataset.on = '';
if (!LENS) { // PC의 화면과 같은 그림이 뒤에서 움직인다
  const say = document.querySelector('#say'), [ground, haze, front] = document.querySelectorAll('canvas'), look = dualLensWorn, eye = matchMedia('(prefers-color-scheme:dark)');
  const play = dualScenes.start({ ground, haze, front, theme: look.theme, night: document.documentElement.hasAttribute('data-night'), still: !look.moves, band: () => Math.max(80, say.getBoundingClientRect().top), panes: () => [say] });
  new ResizeObserver(() => play.layout()).observe(say); eye.addEventListener('change', () => play.set({ night: dualLensWear(document.documentElement, look) }));
}
