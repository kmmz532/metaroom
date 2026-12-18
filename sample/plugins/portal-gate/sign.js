// ポータルの上に掲げる看板。行き先の種類を表す絵と、行き先の名前を両面に描く
import * as THREE from 'three';

const WIDTH = 1.5, HEIGHT = 0.38, PIXELS = 512;

// 絵は 100 × 100 の枠に線で描く
const ICONS = {
  garden: 'M50 92V52M50 60 34 46M50 70 66 56M50 10C30 10 22 24 26 34 12 40 16 60 34 60H66C84 60 88 40 74 34 78 24 70 10 50 10Z',
  room: 'M12 50 50 16 88 50M22 44V88H78V44M42 88V62H58V88',
  lab: 'M40 12H60M44 12V40L20 82Q18 90 28 90H72Q82 90 80 82L56 40V12M31 66H69',
  world: 'M50 12A38 38 0 1 0 50 88 38 38 0 1 0 50 12M12 50H88M50 12C28 34 28 66 50 88M50 12C72 34 72 66 50 88'
};

function paint(canvas, { name, note, icon, color }) {
  canvas.width = Math.round(WIDTH * PIXELS);
  canvas.height = Math.round(HEIGHT * PIXELS);
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#16202b';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, height, height);
  ctx.save();
  ctx.translate(height * 0.16, height * 0.16);
  ctx.scale((height * 0.68) / 100, (height * 0.68) / 100);
  ctx.strokeStyle = '#10181f';
  ctx.lineWidth = 8;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(ICONS[icon] ?? ICONS.room));
  ctx.restore();
  // 長い名前は、枠に収まるまで縮める
  const left = height * 1.16, room = width - left - height * 0.16;
  const write = (text, y, size, weight, fill) => {
    const font = (px) => `${weight} ${px}px system-ui, sans-serif`;
    ctx.font = font(size);
    ctx.font = font(Math.min(size, (size * room) / Math.max(1, ctx.measureText(text).width)));
    ctx.fillStyle = fill;
    ctx.fillText(text, left, y);
  };
  ctx.textBaseline = 'middle';
  write(note, height * 0.24, height * 0.17, 500, color);
  write(name, height * 0.62, height * 0.4, 700, '#ffffff');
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
  const map = new THREE.CanvasTexture(canvas);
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
