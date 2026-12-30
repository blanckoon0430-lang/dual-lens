// 질문 창 안에서만 쓰는 단축키. 창이 떠 있는 동안에만 듣기 때문에 다른 프로그램과 겹치지 않는다. 글을 적는 칸이 늘 켜져 있어서, 글자만 누르는 것은 받지 않는다.
// 글쇠는 'Alt+2'처럼 적는다. 화면에서 읽는 쪽은 extension/app/quick.js이다.
export const KEYS = { mode: 'Tab', hide: 'Alt+X' }; // 사용자가 바꾸기 전의 것. mode는 다이내믹과 캡처 전환, hide는 가리기
const FORM = /^(Control\+)?(Alt\+)?(Shift\+)?(F\d{1,2}|[A-Z0-9]|Space|Tab)$/;
const TAKEN = { 'Shift+Tab': '버튼으로 옮겨 갈 때', 'Alt+F4': '창을 닫을 때', 'Alt+Tab': '윈도우에서 창을 바꿀 때', 'Control+Alt+Tab': '윈도우에서 창을 바꿀 때', 'Alt+Shift+Tab': '윈도우에서 창을 바꿀 때', 'Alt+Space': '윈도우에서 창 메뉴를 열 때', 'Control+Shift+Z': '글을 되돌릴 때',
  ...Object.fromEntries('ACVXZY'.split('').map(k => [`Control+${k}`, '글을 고칠 때'])) };
// 쓸 수 없는 글쇠면 그 까닭을, 쓸 수 있으면 빈 글을 돌려준다. used는 이미 쓰는 것들 [글쇠, 이름]이다.
export function refuse(keys, used = []) {
  if (!FORM.test(keys)) return '쓸 수 없는 단축키예요.';
  if (!/Control|Alt|^F\d|^Tab$/.test(keys) && keys !== 'Shift+Tab' && !/^Shift\+F\d/.test(keys)) return 'Ctrl이나 Alt와 함께 누르거나 F1 같은 글쇠를 눌러 주세요.';
  if (TAKEN[keys]) return `${TAKEN[keys]} 쓰는 단축키예요. 다른 걸 눌러 주세요.`;
  const who = used.find(([k]) => k === keys); return who ? `${who[1]}에서 이미 쓰는 단축키예요.` : '';
}
