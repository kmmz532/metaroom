// The subway entrance: a tiled stairwell under a roof that follows the stairs down. The gate stands at the top step.
import * as THREE from 'three';
import { surface } from 'metaroom/surfaces.js';
import { doorway, onSite, pane } from './destinations.js';
import { GATE_SETBACK, GATE_SITES } from './gate-sites.js';
import { masonryMaterial, material } from './materials.js';

const FRONT = -GATE_SETBACK, FONT = '"Yu Gothic", "Hiragino Sans", sans-serif';
const LINE = '#2f6b54', MARK = '#d9592b'; // The colours of the line and its station numbers.

export function station(kit, m) {
  const site = GATE_SITES.station, at = onSite(kit, site), { width, depth } = site;
  const stone = masonryMaterial('stone', 0xb9b4a8), steel = surface(material(0x59636a, { roughness: 0.4, metalness: 0.4 }), 'steel');
  const green = material(new THREE.Color(LINE).getHex(), { roughness: 0.5 });
  const middle = FRONT - depth / 2, wall = 1, high = 3.28, low = 1.75;
  // Stairs seen from above: tiled walls, steps that narrow with distance and a lamp over the landing.
  const stairs = pane('station-stairs', { emissive: 0.6 }, ctx => {
    ctx.fillStyle = '#d9d4c4'; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#a9a493'; ctx.lineWidth = 1;
    for (let i = 0; i <= 256; i += 16) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke(); }
    ctx.fillStyle = LINE; ctx.fillRect(0, 120, 256, 26);
    for (let i = 0; i < 14; i++) {
      const y = 256 - i * 9, half = 128 - i * 5;
      ctx.fillStyle = i % 2 ? '#5b5a55' : '#7d7b74'; ctx.fillRect(128 - half, y - 9, half * 2, 9);
      ctx.fillStyle = '#e3b21c'; ctx.fillRect(128 - half, y - 9, half * 2, 1.5);
    }
    ctx.fillStyle = '#23272a'; ctx.fillRect(66, 40, 124, 90);
    ctx.fillStyle = '#fff3d6'; ctx.fillRect(92, 26, 72, 8);
  });
  const frosted = material(0xd7e6e2, { emissive: 0xcfe6df, emissiveIntensity: 0.28, roughness: 0.2 });
  frosted.userData.pane = true;

  at.box(0, 0.05, middle + 0.15, width + 0.3, 0.1, depth + 0.3, m.edge);
  at.solid(0, middle, width, depth);
  // Side walls: stone up to the rail, then frosted glass cut to the slope of the roof.
  const rise = high - low, side = kit.geometry('station-side', () => {
    const shape = new THREE.Shape([[0, wall], [depth, wall], [depth, low], [0, high]].map(p => new THREE.Vector2(...p)));
    return new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: false }).rotateY(Math.PI / 2);
  });
  for (const s of [-1, 1]) {
    const x = s * (width / 2 - 0.1);
    at.box(x, wall / 2 + 0.05, middle, 0.2, wall - 0.1, depth, stone);
    at.box(x + s * 0.105, 0.72, middle, 0.02, 0.2, depth - 0.02, green);
    at.mesh(side, frosted, x - 0.03, 0, FRONT);
    at.box(x, wall + 0.03, middle, 0.24, 0.06, depth + 0.04, steel);
    for (let i = 0; i <= 4; i++) {
      const top = high - rise * i / 4;
      at.box(x, (wall + top) / 2, FRONT - depth * i / 4 + (i === 4 ? 0.02 : i === 0 ? -0.04 : 0), 0.1, top - wall, 0.08, steel);
    }
  }
  at.box(0, (low + 0.1) / 2, FRONT - depth + 0.06, width - 0.42, low - 0.1, 0.16, stone);
  // The roof overhangs the entrance.
  const slope = Math.atan2(rise, depth), reach = 0.75, length = Math.hypot(rise, depth) + reach + 0.2;
  at.box(0, (high + low) / 2 + 0.09 + (reach - 0.2) / 2 * Math.sin(slope), middle + (reach - 0.2) / 2 * Math.cos(slope), width + 0.35, 0.1, length, steel, [-slope, 0, 0]);
  doorway(at, steel, stairs, { half: 1.02, top: 2.95, jamb: 0.2, reach: 0.5 });
  for (const s of [-1, 1]) at.box(s * (width / 2 - 0.1975), 1.55, FRONT + 0.03, 0.355, 3.1, 0.06, stone);

  // The name board over the entrance, and the line's mark on a pole.
  const label = (key, w, h, paint) => pane('station-' + key, { emissive: 0.75, roughness: 0.5, size: 1024 }, ctx => { ctx.scale(1024 / w, 1024 / h); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; paint(ctx); });
  const board = label('board', 640, 100, ctx => {
    ctx.fillStyle = '#f7f6f0'; ctx.fillRect(0, 0, 640, 100);
    ctx.fillStyle = LINE; ctx.fillRect(0, 78, 640, 22);
    ctx.fillStyle = '#17211d'; ctx.font = `700 50px ${FONT}`; ctx.fillText('地下鉄  米田駅', 250, 42);
    ctx.font = `600 24px ${FONT}`; ctx.fillText('Meta Station', 535, 44);
  });
  const mark = label('mark', 100, 100, ctx => {
    ctx.fillStyle = '#f7f6f0'; ctx.fillRect(0, 0, 100, 100);
    ctx.fillStyle = MARK; ctx.beginPath(); ctx.arc(50, 50, 42, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = `800 58px ${FONT}`; ctx.fillText('M', 50, 54);
  });
  const face = FRONT + 0.72, y = 3.72;
  at.box(0, y, face - 0.07, 3.3, 0.56, 0.12, steel);
  at.mesh(new THREE.PlaneGeometry(3.2, 0.5), board, 0, y, face - 0.004);
  const px = width / 2 + 0.55, pz = FRONT + 0.4;
  at.tube(px, 1.55, pz, 0.045, 3.1, steel);
  at.box(px, 3.35, pz, 0.68, 0.68, 0.14, steel);
  for (const s of [-1, 1]) at.mesh(new THREE.PlaneGeometry(0.6, 0.6), mark, px, 3.35, pz + s * 0.074, [0, s < 0 ? Math.PI : 0, 0]);
  at.round(px, pz, 0.08, { height: 3.7 });
  for (const s of [-1, 1]) at.box(s * 1.32, 2.5, FRONT + 0.12, 0.12, 0.34, 0.12, m.glow);
}
