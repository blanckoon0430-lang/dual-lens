// Ambilens 도우미. 윈도우 프로그램 안에서 돈다. PC에서만 열리는 문(47317)과, 켰을 때만 열리는 휴대폰용 문(47318)이 있다.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import qrcode from './vendor/qrcode.mjs';
import { loadConfig, secret, digest, HOME } from './config.js';
import { Store, WHO, pageKey } from './store.js';
import { Docs } from './docs.js';
import { NotionUp } from './notion-up.js';
import { attach, docTexts, newDoc, pages, splitDoc } from './pages.js';
import { buildPrompt, splitMemory, CONTEXT_LIMIT, FIXED_LIMIT } from './prompt.js';
import { develop, newWork, pending, splitVerdict } from './develop.js';
import { cleanSites, guide, linkable, owns } from './project.js';
import { Work } from './work.js';
import { KEYS, refuse } from './keys.js';
import '../extension/app/theme.js';
import { gather, still } from '../extension/app/point.js';
import { LEVELS, choices, fit, run, status } from './agents.js';
import { appFile, appVersion } from './apk.js';
import { capture } from './capture.js';
import { connect } from './setup.js';
import { Update } from './update.js';
import { WIN, addresses, suggestFolder } from './system.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'extension', 'app'), EXTENSION = path.join(ROOT, 'extension');
const PORT = Number(process.env.DUAL_LENS_PORT) || 47317, PHONE_PORT = PORT + 1;
// 우리 확장의 번호는 manifest.json의 key에서 정해진다. 이 번호가 아닌 확장은 도우미에 말을 걸 수 없다.
const EXTENSION_ID = [...createHash('sha256').update(Buffer.from(JSON.parse(fs.readFileSync(path.join(EXTENSION, 'manifest.json'), 'utf8')).key, 'base64')).digest('hex').slice(0, 32)].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('');
const HERE = [`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`, `chrome-extension://${EXTENSION_ID}`];
const MAX = 40 * 1024 * 1024;

// 창, 폴더 선택, 단축키, 자동 시작처럼 프로그램만 할 수 있는 일. 프로그램 없이 켜면 비어 있다.
let host = {};
export const config = loadConfig();
export const log = text => { try { fs.appendFileSync(path.join(HOME, 'log.txt'), `${new Date().toISOString()} ${text}\n`); } catch { /* 기록 실패는 무시 */ } };
process.on('uncaughtException', e => log(e.stack)); process.on('unhandledRejection', e => log(e?.stack || String(e)));

/* ---------- 바뀐 것 알리기 ---------- */

let rev = Date.now(), soon = null; const waiters = new Set();
function bump() { clearTimeout(soon); soon = null; rev++; for (const w of waiters) w(); }
const bumpSoon = () => { soon ||= setTimeout(bump, 350); };

/* ---------- 저장소 ---------- */

let store = null, docs = null; // docs는 저장 폴더의 docs 폴더에 있는 내 문서이다
const openDocs = s => new Docs(s.dir, bump, (t, turn) => { const { image } = s.screenOf(t, turn); try { return image ? fs.readFileSync(path.join(t.dir, image)) : null; } catch { return null; } });
function openStore(dir) {
  const next = new Store(dir, bump), pagesOf = openDocs(next);
  for (const f of flows.values()) f.stopped = true; for (const job of live.values()) job.stop();
  notion.stop(); store = next; docs = pagesOf; config.store = next.dir; config.save(); bump();
}
const notion = new NotionUp({ config, log, onChange: bump, lock: () => host.lock, web: () => host.fetch || fetch, docs: () => { need(); return docs; } }); // 노션에 올리기
const live = new Map(), flows = new Map(); // 답하는 중인 AI와, 맡은 일을 하는 중인 흐름
if (config.store) try { store = new Store(config.store, bump); docs = openDocs(store); } catch (e) { log(`저장 폴더를 열지 못함: ${e.message}`); }

/* ---------- AI마다 고른 모델, 추론 수준, 고정 프롬프트 ---------- */

