// 묻기 옆에 두는 것: AI마다 답하는 방법(추론 수준, 모델, 고정 프롬프트)을 고르는 버튼 두 개와, 맡길 프로젝트. 고르지 않은 것은 Claude Code와 Codex에 정해진 대로 쓴다.
// 연결한 프로젝트가 있으면 어느 쪽이 개발할지도 여기서 고른다. 한쪽에 개발을 맡기면 나머지가 저절로 검토를 맡는다.
// 대시보드, 답 창, 휴대폰, PC의 질문 창, 브라우저 확장이 함께 쓴다. send는 고른 것({ who, effort나 model이나 prompt } 또는 { develop })을 도우미에 전하고 그 답을 돌려준다.
globalThis.dualLensLevels ??= { low: '낮음', medium: '보통', high: '높음', xhigh: '더 높음', max: '최대' };
globalThis.dualLensWays ??= send => {
  const NAME = { claude: 'Claude', gpt: 'GPT' };
  const make = (tag, look, ...kids) => { const e = document.createElement(tag); if (look) e.className = look; e.append(...kids); if (tag === 'button') e.type = 'button'; return e; };
  const el = make('div', 'ways'), where = make('div', 'where'); let now = { agents: {}, ways: {}, prompts: [], projects: [] }, seen = '', chosen = '', count = 0;

  // 버튼을 누르면 그 아래에 뜨는 판. 자리가 없으면 위에 뜬다. 화면을 덮는 질문 창에서는 브라우저의 목록(select)이 창 뒤로 갈 수 있어서 화면 안에 직접 띄운다.
  function float(button, box) {
    const put = () => {
      const b = button.getBoundingClientRect(); if (box.matches('.menu')) box.style.minWidth = `${b.width}px`; const w = box.offsetWidth, h = box.offsetHeight, low = b.bottom + 6;
      Object.assign(box.style, { left: `${Math.max(8, Math.min(b.left, innerWidth - w - 8))}px`, top: `${low + h < innerHeight - 8 ? low : Math.max(8, b.top - h - 6)}px` });
    };
    box.popover = 'auto'; button.popoverTargetElement = box;
    // 브라우저가 열게 두면 한 번 그려진 뒤에야 자리를 잡을 수 있다. 직접 열어서 처음부터 제자리에 그려지게 한다.
    button.addEventListener('click', e => { e.preventDefault(); box.togglePopover(); if (box.matches(':popover-open')) { put(); box.querySelector(':scope>[aria-checked=true]')?.focus(); } });
    box.addEventListener('toggle', e => { removeEventListener('resize', put); if (e.newState === 'open') addEventListener('resize', put); });
  }
  // 여럿 가운데 하나를 고르는 목록. list는 [열쇠, 이름, 덧붙이는 말]이다
  function picker(label, run) {
    const button = make('button', 'one'), menu = make('div', 'menu sheet'); menu.setAttribute('role', 'menu'); button.setAttribute('aria-haspopup', 'menu'); float(button, menu);
    const set = (list, k, foot) => {
      const name = (list.find(x => x[0] === k) || list[0])?.[1] || ''; button.replaceChildren(make('span', '', name), dualLensIcon('down')); button.title = name; button.setAttribute('aria-label', `${label} ${name}`);
      menu.replaceChildren(...list.map(([id, text, note]) => {
        const b = make('button', '', make('span', '', text), ...(note ? [make('small', '', note)] : [])); b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', id === k);
        b.addEventListener('click', () => { menu.hidePopover(); run(id); }); return b;
      }), ...(foot ? [make('p', 'small', foot)] : []));
    };
    return { button, menu, set };
  }
  // 스위치. list는 [열쇠, 이름]이고, 그 가운데 can에 있는 것만 보인다
  function flip(label, list, run) {
    const box = make('div', 'flip'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', label);
    for (const [k, name] of list) { const b = make('button', '', name); b.dataset.k = k; b.addEventListener('click', () => { if (b.getAttribute('aria-pressed') !== 'true') run(k); }); box.append(b); }
    const set = (k, can) => { let n = 0; for (const b of box.children) { const on = b.dataset.k === k; b.hidden = !!can && !can.includes(b.dataset.k); b.setAttribute('aria-pressed', on); if (on) box.style.setProperty('--i', n); if (!b.hidden) n++; } box.style.setProperty('--n', n); };
    return { box, set };
  }

  /* AI 하나의 버튼과, 눌렀을 때 뜨는 판 */
  const sides = Object.keys(NAME).map(who => {
    const button = make('button', 'way'), said = make('span'), box = make('div', 'choose sheet'), row = (name, ...kids) => { const r = make('div', '', make('span', '', name), ...kids); box.append(r); return r; };
    button.append(make('b', '', NAME[who]), said, dualLensIcon('down')); box.setAttribute('role', 'group'); box.setAttribute('aria-label', `${NAME[who]}가 답하는 방법`); float(button, box); el.append(button, box);
    const level = flip('추론 수준', [['', '기본'], ...Object.entries(dualLensLevels)], effort => pick({ who, effort })), model = picker('모델', id => pick({ who, model: id })), prompt = picker('고정 프롬프트', name => pick({ who, prompt: name }));
    const role = flip('맡길 때', [['dev', '개발'], ['review', '검토']], k => pick({ develop: (k === 'dev') === (who === 'claude') ? 'claude' : 'gpt' }));
    const rows = { level: row('추론 수준', level.box, make('p', 'small', '높일수록 오래 생각하고 구독 한도를 더 써요.')), model: row('모델', model.button, model.menu), prompt: row('고정 프롬프트', prompt.button, prompt.menu), role: row('맡길 때', role.box) }, paid = make('p', 'small', '이 모델은 요금제에 따라 구독과 따로 요금이 나갈 수 있어요.'); rows.level.className = 'wide'; rows.model.append(paid);
    return () => {
      const a = now.agents[who] || {}, w = now.ways[who] || {}, models = a.models || [], one = models.find(m => m.id === w.model), can = (one || a).levels || [], job = now.projects.length && (now.develop === who ? '개발' : '검토');
      rows.level.hidden = !can.length; level.set(w.effort || '', ['', ...can]); rows.model.hidden = !models.length; paid.hidden = !one?.paid; rows.role.hidden = !job; role.set(job === '검토' ? 'review' : 'dev');
      model.set([['', '기본', a.usual && `지금 ${a.usual}`], ...models.map(m => [m.id, m.name, m.paid && '따로 요금'])], w.model || ''); prompt.set([['', '없음'], ...(now.prompts || []).map(p => [p, p])], w.prompt || '', '대시보드의 맥락에서 만들고 고쳐요.');
      said.textContent = [job, dualLensLevels[w.effort], (one?.name || w.model || '').replace(/^gpt-/i, ''), w.prompt].filter(Boolean).join(', ') || '기본'; button.title = `${NAME[who]}: ${said.textContent}`;
    };
  });

  /* 맡길 프로젝트. 여럿이면 이름을 눌러 고른다 */
  const only = make('span'), several = picker('프로젝트', id => { chosen = id; draw(); }); where.append(only, several.button, several.menu);
  function draw() {
    const all = now.projects; chosen = [chosen, now.project].find(id => all.some(p => p.id === id)) || all[0]?.id || '';
    where.hidden = !all.length || !!now.busy; only.hidden = all.length !== 1; only.textContent = only.title = all[0]?.name || ''; several.button.hidden = all.length < 2; several.set(all.map(p => [p.id, p.name]), chosen); for (const side of sides) side();
  }
  // agents는 AI마다 고를 수 있는 것, ways는 지금 고른 것, projects는 맡길 수 있는 프로젝트, project는 마지막에 맡긴 것, develop은 개발을 맡길 쪽, busy는 답하는 중이라 아직 맡길 수 없다는 뜻
  function set(next) { const key = JSON.stringify(next); if (key === seen) return; seen = key; now = next; draw(); } // 바뀐 것이 없으면 열어 둔 목록을 건드리지 않는다
  // 고르면 바로 보이고, 도우미가 맞춘 것이 오면 그것으로 바꾼다. 그 모델이 모르는 수준은 도우미가 아는 데까지 낮춘다.
  async function pick(m) {
    const { who, develop, ...more } = m, before = now, mine = ++count; set(develop ? { ...now, develop } : { ...now, ways: { ...now.ways, [who]: { ...now.ways[who], ...more } } });
    const r = await Promise.resolve(send(m)).catch(() => ({ error: true })); if (mine === count && r?.error) set(before); else if (mine === count && r?.ways) set({ ...now, ways: r.ways });
  }
  for (const part of [el, where]) part.addEventListener('keydown', e => {
    const open = [...part.querySelectorAll(':popover-open')].at(-1); if (!open) return; const all = [...open.querySelectorAll(':scope>[role=menuitemradio]')], i = all.indexOf(e.target), to = { ArrowDown: i + 1, ArrowUp: Math.max(i, 0) - 1 }[e.key];
    if (to !== undefined && all.length) { e.preventDefault(); all.at(to % all.length).focus(); } if (e.key === 'Escape') { e.preventDefault(); open.hidePopover(); } if (e.key !== 'Tab') e.stopPropagation(); // Esc가 뒤의 창까지 닫지 않게 한다
  });
  draw(); return { el, where, set, get project() { return chosen; } };
};
