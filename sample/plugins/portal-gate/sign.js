import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
// ポータルの上に掲げる看板。行き先の名前を両面に描く
import * as THREE from 'three';

const WIDTH = 1.5, HEIGHT = 0.38, PIXELS = 512;

function paint(canvas, { name, note, color }) {
  canvas.width = Math.round(WIDTH * PIXELS);
  canvas.height = Math.round(HEIGHT * PIXELS);
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#16202b';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = color;
  ctx.fillRect(0, height * 0.94, width, height * 0.06);
  // 長い名前は、枠に収まるまで縮める
  const room = width - height * 0.4;
  const write = (text, y, size, weight, fill) => {
    const font = (px) => `${weight} ${px}px system-ui, sans-serif`;
    ctx.font = font(size);
    ctx.font = font(Math.min(size, (size * room) / Math.max(1, ctx.measureText(text).width)));
    ctx.fillStyle = fill;
    ctx.fillText(text, width / 2, y);
  };
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  write(note, height * 0.2, height * 0.18, 500, color);
  write(name, height * 0.59, height * 0.46, 700, '#ffffff');
}

// bottom: 看板の下端の高さ / mounts: 支える棒の下端 [x, y]
export function createSign({ bottom, mounts, color, ...text }) {
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x2b3640, roughness: 0.5, metalness: 0.5 });
  const y = bottom + HEIGHT / 2;
  const board = new THREE.Mesh(new THREE.BoxGeometry(WIDTH + 0.05, HEIGHT + 0.05, 0.04), metal);
  board.position.y = y;
  group.add(board);
  for (const [x, from] of mounts) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, bottom - from, 8), metal);
    rod.position.set(x, (bottom + from) / 2, 0);
    group.add(rod);
  }
  const canvas = document.createElement('canvas');
  paint(canvas, { ...text, color: `#${new THREE.Color(color).getHexString()}` });
  const map = staticCanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const face = new THREE.PlaneGeometry(WIDTH, HEIGHT), material = new THREE.MeshBasicMaterial({ map });
  for (const side of [1, -1]) {
    const plane = new THREE.Mesh(face, material);
    plane.position.set(0, y, side * 0.022);
    if (side < 0) plane.rotation.y = Math.PI;
    group.add(plane);
  }
  return group;
}