// 빈 글은 고르지 않은 것이고, 그때는 그 프로그램의 기본을 쓴다. 지금 설치된 프로그램이나 저장 폴더에 없는 것도 고르지 않은 것으로 본다. 목록을 아직 읽는 중이면 고른 그대로 둔다.
// 프리셋으로 물으면 질문 칸에서 고른 것 대신 프리셋에 정해 둔 것(chosen)을 쓴다.
function ways(chosen = config.ways) {
  const names = store?.promptNames() || [];
  return Object.fromEntries(Object.keys(WHO).map(who => {
    const { model = '', effort = '', prompt = '' } = chosen[who] || {}, a = agents[who]?.models ? agents[who] : null, m = a?.models.find(x => x.id === model);
    return [who, { model: a && !m ? '' : model, effort: a ? fit(effort, (m || a).levels) : effort, prompt: names.includes(prompt) ? prompt : '' }];
  }));
}
// 답에 적어 두는 것. 고른 것만 적는다. Claude Code는 고른 모델을 쓸 수 없으면 다른 모델로 답하므로, 그때는 실제로 답한 모델(got)도 적는다.
function wayUsed(who, w, got) {
  const all = agents[who]?.models || [], m = all.find(x => x.id === w.model), bare = id => String(id).replace(/\[.*$|-\d{8}$/g, ''), other = m?.real && got && bare(m.real) !== bare(got);
  const out = { ...(w.model && { model: m?.name || w.model }), ...(other && { got: all.find(x => x.real && bare(x.real) === bare(got))?.name || got }), ...(w.effort && { effort: w.effort }), ...(w.prompt && { prompt: w.prompt }) }; return Object.keys(out).length ? out : undefined;
}

/* ---------- 프리셋과 질문 창 안의 단축키 ---------- */

const preset = name => store?.presets().find(p => p.name === name) || null, keys = () => ({ ...KEYS, ...config.keys });
// 이미 쓰는 단축키 [글쇠, 이름, 표]. but은 지금 바꾸는 것의 표라서 뺀다.
const taken = but => [[host.hotkey?.(), '질문 창 열기', 'hotkey'], [keys().mode, '모드 전환', 'mode'], [keys().hide, '가리기', 'hide'], ...(store?.presets() || []).map(p => [p.key, p.name, `preset ${p.name}`])].filter(([k, , at]) => k && at !== but);

/* ---------- 두 AI에게 묻기 ---------- */

// 한 AI에게 한꺼번에 둘까지만 시킨다. 맡긴 일은 오래 걸리므로 줄을 따로 세워, 그동안에도 질문은 바로 답하게 한다.
const busy = {}, line = {};
function next(lane) {
  while ((busy[lane] ||= 0) < 2 && line[lane].length) { busy[lane]++; line[lane].shift()().catch(e => log(e.stack)).finally(() => { busy[lane]--; next(lane); }); }
}
// AI 하나가 끝낼 때까지 기다렸다가 그 상태를 돌려준다. job은 맡긴 일일 때만 있고 role과 files가 들어 있다. prompt는 차례가 왔을 때 만든다. 답하는 방법(turn.ways)은 물은 때에 고른 것이다.
function askOne(s, t, turn, who, prompt, job = {}) {
  const a = turn.answers[who] = { state: 'waiting', text: '', memory: [] }, lane = job.role ? `${who} work` : who, review = job.role === 'review';
  const parts = text => { const { text: rest, memory } = splitMemory(text); return { memory, ...(review ? splitVerdict(rest) : job.role ? { text: rest } : splitDoc(rest)) }; };
  const things = job.role || turn.whole || !s.screenOf(t, turn).image ? null : s.things(t, turn), point = () => { if (things && a.text.includes('[[') && gather(turn.points ||= [], a.text, things)) host.pointed?.(t, turn); }; // 답에서 짚은 곳은 글이 오는 대로 찾는다
  return new Promise(done => {
    const finish = () => { live.delete(a); delete a.search; delete a.step; if (a.startedAt) { a.ms = Date.now() - a.startedAt; delete a.startedAt; } if (turn.points) turn.points = still(turn.points, Object.values(turn.answers).map(x => x.text || '')); try { if (s.threads.has(t.id)) s.save(t); } catch (e) { log(e.stack); } done(a.state); };
    live.set(a, { stop: () => { a.state = 'stopped'; finish(); } }); // 차례를 기다리는 동안 멈추면 바로 끝난다
    (line[lane] ||= []).push(async () => {
      if (a.state !== 'waiting') return;
      try {
        const w = turn.ways[who]; if (w.model || w.effort) await listing[who]; // 방금 켜서 목록을 아직 읽고 있으면 기다린다
        if (a.state !== 'waiting') return;
        Object.assign(a, { state: 'running', startedAt: Date.now(), way: wayUsed(who, w) }); bump();
        const way = { ...w, prompt: w.prompt && s.prompt(w.prompt)?.text }, doing = run(who, { prompt: prompt(), images: s.images(t, turn), way, ...job }, r => { const now = parts(r.text); a.text = review && !r.text.includes('\n') ? '' : now.text; a.search = r.search; a.step = now.writing ? '문서를 적고 있어요' : r.step; point(); bumpSoon(); });
        live.set(a, doing); const r = await doing.done;
        if (r.stopped) a.state = 'stopped';
        else if (r.error) { Object.assign(a, { state: 'error', error: r.error.message, detail: r.error.detail, text: '' }); if (/로그인|설치/.test(r.error.message)) checkAgents(); }
        else { const { memory, doc, writing, ...rest } = parts(r.text); if (writing) rest.text = turn.edit ? rest.text || '고친 문서가 끝까지 오지 않았어요. 다시 해 주세요.' : `${rest.text}\n\n문서가 끝까지 오지 않았어요. 다시 물어봐 주세요.`.trim(); if (doc?.trim() && !turn.edit) a.draft = newDoc(doc, turn.q); else if (doc !== undefined && turn.edit) a.doc = s.keepText(t, `edit-${t.turns.indexOf(turn) + 1}-${who}.md`, doc); Object.assign(a, rest, { state: 'done', way: wayUsed(who, w, r.model), memory: memory.map(m => ({ text: m, kept: false })) }); point(); }
      } catch (e) { if (!e.friendly) log(e.stack); Object.assign(a, { state: 'error', error: e.friendly ? e.message : '도우미에서 문제가 생겼어요.', text: '' }); }
      finish();
    });
    next(lane);
  });
}
// 물은 말과 답하는 방법을 정한다. 프리셋을 눌렀으면 거기에 정해 둔 것이고, 적은 글은 덧붙인다. 그림만 있고 적은 글이 없으면 설명해 달라는 말이다. next는 이어서 물으며 새로 찍은 화면이라는 뜻이다.
const BLANK = { all: '이 화면을 설명해 주세요.', marked: '표시한 곳을 설명해 주세요.', next: '이 화면에서 다음에 할 일을 알려 주세요.' };
function question(b, screen, next) {
  const text = str(b.text, 4000).trim(), p = b.preset ? preset(b.preset) : null;
  if (b.preset && !p) throw oops(409, '그 프리셋을 찾지 못했어요. 다시 골라 주세요.');
  if (!text && (b.work || !screen)) throw oops(400, b.work ? '맡길 일을 적어 주세요.' : '물어볼 내용을 적어 주세요.');
  if (p && !b.work) return { q: text ? `${p.name}: ${text}` : p.name, preset: { name: p.name, icon: p.icon, text: p.text, more: text }, ...(p.whole && { whole: true }), ways: ways(p.ways) };
  return { q: text || BLANK[next ? 'next' : screen.target.marked ? 'marked' : 'all'], ways: ways() };
}
function ask(t, asked, by) { // asked는 question이 정한 것이다. shot이 있으면 새로 찍은 화면이고, docs와 edit은 함께 볼 문서와 고칠 문서이다
  if (asked.edit) { const { base, ...edit } = asked.edit; asked = { ...asked, edit: { ...edit, file: store.keepText(t, `edit-${t.turns.length + 1}.md`, base) } }; }
  const turn = { ...asked, at: new Date().toISOString(), by, answers: {} };
  t.turns.push(turn);
  const prompt = buildPrompt({ store, thread: t, turn, papers: papers(turn, t) }); // 둘이 똑같은 맥락을 받도록 한 번만 만든다
  for (const who of Object.keys(WHO)) askOne(store, t, turn, who, () => prompt);
  store.save(t);
}
const papers = (turn, t) => ({ read: turn.docs && docTexts(docs, turn.docs), edit: turn.edit && fs.readFileSync(path.join(t.dir, turn.edit.file), 'utf8') });
const working = a => a?.state === 'waiting' || a?.state === 'running', running = turn => !!turn && (flows.has(turn) || Object.values(turn.answers).some(working));
const stopTurn = turn => { if (flows.has(turn)) flows.get(turn).stopped = true; for (const a of Object.values(turn.answers)) live.get(a)?.stop(); };

/* ---------- 한쪽에 맡기고 다른 쪽이 검토하기 ---------- */

const project = id => config.projects.find(p => p.id === id);
// 이 주석에서 맡길 수 있는 프로젝트. 주소가 있는 화면이면 그 주소를 연결한 것만(없으면 null), 아니면 사용자가 고른 것이다.
const home = url => config.projects.find(p => owns(p, url)) || null;
const lastWork = t => t.turns.findLast(r => r.work && r.work.state !== 'none') || null;
const workDir = t => path.join(HOME, 'work', /^[0-9a-f]{18}$/.exec(t.work)[0]), workName = (t, turn) => String(t.turns.indexOf(turn));
function openWork(t, turn, name = workName(t, turn)) {
  const p = project(turn.work.project); if (!p) throw oops(409, '연결을 푼 프로젝트예요. 설정에서 다시 연결해 주세요.');
  if (!t.work || (turn.work.files.length && !Work.has(workDir(t), workName(t, turn)))) throw oops(409, '이 PC에 고친 내용이 남아 있지 않아요. 다시 맡겨 주세요.');
  try { return new Work(p.dir, workDir(t), name); } catch (e) { throw oops(409, e.told ? '프로젝트의 폴더가 바뀌었어요. 다시 맡겨 주세요.' : `프로젝트 폴더를 열지 못했어요. (${e.code || e.message})`); }
}
function choose(url, id) {
  const p = url ? home(url) : project(id) || project(config.project) || config.projects[0];
  if (!p) throw oops(409, url && config.projects.length ? '이 주소에 연결한 프로젝트가 없어요. PC 설정에서 주소를 넣어 주세요.' : '먼저 PC 설정에서 프로젝트를 연결해 주세요.');
  if (!fs.existsSync(p.dir)) throw oops(409, `${p.name}의 폴더를 찾지 못했어요. PC 설정에서 다시 연결해 주세요.`);
  return p;
}
function handOver(t, asked, by, p) {
  const turn = { ...asked, at: new Date().toISOString(), by, answers: {}, work: newWork(p, config.develop) };
  t.work ||= randomBytes(9).toString('hex'); t.turns.push(turn); config.project = p.id; config.save(); startWork(t, turn);
}
function startWork(t, turn, from) {
  const s = store, name = workName(t, turn), dir = workDir(t), flow = { stopped: false }, open = n => openWork(t, turn, n), { dir: root } = project(turn.work.project); let before = null;
  if (!turn.work.files.length) { // 앞에 맡긴 일을 아직 적용하지 않았으면 거기서 이어서 고친다
    before = t.turns.slice(0, name).findLast(r => pending(r) && r.work.project === turn.work.project && Work.has(dir, workName(t, r)));
    const w = open(name); w.files = {}; if (before) w.take(openWork(t, before)); else w.save();
  }
  const one = (who, role, { lost } = {}) => {
    const at = role === 'dev' ? `${name}.draft` : name; if (flow.stopped) return 'stopped';
    return askOne(s, t, turn, who, () => buildPrompt({ store: s, thread: t, turn, job: { role, guide: guide(root), view: open(at).view(), lost } }), { role, files: { root, dir, name: at, mode: role === 'dev' ? 'write' : 'read' } });
  };
  flows.set(turn, flow); host.busy?.(true); // 끝나기 전에 프로그램이 꺼지면 store.js가 하다 만 것으로 표시한다
  flow.done = develop({ turn, name, open, one, from, before }).catch(e => {
    if (!e.friendly) log(e.stack); const dev = turn.answers[turn.work.dev], ok = dev?.state === 'done' && turn.work.files.length;
    turn.work.state = ok ? 'unchecked' : 'error'; turn.answers[ok ? turn.work.review : turn.work.dev] = { state: 'error', error: e.friendly || e.told ? e.message : '고친 내용을 저장하지 못했어요.', text: '', memory: [] };
  }).finally(() => { flows.delete(turn); host.busy?.(flows.size > 0); if (s.threads.has(t.id)) { s.save(t); if (!flow.stopped) host.finished?.(t, turn); } });
  store.save(t);
}
// 적용하거나 되돌릴 일을 찾는다. 이 주석에서 다른 일을 하고 있으면 끝난 뒤에 한다.
function settled(b, fits) {
  const t = thread(b.id), turn = t.turns[b.turn]; if (!turn?.work || !fits(turn)) throw oops(409, '그사이 상태가 바뀌었어요. 화면을 다시 확인해 주세요.');
  if (t.turns.some(r => flows.has(r))) throw oops(409, '지금 하는 일이 끝나면 할 수 있어요.');
  return { t, turn, w: turn.work, work: openWork(t, turn) };
}
function writeOut(run) { try { return run(); } catch (e) { if (e.friendly) throw e; log(e.stack); throw oops(500, `파일을 쓰지 못해서 아무것도 바꾸지 않았어요. (${e.code || e.message})`); } }

/* ---------- 설치와 로그인 상태 ---------- */

// null은 아직 모른다는 뜻이다. models가 없으면 고를 수 있는 모델을 아직 읽지 못한 것이고, listing은 그것을 읽는 중인 일이다.
const agents = { claude: null, gpt: null }, listing = {}; let checking = null, again = null, tries = 0;
function checkAgents() {
  checking ||= Promise.all(Object.keys(agents).map(async who => {
    const late = e => { log(e.stack); if (!agents[who]) { agents[who] = { found: true, login: 'late', version: '' }; bump(); } if (tries < 3) again ??= setTimeout(() => { again = null; tries++; checkAgents(); }, 60000).unref(); }; // PC가 막 켜져서 바쁘면 못 읽을 때가 있다. 전에 알던 것을 두고 조금 뒤에 다시 읽는다
    try { const now = await status(who), { models, usual, levels } = agents[who] || {}; agents[who] = { ...(now.found && models && { models, usual, levels }), ...now }; bump(); } catch (e) { return late(e); }
    listing[who] = choices(who).then(c => { Object.assign(agents[who], c); bump(); }, late);
  })).finally(() => { checking = null; });
  return checking;
}

/* ---------- 휴대폰 연결 ---------- */

let phoneDoor = null, invitation = null; // 초대는 한 번에 하나, 10분 동안, 한 번만 쓸 수 있다
function openPhoneDoor() {
  if (phoneDoor) return Promise.resolve();
  return new Promise((ok, no) => { const s = make(false); s.once('error', no); s.listen(PHONE_PORT, '0.0.0.0', () => { phoneDoor = s; s.on('error', e => log(e.stack)); ok(); }); });
}
function closePhoneDoor() { phoneDoor?.close(); phoneDoor?.closeAllConnections(); phoneDoor = null; invitation = null; }
let seen = { until: 0, at: [] }; // 휴대폰이 이 PC를 찾아올 수 있는 주소들
async function places() { if (seen.until < Date.now()) seen = { until: Date.now() + 30000, at: (await addresses()).slice(0, 8).map(a => `${a.ip}:${PHONE_PORT}`) }; return seen.at; }
async function invite(ip) {
  const all = await addresses(), at = all.find(a => a.ip === ip) || all[0];
  if (!at) throw oops(400, 'PC가 네트워크에 연결되어 있지 않아요.');
  const code = randomBytes(18).toString('base64url'), typed = String(randomInt(1e8)).padStart(8, '0');
  invitation = { code, typed, until: Date.now() + 10 * 60 * 1000, tries: 5 };
  const url = `http://${at.ip}:${PHONE_PORT}/#pair=${code}`, qr = qrcode(0, 'M'); qr.addData(url); qr.make();
  return { url, typed, ip: at.ip, addresses: all, qr: `data:image/svg+xml;base64,${Buffer.from(qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true })).toString('base64')}` };
}

/* ---------- 요청 처리 ---------- */

const oops = (code, message, more) => Object.assign(new Error(message), { code, friendly: true, more });
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
const only = fn => fn || (() => { throw oops(400, 'Ambilens 프로그램에서만 할 수 있어요.'); })();
const need = () => store || (() => { throw oops(409, '먼저 PC에서 저장 폴더를 골라 주세요.'); })();
const thread = id => need().get(id) || (() => { throw oops(404, '그 주석을 찾지 못했어요.'); })();
const summary = t => { const r = t.turns.at(-1), l = lastWork(t), { text, ...target } = t.target || {}; return { id: t.id, site: t.site, kind: t.kind, title: t.title, url: t.url, text: t.text, at: r?.at || t.at, image: !!t.image, rounds: t.turns.length, last: r?.q || '', ...(t.turns.some(x => x.docs || x.edit) && { docs: [...new Set(t.turns.flatMap(x => [x.edit?.id, ...(x.docs || []).map(d => d.id)]).filter(Boolean))] }), states: r ? Object.fromEntries(Object.entries(r.answers).map(([w, a]) => [w, a.state])) : null, work: l?.work.state || null, target }; }; // 목록에는 표시한 곳의 글까지 싣지 않는다

function readBody(req, max = MAX) {
  return new Promise((ok, no) => {
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return no(oops(415, 'JSON만 받을 수 있어요.'));
    const parts = []; let size = 0;
    req.on('data', d => { size += d.length; if (size > max) { no(oops(413, '그림이 너무 커요.')); req.destroy(); } else parts.push(d); });
    req.on('end', () => { try { const v = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); v && typeof v === 'object' ? ok(v) : no(oops(400, '잘못된 요청이에요.')); } catch { no(oops(400, '잘못된 요청이에요.')); } });
    req.on('error', no);
  });
}
function readFile(req, max = 600 * 1024 * 1024) { // 노션에서 내보낸 파일처럼 큰 것은 몸통에 그대로 싣는다
  return new Promise((ok, no) => { const parts = []; let size = 0; req.on('data', d => { size += d.length; if (size > max) { no(oops(413, '파일이 너무 커요. 나눠서 가져와 주세요.')); req.destroy(); } else parts.push(d); }); req.on('end', () => ok(Buffer.concat(parts))); req.on('error', no); });
}
function jpeg(data) {
  if (!data) return null;
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(data), b = m && Buffer.from(m[1], 'base64');
  if (!b || b[0] !== 0xff || b[1] !== 0xd8) throw oops(400, '그림을 읽지 못했어요.');
  return b;
}
const pictures = b => [jpeg(b.image), (Array.isArray(b.details) ? b.details : []).slice(0, 3).map(jpeg).filter(Boolean), cleanThings(b.things)];
// 화면에 있던 버튼과 글의 목록. 두 AI에게 번호를 붙여 보내므로 너무 길지 않게 자른다. 자리는 그림의 너비와 높이를 1로 본 값이다.
function cleanThings(list) {
  const out = [], n = v => Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 1e4) / 1e4 : 0; let left = 9000;
  for (const x of (Array.isArray(list) ? list : []).slice(0, 250)) {
    const label = str(x?.label, 120).replace(/\s+/g, ' ').trim(), r = x?.rect; if (!label || !r || (left -= label.length + 16) < 0) break;
    out.push({ label, ...(str(x.key, 80) && { key: str(x.key, 80) }), rect: { x: n(r.x), y: n(r.y), w: n(r.w), h: n(r.h) } });
  }
  return out;
}
function cleanNote(b) {
  const kind = ['screen', 'phone', 'lens', 'photo', 'address', 'text'].includes(b.kind) ? b.kind : 'text', t = b.target || {}, n = v => Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
  const url = str(b.url, 4000), hidden = Math.min(99, Math.max(0, n(b.hidden))); // hidden은 사용자가 가린 곳의 수
  return { kind, url: /^(https?|file):/i.test(url) ? url : '', title: str(b.title, 300), pageText: str(b.pageText, 8000), ...(hidden && { hidden }),
    target: { label: str(t.label, 80), selector: str(t.selector, 500), text: str(t.text, kind === 'screen' ? 6000 : 1500), marked: !!t.marked, ...(kind === 'screen' || kind === 'phone' ? { count: Math.min(99, Math.max(0, n(t.count))) } : {}), rect: t.rect ? { x: n(t.rect.x), y: n(t.rect.y), w: n(t.rect.w), h: n(t.rect.h) } : null } };
}

