// 문서의 API와, 문서를 두 AI와 잇는 일. 함께 볼 문서를 고르고, 두 AI가 고친 문서를 맡아 두었다가 사용자가 적용을 누르면 넣는다. 파일은 docs.js가 쓴다.
import fs from 'node:fs';
import path from 'node:path';
import { digest } from './config.js';
import { diff } from './diff.js';
import { bring, kindOf, take } from './notion.js';
import { WHO } from './store.js';
import { parse, stringify } from '../extension/app/md.js';
import { unmark } from '../extension/app/point.js';

export const DOC_EACH = 20000, DOC_ALL = 40000, DOC_MOST = 10; // 함께 볼 문서에서 보내는 글자 수. 고칠 문서는 DOC_ALL까지만 맡긴다
const OPEN = /^[ \t]*<<<문서[ \t]*$/m, CLOSE = /^[ \t]*문서>>>[ \t]*$/gm;
// 답에서 고친 문서를 떼어 낸다. 답이 오는 동안에는 문서 앞의 글만 남긴다. 닫는 줄이 없으면 끊긴 답이라 쓰지 않는다(doc이 없다).
export function splitDoc(text) {
  const o = OPEN.exec(text); if (!o) return { text }; const from = o.index + o[0].length, close = [...text.slice(from).matchAll(CLOSE)].at(-1); if (!close) return { text: text.slice(0, o.index).trimEnd(), writing: true };
  const doc = text.slice(from, from + close.index).replace(/^\n/, '').replace(/\n*$/, '\n'), after = text.slice(from + close.index + close[0].length).trim(); return { text: [text.slice(0, o.index).trimEnd(), after].filter(Boolean).join('\n\n') || '문서를 썼어요.', doc: doc === '\n' ? '' : doc };
}
// 새로 쓴 문서에서 제목을 떼어 낸다. 첫 줄의 # 제목이고, 없으면 물은 말의 첫 줄이다
export function newDoc(doc, q) { const m = /^\s*#[ \t]+(.+?)[ \t]*#*[ \t]*(?:\n|$)/.exec(doc); return { title: [...(m ? m[1].replace(/\*\*/g, '') : String(q).trim().split('\n')[0])].slice(0, m ? 200 : 60).join(''), text: (m ? doc.slice(m[0].length) : doc).replace(/^\n+/, '') }; }
// 질문에 붙일 문서. docs는 함께 볼 문서의 번호들, edit은 고칠 문서의 번호이다
export function attach(docs, b, last, oops) {
  const some = b.docs === undefined ? (last?.docs || []).map(d => d.id) : Array.isArray(b.docs) ? b.docs : [], ids = [...new Set(some.filter(x => typeof x === 'string'))].filter(id => id !== b.edit).slice(0, DOC_MOST), out = {}; docs.scan();
  const list = ids.filter(id => docs.map.has(id)).map(id => { const n = docs.need(id); return { id, title: n.title, icon: n.icon, kind: n.kind }; }); if (list.length) out.docs = list; if (!b.edit) return out;
  const n = docs.need(b.edit); if (n.kind === 'base') throw oops(400, '데이터베이스는 고쳐 달라고 할 수 없어요. 안에 있는 문서를 열어 주세요.'); const text = docs.body(n); if (text.length > DOC_ALL) throw oops(400, '문서가 너무 길어서 한 번에 고칠 수 없어요. 나눠서 맡겨 주세요.');
  out.edit = { id: n.id, title: n.title, icon: n.icon, version: digest(text), base: text }; return out;
}
// 프롬프트에 넣을 글. 이름이 없는 문서도 구분되게 번호를 붙인다
export function docTexts(docs, list = []) {
  let left = DOC_ALL; return list.map((d, i) => { let x; try { x = docs.forAI(d.id); } catch { return `### ${i + 1}. ${d.title || '제목 없음'}\n(그사이 지워진 문서입니다.)`; } const n = Math.min(DOC_EACH, left), text = x.text.slice(0, n); left -= text.length; return `### ${i + 1}. ${x.title}\n${text}${text.length < x.text.length ? '\n(길어서 여기까지만 보냈습니다.)' : ''}`; }).join('\n\n');
}

const tidy = text => stringify(parse(text)); // 편집기가 저장하는 모양. 뜻은 같고 모양만 다른 줄이 바뀐 곳으로 보이지 않게 한다
const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '', one = (v, n = 80) => v === undefined ? undefined : str(v, n);
export function pages({ docs, thread, save, oops, safe, renamed }) { // docs()는 지금 저장 폴더의 문서들
  const edited = (t, i, who) => { const turn = t.turns[i], a = turn?.answers[who], f = a?.doc && path.join(t.dir, a.doc), g = turn?.edit?.file && path.join(t.dir, turn.edit.file); if (!f || !g || !fs.existsSync(f) || !fs.existsSync(g)) throw oops(404, '고친 문서를 찾지 못했어요.'); return { turn, next: tidy(fs.readFileSync(f, 'utf8')), base: fs.readFileSync(g, 'utf8') }; };
  const current = id => { try { const d = docs().get(id); return { text: d.text, version: d.version }; } catch { return null; } };
  return {
    'GET /api/docs': async () => docs().list(),
    'GET /api/doc': async (_, { query }) => ({ doc: docs().get(query.get('id')) }),
    'GET /api/docs/search': async (_, { query }) => ({ found: docs().find(str(query.get('q'), 200)) }),
    'POST /api/docs': async b => ({ id: docs().create({ parent: str(b.parent, 40), kind: b.kind === 'base' ? 'base' : 'page', title: str(b.title, 200), icon: str(b.icon, 16), body: str(b.body, 2e6), props: b.props && typeof b.props === 'object' ? b.props : {}, from: str(b.from, 40), template: !!b.template, base: b.base }) }),
    'POST /api/doc': async b => { if (typeof b.text !== 'string' || b.text.length > 5e6) throw oops(400, '문서가 너무 길어요. 나눠서 적어 주세요.'); return docs().save(str(b.id, 40), b.text, b.force ? '' : str(b.version, 64), b.force ? 'force' : ''); },
    'POST /api/doc/patch': async b => { docs().patch(str(b.id, 40), { title: one(b.title, 200), icon: one(b.icon, 16), props: b.props && typeof b.props === 'object' ? b.props : undefined }); return { doc: docs().get(b.id) }; },
    'POST /api/doc/move': async b => { docs().move(str(b.id, 40), { parent: str(b.parent, 40), before: str(b.before, 40) }); return { ok: true }; },
    'POST /api/doc/star': async b => { docs().star(str(b.id, 40), !!b.on); return { ok: true }; },
    'POST /api/doc/remove': async b => { docs().remove(str(b.id, 40)); return { ok: true }; },
    'GET /api/doc/history': async (_, { query }) => ({ versions: docs().history(query.get('id')) }),
    'GET /api/doc/version': async (_, { query }) => docs().version(query.get('id'), Number(query.get('at'))),
    'POST /api/doc/back': async b => docs().back(str(b.id, 40), Number(b.at)),
    'POST /api/base': async b => { const names = b.renamed && typeof b.renamed === 'object' ? b.renamed : {}; docs().setBase(str(b.id, 40), b.base || {}, str(b.version, 64), names); renamed?.(docs(), b.id, names); return { doc: docs().get(b.id) }; },
    'GET /api/docs/trash': async () => ({ trash: docs().trash() }),
    'POST /api/docs/restore': async b => ({ id: docs().restore(str(b.key, 200)) }),
    'POST /api/docs/file': async b => { const m = /^data:image\/[a-z]+;base64,([A-Za-z0-9+/=]+)$/.exec(b.data || ''), data = m && Buffer.from(m[1], 'base64'), type = data && kindOf(data); if (!type) throw oops(400, 'PNG, JPG, GIF, WEBP 그림만 넣을 수 있어요.'); return { name: docs().addFile(data, type) }; },
    'GET /api/docs/file': async (_, { query, res, cors }) => { const f = docs().file(query.get('name') || ''), data = f && fs.readFileSync(f), type = data && kindOf(data); if (!type) throw oops(404, '그림을 찾지 못했어요.'); res.writeHead(200, { ...safe, ...cors, 'content-type': `image/${type === 'jpg' ? 'jpeg' : type}`, 'content-length': data.length, 'cache-control': 'private, max-age=604800' }); res.end(data); },
    'POST /api/docs/import': async (data, { query }) => { const d = docs(), up = str(query.get('parent') || '', 40); if (up) d.need(up); return bring(d, str(query.get('name') || '', 300), data, up); }, // 몸통은 파일 그대로 온다
    'GET /api/docs/export': async (_, { query, res, cors }) => { const { data } = take(docs(), query.get('id')); res.writeHead(200, { ...safe, ...cors, 'content-type': 'application/zip', 'content-length': data.length, 'cache-control': 'no-store' }); res.end(data); },
    // 두 AI가 고친 문서에서 바뀐 곳
    'GET /api/thread/doc': async (_, { query }) => { const { turn, next, base } = edited(thread(query.get('id')), query.get('turn'), query.get('who')), now = current(turn.edit.id); const old = tidy(base); return { ...diff(old, next), same: next === old, gone: !now, moved: !!now && now.version !== turn.edit.version && now.text !== next }; },
    'POST /api/thread/doc': async b => { // 적용하거나 되돌린다. 그사이 문서가 바뀌었으면 하지 않는다
      const t = thread(b.id), { turn, next, base } = edited(t, b.turn, b.who), e = turn.edit, now = current(e.id); if (!now) throw oops(409, '그 문서가 지워졌어요.');
      if (b.undo) { if (e.used !== b.who || now.version !== digest(next)) throw oops(409, '적용한 뒤에 문서를 고쳐서 되돌리지 않았어요. 문서의 이전 버전에서 돌아갈 수 있어요.'); docs().save(e.id, base, now.version, 'undo'); delete e.used; }
      else { const from = e.used && e.used !== b.who ? digest(edited(t, b.turn, e.used).next) : e.version; if (now.version !== from) throw oops(409, '그사이 문서가 바뀌어서 적용하지 않았어요. 다시 물어봐 주세요.'); docs().save(e.id, next, now.version, 'ai'); e.used = b.who; } save(t); return { ok: true };
    },
    'POST /api/thread/new': async b => { // 두 AI 가운데 하나가 새로 쓴 문서를 저장한다. 이미 저장했으면 그 문서를 돌려준다
      const t = thread(b.id), d = t.turns[b.turn]?.answers[b.who]?.draft; if (!d) throw oops(404, '새로 쓴 문서를 찾지 못했어요.'); if (d.id && current(d.id)) return { id: d.id };
      d.id = docs().create({ title: d.title, body: tidy(d.text) }); save(t); return { id: d.id };
    },
    'POST /api/thread/keep': async b => { // 답을 문서로 저장한다. to가 있으면 그 문서의 끝에 붙이고, 없으면 parent 안에 새로 만든다
      const t = thread(b.id), turn = t.turns[b.turn], who = (b.who ? [b.who] : Object.keys(WHO)).filter(w => turn?.answers[w]?.state === 'done'); if (!who.length) throw oops(400, '저장할 답이 없어요.');
      const s = docs(), shot = s.shotOf(t, turn), pic = shot && kindOf(shot) && `![캡처](file:${s.addFile(shot, kindOf(shot))})\n\n`, clean = x => x.replace(/\r\n?/g, '\n').trim(), quote = clean(turn.q).split('\n').map(l => `> ${l}`.trimEnd()).join('\n');
      const body = `${pic || ''}${quote}\n\n${who.map(w => `${who.length > 1 || b.to ? `### ${WHO[w]}\n\n` : ''}${clean(unmark(turn.answers[w].text, turn.points))}\n`).join('\n')}`; if (!b.to) return { id: s.create({ parent: str(b.parent, 40), title: [...clean(turn.q).split('\n')[0]].slice(0, 60).join(''), body }) };
      const d = s.get(str(b.to, 40)); if (d.kind === 'base') return { id: s.create({ parent: d.id, title: [...clean(turn.q).split('\n')[0]].slice(0, 60).join(''), body }) }; s.save(d.id, `${d.text.trimEnd()}${d.text.trim() ? '\n\n---\n\n' : ''}${body}`, d.version); return { id: d.id };
    },
  };
}
