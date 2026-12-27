// キャンバスに描いて作るテクスチャ。起動を止めないよう、描画はアイドル時間に1枚ずつ行う。
// 描き終えるまでは fill の単色を表示する。同じ key のテクスチャは1回だけ作り、共有する。
//
//   proceduralTexture({ key, size, fill, paint(ctx, size), color = true, deferred = true })
//   normalMapFrom(source, { key, strength }): source の明るさを高さとみなした法線マップ（source の描画後に作る）
//   roughnessMapFrom(source, { key, range }): source の明るさから作る粗さの画像。range は [暗い所, 明るい所] の粗さ
//   seededRandom(seed): 再現できる乱数
import * as THREE from 'three';

export const seededRandom = (seed) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

const cache = new Map();
const queue = [];
let scheduled = false;

const idle = (fn) =>
  typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 500 }) : setTimeout(() => fn({ timeRemaining: () => 8 }), 0);

function drain(deadline) {
  scheduled = false;
  do queue.shift()?.();
  while (queue.length && deadline.timeRemaining() > 4);
  schedule();
}
function schedule() {
  if (scheduled || !queue.length) return;
  scheduled = true;
  idle(drain);
}

function canvasOf(size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  return canvas;
}

// 描画を待たずに、すぐ描く（試験や、表示の直前に要るとき）
export function flushProceduralTextures() {
  while (queue.length) queue.shift()();
}

export function proceduralTexture({ key, size = 256, fill = '#808080', paint, color = true, deferred = true }) {
  if (key && cache.has(key)) return cache.get(key);
  const canvas = canvasOf(size);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  let ready;
  texture.userData.ready = new Promise((resolve) => {
    ready = resolve;
  });
  const draw = () => {
    paint(ctx, size);
    texture.needsUpdate = true;
    ready();
  };
  if (deferred) {
    queue.push(draw);
    schedule();
  } else draw();
  if (key) cache.set(key, texture);
  return texture;
}

export function roughnessMapFrom(source, { key, range: [dark, light] }) {
  if (key && cache.has(key)) return cache.get(key);
  const size = source.image.width;
  const middle = Math.round(((dark + light) / 2) * 255);
  const target = proceduralTexture({ key, size, fill: `rgb(0,${middle},0)`, color: false, paint: (ctx) => {
    const image = source.image.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, size, size);
    for (let i = 0; i < image.data.length; i += 4) {
      image.data[i + 1] = 255 * (dark + (light - dark) * (image.data[i] / 255));
      image.data[i] = image.data[i + 2] = 0;
    }
    ctx.putImageData(image, 0, 0);
  } });
  return target;
}

export function normalMapFrom(source, { key, strength = 2 } = {}) {
  if (key && cache.has(key)) return cache.get(key);
  const size = source.image.width;
  const target = proceduralTexture({ size, fill: '#8080ff', color: false, deferred: false, paint: () => {} });
  const draw = () => {
    const pixels = source.image.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, size, size).data;
    const ctx = target.image.getContext('2d');
    const image = ctx.createImageData(size, size);
    const height = (x, y) => pixels[(((y + size) % size) * size + ((x + size) % size)) * 4] / 255;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (height(x - 1, y) - height(x + 1, y)) * strength;
        const dy = (height(x, y + 1) - height(x, y - 1)) * strength;
        const length = Math.hypot(dx, dy, 1);
        const i = (y * size + x) * 4;
        image.data[i] = 128 + (127 * dx) / length;
        image.data[i + 1] = 128 + (127 * dy) / length;
        image.data[i + 2] = 128 + 127 / length;
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    target.needsUpdate = true;
  };
  // The queue runs in order, so the source is painted before this reads it.
  queue.push(draw);
  schedule();
  if (key) cache.set(key, target);
  return target;
}
