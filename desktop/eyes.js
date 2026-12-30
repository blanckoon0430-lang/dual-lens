// 모니터를 읽는 두 가지. 그림은 desktopCapturer로 찍고, 버튼과 글은 작은 프로그램(elements/)을 돌려 읽는다.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { app, desktopCapturer, screen } from 'electron';
import { pixels } from '../helper/system.js';

const WIN = process.platform === 'win32', EYES = (!app.isPackaged && process.env.DUAL_LENS_EYES) || (WIN && path.join(path.dirname(fileURLToPath(import.meta.url)), 'elements', 'elements.exe'));

// 모니터 하나를 찍는다. width를 주면 그 너비로 줄인 그림이다.
export async function picture(display, width) {
  const { size, scaleFactor: k } = display, full = { width: pixels(size.width, k), height: pixels(size.height, k) };
  const screens = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: width ? { width, height: Math.round(width * full.height / full.width) } : full });
  const shot = screens.find(s => s.display_id === String(display.id)) || screens[screen.getAllDisplays().findIndex(d => d.id === display.id)] || screens[0];
  if (!shot || shot.thumbnail.isEmpty()) throw new Error('화면을 읽지 못함');
  return shot.thumbnail;
}

// 버튼과 글을 읽어서 나오는 줄을 그대로 pass에 넘긴다. 줄의 모양은 elements/main.cpp에 적혀 있다. own은 빼고 읽을 우리 창이다.
// wait면 창 목록만 적어 두고, at으로 자리를 알려 줄 때까지 기다린다. 다 읽었거나 돌리지 못하면 {"done":1}이 온다. 못 돌린 까닭은 fail이 받는다.
export function read(display, own, pass, { wait, fail } = {}) {
  let child = null; const end = why => { if (why) fail?.(why); pass(['{"done":1}']); };
  if (!EYES) end(); else try {
    const { x, y, width, height } = display.bounds, mid = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) }, at = WIN ? screen.dipToScreenPoint(mid) : mid, skip = WIN && own && !own.isDestroyed() ? own.getNativeWindowHandle().readBigUInt64LE() : 0;
    child = spawn(EYES, [at.x, at.y, skip, ...(wait ? ['wait'] : [])].map(String), { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let rest = ''; child.stdout.setEncoding('utf8').on('data', d => { const lines = (rest + d).split('\n'); rest = lines.pop(); if (lines.length) pass(lines); });
    child.stdin.on('error', () => {}); child.on('error', end); child.on('close', () => end());
  } catch (e) { end(e); }
  return {
    at: ({ x, y }) => child?.stdin.write(Number.isInteger(x) && Number.isInteger(y) ? `${x} ${y}\n` : '\n'), // 마우스나 찾는 것이 있는 자리를 알려 주면 거기에 있는 것부터 읽는다
    stop: () => child?.kill(),
  };
}