// api는 연결된 기기면 쓸 수 있고, pcOnly는 PC 앞에서만 쓸 수 있다.
const api = {
  'GET /api/state': async (_, { by }) => ({ store: store?.dir || null, suggest: suggestFolder(), rev, win: WIN, desktop: !!host.hotkey, update: by === 'pc' && updates?.next?.version || null, pick: !!host.pick, hotkey: host.hotkey?.() || null, agents, limit: CONTEXT_LIMIT, develop: config.develop, ways: ways(), prompts: store?.promptNames() || [], presets: store?.presets() || [], keys: keys(), look: dualLensLook(config.look), project: config.project || null, projects: config.projects.map(({ id, name, dir, sites }) => ({ id, name, sites, ...(by === 'pc' ? { dir } : {}) })), ...(by === 'phone' ? { at: await places(), app: appVersion() } : {}) }),
  'GET /api/wait': (_, { query, res }) => new Promise(ok => {
    if (Number(query.get('rev')) !== rev) return ok({ rev });
    const end = () => { clearTimeout(timer); waiters.delete(end); ok({ rev }); }, timer = setTimeout(end, 25000);
    waiters.add(end); res.on('close', end);
  }),
  'GET /api/threads': async (_, { query }) => { const key = query.get('url') && pageKey(query.get('url')); return { rev, threads: need().list().filter(t => !key || pageKey(t.url) === key).map(summary) }; },
  'POST /api/threads': async (b, { by }) => {
    need(); const n = cleanNote(b), seen = pictures(b), asked = { ...question(b, seen[0] && n), ...(!b.work && attach(docs, b, null, oops)) }, p = b.work && choose(n.url, b.project), t = store.create({ ...n, text: asked.q, by }, ...seen);
    if (p) handOver(t, asked, by, p); else if (b.ask) ask(t, asked, by); return { thread: t };
  },
  'GET /api/thread': async (_, { query }) => { const t = thread(query.get('id')), { url } = store.screenOf(t); return { rev, now: Date.now(), thread: t, home: url ? home(url)?.id || '' : null }; }, // home은 주소에 연결된 프로젝트. 없으면 빈 글, 주소가 없는 화면이면 null
  'POST /api/thread/ask': async (b, { by }) => {
    const t = thread(b.id), now = t.turns.at(-1);
    if (running(now)) throw oops(409, '지금 하는 일이 끝나면 이어서 해 주세요.');
    if (b.retry && now && (!now.preset || preset(now.preset.name))) now.ways = ways(now.preset && preset(now.preset.name).ways); // 다시 할 때는 지금 고른 방법으로 한다
    if (b.retry && now?.work) { // 맡긴 일은 끝나지 않은 데서부터 다시. 원본이 그사이 바뀌었으면 처음부터 다시 고친다
      const w = now.work; if (lastWork(t) !== now || !['ready', 'split', 'unchecked', 'error', 'stopped'].includes(w.state)) throw oops(400, '다시 할 일이 없어요.');
      const from = w.state === 'unchecked' && !openWork(t, now).compare('base', 'now').stray.length ? 'review' : 'dev';
      if (from === 'dev' && !['error', 'stopped'].includes(w.state)) Object.assign(w, { round: 1, past: [] });
      delete w.undone;
      startWork(t, now, from);
    } else if (b.retry) { // 답하지 못한 쪽만 다시
      if (!now || !WHO[b.retry] || now.answers[b.retry]?.state === 'done') throw oops(400, '다시 물어볼 답이 없어요.');
      const prompt = buildPrompt({ store, thread: t, turn: now, papers: papers(now, t) }); askOne(store, t, now, b.retry, () => prompt); store.save(t);
    } else {
      // shot은 이어서 물으며 새로 찍은 화면이다. 저장만 해 둔 주석이면 그때 적은 글로 묻는다.
      const n = b.shot && cleanNote(b.shot), seen = n && pictures(b.shot), text = str(b.text, 4000).trim() || (now ? b.work && !b.shot && '위에서 이야기한 대로 고쳐 주세요.' : !b.preset && !(b.work && Object.values(BLANK).includes(t.text)) && t.text) || '';
      const asked = question({ ...b, text }, seen?.[0] ? n : b.preset && store.screenOf(t).image && store.screenOf(t), !!now), p = b.work && choose((n || store.screenOf(t)).url, b.project);
      if (!b.work) Object.assign(asked, attach(docs, b, now, oops));
      if (seen?.[0]) asked.shot = { ...n, ...store.shoot(t.dir, t.turns.length + 1, ...seen) };
      if (p) handOver(t, asked, by, p); else ask(t, asked, by);
    }
    return { thread: t };
  },
  'POST /api/thread/stop': async b => { const t = thread(b.id); t.turns.slice(-1).forEach(stopTurn); store.save(t); return { ok: true }; },
  'POST /api/thread/remove': async b => {
    const t = thread(b.id), jobs = t.turns.map(r => flows.get(r)?.done); t.turns.forEach(stopTurn); store.remove(t);
    if (t.work) Promise.allSettled(jobs).then(() => fs.rm(workDir(t), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }, () => {})); return { ok: true };
  },
  'GET /api/thread/changes': async (_, { query }) => { // 바뀐 줄. 한 파일에서 너무 길면 앞부분만 준다
    const t = thread(query.get('id')), turn = t.turns[query.get('turn')]; if (!turn?.work) throw oops(404, '그 일을 찾지 못했어요.');
    return { files: openWork(t, turn).view().map(({ hunks, ...f }) => { let left = 1500; const some = []; for (const h of hunks) { if (left <= 0) break; some.push({ ...h, lines: h.lines.slice(0, left) }); left -= h.lines.length; } return { ...f, hunks: some, cut: left < 0 }; }) };
  },
  'POST /api/thread/drop': async b => { const { t, w } = settled(b, pending); w.state = 'dropped'; store.save(t); return { ok: true }; },
  'POST /api/develop': async b => { if (!WHO[b.who]) throw oops(400, '잘못된 요청이에요.'); config.develop = b.who; config.save(); bump(); return { develop: b.who }; },
  'POST /api/look': async b => { // 테마, 밝기, 배경의 움직임. 적어 보낸 것만 바꾸고 모든 화면이 함께 따라간다
    const next = { ...dualLensLook(config.look), ...Object.fromEntries(['theme', 'mode', 'moves'].filter(k => b[k] !== undefined).map(k => [k, b[k]])) }, look = dualLensLook(next); if (Object.keys(look).some(k => look[k] !== next[k])) throw oops(400, '잘못된 요청이에요.');
    config.look = look; config.save(); host.wear?.(look); bump(); return { look };
  },
  'POST /api/ways': async b => { // 한 AI의 답하는 방법에서 적어 보낸 것만 바꾼다
    if (!WHO[b.who]) throw oops(400, '잘못된 요청이에요.'); const w = { ...config.ways[b.who] };
    const has = { model: v => agents[b.who]?.models?.some(m => m.id === v), effort: v => LEVELS.includes(v), prompt: v => need().promptNames().includes(v) };
    for (const [k, fits] of Object.entries(has)) if (b[k] !== undefined) { const v = str(b[k], 100); if (v && !fits(v)) throw oops(400, '지금은 고를 수 없어요.'); w[k] = v; }
    config.ways[b.who] = w; config.save(); bump(); return { ways: ways() };
  },
  'GET /api/home': async (_, { query }) => ({ ...picks(), project: home(query.get('url'))?.id || null }), // 이 주소에 연결한 프로젝트와, 질문 칸에서 고를 수 있는 것
  'POST /api/thread/remember': async b => {
    const t = thread(b.id), m = t.turns[b.turn]?.answers[b.who]?.memory?.[b.index];
    if (!m) throw oops(404, '남길 내용을 찾지 못했어요.');
    if (!m.kept) { const r = store.remember(m.text, WHO[b.who]); if (r.conflict) throw oops(409, '맥락 파일이 방금 바뀌었어요. 다시 눌러 주세요.'); m.kept = true; store.save(t); }
    return { ok: true };
  },
  'GET /api/image': async (_, { query, res, cors }) => { const t = thread(query.get('id')), file = store.imagePath(t, query.get('turn') && t.turns[query.get('turn')]); if (!file) throw oops(404, '캡처가 없어요.'); const b = fs.readFileSync(file); res.writeHead(200, { ...SAFE, ...cors, 'content-type': 'image/jpeg', 'content-length': b.length, 'cache-control': 'private, max-age=86400' }); res.end(b); },
  ...pages({ docs: () => need() && docs, renamed: (d, id, names) => notion.renamed(d, id, names), thread, save: t => store.save(t), oops, safe: { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'cross-origin-resource-policy': 'same-origin' } }),
  'GET /api/context': async () => ({ context: need().context(), rules: store.rules(), prompts: store.prompts(), limit: CONTEXT_LIMIT, most: FIXED_LIMIT }),
  'POST /api/context': async b => { const r = need().write(b.file === 'rules' ? 'RULES.md' : 'context.md', str(b.text, 200000), b.version); if (r.conflict) throw oops(409, '다른 곳에서 먼저 고쳤어요.', { text: r.text, version: r.version }); return r; },
  'POST /api/prompt': async b => { // 고정 프롬프트를 새로 만들거나 고친다. 이름을 바꾸면 그것을 고른 AI도 따라간다
    const was = str(b.was, 200), r = need().savePrompt({ name: str(b.name, 200), text: str(b.text, 100000), was, version: b.version }); if (r.error) throw oops(409, r.error, { now: r.now });
    if (was && was !== r.name) { for (const w of Object.values(config.ways)) if (w.prompt === was) w.prompt = r.name; config.save(); store.renamePrompt(was, r.name); bump(); } return r;
  },
  'POST /api/prompt/remove': async b => { need().removePrompt(str(b.name, 200)); return { ok: true }; },
  'POST /api/preset': async b => { // 프리셋을 새로 만들거나 고친다. 적어 보내지 않은 것은 그대로 둔다
    need(); const was = str(b.was, 100), old = was && preset(was), key = b.key === undefined ? old?.key || '' : str(b.key, 40), no = b.key && refuse(key, taken(`preset ${was}`)); if (no) throw oops(400, no);
    const r = store.savePreset({ ...old, ...b, key }, was, b.version); if (r.error) throw oops(409, r.error, { now: r.now }); return r;
  },
  'POST /api/preset/remove': async b => { need().removePreset(str(b.name, 100)); return { ok: true }; },
  'POST /api/preset/lift': async b => { need().liftPreset(str(b.name, 100)); return { ok: true }; }, // 한 칸 앞으로
  'POST /api/capture': async b => capture(str(b.url, 4000).trim()),
  'POST /api/agents/check': async () => { tries = 0; await checkAgents(); return { agents }; },
  'POST /api/leave': async (_, { device }) => { config.devices = config.devices.filter(d => d !== device); config.save(); bump(); return { ok: true }; }, // 휴대폰에서 해제하면 PC의 목록에서도 지운다
};
const tidy = run => { try { return run(); } catch (e) { throw oops(400, e.message); } };
let updates = null, landed = null; // 업데이트(프로그램일 때만)와, 방금 업데이트한 결과
export const update = () => updates?.state(), after = result => { landed = result; bump(); };
const pcOnly = {
  'GET /api/update': async () => ({ ...updates?.state(), landed }),
  'POST /api/update/check': async () => ({ ...await updates?.check(), landed }),
  'POST /api/update': async () => { if (!updates) throw oops(400, '설치한 프로그램에서만 돼요.'); updates.apply().catch(e => { updates.error = e.message; bump(); }); return { ok: true }; },
  'GET /api/notion': async (_, { query }) => notion.state(query.get('id')),
  'GET /api/notion/places': async (_, { query }) => ({ places: await notion.places(query.get('q')) }),
  'POST /api/notion/connect': async b => { await notion.connect(b.token); return { ok: true }; },
  'POST /api/notion/leave': async () => { notion.leave(); return { ok: true }; },
  'POST /api/notion/up': async b => { notion.up({ id: str(b.id, 40), to: b.to && typeof b.to === 'object' ? { doc: str(b.to.doc, 40), id: str(b.to.id, 40), top: !!b.to.top, title: str(b.to.title, 200), icon: str(b.to.icon, 16) } : null, clash: b.clash, fresh: b.fresh, alone: b.alone }); return { ok: true }; },
  'POST /api/notion/stop': async () => { notion.stop(); return { ok: true }; },
  'POST /api/point': async b => { // 답에 붙은 번호를 누르면 지금 화면에서 그 자리를 찾아 띄운다. 화면은 프로그램이 이 PC 안에서만 다시 읽는다
    const t = thread(b.id), turn = t.turns[b.turn], n = Number(b.n); if (!turn?.points?.some(p => p.n === n)) throw oops(404, '짚은 곳을 찾지 못했어요.');
    return { seen: !!(await host.point?.(t, turn, n)) };
  },
  'POST /api/thread/apply': async b => {
    const { t, w, work } = settled(b, pending), r = writeOut(() => work.apply());
    if (r.stray) throw oops(409, '맡긴 뒤에 원본이 바뀐 파일이 있어서 적용하지 않았어요.', { stray: r.stray });
    w.was = w.state; w.state = 'applied'; delete w.undone; store.save(t); return { ok: true };
  },
  'POST /api/thread/undo': async b => {
    const { t, w, work } = settled(b, r => r.work.state === 'applied'), r = writeOut(() => work.undo());
    if (r.stray) throw oops(409, '적용한 뒤에 바뀐 파일이 있어서 되돌리지 않았어요.', { stray: r.stray });
    w.state = w.was || 'ready'; delete w.was; w.undone = true; store.save(t); return { ok: true };
  },
  'POST /api/project': async b => { // 새로 연결하거나, 이름과 주소를 바꾼다
    let p = project(b.id); if (b.id && !p) throw oops(404, '그 프로젝트를 찾지 못했어요.');
    const dir = p ? p.dir : tidy(() => linkable(str(b.path, 1000).trim().replace(/^"|"$/g, ''), store?.dir, HOME)); if (!p && config.projects.some(x => x.dir === dir)) throw oops(409, '이미 연결한 폴더예요.');
    const sites = b.sites === undefined ? p?.sites || [] : tidy(() => cleanSites(str(b.sites, 4000))), base = path.basename(dir), name = str(b.name, 60).trim() || p?.name || (config.projects.some(x => x.name === base) ? `${path.basename(path.dirname(dir))}/${base}` : base);
    if (p) Object.assign(p, { name, sites }); else { p = { id: digest(dir).slice(0, 12), name, dir, sites }; config.projects.push(p); config.project = p.id; }
    config.save(); bump(); return { project: p };
  },
  'POST /api/project/remove': async b => { // 연결만 푼다. 폴더와 파일은 그대로 둔다
    if (store) for (const t of store.list()) for (const r of t.turns) if (r.work?.project === b.id && flows.has(r)) stopTurn(r);
    config.projects = config.projects.filter(p => p.id !== b.id); config.save(); bump(); return { ok: true };
  },
  'POST /api/store': async b => {
    const dir = str(b.path, 1000).trim().replace(/^"|"$/g, '');
    if (!path.isAbsolute(dir)) throw oops(400, 'D:\\작업\\렌즈처럼 전체 경로를 적어 주세요.');
    try { openStore(dir); } catch (e) { throw oops(400, `그 폴더에 저장할 수 없어요. (${e.code || e.message})`); }
    return { store: store.dir };
  },
  'POST /api/store/pick': async b => ({ path: await only(host.pick)(str(b.path, 1000), '저장 폴더') }),
  'POST /api/project/pick': async () => { const last = project(config.project) || config.projects.at(-1); return { path: await only(host.pick)(last ? path.dirname(last.dir) : '', '프로젝트 폴더') }; },
  'POST /api/folder': async b => { await only(host.reveal)(b.what === 'extension' ? EXTENSION : project(b.what)?.dir || need().dir); return { ok: true }; },
  'GET /api/pc': async () => ({ extension: EXTENSION, lens: !!config.lens, phone: !!phoneDoor, devices: config.devices.map(({ id, name, at }) => ({ id, name, at })), autostart: host.autostarts?.() ?? null }),
  'POST /api/hotkey': async b => {
    const keys = str(b.keys, 60); if (!/^((Control|Alt|Shift|Super)\+)*(F\d{1,2}|[A-Z0-9]|Space)$/.test(keys) || !/^F\d|Control|Alt|Super/.test(keys)) throw oops(400, 'Ctrl, Alt, Win 중 하나와 함께 눌러 주세요.');
    const who = taken('hotkey').find(([k]) => k === keys); if (who) throw oops(409, `${who[1]}에서 이미 쓰는 단축키예요.`);
    if (!only(host.bind)(keys)) throw oops(409, '다른 프로그램이 쓰는 단축키예요. 다른 걸 눌러 주세요.');
    config.hotkey = keys; config.save(); bump(); return { hotkey: keys };
  },
  'POST /api/keys': async b => { // 질문 창 안에서 쓰는 단축키
    if (!KEYS[b.what]) throw oops(400, '잘못된 요청이에요.'); const key = str(b.keys, 40), no = refuse(key, taken(b.what)); if (no) throw oops(400, no);
    config.keys = { ...config.keys, [b.what]: key }; config.save(); bump(); return { keys: keys() };
  },
  'POST /api/phone': async b => {
    if (b.on) { try { await openPhoneDoor(); } catch (e) { throw oops(500, `휴대폰용 연결을 열지 못했어요. (${e.code})`); } } else closePhoneDoor();
    config.lan = !!b.on; config.save(); bump();
    return b.on ? invite(b.ip) : { ok: true };
  },
  'POST /api/phone/remove': async b => { config.devices = config.devices.filter(d => d.id !== b.id); config.save(); bump(); return { ok: true }; },
  'POST /api/agents/setup': async b => {
    if (!WHO[b.who]) throw oops(400, '잘못된 요청이에요.'); if (!WIN) throw oops(400, '설치 창은 윈도우에서만 열려요.');
    connect(b.who).catch(e => log(e.stack)).then(checkAgents); return { ok: true };
  },
  'POST /api/autostart': async b => { only(host.autostart)(!!b.on); return { ok: true }; },
};

