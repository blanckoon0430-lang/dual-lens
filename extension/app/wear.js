// 화면이 뜨는 순간부터 지난번 테마로 보이게 한다. 지금 고른 것은 PC에서 받는 대로 app.js가 다시 입힌다. 갤럭시 앱의 첫 화면(start.html)도 쓴다.
(() => {
  const app = globalThis.phoneApp; let look = null; try { look = JSON.parse(app?.worn ? app.worn() : localStorage.getItem('dl-look')); } catch { /* 처음이거나 저장이 막힌 브라우저 */ }
  globalThis.dualLensWorn = look = dualLensLook(look); const night = dualLensWear(document.documentElement, look); app?.wear?.(JSON.stringify(look), night, dualLensThemes[look.theme][night ? 2 : 1]);
})();
