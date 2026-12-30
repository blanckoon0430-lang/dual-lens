// 문서 화면에서 그 자리에 띄우는 것들: 고르는 목록, 아이콘(이모지) 고르기, 짧은 글 적기. 모양은 look.css의 .menu와 .choose이다.
import { h, key, acts } from './app.js';

// 가리킨 곳(at은 요소나 자리) 아래에 두고, 자리가 없으면 위에 둔다. 화면 밖으로는 나가지 않는다.
export function put(box, at, right) {
  const r = at.getBoundingClientRect?.() || at, w = box.offsetWidth, t = box.offsetHeight, low = r.bottom + 5, room = innerHeight - 8;
  box.style.left = `${Math.max(8, Math.min(right ? r.right - w : r.left, innerWidth - w - 8))}px`; box.style.top = `${low + t < room || r.top - 5 - t < 8 ? Math.max(8, Math.min(low, room - t)) : r.top - 5 - t}px`;
}
export function float(at, box, right) { // 바깥을 누르거나 Esc를 누르면 닫힌다
  box.popover = 'auto'; document.body.append(box); box.showPopover(); put(box, at, right); box.addEventListener('toggle', e => { if (e.newState === 'closed') box.remove(); }); return box;
}
const step = (box, e) => { const all = [...box.querySelectorAll('button')], i = all.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key]; if (to === undefined || (e.target.matches('input') && !/^Arrow(Up|Down)$/.test(e.key))) return; e.preventDefault(); all.at(to % all.length)?.focus(); };
// list는 { icon, mark(이모지), name, note, on, run, sure } 들이다. null은 뺀다. sure는 한 번 더 눌러야 한다.
export function menu(at, list, { label = '고르기', right, find } = {}) {
  const line = x => { let armed = !x.sure; const b = h('button', { type: 'button', role: x.on === undefined ? 'menuitem' : 'menuitemcheckbox', ...(x.on !== undefined && { 'aria-checked': String(!!x.on) }), onclick: () => { if (!armed) { armed = true; b.classList.add('warn'); b.children[1].textContent = '한 번 더 누르기'; return; } box.hidePopover(); x.run(); } }, x.icon ? dualLensIcon(x.icon) : h('i', null, x.mark || ''), h('span', null, x.name), x.note && h('small', null, x.note)); return b; };
  const rows = h('div', { class: 'rowsof' }), fill = (word = '') => rows.replaceChildren(...list.filter(Boolean).filter(x => !word || x.name.toLowerCase().includes(word)).slice(0, 80).map(line));
  const word = find && h('input', { type: 'text', placeholder: find, 'aria-label': find, spellcheck: 'false', oninput: () => fill(word.value.trim().toLowerCase()), onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) rows.querySelector('button')?.click(); } });
  fill(); const box = float(at, h('div', { class: 'menu sheet pics', role: 'menu', 'aria-label': label, onkeydown: e => step(box, e) }, word, rows), right); (word || rows.querySelector('[aria-checked=true]') || rows.querySelector('button'))?.focus({ preventScroll: true }); return box;
}
// 한 줄 적기. run이 오류를 던지면 그대로 열어 둔다
export function write(at, { label, value = '', name = '확인', type = 'text', placeholder = label, drop }, run) {
  const field = h('input', { type, value, placeholder, 'aria-label': label, spellcheck: 'false', onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); done(); } } }), done = () => { if (run(field.value.trim()) !== false) box.hidePopover(); };
  const box = float(at, h('div', { class: 'choose sheet one-line' }, field, acts(drop && key('trash', '빼기', () => { box.hidePopover(); drop(); }), key('check', name, done, 'go')))); field.focus(); field.select(); return box;
}
const FACES = '📄 📝 📌 📎 📁 📊 📈 📅 ⏰ ✅ ☑️ ❗ ❓ 💡 🔥 ⭐ 🎯 🚀 🧭 🛠️ ⚙️ 🔍 🔒 🔗 💬 📣 📮 📦 🧪 🧩 💻 📱 🖥️ 🌐 🎨 🎬 🎵 📷 📚 📖 ✏️ 🖊️ 💰 💳 🧾 🛒 🏠 🏢 🏥 🏫 🚗 ✈️ 🗺️ ☕ 🍚 🍎 🌱 🌳 🌞 🌙 ☁️ ☔ ❄️ 🎄 🎁 🎉 ❤️ 👍 🙏 👀 🙂 😀 🤔 🐶 🐱 ⚠️ ℹ️ 🚫 ♻️'.split(' ');
export function faces(at, now, run, none) { // 이모지 고르기. 없는 것은 칸에 직접 적는다(윈도우에서는 Win+마침표)
  const pick = v => { box.hidePopover(); run(v); }, own = h('input', { type: 'text', maxlength: 16, placeholder: matchMedia('(pointer:coarse)').matches ? '직접 적기' : '직접 적기 (Win+.)', 'aria-label': '이모지 직접 적기', onkeydown: e => { if (e.key === 'Enter' && !e.isComposing && own.value.trim()) pick(own.value.trim()); } });
  const box = float(at, h('div', { class: 'choose sheet' }, h('div', { class: 'faces' }, FACES.map(f => h('button', { type: 'button', 'aria-pressed': String(f === now), 'aria-label': f, onclick: () => pick(f) }, f))), h('div', { class: 'wide one-line' }, own, acts(none && now && key('trash', '빼기', () => pick('')), key('check', '확인', () => own.value.trim() && pick(own.value.trim()), 'go'))))); return box;
}