const SAFE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'cross-origin-resource-policy': 'same-origin' };
const TYPES = { '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };
const files = new Map(fs.readdirSync(APP).map(f => [`/${f}`, path.join(APP, f)]));
const send = (res, code, data, more = {}) => { if (res.headersSent) return; res.writeHead(code, { ...SAFE, ...more, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); };

function make(pc) {
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin, cors = pc && origin === HERE[2] ? { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization, content-type', vary: 'origin' } : {};
    try {
      // 다른 웹사이트가 이름을 속여 PC의 도우미에 말을 거는 것을 막는다.
      if (pc && !HERE.slice(0, 2).includes(`http://${req.headers.host}`)) throw oops(403, '허용되지 않은 주소예요.');
      if (origin && pc && !HERE.includes(origin)) throw oops(403, '허용되지 않은 곳에서 온 요청이에요.');
      if (req.method === 'OPTIONS') { res.writeHead(204, { ...cors, 'access-control-allow-methods': 'GET, POST' }); return res.end(); }
      const u = new URL(req.url, 'http://x');
      if (u.pathname === '/dual-lens.apk' && !pc && req.method === 'GET') { // 갤럭시 앱. QR로 들어왔으면 연결 번호를 적어 주고, 설치하는 동안 만료되지 않게 한다
        const i = invitation, mine = i && i.until > Date.now() && same(u.searchParams.get('c'), i.code), file = appFile(mine ? { code: i.code, at: await places() } : null);
        if (mine) i.until = Math.max(i.until, Date.now() + 30 * 60 * 1000);
        res.writeHead(200, { ...SAFE, 'content-type': 'application/vnd.android.package-archive', 'content-length': file.length, 'content-disposition': 'attachment; filename="ambilens.apk"', 'cache-control': 'no-store' }); return res.end(file);
      }
      if (!u.pathname.startsWith('/api/')) {
        const file = files.get(u.pathname === '/' ? '/index.html' : u.pathname);
        if (!file || req.method !== 'GET') { res.writeHead(404, SAFE); return res.end(); }
        res.writeHead(200, { ...SAFE, 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': /\.(woff2|webp)$/.test(file) ? 'private, max-age=604800' : 'no-cache', 'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" });
        return res.end(fs.readFileSync(file));
      }
      const route = `${req.method} ${u.pathname}`;
      if (route === 'POST /api/hello') { // 이 PC의 브라우저와 우리 확장만 열쇠를 받는다
        if (!pc || !HERE.includes(origin)) throw oops(403, '이 PC에서만 쓸 수 있어요.');
        if (origin === HERE[2] && !config.lens) { config.lens = true; config.save(); bump(); }
        return send(res, 200, { token: config.token }, cors);
      }
      if (route === 'POST /api/pair') {
        const b = await readBody(req, 4000), given = str(b.code, 100).replace(/\s/g, ''), i = invitation;
        if (pc || !i || i.until < Date.now()) throw oops(403, 'QR이나 번호가 만료됐어요. PC 설정에서 새로 띄워 주세요.');
        if (!same(given, i.code) && !same(given, i.typed)) { if (--i.tries < 1) invitation = null; throw oops(403, '번호가 맞지 않아요.'); }
        invitation = null; const token = secret(), id = randomBytes(6).toString('hex');
        config.devices.push({ id, name: str(b.name, 40) || '휴대폰', hash: digest(token), at: new Date().toISOString() }); config.save(); bump();
        return send(res, 200, { token, id, at: await places() });
      }
      if (route === 'GET /api/who' && !pc) { // 갤럭시 앱이 화면이나 열쇠를 보내기 전에, 예전에 연결한 그 PC가 맞는지 확인한다
        const d = config.devices.find(x => x.id === u.searchParams.get('d'));
        return send(res, 200, { proof: d ? createHmac('sha256', d.hash).update(str(u.searchParams.get('n'), 100)).digest('hex') : null });
      }
      const token = (req.headers.authorization || '').replace(/^Bearer /, ''), device = config.devices.find(d => same(d.hash, digest(token)));
      const isPc = pc && token && same(token, config.token);
      if (!isPc && !device) throw oops(401, '연결이 끊겼어요. PC에서 새 QR을 찍어 다시 연결해 주세요.');
      const handler = api[route] || (isPc ? pcOnly[route] : null);
      if (!handler) throw oops(pcOnly[route] ? 403 : 404, pcOnly[route] ? 'PC에서만 바꿀 수 있어요.' : '없는 기능이에요.');
      const out = await handler(req.method === 'POST' ? await (route === 'POST /api/docs/import' ? readFile : readBody)(req) : {}, { query: u.searchParams, res, cors, device, by: isPc ? 'pc' : 'phone' });
      if (out) send(res, 200, out, cors);
    } catch (e) {
      if (!e.friendly) log(e.stack);
      send(res, e.friendly ? e.code || 400 : 500, { error: e.friendly ? e.message : '도우미에서 문제가 생겼어요.', ...e.more }, cors);
    }
  });
  server.requestTimeout = 120000;
  return server;
}

/* ---------- 시작과 끝 ---------- */

export const address = `http://127.0.0.1:${PORT}/`;
const door = make(true);
export async function start(options = {}) {
  host = options;
  await new Promise((ok, no) => {
    door.once('error', async e => {
      const taken = e.code === 'EADDRINUSE', ours = taken && await fetch(`${address}api/state`).then(r => r.status === 401, () => false);
      no(Object.assign(new Error(ours ? '예전 Ambilens가 켜져 있어요. 그 검은 창을 닫은 뒤 다시를 누르세요.' : taken ? `다른 프로그램이 ${PORT}번 포트를 쓰고 있어요.` : e.message), { taken }));
    });
    door.listen(PORT, '127.0.0.1', ok);
  });
  door.on('error', e => log(e.stack));
  if (config.lan) await openPhoneDoor().catch(e => log(`휴대폰용 연결 실패: ${e.message}`));
  checkAgents();
  if (host.electron) { let told = ''; updates = new Update({ root: ROOT, electron: host.electron, web: () => host.fetch || fetch, busy: () => live.size + flows.size > 0 || notion.busy, restart: host.restart, log, onChange: () => { bump(); const v = updates.next?.version; if (v && v !== told) { told = v; host.found?.(v); } } }); }
}
// 일하던 두 AI를 멈추고 문을 닫는다.
export async function stop() {
  notion.stop(); const jobs = [...live.values(), ...flows.values()]; for (const f of flows.values()) f.stopped = true; for (const j of live.values()) j.stop(); closePhoneDoor(); door.close(); door.closeAllConnections();
  await Promise.race([Promise.allSettled(jobs.map(j => j.done)), new Promise(r => setTimeout(r, 2500))]);
}
export const ready = () => !!store;
export const changed = bump;
export const note = async b => (await api['POST /api/threads'](b, { by: 'pc' })).thread;
export const follow = async b => (await api['POST /api/thread/ask'](b, { by: 'pc' })).thread;
export const idle = id => { const t = store?.get(id); return !!t && !running(t.turns.at(-1)); }; // 이어서 물을 수 있는 주석인지
export const shown = (t, turn) => ({ things: store?.things(t, turn) || [], last: store?.screenOf(t, turn) === store?.screenOf(t) }); // 그 답을 받을 때의 화면에 있던 것과, 그것이 마지막으로 찍은 화면인지
// 질문 칸에서 고를 수 있는 것: 프리셋과 단축키, 맡길 프로젝트, 개발 맡길 쪽, AI마다 답하는 방법(extension/app/ways.js가 쓴다)
export function picks() {
  const all = Object.fromEntries(Object.entries(agents).map(([who, a]) => [who, { models: a?.models || [], usual: a?.usual || '', levels: a?.levels || [] }]));
  return { projects: config.projects.map(({ id, name }) => ({ id, name })), project: config.project, develop: config.develop, ways: ways(), prompts: store?.promptNames() || [], agents: all, presets: store?.presets() || [], keys: keys(), look: dualLensLook(config.look) };
}
export const pick = b => api[b.develop ? 'POST /api/develop' : 'POST /api/ways'](b.develop ? { who: b.develop } : b);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { // 개발할 때는 프로그램 없이 node helper/server.js로도 켠다
  await start().then(() => console.log(`Ambilens 도우미 ${address}`), e => { console.error(e.message); process.exit(1); });
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => stop().then(() => process.exit(0)));
}
