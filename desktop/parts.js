// 화면에서 읽은 구성요소(elements.exe가 한 줄씩 내보낸 것)를 모아서, 가리킨 자리에 무엇이 있는지 찾고 이름을 붙이고 글을 모은다.
// 두 AI가 짚을 수 있는 것의 목록을 만들고(things), 답에서 짚은 것이 지금은 어디에 있는지도 찾는다(seek).
// 자리는 모두 모니터 왼쪽 위에서 잰 실제 픽셀이다. scale은 그 모니터의 배율이다. 화면에는 손대지 않아서 test/에서 그대로 시험한다.
// 윈도우가 안에서만 쓰는 창의 이름인지. 작업 표시줄을 누르면 앞에 오는 "TaskbarExtendedUIFlyout" 같은 것은 사용자에게 아무 뜻이 없어서 보이지 않게 한다.
globalThis.dualLensInner ??= title => /^(?:[A-Z][A-Za-z0-9_]*(?:Flyout|XamlSource|XamlSources|Island|IslandWindow|HostWindow|PopupHost|TrayWnd|OverlayWindow)|PopupHost|Default IME|MSCTFIME UI|Windows Input Experience|Microsoft Text Input Application|Windows Shell Experience Host|Task Host Window|Shell Handwriting Canvas)$/.test(String(title || '').trim());
globalThis.dualLensParts ??= (scale = 1) => {
  // UI Automation의 종류 번호. 이름은 사용자가 부르는 말로 붙인다.
  const KIND = { 50000: '버튼', 50001: '달력', 50002: '체크박스', 50003: '선택 상자', 50004: '입력 칸', 50005: '링크', 50007: '목록 항목', 50008: '목록', 50009: '메뉴', 50010: '메뉴', 50011: '메뉴', 50012: '진행 막대', 50013: '라디오 버튼', 50015: '슬라이더', 50016: '입력 칸', 50017: '상태 표시줄', 50018: '탭', 50019: '탭', 50021: '도구 모음', 50022: '도움말', 50023: '목록', 50024: '목록 항목', 50028: '표', 50029: '칸', 50030: '문서', 50031: '버튼', 50032: '창', 50034: '제목 칸', 50035: '제목 칸', 50036: '표', 50037: '제목 줄' };
  const EDIT = 50004, LINK = 50005, IMAGE = 50006, ITEM = 50007, TEXT = 50020, TREE = 50023, BRANCH = 50024, CUSTOM = 50025, GROUP = 50026, CELL = 50029, DOCUMENT = 50030, WINDOW = 50032, PANE = 50033, TITLE = 50037;
  const DOES = new Set([50000, 50002, 50003, LINK, 50011, 50013, 50015, 50016, 50019, 50031, 50035]); // 누르거나 고르는 것. 안에 든 글이나 그림을 가리켜도 이것을 가리킨 것으로 본다
  const ROWS = new Set([ITEM, BRANCH, CELL]), BLOCKS = new Set([GROUP, CUSTOM, PANE, ITEM, CELL]), FIELDS = new Set([50003, EDIT, 50016]), PAPERS = new Set([EDIT, TEXT, DOCUMENT]);
  const leaf = n => n.type === BRANCH && !n.page, alone = n => leaf(n) ? { ...n, type: ITEM, kids: n.kids.filter(k => !leaf(k)) } : n; // 폴더 목록의 항목은 그 안에 든 폴더까지 자식으로 온다. alone은 안에 든 폴더를 뺀 그 줄
  const HOLDERS = new Set([50008, 50009, 50010, 50018, 50021, TREE, CUSTOM, GROUP, 50028, PANE, 50034, 50036]), LISTS = new Set([50008, TREE]); // 안에 든 것을 가리킬 때가 많은 묶음과, 그 가운데 항목이 한 줄씩 놓이는 것
  const IGNORED = new Set([50014, 50027, 50038]); // 스크롤 막대, 그 손잡이, 구분선

  let size = [1, 1], windows = [], done = false, covers = []; const all = new Map(); // covers는 사용자가 보내지 않으려고 가린 자리
  const box = ([x, y, w, h]) => ({ x0: x, y0: y, x1: x + w, y1: y + h }), area = r => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0), big = (r, part) => area(r) > size[0] * size[1] * part;
  const holds = (r, x, y) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1, tall = n => (n.rect.y1 - n.rect.y0) / scale, middle = r => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
  const meets = (a, b) => a.x0 < b.x1 - 1 && a.x1 > b.x0 + 1 && a.y0 < b.y1 - 1 && a.y1 > b.y0 + 1;

  function add(line) {
    if (line.windows) { size = line.size; windows = line.windows.map(w => ({ title: w.title || '', thin: !!w.thin, front: !!w.front, rect: box(w.rect), read: false, type: 0, name: '', value: '', kids: [] })); }
    if (line.done) { done = true; for (const w of windows) w.read = true; }
    const win = windows[line.win]; if (win && line.gone) win.thin = false; if (win && line.read) win.read = true;
    if (!line.parts || !win) return;
    if (line.again) win.kids = [];
    for (const { id, up, type, rect, name = '', text = '', key = '', head, over, page } of line.parts) {
      const n = { type, rect: box(rect), reach: rect[2] ? box(rect) : { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, name, value: text, key, head, over, page, win, up: all.get(up) || null, kids: [] };
      all.set(id, n); (n.up || win).kids.push(n); if (over) win.over = true; if (covers.length) shade(n);
      // 메뉴처럼 부모의 자리 밖에 펼쳐진 것도 부모에서부터 찾아 내려올 수 있게, 안에 든 것까지 합친 자리(reach)를 따로 둔다.
      for (let p = n.up, r = n.reach; p; p = p.up) { const q = p.reach; if (q.x0 <= r.x0 && q.y0 <= r.y0 && q.x1 >= r.x1 && q.y1 >= r.y1) break; p.reach = { x0: Math.min(q.x0, r.x0), y0: Math.min(q.y0, r.y0), x1: Math.max(q.x1, r.x1), y1: Math.max(q.y1, r.y1) }; }
    }
  }

  /* ---------- 가린 곳 ---------- */

  // 가린 자리에 조금이라도 걸친 것은 이름과 글이 없는 것으로 친다. 그림에서 가린 글이 이름이나 둘레의 글에 섞여 나가지 않는다.
  function shade(n) {
    const dark = covers.some(c => meets(n.rect, c)); if (dark === !!n.was) return;
    if (dark) { n.was = { name: n.name, value: n.value }; n.name = n.value = ''; } else { Object.assign(n, n.was); n.was = null; }
  }
  function cover(list) { covers = list; for (const n of all.values()) shade(n); }

  /* ---------- 가리킨 자리에 있는 것 ---------- */

  // 묶음은 그 자체로 가리킬 만할 때만 고른다. 화면을 거의 채우는 묶음이나 이름 없는 틀을 고르면 표시가 너무 커진다.
  // 글이 가득한 넓은 칸(메모장, 명령 창)이나 화면을 채운 사진도 통째로 고르지 않고, 누른 곳 둘레에 표시하게 둔다.
  function worth(n) {
    if (IGNORED.has(n.type) || n.type === WINDOW || (n.type === DOCUMENT && !n.value)) return false;
    if (n.type === EDIT || (n.value && PAPERS.has(n.type))) return !big(n.rect, .1);
    if (DOES.has(n.type) || n.type === TEXT || n.type === IMAGE) return !big(n.rect, .5);
    if (n.type === PANE && !n.page) return !!n.name && !big(n.rect, .05);
    return !big(n.rect, .4) && !!(n.name || (n.page && words(n, 10)));
  }
  // 뒤에 나온 것이 위에 그려진다. 다만 웹페이지에서는 붙박이 머리글처럼 훨씬 작은 묶음이 본문 위에 떠 있을 때가 많고,
  // 프로그램 창에서는 테두리 상자가 그 안의 버튼과 형제일 때가 있어서, 더 작은 것을 고른다.
  function find(n, x, y) {
    let best = null, most = 0;
    for (let i = n.kids.length; i--;) {
      const k = n.kids[i]; if (!holds(k.reach, x, y)) continue;
      const hit = find(k, x, y); if (!hit) continue;
      const now = area(k.page ? k.reach : hit.rect); if (!best || now < (k.page ? most / 3 : most)) { best = hit; most = now; }
    }
    if ((!best || best.type === BRANCH) && LISTS.has(n.type) && !n.page && holds(n.rect, x, y)) best = rowIn(n, y) || best;
    return best || (n.type && holds(n.rect, x, y) && worth(n) ? n : null);
  }
  // 폴더 목록에서는 항목의 자리가 글자만큼일 때가 많다. 아이콘이나 글자 옆의 빈 곳을 가리켜도 그 높이에 있는 항목을 고른다. 한 줄에 여럿이 놓인 목록(아이콘 보기 등)은 어느 것인지 알 수 없어서 그대로 둔다.
  function rowIn(n, y) {
    const all = []; (function walk(list) { for (const k of list) { if (ROWS.has(k.type) && area(k.rect)) all.push(k); if (k.type === BRANCH || k.type === GROUP) walk(k.kids); } })(n.kids);
    const at = all.filter(k => y >= k.rect.y0 && y < k.rect.y1).sort((a, b) => tall(a) - tall(b)); if (!at.length || tall(at[0]) > 60) return null;
    return n.type === TREE || (at.length === 1 && all.every((k, i) => !i || k.rect.y0 >= all[i - 1].rect.y1 - 2)) ? at[0] : null;
  }
  const inline = n => (n.type === TEXT && !n.head) || ((n.type === LINK || n.type === IMAGE) && tall(n) < 60);
  const plain = n => BLOCKS.has(n.type) && n.kids.length > 0 && n.kids.every(inline); // 글만 든 묶음
  // 글 조각이나 그림을 가리키면, 그것이 든 버튼이나 줄, 문단으로 넓힌다.
  function widen(n) {
    if (DOES.has(n.type) || leaf(n)) return n; // 폴더 안에 든 항목은 윗 폴더까지 넓히지 않는다
    for (let p = n.up; p && !big(p.rect, .5); p = p.up) if (DOES.has(p.type) || (!n.page && ROWS.has(p.type))) return p;
    let p = n; while (p?.type === TEXT && !p.head) p = p.up; // 굵은 글씨처럼 글 안에 든 글은 바깥 글까지 올라간다
    return n.type === TEXT && p && (p.head || plain(p)) && !big(p.rect, .4) ? p : n;
  }
  function dialog(n, x, y) { let last = null; for (const k of n.kids) if (holds(k.reach, x, y)) last = dialog(k, x, y) || (k.over && holds(k.rect, x, y) ? k : last); return last; }
  // 화면에 두를 자리. 문단과 제목은 줄 너비가 아니라 글이 있는 만큼만 두른다.
  // 폴더 목록의 항목은 글자 앞에 있는 아이콘까지 두른다.
  function bounds(n) {
    if (leaf(n)) { let p = n.up; while (p && p.type !== TREE) p = p.up; return { ...n.rect, x0: Math.max(p ? p.rect.x0 : 0, n.rect.x0 - 22 * scale) }; }
    const kids = n.type === TEXT || (n.type !== CELL && plain(n)) ? n.kids.filter(k => area(k.rect)) : []; return kids.length ? { x0: Math.min(...kids.map(k => k.rect.x0)), y0: Math.min(...kids.map(k => k.rect.y0)), x1: Math.max(...kids.map(k => k.rect.x1)), y1: Math.max(...kids.map(k => k.rect.y1)) } : n.rect;
  }
  const within = (n, p) => { while (n && n !== p) n = n.up; return !!n; };
  function at(x, y) {
    for (const w of windows) {
      if (!holds(w.rect, x, y)) continue;
      const n = find((w.over && dialog(w, x, y)) || w, x, y); if (n) return widen(n);
      if (!w.thin) return null;
    }
    return null;
  }
  const loose = n => HOLDERS.has(n.type) && !plain(n) && area(n.rect) > 40000 * scale * scale; // 넓은 묶음만 알아보고 그 안의 무엇을 가리켰는지는 모를 때. 그림에서 더 찾아본다(sight.js)
  // 그 자리에 있는 창을 다 읽었는지. 덜 읽었으면 아직 더 올 수 있다.
  const ready = (x, y) => { for (const w of windows) if (holds(w.rect, x, y) && !(w.thin && w.read)) return w.read; return done; };

  /* ---------- 이름과 글 ---------- */

  const line = text => text.replace(/\s+/g, ' ').trim(), short = text => text.length > 28 ? `${text.slice(0, 28)}…` : text;
  const tidy = (text, most) => { const t = text.replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n\s*/g, '\n').trim(); return t.length > most ? `${t.slice(0, most)}…` : t; };
  // 칸에 적힌 글. 주소 뒤에 붙는 값에는 로그인 정보가 섞일 수 있어서 떼어 낸다.
  const written = n => { const v = n.value.trim(); return /^(\w+:\/\/|[^\s/?#]+\.[a-z]{2,}([/?#:]|$))\S*$/i.test(v) ? v.replace(/[?#].*$/, '') : n.value; };
  const row = n => n.type === CELL ? n.kids.some(k => k.type === CELL) : !n.page && ROWS.has(n.type) && n.kids.length > 1; // 칸이 나란한 줄
  // 안에 든 글을 화면에 놓인 차례대로 모은다. 문단 안의 조각은 이어 붙이고, 표와 파일 목록의 한 줄은 한 줄에 둔다.
  function gather(n, out) {
    if (IGNORED.has(n.type) || n.type === TITLE || out.text.length > out.most) return;
    if (leaf(n)) { if (area(n.rect)) gather(alone(n), out); for (const k of n.kids) if (leaf(k)) gather(k, out); return; }
    const own = FIELDS.has(n.type) ? [...new Set([n.name, written(n)])].filter(Boolean).join(': ') : n.value && written(n), from = out.text.length, across = row(n);
    if (own) out.text += own;
    else {
      let last = null;
      for (const k of n.kids) {
        const was = out.text; if (last && across) out.text = `${was.trimEnd()} | `; else if (last && !/\s$/.test(was)) { if (!inline(last) || !inline(k) || k.rect.y0 >= last.rect.y1 - 2) out.text += '\n'; else if (k.rect.x0 > last.rect.x1 + 2 * scale) out.text += ' '; }
        const before = out.text.length; gather(k, out); if (out.text.length === before) out.text = was; else last = k;
      }
      if (out.text.length === from && n.type !== PANE && n.type !== DOCUMENT && n.type !== WINDOW) out.text += n.name;
    }
    if (out.text.length > from && !inline(n)) out.text = `${out.text.trimEnd()}\n`;
  }
  function words(n, most = 1500) { const out = { text: '', most }; gather(n, out); return tidy(out.text, most); }

  function kind(n) {
    if (n.type === TEXT) return n.head ? '제목' : '글';
    if (n.type === IMAGE) return tall(n) <= 40 && (n.rect.x1 - n.rect.x0) / scale <= 40 ? '아이콘' : '이미지';
    if (n.type === CELL && n.kids.some(k => k.type === CELL)) return '표의 줄';
    return KIND[n.type] || (plain(n) ? '글' : '영역');
  }
  // 부를 이름. 글을 적는 칸은 적힌 글이 아니라 칸의 이름을 쓴다.
  const said = n => line(n.name || (n.type === EDIT || n.type === DOCUMENT ? '' : written(n) || words(alone(n), 200)));
  const name = n => said(n) ? `${kind(n)} "${short(said(n))}"` : kind(n);

  // 폴더 목록에는 이름이 같은 항목이 여럿일 때가 많아서 어느 폴더 안에 있는지 적는다. 화면에 보이는 폴더만 적는다.
  const path = n => { const all = []; if (leaf(n)) for (let p = n; p && leaf(p); p = p.up) if (area(p.rect)) all.unshift(short(said(p))); return all.length > 1 ? `\n위치: ${all.join(' > ')}` : ''; };
  // 두 AI에게 넘길 설명. 이름에 다 담기지 않은 글과, 개발할 때 찾기 쉬운 id를 붙인다.
  function tell(n) {
    const field = FIELDS.has(n.type), full = field ? tidy(written(n), 1500) : words(alone(n)) || tidy(n.name, 1500), same = full.replace(/\s/g, '') === said(n).replace(/\s/g, '') && said(n).length <= 28;
    return `${name(n)}${/[a-z]/i.test(n.key) && n.key !== 'RootWebArea' ? ` (id: ${n.key})` : ''}${path(n)}${full && !same ? `\n${field ? '적힌 글' : '글'}: ${full}` : ''}`;
  }

  /* ---------- 끌어서 표시한 곳과 둘레의 글 ---------- */

  // 그 자리에서 다른 창이나 대화 상자에 가려지지 않았는지
  function visible(n, x, y) {
    for (const w of windows) {
      if (!holds(w.rect, x, y)) continue;
      if (w === n.win) { const d = w.over && dialog(w, x, y); return !d || within(n, d); }
      if (!w.thin || find(w, x, y)) return false;
    }
    return false;
  }
  // 표시한 네모 안에 가운데가 들어온 것들. 버튼이나 문단은 통째로 하나로 친다.
  function inside(r) {
    const found = [], whole = n => DOES.has(n.type) || PAPERS.has(n.type) && n.type !== DOCUMENT || n.type === IMAGE || plain(n) || (!n.kids.length && (n.name || n.value));
    (function walk(list) {
      for (const n of list) {
        if (IGNORED.has(n.type) || n.reach.x1 <= r.x0 || n.reach.x0 >= r.x1 || n.reach.y1 <= r.y0 || n.reach.y0 >= r.y1) continue;
        const x = (n.rect.x0 + n.rect.x1) / 2, y = (n.rect.y0 + n.rect.y1) / 2;
        if (leaf(n)) { if (area(n.rect) && holds(r, x, y) && visible(n, x, y)) found.push(n); walk(n.kids.filter(leaf)); }
        else if (whole(n) && holds(r, x, y)) { if (visible(n, x, y) && words(n, 10)) found.push(n); } else if (!DOES.has(n.type)) walk(n.kids);
      }
    })(windows.flatMap(w => w.kids));
    return found;
  }
  function list(nodes) {
    const seen = []; let size = 0;
    for (const n of nodes) { const text = n.type === TEXT || plain(n) ? words(n, 400) : name(n) + (FIELDS.has(n.type) && n.value ? `: ${tidy(written(n), 400)}` : ''); if (seen.includes(text)) continue; seen.push(text); size += text.length; if (size > 1500) break; }
    return seen.join('\n');
  }
  // 읽을 것이 있는 것인지. 창 제목 줄의 닫기 버튼 같은 것은 치지 않는다.
  const full = n => n.type !== TITLE && (!!n.value || (n.type === TEXT && !!n.name) || (!!n.type && worth(n)) || n.kids.some(full));
  // 그 자리를 담은 가장 안쪽의 것. 가리킬 만한 것이 아니어도 둘레의 글을 찾는 데 쓴다. 브라우저는 페이지 위에 빈 틀을 겹쳐 둘 때가 있어서, 읽을 것이 있는 쪽을 따라 내려간다.
  function deepest(n, x, y) { let last = n; for (const k of n.kids) if (holds(k.reach, x, y)) { const d = deepest(k, x, y); if (last === n || full(d) || !full(last)) last = d; } return last; }
  function spot(x, y) { for (const w of windows) if (holds(w.rect, x, y)) { const n = deepest(w, x, y); if (full(n)) return n; if (!w.thin) break; } return null; }
  // 그 자리에 읽을 수 있는 것이 하나도 없는지. 게임이나 메신저처럼 화면을 스스로 그리는 프로그램이 그렇다.
  const blind = (x, y) => done && !spot(x, y);
  const near = r => { const n = inside(r); return n[Math.floor(n.length / 2)] || spot(...middle(r)); };
  // 그 자리에 있는 창의 이름. 자리가 없으면 쓰고 있던 창의 이름이다. 제목 줄을 가렸거나 가린 글이 제목에도 들어 있으면 프로그램 이름만 남긴다.
  function title(r) {
    const at = r && middle(r), under = at ? w => holds(w.rect, ...at) && !w.thin : w => w.front, first = windows.find(under), w = first && !dualLensInner(first.title) ? first : at ? null : windows.slice(windows.indexOf(first) + 1).find(w => first && !w.thin && w.title && !dualLensInner(w.title)), name = w?.title === 'Program Manager' ? '바탕 화면' : w?.title || ''; // 바탕 화면도 창이고, 어느 나라 말로 써도 이름이 이렇다
    if (!covers.length || !name) return name;
    const hid = new Set([...all.values()].filter(n => n.was && n.type !== WINDOW && n.type !== DOCUMENT && n.type !== TITLE && !HOLDERS.has(n.type)).flatMap(n => `${n.was.name} ${n.was.value}`.split(/[\s,.:;()[\]"'|/]+/)).filter(t => t.length > 1));
    const clean = t => ![...hid].some(h => t.includes(h)), parts = name.split(/\s[-–—|]\s/); if (clean(name) && !covers.some(c => meets(c, { ...w.rect, y1: w.rect.y0 + 48 * scale }))) return name;
    return parts.length > 1 && clean(parts.at(-1)) ? parts.at(-1).trim() : '';
  }
  // 가리킨 것을 감싼 글을 넓혀 가며 모은다. 화면 맨 위의 글보다 가까운 글이 질문에 도움이 된다. 웹페이지 밖(탭, 주소창)까지는 넓히지 않는다.
  function around(n) { let best = ''; for (; n && best.length <= 1500; n = n.up) { best = words(n, 6000) || best; if (n.page && !n.up?.page) break; } return best; }

  /* ---------- 두 AI가 짚을 수 있는 것 ---------- */

  // 화면에 보이는 것 가운데 짚을 만한 것. rank는 누르거나 고르는 것이 0, 글과 그림이 1, 이름을 모르는 것이 2다.
  function targets() {
    const found = [], put = (n, rank) => { const r = bounds(n), [x, y] = middle(r); if (!n.was && area(r) && !big(r, .1) && visible(n, x, y)) found.push({ n, r, x, y, rank: said(n) ? rank : 2 }); };
    const does = n => DOES.has(n.type) || FIELDS.has(n.type), acts = n => n.kids.some(k => does(k) || acts(k));
    (function walk(list) {
      for (const n of list) {
        if (IGNORED.has(n.type) || n.type === TITLE) continue;
        if (leaf(n)) { put(n, 0); walk(n.kids.filter(leaf)); }
        else if (does(n)) put(n, 0);
        else if (n.type === ITEM && !n.page) { put(n, 0); walk(n.kids.filter(does)); } // 켜고 끄는 스위치가 든 설정 한 줄 같은 것
        else if (n.type === TEXT || (n.type === IMAGE && n.name) || plain(n) || (n.type === CELL && !acts(n) && !row(n))) { if (!acts(n)) put(n, 1); else { if (n.kids.some(k => k.type === TEXT && said(k))) put(n, 1); walk(n.kids.filter(k => k.type !== TEXT || acts(k))); } } // 문단 안의 링크는 따로 짚을 수 있다
        else walk(n.kids);
      }
    })(windows.flatMap(w => w.kids));
    return found;
  }
  const part = r => { const [W, H] = size, x = Math.max(0, r.x0), y = Math.max(0, r.y0); return { x: x / W, y: y / H, w: (Math.min(W, r.x1) - x) / W, h: (Math.min(H, r.y1) - y) / H }; }; // 그림의 너비와 높이를 1로 본 자리
  // 두 AI에게 줄 목록. 가리킨 자리(focus)나 쓰고 있던 창에서 가까운 것부터 most개를 고르고, 화면에 놓인 차례대로 적는다.
  function things(focus, most = 200) {
    const home = windows.find(w => focus ? holds(w.rect, ...focus) && !w.thin : w.front), [fx, fy] = focus || middle(home?.rect || box([0, 0, ...size])), seen = new Set(), far = t => (t.rank + (t.n.win === home ? 0 : 1)) * size[0] + Math.hypot(t.x - fx, t.y - fy);
    const all = targets().map((t, i) => ({ ...t, i, far: far(t), label: name(t.n) })).filter(t => { const k = `${t.label} ${Math.round(t.x / 6)} ${Math.round(t.y / 6)}`; return !seen.has(k) && seen.add(k); });
    return all.sort((a, b) => a.far - b.far).slice(0, most).sort((a, b) => a.i - b.i).map(({ n, r, label }) => ({ label, ...(n.key && { key: n.key }), rect: part(r) }));
  }
  // 그때 목록(old.things)에서 짚은 것들(points)이 지금은 어디에 있는지. 번호마다 { rect, still }을 돌려주고, 없으면 빠진다. still은 다 읽기 전이라도 그 자리에 그대로 있는 것이 확실하다는 뜻이다.
  // '삭제'처럼 이름이 같은 버튼이 여럿이면, 이름이 하나뿐인 이웃들이 얼마나 옮겨 갔는지 보고 어느 것인지 가린다. 이웃이 없으면 짚지 않는다. 엉뚱한 줄을 짚으면 안 된다.
  // 창의 제목이 그때와 다르면 다른 화면으로 옮겨 간 것일 수 있어서, 자리까지 그대로일 때만 같은 것으로 본다.
  function seek(points, old) {
    const [W, H] = size, near = 12 * scale, now = targets().map(t => ({ ...t, label: name(t.n) })), at = ({ rect: r }) => [(r.x + r.w / 2) * W, (r.y + r.h / 2) * H], calm = t => t.replace(/[\d\s*●•()]+/g, ''), out = new Map();
    const only = (list, seen = new Map()) => { for (const t of list) seen.set(t.label, seen.has(t.label) ? null : t); return seen; }, was = only(old.things), is = only(now);
    for (const p of points) {
      const [x, y] = at(p), moves = [...was.values()].filter(t => t && t.label.includes('"') && is.get(t.label) && t.label !== p.label).map(t => { const [a, b] = at(t), n = is.get(t.label); return { far: Math.hypot(a - x, b - y), dx: n.x - a, dy: n.y - b }; }).sort((a, b) => a.far - b.far).slice(0, 9);
      const agree = m => moves.filter(o => Math.hypot(o.dx - m.dx, o.dy - m.dy) < near).length, move = moves.reduce((best, m) => !best || agree(m) > agree(best) ? m : best, null), sure = was.get(p.label) && is.get(p.label);
      const there = then(old.windows, x, y), hit = now.filter(t => t.label === p.label || (p.key && t.n.key === p.key && kind(t.n) === p.label.split(' "')[0])).map(t => ({ t, off: Math.hypot(t.x - x - (move?.dx || 0), t.y - y - (move?.dy || 0)), far: Math.hypot(t.x - x, t.y - y) })).sort((a, b) => a.off - b.off)[0];
      if (!hit || (hit.off > near && !(sure && hit.t.label === p.label && p.label.includes('"'))) || (hit.far > near && (there == null || calm(there) !== calm(hit.t.n.win.title)))) continue;
      out.set(p.n, { rect: part(hit.t.r), still: hit.far < near && (!!sure || (!!move && agree(move) > 1)) });
    }
    return out;
  }
  const then = (list, x, y) => (list || []).find(w => !w.thin && holds(box(w.rect), x, y))?.title; // 그때 그 자리에 있던 창의 제목

  return { add, at, loose, ready, blind, bounds, name, tell, inside, list, near, around, title, cover, things, seek, get size() { return size; }, get done() { return done; }, get count() { return all.size; } };
};
