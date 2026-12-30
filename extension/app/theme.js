// 테마의 이름과 바탕색, 그리고 화면에 테마를 입히는 일. 색은 look.css에, 움직이는 그림은 scenes.js에 있다. 도우미와 PC 프로그램도 함께 쓴다.
(() => {
  // 이름과, 그림이 나오기 전에 보일 바탕색(밝을 때, 어두울 때. look.css의 --ground와 같다)
  const THEMES = { lens: ['렌즈', '#9bc6d5', '#001016'], garden: ['온실', '#a6c7b1', '#041108'], dune: ['모래언덕', '#d8b5a4', '#170904'], eclipse: ['일식', '#c1b7dc', '#0f0a19'], xmas: ['크리스마스', '#d9b3b5', '#17080a'], ink: ['수묵', '#c2bdb3', '#0b0e10'], rain: ['빗방울', '#acc1d0', '#060e14'] };
  const MODES = { auto: '자동', light: '밝게', dark: '어둡게' }, own = (o, k, other) => Object.hasOwn(o, k) ? k : other;
  globalThis.dualLensThemes = THEMES; globalThis.dualLensModes = MODES;
  // 고른 것에서 모르는 값은 처음 값으로 바꾼다
  globalThis.dualLensLook = look => ({ theme: own(THEMES, look?.theme, 'lens'), mode: own(MODES, look?.mode, 'auto'), moves: look?.moves !== false });
  // el(문서의 뿌리나 렌즈의 껍데기)에 입힌다. 어두운지를 돌려준다. 자동이면 윈도우나 휴대폰을 따라간다
  globalThis.dualLensWear = (el, look) => {
    const { theme, mode } = globalThis.dualLensLook(look), night = mode === 'dark' || (mode === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches);
    el.dataset.theme = theme; el.dataset.mode = mode; el.toggleAttribute('data-night', night); return night;
  };
})();
