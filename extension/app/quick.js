// 질문 칸 위의 프리셋 버튼과, 질문 창 안에서 쓰는 단축키. 대시보드, 휴대폰, PC의 질문 창, 브라우저 확장이 함께 쓴다.

// 누른 글쇠를 'Alt+2'처럼 적는다. 한글 자판이나 Alt를 함께 눌러도 같은 글쇠로 읽히도록 글자가 아니라 자리(code)로 읽는다. 아직 Ctrl이나 Alt만 누르고 있으면 끝이 +이다. 쓸 수 있는 것인지는 도우미가 가린다(helper/keys.js).
globalThis.dualLensKey ??= e => {
  const c = e.code, last = /^(?:Key|Digit)(\w)$/.exec(c)?.[1] || (/^(F\d{1,2}|Space|Tab)$/.test(c) ? c : '');
  return [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super', last].filter(x => x !== false).join('+');
};
globalThis.dualLensSay ??= keys => keys.split('+').map(k => ({ Control: 'Ctrl', Super: 'Win' })[k] || k).join(' ').trim(); // 사람이 읽는 이름

// 누르면 프리셋에 정해 둔 질문으로 바로 묻는다. 적어 둔 글이 있으면 함께 간다. run은 프리셋의 이름을 받고, edit은 고치는 화면을 연다.
globalThis.dualLensQuick ??= (run, edit) => {
  const el = document.createElement('div'), row = document.createElement('div'); el.className = 'quick'; el.setAttribute('role', 'group'); el.setAttribute('aria-label', '프리셋'); let list = [], keys = [], seen = '';
  const make = (look, icon, name, go) => { const b = document.createElement('button'), s = document.createElement('span'); b.type = 'button'; b.className = look; s.textContent = name; b.append(dualLensIcon(icon), s); b.addEventListener('click', go); return b; };
  const wide = text => [...text].reduce((n, c) => n + (/[\u0000-\u00ff]/.test(c) ? .58 : 1), 0); // 글자 크기를 1로 본 너비
  const set = next => {
    const now = JSON.stringify(next); if (now === seen) return; seen = now; list = next || []; el.hidden = !list.length;
    const hint = p => p.key && p.key.split('+').length < 3 ? dualLensSay(p.key) : '', most = f => Math.max(0, ...list.map(f)); // 세 글쇠를 함께 누르는 긴 단축키까지 적으면 다른 버튼도 함께 넓어져서, 그런 것은 마우스를 올렸을 때만 알린다
    el.style.setProperty('--name', most(p => wide(p.name))); el.style.setProperty('--most', most(p => wide(p.name) + (hint(p) ? wide(hint(p)) * .86 + .43 : 0))); // 나란한 버튼의 너비를 가장 긴 것에 맞춘다
    keys = list.map(p => { const b = make('btn', p.icon || 'spark', p.name, () => run(p.name)); if (hint(p)) { const k = document.createElement('kbd'); k.textContent = hint(p); b.append(k); } b.title = p.key && !hint(p) ? `${dualLensSay(p.key)}\n${p.text}` : p.text; return b; });
    row.replaceChildren(...keys);
  };
  // 단축키에 맞는 프리셋의 버튼을 누른다. 맞는 것이 있었으면 true
  const at = pressed => list.findIndex(p => p.key && p.key === pressed), press = pressed => { const i = at(pressed); if (i >= 0) keys[i].click(); return i >= 0; };
  // 휴대폰에서는 줄을 다 쓴다. 여러 줄이 되면 줄마다 개수가 고르게 나눈다
  new ResizeObserver(() => { const n = keys.length, fit = Math.max(1, Math.floor((row.clientWidth + 6) / (parseFloat(el.style.getPropertyValue('--name')) * 14 + 40))); row.style.setProperty('--cols', Math.ceil(n / Math.ceil(n / fit)) || 1); }).observe(row);
  const change = make('btn ico', 'edit', '편집', edit); change.dataset.tip = '프리셋 편집'; el.append(change, row); el.hidden = true;
  return { el, set, press, has: pressed => at(pressed) >= 0, busy: on => { for (const b of [change, ...keys]) b.disabled = on; } };
};
