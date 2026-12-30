// 질문 창과 번호를 띄우는 창이 프로그램과 주고받는 통로. 그림과 구성요소와 짚은 자리를 받고, 정해진 말을 보내는 것 말고는 아무것도 할 수 없다.
const { contextBridge, ipcRenderer } = require('electron');
const on = name => f => ipcRenderer.on(name, (_, ...all) => f(...all));
contextBridge.exposeInMainWorld('program', { onShot: on('shot'), onParts: on('parts'), onPoint: on('point'), send: m => ipcRenderer.invoke('lens', m) });
