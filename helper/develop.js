// 맡긴 일의 흐름. 한쪽이 작업본에서 고치면 다른 쪽이 저절로 검토한다. 고칠 점이 나오면 두 번까지 돌려보내고, 그래도 갈리면 사용자가 정한다.
import { unified } from './diff.js';

export const RETURNS = 2;
export const other = who => who === 'claude' ? 'gpt' : 'claude';

// 맡긴 일의 상태(turn.work.state): run 하는 중, ready 검토 통과, split 의견이 갈림, unchecked 검토하지 못함, none 고친 것이 없음,
// error와 stopped 개발이 끝나지 않음, joined 다음에 맡긴 일로 이어짐, applied 적용함, dropped 버림
const WAITING = ['ready', 'split', 'unchecked', 'error', 'stopped'];
export const newWork = (project, dev) => ({ project: project.id, name: project.name, dev, review: other(dev), state: 'run', round: 1, past: [], files: [] });
// 고친 것이 있고 아직 적용하지도 버리지도 않은 일. 다음에 맡기는 일은 여기서 이어서 고친다.
export const pending = turn => !!turn?.work?.files.length && WAITING.includes(turn.work.state);

// open(이름)은 작업본을 열고, one(누구, 할 일, 덧붙일 것)은 AI 하나가 일을 끝낼 때까지 기다렸다가 그 상태를 돌려준다. before는 이어서 고치는 앞의 일이다.
// 고치는 동안에는 초안(.draft)에만 쓰고, 끝까지 마쳤을 때만 작업본으로 삼는다. 도중에 멈추거나 꺼져도 반쯤 고친 것이 남지 않는다.
export async function develop({ turn, name, open, one, from = 'dev', before }) {
  const w = turn.work, end = state => { w.state = state; return state; };
  w.state = 'run';
  for (let step = from; ; step = 'dev') {
    if (step === 'dev') {
      const start = open(name), lost = start.settle(); open(`${name}.draft`).take(start);
      if (w.round === 1) turn.answers[w.review] = { state: 'idle', text: '', memory: [] }; // 다시 고칠 때는 지적한 글을 그대로 보인다
      const state = await one(w.dev, 'dev', { lost });
      if (state !== 'done') return end(state);
      const draft = open(`${name}.draft`);
      if (!w.files.length && draft.same(start)) return end('none');
      w.files = open(name).take(draft).view().map(({ hunks, ...f }) => f);
      if (before) before.work.state = 'joined';
      if (!w.files.length) return end('none');
    }
    if (await one(w.review, 'review') !== 'done') return end('unchecked');
    const { ok, text } = turn.answers[w.review];
    if (ok) return end('ready');
    if (ok == null || w.round > RETURNS) return end('split');
    w.past.push({ dev: turn.answers[w.dev].text, review: text }); w.round++;
  }
}

// 검토한 답의 첫 줄에 적힌 판정을 떼어 낸다. 판정이 없으면 ok는 null이고, 사용자가 읽고 정한다.
const VERDICT = /^[\s#>*_-]*판정[\s*_]*[:\uFF1A][\s*_]*(통과|고칠\s*점)([^\n]*)(?:\n+|$)/m;
export function splitVerdict(text) {
  const m = VERDICT.exec(text); if (!m) return { ok: null, text };
  return { ok: m[1] === '통과' || /^\s*[은이]?\s*없/.test(m[2]), text: `${text.slice(0, m.index)}${text.slice(m.index + m[0].length)}`.trim() };
}

// 바뀐 곳을 AI가 읽을 글로 만든다. 너무 길면 뒤쪽 파일은 이름만 적는다. 파일 도구로 직접 볼 수 있다.
export function changesText(view, most = 60000) {
  const KIND = { add: '새 파일', delete: '지운 파일', update: '고친 파일' }; let size = 0;
  return view.map(c => {
    const body = c.binary ? '(글이 아닌 파일)' : unified(c), head = `${KIND[c.kind]}: ${c.path} (+${c.add} -${c.del})`;
    size += body.length; return size > most ? `${head}\n(길어서 줄였습니다. read_file로 보세요)` : `${head}\n${body}`;
  }).join('\n\n');
}
