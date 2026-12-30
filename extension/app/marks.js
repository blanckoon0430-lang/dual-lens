// 그림 위에 표시를 찍고, 표시를 그려 넣은 그림을 만든다. PC의 질문 창과 갤럭시 앱이 함께 쓰고, 두 AI가 짚은 자리는 대시보드와 PC 화면 위에도 그린다.
// 표시의 자리는 그림 왼쪽 위에서 잰 화면 크기(px)다. layer는 그림과 왼쪽 위가 같은 빈 칸이다.
// 테두리, 번호, 지우는 버튼(×)은 모두 표시한 곳 바깥에 둔다. 표의 한 칸처럼 작은 것을 표시해도 안이 보인다. ×는 끌고 있는 동안에는 숨긴다.
// 표시(노란 테두리)는 물어볼 곳이고, 가린 곳(veil)은 보내지 않을 곳이라 보낼 그림에 어둡게 칠한다. 두 AI가 답에서 짚은 자리(spot)는 화면의 톤으로 그린다.

// 여러 자리(spots) 가운데 taken을 하나도 가리지 않는 첫 자리를 고른다. 빈자리가 없으면 적게 가리는 자리를 고른다.
globalThis.dualLensSpot ??= (spots, w, h, taken) => {
  let best = spots[0], least = Infinity;
  for (const p of spots) {
    const hides = taken.reduce((sum, o) => sum + Math.max(0, Math.min(p.x + w, o.x + o.w) - Math.max(p.x, o.x)) * Math.max(0, Math.min(p.y + h, o.y + o.h) - Math.max(p.y, o.y)), 0), rough = hides && Math.ceil(hides / (w * h) * 10);
    if (rough < least) { best = p; least = rough; } if (!least) break;
  }
  return best;
};
// 번호나 지우는 버튼(지름 26px)을 달 모서리. 위쪽부터 보고, 다른 표시나 버튼을 가리면 다른 모서리로 간다. 그림(all) 끝에서는 안으로 들인다. level이면 모서리보다 바로 옆을 먼저 본다.
globalThis.dualLensBadge ??= (m, all, taken, right, level) => {
  const inside = (v, most) => Math.min(Math.max(0, v), most - 26), at = (r, y) => ({ x: inside(r ? m.x + m.w : m.x - 26, all.w), y: inside(y, all.h) }), sides = [right, !right];
  return dualLensSpot([...(level ? sides.map(r => at(r, m.y + m.h / 2 - 13)) : []), ...sides.flatMap(r => [at(r, m.y - 26), at(r, m.y + m.h)])], 26, 26, taken);
};
// 표시한 곳에 두른 테두리의 자리. 그림 끝에서는 안으로 들여서 테두리가 늘 보인다.
globalThis.dualLensEdge ??= (m, all, edge) => { const x = Math.max(0, m.x - edge), y = Math.max(0, m.y - edge); return { x, y, w: Math.min(all.w, m.x + m.w + edge) - x, h: Math.min(all.h, m.y + m.h + edge) - y }; };
// 두 AI에게 보낼 그림에 같은 테두리를 그린다. 굵기는 n의 두 배다.
globalThis.dualLensFrame ??= (g, m, n) => {
  const r = dualLensEdge(m, { w: g.canvas.width, h: g.canvas.height }, n * 2), line = (width, color) => { g.lineWidth = width; g.strokeStyle = color; g.strokeRect(r.x + n, r.y + n, r.w - n * 2, r.h - n * 2); };
  line(n * 2, '#111'); line(n, '#ffe600');
};
// 보낼 그림에서 가린 곳을 칠한다. 넉넉하면 가렸다고 적는다. 두 AI에게는 "어둡게 칠한 곳"이라고 알려 준다(helper/prompt.js).
globalThis.dualLensVeil ??= (g, m) => {
  g.fillStyle = '#1d2b33'; g.fillRect(m.x - 1, m.y - 1, m.w + 2, m.h + 2); g.lineWidth = Math.max(1, g.canvas.width * .0012); g.strokeStyle = '#7d929d'; g.strokeRect(m.x, m.y, m.w, m.h);
  const size = Math.min(m.h * .5, m.w * .3, g.canvas.width * .02); if (size > 9) { g.fillStyle = '#b9c8d0'; g.font = `600 ${size}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('가림', m.x + m.w / 2, m.y + m.h / 2); }
};
// 표시, 가린 곳, 붙인 그림을 지우는 동그란 버튼
globalThis.dualLensGone ??= (name, run) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'gone'; b.dataset.tip = '지우기'; b.setAttribute('aria-label', name); b.append(dualLensIcon('close')); b.addEventListener('click', run); return b; };
// 가린 곳들을 화면에 그린다. pic은 그림의 크기, taken은 피할 자리이고, 끌고 있는 동안에는 지우는 버튼을 달지 않는다(gone이 없다).
// 안이 보이지 않아도 되니, 넉넉하면 지우는 버튼을 안에, 아니면 바로 옆에 둔다. 바짝 붙은 줄을 이어서 가려도 버튼끼리 겹치지 않고 제 줄 곁에 놓인다. 다른 가린 곳은 가운데만 보이면 된다.
globalThis.dualLensVeils ??= (list, pic, gone, taken = []) => {
  taken = [...taken, ...list.map(m => ({ x: m.x + m.w / 3, y: m.y + m.h / 3, w: m.w / 3, h: m.h / 3 }))];
  return list.map(m => {
    const e = document.createElement('div'); e.className = 'veil'; Object.assign(e.style, { left: `${m.x}px`, top: `${m.y}px`, width: `${m.w}px`, height: `${m.h}px` }); if (m.w >= 90 && m.h >= 22) e.append(dualLensIcon('hide')); if (!gone) return e;
    const p = m.w >= 34 && m.h >= 30 ? { x: m.x + m.w - 28, y: m.y + 2 } : dualLensBadge(m, pic, taken, true, true), x = dualLensGone('가린 곳 지우기', () => gone(m)); taken.push({ ...p, w: 26, h: 26 }); x.style.left = `${p.x - m.x - 1}px`; x.style.top = `${p.y - m.y - 1}px`; e.append(x); return e;
  });
};
// 두 AI가 짚은 자리에 번호를 단 테두리를 두른다. points의 rect는 그림의 너비와 높이를 1로 본 값이고, rough면 그림에서 본 대략의 자리라 둥글게 두른다. layer는 그림과 크기가 같은 빈 칸이다.
globalThis.dualLensPoint ??= (layer, points, on) => {
  const seen = new Set(), W = layer.clientWidth, H = layer.clientHeight, all = { w: W, h: H }, list = points.filter(p => !seen.has(p.n) && seen.add(p.n));
  const rings = list.map(p => {
    const big = p.rough ? Math.max(40, Math.min(72, W * .06)) : 0, x = p.rect.x * W - big / 2, y = p.rect.y * H - big / 2, left = Math.max(0, x), top = Math.max(0, y);
    return dualLensEdge({ x: left, y: top, w: Math.min(W, x + p.rect.w * W + big) - left, h: Math.min(H, y + p.rect.h * H + big) - top }, all, p.rough ? 0 : 5);
  }), taken = [...rings];
  layer.replaceChildren(...list.map((p, i) => {
    const e = document.createElement('div'), b = document.createElement('b'), r = rings[i], at = dualLensBadge(r, all, taken, false); taken.push({ ...at, w: 26, h: 26 }); // 번호끼리도 겹치지 않게 한다
    e.className = `spot${p.rough ? ' rough' : ''}${on === p.n ? ' on' : ''}`; e.dataset.n = p.n; b.textContent = p.n; Object.assign(e.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }); Object.assign(b.style, { left: `${at.x - r.x - 3}px`, top: `${at.y - r.y - 3}px` }); e.append(b); return e;
  }));
};
// 질문 창(w×h)을 둘 자리. 어느 표시도 가리지 않게 마지막 표시의 아래, 위 차례로 보고, 둘 다 막혔으면 손을 뗀 곳에서 가까운 빈자리로 간다.
// gap은 표시와 창 사이, hand는 창 왼쪽에서 묻기 버튼까지의 거리, stay는 되도록 지킬 자리, inside는 화면 안으로 들이는 함수다.
globalThis.dualLensBeside ??= ({ all, areas }, w, h, { gap, hand, stay, inside }) => {
  const last = all.at(-1), { end } = last, x = end.x - hand, rows = m => [m.y + m.h + gap, m.y - h - gap], far = p => Math.hypot(p.x + w / 2 - end.x, p.y + h / 2 - end.y);
  const xs = [x, ...all.flatMap(m => [m.x - w - gap, m.x + m.w + gap])], ys = [end.y - h / 2, ...all.flatMap(rows)], others = xs.flatMap(x => ys.map(y => inside({ x, y }))).sort((a, b) => far(a) - far(b));
  return dualLensSpot([...(stay ? [inside(stay)] : []), ...rows(last).map(y => inside({ x, y })), ...others], w, h, areas);
};

globalThis.dualLensMarks ??= (img, layer, changed) => {
  let list = [], veils = [], veiling = false, drag = null, areas = []; // areas는 테두리와 번호와 버튼이 놓인 자리. veiling이면 표시하는 대신 가린다
  const size = () => { const r = img.getBoundingClientRect(); return { w: r.width, h: r.height }; };
  const inside = (v, most) => Math.min(Math.max(0, v), most);
  const point = e => { const r = img.getBoundingClientRect(); return { x: inside(e.clientX - r.left, r.width), y: inside(e.clientY - r.top, r.height) }; };

  // 번호가 먼저 자리를 잡고, 지우는 버튼은 번호까지 피해서 단다. 번호는 표시가 여럿일 때만 붙는다.
  function hang(all, keys) {
    const pic = size(), taken = [...all], put = right => m => { const p = { ...dualLensBadge(m, pic, taken, right), w: 26, h: 26 }; taken.push(p); return p; };
    return { numbers: all.length > 1 ? all.map(put(false)) : [], keys: keys ? all.map(put(true)) : [] };
  }
  // 화면을 돌리거나 창의 크기가 바뀌면 표시와 가린 곳도 그림을 따라 옮긴다.
  let last = null; const refit = () => { const now = size(), k = last?.w && now.w ? now.w / last.w : 1; if (k !== 1) for (const m of [...list, ...veils]) { for (const p of ['x', 'y', 'w', 'h']) m[p] *= k; if (m.end) m.end = { x: m.end.x * k, y: m.end.y * k }; } last = now; };
  function draw() {
    refit(); const all = drag?.box && !veiling ? [...list, drag.box] : list, hides = drag?.box && veiling ? [...veils, drag.box] : veils, { numbers, keys } = hang(all, !drag), pic = size(); areas = [...numbers, ...keys];
    layer.replaceChildren(...dualLensVeils(hides, pic, !drag && (m => { veils.splice(veils.indexOf(m), 1); draw(); }), [...all, ...areas]), ...all.map((m, i) => {
      const e = document.createElement('div'), r = dualLensEdge(m, pic, 6), at = (b, p) => { b.style.left = `${p.x - r.x - 4}px`; b.style.top = `${p.y - r.y - 4}px`; e.append(b); }; areas.push(r); // 테두리는 6px 바깥에 두르고, 두께가 4px라 안의 것은 그만큼 당긴다
      e.className = 'mark'; Object.assign(e.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
      if (numbers[i]) { const n = document.createElement('b'); n.textContent = i + 1; at(n, numbers[i]); }
      if (keys[i]) at(dualLensGone(all.length > 1 ? `${i + 1}번 표시 지우기` : '표시 지우기', () => { list.splice(list.indexOf(m), 1); draw(); }), keys[i]);
      return e;
    }));
    changed(!!drag?.box); // 끌고 있는 중인지 알려 준다
  }
  function down(e) { drag = { from: point(e) }; }
  function move(e) {
    if (!drag) return;
    const a = drag.from, b = point(e), box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
    if (drag.box || box.w > 6 || box.h > 6) { drag.box = box; draw(); }
  }
  const wide = b => !!b && b.w > 10 && b.h > 10; // 이보다 작으면 누르다가 손이 흔들린 것이다
  // 끌었으면 그 크기로, 누르기만 했으면 누른 곳 둘레에 알맞은 크기로 표시한다. 누른 곳에 있는 것의 자리(known)를 알면 거기에 맞춘다.
  function up(e, known) {
    if (!drag) return;
    move(e); // 느린 기기에서는 마지막 움직임이 손을 뗄 때 한꺼번에 온다
    const { box, from } = drag, all = size(), w = Math.min(148, all.w * .4), h = 40; drag = null;
    (veiling ? veils : list).push({ ...(wide(box) ? box : known || { x: Math.min(Math.max(6, from.x - w / 2), all.w - w - 6), y: Math.min(Math.max(6, from.y - h / 2), all.h - h - 6), w, h }), end: point(e) }); draw(); // end는 손을 뗀 자리
  }
  function cancel() { drag = null; draw(); }

  // 그림에서 한 부분을 떼어 표시를 그려 넣는다.
  function cut(area, most, close) {
    const s = img.naturalWidth / size().w, k = Math.min(1, most / (Math.max(area.w, area.h) * s)), c = document.createElement('canvas'); c.width = Math.round(area.w * s * k); c.height = Math.round(area.h * s * k);
    const g = c.getContext('2d'), z = c.width / area.w; g.drawImage(img, area.x * s, area.y * s, area.w * s, area.h * s, 0, 0, c.width, c.height);
    for (const m of veils) dualLensVeil(g, { x: (m.x - area.x) * z, y: (m.y - area.y) * z, w: m.w * z, h: m.h * z });
    const n = close ? Math.max(2, z) : Math.max(3, 4 * z); for (const m of close ? [close] : list) dualLensFrame(g, { x: (m.x - area.x) * z, y: (m.y - area.y) * z, w: m.w * z, h: m.h * z }, n);
    if (!close) hang(list).numbers.forEach((p, i) => { // 번호는 테두리에 덮이지 않게 나중에 그린다
      const q = Math.max(10, 13 * z), a = (p.x + 13 - area.x) * z, b = (p.y + 13 - area.y) * z; g.beginPath(); g.arc(a, b, q, 0, 7); g.fillStyle = '#ffe600'; g.fill(); g.lineWidth = n / 2; g.strokeStyle = '#111'; g.stroke();
      g.fillStyle = '#111'; g.font = `700 ${q * 1.2}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(i + 1, a, b);
    });
    return c.toDataURL('image/jpeg', .88);
  }
  // 표시한 곳과 그 둘레를 원래 크기로 따로 보낸다. 화면의 절반이 넘으면 전체 그림과 다를 게 없어서 뺀다.
  function near(m) {
    const all = size(), p = Math.max(40, Math.min(m.w, m.h) * .5), x = Math.max(0, m.x - p), y = Math.max(0, m.y - p), a = { x, y, w: Math.min(all.w, m.x + m.w + p) - x, h: Math.min(all.h, m.y + m.h + p) - y };
    return a.w * a.h < all.w * all.h / 2 ? cut(a, 1600, m) : null;
  }
  return {
    down, move, up, cancel, draw,
    veil(on) { veiling = on; }, get veiling() { return veiling; }, get veils() { return veils; },
    get all() { return list; }, get areas() { return areas; }, get count() { return list.length; }, get last() { return list.at(-1) || null; }, get pressed() { return drag && drag.from; }, get drawing() { return !!drag?.box; }, get dragged() { return wide(drag?.box); }, // pressed는 누른 자리
    clear() { list = []; veils = []; veiling = false; drag = last = null; },
    out() { return { image: cut({ x: 0, y: 0, ...size() }, 2000), details: list.slice(0, 3).map(near).filter(Boolean) }; },
  };
};
