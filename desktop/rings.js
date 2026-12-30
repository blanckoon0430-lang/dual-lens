// 두 AI가 답에서 짚은 자리에 번호를 단 테두리를 그린다. 어디인지는 seek.js가 찾아 준다. 자리는 모니터의 너비와 높이를 1로 본 값이고, on은 방금 누른 번호다.
const layer = document.querySelector('#spots');
program.onPoint((points, on, { width, height }) => { Object.assign(layer.style, { width: `${width}px`, height: `${height}px` }); dualLensPoint(layer, points, on); });
