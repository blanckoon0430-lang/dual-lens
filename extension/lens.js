// 보고 있는 화면 위에 얹는 렌즈. 페이지의 글은 사용자가 묻거나 저장할 때만 읽는다. 답이 오면 옆 패널이 알려 주는 대로, 두 AI가 짚은 자리를 페이지 위에 번호로 보인다.
(() => {
  if (globalThis.dualLens?.alive()) { globalThis.dualLens.again(); return; }
  document.getElementById('dual-lens-host')?.remove();

  const el = (tag, name, text) => { const e = document.createElement(tag); if (name) e.className = name; if (text) e.textContent = text; return e; };
  const button = (pic, name, run, look = 'btn') => { const b = el('button', look); b.append(dualLensIcon(pic), el('span', '', name)); b.type = 'button'; b.addEventListener('click', run); return b; };
  const tell = async m => { try { return await chrome.runtime.sendMessage(m) || {}; } catch { return { error: 'Ambilens가 새로 설치됐어요. 이 페이지를 새로고침해 주세요.' }; } };
  const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const tidy = (text, n) => String(text || '').replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, n);

  /* ---------- 껍데기. 사이트의 모양과 단축키에 섞이지 않게 떼어 놓는다 ---------- */

  const host = el('div'); host.id = 'dual-lens-host';
  host.style.cssText = ['all:initial', 'color-scheme:light dark', 'position:fixed', 'inset:0', 'width:100vw', 'height:100vh', 'max-width:none', 'max-height:none', 'margin:0', 'padding:0', 'border:0', 'background:transparent', 'overflow:visible', 'display:block', 'pointer-events:none', 'z-index:2147483647'].map(x => `${x}!important`).join(';');
  const root = host.attachShadow({ mode: 'closed' }), look = new CSSStyleSheet(), css = new CSSStyleSheet();
  look.replaceSync((globalThis.dualLensStyle || '').replace(/:root((?:\[[^\]]+\])+)/g, ':host($1)').replaceAll(':root', ':host')); // 색과 버튼은 app/look.css에 있다
  css.replaceSync(`
    .all{display:contents;color:var(--ink);font:15px/1.55 var(--face);word-break:keep-all;overflow-wrap:anywhere}
    .layer,.over{position:fixed;inset:0}
    .layer{cursor:crosshair;pointer-events:auto;touch-action:none}
    .over{pointer-events:none;isolation:isolate}
    .mark,.shade{position:fixed}
    .shade{border:2px solid #b9c8d0;border-radius:5px;background:#1d2b33b8}
    .shooting .gone{display:none}
    .tag{position:fixed;padding:4px 9px;border-radius:7px;background:var(--ink);color:var(--back);font-size:13px;line-height:18px;font-weight:600;max-width:min(320px,90vw);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .sheet{position:fixed;border-radius:14px;pointer-events:auto}
    .bar{right:18px;bottom:18px;display:flex;align-items:center;gap:12px;padding:8px;max-width:calc(100vw - 24px)}
    .bar p{padding-inline-start:8px;font-size:14px;line-height:1.4}
    .form{width:min(560px,calc(100vw - 24px))}.form:has(.where:not([hidden])){width:min(760px,calc(100vw - 24px))}
    @media(max-width:759px){.asks>.ways{grid-column:1/-1;max-width:none}.asks>.where{grid-column:1/3}}
    .head{display:flex;align-items:center;gap:8px;padding:8px 8px 0 14px;cursor:move;touch-action:none;user-select:none}
    .head b{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .head>:is(.btn,.flip){flex:none;--n:2}
    .form .dock{background:none;box-shadow:none}
    .note{padding:0 14px 10px}
    .note.bad{color:var(--bad)}
    .pin{position:fixed;display:grid;place-items:center;width:30px;height:30px;padding:0;border:2px solid #fff;border-radius:50% 50% 50% 0;background:oklch(.38 .08 var(--h));color:#fff;font-size:14px;font-weight:600;line-height:1;pointer-events:auto;box-shadow:0 2px 8px oklch(.1 .03 var(--h) / .4)}
  `);
  root.adoptedStyleSheets = [look, css];
  const wear = l => { dualLensWear(host, l); host.style.setProperty('color-scheme', { light: 'light', dark: 'dark' }[host.dataset.mode] || 'light dark', 'important'); }; wear(globalThis.dualLensWorn);
  for (const n of ['keydown', 'keyup', 'keypress', 'input', 'beforeinput', 'paste', 'copy', 'cut', 'focusin', 'focusout', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'contextmenu']) host.addEventListener(n, e => e.stopPropagation());

  const all = el('div', 'all'), layer = el('div', 'layer'), ring = el('div', 'ring'), box = el('div', 'mark'), shade = el('div', 'shade'), tag = el('div', 'tag'), dark = el('div', 'over'), rings = el('div', 'over'), pins = el('div'), bar = el('div', 'bar sheet'), form = el('div', 'form sheet'); // dark는 가린 곳, shade는 누르면 가려질 만큼, rings는 두 AI가 짚은 자리
  const say = el('p'), whole = button('screen', '전체', () => write({ whole: true })), more = button('pick', '표시', () => pick(), 'btn go'), quit = button('close', '닫기', () => close());
  const tools = el('div', 'acts'); tools.append(quit, whole, more); bar.append(say, tools); bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Ambilens');
  const head = el('div', 'head'), what = el('b'), back = button('close', '취소', () => pick(), 'btn ico'), dock = el('div', 'dock asks'), words = el('textarea'), save = button('save', '저장', () => send({})), hand = button('code', '맡기기', () => send({ work: true })), ask = button('ask', '묻기', () => send({ ask: true }), 'btn go');
  const tie = el('div', 'flip'), ties = [button('chat', '이어서', () => bind(true), ''), button('plus', '새 질문', () => bind(false), '')], hide = button('hide', '가리기', () => veil(!veiling), 'btn ico'); tie.append(...ties); tie.setAttribute('role', 'group'); tie.setAttribute('aria-label', '묻는 곳');
  const quick = dualLensQuick(preset => send({ ask: true, preset }), () => tell({ type: 'edit' })); quick.el.querySelector('.ico').title = '프리셋 편집';
  let settled = null; const ways = dualLensWays(pick => settled = tell({ type: 'choose', pick })); hand.hidden = true; hand.title = 'Ctrl+Enter'; // 맡기기는 이 주소를 연결한 프로젝트가 있을 때만 보인다. settled는 방금 고른 것이 PC에 적힐 때
  const note = el('p', 'note small'), acts = el('div', 'acts'); acts.append(save, hand, ask); back.title = '취소'; head.append(what, tie, hide, back); dock.append(quick.el, words, ways.el, ways.where, acts);
  words.rows = 1; words.setAttribute('aria-label', '질문'); note.setAttribute('role', 'status');
  form.setAttribute('role', 'dialog'); form.setAttribute('aria-label', '주석'); form.append(head, dock, note);
  all.append(layer, ring, box, dark, shade, tag, pins, rings, form, bar); root.append(all);

  // 사이트가 띄운 창이나 전체 화면보다 위에 보이게 한다.
  function raise() {
    const parent = [...document.querySelectorAll(':modal')].filter(x => x !== host).at(-1) || document.documentElement;
    if (host.parentNode !== parent) parent.append(host);
    host.popover = 'manual'; try { host.hidePopover(); } catch { /* 아직 안 떠 있다 */ } try { host.showPopover(); } catch { /* 오래된 브라우저에서는 z-index로만 */ }
  }

  /* ---------- 요소 고르기 ---------- */

  // 그 자리에 있는 것. 글이나 그림이 버튼 안에 있으면 버튼이다(exact면 가장 안쪽의 것 그대로).
  function under(x, y, exact) {
    let found = null;
    for (let from = document; from;) {
      const hit = from.elementsFromPoint(x, y).find(e => e !== host && e !== found && from.contains(e));
      if (!hit) break; found = hit; from = hit.shadowRoot;
    }
    return found && ((!exact && found.closest('button,a,[role=button],label,select,svg')) || found);
  }
  const step = n => { const p = n.parentNode, same = p?.children ? [...p.children].filter(c => c.localName === n.localName) : [n]; return CSS.escape(n.localName) + (same.length > 1 ? `:nth-of-type(${same.indexOf(n) + 1})` : ''); };
  function locate(n) {
    const out = [], top = n.getRootNode();
    for (; n && n.nodeType === 1; n = n.parentElement) { if (n.id && top.querySelectorAll(`#${CSS.escape(n.id)}`).length === 1) { out.unshift(`#${CSS.escape(n.id)}`); break; } out.unshift(step(n)); }
    return (top.host ? `${locate(top.host)} >>> ` : '') + out.join(' > ');
  }
  function find(selector) { try { let from = document, hit = null; for (const s of selector.split(' >>> ')) { hit = from?.querySelector(s); if (!hit) return null; from = hit.shadowRoot; } return hit; } catch { return null; } }
  const KIND = { a: '링크', link: '링크', tab: '탭', menuitem: '메뉴', checkbox: '체크박스', switch: '스위치', summary: '펼치기', button: '버튼', img: '이미지', picture: '이미지', svg: '아이콘', input: '입력 칸', textarea: '입력 칸', select: '선택 상자', video: '동영상', canvas: '그림', table: '표', ul: '목록', ol: '목록', li: '목록 항목', td: '칸', th: '칸', nav: '메뉴', form: '양식', iframe: '끼워 넣은 화면', p: '글', h1: '제목', h2: '제목', h3: '제목', h4: '제목', h5: '제목', h6: '제목' };
  const own = n => [...n?.childNodes || []].some(c => c.nodeType === 3 && c.data.trim()); // 글을 바로 품고 있는지. div나 span으로만 적은 글도 글로 본다
  const nameOf = n => { const kind = KIND[n.getAttribute('role')] || KIND[n.localName] || (own(n) ? '글' : '영역'), text = tidy(shut(rectOf(n)) ? read(n) : n.getAttribute('aria-label') || n.getAttribute('alt') || n.getAttribute('placeholder') || n.textContent?.slice(0, 200), 200).replace(/\n/g, ' ').slice(0, 28); return text && kind !== '영역' ? `${kind} "${text}"` : kind; };

  /* ---------- 상태: 고르기, 적기, 쉬기 ---------- */

  let mode = 'rest', target = null, from = null, drag = null, threads = [], at = location.href, keys = {}, moved = null, moving = null; // moved는 사용자가 질문 창을 직접 옮긴 자리
  let veils = [], veiling = false, open = null, following = false; // open은 옆 패널에 열려 있는, 이어서 물을 수 있는 주석
  const put = (node, r) => Object.assign(node.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
  const clip = r => { const x = Math.max(2, r.x - 6), y = Math.max(2, r.y - 6); return { x, y, w: Math.max(12, Math.min(innerWidth - 2, r.x + r.w + 6) - x), h: Math.max(12, Math.min(innerHeight - 2, r.y + r.h + 6) - y) }; }; // 테두리(두께 6px)는 고른 것 바깥에 두른다
  const rectOf = n => { const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
  const onPage = r => ({ ...r, x: r.x + scrollX, y: r.y + scrollY }); // 화면을 넘겨도 그 자리에 머물게 페이지 왼쪽 위에서 잰 자리로 적는다
  const place = t => t.whole ? null : t.node?.isConnected ? rectOf(t.node) : { ...t.area, x: t.area.x - scrollX, y: t.area.y - scrollY };
  const meets = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y, view = () => ({ x: 0, y: 0, w: innerWidth, h: innerHeight });
  const veiled = v => { const r = place(v); return { x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 }; }, shut = r => veils.some(v => meets(r, veiled(v))); // 글자 끝이 삐져나오지 않게 조금 넉넉히 가린다. shut은 가린 곳에 걸쳤는지

  function set(next) {
    mode = next; if (next === 'rest') veils = []; ring.hidden = next === 'rest'; form.hidden = next !== 'write'; box.hidden = true;
    bar.hidden = next === 'write'; more.hidden = next === 'pick'; whole.hidden = next !== 'pick'; say.textContent = next === 'pick' ? '물어볼 곳을 누르거나 끌어서 고르세요' : '';
    say.hidden = !say.textContent; veil(false);
  }
  function pick() { raise(); point(null); set('pick'); tell({ type: 'showing' }).then(r => { open = r.id || null; tie.hidden = !open; bind(!!open); }); }
  // 옆 패널에 답이 열려 있으면 그 답에 이어서 물을 수 있다. 저장은 새 질문에만 있다.
  function bind(on) { following = on; tie.style.setProperty('--i', on ? 0 : 1); ties.forEach((b, i) => b.setAttribute('aria-pressed', on === !i)); save.hidden = on; words.placeholder = on ? '이어서 질문 (비우면 다음에 할 일을 물어봐요)' : '질문 (비우면 설명을 부탁해요)'; }
  function write(t) { target = t; moved = null; set('write'); }
  // 가리기를 켜면 표시하는 대신 누르거나 끈 곳이 가려진다. 가린 곳은 그 자리에 칠한 채로 찍고, 거기에 있던 글도 보내지 않는다.
  function veil(on) { veiling = on; hide.setAttribute('aria-pressed', on); layer.hidden = mode !== 'pick' && !on; shade.hidden = tag.hidden = true; remark(); draw(); if (mode === 'write') ready(); }
  const ready = () => words.focus({ preventScroll: true }); // 가리거나 고르고 나면 이어서 적을 수 있게 한다
  function remark(bad) { note.classList.toggle('bad', !!bad); note.textContent = bad || (veiling ? '가릴 곳을 누르거나 끌어 주세요.' : `화면 캡처와 화면의 글, 공통 맥락이 Claude와 GPT로 전송돼요.${hand.hidden ? '' : ' 맡기면 두 AI가 읽은 코드도 전송돼요.'}`); }
  let drawn = '', shown = '';
  function draw() {
    if (mode === 'write') {
      what.textContent = target.whole ? '보이는 화면 전체' : target.node ? nameOf(target.node) : '끌어서 고른 곳';
      const r = place(target); box.hidden = !r;
      if (r) put(box, clip(r));
      const w = form.offsetWidth, h = form.offsetHeight, a = r ? clip(r) : { x: innerWidth / 2 - w / 2, y: innerHeight / 2 - h / 2, w: 0, h: 0 }, gap = r ? 10 : 0, x = moved?.x ?? (r ? target.x - w + ask.offsetWidth / 2 + 8 : a.x); // 마우스를 뗀 자리 아래에 묻기 버튼이 온다
      const y = moved?.y ?? (a.y + a.h + gap + h < innerHeight - 8 ? a.y + a.h + gap : a.y - gap - h > 8 ? a.y - gap - h : innerHeight - h - 12);
      Object.assign(form.style, { left: `${Math.max(12, Math.min(x, innerWidth - w - 12))}px`, top: `${Math.max(8, Math.min(y, innerHeight - h - 8))}px` });
    }
    const covers = veils.map(veiled), now = JSON.stringify([covers, mode]); if (now !== drawn) { drawn = now; dark.replaceChildren(...dualLensVeils(covers, view(), mode === 'write' && (c => { veils.splice(covers.indexOf(c), 1); draw(); ready(); }))); }
    drawRings(); pins.hidden = mode === 'write' || spots.length > 0; // 주석의 번호와 두 AI가 짚은 번호가 섞여 보이지 않게 한다
    for (const p of pins.children) {
      const t = p.thread.target || {}, n = t.selector && find(t.selector), r = n ? rectOf(n) : t.rect ? { x: t.rect.x - scrollX, y: t.rect.y - scrollY, w: 1, h: 1 } : null;
      const seen = r && (r.w || r.h) && r.y > -4 && r.y < innerHeight && r.x < innerWidth && r.x > -40; p.hidden = !seen;
      if (seen) Object.assign(p.style, { left: `${Math.max(2, Math.min(innerWidth - 34, r.x - 10))}px`, top: `${Math.max(2, r.y - 26)}px` });
    }
  }
  async function load() {
    const url = at = location.href, own = tell({ type: 'home', url }), r = await tell({ type: 'pins', url }), { project, error, ...picks } = await own;
    if (!error) wear(picks.look); if (url === location.href && !error) { ways.set({ ...picks, projects: picks.projects.filter(p => p.id === project) }); hand.hidden = !project; quick.set(picks.presets); keys = picks.keys; hide.title = `가리기 ${dualLensSay(keys.hide)}`; }
    if (r.error || url !== location.href) return;
    threads = r.threads.filter(t => t.kind === 'lens' && (t.target?.selector || t.target?.rect)).sort((a, b) => a.id < b.id ? -1 : 1);
    pins.replaceChildren(...threads.map((t, i) => { const p = el('button', 'pin', String(i + 1)); p.type = 'button'; p.addEventListener('click', () => tell({ type: 'open', id: t.id })); p.thread = t; p.title = t.text; p.setAttribute('aria-label', `주석 ${i + 1}, ${t.text}`); return p; }));
    draw();
  }

  /* ---------- 마우스와 터치 ---------- */

  const area = e => ({ x: Math.min(from.x, e.clientX), y: Math.min(from.y, e.clientY), w: Math.abs(e.clientX - from.x), h: Math.abs(e.clientY - from.y) });
  layer.addEventListener('pointerdown', e => { if (e.button) return; from = { x: e.clientX, y: e.clientY }; drag = null; layer.setPointerCapture(e.pointerId); });
  const wide = r => r && (r.w > 12 || r.h > 12), aim = (x, y) => { const n = under(x, y), r = n && rectOf(n); return n && !(veiling && (r.w * r.h > innerWidth * innerHeight * .1 || shut({ x, y, w: 1, h: 1 }))) ? n : null; }; // 가릴 때는 넓은 묶음을 고르지 않는다. 잘못 누르면 다 가려진다
  layer.addEventListener('pointermove', e => {
    const edge = veiling ? shade : box, around = r => veiling ? { x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 } : clip(r);
    if (from) { const r = area(e); if (drag || r.w > 6 || r.h > 6) { drag = r; tag.hidden = true; edge.hidden = false; if (veiling) form.hidden = true; put(edge, around(r)); } if (drag) return; }
    const n = aim(e.clientX, e.clientY); edge.hidden = tag.hidden = !n; if (!n) return;
    const r = around(rectOf(n)); put(edge, r); tag.textContent = nameOf(n);
    Object.assign(tag.style, { left: `${Math.min(r.x, innerWidth - tag.offsetWidth - 8)}px`, top: `${r.y > 34 ? r.y - 32 : Math.min(r.y + r.h + 6, innerHeight - 34)}px` });
  });
  layer.addEventListener('pointerup', e => {
    if (!from) return; const r = drag, { clientX: x, clientY: y } = e; from = drag = null;
    if (veiling) { const n = !wide(r) && aim(x, y); if (wide(r) || !shut({ x, y, w: 1, h: 1 })) veils.push(n ? { node: n, area: onPage(rectOf(n)) } : { area: onPage(wide(r) ? r : { x: x - 74, y: y - 20, w: 148, h: 40 }) }); form.hidden = false; shade.hidden = tag.hidden = true; draw(); ready(); return; }
    const n = under(x, y); if (wide(r)) write({ x, area: onPage(r) }); else write(n && n !== document.documentElement && n !== document.body ? { x, node: n, area: onPage(rectOf(n)) } : { whole: true });
  });
  layer.addEventListener('pointercancel', () => { from = drag = null; if (mode === 'write') form.hidden = false; });
  layer.addEventListener('pointerleave', () => { if (from) return; shade.hidden = tag.hidden = true; if (mode === 'pick') box.hidden = true; });
  head.addEventListener('pointerdown', e => { if (e.button || e.target.closest('button')) return; moving = { x: e.clientX - form.offsetLeft, y: e.clientY - form.offsetTop }; head.setPointerCapture(e.pointerId); }); // 질문 창이 가린 곳도 볼 수 있게, 머리를 끌면 옮겨진다
  head.addEventListener('pointermove', e => { if (moving) { moved = { x: e.clientX - moving.x, y: e.clientY - moving.y }; draw(); } });
  for (const n of ['pointerup', 'pointercancel']) head.addEventListener(n, () => { moving = null; });
  // 렌즈를 켠 채로도 안쪽 목록까지 스크롤할 수 있게 한다.
  layer.addEventListener('wheel', e => {
    for (let n = under(e.clientX, e.clientY); n && n !== document.body && n !== document.documentElement; n = n.parentElement || n.getRootNode().host) {
      const room = e.deltaY > 0 ? n.scrollHeight - n.clientHeight - n.scrollTop : n.scrollTop;
      if (room > 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) { n.scrollBy(0, e.deltaY); e.preventDefault(); return; }
    }
  }, { passive: false });
  form.addEventListener('toggle', () => { if (!form.querySelector(':popover-open')) ready(); }, true);
  words.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); if (!e.ctrlKey) ask.click(); else if (!hand.hidden) hand.click(); } });

  /* ---------- 보내기 ---------- */

  // 가린 곳에 걸친 글은 빼고 읽는다. 뺀 글은 left에 모은다.
  function read(n, left = [], most = 9000) {
    if (!veils.length) return n?.innerText || ''; const walk = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), range = document.createRange(); let out = '', last = null;
    const block = e => { while (e !== n && /^(inline|contents)/.test(getComputedStyle(e).display)) e = e.parentElement; return e; };
    for (let t = walk.nextNode(); t && out.length < most; t = walk.nextNode()) {
      const e = t.parentElement; if (!t.data.trim() || e.closest('script,style,noscript,template') || !e.checkVisibility({ visibilityProperty: true })) continue;
      range.selectNodeContents(t); if ([...range.getClientRects()].some(r => shut({ x: r.x, y: r.y, w: r.width, h: r.height }))) { left.push(t.data); continue; }
      const b = block(e); out += (last && b !== last ? '\n' : '') + t.data.replace(/\s+/g, ' '); last = b;
    }
    return out;
  }
  // 가린 글이 페이지의 제목에도 들어 있으면 제목을 보내지 않는다.
  function title() { const left = []; if (veils.length) read(document.body, left, Infinity); return left.join(' ').split(/[\s,.:;()[\]"'|/]+/).some(w => w.length > 1 && document.title.includes(w)) ? '' : document.title; }
  // 가리킨 곳을 감싼 글을 넓혀 가며 모은다. 화면 맨 위의 글보다 가까운 글이 질문에 도움이 된다.
  function around(n) {
    let best = ''; for (let i = 0; n && i < 14; i++, n = n.parentElement || n.getRootNode().host) { best = read(n) || best; if (best.length > 1500) break; }
    return tidy(best || read(document.body), 6000);
  }
  // 두 AI가 짚을 수 있는 것: 화면에 보이는 버튼과 글. 표시한 곳에서 가까운 것부터 200개를 고르고, 페이지에 놓인 차례대로 적는다.
  const DOES = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=switch]';
  const targets = (from = document) => [...from.querySelectorAll('*')].flatMap(e => [...(e.matches(`${DOES},img[alt]:not([alt=""])`) || (own(e) && !own(e.parentElement) && !e.closest(`${DOES},script,style,noscript`)) ? [e] : []), ...(e.shadowRoot ? targets(e.shadowRoot) : [])]);
  // 화면 안에 보이는 만큼의 자리. 다른 것에 덮였거나 가렸으면 없다.
  function seen(n) {
    const r = rectOf(n), x = Math.max(0, r.x), y = Math.max(0, r.y), w = Math.min(innerWidth, r.x + r.w) - x, h = Math.min(innerHeight, r.y + r.h) - y; if (w < 4 || h < 4 || shut(r)) return null;
    let top = under(x + w / 2, y + h / 2, true); if (!top?.contains(n)) while (top && top !== n) top = top.parentNode || top.host; return top && { x, y, w, h };
  }
  function things(spot) {
    const [fx, fy] = spot ? [spot.x + spot.w / 2, spot.y + spot.h / 2] : [innerWidth / 2, innerHeight / 2], once = new Set();
    return targets().flatMap((node, i) => {
      const r = seen(node), does = node.matches(DOES), label = r && r.w * r.h < innerWidth * innerHeight * .1 && nameOf(node), k = label && `${label.replace(/^[^"]*/, '')} ${Math.round((r.x + r.w / 2) / 8)} ${Math.round((r.y + r.h / 2) / 8)}`;
      if (!label || !(does || label.includes('"')) || once.has(k)) return []; once.add(k);
      return [{ node, i, label, far: (does ? 0 : innerWidth) + Math.hypot(r.x + r.w / 2 - fx, r.y + r.h / 2 - fy), rect: { x: r.x / innerWidth, y: r.y / innerHeight, w: r.w / innerWidth, h: r.h / innerHeight } }];
    }).sort((a, b) => a.far - b.far).slice(0, 200).sort((a, b) => a.i - b.i);
  }
  const lock = on => { for (const b of [ask, hand, save, back, hide, ...ties]) b.disabled = on; quick.busy(on); };
  // 적지 않고 물으면 고른 곳을(이어서 물을 때는 다음에 할 일을) 설명해 달라는 말이 된다(helper/server.js의 BLANK). preset이 있으면 거기에 정해 둔 질문이다.
  async function send(more) {
    const text = words.value.trim(); if (ask.disabled) return;
    if (!text && !more.ask) { remark(more.work ? '맡길 일을 적어 주세요.' : '남길 말을 적어 주세요.'); words.focus(); return; }
    lock(true); await settled; veil(false); const { node, whole: full, area: spot } = target, now = place(target), middle = !node && now && under(now.x + now.w / 2, now.y + now.h / 2), listed = things(now), hidden = veils.filter(v => meets(veiled(v), view())).length;
    const body = { kind: 'lens', url: location.href, title: title(), text, pageText: around(node || middle || document.body), hidden, things: listed.map(({ label, rect }) => ({ label, rect })),
      target: { label: what.textContent, selector: node ? locate(node).slice(0, 500) : '', text: node ? tidy(read(node), 1500) : '', marked: !full, rect: full ? { x: scrollX + innerWidth / 2, y: scrollY + 40, w: 0, h: 0 } : spot } };
    const seen = { nodes: listed.map(t => t.node), href: location.href, ...onPage(view()) }; form.style.visibility = ring.style.visibility = 'hidden'; all.classList.add('shooting'); draw(); await frames(); // 표시한 테두리와 가린 곳만 남기고 찍는다
    const shot = await tell({ type: 'shoot' }); form.style.visibility = ring.style.visibility = ''; all.classList.remove('shooting');
    const r = shot.error ? shot : await tell({ type: 'save', ...more, follow: following && open, note: { ...body, image: shot.image } });
    lock(false); if (r.error) { remark(r.error); draw(); return; }
    sent.push({ ...seen, id: r.id, turn: r.turn }); words.value = ''; set('rest'); await load();
  }

  /* ---------- 두 AI가 짚은 자리 ---------- */

  // sent는 이 페이지에서 물은 것마다 그때 보낸 목록에 있던 것들과 그때의 자리다. 답에는 그 목록의 번호가 적혀 온다.
  let sent = [], spots = [], on = 0, clock = 0;
  // 그때 짚은 것이 지금 어디에 있는지. 페이지가 새로 그려져 없어졌으면, 같은 페이지에서 이름이 같은 것이 하나뿐일 때만 그것으로 본다.
  function trace(p, all, was) {
    const key = all.find(q => q.n === p.n && !q.at.includes('%'))?.at; if (!key) return { area: { x: was.x + p.rect.x * was.w, y: was.y + p.rect.y * was.h, w: 0, h: 0 }, rough: true };
    const n = was.nodes[key - 1], live = e => e.isConnected && rectOf(e).w > 0; if (n && live(n)) return { node: n };
    const same = was.href === location.href ? targets().filter(e => live(e) && nameOf(e) === p.label) : []; return same.length === 1 ? { node: same[0] } : null;
  }
  // 답에서 짚은 자리(points)에 번호를 띄운다. n은 옆 패널에서 누른 번호이고, 화면 밖에 있으면 거기로 넘긴다. 하나도 없으면(points가 없어도) 걷는다. 30초가 지나거나 그 자리를 누르면 사라진다.
  function point(m) {
    const was = m && sent.findLast(a => a.id === m.id && a.turn <= m.turn), found = was ? m.points.filter(p => !p.twin).flatMap(p => { const t = trace(p, m.points, was); return t ? [{ n: p.n, ...t }] : []; }) : [], hit = found.find(p => p.n === m.n);
    if (m && (mode !== 'rest' || !found.length || (m.n && !hit))) return false;
    clearTimeout(clock); spots = found; on = hit?.n || 0; if (hit && !meets(view(), { ...place(hit), h: place(hit).h || 1, w: place(hit).w || 1 })) hit.node ? hit.node.scrollIntoView({ block: 'center' }) : scrollTo(0, hit.area.y - innerHeight / 2);
    draw(); if (spots.length) clock = setTimeout(() => point(null), 30000); return found.length > 0;
  }
  function drawRings() {
    const { clientWidth: w, clientHeight: h } = rings, list = spots.flatMap(p => { const r = p.rough || p.node.isConnected ? place(p) : null; return r && meets({ ...r, w: r.w || 1, h: r.h || 1 }, view()) && (p.rough || seen(p.node)) ? [{ n: p.n, rough: p.rough, rect: { x: r.x / w, y: r.y / h, w: r.w / w, h: r.h / h } }] : []; }), now = JSON.stringify([list, on, w, h]);
    if (now !== shown) { shown = now; dualLensPoint(rings, list, on); }
  }
  const reach = e => { const left = e.isTrusted ? spots.filter(p => !p.node || !meets(place(p), { x: e.clientX, y: e.clientY, w: 1, h: 1 })) : spots; if (left.length < spots.length) { spots = left; draw(); } };
  const hear = (m, sender, reply) => { if (sender.id === chrome.runtime.id && !sender.tab && m?.type === 'point') reply({ seen: point(m) }); };

  /* ---------- 켜고 끄기 ---------- */

  const alive = () => host.isConnected && !!chrome.runtime?.id;
  // 가리기와 프리셋의 단축키는 고르는 중에도 듣는다. 그때는 보이는 화면 전체가 대상이다. 페이지가 지어낸 글쇠(isTrusted가 아닌 것)로는 아무 일도 하지 않는다.
  const onKey = e => {
    const typing = e.isComposing || e.keyCode === 229, k = dualLensKey(e), esc = e.key === 'Escape' && !typing, ours = (!typing || e.ctrlKey || e.altKey) && (k === keys.hide || quick.has(k)), all = e.key === 'Enter' && mode === 'pick' && document.activeElement !== host;
    if (!e.isTrusted || mode === 'rest' || !(esc || ours || all)) return; e.preventDefault(); e.stopImmediatePropagation(); if (e.repeat || ask.disabled) return; const menu = [...form.querySelectorAll(':popover-open')].at(-1);
    if (esc) { if (menu) menu.hidePopover(); else if (veiling) veil(false); else if (mode === 'write') pick(); else if (threads.length) set('rest'); else close(); return; }
    if (mode === 'pick') write({ whole: true }); if (k === keys.hide) veil(!veiling); else quick.press(k);
  };
  let asked = false; const later = () => { if (!asked) { asked = true; requestAnimationFrame(() => { asked = false; draw(); }); } };
  addEventListener('keydown', onKey, true); addEventListener('pointerdown', reach, true); chrome.runtime.onMessage.addListener(hear); addEventListener('scroll', later, true); addEventListener('resize', later); new ResizeObserver(later).observe(form); // 글이 길어지면 질문 창이 자란다
  const watch = setInterval(() => { if (!alive()) return close(); if (at !== location.href) { pins.replaceChildren(); threads = []; load(); } later(); }, 700);
  function close() { clearInterval(watch); clearTimeout(clock); removeEventListener('keydown', onKey, true); removeEventListener('pointerdown', reach, true); chrome.runtime?.onMessage?.removeListener(hear); removeEventListener('scroll', later, true); removeEventListener('resize', later); host.remove(); globalThis.dualLens = null; }
  globalThis.dualLens = { alive, again: () => { if (mode === 'pick') close(); else if (mode === 'write') ready(); else { pick(); load(); } } };
  pick(); load();
})();
