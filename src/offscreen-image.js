// 場面を画面外で描き、画像（canvas）にする。持ち物の一覧の絵などに使う。
// 画面を描くレンダラーを使い、シェーダーの完成と読み出しを待つ間は処理を返すため、描画が止まらない。
// レンダラーをもう1つ作る方法は、WebGL の準備だけで画面が止まり、作れる数にも上限がある
import * as THREE from 'three';
import { settlePrograms } from './shader-warmup.js';

const nextStep = () =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, 250); // 隠れたタブではフレームが来ない
    requestAnimationFrame(() => {
      clearTimeout(timer);
      resolve();
    });
  });

// 描く先と、背景色・VR の設定を替えて draw を呼び、元に戻す
function drawTo(renderer, target, draw) {
  const before = renderer.getRenderTarget();
  const color = renderer.getClearColor(new THREE.Color());
  const alpha = renderer.getClearAlpha();
  const xr = renderer.xr.enabled;
  renderer.xr.enabled = false;
  renderer.setRenderTarget(target);
  renderer.setClearColor(0, 0);
  try {
    draw();
  } finally {
    renderer.setClearColor(color, alpha);
    renderer.setRenderTarget(before);
    renderer.xr.enabled = xr;
  }
}

// 描いた値（リニア・半精度・下から上・アルファを掛けた色）を、画像の形式に直す
export function toImagePixels(source, width, height) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const color = new THREE.Color();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = ((height - 1 - y) * width + x) * 4;
      const to = (y * width + x) * 4;
      const [r, g, b, a] = [0, 1, 2, 3].map((i) => THREE.DataUtils.fromHalfFloat(source[from + i]));
      if (!a) continue;
      color.setRGB(Math.min(1, r / a), Math.min(1, g / a), Math.min(1, b / a)).convertLinearToSRGB();
      pixels.set([color.r * 255, color.g * 255, color.b * 255, a * 255], to);
    }
  }
  return pixels;
}

// 戻り値は canvas（背景は透明）。scene は描き終わるまで変えない
export async function renderToCanvas(renderer, scene, camera, { width = 128, height = width } = {}) {
  const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples: 4 });
  try {
    const known = new Set(renderer.info.programs);
    drawTo(renderer, target, () => renderer.compile(scene, camera));
    await settlePrograms(renderer, renderer.info.programs.filter((program) => !known.has(program)), nextStep);
    drawTo(renderer, target, () => renderer.render(scene, camera));
    const data = new Uint16Array(width * height * 4);
    await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height, data);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    // 読み出す前提の canvas とし、GPU からの読み戻しで描画が止まらないようにする
    canvas.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(toImagePixels(data, width, height), width, height), 0, 0);
    return canvas;
  } finally {
    target.dispose();
  }
}

// renderToCanvas の結果を、画像の URL にする。PNG への変換は画面の描画と並行して進む。不要になったら URL.revokeObjectURL で解放する
export async function renderToImageUrl(...args) {
  const canvas = await renderToCanvas(...args);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Image could not be encoded');
  return URL.createObjectURL(blob);
}
