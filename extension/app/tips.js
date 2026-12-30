// 아이콘만 있는 버튼(.ico, .gone)과 답에 붙은 번호(.at)에 마우스를 올리거나 Tab으로 오면 이름을 띄운다. 이름은 버튼 안에 적힌 글자나 data-tip이다.
globalThis.dualLensTip ??= (() => {
  const tip = document.createElement('div'); tip.id = 'tips'; tip.hidden = true; tip.setAttribute('aria-hidden', 'true'); document.body.append(tip);
  let on = null, timer = 0;
  const hide = () => { clearTimeout(timer); on = null; tip.hidden = true; };
  // 버튼 아래 가운데에 띄우고, 자리가 없으면 위에 띄운다. 화면 밖으로는 나가지 않는다.
  const show = (b, words) => {
    if (!b.isConnected || !matchMedia('(hover:hover)').matches) return;
    clearTimeout(timer); on = b; tip.textContent = words || b.dataset.tip || b.textContent; tip.hidden = false;
    const r = b.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, low = r.bottom + 6 + h < innerHeight - 4;
    Object.assign(tip.style, { left: `${Math.max(6, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 6))}px`, top: `${low ? r.bottom + 6 : r.top - h - 6}px` });
  };
  const at = e => e.target.closest?.('.ico, .gone, .at');
  addEventListener('pointerover', e => { if (e.pointerType === 'touch') return; const b = at(e); if (b === on || (!b && on?.matches(':focus-visible'))) return; hide(); if (b) { on = b; timer = setTimeout(show, 200, b); } });
  addEventListener('focusin', e => { const b = at(e); if (b?.matches(':focus-visible')) show(b); });
  for (const n of ['focusout', 'pointerdown', 'blur']) addEventListener(n, hide);
  addEventListener('scroll', () => { if (on && !tip.hidden && on.matches(':focus-visible')) show(on, tip.textContent); else hide(); }, true); // Tab으로 온 버튼이 보이게 화면이 넘어가면 이름도 따라간다
  addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  return show;
})();
